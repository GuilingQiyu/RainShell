use super::session::ClientHandler;
use crate::models::{ConnectionProfile, TunnelRule};
use anyhow::{anyhow, Context, Result};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use russh::client::Handle;
use std::net::{Ipv4Addr, Ipv6Addr};
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

pub(super) async fn connect_via_proxy(profile: &ConnectionProfile) -> Result<TcpStream> {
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

pub(super) async fn spawn_tunnel(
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

