use serde::{Deserialize, Serialize};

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
pub struct GpuUsageItem {
    pub index: u32,
    pub name: String,
    pub util_pct: f64,
    pub vram_used_mb: f64,
    pub vram_total_mb: f64,
    pub vram_pct: f64,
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
    #[serde(default)]
    pub gpus: Vec<GpuUsageItem>,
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
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalNetworkInterface {
    pub name: String,
    pub ipv4: Option<String>,
    pub ipv6: Option<String>,
    pub is_default: bool,
    pub is_virtual: bool,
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
    #[serde(default)]
    pub interface: Option<String>,
    #[serde(default)]
    pub elevated: bool,
    #[serde(default)]
    pub needs_elevation: bool,
    #[serde(default)]
    pub elevation_reason: Option<String>,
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

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RemoteCommandHistory {
    pub commands: Vec<String>,
    pub sources: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckReport {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub release_url: String,
    pub published_at: Option<String>,
    pub release_notes: String,
}
