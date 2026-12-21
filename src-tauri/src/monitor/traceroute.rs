use crate::models::{LocalNetworkInterface, TracerouteHop, TracerouteReport};
use anyhow::{anyhow, Result};
use regex::Regex;
use serde::Deserialize;
use std::collections::{BTreeMap, HashMap, HashSet};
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

fn validate_target_host(host: &str) -> Result<()> {
    let h = host.trim();
    if h.is_empty() || h.len() > 253 || h.starts_with('-') {
        return Err(anyhow!("无效的目标主机地址"));
    }
    if !h
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b':' | b'-' | b'_'))
    {
        return Err(anyhow!("目标主机包含非法字符"));
    }
    Ok(())
}

fn validate_interface_name(iface: &str) -> Result<()> {
    let i = iface.trim();
    if i.is_empty() || i.len() > 64 || i.starts_with('-') {
        return Err(anyhow!("无效的网卡名称"));
    }
    if !i
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b':' | b'-' | b'_' | b' '))
    {
        return Err(anyhow!("网卡名称包含非法字符"));
    }
    Ok(())
}

fn is_virtual_iface_name(name: &str) -> bool {
    let l = name.to_ascii_lowercase();
    l == "lo"
        || l.starts_with("docker")
        || l.starts_with("br-")
        || l.starts_with("veth")
        || l.starts_with("virbr")
        || l.starts_with("tun")
        || l.starts_with("tap")
        || l.starts_with("utun")
        || l.starts_with("mihomo")
        || l.starts_with("clash")
        || l.starts_with("wg")
        || l.starts_with("tailscale")
        || l.starts_with("zt")
}

/// Parses Linux `ip -o addr show scope global` + `ip -o route show default`.
pub fn parse_linux_ip_addr_interfaces(addr_out: &str, route_out: &str) -> Vec<LocalNetworkInterface> {
    let mut default_devs = HashSet::new();
    for line in route_out.lines() {
        let toks: Vec<&str> = line.split_whitespace().collect();
        for w in toks.windows(2) {
            if w[0] == "dev" {
                default_devs.insert(w[1].to_string());
            }
        }
    }

    let mut map: BTreeMap<String, LocalNetworkInterface> = BTreeMap::new();
    for line in addr_out.lines() {
        let toks: Vec<&str> = line.split_whitespace().collect();
        if toks.len() < 4 {
            continue;
        }
        let raw_name = toks[1].trim_end_matches(':');
        let name = raw_name.split('@').next().unwrap_or(raw_name);
        if name.is_empty() || name == "lo" {
            continue;
        }
        let family = toks[2];
        let ip = toks[3].split('/').next().unwrap_or(toks[3]).to_string();

        let entry = map
            .entry(name.to_string())
            .or_insert_with(|| LocalNetworkInterface {
                name: name.to_string(),
                ipv4: None,
                ipv6: None,
                is_default: default_devs.contains(name),
                is_virtual: is_virtual_iface_name(name),
            });

        if family == "inet" && entry.ipv4.is_none() {
            entry.ipv4 = Some(ip);
        } else if family == "inet6" && entry.ipv6.is_none() && !ip.starts_with("fe80:") {
            entry.ipv6 = Some(ip);
        }
    }

    let mut list: Vec<LocalNetworkInterface> = map.into_values().collect();
    list.sort_by(|a, b| {
        b.is_default
            .cmp(&a.is_default)
            .then_with(|| a.is_virtual.cmp(&b.is_virtual))
            .then_with(|| a.name.cmp(&b.name))
    });
    list
}

/// Enumerates local network interfaces so users can pick which NIC to route traceroute through.
pub async fn list_local_interfaces() -> Result<Vec<LocalNetworkInterface>> {
    #[cfg(target_os = "linux")]
    {
        let mut addr_cmd = Command::new("ip");
        crate::platform::configure_tokio_command(&mut addr_cmd);
        addr_cmd.args(["-o", "addr", "show", "scope", "global"]);
        let addr_out = addr_cmd.output().await.ok();

        let mut route_cmd = Command::new("ip");
        crate::platform::configure_tokio_command(&mut route_cmd);
        route_cmd.args(["-o", "route", "show", "default"]);
        let route_out = route_cmd.output().await.ok();

        let addr_text = addr_out
            .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
            .unwrap_or_default();
        let route_text = route_out
            .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
            .unwrap_or_default();

        return Ok(parse_linux_ip_addr_interfaces(&addr_text, &route_text));
    }

    #[cfg(target_os = "macos")]
    {
        let mut if_cmd = Command::new("/sbin/ifconfig");
        crate::platform::configure_tokio_command(&mut if_cmd);
        let if_out = if_cmd.output().await.ok();
        let if_text = if_out
            .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
            .unwrap_or_default();

        let mut route_cmd = Command::new("/sbin/route");
        crate::platform::configure_tokio_command(&mut route_cmd);
        route_cmd.args(["-n", "get", "default"]);
        let route_out = route_cmd.output().await.ok();
        let default_iface = route_out.and_then(|o| {
            String::from_utf8_lossy(&o.stdout)
                .lines()
                .find_map(|l| l.trim().strip_prefix("interface:").map(|s| s.trim().to_string()))
        });

        let mut list: Vec<LocalNetworkInterface> = Vec::new();
        let mut current: Option<LocalNetworkInterface> = None;
        for line in if_text.lines() {
            if !line.starts_with('\t') && !line.starts_with(' ') && line.contains(':') {
                if let Some(prev) = current.take() {
                    if prev.name != "lo0" && (prev.ipv4.is_some() || prev.ipv6.is_some()) {
                        list.push(prev);
                    }
                }
                let name = line.split(':').next().unwrap_or("").trim().to_string();
                let is_default = default_iface.as_deref() == Some(name.as_str());
                current = Some(LocalNetworkInterface {
                    is_virtual: is_virtual_iface_name(&name),
                    name,
                    ipv4: None,
                    ipv6: None,
                    is_default,
                });
            } else if let Some(ref mut cur) = current {
                let t = line.trim();
                if let Some(rest) = t.strip_prefix("inet ") {
                    if let Some(ip) = rest.split_whitespace().next() {
                        if cur.ipv4.is_none() {
                            cur.ipv4 = Some(ip.to_string());
                        }
                    }
                } else if let Some(rest) = t.strip_prefix("inet6 ") {
                    if let Some(ip) = rest.split_whitespace().next() {
                        let clean = ip.split('%').next().unwrap_or(ip);
                        if cur.ipv6.is_none() && !clean.starts_with("fe80:") {
                            cur.ipv6 = Some(clean.to_string());
                        }
                    }
                }
            }
        }
        if let Some(prev) = current {
            if prev.name != "lo0" && (prev.ipv4.is_some() || prev.ipv6.is_some()) {
                list.push(prev);
            }
        }
        list.sort_by(|a, b| {
            b.is_default
                .cmp(&a.is_default)
                .then_with(|| a.is_virtual.cmp(&b.is_virtual))
                .then_with(|| a.name.cmp(&b.name))
        });
        return Ok(list);
    }

    #[cfg(target_os = "windows")]
    {
        let mut cmd = Command::new("powershell");
        crate::platform::configure_tokio_command(&mut cmd);
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -ne '127.0.0.1' -and $_.IPAddress -notlike '169.254.*' } | ForEach-Object { \"$($_.InterfaceAlias)|$($_.IPAddress)\" }",
        ]);
        let out = cmd.output().await.ok();
        let text = out
            .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
            .unwrap_or_default();
        let mut list = Vec::new();
        for line in text.lines() {
            if let Some((name, ip)) = line.trim().split_once('|') {
                list.push(LocalNetworkInterface {
                    name: name.trim().to_string(),
                    ipv4: Some(ip.trim().to_string()),
                    ipv6: None,
                    is_default: false,
                    is_virtual: is_virtual_iface_name(name.trim()),
                });
            }
        }
        return Ok(list);
    }

    #[allow(unreachable_code)]
    Ok(vec![])
}

#[cfg(unix)]
fn is_permission_error_text(stderr: &str) -> bool {
    let l = stderr.to_ascii_lowercase();
    l.contains("operation not permitted")
        || l.contains("permission denied")
        || l.contains("enough privileges")
        || l.contains("so_bindtodevice")
        || l.contains("raw socket")
        || l.contains("cap_net_raw")
}

#[cfg(unix)]
async fn run_unix_traceroute_cmd(
    bin_name: &str,
    args: &[String],
    elevated: bool,
) -> Result<(bool, String, String, bool)> {
    let bin = crate::platform::resolve_unix_binary(bin_name);

    let mut cmd = if elevated {
        #[cfg(target_os = "linux")]
        {
            let has_nopass_sudo = Command::new("sudo")
                .args(["-n", "true"])
                .status()
                .await
                .map(|s| s.success())
                .unwrap_or(false);
            if has_nopass_sudo {
                let mut c = Command::new("sudo");
                c.arg("-n").arg(&bin).args(args);
                c
            } else {
                let mut c = Command::new("pkexec");
                c.arg(&bin).args(args);
                c
            }
        }
        #[cfg(target_os = "macos")]
        {
            let escaped = std::iter::once(bin.to_string_lossy().to_string())
                .chain(args.iter().cloned())
                .map(|a| format!("'{}'", a.replace('\'', "'\\''")))
                .collect::<Vec<_>>()
                .join(" ");
            let script = format!("do shell script \"{escaped}\" with administrator privileges");
            let mut c = Command::new("/usr/bin/osascript");
            c.args(["-e", &script]);
            c
        }
    } else {
        let mut c = Command::new(&bin);
        c.args(args);
        c
    };

    crate::platform::configure_tokio_command(&mut cmd);
    let timeout_secs = if elevated { 60 } else { 20 };
    let out = tokio::time::timeout(Duration::from_secs(timeout_secs), cmd.output()).await??;
    let stdout = String::from_utf8_lossy(&out.stdout).to_string();
    let stderr = String::from_utf8_lossy(&out.stderr).to_string();
    let perm_err = is_permission_error_text(&stderr);

    if elevated && !out.status.success() {
        let code = out.status.code().unwrap_or(-1);
        if code == 126 || code == 127 || stderr.to_ascii_lowercase().contains("dismissed") {
            return Err(anyhow!(
                "已取消管理员提权授权，或当前桌面未运行 Polkit 认证代理"
            ));
        }
    }

    Ok((out.status.success(), stdout, stderr, perm_err))
}

/// Runs traceroute with optional outbound NIC selection and on-demand privilege elevation.
pub async fn run_traceroute(
    target_host: &str,
    interface: Option<String>,
    elevated: bool,
) -> Result<TracerouteReport> {
    let target_host = target_host.trim();
    validate_target_host(target_host)?;

    let iface = interface
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if let Some(ref dev) = iface {
        validate_interface_name(dev)?;
    }

    let resolved_ip = format!("{target_host}:22")
        .to_socket_addrs()
        .ok()
        .and_then(|mut it| it.next())
        .map(|s| s.ip().to_string())
        .unwrap_or_else(|| target_host.to_string());

    let mut saw_perm_error = false;
    let mut last_error: Option<String> = None;

    let (method, mut hops) = if cfg!(target_os = "windows") {
        let iface_ipv4 = if let Some(ref dev) = iface {
            list_local_interfaces()
                .await
                .ok()
                .and_then(|list| list.into_iter().find(|i| i.name == *dev))
                .and_then(|i| i.ipv4)
        } else {
            None
        };
        if let Ok(h) = try_mtr(target_host, iface.as_deref(), elevated, &mut saw_perm_error).await {
            ("mtr".into(), h)
        } else if let Ok(h) = try_windows_tracert(target_host, iface_ipv4.as_deref()).await {
            ("tracert".into(), h)
        } else {
            ("unavailable".into(), vec![])
        }
    } else if cfg!(target_os = "macos") {
        match try_mtr(target_host, iface.as_deref(), elevated, &mut saw_perm_error).await {
            Ok(h) => ("mtr".into(), h),
            Err(e) => {
                last_error = Some(e.to_string());
                match try_traceroute(target_host, iface.as_deref(), elevated, &mut saw_perm_error)
                    .await
                {
                    Ok(h) => ("traceroute".into(), h),
                    Err(e2) => {
                        last_error = Some(e2.to_string());
                        ("unavailable".into(), vec![])
                    }
                }
            }
        }
    } else {
        match try_mtr(target_host, iface.as_deref(), elevated, &mut saw_perm_error).await {
            Ok(h) => ("mtr".into(), h),
            Err(e) => {
                last_error = Some(e.to_string());
                match try_traceroute(target_host, iface.as_deref(), elevated, &mut saw_perm_error)
                    .await
                {
                    Ok(h) => (
                        if elevated {
                            "traceroute (ICMP 提权)"
                        } else {
                            "traceroute"
                        }
                        .into(),
                        h,
                    ),
                    Err(e2) => {
                        last_error = Some(e2.to_string());
                        if iface.is_none() && !elevated {
                            match try_tracepath(target_host).await {
                                Ok(h) => ("tracepath".into(), h),
                                Err(_) => ("unavailable".into(), vec![]),
                            }
                        } else {
                            ("unavailable".into(), vec![])
                        }
                    }
                }
            }
        }
    };

    let all_stars = !hops.is_empty() && hops.iter().all(|h| h.ip == "*");
    let needs_elevation = !elevated
        && (saw_perm_error || (iface.is_some() && (hops.is_empty() || all_stars)));
    let elevation_reason = if needs_elevation {
        Some(
            if let Some(ref dev) = iface {
                format!(
                    "使用指定网卡「{dev}」绑定发包（SO_BINDTODEVICE）或执行 ICMP 探测通常需要管理员权限，提权后可获取更准确的路由跳数。"
                )
            } else {
                "当前无特权路由探测返回权限不足，是否申请管理员提权以执行 ICMP/MTR 路由追踪？"
                    .to_string()
            },
        )
    } else {
        None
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

    let mut whois_summary = lookup_rdap_summary(&client, &resolved_ip).await;
    if method == "unavailable" {
        if let Some(err) = last_error {
            whois_summary = format!("路由探测提示: {err}\n\n{whois_summary}");
        }
    }

    Ok(TracerouteReport {
        target_host: target_host.to_string(),
        resolved_ip,
        method,
        interface: iface,
        elevated,
        needs_elevation,
        elevation_reason,
        hops,
        whois_summary,
    })
}

async fn try_mtr(
    host: &str,
    iface: Option<&str>,
    elevated: bool,
    saw_perm_error: &mut bool,
) -> Result<Vec<TracerouteHop>> {
    let mut args = vec![
        "-n".to_string(),
        "-c".to_string(),
        "2".to_string(),
        "--report".to_string(),
        "--report-wide".to_string(),
    ];
    if let Some(dev) = iface {
        args.push("-I".to_string());
        args.push(dev.to_string());
    }
    args.push(host.to_string());

    #[cfg(unix)]
    let (ok, text, stderr, perm_err) = run_unix_traceroute_cmd("mtr", &args, elevated).await?;
    #[cfg(not(unix))]
    let (ok, text, stderr, perm_err) = {
        let mut cmd = Command::new("mtr");
        crate::platform::configure_tokio_command(&mut cmd);
        cmd.args(&args);
        let out = tokio::time::timeout(Duration::from_secs(20), cmd.output()).await??;
        (
            out.status.success(),
            String::from_utf8_lossy(&out.stdout).to_string(),
            String::from_utf8_lossy(&out.stderr).to_string(),
            false,
        )
    };

    if perm_err {
        *saw_perm_error = true;
    }
    if !ok {
        return Err(anyhow!("{}", stderr.trim().lines().next().unwrap_or("mtr failed")));
    }

    let re = Regex::new(r"^\s*(\d+)\.\|--\s+(\S+)\s+([0-9.]+)%\s+\d+\s+[0-9.]+\s+([0-9.]+)")?;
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

async fn try_traceroute(
    host: &str,
    iface: Option<&str>,
    elevated: bool,
    saw_perm_error: &mut bool,
) -> Result<Vec<TracerouteHop>> {
    let mut args = vec![
        "-n".to_string(),
        "-m".to_string(),
        "24".to_string(),
        "-q".to_string(),
        "1".to_string(),
        "-w".to_string(),
        "2".to_string(),
    ];
    if elevated {
        args.push("-I".to_string());
    }
    if let Some(dev) = iface {
        args.push("-i".to_string());
        args.push(dev.to_string());
    }
    args.push(host.to_string());

    #[cfg(unix)]
    let (ok, text, stderr, perm_err) =
        run_unix_traceroute_cmd("traceroute", &args, elevated).await?;
    #[cfg(not(unix))]
    let (ok, text, stderr, perm_err) = {
        let mut cmd = Command::new("traceroute");
        crate::platform::configure_tokio_command(&mut cmd);
        cmd.args(&args);
        let out = tokio::time::timeout(Duration::from_secs(20), cmd.output()).await??;
        (
            out.status.success(),
            String::from_utf8_lossy(&out.stdout).to_string(),
            String::from_utf8_lossy(&out.stderr).to_string(),
            false,
        )
    };

    if perm_err {
        *saw_perm_error = true;
    }
    if !ok {
        return Err(anyhow!(
            "{}",
            stderr.trim().lines().next().unwrap_or("traceroute failed")
        ));
    }

    let re = Regex::new(r"^\s*(\d+)\s+(\S+)(?:\s+([0-9.]+)\s*ms)?")?;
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
    let mut cmd = Command::new("tracepath");
    crate::platform::configure_tokio_command(&mut cmd);
    cmd.args(["-n", "-m", "24", host]);
    let out = tokio::time::timeout(Duration::from_secs(20), cmd.output()).await??;
    if !out.status.success() {
        anyhow::bail!("tracepath failed");
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let re = Regex::new(r"^\s*(\d+):\s+(\S+)\s+([0-9.]+)ms")?;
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

async fn try_windows_tracert(host: &str, src_ipv4: Option<&str>) -> Result<Vec<TracerouteHop>> {
    let mut cmd = Command::new("tracert");
    crate::platform::configure_tokio_command(&mut cmd);
    let mut args = vec!["-d", "-h", "24", "-w", "2000"];
    if let Some(ip) = src_ipv4 {
        args.push("-S");
        args.push(ip);
    }
    args.push(host);
    cmd.args(args);
    let out = tokio::time::timeout(Duration::from_secs(30), cmd.output()).await??;
    if !out.status.success() {
        anyhow::bail!("tracert failed");
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let hops = parse_tracert_output(&text);
    if hops.is_empty() {
        anyhow::bail!("empty tracert output");
    }
    Ok(hops)
}

fn parse_tracert_output(text: &str) -> Vec<TracerouteHop> {
    let (Ok(hop_re), Ok(rtt_re)) = (
        Regex::new(r"^\s*(\d+)\s+(.+)$"),
        Regex::new(r"([<]?)\s*([0-9]+)\s*ms"),
    ) else {
        return Vec::new();
    };
    let mut hops = Vec::new();
    for line in text.lines() {
        let Some(c) = hop_re.captures(line) else {
            continue;
        };
        let Ok(hop_num) = c[1].parse::<u8>() else {
            continue;
        };
        let rest = c[2].trim();
        let last_tok = rest.split_whitespace().last().unwrap_or("*");
        let is_ip = last_tok.parse::<IpAddr>().is_ok();
        let rtt_ms = rtt_re.captures(rest).and_then(|rc| {
            let v = rc[2].parse::<f64>().ok()?;
            Some(if &rc[1] == "<" && v <= 1.0 { 0.5 } else { v })
        });
        hops.push(TracerouteHop {
            hop: hop_num,
            ip: if is_ip { last_tok.to_string() } else { "*".into() },
            rtt_ms: if is_ip { rtt_ms } else { None },
            loss_pct: if is_ip { 0.0 } else { 100.0 },
            location: String::new(),
            asn: String::new(),
        });
    }
    hops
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
        IpAddr::V6(v6) => v6.is_loopback() || (v6.segments()[0] & 0xfe00) == 0xfc00,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_is_private_ip() {
        assert!(is_private_ip("10.0.0.1"));
        assert!(is_private_ip("192.168.1.5"));
        assert!(is_private_ip("172.16.0.10"));
        assert!(is_private_ip("100.64.0.1"));
        assert!(!is_private_ip("1.1.1.1"));
        assert!(!is_private_ip("8.8.8.8"));
    }

    #[test]
    fn test_parse_tracert_output() {
        let sample = r#"
Tracing route to 1.1.1.1 over a maximum of 24 hops

  1    <1 ms    <1 ms    <1 ms  192.168.1.1
  2    12 ms    11 ms    13 ms  10.0.0.1
  3     *        *        *     Request timed out.
  4    24 ms    25 ms    23 ms  1.1.1.1

Trace complete.
"#;
        let hops = parse_tracert_output(sample);
        assert_eq!(hops.len(), 4);
        assert_eq!(hops[0].ip, "192.168.1.1");
        assert_eq!(hops[0].rtt_ms, Some(0.5));
        assert_eq!(hops[1].ip, "10.0.0.1");
        assert_eq!(hops[1].rtt_ms, Some(12.0));
        assert_eq!(hops[2].ip, "*");
        assert_eq!(hops[2].loss_pct, 100.0);
        assert_eq!(hops[3].ip, "1.1.1.1");
        assert_eq!(hops[3].rtt_ms, Some(24.0));
    }

    #[test]
    fn test_parse_linux_ip_addr_interfaces() {
        let addr = "\
3: wlp3s0    inet 10.15.166.227/24 brd 10.15.166.255 scope global dynamic wlp3s0
3: wlp3s0    inet6 240a:42c6:c01:7022::1/64 scope global dynamic
4: Mihomo    inet 198.18.0.1/30 brd 198.18.0.3 scope global Mihomo
4: Mihomo    inet6 fdfe:dcba:9876::1/126 scope global
";
        let route = "default via 10.15.166.1 dev wlp3s0 proto dhcp metric 600\n";
        let list = parse_linux_ip_addr_interfaces(addr, route);
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].name, "wlp3s0");
        assert!(list[0].is_default);
        assert!(!list[0].is_virtual);
        assert_eq!(list[0].ipv4.as_deref(), Some("10.15.166.227"));
        assert_eq!(list[1].name, "Mihomo");
        assert!(list[1].is_virtual);
        assert_eq!(list[1].ipv4.as_deref(), Some("198.18.0.1"));
    }
}
