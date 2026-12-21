use anyhow::{Context, Result};
use base64::{engine::general_purpose::STANDARD as B64, engine::general_purpose::STANDARD_NO_PAD as B64_NO_PAD, Engine as _};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HostKeyCheckResult {
    Matched,
    Unknown,
    Mismatch {
        expected_key_type: String,
        expected_fingerprint: String,
    },
}

pub fn default_known_hosts_path() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".ssh")
        .join("known_hosts")
}

pub fn format_host_token(host: &str, port: u16) -> String {
    let trimmed = host.trim().to_ascii_lowercase();
    if port == 22 {
        trimmed
    } else {
        format!("[{trimmed}]:{port}")
    }
}

pub fn sha256_fingerprint_from_bytes(key_bytes: &[u8]) -> String {
    let digest = Sha256::digest(key_bytes);
    format!("SHA256:{}", B64_NO_PAD.encode(digest))
}

pub fn sha256_fingerprint_from_b64(key_b64: &str) -> String {
    if let Ok(bytes) = B64.decode(key_b64.trim()) {
        sha256_fingerprint_from_bytes(&bytes)
    } else {
        "SHA256:<invalid>".to_string()
    }
}

fn host_field_matches(host_field: &str, target_token: &str) -> bool {
    if host_field.starts_with("|1|") {
        // Hashed OpenSSH entries are preserved untouched; plaintext matching applies to unhashed tokens.
        return false;
    }
    host_field
        .split(',')
        .any(|tok| tok.trim().eq_ignore_ascii_case(target_token))
}

pub fn check_known_hosts_content(
    content: &str,
    host: &str,
    port: u16,
    presented_key_type: &str,
    presented_key_b64: &str,
) -> HostKeyCheckResult {
    let target = format_host_token(host, port);
    let mut mismatch: Option<(String, String)> = None;

    for raw_line in content.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') || line.starts_with('@') {
            continue;
        }
        let mut parts = line.split_whitespace();
        let (Some(hosts), Some(ktype), Some(kb64)) = (parts.next(), parts.next(), parts.next()) else {
            continue;
        };
        if !host_field_matches(hosts, &target) {
            continue;
        }
        if ktype == presented_key_type && kb64 == presented_key_b64 {
            return HostKeyCheckResult::Matched;
        }
        if mismatch.is_none() {
            mismatch = Some((ktype.to_string(), sha256_fingerprint_from_b64(kb64)));
        }
    }

    if let Some((expected_key_type, expected_fingerprint)) = mismatch {
        HostKeyCheckResult::Mismatch {
            expected_key_type,
            expected_fingerprint,
        }
    } else {
        HostKeyCheckResult::Unknown
    }
}

pub fn check_known_hosts_file(
    path: &Path,
    host: &str,
    port: u16,
    presented_key_type: &str,
    presented_key_b64: &str,
) -> HostKeyCheckResult {
    let Ok(content) = fs::read_to_string(path) else {
        return HostKeyCheckResult::Unknown;
    };
    check_known_hosts_content(&content, host, port, presented_key_type, presented_key_b64)
}

pub fn upsert_known_host(
    path: &Path,
    host: &str,
    port: u16,
    key_type: &str,
    key_b64: &str,
    replace_existing: bool,
) -> Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).with_context(|| format!("无法创建目录: {}", parent.display()))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(parent, fs::Permissions::from_mode(0o700));
        }
    }

    let target = format_host_token(host, port);
    let existing = fs::read_to_string(path).unwrap_or_default();
    let mut out_lines: Vec<String> = Vec::new();

    for raw_line in existing.lines() {
        let trimmed = raw_line.trim();
        if replace_existing && !trimmed.is_empty() && !trimmed.starts_with('#') && !trimmed.starts_with('@') {
            let mut parts = trimmed.split_whitespace();
            if let (Some(hosts), Some(_ktype), Some(_kb64)) = (parts.next(), parts.next(), parts.next()) {
                if host_field_matches(hosts, &target) {
                    let remaining: Vec<&str> = hosts
                        .split(',')
                        .filter(|t| !t.trim().eq_ignore_ascii_case(&target))
                        .collect();
                    if remaining.is_empty() {
                        continue;
                    }
                    let rest: Vec<&str> = trimmed.split_whitespace().skip(1).collect();
                    out_lines.push(format!("{} {}", remaining.join(","), rest.join(" ")));
                    continue;
                }
            }
        }
        out_lines.push(raw_line.to_string());
    }

    out_lines.push(format!("{target} {key_type} {key_b64}"));
    let mut final_content = out_lines.join("\n");
    final_content.push('\n');

    fs::write(path, final_content).with_context(|| format!("无法写入 known_hosts: {}", path.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o644));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_format_host_token() {
        assert_eq!(format_host_token("Example.COM", 22), "example.com");
        assert_eq!(format_host_token("1.2.3.4", 2222), "[1.2.3.4]:2222");
    }

    #[test]
    fn test_check_known_hosts_match_and_mismatch() {
        let key_a = B64.encode(b"fake-ed25519-key-a");
        let key_b = B64.encode(b"fake-ed25519-key-b");
        let content = format!(
            "# comment\nhk.example.com ssh-ed25519 {key_a}\n[10.0.0.2]:12022 ssh-ed25519 {key_a}\n"
        );

        assert_eq!(
            check_known_hosts_content(&content, "hk.example.com", 22, "ssh-ed25519", &key_a),
            HostKeyCheckResult::Matched
        );
        assert_eq!(
            check_known_hosts_content(&content, "10.0.0.2", 12022, "ssh-ed25519", &key_a),
            HostKeyCheckResult::Matched
        );
        assert_eq!(
            check_known_hosts_content(&content, "new.example.com", 22, "ssh-ed25519", &key_a),
            HostKeyCheckResult::Unknown
        );
        assert!(matches!(
            check_known_hosts_content(&content, "hk.example.com", 22, "ssh-ed25519", &key_b),
            HostKeyCheckResult::Mismatch { .. }
        ));
    }

    #[test]
    fn test_upsert_known_host_replace() {
        let dir = std::env::temp_dir().join(format!("rainshell_kh_{}", uuid::Uuid::new_v4()));
        let file = dir.join("known_hosts");
        let key_a = B64.encode(b"key-old");
        let key_b = B64.encode(b"key-new");

        upsert_known_host(&file, "demo.local", 2222, "ssh-ed25519", &key_a, false).unwrap();
        assert_eq!(
            check_known_hosts_file(&file, "demo.local", 2222, "ssh-ed25519", &key_a),
            HostKeyCheckResult::Matched
        );

        upsert_known_host(&file, "demo.local", 2222, "ssh-ed25519", &key_b, true).unwrap();
        assert_eq!(
            check_known_hosts_file(&file, "demo.local", 2222, "ssh-ed25519", &key_b),
            HostKeyCheckResult::Matched
        );
        let _ = fs::remove_dir_all(dir);
    }
}
