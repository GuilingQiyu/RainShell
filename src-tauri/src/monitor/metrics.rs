use crate::models::{
    DiskUsageItem, GpuUsageItem, NicThroughput, ServerMetrics, SystemInfoDetail, TopProcessItem,
};
use crate::ssh::session::{ActiveSshSession, SessionManager};
use anyhow::Result;
use regex::Regex;
use std::collections::{HashMap, HashSet};
use std::net::IpAddr;
use std::time::{Duration, Instant};
use tokio::net::TcpStream;
use tokio::process::Command;
use tokio::sync::Mutex;

#[derive(Default)]
pub struct MetricsSamplerState {
    prev_cpu: Mutex<HashMap<String, (u64, u64)>>,
    prev_net: Mutex<HashMap<String, (Instant, HashMap<String, (u64, u64)>)>>,
}

impl MetricsSamplerState {
    pub async fn remove_session(&self, session_id: &str) {
        self.prev_cpu.lock().await.remove(session_id);
        self.prev_net.lock().await.remove(session_id);
    }
}

/// Measures real end-to-end RTT over the active SSH connection (channel open/close).
/// Avoids false ~0.5ms readings when local TUN/proxy intercepts raw TCP SYN or Fake-IP DNS.
async fn measure_ssh_rtt(session: &ActiveSshSession) -> Option<f64> {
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

fn is_private_or_special_ip(ip: IpAddr) -> bool {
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

    let mut ping_cmd = Command::new("ping");
    crate::platform::configure_tokio_command(&mut ping_cmd);
    if cfg!(target_os = "windows") {
        ping_cmd.args(["-n", "1", "-w", "2000", host]);
    } else if cfg!(target_os = "macos") {
        // BSD/macOS ping -W expects milliseconds
        ping_cmd.args(["-c", "1", "-W", "2000", host]);
    } else {
        ping_cmd.args(["-c", "1", "-W", "2", host]);
    }

    let ping_out = tokio::time::timeout(Duration::from_secs(3), ping_cmd.output()).await;

    if let Ok(Ok(output)) = ping_out {
        if output.status.success() {
            let stdout = String::from_utf8_lossy(&output.stdout);
            if let Some(rounded) = parse_ping_rtt_ms(&stdout) {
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

pub struct MetricsProbeOptions {
    pub include_top_processes: bool,
    pub include_gpu: bool,
    pub include_disks: bool,
}

impl Default for MetricsProbeOptions {
    fn default() -> Self {
        Self {
            include_top_processes: true,
            include_gpu: true,
            include_disks: true,
        }
    }
}

pub async fn collect_metrics(
    manager: &SessionManager,
    sampler: &MetricsSamplerState,
    session_id: &str,
    opts: MetricsProbeOptions,
) -> Result<ServerMetrics> {
    let session = manager.get(session_id).await?;
    let host = session.profile.host.clone();

    if session.profile.advanced.disable_monitor {
        let (ping_ms, ping_method) = measure_session_latency(&session).await;
        return Ok(ServerMetrics {
            host,
            uptime_text: "监控已禁用".into(),
            load_avg: [0.0, 0.0, 0.0],
            cpu_pct: 0.0,
            mem_used_mb: 0.0,
            mem_total_mb: 0.0,
            mem_pct: 0.0,
            swap_used_mb: 0.0,
            swap_total_mb: 0.0,
            swap_pct: 0.0,
            gpus: vec![],
            top_processes: vec![],
            nics: vec![],
            disks: vec![],
            ping_ms,
            ping_method,
        });
    }

    let mut probe_script = String::from(
        r#"SELF_PID=$$
PARENT_PID=${PPID:-0}
echo "===UPTIME==="; cat /proc/uptime
echo "===LOAD==="; cat /proc/loadavg
echo "===CPU==="; head -n 1 /proc/stat
echo "===MEM==="; cat /proc/meminfo
echo "===NET==="; cat /proc/net/dev
echo "===NET_META==="; ip -o route show default 2>/dev/null; echo "---ADDR---"; ip -o addr show scope global 2>/dev/null
"#,
    );
    if opts.include_disks {
        probe_script.push_str(
            "echo \"===DISK===\"; df -B1 -P -x tmpfs -x devtmpfs -x squashfs 2>/dev/null || df -B1 -P\n",
        );
    }
    if opts.include_gpu {
        probe_script.push_str(
            "echo \"===GPU===\"; if command -v nvidia-smi >/dev/null 2>&1; then nvidia-smi --query-gpu=index,name,utilization.gpu,memory.used,memory.total --format=csv,noheader,nounits 2>/dev/null | sed 's/^/NV|/'; fi; for g in /sys/class/drm/card[0-9]*/device/gpu_busy_percent; do [ -r \"$g\" ] || continue; d=$(dirname \"$g\"); c=$(basename \"$(dirname \"$d\")\"); u=$(cat \"$g\" 2>/dev/null || echo 0); mu=$(cat \"$d/mem_info_vram_used\" 2>/dev/null || echo 0); mt=$(cat \"$d/mem_info_vram_total\" 2>/dev/null || echo 0); echo \"DRM|$c|$u|$mu|$mt\"; done\n",
        );
    }
    if opts.include_top_processes {
        probe_script.push_str(
            "echo \"===TOP===\"; LC_ALL=C ps -eo pid=,rss=,pcpu=,comm= --sort=-pcpu 2>/dev/null | awk -v sp=\"$SELF_PID\" -v pp=\"$PARENT_PID\" '$1 == sp || $1 == pp || $4 == \"ps\" || $4 == \"awk\" { next } count < 15 { print; count++ }'\n",
        );
    }

    let (raw_res, (ping_ms, ping_method)) = tokio::join!(
        manager.exec_command(session_id, &probe_script),
        measure_session_latency(&session)
    );
    let raw = raw_res?;
    let sections = split_sections(&raw);

    let uptime_secs = sections
        .get("UPTIME")
        .and_then(|s| s.split_whitespace().next())
        .and_then(|v| v.parse::<f64>().ok())
        .unwrap_or(0.0);
    let uptime_text = format_uptime(uptime_secs);

    let load_parts: Vec<f64> = sections
        .get("LOAD")
        .map(|s| {
            s.split_whitespace()
                .take(3)
                .filter_map(|v| v.parse::<f64>().ok())
                .collect()
        })
        .unwrap_or_default();
    let load_avg = [
        *load_parts.first().unwrap_or(&0.0),
        *load_parts.get(1).unwrap_or(&0.0),
        *load_parts.get(2).unwrap_or(&0.0),
    ];

    let cpu_pct = parse_cpu_pct(
        sampler,
        session_id,
        sections.get("CPU").map(String::as_str).unwrap_or(""),
    )
    .await;

    let (mem_used_mb, mem_total_mb, mem_pct, swap_used_mb, swap_total_mb, swap_pct) =
        parse_meminfo(sections.get("MEM").map(String::as_str).unwrap_or(""));

    let mut nics = parse_net_dev(
        sampler,
        session_id,
        sections.get("NET").map(String::as_str).unwrap_or(""),
    )
    .await;
    prioritize_nics(
        &mut nics,
        sections.get("NET_META").map(String::as_str).unwrap_or(""),
    );

    let gpus = parse_gpus(sections.get("GPU").map(String::as_str).unwrap_or(""));
    let disks = parse_disks(sections.get("DISK").map(String::as_str).unwrap_or(""));
    let top_processes = parse_top_procs(sections.get("TOP").map(String::as_str).unwrap_or(""));

    Ok(ServerMetrics {
        host,
        uptime_text,
        load_avg,
        cpu_pct,
        mem_used_mb,
        mem_total_mb,
        mem_pct,
        swap_used_mb,
        swap_total_mb,
        swap_pct,
        gpus,
        top_processes,
        nics,
        disks,
        ping_ms,
        ping_method,
    })
}

/// Collects detailed hardware, OS, virtualization, and IP metadata for the remote host.
pub async fn collect_system_info(
    manager: &SessionManager,
    session_id: &str,
) -> Result<SystemInfoDetail> {
    let script = r#"
echo "===HOST==="; hostname
echo "===OS==="; grep -E '^PRETTY_NAME=' /etc/os-release 2>/dev/null | cut -d= -f2- | tr -d '"'
echo "===KERNEL==="; uname -r
echo "===ARCH==="; uname -m
echo "===CPU_MODEL==="; grep -m1 'model name' /proc/cpuinfo | cut -d: -f2-
echo "===CPU_CORES==="; nproc 2>/dev/null || grep -c '^processor' /proc/cpuinfo
echo "===MEM==="; cat /proc/meminfo
echo "===VIRT==="; systemd-detect-virt 2>/dev/null || echo "unknown"
echo "===IPS==="; hostname -I 2>/dev/null || ip -o -4 addr show | awk '{print $4}'
echo "===UPTIME==="; cat /proc/uptime
"#;
    let raw = manager.exec_command(session_id, script).await?;
    let s = split_sections(&raw);
    let (_, mem_total_mb, _, _, swap_total_mb, _) =
        parse_meminfo(s.get("MEM").map(String::as_str).unwrap_or(""));
    let uptime_secs = s
        .get("UPTIME")
        .and_then(|v| v.split_whitespace().next())
        .and_then(|v| v.parse::<f64>().ok())
        .unwrap_or(0.0);

    Ok(SystemInfoDetail {
        hostname: s.get("HOST").cloned().unwrap_or_default().trim().to_string(),
        os_pretty_name: s
            .get("OS")
            .cloned()
            .filter(|v| !v.trim().is_empty())
            .unwrap_or_else(|| "Linux".into())
            .trim()
            .to_string(),
        kernel: s.get("KERNEL").cloned().unwrap_or_default().trim().to_string(),
        arch: s.get("ARCH").cloned().unwrap_or_default().trim().to_string(),
        cpu_model: s
            .get("CPU_MODEL")
            .cloned()
            .unwrap_or_else(|| "Unknown CPU".into())
            .trim()
            .to_string(),
        cpu_cores: s
            .get("CPU_CORES")
            .and_then(|v| v.trim().parse::<u32>().ok())
            .unwrap_or(1),
        mem_total_mb,
        swap_total_mb,
        virtualization: s
            .get("VIRT")
            .cloned()
            .unwrap_or_else(|| "none".into())
            .trim()
            .to_string(),
        ip_addresses: s
            .get("IPS")
            .map(|v| v.split_whitespace().map(str::to_string).collect())
            .unwrap_or_default(),
        uptime_text: format_uptime(uptime_secs),
    })
}

fn split_sections(raw: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let mut current = String::new();
    for line in raw.lines() {
        if let Some(tag) = line.strip_prefix("===").and_then(|r| r.strip_suffix("===")) {
            current = tag.to_string();
            map.entry(current.clone()).or_insert_with(String::new);
        } else if !current.is_empty() {
            if let Some(buf) = map.get_mut(&current) {
                buf.push_str(line);
                buf.push('\n');
            }
        }
    }
    map
}

fn format_uptime(secs: f64) -> String {
    let total = secs as u64;
    let days = total / 86400;
    let hours = (total % 86400) / 3600;
    let mins = (total % 3600) / 60;
    if days > 0 {
        format!("{days} 天 {hours} 小时")
    } else if hours > 0 {
        format!("{hours} 小时 {mins} 分钟")
    } else {
        format!("{mins} 分钟")
    }
}

async fn parse_cpu_pct(sampler: &MetricsSamplerState, session_id: &str, line: &str) -> f64 {
    let nums: Vec<u64> = line
        .split_whitespace()
        .skip(1)
        .filter_map(|v| v.parse::<u64>().ok())
        .collect();
    if nums.len() < 4 {
        return 0.0;
    }
    let idle = nums[3] + nums.get(4).copied().unwrap_or(0);
    let total: u64 = nums.iter().sum();

    let mut guard = sampler.prev_cpu.lock().await;
    let pct = if let Some((prev_idle, prev_total)) = guard.get(session_id) {
        let d_total = total.saturating_sub(*prev_total);
        let d_idle = idle.saturating_sub(*prev_idle);
        if d_total > 0 {
            ((d_total - d_idle) as f64 / d_total as f64) * 100.0
        } else {
            0.0
        }
    } else {
        0.0
    };
    guard.insert(session_id.to_string(), (idle, total));
    (pct * 10.0).round() / 10.0
}

fn parse_meminfo(raw: &str) -> (f64, f64, f64, f64, f64, f64) {
    let mut vals: HashMap<&str, u64> = HashMap::new();
    for line in raw.lines() {
        let mut parts = line.split_whitespace();
        if let (Some(k), Some(v)) = (parts.next(), parts.next()) {
            if let Ok(kb) = v.parse::<u64>() {
                vals.insert(k.trim_end_matches(':'), kb);
            }
        }
    }
    let mem_total_kb = *vals.get("MemTotal").unwrap_or(&0);
    let mem_avail_kb = vals
        .get("MemAvailable")
        .copied()
        .unwrap_or_else(|| *vals.get("MemFree").unwrap_or(&0) + *vals.get("Cached").unwrap_or(&0));
    let mem_used_kb = mem_total_kb.saturating_sub(mem_avail_kb);

    let swap_total_kb = *vals.get("SwapTotal").unwrap_or(&0);
    let swap_free_kb = *vals.get("SwapFree").unwrap_or(&0);
    let swap_used_kb = swap_total_kb.saturating_sub(swap_free_kb);

    let mem_total_mb = mem_total_kb as f64 / 1024.0;
    let mem_used_mb = mem_used_kb as f64 / 1024.0;
    let mem_pct = if mem_total_kb > 0 {
        (mem_used_kb as f64 / mem_total_kb as f64) * 100.0
    } else {
        0.0
    };

    let swap_total_mb = swap_total_kb as f64 / 1024.0;
    let swap_used_mb = swap_used_kb as f64 / 1024.0;
    let swap_pct = if swap_total_kb > 0 {
        (swap_used_kb as f64 / swap_total_kb as f64) * 100.0
    } else {
        0.0
    };

    (
        (mem_used_mb * 10.0).round() / 10.0,
        (mem_total_mb * 10.0).round() / 10.0,
        (mem_pct * 10.0).round() / 10.0,
        (swap_used_mb * 10.0).round() / 10.0,
        (swap_total_mb * 10.0).round() / 10.0,
        (swap_pct * 10.0).round() / 10.0,
    )
}

async fn parse_net_dev(
    sampler: &MetricsSamplerState,
    session_id: &str,
    raw: &str,
) -> Vec<NicThroughput> {
    let mut current: HashMap<String, (u64, u64)> = HashMap::new();
    for line in raw.lines().skip(2) {
        if let Some((iface, rest)) = line.split_once(':') {
            let name = iface.trim().to_string();
            if name == "lo" {
                continue;
            }
            let cols: Vec<u64> = rest
                .split_whitespace()
                .filter_map(|v| v.parse::<u64>().ok())
                .collect();
            if cols.len() >= 9 {
                current.insert(name, (cols[0], cols[8]));
            }
        }
    }

    let now = Instant::now();
    let mut guard = sampler.prev_net.lock().await;
    let mut result = Vec::new();
    if let Some((prev_time, prev_map)) = guard.get(session_id) {
        let dt = now.duration_since(*prev_time).as_secs_f64().max(0.1);
        for (name, (rx, tx)) in &current {
            let (prx, ptx) = prev_map.get(name).copied().unwrap_or((*rx, *tx));
            result.push(NicThroughput {
                name: name.clone(),
                rx_bytes_per_sec: (rx.saturating_sub(prx) as f64 / dt) as u64,
                tx_bytes_per_sec: (tx.saturating_sub(ptx) as f64 / dt) as u64,
            });
        }
    } else {
        for name in current.keys() {
            result.push(NicThroughput {
                name: name.clone(),
                rx_bytes_per_sec: 0,
                tx_bytes_per_sec: 0,
            });
        }
    }
    result.sort_by(|a, b| a.name.cmp(&b.name));
    guard.insert(session_id.to_string(), (now, current));
    result
}

fn is_virtual_nic(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.starts_with("docker")
        || lower.starts_with("br-")
        || lower.starts_with("veth")
        || lower.starts_with("virbr")
        || lower.starts_with("cni")
        || lower.starts_with("flannel")
        || lower.starts_with("cali")
        || lower.starts_with("kube")
        || lower.starts_with("tun")
        || lower.starts_with("tap")
        || lower.starts_with("wg")
        || lower.starts_with("tailscale")
        || lower.starts_with("zt")
        || lower.starts_with("utun")
        || lower.starts_with("mihomo")
        || lower.starts_with("dummy")
}

fn is_likely_physical_nic(name: &str) -> bool {
    name.starts_with("eth")
        || name.starts_with("en")
        || name.starts_with("em")
        || name.starts_with("wl")
        || name.starts_with("p")
}

/// Sorts NICs so that public-IP / default-route physical NICs appear first.
fn prioritize_nics(nics: &mut [NicThroughput], net_meta: &str) {
    let mut default_ifaces: HashSet<String> = HashSet::new();
    let mut public_ip_ifaces: HashSet<String> = HashSet::new();
    let mut global_ip_ifaces: HashSet<String> = HashSet::new();

    let mut in_addr_section = false;
    for line in net_meta.lines() {
        let trimmed = line.trim();
        if trimmed == "---ADDR---" {
            in_addr_section = true;
            continue;
        }
        if trimmed.is_empty() {
            continue;
        }
        let parts: Vec<&str> = trimmed.split_whitespace().collect();
        if !in_addr_section {
            // `ip -o route show default`: "... dev eth0 ..."
            for win in parts.windows(2) {
                if win[0] == "dev" {
                    default_ifaces.insert(win[1].to_string());
                }
            }
        } else if parts.len() >= 4 {
            // `ip -o addr show scope global`: "2: eth0    inet 1.2.3.4/24 ..."
            let iface = parts[1].trim_end_matches(':').split('@').next().unwrap_or(parts[1]);
            for (idx, token) in parts.iter().enumerate() {
                if (*token == "inet" || *token == "inet6") && idx + 1 < parts.len() {
                    let ip_str = parts[idx + 1].split('/').next().unwrap_or("");
                    if let Ok(ip) = ip_str.parse::<IpAddr>() {
                        global_ip_ifaces.insert(iface.to_string());
                        if !is_private_or_special_ip(ip) {
                            public_ip_ifaces.insert(iface.to_string());
                        }
                    }
                }
            }
        }
    }

    let score = |nic: &NicThroughput| -> (u8, u64) {
        let is_virt = is_virtual_nic(&nic.name);
        let has_pub = public_ip_ifaces.contains(&nic.name);
        let has_default = default_ifaces.contains(&nic.name);
        let has_global = global_ip_ifaces.contains(&nic.name);
        let tier = if !is_virt && has_pub && has_default {
            6
        } else if !is_virt && has_pub {
            5
        } else if !is_virt && has_default {
            4
        } else if !is_virt && has_global {
            3
        } else if !is_virt && is_likely_physical_nic(&nic.name) {
            2
        } else if !is_virt {
            1
        } else {
            0
        };
        (tier, nic.rx_bytes_per_sec + nic.tx_bytes_per_sec)
    };

    nics.sort_by(|a, b| score(b).cmp(&score(a)).then_with(|| a.name.cmp(&b.name)));
}

fn parse_gpus(raw: &str) -> Vec<GpuUsageItem> {
    let mut gpus = Vec::new();
    let mut has_nvidia = false;

    for line in raw.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("NV|") {
            let cols: Vec<&str> = rest.split(',').map(str::trim).collect();
            if cols.len() < 5 {
                continue;
            }
            let index = cols[0].parse::<u32>().unwrap_or(gpus.len() as u32);
            let name = cols[1].to_string();
            let util_pct = cols[2].parse::<f64>().unwrap_or(0.0).clamp(0.0, 100.0);
            let vram_used_mb = cols[3].parse::<f64>().unwrap_or(0.0).max(0.0);
            let vram_total_mb = cols[4].parse::<f64>().unwrap_or(0.0).max(0.0);
            let vram_pct = if vram_total_mb > 0.0 {
                ((vram_used_mb / vram_total_mb) * 1000.0).round() / 10.0
            } else {
                0.0
            };
            has_nvidia = true;
            gpus.push(GpuUsageItem {
                index,
                name,
                util_pct: (util_pct * 10.0).round() / 10.0,
                vram_used_mb: (vram_used_mb * 10.0).round() / 10.0,
                vram_total_mb: (vram_total_mb * 10.0).round() / 10.0,
                vram_pct,
            });
        }
    }

    if !has_nvidia {
        for (i, line) in raw.lines().enumerate() {
            let trimmed = line.trim();
            if let Some(rest) = trimmed.strip_prefix("DRM|") {
                let cols: Vec<&str> = rest.split('|').map(str::trim).collect();
                if cols.len() < 4 {
                    continue;
                }
                let name = format!("GPU ({})", cols[0]);
                let util_pct = cols[1].parse::<f64>().unwrap_or(0.0).clamp(0.0, 100.0);
                let used_bytes = cols[2].parse::<f64>().unwrap_or(0.0).max(0.0);
                let total_bytes = cols[3].parse::<f64>().unwrap_or(0.0).max(0.0);
                let vram_used_mb = used_bytes / (1024.0 * 1024.0);
                let vram_total_mb = total_bytes / (1024.0 * 1024.0);
                let vram_pct = if vram_total_mb > 0.0 {
                    ((vram_used_mb / vram_total_mb) * 1000.0).round() / 10.0
                } else {
                    0.0
                };
                gpus.push(GpuUsageItem {
                    index: i as u32,
                    name,
                    util_pct: (util_pct * 10.0).round() / 10.0,
                    vram_used_mb: (vram_used_mb * 10.0).round() / 10.0,
                    vram_total_mb: (vram_total_mb * 10.0).round() / 10.0,
                    vram_pct,
                });
            }
        }
    }

    gpus
}

fn parse_disks(raw: &str) -> Vec<DiskUsageItem> {
    let mut items = Vec::new();
    for line in raw.lines().skip(1) {
        let cols: Vec<&str> = line.split_whitespace().collect();
        if cols.len() < 6 {
            continue;
        }
        let mount = cols[5].to_string();
        // Filter noisy systemd credential mounts that clutter FinalShell's sidebar
        if mount.starts_with("/run/credentials") {
            continue;
        }
        let total = cols[1].parse::<u64>().unwrap_or(0);
        let used = cols[2].parse::<u64>().unwrap_or(0);
        let avail = cols[3].parse::<u64>().unwrap_or(0);
        let use_pct = cols[4].trim_end_matches('%').parse::<f64>().unwrap_or(0.0);
        items.push(DiskUsageItem {
            mount,
            used_bytes: used,
            avail_bytes: avail,
            total_bytes: total,
            use_pct,
        });
    }
    items
}

fn parse_top_procs(raw: &str) -> Vec<TopProcessItem> {
    raw.lines()
        .filter_map(|line| {
            let cols: Vec<&str> = line.split_whitespace().collect();
            if cols.len() < 4 {
                return None;
            }
            Some(TopProcessItem {
                pid: cols[0].parse().ok()?,
                mem_mb: (cols[1].parse::<f64>().unwrap_or(0.0) / 1024.0 * 10.0).round() / 10.0,
                cpu_pct: cols[2].parse().unwrap_or(0.0),
                command: cols[3..].join(" "),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_split_sections_and_parsers() {
        let raw = "===MEM===\nMemTotal:       2048000 kB\nMemAvailable:   1024000 kB\nSwapTotal:      1024000 kB\nSwapFree:        512000 kB\n===DISK===\nFilesystem 1B-blocks Used Available Capacity Mounted on\n/dev/sda1 1000 400 600 40% /\n/dev/sda2 500 100 400 20% /run/credentials/systemd\n===TOP===\n123 20480 12.5 nginx worker\n";
        let sec = split_sections(raw);
        let (mu, mt, mp, su, st, sp) = parse_meminfo(sec.get("MEM").unwrap());
        assert_eq!(mt, 2000.0);
        assert_eq!(mu, 1000.0);
        assert_eq!(mp, 50.0);
        assert_eq!(st, 1000.0);
        assert_eq!(su, 500.0);
        assert_eq!(sp, 50.0);

        let disks = parse_disks(sec.get("DISK").unwrap());
        assert_eq!(disks.len(), 1);
        assert_eq!(disks[0].mount, "/");

        let top = parse_top_procs(sec.get("TOP").unwrap());
        assert_eq!(top.len(), 1);
        assert_eq!(top[0].pid, 123);
        assert_eq!(top[0].mem_mb, 20.0);
        assert_eq!(top[0].command, "nginx worker");
    }

    #[test]
    fn test_prioritize_nics_prefers_public_and_default_nic() {
        let mut nics = vec![
            NicThroughput {
                name: "br-91ab2c".into(),
                rx_bytes_per_sec: 1000,
                tx_bytes_per_sec: 1000,
            },
            NicThroughput {
                name: "docker0".into(),
                rx_bytes_per_sec: 0,
                tx_bytes_per_sec: 0,
            },
            NicThroughput {
                name: "eth0".into(),
                rx_bytes_per_sec: 500,
                tx_bytes_per_sec: 400,
            },
        ];
        let meta = "default via 47.100.1.1 dev eth0 proto static\n---ADDR---\n2: eth0 inet 47.100.1.22/24 brd 47.100.1.255 scope global eth0\n3: docker0 inet 172.17.0.1/16 scope global docker0\n";
        prioritize_nics(&mut nics, meta);
        assert_eq!(nics[0].name, "eth0");
    }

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

    #[test]
    fn test_parse_gpus_nvidia_and_drm() {
        let nv = "NV|0, NVIDIA GeForce RTX 4090, 62, 8192, 24564\nNV|1, Tesla T4, [N/A], 1024, 16384\n";
        let gpus = parse_gpus(nv);
        assert_eq!(gpus.len(), 2);
        assert_eq!(gpus[0].util_pct, 62.0);
        assert_eq!(gpus[0].vram_pct, 33.3);
        assert_eq!(gpus[1].util_pct, 0.0);
        assert_eq!(gpus[1].vram_used_mb, 1024.0);

        let drm = "DRM|card0|45|1073741824|8589934592\n";
        let amd = parse_gpus(drm);
        assert_eq!(amd.len(), 1);
        assert_eq!(amd[0].util_pct, 45.0);
        assert_eq!(amd[0].vram_used_mb, 1024.0);
        assert_eq!(amd[0].vram_total_mb, 8192.0);
        assert_eq!(amd[0].vram_pct, 12.5);
    }
}
