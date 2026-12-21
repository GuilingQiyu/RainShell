mod config_parser;
mod known_hosts_parser;

use crate::models::{DiscoveredSshKey, SshDirScanReport};
use anyhow::{anyhow, Result};
use config_parser::{build_candidates_from_blocks, parse_config_file};
use known_hosts_parser::parse_known_hosts;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Read;
use std::path::Path;
use uuid::Uuid;

pub fn scan_ssh_directory(custom_dir: Option<&str>) -> Result<SshDirScanReport> {
    let ssh_dir = match custom_dir.map(str::trim).filter(|s| !s.is_empty()) {
        Some(dir) => crate::storage::expand_tilde(dir),
        None => dirs::home_dir()
            .ok_or_else(|| anyhow!("无法定位用户主目录"))?
            .join(".ssh"),
    };

    if !ssh_dir.exists() || !ssh_dir.is_dir() {
        return Err(anyhow!("指定的 SSH 目录不存在: {}", ssh_dir.display()));
    }

    let mut warnings = Vec::new();
    let keys = discover_private_keys(&ssh_dir);
    let default_user = current_os_username();

    let config_path = ssh_dir.join("config");
    let config_found = config_path.is_file();
    let mut candidates = Vec::new();
    let mut seen_host_ports: HashSet<(String, u16)> = HashSet::new();

    if config_found {
        let mut visited = HashSet::new();
        let mut blocks = Vec::new();
        parse_config_file(&config_path, &ssh_dir, &mut visited, &mut blocks, &mut warnings);
        let config_candidates = build_candidates_from_blocks(&blocks, &keys, &default_user);
        for cand in config_candidates {
            seen_host_ports.insert((cand.host.to_ascii_lowercase(), cand.port));
            candidates.push(cand);
        }
    }

    let known_hosts_path = ssh_dir.join("known_hosts");
    let known_hosts_found = known_hosts_path.is_file();
    if known_hosts_found {
        if let Ok(raw) = fs::read_to_string(&known_hosts_path) {
            let kh_candidates = parse_known_hosts(&raw, &default_user, &keys, &mut seen_host_ports);
            candidates.extend(kh_candidates);
        } else {
            warnings.push(format!("无法读取 {}", known_hosts_path.display()));
        }
    }

    Ok(SshDirScanReport {
        ssh_dir: ssh_dir.to_string_lossy().to_string(),
        config_found,
        known_hosts_found,
        keys,
        candidates,
        warnings,
    })
}

pub(super) fn current_os_username() -> String {
    std::env::var("USER")
        .or_else(|_| std::env::var("USERNAME"))
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "root".into())
}

pub(super) fn to_display_path(path: &Path) -> String {
    if let Some(home) = dirs::home_dir() {
        if let Ok(rel) = path.strip_prefix(&home) {
            return format!("~/{}", rel.to_string_lossy().replace('\\', "/"));
        }
    }
    path.to_string_lossy().to_string()
}

fn discover_private_keys(ssh_dir: &Path) -> Vec<DiscoveredSshKey> {
    let mut keys = Vec::new();
    let Ok(entries) = fs::read_dir(ssh_dir) else {
        return keys;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()).map(str::to_string) else {
            continue;
        };
        let lower = name.to_ascii_lowercase();
        if lower == "config"
            || lower.starts_with("config.")
            || lower.starts_with("known_hosts")
            || lower.starts_with("authorized_keys")
            || lower.ends_with(".pub")
            || lower.ends_with(".log")
            || lower == "environment"
            || lower == "rc"
        {
            continue;
        }

        if let Some(key_type) = inspect_private_key_header(&path, &lower) {
            keys.push(DiscoveredSshKey {
                path: path.to_string_lossy().to_string(),
                display_path: to_display_path(&path),
                name,
                key_type,
            });
        }
    }

    keys.sort_by_key(|k| {
        let rank = match k.name.as_str() {
            "id_ed25519" => 0,
            "id_ecdsa" => 1,
            "id_rsa" => 2,
            "id_dsa" => 3,
            _ => 4,
        };
        (rank, k.name.clone())
    });
    keys
}

/// Reads at most the first 160 bytes only to verify PEM/OpenSSH private key header;
/// private key contents are never stored or forwarded to the frontend.
fn inspect_private_key_header(path: &Path, lower_name: &str) -> Option<String> {
    let mut file = fs::File::open(path).ok()?;
    let mut buf = [0u8; 160];
    let n = file.read(&mut buf).ok()?;
    let head = String::from_utf8_lossy(&buf[..n]);
    if !head.contains("-----BEGIN ") || !head.contains("PRIVATE KEY-----") {
        return None;
    }
    if head.contains("OPENSSH PRIVATE KEY") {
        if lower_name.contains("ed25519") {
            return Some("ED25519".into());
        }
        if lower_name.contains("ecdsa") {
            return Some("ECDSA".into());
        }
        if lower_name.contains("rsa") {
            return Some("RSA".into());
        }
        return Some("OPENSSH".into());
    }
    if head.contains("RSA PRIVATE KEY") {
        Some("RSA".into())
    } else if head.contains("EC PRIVATE KEY") {
        Some("ECDSA".into())
    } else if head.contains("DSA PRIVATE KEY") {
        Some("DSA".into())
    } else {
        Some("PKCS8".into())
    }
}


pub fn normalize_import_profiles(
    profiles: Vec<crate::models::ConnectionProfile>,
    folder_id: Option<String>,
) -> Vec<crate::models::ConnectionProfile> {
    profiles
        .into_iter()
        .map(|mut p| {
            if p.id.is_empty() {
                p.id = Uuid::new_v4().to_string();
            }
            p.folder_id = folder_id.clone();
            p
        })
        .collect()
}

pub fn existing_signature_map(
    existing: &[crate::models::ConnectionProfile],
) -> HashMap<(String, u16, String), String> {
    existing
        .iter()
        .map(|c| {
            (
                (c.host.to_ascii_lowercase(), c.port, c.username.clone()),
                c.id.clone(),
            )
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_scan_ssh_dir_config_include_and_known_hosts() {
        let base = std::env::temp_dir().join(format!("rs-ssh-import-{}", Uuid::new_v4()));
        let conf_d = base.join("conf.d");
        fs::create_dir_all(&conf_d).unwrap();

        let key_path = base.join("id_ed25519");
        fs::write(&key_path, "-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----\n").unwrap();
        fs::write(base.join("id_ed25519.pub"), "ssh-ed25519 AAAA test@host\n").unwrap();

        fs::write(
            base.join("config"),
            r#"
Include conf.d/*.conf

Host prod-web prod-api
  HostName 10.20.30.40
  Port 2222
  User deploy
  IdentityFile ~/.ssh/id_ed25519
  LocalForward 8080 127.0.0.1:80
  DynamicForward 1080
  ProxyCommand nc -X 5 -x 127.0.0.1:7890 %h %p

Host *
  ServerAliveInterval 45
  User ops
"#,
        )
        .unwrap();

        fs::write(
            conf_d.join("extra.conf"),
            r#"
Host bastion
  HostName 1.2.3.4
"#,
        )
        .unwrap();

        fs::write(
            base.join("known_hosts"),
            r#"
# comment
|1|hashed== ssh-ed25519 AAAA
[10.20.30.40]:2222 ssh-ed25519 AAAA
[192.168.1.99]:2200,192.168.1.99 ssh-ed25519 AAAA
github.com ssh-ed25519 AAAA
"#,
        )
        .unwrap();

        let report = scan_ssh_directory(Some(&base.to_string_lossy())).unwrap();
        assert!(report.config_found);
        assert!(report.known_hosts_found);
        assert_eq!(report.keys.len(), 1);
        assert_eq!(report.keys[0].key_type, "ED25519");

        let prod_web = report
            .candidates
            .iter()
            .find(|c| c.alias == "prod-web")
            .expect("prod-web missing");
        assert_eq!(prod_web.host, "10.20.30.40");
        assert_eq!(prod_web.port, 2222);
        assert_eq!(prod_web.username, "deploy");
        assert_eq!(prod_web.keepalive_interval_secs, 45);
        assert!(prod_web.proxy.enabled);
        assert_eq!(prod_web.proxy.proxy_type, "socks5");
        assert_eq!(prod_web.proxy.port, 7890);
        assert_eq!(prod_web.tunnels.len(), 2);

        let bastion = report
            .candidates
            .iter()
            .find(|c| c.alias == "bastion")
            .expect("included bastion missing");
        assert_eq!(bastion.username, "ops");
        assert_eq!(bastion.host, "1.2.3.4");

        // [10.20.30.40]:2222 was already in config so deduplicated; 192.168.1.99:2200 & github.com remain
        assert!(report
            .candidates
            .iter()
            .any(|c| c.source == "known_hosts" && c.host == "192.168.1.99" && c.port == 2200));
        let gh = report
            .candidates
            .iter()
            .find(|c| c.host == "github.com")
            .expect("github.com missing");
        assert!(gh.is_code_host);

        let _ = fs::remove_dir_all(&base);
    }
}
