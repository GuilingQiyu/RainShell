use crate::models::NetworkConnectionEntry;
use crate::ssh::session::SessionManager;
use anyhow::Result;
use regex::Regex;
use std::collections::{HashMap, HashSet};
use std::net::Ipv4Addr;

/// Reads live socket aggregation using `ss -tunapH`, falling back cleanly to
/// dedicated `netstat -tunap` or `/proc/net/tcp` parsers (each with its own column layout).
pub async fn list_network_connections(
    manager: &SessionManager,
    session_id: &str,
) -> Result<Vec<NetworkConnectionEntry>> {
    let cmd = r#"
if command -v ss >/dev/null 2>&1; then
  echo "===SS==="
  ss -tunapH 2>/dev/null
elif command -v netstat >/dev/null 2>&1; then
  echo "===NETSTAT==="
  netstat -tunap 2>/dev/null | tail -n +3
else
  echo "===PROCNET==="
  cat /proc/net/tcp 2>/dev/null
fi
"#;
    let out = manager.exec_command(session_id, cmd).await?;
    Ok(parse_network_output(&out))
}

#[derive(Hash, PartialEq, Eq)]
struct GroupKey {
    pid: Option<u32>,
    process_name: String,
    protocol: String,
    listen_ip: String,
    port: u16,
    state: String,
}

fn finalize_groups(groups: HashMap<GroupKey, (HashSet<String>, u32)>) -> Vec<NetworkConnectionEntry> {
    let mut result: Vec<NetworkConnectionEntry> = groups
        .into_iter()
        .map(|(k, (remote_ips, conn_count))| NetworkConnectionEntry {
            pid: k.pid,
            process_name: k.process_name,
            protocol: k.protocol,
            listen_ip: k.listen_ip,
            port: k.port,
            remote_ip_count: remote_ips.len() as u32,
            connection_count: conn_count,
            state: k.state,
        })
        .collect();

    result.sort_by(|a, b| {
        b.connection_count
            .cmp(&a.connection_count)
            .then_with(|| a.port.cmp(&b.port))
    });
    result
}

pub fn parse_network_output(out: &str) -> Vec<NetworkConnectionEntry> {
    if let Some(rest) = out.split_once("===SS===").map(|(_, r)| r) {
        parse_ss_output(rest)
    } else if let Some(rest) = out.split_once("===NETSTAT===").map(|(_, r)| r) {
        parse_netstat_output(rest)
    } else if let Some(rest) = out.split_once("===PROCNET===").map(|(_, r)| r) {
        parse_proc_net_tcp(rest)
    } else {
        parse_ss_output(out)
    }
}

fn parse_ss_output(out: &str) -> Vec<NetworkConnectionEntry> {
    let proc_re = Regex::new(r#"\("([^"]+)",pid=(\d+)"#).ok();
    let mut groups: HashMap<GroupKey, (HashSet<String>, u32)> = HashMap::new();

    for line in out.lines() {
        let cols: Vec<&str> = line.split_whitespace().collect();
        if cols.len() < 6 {
            continue;
        }
        let protocol = cols[0].to_uppercase();
        if !protocol.starts_with("TCP") && !protocol.starts_with("UDP") {
            continue;
        }
        let state = cols[1].to_string();
        let (local_ip, port) = split_host_port(cols[4]);
        let (remote_ip, _) = split_host_port(cols[5]);

        let rest = cols[6..].join(" ");
        let (process_name, pid) = if let Some(caps) = proc_re.as_ref().and_then(|re| re.captures(&rest)) {
            (caps[1].to_string(), caps[2].parse::<u32>().ok())
        } else {
            ("-".to_string(), None)
        };

        record_socket(&mut groups, pid, process_name, protocol, local_ip, port, remote_ip, state);
    }

    finalize_groups(groups)
}

fn parse_netstat_output(out: &str) -> Vec<NetworkConnectionEntry> {
    let mut groups: HashMap<GroupKey, (HashSet<String>, u32)> = HashMap::new();

    for line in out.lines() {
        let cols: Vec<&str> = line.split_whitespace().collect();
        if cols.len() < 6 {
            continue;
        }
        let proto_raw = cols[0].to_uppercase();
        if !proto_raw.starts_with("TCP") && !proto_raw.starts_with("UDP") {
            continue;
        }
        let protocol = if proto_raw.starts_with("TCP") { "TCP" } else { "UDP" }.to_string();
        let (local_ip, port) = split_host_port(cols[3]);
        let (remote_ip, _) = split_host_port(cols[4]);

        // UDP lines in netstat omit the State column when not connected
        let (state, pid_prog_col) = if protocol == "UDP" && (cols.len() == 6 || cols[5].contains('/') || cols[5] == "-") {
            ("UNCONN".to_string(), cols[5])
        } else {
            (
                normalize_state(cols[5]),
                cols.get(6).copied().unwrap_or("-"),
            )
        };

        let (pid, process_name) = parse_netstat_pid_prog(pid_prog_col);
        record_socket(&mut groups, pid, process_name, protocol, local_ip, port, remote_ip, state);
    }

    finalize_groups(groups)
}

fn parse_proc_net_tcp(out: &str) -> Vec<NetworkConnectionEntry> {
    let mut groups: HashMap<GroupKey, (HashSet<String>, u32)> = HashMap::new();
    for line in out.lines().skip(1) {
        let cols: Vec<&str> = line.split_whitespace().collect();
        if cols.len() < 4 {
            continue;
        }
        let Some((local_ip, port)) = parse_hex_ipv4_port(cols[1]) else {
            continue;
        };
        let (remote_ip, _) = parse_hex_ipv4_port(cols[2]).unwrap_or_else(|| ("0.0.0.0".into(), 0));
        let state = match cols[3] {
            "01" => "ESTAB",
            "0A" => "LISTEN",
            "06" => "TIME-WAIT",
            "08" => "CLOSE-WAIT",
            _ => "OTHER",
        }
        .to_string();
        record_socket(&mut groups, None, "-".into(), "TCP".into(), local_ip, port, remote_ip, state);
    }
    finalize_groups(groups)
}

fn record_socket(
    groups: &mut HashMap<GroupKey, (HashSet<String>, u32)>,
    pid: Option<u32>,
    process_name: String,
    protocol: String,
    listen_ip: String,
    port: u16,
    remote_ip: String,
    state: String,
) {
    let key = GroupKey {
        pid,
        process_name,
        protocol,
        listen_ip,
        port,
        state,
    };
    let entry = groups.entry(key).or_insert_with(|| (HashSet::new(), 0));
    if remote_ip != "*" && remote_ip != "0.0.0.0" && remote_ip != "::" {
        entry.0.insert(remote_ip);
    }
    entry.1 += 1;
}

fn normalize_state(raw: &str) -> String {
    match raw.to_uppercase().as_str() {
        "ESTABLISHED" => "ESTAB".into(),
        "TIME_WAIT" => "TIME-WAIT".into(),
        "CLOSE_WAIT" => "CLOSE-WAIT".into(),
        other => other.to_string(),
    }
}

fn parse_netstat_pid_prog(col: &str) -> (Option<u32>, String) {
    if let Some((pid_s, prog)) = col.split_once('/') {
        let name = prog.trim_end_matches(':').to_string();
        (pid_s.parse::<u32>().ok(), if name.is_empty() { "-".into() } else { name })
    } else {
        (None, "-".into())
    }
}

fn parse_hex_ipv4_port(token: &str) -> Option<(String, u16)> {
    let (ip_hex, port_hex) = token.split_once(':')?;
    if ip_hex.len() != 8 {
        return None;
    }
    let ip_le = u32::from_str_radix(ip_hex, 16).ok()?;
    let port = u16::from_str_radix(port_hex, 16).ok()?;
    let ip = Ipv4Addr::from(ip_le.swap_bytes()).to_string();
    Some((ip, port))
}

fn split_host_port(addr: &str) -> (String, u16) {
    if let Some(idx) = addr.rfind(':') {
        let ip = addr[..idx].trim_matches(&['[', ']'][..]).to_string();
        let port = addr[idx + 1..].parse::<u16>().unwrap_or(0);
        (ip, port)
    } else {
        (addr.to_string(), 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_ss_output() {
        let sample = r#"===SS===
tcp LISTEN 0 128 0.0.0.0:22 0.0.0.0:* users:(("sshd",pid=912,fd=3))
tcp ESTAB 0 0 10.0.0.5:22 1.1.1.1:50001 users:(("sshd",pid=912,fd=4))
tcp ESTAB 0 0 10.0.0.5:22 2.2.2.2:50002 users:(("sshd",pid=912,fd=5))
"#;
        let entries = parse_network_output(sample);
        assert_eq!(entries.len(), 2);
        let estab = entries.iter().find(|e| e.state == "ESTAB").unwrap();
        assert_eq!(estab.pid, Some(912));
        assert_eq!(estab.process_name, "sshd");
        assert_eq!(estab.connection_count, 2);
        assert_eq!(estab.remote_ip_count, 2);
    }

    #[test]
    fn test_parse_netstat_fallback_output() {
        let sample = r#"===NETSTAT===
tcp        0      0 0.0.0.0:22              0.0.0.0:*               LISTEN      1012/sshd: /usr/sbin
tcp        0      0 10.0.0.5:443            9.9.9.9:51234           ESTABLISHED 2048/nginx
udp        0      0 0.0.0.0:53              0.0.0.0:*                           512/systemd-resolve
"#;
        let entries = parse_network_output(sample);
        assert_eq!(entries.len(), 3);
        let nginx = entries.iter().find(|e| e.process_name == "nginx").unwrap();
        assert_eq!(nginx.pid, Some(2048));
        assert_eq!(nginx.port, 443);
        assert_eq!(nginx.state, "ESTAB");
        assert_eq!(nginx.remote_ip_count, 1);

        let dns = entries.iter().find(|e| e.protocol == "UDP").unwrap();
        assert_eq!(dns.pid, Some(512));
        assert_eq!(dns.port, 53);
        assert_eq!(dns.state, "UNCONN");
    }

    #[test]
    fn test_parse_proc_net_tcp_fallback() {
        let sample = r#"===PROCNET===
  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 00000000:0016 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 12345
"#;
        let entries = parse_network_output(sample);
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].listen_ip, "0.0.0.0");
        assert_eq!(entries[0].port, 22);
        assert_eq!(entries[0].state, "LISTEN");
    }
}
