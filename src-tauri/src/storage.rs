use crate::models::{AppSettings, AppStateStore, ConnectionProfile, QuickCommand, QuickCommandGroup};
use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use anyhow::{Context, Result};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use rand::RngCore;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::PathBuf;
use uuid::Uuid;

const ENC_PREFIX: &str = "enc:v1:";

fn config_dir() -> PathBuf {
    let base = dirs::config_dir().unwrap_or_else(|| PathBuf::from("."));
    base.join("rainshell")
}

fn state_file() -> PathBuf {
    config_dir().join("store.json")
}

pub fn expand_tilde(path: &str) -> PathBuf {
    let trimmed = path.trim();
    if trimmed == "~" {
        return dirs::home_dir().unwrap_or_else(|| PathBuf::from("."));
    }
    if let Some(rest) = trimmed
        .strip_prefix("~/")
        .or_else(|| trimmed.strip_prefix("~\\"))
    {
        return dirs::home_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join(rest);
    }
    PathBuf::from(trimmed)
}

pub fn default_download_dir() -> String {
    dirs::download_dir()
        .unwrap_or_else(|| dirs::home_dir().unwrap_or_else(|| PathBuf::from(".")))
        .join("rainshell-downloads")
        .to_string_lossy()
        .to_string()
}

/// Derives a machine-local AES-256 key so saved SSH passwords are never stored in plaintext.
fn derive_local_key() -> [u8; 32] {
    let machine_id = crate::platform::machine_fingerprint();
    let mut hasher = Sha256::new();
    hasher.update(b"rainshell-local-vault-v1:");
    hasher.update(machine_id.trim().as_bytes());
    hasher.finalize().into()
}

pub fn encrypt_secret(plain: &str) -> Result<String> {
    if plain.is_empty() || plain.starts_with(ENC_PREFIX) {
        return Ok(plain.to_string());
    }
    let key = derive_local_key();
    let cipher = Aes256Gcm::new_from_slice(&key).context("invalid AES key")?;
    let mut nonce_bytes = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ciphertext = cipher
        .encrypt(nonce, plain.as_bytes())
        .map_err(|e| anyhow::anyhow!("encryption failed: {e}"))?;
    let mut combined = Vec::with_capacity(12 + ciphertext.len());
    combined.extend_from_slice(&nonce_bytes);
    combined.extend_from_slice(&ciphertext);
    Ok(format!("{ENC_PREFIX}{}", B64.encode(combined)))
}

pub fn decrypt_secret(stored: &str) -> String {
    let Some(encoded) = stored.strip_prefix(ENC_PREFIX) else {
        return stored.to_string();
    };
    let Ok(bytes) = B64.decode(encoded) else {
        return String::new();
    };
    if bytes.len() <= 12 {
        return String::new();
    }
    let key = derive_local_key();
    let Ok(cipher) = Aes256Gcm::new_from_slice(&key) else {
        return String::new();
    };
    let nonce = Nonce::from_slice(&bytes[..12]);
    match cipher.decrypt(nonce, &bytes[12..]) {
        Ok(pt) => String::from_utf8(pt).unwrap_or_default(),
        Err(_) => String::new(),
    }
}

pub fn load_store() -> AppStateStore {
    let path = state_file();
    let mut store = if let Ok(raw) = fs::read_to_string(&path) {
        serde_json::from_str::<AppStateStore>(&raw).unwrap_or_default()
    } else {
        default_seeded_store()
    };

    if store.settings.is_none() {
        store.settings = Some(AppSettings {
            download_dir: default_download_dir(),
            ..AppSettings::default()
        });
    } else if let Some(s) = &mut store.settings {
        if s.download_dir.trim().is_empty() {
            s.download_dir = default_download_dir();
        }
    }

    // Decrypt secrets in memory for active use
    for conn in &mut store.connections {
        if let Some(pw) = &conn.password {
            conn.password = Some(decrypt_secret(pw));
        }
        if let Some(pp) = &conn.private_key_passphrase {
            conn.private_key_passphrase = Some(decrypt_secret(pp));
        }
        if let Some(proxy_pw) = &conn.proxy.password {
            conn.proxy.password = Some(decrypt_secret(proxy_pw));
        }
    }
    store
}

pub fn save_store(store: &AppStateStore) -> Result<()> {
    let dir = config_dir();
    fs::create_dir_all(&dir)?;

    let mut sanitized = store.clone();
    for conn in &mut sanitized.connections {
        if let Some(pw) = &conn.password {
            conn.password = Some(encrypt_secret(pw)?);
        }
        if let Some(pp) = &conn.private_key_passphrase {
            conn.private_key_passphrase = Some(encrypt_secret(pp)?);
        }
        if let Some(proxy_pw) = &conn.proxy.password {
            conn.proxy.password = Some(encrypt_secret(proxy_pw)?);
        }
    }

    let json = serde_json::to_string_pretty(&sanitized)?;
    fs::write(state_file(), json)?;
    Ok(())
}

fn default_seeded_store() -> AppStateStore {
    let default_group_id = Uuid::new_v4().to_string();
    AppStateStore {
        folders: vec![],
        connections: vec![],
        command_groups: vec![QuickCommandGroup {
            id: default_group_id.clone(),
            name: "常用运维命令".into(),
        }],
        quick_commands: vec![
            QuickCommand {
                id: Uuid::new_v4().to_string(),
                group_id: default_group_id.clone(),
                name: "系统概览".into(),
                command: "uname -a && uptime && free -h && df -h".into(),
                auto_enter: true,
            },
            QuickCommand {
                id: Uuid::new_v4().to_string(),
                group_id: default_group_id.clone(),
                name: "监听端口 (ss)".into(),
                command: "ss -tulnp".into(),
                auto_enter: true,
            },
            QuickCommand {
                id: Uuid::new_v4().to_string(),
                group_id: default_group_id,
                name: "Docker 容器状态".into(),
                command: "docker ps --format 'table {{.Names}}\\t{{.Status}}\\t{{.Ports}}'".into(),
                auto_enter: true,
            },
        ],
        settings: Some(AppSettings {
            download_dir: default_download_dir(),
            ..AppSettings::default()
        }),
    }
}

pub fn load_image_data_url(raw_path: &str) -> Result<String> {
    const MAX_BYTES: u64 = 16 * 1024 * 1024;
    let expanded = expand_tilde(raw_path);
    let meta = fs::metadata(&expanded).with_context(|| format!("无法访问壁纸文件: {}", expanded.display()))?;
    if !meta.is_file() {
        return Err(anyhow::anyhow!("路径不是文件: {}", expanded.display()));
    }
    if meta.len() > MAX_BYTES {
        return Err(anyhow::anyhow!("壁纸文件过大（超过 16 MB 限制）"));
    }
    let bytes = fs::read(&expanded)?;
    let ext = expanded
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        _ => "image/png",
    };
    Ok(format!("data:{mime};base64,{}", B64.encode(bytes)))
}

pub fn upsert_connection(store: &mut AppStateStore, mut profile: ConnectionProfile) -> ConnectionProfile {
    if profile.id.is_empty() {
        profile.id = Uuid::new_v4().to_string();
    }
    if let Some(existing) = store.connections.iter_mut().find(|c| c.id == profile.id) {
        *existing = profile.clone();
    } else {
        store.connections.push(profile.clone());
    }
    profile
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_encrypt_decrypt_roundtrip() {
        let secret = "p@ssw0rd!中文";
        let encrypted = encrypt_secret(secret).expect("encrypt should succeed");
        assert!(encrypted.starts_with(ENC_PREFIX));
        assert_ne!(encrypted, secret);
        assert_eq!(decrypt_secret(&encrypted), secret);
    }

    #[test]
    fn test_encrypt_empty_and_idempotent() {
        assert_eq!(encrypt_secret("").unwrap(), "");
        let encrypted = encrypt_secret("abc").unwrap();
        assert_eq!(encrypt_secret(&encrypted).unwrap(), encrypted);
        assert_eq!(decrypt_secret("plain-legacy"), "plain-legacy");
    }

    #[test]
    fn test_expand_tilde() {
        let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("."));
        assert_eq!(expand_tilde("~"), home);
        assert_eq!(expand_tilde("~/.ssh/id_ed25519"), home.join(".ssh/id_ed25519"));
        assert_eq!(expand_tilde("/tmp/test"), PathBuf::from("/tmp/test"));
    }

    #[test]
    fn test_legacy_store_settings_compat() {
        let raw = r#"{
            "folders": [],
            "connections": [],
            "commandGroups": [],
            "quickCommands": [],
            "settings": {
                "downloadDir": "/tmp/dl",
                "closeManagerOnConnect": false,
                "theme": "dark",
                "terminalFontSize": 15,
                "terminalFontFamily": "monospace"
            }
        }"#;
        let parsed: AppStateStore = serde_json::from_str(raw).expect("legacy store must deserialize");
        let s = parsed.settings.expect("settings present");
        assert_eq!(s.download_dir, "/tmp/dl");
        assert!(!s.close_manager_on_connect);
        assert_eq!(s.theme, "dark");
        assert_eq!(s.terminal_font_size, 15);
        assert_eq!(s.ui_color_theme, "ocean");
        assert!(s.follow_terminal_cwd);
        assert!(s.display_items.show_gpu_util);
        assert!(!s.display_items.show_gpu_vram);
        assert_eq!(s.sidebar_width, 224);
        assert_eq!(s.bottom_panel_height, 250);
    }
}
