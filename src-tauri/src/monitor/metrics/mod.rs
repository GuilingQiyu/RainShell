mod latency;
mod parsers;

pub use latency::measure_session_latency;

use crate::models::{ServerMetrics, SystemInfoDetail};
use crate::ssh::session::SessionManager;
use anyhow::Result;
use parsers::{
    format_uptime, parse_cpu_pct, parse_disks, parse_gpus, parse_meminfo, parse_net_dev,
    parse_top_procs, prioritize_nics, split_sections,
};
use std::collections::HashMap;
use std::time::Instant;
use tokio::sync::Mutex;

#[derive(Default)]
pub struct MetricsSamplerState {
    pub(super) prev_cpu: Mutex<HashMap<String, (u64, u64)>>,
    pub(super) prev_net: Mutex<HashMap<String, (Instant, HashMap<String, (u64, u64)>)>>,
}

impl MetricsSamplerState {
    pub async fn remove_session(&self, session_id: &str) {
        self.prev_cpu.lock().await.remove(session_id);
        self.prev_net.lock().await.remove(session_id);
    }
}

/// Measures real end-to-end RTT over the active SSH connection (channel open/close).
/// Avoids false ~0.5ms readings when local TUN/proxy intercepts raw TCP SYN or Fake-IP DNS.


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

