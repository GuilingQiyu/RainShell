use crate::models::{AuthMethod, ConnectionProfile, HostKeyVerifyRequest};
use crate::ssh::known_hosts::{
    check_known_hosts_file, default_known_hosts_path, sha256_fingerprint_from_bytes,
    upsert_known_host, HostKeyCheckResult,
};
use anyhow::{anyhow, Context, Result};
use async_trait::async_trait;
use russh::client::{self, Handle, Msg};
use russh::{Channel, ChannelMsg, Disconnect};
use russh_keys::{load_secret_key, PublicKeyBase64};
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use super::tunnel_proxy::{connect_via_proxy, spawn_tunnel};
use tokio::net::TcpStream;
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
    pub probe_pool: Arc<crate::ssh::probe_shell::ProbeShellPool>,
    pub icmp_fail_streak: std::sync::atomic::AtomicU32,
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
            keepalive_max: profile.advanced.keepalive_max.unwrap_or(3).max(1),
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

        let no_shell = profile.advanced.no_shell;
        let exit_on_forward_failure = profile.advanced.exit_on_forward_failure;
        let (shell_tx, mut shell_rx) = mpsc::unbounded_channel::<ShellInput>();

        let interactive_channel = if no_shell {
            None
        } else {
            let channel = handle.channel_open_session().await?;
            channel
                .request_pty(false, "xterm-256color", cols, rows, 0, 0, &[])
                .await?;
            channel.request_shell(false).await?;

            if !profile.advanced.startup_command.trim().is_empty() {
                let cmd = format!("{}\n", profile.advanced.startup_command.trim());
                channel.data(cmd.as_bytes()).await?;
            }
            Some(channel)
        };

        let shared_handle = Arc::new(handle);
        let mut cancel_tunnels = Vec::new();
        let mut active_forward_lines = Vec::new();
        let mut forward_warnings = Vec::new();
        for rule in &profile.tunnels {
            if rule.enabled {
                match spawn_tunnel(shared_handle.clone(), rule.clone()).await {
                    Ok(abort_handle) => {
                        cancel_tunnels.push(abort_handle);
                        if rule.tunnel_type == "dynamic" {
                            active_forward_lines.push(format!(
                                "  -D {}:{} (本机 SOCKS5 动态代理 → 经由远端访问)",
                                rule.bind_host, rule.bind_port
                            ));
                        } else {
                            active_forward_lines.push(format!(
                                "  -L {}:{} → {}:{} (本机监听 → 远端目标)",
                                rule.bind_host, rule.bind_port, rule.target_host, rule.target_port
                            ));
                        }
                    }
                    Err(err) => {
                        let msg = format!(
                            "SSH 端口转发绑定失败 ({}:{}): {}",
                            rule.bind_host, rule.bind_port, err
                        );
                        if exit_on_forward_failure {
                            for abort in &cancel_tunnels {
                                abort.abort();
                            }
                            let _ = shared_handle
                                .disconnect(Disconnect::ByApplication, "forward failed", "en")
                                .await;
                            return Err(anyhow!(msg));
                        }
                        forward_warnings.push(msg);
                    }
                }
            }
        }

        let sid_clone = session_id.clone();
        let app_clone = app.clone();
        if let Some(channel) = interactive_channel {
            if !forward_warnings.is_empty() {
                let event_name = format!("ssh-output-{session_id}");
                for warn in &forward_warnings {
                    let _ = app.emit(&event_name, format!("\r\n\x1b[33m[RainShell] {warn}\x1b[0m\r\n"));
                }
            }
            tokio::spawn(async move {
                run_shell_loop(channel, &mut shell_rx, app_clone, sid_clone).await;
            });
        } else {
            let event_name = format!("ssh-output-{session_id}");
            let close_event = format!("ssh-closed-{session_id}");
            let mut banner = format!(
                "\r\n\x1b[32m[RainShell]\x1b[0m 已建立仅 SSH 端口转发会话 (-N)：{}@{}:{}\r\n",
                profile.username, profile.host, profile.port
            );
            if active_forward_lines.is_empty() {
                banner.push_str("\x1b[33m  当前未启用任何端口转发规则。\x1b[0m\r\n");
            } else {
                banner.push_str("已启用的端口转发规则：\r\n");
                for line in &active_forward_lines {
                    banner.push_str(&format!("\x1b[36m{line}\x1b[0m\r\n"));
                }
            }
            for warn in &forward_warnings {
                banner.push_str(&format!("\x1b[33m[警告] {warn}\x1b[0m\r\n"));
            }
            banner.push_str("\x1b[90m提示：此会话未开启远端 Shell (-N)，关闭标签页将自动断开并释放本地监听端口。\x1b[0m\r\n");
            let _ = app.emit(&event_name, banner);

            tokio::spawn(async move {
                while let Some(input) = shell_rx.recv().await {
                    if matches!(input, ShellInput::Close) {
                        break;
                    }
                }
                let _ = app_clone.emit(&close_event, true);
            });
        }

        let probe_pool = Arc::new(crate::ssh::probe_shell::ProbeShellPool::new(4));
        let session = Arc::new(ActiveSshSession {
            id: session_id.clone(),
            profile,
            handle: shared_handle,
            shell_tx,
            sftp_cwd: Arc::new(Mutex::new(None)),
            home_dir: Arc::new(Mutex::new(None)),
            browse_sftp: Arc::new(Mutex::new(None)),
            probe_pool,
            icmp_fail_streak: std::sync::atomic::AtomicU32::new(0),
            cancel_tunnels,
        });

        if !no_shell {
            let warmup_session = session.clone();
            tokio::spawn(async move {
                warmup_session
                    .probe_pool
                    .warm_up(&warmup_session.handle, 2)
                    .await;
                if !warmup_session.probe_pool.is_unsupported()
                    && warmup_session.home_dir.lock().await.is_none()
                {
                    if let Some(Ok((out, 0))) = warmup_session
                        .probe_pool
                        .exec(&warmup_session.handle, "pwd -P", Duration::from_secs(5))
                        .await
                    {
                        let home = String::from_utf8_lossy(&out).trim().to_string();
                        if home.starts_with('/') {
                            *warmup_session.home_dir.lock().await = Some(home.clone());
                            let mut cwd = warmup_session.sftp_cwd.lock().await;
                            if cwd.is_none() {
                                *cwd = Some(home);
                            }
                        }
                    }
                }
                // Delay SFTP subsystem warm-up slightly so initial screen probes get full bandwidth
                tokio::time::sleep(Duration::from_millis(1200)).await;
                let _ = crate::ssh::sftp::warm_up_browse_sftp(&warmup_session).await;
            });
        }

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
            session.probe_pool.clear().await;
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

    /// Runs a non-interactive command via the persistent pooled probe shell (1 RTT),
    /// falling back to a one-shot SSH Exec channel when unavailable.
    pub async fn exec_command_bytes(&self, session_id: &str, command: &str) -> Result<Vec<u8>> {
        let session = self.get(session_id).await?;
        if let Some(Ok((bytes, _rc))) = session
            .probe_pool
            .exec(&session.handle, command, Duration::from_secs(20))
            .await
        {
            return Ok(bytes);
        }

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
