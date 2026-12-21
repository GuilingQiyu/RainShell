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

fn default_true() -> bool {
    true
}

fn default_ui_color_theme() -> String {
    "ocean".into()
}

fn default_ui_font_family() -> String {
    "system-ui, -apple-system, 'Noto Sans CJK SC', 'PingFang SC', 'Microsoft YaHei UI', sans-serif".into()
}

fn default_ui_font_size() -> u16 {
    13
}

fn default_ui_scale_pct() -> u16 {
    100
}

fn default_sidebar_width() -> u16 {
    224
}

fn default_bottom_panel_height() -> u16 {
    250
}

fn default_sftp_view_mode() -> String {
    "list".into()
}

fn default_terminal_font_size() -> u16 {
    14
}

fn default_terminal_font_family() -> String {
    "'JetBrains Mono', 'Cascadia Mono', 'SF Mono', 'Menlo', 'Consolas', 'Noto Sans Mono', monospace".into()
}

fn default_theme() -> String {
    "light".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct DisplayItemsConfig {
    pub show_sidebar: bool,
    pub show_host_info: bool,
    pub show_uptime_load: bool,
    pub show_cpu: bool,
    pub show_memory: bool,
    pub show_swap: bool,
    pub show_gpu_util: bool,
    pub show_gpu_vram: bool,
    pub show_top_processes: bool,
    pub show_network_chart: bool,
    pub show_latency_chart: bool,
    pub show_diagnostic_buttons: bool,
    pub show_disks: bool,
    pub show_bottom_panel: bool,
    pub show_command_bar: bool,
}

impl Default for DisplayItemsConfig {
    fn default() -> Self {
        Self {
            show_sidebar: true,
            show_host_info: true,
            show_uptime_load: true,
            show_cpu: true,
            show_memory: true,
            show_swap: true,
            show_gpu_util: true,
            show_gpu_vram: false,
            show_top_processes: true,
            show_network_chart: true,
            show_latency_chart: true,
            show_diagnostic_buttons: true,
            show_disks: true,
            show_bottom_panel: true,
            show_command_bar: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct TerminalColorPalette {
    pub foreground: String,
    pub cursor: String,
    pub selection_background: String,
    pub black: String,
    pub red: String,
    pub green: String,
    pub yellow: String,
    pub blue: String,
    pub magenta: String,
    pub cyan: String,
    pub white: String,
    pub bright_black: String,
    pub bright_red: String,
    pub bright_green: String,
    pub bright_yellow: String,
    pub bright_blue: String,
    pub bright_magenta: String,
    pub bright_cyan: String,
    pub bright_white: String,
}

impl Default for TerminalColorPalette {
    fn default() -> Self {
        Self {
            foreground: "#e2e8f0".into(),
            cursor: "#38bdf8".into(),
            selection_background: "#334155".into(),
            black: "#1e293b".into(),
            red: "#f87171".into(),
            green: "#4ade80".into(),
            yellow: "#facc15".into(),
            blue: "#60a5fa".into(),
            magenta: "#c084fc".into(),
            cyan: "#22d3ee".into(),
            white: "#e2e8f0".into(),
            bright_black: "#64748b".into(),
            bright_red: "#fca5a5".into(),
            bright_green: "#86efac".into(),
            bright_yellow: "#fde047".into(),
            bright_blue: "#93c5fd".into(),
            bright_magenta: "#d8b4fe".into(),
            bright_cyan: "#67e8f9".into(),
            bright_white: "#f8fafc".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct TerminalAppearanceConfig {
    pub background_mode: String, // "preset_solid" | "custom_solid" | "wallpaper"
    pub color_preset_id: String,
    pub custom_bg_color: String,
    pub use_custom_palette: bool,
    pub custom_palette: TerminalColorPalette,
    pub wallpaper_path: String,
    pub wallpaper_overlay_color: String,
    pub wallpaper_overlay_opacity: f64,
    pub wallpaper_blur_px: u8,
    pub wallpaper_fit: String, // "cover" | "contain" | "fill" | "repeat"
}

impl Default for TerminalAppearanceConfig {
    fn default() -> Self {
        Self {
            background_mode: "preset_solid".into(),
            color_preset_id: "deep-slate".into(),
            custom_bg_color: "#181c24".into(),
            use_custom_palette: false,
            custom_palette: TerminalColorPalette::default(),
            wallpaper_path: String::new(),
            wallpaper_overlay_color: "#0f172a".into(),
            wallpaper_overlay_opacity: 0.45,
            wallpaper_blur_px: 0,
            wallpaper_fit: "cover".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default)]
    pub download_dir: String,
    #[serde(default = "default_true")]
    pub close_manager_on_connect: bool,
    #[serde(default = "default_theme")]
    pub theme: String, // "light" | "dark" | "system"
    #[serde(default = "default_terminal_font_size")]
    pub terminal_font_size: u16,
    #[serde(default = "default_terminal_font_family")]
    pub terminal_font_family: String,
    #[serde(default = "default_ui_color_theme")]
    pub ui_color_theme: String,
    #[serde(default = "default_ui_font_family")]
    pub ui_font_family: String,
    #[serde(default = "default_ui_font_size")]
    pub ui_font_size: u16,
    #[serde(default = "default_ui_scale_pct")]
    pub ui_scale_pct: u16,
    #[serde(default = "default_sidebar_width")]
    pub sidebar_width: u16,
    #[serde(default = "default_bottom_panel_height")]
    pub bottom_panel_height: u16,
    #[serde(default = "default_true")]
    pub follow_terminal_cwd: bool,
    #[serde(default = "default_sftp_view_mode")]
    pub sftp_view_mode: String, // "list" | "grid"
    #[serde(default)]
    pub display_items: DisplayItemsConfig,
    #[serde(default)]
    pub terminal_appearance: TerminalAppearanceConfig,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            download_dir: String::new(),
            close_manager_on_connect: true,
            theme: default_theme(),
            terminal_font_size: default_terminal_font_size(),
            terminal_font_family: default_terminal_font_family(),
            ui_color_theme: default_ui_color_theme(),
            ui_font_family: default_ui_font_family(),
            ui_font_size: default_ui_font_size(),
            ui_scale_pct: default_ui_scale_pct(),
            sidebar_width: default_sidebar_width(),
            bottom_panel_height: default_bottom_panel_height(),
            follow_terminal_cwd: true,
            sftp_view_mode: default_sftp_view_mode(),
            display_items: DisplayItemsConfig::default(),
            terminal_appearance: TerminalAppearanceConfig::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AppStateStore {
    pub folders: Vec<ConnectionFolder>,
    pub connections: Vec<ConnectionProfile>,
    pub command_groups: Vec<QuickCommandGroup>,
    pub quick_commands: Vec<QuickCommand>,
    pub settings: Option<AppSettings>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub decrypt_warnings: Vec<String>,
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

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RemoteCommandHistory {
    pub commands: Vec<String>,
    pub sources: Vec<String>,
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
