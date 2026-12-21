use crate::models::{AuthMethod, ConnectionProfile, HostKeyVerifyRequest, TunnelRule};
use crate::ssh::known_hosts::{
    check_known_hosts_file, default_known_hosts_path, sha256_fingerprint_from_bytes,
    upsert_known_host, HostKeyCheckResult,
};
use anyhow::{anyhow, Context, Result};
use async_trait::async_trait;
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use russh::client::{self, Handle, Msg};
use russh::{Channel, ChannelMsg, Disconnect};
use russh_keys::{load_secret_key, PublicKeyBase64};
use std::collections::HashMap;
use std::net::{Ipv4Addr, Ipv6Addr};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{mpsc, oneshot, Mutex};
use uuid::Uuid;

pub type HostKeyPendingMap = Arc<Mutex<HashMap<String, oneshot::Sender<String>>>>;

pub struct ClientHandler {
    app: AppHandle,
    session_id: String,
    host: String,
    port: u16,
    pending_verifications: HostKeyPendingMap,
}

#[async_trait]
impl client::Handler for ClientHandler {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        server_public_key: &russh_keys::key::PublicKey,
    ) -> Result<bool, Self::Error> {
        let key_type = server_public_key.name().to_string();
        let key_bytes = server_public_key.public_key_bytes();
        let key_b64 = server_public_key.public_key_base64();
        let fingerprint = sha256_fingerprint_from_bytes(&key_bytes);
        let kh_path = default_known_hosts_path();

        let (status, expected_key_type, expected_fingerprint) = match check_known_hosts_file(
            &kh_path,
            &self.host,
            self.port,
            &key_type,
            &key_b64,
        ) {
            HostKeyCheckResult::Matched => return Ok(true),
            HostKeyCheckResult::Unknown => ("unknown".to_string(), None, None),
            HostKeyCheckResult::Mismatch {
                expected_key_type,
                expected_fingerprint,
            } => (
                "mismatch".to_string(),
                Some(expected_key_type),
                Some(expected_fingerprint),
            ),
        };

        let request_id = Uuid::new_v4().to_string();
        let (tx, rx) = oneshot::channel::<String>();
        self.pending_verifications
            .lock()
            .await
            .insert(request_id.clone(), tx);

        let payload = HostKeyVerifyRequest {
            request_id: request_id.clone(),
            session_id: self.session_id.clone(),
            host: self.host.clone(),
            port: self.port,
            key_type: key_type.clone(),
            fingerprint,
            status: status.clone(),
            expected_key_type,
            expected_fingerprint,
        };
        if self.app.emit("ssh-host-key-verify", &payload).is_err() {
            self.pending_verifications.lock().await.remove(&request_id);
            return Ok(false);
        }

        let decision = match tokio::time::timeout(Duration::from_secs(120), rx).await {
            Ok(Ok(action)) => action,
            _ => {
                self.pending_verifications.lock().await.remove(&request_id);
                "reject".to_string()
            }
        };

        match decision.as_str() {
            "trust_once" => Ok(true),
            "trust_and_save" => {
                let _ = upsert_known_host(&kh_path, &self.host, self.port, &key_type, &key_b64, false);
                Ok(true)
            }
            "replace_and_trust" => {
                let _ = upsert_known_host(&kh_path, &self.host, self.port, &key_type, &key_b64, true);
                Ok(true)
            }
            _ => Ok(false),
        }
    }
}

pub enum ShellInput {
    Data(Vec<u8>),
    Resize { cols: u32, rows: u32 },
    Close,
}

pub struct ActiveSshSession {
    #[allow(dead_code)]
    pub id: String,
    pub profile: ConnectionProfile,
    pub handle: Arc<Handle<ClientHandler>>,
    pub shell_tx: mpsc::UnboundedSender<ShellInput>,
    pub sftp_cwd: Arc<Mutex<Option<String>>>,
    pub home_dir: Arc<Mutex<Option<String>>>,
    pub browse_sftp: Arc<Mutex<Option<Arc<russh_sftp::client::SftpSession>>>>,
    pub cancel_tunnels: Vec<tokio::task::AbortHandle>,
}

#[derive(Default)]
pub struct SessionManager {
    pub sessions: Mutex<HashMap<String, Arc<ActiveSshSession>>>,
    pub pending_host_keys: HostKeyPendingMap,
}

impl SessionManager {
    pub async fn connect(
        &self,
        app: AppHandle,
        session_id: String,
        profile: ConnectionProfile,
        cols: u32,
        rows: u32,
    ) -> Result<()> {
        let config = Arc::new(client::Config {
            keepalive_interval: Some(std::time::Duration::from_secs(
                profile.advanced.keepalive_interval_secs.max(10),
            )),
            ..Default::default()
        });

        let handler = ClientHandler {
            app: app.clone(),
            session_id: session_id.clone(),
            host: profile.host.clone(),
            port: profile.port,
            pending_verifications: self.pending_host_keys.clone(),
        };
        let addr = format!("{}:{}", profile.host, profile.port);
        let mut handle = if profile.proxy.enabled && !profile.proxy.host.is_empty() {
            let stream = connect_via_proxy(&profile).await?;
            client::connect_stream(config, stream, handler)
                .await
                .with_context(|| format!("SSH handshake via proxy to {addr} failed"))?
        } else {
            let stream = TcpStream::connect(addr.as_str())
                .await
                .with_context(|| format!("Failed to connect to {addr}"))?;
            // Disable Nagle's algorithm so small interactive/SFTP packets are sent immediately
            let _ = stream.set_nodelay(true);
            client::connect_stream(config, stream, handler)
                .await
                .with_context(|| format!("SSH handshake to {addr} failed"))?
        };

        authenticate(&mut handle, &profile).await?;

        // Open interactive PTY shell channel
        let channel = handle.channel_open_session().await?;
        channel
            .request_pty(false, "xterm-256color", cols, rows, 0, 0, &[])
            .await?;
        channel.request_shell(false).await?;

        if !profile.advanced.startup_command.trim().is_empty() {
            let cmd = format!("{}\n", profile.advanced.startup_command.trim());
            channel.data(cmd.as_bytes()).await?;
        }

        let (shell_tx, mut shell_rx) = mpsc::unbounded_channel::<ShellInput>();
        let sid_clone = session_id.clone();
        let app_clone = app.clone();

        tokio::spawn(async move {
            run_shell_loop(channel, &mut shell_rx, app_clone, sid_clone).await;
        });

        let shared_handle = Arc::new(handle);
        let mut cancel_tunnels = Vec::new();
        for rule in &profile.tunnels {
            if rule.enabled {
                if let Ok(abort_handle) = spawn_tunnel(shared_handle.clone(), rule.clone()).await {
                    cancel_tunnels.push(abort_handle);
                }
            }
        }

        let session = Arc::new(ActiveSshSession {
            id: session_id.clone(),
            profile,
            handle: shared_handle,
            shell_tx,
            sftp_cwd: Arc::new(Mutex::new(None)),
            home_dir: Arc::new(Mutex::new(None)),
            browse_sftp: Arc::new(Mutex::new(None)),
            cancel_tunnels,
        });

        let warmup_session = session.clone();
        tokio::spawn(async move {
            let _ = crate::ssh::sftp::warm_up_browse_sftp(&warmup_session).await;
        });

        self.sessions.lock().await.insert(session_id, session);
        Ok(())
    }

    pub async fn respond_host_key(&self, request_id: &str, action: String) -> Result<()> {
        if let Some(tx) = self.pending_host_keys.lock().await.remove(request_id) {
            let _ = tx.send(action);
        }
        Ok(())
    }

    pub async fn get(&self, session_id: &str) -> Result<Arc<ActiveSshSession>> {
        self.sessions
            .lock()
            .await
            .get(session_id)
            .cloned()
            .ok_or_else(|| anyhow!("Session {session_id} not found"))
    }

    pub async fn disconnect(&self, session_id: &str) -> Result<()> {
        if let Some(session) = self.sessions.lock().await.remove(session_id) {
            for abort in &session.cancel_tunnels {
                abort.abort();
            }
            *session.browse_sftp.lock().await = None;
            let _ = session.shell_tx.send(ShellInput::Close);
            let _ = session
                .handle
                .disconnect(Disconnect::ByApplication, "closed", "en")
                .await;
        }
        Ok(())
    }

    pub async fn write_stdin(&self, session_id: &str, data: Vec<u8>) -> Result<()> {
        let session = self.get(session_id).await?;
        session
            .shell_tx
            .send(ShellInput::Data(data))
            .map_err(|_| anyhow!("Shell channel closed"))
    }

    pub async fn resize_pty(&self, session_id: &str, cols: u32, rows: u32) -> Result<()> {
        let session = self.get(session_id).await?;
        session
            .shell_tx
            .send(ShellInput::Resize { cols, rows })
            .map_err(|_| anyhow!("Shell channel closed"))
    }

    /// Runs a non-interactive command via an SSH Exec channel and collects stdout.
    pub async fn exec_command_bytes(&self, session_id: &str, command: &str) -> Result<Vec<u8>> {
        let session = self.get(session_id).await?;
        let mut channel = session.handle.channel_open_session().await?;
        channel.exec(true, command).await?;
        let mut output = Vec::new();
        while let Some(msg) = channel.wait().await {
            match msg {
                ChannelMsg::Data { data } => output.extend_from_slice(&data),
                ChannelMsg::Eof | ChannelMsg::Close => break,
                _ => {}
            }
        }
        Ok(output)
    }

    pub async fn exec_command(&self, session_id: &str, command: &str) -> Result<String> {
        let output = self.exec_command_bytes(session_id, command).await?;
        Ok(String::from_utf8_lossy(&output).to_string())
    }
}

async fn authenticate(handle: &mut Handle<ClientHandler>, profile: &ConnectionProfile) -> Result<()> {
    match profile.auth_method {
        AuthMethod::Password => {
            let pw = profile.password.as_deref().unwrap_or_default();
            let ok = handle.authenticate_password(&profile.username, pw).await?;
            if !ok {
                return Err(anyhow!("密码认证失败，请检查用户名或密码"));
            }
        }
        AuthMethod::PublicKey => {
            let key_path = profile
                .private_key_path
                .as_deref()
                .filter(|p| !p.trim().is_empty())
                .ok_or_else(|| anyhow!("请先在连接配置中指定私钥文件路径"))?;
            let expanded_key_path = crate::storage::expand_tilde(key_path);
            let passphrase = profile
                .private_key_passphrase
                .as_deref()
                .filter(|p| !p.is_empty());
            let key_pair = load_secret_key(&expanded_key_path, passphrase)
                .with_context(|| format!("无法加载私钥文件: {}", expanded_key_path.display()))?;
            let ok = handle
                .authenticate_publickey(&profile.username, Arc::new(key_pair))
                .await?;
            if !ok {
                return Err(anyhow!("公钥认证被服务器拒绝"));
            }
        }
        AuthMethod::KeyboardInteractive => {
            let pw = profile.password.clone().unwrap_or_default();
            let mut resp = handle
                .authenticate_keyboard_interactive_start(&profile.username, None)
                .await?;
            loop {
                match resp {
                    client::KeyboardInteractiveAuthResponse::Success => break,
                    client::KeyboardInteractiveAuthResponse::Failure => {
                        return Err(anyhow!("Keyboard-Interactive 认证失败"));
                    }
                    client::KeyboardInteractiveAuthResponse::InfoRequest { prompts, .. } => {
                        let answers = prompts.iter().map(|_| pw.clone()).collect();
                        resp = handle
                            .authenticate_keyboard_interactive_respond(answers)
                            .await?;
                    }
                }
            }
        }
    }
    Ok(())
}

async fn run_shell_loop(
    mut channel: Channel<Msg>,
    rx: &mut mpsc::UnboundedReceiver<ShellInput>,
    app: AppHandle,
    session_id: String,
) {
    let event_name = format!("ssh-output-{session_id}");
    let close_event = format!("ssh-closed-{session_id}");
    let mut pending: Vec<u8> = Vec::new();

    loop {
        tokio::select! {
            maybe_input = rx.recv() => {
                match maybe_input {
                    Some(ShellInput::Data(bytes)) => {
                        if channel.data(&bytes[..]).await.is_err() {
                            break;
                        }
                    }
                    Some(ShellInput::Resize { cols, rows }) => {
                        let _ = channel.window_change(cols, rows, 0, 0).await;
                    }
                    Some(ShellInput::Close) | None => {
                        let _ = channel.eof().await;
                        break;
                    }
                }
            }
            maybe_msg = channel.wait() => {
                match maybe_msg {
                    Some(ChannelMsg::Data { data }) => {
                        pending.extend_from_slice(&data);
                        flush_utf8_chunks(&mut pending, &app, &event_name);
                    }
                    Some(ChannelMsg::ExtendedData { data, .. }) => {
                        pending.extend_from_slice(&data);
                        flush_utf8_chunks(&mut pending, &app, &event_name);
                    }
                    Some(ChannelMsg::Eof) | Some(ChannelMsg::Close) | None => break,
                    _ => {}
                }
            }
        }
    }
    if !pending.is_empty() {
        let _ = app.emit(&event_name, String::from_utf8_lossy(&pending).to_string());
    }
    let _ = app.emit(&close_event, true);
}

fn flush_utf8_chunks(pending: &mut Vec<u8>, app: &AppHandle, event_name: &str) {
    let out = drain_valid_utf8(pending);
    if !out.is_empty() {
        let _ = app.emit(event_name, out);
    }
}

fn drain_valid_utf8(pending: &mut Vec<u8>) -> String {
    let mut out = String::new();
    loop {
        match std::str::from_utf8(pending) {
            Ok(valid) => {
                out.push_str(valid);
                pending.clear();
                break;
            }
            Err(err) => {
                let valid_up_to = err.valid_up_to();
                if valid_up_to > 0 {
                    if let Ok(valid) = std::str::from_utf8(&pending[..valid_up_to]) {
                        out.push_str(valid);
                    }
                    pending.drain(..valid_up_to);
                }
                if let Some(bad_len) = err.error_len() {
                    out.push('\u{FFFD}');
                    pending.drain(..bad_len);
                } else {
                    break;
                }
            }
        }
    }
    out
}

/// Supports HTTP CONNECT and SOCKS5 proxies for jumping through bastion / Mihomo proxies.
async fn connect_via_proxy(profile: &ConnectionProfile) -> Result<TcpStream> {
    let proxy_addr = format!("{}:{}", profile.proxy.host, profile.proxy.port);
    let mut stream = TcpStream::connect(&proxy_addr)
        .await
        .with_context(|| format!("无法连接代理服务器 {proxy_addr}"))?;
    let _ = stream.set_nodelay(true);

    if profile.proxy.proxy_type.eq_ignore_ascii_case("http") {
        let auth_header = profile
            .proxy
            .username
            .as_deref()
            .filter(|u| !u.is_empty())
            .map(|u| {
                let p = profile.proxy.password.as_deref().unwrap_or("");
                let encoded = B64.encode(format!("{u}:{p}").as_bytes());
                format!("Proxy-Authorization: Basic {encoded}\r\n")
            })
            .unwrap_or_default();
        let req = format!(
            "CONNECT {}:{} HTTP/1.1\r\nHost: {}:{}\r\n{auth_header}\r\n",
            profile.host, profile.port, profile.host, profile.port
        );
        stream.write_all(req.as_bytes()).await?;
        let mut buf = [0u8; 1024];
        let n = stream.read(&mut buf).await?;
        let resp = String::from_utf8_lossy(&buf[..n]);
        let status_line = resp.lines().next().unwrap_or("");
        if !status_line.contains(" 200") {
            return Err(anyhow!("HTTP 代理握手失败: {status_line}"));
        }
        return Ok(stream);
    }

    // Minimal SOCKS5 handshake (no-auth or username/password)
    let has_auth = profile
        .proxy
        .username
        .as_deref()
        .map(|u| !u.is_empty())
        .unwrap_or(false);
    if has_auth {
        stream.write_all(&[0x05, 0x02, 0x00, 0x02]).await?;
    } else {
        stream.write_all(&[0x05, 0x01, 0x00]).await?;
    }
    let mut method_resp = [0u8; 2];
    stream.read_exact(&mut method_resp).await?;
    if method_resp[0] != 0x05 {
        return Err(anyhow!("无效的 SOCKS5 响应"));
    }
    if method_resp[1] == 0x02 {
        let user = profile.proxy.username.as_deref().unwrap_or("");
        let pass = profile.proxy.password.as_deref().unwrap_or("");
        let mut auth_req = Vec::with_capacity(3 + user.len() + pass.len());
        auth_req.push(0x01);
        auth_req.push(user.len() as u8);
        auth_req.extend_from_slice(user.as_bytes());
        auth_req.push(pass.len() as u8);
        auth_req.extend_from_slice(pass.as_bytes());
        stream.write_all(&auth_req).await?;
        let mut auth_resp = [0u8; 2];
        stream.read_exact(&mut auth_resp).await?;
        if auth_resp[1] != 0x00 {
            return Err(anyhow!("SOCKS5 代理认证失败"));
        }
    }

    let host_bytes = profile.host.as_bytes();
    let mut connect_req = Vec::with_capacity(7 + host_bytes.len());
    connect_req.extend_from_slice(&[0x05, 0x01, 0x00, 0x03, host_bytes.len() as u8]);
    connect_req.extend_from_slice(host_bytes);
    connect_req.extend_from_slice(&profile.port.to_be_bytes());
    stream.write_all(&connect_req).await?;

    let mut head = [0u8; 4];
    stream.read_exact(&mut head).await?;
    if head[1] != 0x00 {
        return Err(anyhow!("SOCKS5 CONNECT 失败，错误码: {}", head[1]));
    }
    match head[3] {
        0x01 => {
            let mut skip = [0u8; 6];
            stream.read_exact(&mut skip).await?;
        }
        0x03 => {
            let mut len = [0u8; 1];
            stream.read_exact(&mut len).await?;
            let mut skip = vec![0u8; len[0] as usize + 2];
            stream.read_exact(&mut skip).await?;
        }
        0x04 => {
            let mut skip = [0u8; 18];
            stream.read_exact(&mut skip).await?;
        }
        _ => {}
    }
    Ok(stream)
}

async fn spawn_tunnel(
    handle: Arc<Handle<ClientHandler>>,
    rule: TunnelRule,
) -> Result<tokio::task::AbortHandle> {
    match rule.tunnel_type.as_str() {
        "local" => {
            let listener = TcpListener::bind(format!("{}:{}", rule.bind_host, rule.bind_port)).await?;
            let task = tokio::spawn(async move {
                while let Ok((mut inbound, peer)) = listener.accept().await {
                    let h = handle.clone();
                    let target_host = rule.target_host.clone();
                    let target_port = rule.target_port;
                    tokio::spawn(async move {
                        let channel_res = h
                            .channel_open_direct_tcpip(
                                target_host,
                                target_port as u32,
                                peer.ip().to_string(),
                                peer.port() as u32,
                            )
                            .await;
                        if let Ok(channel) = channel_res {
                            let mut ssh_stream = channel.into_stream();
                            let _ = tokio::io::copy_bidirectional(&mut inbound, &mut ssh_stream).await;
                        }
                    });
                }
            });
            Ok(task.abort_handle())
        }
        "dynamic" => {
            let listener = TcpListener::bind(format!("{}:{}", rule.bind_host, rule.bind_port)).await?;
            let task = tokio::spawn(async move {
                while let Ok((mut inbound, peer)) = listener.accept().await {
                    let h = handle.clone();
                    tokio::spawn(async move {
                        let _ = handle_socks5_tunnel(&mut inbound, peer, h).await;
                    });
                }
            });
            Ok(task.abort_handle())
        }
        other => Err(anyhow!("Unsupported tunnel type: {other}")),
    }
}

async fn handle_socks5_tunnel(
    inbound: &mut TcpStream,
    peer: std::net::SocketAddr,
    handle: Arc<Handle<ClientHandler>>,
) -> Result<()> {
    let mut header = [0u8; 2];
    inbound.read_exact(&mut header).await?;
    if header[0] != 0x05 {
        return Err(anyhow!("Invalid SOCKS5 version"));
    }
    let mut methods = vec![0u8; header[1] as usize];
    inbound.read_exact(&mut methods).await?;
    inbound.write_all(&[0x05, 0x00]).await?;

    let mut req = [0u8; 4];
    inbound.read_exact(&mut req).await?;
    if req[0] != 0x05 || req[1] != 0x01 {
        let _ = inbound
            .write_all(&[0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0])
            .await;
        return Err(anyhow!("Unsupported SOCKS5 command"));
    }

    let target_host = match req[3] {
        0x01 => {
            let mut addr = [0u8; 4];
            inbound.read_exact(&mut addr).await?;
            Ipv4Addr::from(addr).to_string()
        }
        0x03 => {
            let mut len = [0u8; 1];
            inbound.read_exact(&mut len).await?;
            let mut domain = vec![0u8; len[0] as usize];
            inbound.read_exact(&mut domain).await?;
            String::from_utf8_lossy(&domain).to_string()
        }
        0x04 => {
            let mut addr = [0u8; 16];
            inbound.read_exact(&mut addr).await?;
            Ipv6Addr::from(addr).to_string()
        }
        _ => {
            let _ = inbound
                .write_all(&[0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0])
                .await;
            return Err(anyhow!("Unsupported SOCKS5 address type"));
        }
    };

    let mut port_buf = [0u8; 2];
    inbound.read_exact(&mut port_buf).await?;
    let target_port = u16::from_be_bytes(port_buf);

    let channel_res = handle
        .channel_open_direct_tcpip(
            target_host,
            target_port as u32,
            peer.ip().to_string(),
            peer.port() as u32,
        )
        .await;

    match channel_res {
        Ok(channel) => {
            inbound
                .write_all(&[0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0])
                .await?;
            let mut ssh_stream = channel.into_stream();
            let _ = tokio::io::copy_bidirectional(inbound, &mut ssh_stream).await;
            Ok(())
        }
        Err(e) => {
            let _ = inbound
                .write_all(&[0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0])
                .await;
            Err(e.into())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_drain_valid_utf8_across_split_packets() {
        let text = "你好RainShell世界";
        let bytes = text.as_bytes();
        // Split right inside the 3-byte Chinese character '好'
        let mut pending = Vec::new();
        pending.extend_from_slice(&bytes[..4]);
        let part1 = drain_valid_utf8(&mut pending);
        assert_eq!(part1, "你");
        assert_eq!(pending.len(), 1);

        pending.extend_from_slice(&bytes[4..]);
        let part2 = drain_valid_utf8(&mut pending);
        assert_eq!(part2, "好RainShell世界");
        assert!(pending.is_empty());
    }
}
