use super::known_hosts_parser::is_code_hosting_domain;
use super::to_display_path;
use crate::models::{
    AuthMethod, DiscoveredSshKey, ProxyConfig, SshImportCandidate, TunnelRule,
};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

#[derive(Debug, Clone, Default)]
pub(super) struct ConfigBlock {
    patterns: Vec<String>,
    host_name: Option<String>,
    user: Option<String>,
    port: Option<u16>,
    identity_files: Vec<String>,
    server_alive_interval: Option<u64>,
    proxy_command: Option<String>,
    proxy_jump: Option<String>,
    local_forwards: Vec<(String, u16, String, u16)>,
    dynamic_forwards: Vec<(String, u16)>,
}


pub(super) fn parse_config_file(
    file_path: &Path,
    ssh_dir: &Path,
    visited: &mut HashSet<PathBuf>,
    out_blocks: &mut Vec<ConfigBlock>,
    warnings: &mut Vec<String>,
) {
    let canonical = fs::canonicalize(file_path).unwrap_or_else(|_| file_path.to_path_buf());
    if !visited.insert(canonical) {
        return;
    }

    let Ok(content) = fs::read_to_string(file_path) else {
        warnings.push(format!("无法读取 SSH 配置文件: {}", file_path.display()));
        return;
    };

    let mut current: Option<ConfigBlock> = None;
    let mut in_match_block = false;

    for raw_line in content.lines() {
        let line = strip_ssh_comment(raw_line).trim();
        if line.is_empty() {
            continue;
        }
        let Some((key_raw, val_raw)) = split_ssh_directive(line) else {
            continue;
        };
        let key = key_raw.to_ascii_lowercase();

        if key == "match" {
            if let Some(blk) = current.take() {
                out_blocks.push(blk);
            }
            in_match_block = true;
            continue;
        }

        if key == "host" {
            if let Some(blk) = current.take() {
                out_blocks.push(blk);
            }
            in_match_block = false;
            let patterns = tokenize_ssh_args(val_raw);
            if !patterns.is_empty() {
                current = Some(ConfigBlock {
                    patterns,
                    ..Default::default()
                });
            }
            continue;
        }

        if key == "include" {
            if let Some(blk) = current.take() {
                out_blocks.push(blk);
            }
            for pat in tokenize_ssh_args(val_raw) {
                for inc_path in resolve_include_paths(&pat, file_path, ssh_dir) {
                    parse_config_file(&inc_path, ssh_dir, visited, out_blocks, warnings);
                }
            }
            continue;
        }

        if in_match_block {
            continue;
        }

        let target = current.get_or_insert_with(|| ConfigBlock {
            patterns: vec!["*".into()],
            ..Default::default()
        });

        let first_val = tokenize_ssh_args(val_raw)
            .into_iter()
            .next()
            .unwrap_or_default();

        match key.as_str() {
            "hostname" => target.host_name = Some(first_val),
            "user" => target.user = Some(first_val),
            "port" => {
                if let Ok(p) = first_val.parse::<u16>() {
                    target.port = Some(p);
                }
            }
            "identityfile" => target.identity_files.push(first_val),
            "serveraliveinterval" => {
                if let Ok(s) = first_val.parse::<u64>() {
                    target.server_alive_interval = Some(s);
                }
            }
            "proxycommand" => target.proxy_command = Some(val_raw.trim().to_string()),
            "proxyjump" => target.proxy_jump = Some(val_raw.trim().to_string()),
            "localforward" => {
                if let Some(parsed) = parse_local_forward(val_raw) {
                    target.local_forwards.push(parsed);
                }
            }
            "dynamicforward" => {
                if let Some(parsed) = parse_bind_host_port(val_raw) {
                    target.dynamic_forwards.push(parsed);
                }
            }
            _ => {}
        }
    }

    if let Some(blk) = current.take() {
        out_blocks.push(blk);
    }
}

pub(super) fn build_candidates_from_blocks(
    blocks: &[ConfigBlock],
    keys: &[DiscoveredSshKey],
    default_user: &str,
) -> Vec<SshImportCandidate> {
    let wildcard_blocks: Vec<&ConfigBlock> = blocks
        .iter()
        .filter(|b| b.patterns.iter().any(|p| p.contains('*') || p.contains('?')))
        .collect();

    let mut out = Vec::new();
    let mut seen_aliases: HashSet<String> = HashSet::new();

    for blk in blocks {
        for alias in &blk.patterns {
            if alias.starts_with('!') || alias.contains('*') || alias.contains('?') {
                continue;
            }
            if !seen_aliases.insert(alias.to_string()) {
                continue;
            }

            let mut host_name = blk.host_name.clone();
            let mut user = blk.user.clone();
            let mut port = blk.port;
            let mut identity_files = blk.identity_files.clone();
            let mut keepalive = blk.server_alive_interval;
            let mut proxy_cmd = blk.proxy_command.clone();
            let mut proxy_jump = blk.proxy_jump.clone();
            let mut local_forwards = blk.local_forwards.clone();
            let mut dynamic_forwards = blk.dynamic_forwards.clone();

            for wb in &wildcard_blocks {
                if !pattern_list_matches(&wb.patterns, alias) {
                    continue;
                }
                if host_name.is_none() {
                    host_name = wb.host_name.clone();
                }
                if user.is_none() {
                    user = wb.user.clone();
                }
                if port.is_none() {
                    port = wb.port;
                }
                if identity_files.is_empty() {
                    identity_files = wb.identity_files.clone();
                }
                if keepalive.is_none() {
                    keepalive = wb.server_alive_interval;
                }
                if proxy_cmd.is_none() {
                    proxy_cmd = wb.proxy_command.clone();
                }
                if proxy_jump.is_none() {
                    proxy_jump = wb.proxy_jump.clone();
                }
                if local_forwards.is_empty() {
                    local_forwards = wb.local_forwards.clone();
                }
                if dynamic_forwards.is_empty() {
                    dynamic_forwards = wb.dynamic_forwards.clone();
                }
            }

            let raw_host = host_name.unwrap_or_else(|| alias.clone());
            let resolved_host = raw_host.replace("%h", alias);
            let resolved_user = user.unwrap_or_else(|| default_user.to_string());
            let resolved_port = port.unwrap_or(22);

            let resolved_key = resolve_identity_file(&identity_files, keys);
            let auth_method = if resolved_key.is_some() {
                AuthMethod::PublicKey
            } else {
                AuthMethod::Password
            };

            let mut remarks = vec![format!("导入自 ~/.ssh/config (Host {alias})")];
            let mut proxy = ProxyConfig::default();
            if let Some(pc) = &proxy_cmd {
                if let Some(parsed_proxy) = parse_proxy_command(pc) {
                    proxy = parsed_proxy;
                    remarks.push(format!("ProxyCommand: {pc}"));
                } else {
                    remarks.push(format!("未自动转换的 ProxyCommand: {pc}"));
                }
            }
            if let Some(pj) = &proxy_jump {
                remarks.push(format!("原 ProxyJump: {pj}"));
            }

            let mut tunnels = Vec::new();
            for (idx, (bh, bp, th, tp)) in local_forwards.into_iter().enumerate() {
                tunnels.push(TunnelRule {
                    id: Uuid::new_v4().to_string(),
                    name: format!("local-{}", idx + 1),
                    tunnel_type: "local".into(),
                    bind_host: bh,
                    bind_port: bp,
                    target_host: th,
                    target_port: tp,
                    enabled: true,
                });
            }
            for (idx, (bh, bp)) in dynamic_forwards.into_iter().enumerate() {
                tunnels.push(TunnelRule {
                    id: Uuid::new_v4().to_string(),
                    name: format!("socks5-{}", idx + 1),
                    tunnel_type: "dynamic".into(),
                    bind_host: bh,
                    bind_port: bp,
                    target_host: String::new(),
                    target_port: 0,
                    enabled: true,
                });
            }

            let is_code_host = is_code_hosting_domain(&resolved_host) || is_code_hosting_domain(alias);

            out.push(SshImportCandidate {
                id: Uuid::new_v4().to_string(),
                source: "config".into(),
                alias: alias.clone(),
                host: resolved_host,
                port: resolved_port,
                username: resolved_user,
                auth_method,
                private_key_path: resolved_key,
                proxy,
                tunnels,
                keepalive_interval_secs: keepalive.unwrap_or(30),
                remark: remarks.join(" | "),
                is_code_host,
            });
        }
    }

    out
}

fn resolve_identity_file(identity_files: &[String], keys: &[DiscoveredSshKey]) -> Option<String> {
    let home_str = dirs::home_dir()
        .map(|h| h.to_string_lossy().to_string())
        .unwrap_or_default();

    for raw in identity_files {
        let substituted = raw.replace("%d", &home_str);
        let expanded = crate::storage::expand_tilde(&substituted);
        if expanded.is_file() {
            return Some(to_display_path(&expanded));
        }
    }
    if let Some(first_raw) = identity_files.first() {
        return Some(first_raw.clone());
    }
    keys.first().map(|k| k.display_path.clone())
}


fn strip_ssh_comment(line: &str) -> &str {
    let mut in_quotes = false;
    for (idx, ch) in line.char_indices() {
        match ch {
            '"' => in_quotes = !in_quotes,
            '#' if !in_quotes => return &line[..idx],
            _ => {}
        }
    }
    line
}

fn split_ssh_directive(line: &str) -> Option<(&str, &str)> {
    let mut split_idx = None;
    for (idx, ch) in line.char_indices() {
        if ch.is_whitespace() || ch == '=' {
            split_idx = Some((idx, ch));
            break;
        }
    }
    let (idx, ch) = split_idx?;
    let key = &line[..idx];
    let mut rest = &line[idx + ch.len_utf8()..];
    rest = rest.trim_start();
    if let Some(stripped) = rest.strip_prefix('=') {
        rest = stripped.trim_start();
    }
    if key.is_empty() || rest.is_empty() {
        return None;
    }
    Some((key, rest))
}

fn tokenize_ssh_args(input: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;

    for ch in input.chars() {
        match ch {
            '"' => in_quotes = !in_quotes,
            c if c.is_whitespace() && !in_quotes => {
                if !cur.is_empty() {
                    tokens.push(std::mem::take(&mut cur));
                }
            }
            c => cur.push(c),
        }
    }
    if !cur.is_empty() {
        tokens.push(cur);
    }
    tokens
}

fn resolve_include_paths(pattern: &str, current_file: &Path, ssh_dir: &Path) -> Vec<PathBuf> {
    let expanded = if pattern.starts_with("~/") || pattern == "~" {
        crate::storage::expand_tilde(pattern)
    } else {
        let p = Path::new(pattern);
        if p.is_absolute() {
            p.to_path_buf()
        } else {
            let from_ssh = ssh_dir.join(p);
            if from_ssh.exists() || pattern.contains('*') {
                from_ssh
            } else {
                current_file.parent().unwrap_or(ssh_dir).join(p)
            }
        }
    };

    let pat_str = expanded.to_string_lossy();
    if !pat_str.contains('*') && !pat_str.contains('?') {
        return if expanded.is_file() {
            vec![expanded]
        } else {
            vec![]
        };
    }

    let Some(parent) = expanded.parent() else {
        return vec![];
    };
    let Some(file_pat) = expanded.file_name().and_then(|n| n.to_str()) else {
        return vec![];
    };
    let Ok(entries) = fs::read_dir(parent) else {
        return vec![];
    };

    let mut matched: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && p.file_name()
                    .and_then(|n| n.to_str())
                    .map(|name| wildcard_match(file_pat, name))
                    .unwrap_or(false)
        })
        .collect();
    matched.sort();
    matched
}

fn pattern_list_matches(patterns: &[String], alias: &str) -> bool {
    let mut matched = false;
    for pat in patterns {
        if let Some(neg) = pat.strip_prefix('!') {
            if wildcard_match(neg, alias) {
                return false;
            }
        } else if wildcard_match(pat, alias) {
            matched = true;
        }
    }
    matched
}

fn wildcard_match(pattern: &str, text: &str) -> bool {
    let p: Vec<char> = pattern.chars().collect();
    let t: Vec<char> = text.chars().collect();
    let mut dp = vec![vec![false; t.len() + 1]; p.len() + 1];
    dp[0][0] = true;
    for i in 1..=p.len() {
        if p[i - 1] == '*' {
            dp[i][0] = dp[i - 1][0];
        }
    }
    for i in 1..=p.len() {
        for j in 1..=t.len() {
            dp[i][j] = match p[i - 1] {
                '*' => dp[i - 1][j] || dp[i][j - 1],
                '?' => dp[i - 1][j - 1],
                c => dp[i - 1][j - 1] && c == t[j - 1],
            };
        }
    }
    dp[p.len()][t.len()]
}

fn parse_bind_host_port(raw: &str) -> Option<(String, u16)> {
    let token = tokenize_ssh_args(raw).into_iter().next()?;
    if let Some((host, port_str)) = token.rsplit_once(':') {
        let port = port_str.parse::<u16>().ok()?;
        let bind_host = if host.is_empty() || host == "*" {
            "127.0.0.1".to_string()
        } else {
            host.trim_matches(&['[', ']'][..]).to_string()
        };
        Some((bind_host, port))
    } else {
        let port = token.parse::<u16>().ok()?;
        Some(("127.0.0.1".into(), port))
    }
}

fn parse_local_forward(raw: &str) -> Option<(String, u16, String, u16)> {
    let args = tokenize_ssh_args(raw);
    if args.len() < 2 {
        return None;
    }
    let (bind_host, bind_port) = parse_bind_host_port(&args[0])?;
    let (target_host, target_port) = args[1].rsplit_once(':')?;
    let t_port = target_port.parse::<u16>().ok()?;
    Some((
        bind_host,
        bind_port,
        target_host.trim_matches(&['[', ']'][..]).to_string(),
        t_port,
    ))
}

fn parse_proxy_command(cmd: &str) -> Option<ProxyConfig> {
    let tokens = tokenize_ssh_args(cmd);
    let mut proxy_type = "socks5".to_string();
    let mut proxy_addr: Option<String> = None;

    let mut i = 0;
    while i < tokens.len() {
        let t = tokens[i].as_str();
        if t == "-X" && i + 1 < tokens.len() {
            let mode = tokens[i + 1].to_ascii_lowercase();
            if mode == "connect" || mode.contains("http") {
                proxy_type = "http".into();
            } else if mode == "5" || mode == "4" || mode.contains("socks") {
                proxy_type = "socks5".into();
            }
            i += 2;
            continue;
        }
        if (t == "-x" || t == "--proxy" || t == "-S" || t == "-H") && i + 1 < tokens.len() {
            proxy_addr = Some(tokens[i + 1].clone());
            if t == "-H" {
                proxy_type = "http".into();
            }
            i += 2;
            continue;
        }
        i += 1;
    }

    let addr = proxy_addr?;
    let (host, port_str) = addr.rsplit_once(':')?;
    let port = port_str.parse::<u16>().ok()?;
    Some(ProxyConfig {
        enabled: true,
        proxy_type,
        host: host.trim_matches(&['[', ']'][..]).to_string(),
        port,
        username: None,
        password: None,
    })
}

