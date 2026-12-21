use super::latency::is_private_or_special_ip;
use super::MetricsSamplerState;
use crate::models::{DiskUsageItem, GpuUsageItem, NicThroughput, TopProcessItem};
use std::collections::{HashMap, HashSet};
use std::net::IpAddr;
use std::time::Instant;

pub(super) fn split_sections(raw: &str) -> HashMap<String, String> {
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

pub(super) fn format_uptime(secs: f64) -> String {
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

pub(super) async fn parse_cpu_pct(sampler: &MetricsSamplerState, session_id: &str, line: &str) -> f64 {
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

pub(super) fn parse_meminfo(raw: &str) -> (f64, f64, f64, f64, f64, f64) {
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

pub(super) async fn parse_net_dev(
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
pub(super) fn prioritize_nics(nics: &mut [NicThroughput], net_meta: &str) {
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

pub(super) fn parse_gpus(raw: &str) -> Vec<GpuUsageItem> {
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

pub(super) fn parse_disks(raw: &str) -> Vec<DiskUsageItem> {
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

pub(super) fn parse_top_procs(raw: &str) -> Vec<TopProcessItem> {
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
