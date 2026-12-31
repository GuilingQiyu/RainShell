use super::connection::{ConnectionFolder, ConnectionProfile, QuickCommand, QuickCommandGroup};
use serde::{Deserialize, Serialize};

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

fn default_sftp_tree_width() -> u16 {
    190
}

fn default_tab_bar_position() -> String {
    "top".into()
}

fn default_vertical_tab_width() -> u16 {
    196
}

fn default_metrics_refresh_interval_ms() -> u32 {
    2000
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

fn default_language() -> String {
    "system".into()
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
pub struct TabGroupItem {
    pub id: String,
    pub name: String,
    pub color: String,
    #[serde(default)]
    pub collapsed: bool,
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
    #[serde(default = "default_language")]
    pub language: String, // "system" | "zh_CN" | "en_US"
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
    #[serde(default = "default_true")]
    pub sftp_show_tree: bool,
    #[serde(default = "default_sftp_tree_width")]
    pub sftp_tree_width: u16,
    #[serde(default = "default_tab_bar_position")]
    pub tab_bar_position: String, // "top" | "left"
    #[serde(default = "default_vertical_tab_width")]
    pub vertical_tab_width: u16,
    #[serde(default = "default_metrics_refresh_interval_ms")]
    pub metrics_refresh_interval_ms: u32,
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
            language: default_language(),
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
            sftp_show_tree: true,
            sftp_tree_width: default_sftp_tree_width(),
            tab_bar_position: default_tab_bar_position(),
            vertical_tab_width: default_vertical_tab_width(),
            metrics_refresh_interval_ms: default_metrics_refresh_interval_ms(),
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
    #[serde(default)]
    pub tab_groups: Vec<TabGroupItem>,
    pub settings: Option<AppSettings>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub decrypt_warnings: Vec<String>,
}
