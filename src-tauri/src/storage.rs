use crate::models::{AppSettings, AppStateStore, ConnectionProfile, QuickCommand, QuickCommandGroup};
use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use anyhow::{Context, Result};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use rand::RngCore;
use sha2::{Digest, Sha256};
use parking_lot::Mutex;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
#[cfg(test)]
use std::sync::OnceLock;
use uuid::Uuid;

const ENC_PREFIX_V1: &str = "enc:v1:";
const ENC_PREFIX_V2: &str = "enc:v2:";

static VAULT_LOCK: Mutex<()> = Mutex::new(());

fn config_dir() -> PathBuf {
    let base = dirs::config_dir().unwrap_or_else(|| PathBuf::from("."));
    base.join("rainshell")
}

fn state_file() -> PathBuf {
    config_dir().join("store.json")
}

fn vault_key_file() -> PathBuf {
    #[cfg(test)]
    {
        static TEST_VAULT_PATH: OnceLock<PathBuf> = OnceLock::new();
        return TEST_VAULT_PATH
            .get_or_init(|| {
                std::env::temp_dir()
                    .join(format!("rainshell_test_vault_{}", std::process::id()))
                    .join(".vault.key")
            })
            .clone();
    }
    #[cfg(not(test))]
    {
        config_dir().join(".vault.key")
    }
}

fn set_owner_only_dir_perms(path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o700));
    }
    #[cfg(not(unix))]
    let _ = path;
}

fn write_owner_only_file(path: &Path, bytes: &[u8]) -> Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
        set_owner_only_dir_perms(parent);
    }
    let tmp = path.with_extension(format!("tmp.{}", Uuid::new_v4()));
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        let mut f = fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .mode(0o600)
            .open(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
    }
    #[cfg(not(unix))]
    {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
    }
    fs::rename(&tmp, path)?;
    Ok(())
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

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DecryptOutcome {
    pub value: String,
    pub failed: bool,
}

/// Legacy v1 key derivation (kept strictly for seamless backward-compatible decryption).
fn derive_legacy_v1_key() -> [u8; 32] {
    let machine_id = crate::platform::machine_fingerprint();
    let mut hasher = Sha256::new();
    hasher.update(b"rainshell-local-vault-v1:");
    hasher.update(machine_id.trim().as_bytes());
    hasher.finalize().into()
}

fn read_vault_key_file(path: &Path) -> Option<[u8; 32]> {
    let raw = fs::read_to_string(path).ok()?;
    let decoded = B64.decode(raw.trim()).ok()?;
    if decoded.len() != 32 {
        return None;
    }
    let mut out = [0u8; 32];
    out.copy_from_slice(&decoded);
    Some(out)
}

/// Atomically loads or creates a per-user random 32-byte vault secret (mode 0600).
/// Uses a process mutex + `create_new(true)` to prevent TOCTOU races across threads/instances.
fn load_or_create_vault_secret_at(key_path: &Path) -> Result<[u8; 32]> {
    if let Some(existing) = read_vault_key_file(key_path) {
        return Ok(existing);
    }

    let _guard = VAULT_LOCK.lock();
    if let Some(existing) = read_vault_key_file(key_path) {
        return Ok(existing);
    }

    if let Some(parent) = key_path.parent() {
        fs::create_dir_all(parent)?;
        set_owner_only_dir_perms(parent);
    }

    let mut secret = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut secret);
    let encoded = B64.encode(secret);

    let mut opts = fs::OpenOptions::new();
    opts.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }

    match opts.open(key_path) {
        Ok(mut f) => {
            f.write_all(encoded.as_bytes())?;
            f.sync_all()?;
            Ok(secret)
        }
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
            read_vault_key_file(key_path)
                .ok_or_else(|| anyhow::anyhow!("已存在的密钥文件格式无效: {}", key_path.display()))
        }
        Err(e) => Err(e.into()),
    }
}

fn derive_v2_key_at(key_path: &Path) -> Result<[u8; 32]> {
    let vault_secret = load_or_create_vault_secret_at(key_path)?;
    let machine_id = crate::platform::machine_fingerprint();
    let mut hasher = Sha256::new();
    hasher.update(b"rainshell-local-vault-v2:");
    hasher.update(vault_secret);
    hasher.update(machine_id.trim().as_bytes());
    Ok(hasher.finalize().into())
}

fn derive_v2_key() -> Result<[u8; 32]> {
    derive_v2_key_at(&vault_key_file())
}

fn encrypt_with_key(plain: &str, key: &[u8; 32], prefix: &str) -> Result<String> {
    let cipher = Aes256Gcm::new_from_slice(key).context("invalid AES key")?;
    let mut nonce_bytes = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ciphertext = cipher
        .encrypt(nonce, plain.as_bytes())
        .map_err(|e| anyhow::anyhow!("encryption failed: {e}"))?;
    let mut combined = Vec::with_capacity(12 + ciphertext.len());
    combined.extend_from_slice(&nonce_bytes);
    combined.extend_from_slice(&ciphertext);
    Ok(format!("{prefix}{}", B64.encode(combined)))
}

fn decrypt_with_key_checked(encoded: &str, key: &[u8; 32]) -> DecryptOutcome {
    let Ok(bytes) = B64.decode(encoded) else {
        return DecryptOutcome { value: String::new(), failed: true };
    };
    if bytes.len() <= 12 {
        return DecryptOutcome { value: String::new(), failed: true };
    }
    let Ok(cipher) = Aes256Gcm::new_from_slice(key) else {
        return DecryptOutcome { value: String::new(), failed: true };
    };
    let nonce = Nonce::from_slice(&bytes[..12]);
    match cipher.decrypt(nonce, &bytes[12..]) {
        Ok(pt) => match String::from_utf8(pt) {
            Ok(s) => DecryptOutcome { value: s, failed: false },
            Err(_) => DecryptOutcome { value: String::new(), failed: true },
        },
        Err(_) => DecryptOutcome { value: String::new(), failed: true },
    }
}

pub fn encrypt_secret(plain: &str) -> Result<String> {
    if plain.is_empty() || plain.starts_with(ENC_PREFIX_V2) {
        return Ok(plain.to_string());
    }
    let raw_plain = if plain.starts_with(ENC_PREFIX_V1) {
        let dec = decrypt_secret_checked(plain);
        if dec.failed {
            return Err(anyhow::anyhow!("无法解密旧版凭据以升级至 v2"));
        }
        dec.value
    } else {
        plain.to_string()
    };
    if raw_plain.is_empty() {
        return Ok(String::new());
    }
    let key = derive_v2_key()?;
    encrypt_with_key(&raw_plain, &key, ENC_PREFIX_V2)
}

pub fn decrypt_secret_checked(stored: &str) -> DecryptOutcome {
    if let Some(encoded) = stored.strip_prefix(ENC_PREFIX_V2) {
        return match derive_v2_key() {
            Ok(key) => decrypt_with_key_checked(encoded, &key),
            Err(_) => DecryptOutcome { value: String::new(), failed: true },
        };
    }
    if let Some(encoded) = stored.strip_prefix(ENC_PREFIX_V1) {
        let key = derive_legacy_v1_key();
        return decrypt_with_key_checked(encoded, &key);
    }
    DecryptOutcome {
        value: stored.to_string(),
        failed: false,
    }
}

#[cfg(test)]
pub fn decrypt_secret(stored: &str) -> String {
    decrypt_secret_checked(stored).value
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

    // Decrypt secrets in memory and surface actionable warnings if any secret fails decryption
    store.decrypt_warnings.clear();
    for conn in &mut store.connections {
        let label = if conn.name.trim().is_empty() {
            conn.host.clone()
        } else {
            conn.name.clone()
        };
        if let Some(pw) = &conn.password {
            let res = decrypt_secret_checked(pw);
            if res.failed {
                store.decrypt_warnings.push(format!("连接「{label}」的登录密码解密失败"));
            }
            conn.password = Some(res.value);
        }
        if let Some(pp) = &conn.private_key_passphrase {
            let res = decrypt_secret_checked(pp);
            if res.failed {
                store.decrypt_warnings.push(format!("连接「{label}」的私钥口令解密失败"));
            }
            conn.private_key_passphrase = Some(res.value);
        }
        if let Some(proxy_pw) = &conn.proxy.password {
            let res = decrypt_secret_checked(proxy_pw);
            if res.failed {
                store.decrypt_warnings.push(format!("连接「{label}」的代理密码解密失败"));
            }
            conn.proxy.password = Some(res.value);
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

    sanitized.decrypt_warnings.clear();
    let json = serde_json::to_string_pretty(&sanitized)?;
    write_owner_only_file(&state_file(), json.as_bytes())?;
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
        tab_groups: Vec::new(),
        settings: Some(AppSettings {
            download_dir: default_download_dir(),
            ..AppSettings::default()
        }),
        decrypt_warnings: Vec::new(),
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
        assert!(encrypted.starts_with(ENC_PREFIX_V2));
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

    #[test]
    fn test_decrypt_legacy_v1_and_upgrade() {
        let v1_key = derive_legacy_v1_key();
        let legacy = encrypt_with_key("legacy-secret-123", &v1_key, ENC_PREFIX_V1).unwrap();
        assert!(legacy.starts_with(ENC_PREFIX_V1));
        assert_eq!(decrypt_secret(&legacy), "legacy-secret-123");
        let upgraded = encrypt_secret(&legacy).unwrap();
        assert!(upgraded.starts_with(ENC_PREFIX_V2));
        assert_eq!(decrypt_secret(&upgraded), "legacy-secret-123");
    }

    #[test]
    fn test_decrypt_failure_is_observable() {
        let bad = decrypt_secret_checked("enc:v2:not-valid-base64!!!");
        assert!(bad.failed);
        assert!(bad.value.is_empty());

        let tampered = decrypt_secret_checked(&format!("{ENC_PREFIX_V2}{}", B64.encode(vec![0u8; 32])));
        assert!(tampered.failed);
        assert!(tampered.value.is_empty());
    }

    #[test]
    fn test_vault_key_creation_is_concurrency_safe() {
        let dir = std::env::temp_dir().join(format!("rainshell_race_{}", Uuid::new_v4()));
        let key_path = dir.join(".vault.key");
        let handles: Vec<_> = (0..8)
            .map(|_| {
                let kp = key_path.clone();
                std::thread::spawn(move || load_or_create_vault_secret_at(&kp).unwrap())
            })
            .collect();
        let results: Vec<[u8; 32]> = handles.into_iter().map(|h| h.join().unwrap()).collect();
        for r in &results[1..] {
            assert_eq!(r, &results[0]);
        }
        let _ = fs::remove_dir_all(dir);
    }
}
