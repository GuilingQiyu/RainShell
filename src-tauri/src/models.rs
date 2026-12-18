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
pub struct AppSettings {
    pub download_dir: String,
    pub close_manager_on_connect: bool,
    pub theme: String, // "light" | "dark" | "system"
    pub terminal_font_size: u16,
    pub terminal_font_family: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AppStateStore {
    pub folders: Vec<ConnectionFolder>,
    pub connections: Vec<ConnectionProfile>,
    pub command_groups: Vec<QuickCommandGroup>,
    pub quick_commands: Vec<QuickCommand>,
    pub settings: Option<AppSettings>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopProcessItem {
    pub pid: u32,
    pub mem_mb: f64,
    pub cpu_pct: f64,
    pub command: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskUsageItem {
    pub mount: String,
    pub used_bytes: u64,
    pub avail_bytes: u64,
    pub total_bytes: u64,
    pub use_pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NicThroughput {
    pub name: String,
    pub rx_bytes_per_sec: u64,
    pub tx_bytes_per_sec: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerMetrics {
    pub host: String,
    pub uptime_text: String,
    pub load_avg: [f64; 3],
    pub cpu_pct: f64,
    pub mem_used_mb: f64,
    pub mem_total_mb: f64,
    pub mem_pct: f64,
    pub swap_used_mb: f64,
    pub swap_total_mb: f64,
    pub swap_pct: f64,
    pub top_processes: Vec<TopProcessItem>,
    pub nics: Vec<NicThroughput>,
    pub disks: Vec<DiskUsageItem>,
    pub ping_ms: Option<f64>,
    pub ping_method: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemInfoDetail {
    pub hostname: String,
    pub os_pretty_name: String,
    pub kernel: String,
    pub arch: String,
    pub cpu_model: String,
    pub cpu_cores: u32,
    pub mem_total_mb: f64,
    pub swap_total_mb: f64,
    pub virtualization: String,
    pub ip_addresses: Vec<String>,
    pub uptime_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessDetail {
    pub pid: u32,
    pub user: String,
    pub mem_mb: f64,
    pub cpu_pct: f64,
    pub command: String,
    pub exe_path: String,
    pub state: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkConnectionEntry {
    pub pid: Option<u32>,
    pub process_name: String,
    pub protocol: String,
    pub listen_ip: String,
    pub port: u16,
    pub remote_ip_count: u32,
    pub connection_count: u32,
    pub state: String,
    pub rx_bytes_per_sec: u64,
    pub tx_bytes_per_sec: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TracerouteHop {
    pub hop: u8,
    pub ip: String,
    pub rtt_ms: Option<f64>,
    pub loss_pct: f64,
    pub location: String,
    pub asn: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TracerouteReport {
    pub target_host: String,
    pub resolved_ip: String,
    pub method: String,
    pub hops: Vec<TracerouteHop>,
    pub whois_summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeedTestProgress {
    pub session_id: String,
    pub phase: String, // "download" | "upload" | "done" | "error"
    pub download_bps: f64,
    pub upload_bps: f64,
    pub progress_pct: f64,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteFileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub is_symlink: bool,
    pub size: u64,
    pub modified_at: String,
    pub permissions: String,
    pub owner: String,
    pub group: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SftpListResult {
    pub cwd: String,
    pub entries: Vec<RemoteFileEntry>,
    pub fallback_mode: bool,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferEvent {
    pub id: String,
    pub session_id: String,
    pub direction: String, // "upload" | "download"
    pub file_name: String,
    pub local_path: String,
    pub remote_path: String,
    pub transferred_bytes: u64,
    pub total_bytes: u64,
    pub speed_bps: f64,
    pub status: String, // "running" | "completed" | "error"
    pub error: Option<String>,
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
