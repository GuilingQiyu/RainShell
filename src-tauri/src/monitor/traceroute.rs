use crate::models::{TracerouteHop, TracerouteReport};
use anyhow::Result;
use regex::Regex;
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::net::{IpAddr, ToSocketAddrs};
use std::time::Duration;
use tokio::process::Command;
use tokio::task::JoinSet;

#[derive(Debug, Deserialize)]
struct IpApiResp {
    status: Option<String>,
    country: Option<String>,
    #[serde(rename = "regionName")]
    region_name: Option<String>,
    city: Option<String>,
    isp: Option<String>,
    org: Option<String>,
    #[serde(rename = "as")]
    asn: Option<String>,
}

/// FIX #4 (FinalShell Traceroute showing all `*` and `0.0.0.0-255.255.255.255 IANA-BLK`):
/// On Linux without root raw sockets, FinalShell's built-in traceroute fails every hop.
/// RainShell cascades through:
///   1. `mtr -n -c 3 --report --report-wide <host>` (preferred, gives accurate loss% + RTT)
///   2. `traceroute -n -q 1 -w 2 <host>` (UDP unprivileged by default on Linux!)
///   3. `tracepath -n <host>` (preinstalled in iputils on openSUSE/Debian/Ubuntu, zero privileges needed!)
/// Then enriches each hop IP + target IP with real GeoIP/ASN & RDAP WHOIS metadata.
pub async fn run_traceroute(target_host: &str) -> Result<TracerouteReport> {
    let resolved_ip = format!("{target_host}:22")
        .to_socket_addrs()
        .ok()
        .and_then(|mut it| it.next())
        .map(|s| s.ip().to_string())
        .unwrap_or_else(|| target_host.to_string());

    let (method, mut hops) = if let Ok(h) = try_mtr(target_host).await {
        ("mtr".into(), h)
    } else if let Ok(h) = try_traceroute(target_host).await {
        ("traceroute".into(), h)
    } else if let Ok(h) = try_tracepath(target_host).await {
        ("tracepath".into(), h)
    } else {
        ("unavailable".into(), vec![])
    };

    // Enrich hops with GeoIP + ASN concurrently (deduplicated, capped timeout)
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(4))
        .build()?;

    let mut unique_ips = HashSet::new();
    for hop in &mut hops {
        if is_private_ip(&hop.ip) {
            hop.location = "局域网 / 内网路由".into();
        } else if hop.ip != "*" {
            unique_ips.insert(hop.ip.clone());
        }
    }

    let mut join_set = JoinSet::new();
    for ip in unique_ips {
        let c = client.clone();
        join_set.spawn(async move {
            let geo = lookup_ip_geo(&c, &ip).await;
            (ip, geo)
        });
    }

    let mut geo_map: HashMap<String, (String, String)> = HashMap::new();
    while let Some(res) = join_set.join_next().await {
        if let Ok((ip, Some(geo))) = res {
            geo_map.insert(ip, geo);
        }
    }

    for hop in &mut hops {
        if let Some((loc, asn)) = geo_map.get(&hop.ip) {
            hop.location = loc.clone();
            hop.asn = asn.clone();
        }
    }

    let whois_summary = lookup_rdap_summary(&client, &resolved_ip).await;

    Ok(TracerouteReport {
        target_host: target_host.to_string(),
        resolved_ip,
        method,
        hops,
        whois_summary,
    })
}

async fn try_mtr(host: &str) -> Result<Vec<TracerouteHop>> {
    let out = tokio::time::timeout(
        Duration::from_secs(20),
        Command::new("mtr")
            .env("LC_ALL", "C")
            .args(["-n", "-c", "2", "--report", "--report-wide", host])
            .output(),
    )
    .await??;
    if !out.status.success() {
        anyhow::bail!("mtr failed");
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let re = Regex::new(r"^\s*(\d+)\.\|--\s+(\S+)\s+([0-9.]+)%\s+\d+\s+[0-9.]+\s+([0-9.]+)").unwrap();
    let mut hops = Vec::new();
    for line in text.lines() {
        if let Some(c) = re.captures(line) {
            let ip = if &c[2] == "???" { "*" } else { &c[2] };
            hops.push(TracerouteHop {
                hop: c[1].parse().unwrap_or(0),
                ip: ip.to_string(),
                rtt_ms: if ip == "*" { None } else { c[4].parse().ok() },
                loss_pct: c[3].parse().unwrap_or(0.0),
                location: String::new(),
                asn: String::new(),
            });
        }
    }
    if hops.is_empty() {
        anyhow::bail!("empty mtr output");
    }
    Ok(hops)
}

async fn try_traceroute(host: &str) -> Result<Vec<TracerouteHop>> {
    let out = tokio::time::timeout(
        Duration::from_secs(20),
        Command::new("traceroute")
            .env("LC_ALL", "C")
            .args(["-n", "-m", "24", "-q", "1", "-w", "2", host])
            .output(),
    )
    .await??;
    if !out.status.success() {
        anyhow::bail!("traceroute failed");
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let re = Regex::new(r"^\s*(\d+)\s+(\S+)(?:\s+([0-9.]+)\s*ms)?").unwrap();
    let mut hops = Vec::new();
    for line in text.lines().skip(1) {
        if let Some(c) = re.captures(line) {
            let ip = c[2].to_string();
            let is_star = ip == "*";
            hops.push(TracerouteHop {
                hop: c[1].parse().unwrap_or(0),
                ip,
                rtt_ms: c.get(3).and_then(|m| m.as_str().parse().ok()),
                loss_pct: if is_star { 100.0 } else { 0.0 },
                location: String::new(),
                asn: String::new(),
            });
        }
    }
    if hops.is_empty() {
        anyhow::bail!("empty traceroute output");
    }
    Ok(hops)
}

async fn try_tracepath(host: &str) -> Result<Vec<TracerouteHop>> {
    let out = tokio::time::timeout(
        Duration::from_secs(20),
        Command::new("tracepath")
            .env("LC_ALL", "C")
            .args(["-n", "-m", "24", host])
            .output(),
    )
    .await??;
    if !out.status.success() {
        anyhow::bail!("tracepath failed");
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let re = Regex::new(r"^\s*(\d+):\s+(\S+)\s+([0-9.]+)ms").unwrap();
    let mut hops = Vec::new();
    for line in text.lines() {
        if let Some(c) = re.captures(line) {
            let ip = c[2].to_string();
            hops.push(TracerouteHop {
                hop: c[1].parse().unwrap_or(0),
                ip,
                rtt_ms: c[3].parse().ok(),
                loss_pct: 0.0,
                location: String::new(),
                asn: String::new(),
            });
        }
    }
    if hops.is_empty() {
        anyhow::bail!("empty tracepath output");
    }
    Ok(hops)
}

async fn lookup_ip_geo(client: &reqwest::Client, ip: &str) -> Option<(String, String)> {
    let url = format!("http://ip-api.com/json/{ip}?lang=zh-CN&fields=status,country,regionName,city,isp,org,as");
    let resp = client.get(url).send().await.ok()?.json::<IpApiResp>().await.ok()?;
    if resp.status.as_deref() != Some("success") {
        return None;
    }
    let loc = [resp.country, resp.region_name, resp.city, resp.isp]
        .into_iter()
        .flatten()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
    let asn = resp.asn.or(resp.org).unwrap_or_default();
    Some((loc, asn))
}

async fn lookup_rdap_summary(client: &reqwest::Client, ip: &str) -> String {
    if is_private_ip(ip) {
        return format!("IP {ip} 属于私网地址段 (RFC 1918 / RFC 6598)");
    }
    let url = format!("https://rdap.arin.net/registry/ip/{ip}");
    if let Ok(resp) = client.get(url).send().await {
        if let Ok(val) = resp.json::<serde_json::Value>().await {
            let name = val.get("name").and_then(|v| v.as_str()).unwrap_or("-");
            let start = val.get("startAddress").and_then(|v| v.as_str()).unwrap_or("-");
            let end = val.get("endAddress").and_then(|v| v.as_str()).unwrap_or("-");
            let country = val.get("country").and_then(|v| v.as_str()).unwrap_or("-");
            let handle = val.get("handle").and_then(|v| v.as_str()).unwrap_or("-");
            return format!(
                "IP: {ip}\nNetwork: {name} ({handle})\nCIDR Range: {start} - {end}\nCountry: {country}"
            );
        }
    }
    format!("IP: {ip} (RDAP 查询超时或不可达)")
}

fn is_private_ip(ip: &str) -> bool {
    let Ok(addr) = ip.parse::<IpAddr>() else {
        return false;
    };
    match addr {
        IpAddr::V4(v4) => {
            v4.is_private()
                || v4.is_loopback()
                || v4.is_link_local()
                || (v4.octets()[0] == 100 && (v4.octets()[1] & 0b1100_0000) == 64)
        }
        IpAddr::V6(v6) => {
            v6.is_loopback()
                || (v6.segments()[0] & 0xfe00) == 0xfc00
                || (v6.segments()[0] & 0xffc0) == 0xfe80
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_is_private_ip() {
        assert!(is_private_ip("10.0.0.1"));
        assert!(is_private_ip("172.16.5.4"));
        assert!(is_private_ip("172.31.255.1"));
        assert!(!is_private_ip("172.32.0.1"));
        assert!(!is_private_ip("172.2.0.1"));
        assert!(is_private_ip("100.64.1.2"));
        assert!(is_private_ip("192.168.1.1"));
        assert!(!is_private_ip("8.8.8.8"));
        assert!(is_private_ip("::1"));
    }
}
