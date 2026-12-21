use crate::models::{AuthMethod, DiscoveredSshKey, ProxyConfig, SshImportCandidate};
use std::collections::HashSet;
use uuid::Uuid;

const CODE_HOSTS: &[&str] = &[
    "github.com",
    "ssh.github.com",
    "gitlab.com",
    "gitee.com",
    "bitbucket.org",
    "codeberg.org",
    "git.sr.ht",
];

pub(super) fn parse_known_hosts(
    raw: &str,
    default_user: &str,
    keys: &[DiscoveredSshKey],
    seen: &mut HashSet<(String, u16)>,
) -> Vec<SshImportCandidate> {
    let mut out = Vec::new();
    let default_key = keys.first().map(|k| k.display_path.clone());

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty()
            || trimmed.starts_with('#')
            || trimmed.starts_with("@cert-authority")
            || trimmed.starts_with("@revoked")
        {
            continue;
        }
        let Some(host_field) = trimmed.split_whitespace().next() else {
            continue;
        };
        if host_field.starts_with("|1|") {
            // Hashed known_hosts entry cannot be reversed to hostname/IP
            continue;
        }

        for token in host_field.split(',') {
            let token = token.trim();
            if token.is_empty() || token.contains('*') || token.contains('?') || token.starts_with('!') {
                continue;
            }
            let (host, port) = parse_known_host_token(token);
            if host.is_empty() {
                continue;
            }
            if !seen.insert((host.to_ascii_lowercase(), port)) {
                continue;
            }

            let is_code_host = is_code_hosting_domain(&host);
            out.push(SshImportCandidate {
                id: Uuid::new_v4().to_string(),
                source: "known_hosts".into(),
                alias: if port == 22 {
                    host.clone()
                } else {
                    format!("{host}:{port}")
                },
                host,
                port,
                username: default_user.to_string(),
                auth_method: if default_key.is_some() {
                    AuthMethod::PublicKey
                } else {
                    AuthMethod::Password
                },
                private_key_path: default_key.clone(),
                proxy: ProxyConfig::default(),
                tunnels: vec![],
                keepalive_interval_secs: 30,
                remark: "导入自 ~/.ssh/known_hosts".into(),
                is_code_host,
            });
        }
    }

    out
}

fn parse_known_host_token(token: &str) -> (String, u16) {
    if let Some(rest) = token.strip_prefix('[') {
        if let Some((host, port_str)) = rest.split_once("]:") {
            let port = port_str.parse::<u16>().unwrap_or(22);
            return (host.to_string(), port);
        }
    }
    (token.to_string(), 22)
}

pub(super) fn is_code_hosting_domain(host: &str) -> bool {
    let lower = host.to_ascii_lowercase();
    CODE_HOSTS
        .iter()
        .any(|d| lower == *d || lower.ends_with(&format!(".{d}")))
}

