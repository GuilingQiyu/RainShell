use crate::ssh::session::ActiveSshSession;
use regex::Regex;
use std::net::IpAddr;
use std::time::{Duration, Instant};
use tokio::net::TcpStream;
use tokio::process::Command;

async fn measure_ssh_rtt(session: &ActiveSshSession) -> Option<f64> {
    if let Some(ms) = session.probe_pool.ping_rtt(&session.handle).await {
        return Some(ms);
    }
    let start = Instant::now();
    let res = tokio::time::timeout(Duration::from_secs(3), async {
        if let Ok(ch) = session.handle.channel_open_session().await {
            let _ = ch.close().await;
            true
        } else {
            false
        }
    })
    .await;
    if matches!(res, Ok(true)) {
        let ms = start.elapsed().as_secs_f64() * 1000.0;
        Some((ms * 10.0).round() / 10.0)
    } else {
        None
    }
}

fn is_fake_or_tunnel_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let o = v4.octets();
            // RFC 2544 / Mihomo Fake-IP 198.18.0.0/15
            o[0] == 198 && (o[1] == 18 || o[1] == 19)
        }
        IpAddr::V6(v6) => {
            // Mihomo IPv6 Fake-IP prefix fdfe:dcba:9876::/48
            let s = v6.segments();
            s[0] == 0xfdfe && s[1] == 0xdcba && s[2] == 0x9876
        }
    }
}

pub(super) fn is_private_or_special_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let o = v4.octets();
            v4.is_private()
                || v4.is_loopback()
                || v4.is_link_local()
                || v4.is_multicast()
                || v4.is_unspecified()
                || (o[0] == 100 && (o[1] & 0b1100_0000) == 64)
                || (o[0] == 198 && (o[1] == 18 || o[1] == 19))
        }
        IpAddr::V6(v6) => {
            let s = v6.segments();
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || (s[0] & 0xfe00) == 0xfc00
                || (s[0] & 0xffc0) == 0xfe80
                || (s[0] == 0xfdfe && s[1] == 0xdcba)
        }
    }
}

/// Measures latency accurately under both direct connections, zh_CN locales, and local TUN proxies.
pub async fn measure_session_latency(session: &ActiveSshSession) -> (Option<f64>, String) {
    let host = session.profile.host.as_str();
    let port = session.profile.port;

    if session.profile.proxy.enabled && !session.profile.proxy.host.is_empty() {
        if let Some(ms) = measure_ssh_rtt(session).await {
            return (Some(ms), "SSH".into());
        }
        return (None, "Timeout".into());
    }

    let resolved_ips: Vec<IpAddr> = tokio::net::lookup_host((host, port))
        .await
        .map(|addrs| addrs.map(|a| a.ip()).collect())
        .unwrap_or_default();

    if resolved_ips.iter().copied().any(is_fake_or_tunnel_ip) {
        if let Some(ms) = measure_ssh_rtt(session).await {
            return (Some(ms), "SSH".into());
        }
    }

    // Back off local ICMP ping when the remote drops ICMP; re-probe once every 30 cycles.
    let streak = session
        .icmp_fail_streak
        .load(std::sync::atomic::Ordering::Relaxed);
    let skip_icmp = streak >= 2 && streak < 32;
    if skip_icmp {
        session
            .icmp_fail_streak
            .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        if let Some(ms) = measure_ssh_rtt(session).await {
            return (Some(ms), "SSH".into());
        }
        return (None, "Timeout".into());
    }

    let mut ping_cmd = Command::new("ping");
    crate::platform::configure_tokio_command(&mut ping_cmd);
    if cfg!(target_os = "windows") {
        ping_cmd.args(["-n", "1", "-w", "1000", host]);
    } else if cfg!(target_os = "macos") {
        // BSD/macOS ping -W expects milliseconds
        ping_cmd.args(["-c", "1", "-W", "1000", host]);
    } else {
        ping_cmd.args(["-c", "1", "-W", "1", host]);
    }

    let ping_out = tokio::time::timeout(Duration::from_millis(1600), ping_cmd.output()).await;

    if let Ok(Ok(output)) = ping_out {
        if output.status.success() {
            let stdout = String::from_utf8_lossy(&output.stdout);
            if let Some(rounded) = parse_ping_rtt_ms(&stdout) {
                session
                    .icmp_fail_streak
                    .store(0, std::sync::atomic::Ordering::Relaxed);
                let is_public = resolved_ips.iter().any(|ip| !is_private_or_special_ip(*ip));
                if is_public && rounded < 1.0 {
                    if let Some(ssh_ms) = measure_ssh_rtt(session).await {
                        if ssh_ms > 2.0 {
                            return (Some(ssh_ms), "SSH".into());
                        }
                    }
                }
                return (Some(rounded), "ICMP".into());
            }
        }
    }

    if streak >= 32 {
        session
            .icmp_fail_streak
            .store(2, std::sync::atomic::Ordering::Relaxed);
    } else {
        session
            .icmp_fail_streak
            .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    }

    // Prefer SSH channel RTT over raw TCP handshake so local transparent TUN proxies don't spoof 0.5ms
    if let Some(ms) = measure_ssh_rtt(session).await {
        return (Some(ms), "SSH".into());
    }

    let start = Instant::now();
    if tokio::time::timeout(Duration::from_secs(3), TcpStream::connect((host, port)))
        .await
        .map(|r| r.is_ok())
        .unwrap_or(false)
    {
        let ms = start.elapsed().as_secs_f64() * 1000.0;
        return (Some((ms * 10.0).round() / 10.0), "TCP".into());
    }

    (None, "Timeout".into())
}

fn parse_ping_rtt_ms(stdout: &str) -> Option<f64> {
    let re = Regex::new(r"(?i)(?:time|时间)?([=<])\s*([0-9.]+)\s*ms").ok()?;
    for line in stdout.lines() {
        let lower = line.to_ascii_lowercase();
        // Skip summary lines if per-packet line matched earlier, or accept standard RTT tokens
        if let Some(caps) = re.captures(line) {
            let op = &caps[1];
            if let Ok(ms) = caps[2].parse::<f64>() {
                if op == "<" && ms <= 1.0 {
                    return Some(0.5);
                }
                if lower.contains("ttl") || lower.contains("time") || line.contains("ms") {
                    return Some((ms * 10.0).round() / 10.0);
                }
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_ping_rtt_ms_cross_platform() {
        assert_eq!(
            parse_ping_rtt_ms("64 bytes from 1.1.1.1: icmp_seq=1 ttl=56 time=12.34 ms"),
            Some(12.3)
        );
        assert_eq!(
            parse_ping_rtt_ms("64 bytes from 1.1.1.1: icmp_seq=0 ttl=56 time=8.765 ms"),
            Some(8.8)
        );
        assert_eq!(
            parse_ping_rtt_ms("Reply from 192.168.1.1: bytes=32 time<1ms TTL=64"),
            Some(0.5)
        );
        assert_eq!(
            parse_ping_rtt_ms("来自 10.0.0.1 的回复: 字节=32 时间=14ms TTL=64"),
            Some(14.0)
        );
    }
}
