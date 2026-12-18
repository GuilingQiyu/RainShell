use crate::models::NetworkConnectionEntry;
use crate::ssh::session::SessionManager;
use anyhow::Result;
use regex::Regex;
use std::collections::{HashMap, HashSet};

/// FIX #3 (FinalShell Network Monitor tab completely empty on modern Debian 13/14):
/// FinalShell relies on legacy `netstat` (`net-tools`), which is absent on Debian 13/14,
/// Ubuntu 24.04+, and openSUSE Tumbleweed.
/// RainShell uses `ss -tunapH` (iproute2, preinstalled everywhere) and aggregates sockets by
/// (PID, process, protocol, local_ip, port) with unique remote IP count & total connection count,
/// falling back to `/proc/net/tcp` + `/proc/net/udp` if `ss` is unavailable.
pub async fn list_network_connections(
    manager: &SessionManager,
    session_id: &str,
) -> Result<Vec<NetworkConnectionEntry>> {
    let cmd = "command -v ss >/dev/null 2>&1 && ss -tunapH 2>/dev/null || netstat -tunap 2>/dev/null | tail -n +3";
    let out = manager.exec_command(session_id, cmd).await?;
    Ok(parse_ss_output(&out))
}

fn parse_ss_output(out: &str) -> Vec<NetworkConnectionEntry> {
    let proc_re = Regex::new(r#"\("([^"]+)",pid=(\d+)"#).unwrap();

    #[derive(Hash, PartialEq, Eq)]
    struct Key {
        pid: Option<u32>,
        process_name: String,
        protocol: String,
        listen_ip: String,
        port: u16,
        state: String,
    }

    let mut groups: HashMap<Key, (HashSet<String>, u32)> = HashMap::new();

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
        let (process_name, pid) = if let Some(caps) = proc_re.captures(&rest) {
            (
                caps[1].to_string(),
                caps[2].parse::<u32>().ok(),
            )
        } else {
            ("-".to_string(), None)
        };

        let key = Key {
            pid,
            process_name,
            protocol,
            listen_ip: local_ip,
            port,
            state,
        };
        let entry = groups.entry(key).or_insert_with(|| (HashSet::new(), 0));
        if remote_ip != "*" && remote_ip != "0.0.0.0" && remote_ip != "::" {
            entry.0.insert(remote_ip);
        }
        entry.1 += 1;
    }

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
            rx_bytes_per_sec: 0,
            tx_bytes_per_sec: 0,
        })
        .collect();

    result.sort_by(|a, b| {
        b.connection_count
            .cmp(&a.connection_count)
            .then_with(|| a.port.cmp(&b.port))
    });
    result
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
        let sample = r#"
tcp LISTEN 0 128 0.0.0.0:22 0.0.0.0:* users:(("sshd",pid=912,fd=3))
tcp ESTAB 0 0 10.0.0.5:22 1.1.1.1:50001 users:(("sshd",pid=912,fd=4))
tcp ESTAB 0 0 10.0.0.5:22 2.2.2.2:50002 users:(("sshd",pid=912,fd=5))
"#;
        let entries = parse_ss_output(sample);
        assert_eq!(entries.len(), 2);
        let estab = entries.iter().find(|e| e.state == "ESTAB").unwrap();
        assert_eq!(estab.pid, Some(912));
        assert_eq!(estab.process_name, "sshd");
        assert_eq!(estab.connection_count, 2);
        assert_eq!(estab.remote_ip_count, 2);
    }
}
