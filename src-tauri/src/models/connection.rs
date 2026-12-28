use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AuthMethod {
    Password,
    PublicKey,
    KeyboardInteractive,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyConfig {
    pub enabled: bool,
    pub proxy_type: String, // "http" | "socks5"
    pub host: String,
    pub port: u16,
    pub username: Option<String>,
    pub password: Option<String>,
}

impl Default for ProxyConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            proxy_type: "socks5".into(),
            host: String::new(),
            port: 1080,
            username: None,
            password: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TunnelRule {
    pub id: String,
    pub name: String,
    pub tunnel_type: String, // "local" | "remote" | "dynamic"
    pub bind_host: String,
    pub bind_port: u16,
    pub target_host: String,
    pub target_port: u16,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdvancedConfig {
    pub charset: String,
    pub startup_command: String,
    pub backspace_sequence: String, // "del" (0x7f) | "bs" (0x08)
    pub delete_sequence: String,    // "vt220" (\x1b[3~) | "del"
    pub keepalive_interval_secs: u64,
    #[serde(default)]
    pub keepalive_max: Option<usize>,
    #[serde(default)]
    pub no_shell: bool,
    #[serde(default)]
    pub exit_on_forward_failure: bool,
    pub disable_monitor: bool,
}

impl Default for AdvancedConfig {
    fn default() -> Self {
        Self {
            charset: "UTF-8".into(),
            startup_command: String::new(),
            backspace_sequence: "del".into(),
            delete_sequence: "vt220".into(),
            keepalive_interval_secs: 30,
            keepalive_max: None,
            no_shell: false,
            exit_on_forward_failure: false,
            disable_monitor: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionProfile {
    pub id: String,
    pub folder_id: Option<String>,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub auth_method: AuthMethod,
    pub password: Option<String>,
    pub private_key_path: Option<String>,
    pub private_key_passphrase: Option<String>,
    pub remark: String,
    pub proxy: ProxyConfig,
    pub tunnels: Vec<TunnelRule>,
    pub advanced: AdvancedConfig,
    pub last_connected_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionFolder {
    pub id: String,
    pub name: String,
    pub parent_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickCommandGroup {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickCommand {
    pub id: String,
    pub group_id: String,
    pub name: String,
    pub command: String,
    pub auto_enter: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredSshKey {
    pub path: String,
    pub display_path: String,
    pub name: String,
    pub key_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshImportCandidate {
    pub id: String,
    pub source: String, // "config" | "known_hosts"
    pub alias: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub auth_method: AuthMethod,
    pub private_key_path: Option<String>,
    pub proxy: ProxyConfig,
    pub tunnels: Vec<TunnelRule>,
    pub keepalive_interval_secs: u64,
    pub remark: String,
    pub is_code_host: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshDirScanReport {
    pub ssh_dir: String,
    pub config_found: bool,
    pub known_hosts_found: bool,
    pub keys: Vec<DiscoveredSshKey>,
    pub candidates: Vec<SshImportCandidate>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostKeyVerifyRequest {
    pub request_id: String,
    pub session_id: String,
    pub host: String,
    pub port: u16,
    pub key_type: String,
    pub fingerprint: String,
    pub status: String, // "unknown" | "mismatch"
    pub expected_key_type: Option<String>,
    pub expected_fingerprint: Option<String>,
}
