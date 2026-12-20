import type {
  DisplayItemsConfig,
  TerminalAppearanceConfig,
  TerminalColorPalette,
} from "../types";

export interface UiColorThemePreset {
  id: string;
  name: string;
  description: string;
  lightSwatch: string;
  darkSwatch: string;
  accentSwatch: string;
}

export const UI_COLOR_THEMES: UiColorThemePreset[] = [
  {
    id: "ocean",
    name: "蔚蓝海岸",
    description: "清爽中性石板与天蓝强调",
    lightSwatch: "#f1f5f9",
    darkSwatch: "#0f172a",
    accentSwatch: "#0284c7",
  },
  {
    id: "breeze",
    name: "KDE 微风",
    description: "贴近 Plasma Breeze 的冷灰与亮蓝",
    lightSwatch: "#eff0f1",
    darkSwatch: "#1b1e20",
    accentSwatch: "#3daee9",
  },
  {
    id: "nord",
    name: "极地霜雪",
    description: "低饱和度北欧蓝灰与冰川青",
    lightSwatch: "#eceff4",
    darkSwatch: "#2e3440",
    accentSwatch: "#5e81ac",
  },
  {
    id: "emerald",
    name: "森屿翡翠",
    description: "柔雾青灰与翠绿强调色",
    lightSwatch: "#eef4f0",
    darkSwatch: "#0f1a15",
    accentSwatch: "#059669",
  },
  {
    id: "catppuccin",
    name: "星云暮紫",
    description: "柔和薰衣草紫与深邃夜空",
    lightSwatch: "#eaeaf2",
    darkSwatch: "#1e1e2e",
    accentSwatch: "#8839ef",
  },
  {
    id: "amber",
    name: "琥珀暖砂",
    description: "温暖米灰与琥珀金点缀",
    lightSwatch: "#f4f0ea",
    darkSwatch: "#1c1814",
    accentSwatch: "#d97706",
  },
];

export const UI_FONT_PRESETS: { label: string; value: string }[] = [
  {
    label: "系统默认 (跨平台推荐)",
    value:
      "system-ui, -apple-system, 'Noto Sans CJK SC', 'PingFang SC', 'Microsoft YaHei UI', sans-serif",
  },
  {
    label: "Noto Sans SC",
    value: "'Noto Sans CJK SC', 'Noto Sans SC', system-ui, sans-serif",
  },
  {
    label: "MiSans / 苹方",
    value: "'MiSans', 'PingFang SC', 'Hiragino Sans GB', sans-serif",
  },
  {
    label: "微软雅黑 UI",
    value: "'Microsoft YaHei UI', 'Microsoft YaHei', sans-serif",
  },
  {
    label: "Ubuntu / Inter",
    value: "'Inter', 'Ubuntu', 'Noto Sans CJK SC', sans-serif",
  },
];

export const TERMINAL_FONT_PRESETS: { label: string; value: string }[] = [
  {
    label: "JetBrains Mono (默认)",
    value:
      "'JetBrains Mono', 'Cascadia Mono', 'SF Mono', 'Menlo', 'Consolas', 'Noto Sans Mono', monospace",
  },
  {
    label: "Cascadia Mono",
    value: "'Cascadia Mono', 'Cascadia Code', 'JetBrains Mono', monospace",
  },
  {
    label: "Fira Code",
    value: "'Fira Code', 'JetBrains Mono', monospace",
  },
  {
    label: "SF Mono / Menlo",
    value: "'SF Mono', 'Menlo', 'Monaco', monospace",
  },
  {
    label: "Hack / Noto Sans Mono",
    value: "'Hack', 'Noto Sans Mono', 'DejaVu Sans Mono', monospace",
  },
];

export const QUICK_SOLID_BACKGROUNDS: { label: string; color: string }[] = [
  { label: "深海黑", color: "#0f172a" },
  { label: "纯黑", color: "#0a0a0c" },
  { label: "Breeze 深灰", color: "#232629" },
  { label: "Nord 寒夜", color: "#2e3440" },
  { label: "Dracula", color: "#282a36" },
  { label: "Solarized 深", color: "#002b36" },
  { label: "墨绿终端", color: "#0d1a14" },
  { label: "素白纸张", color: "#f8fafc" },
  { label: "暖纸护眼", color: "#fdf6e3" },
];

export interface TerminalColorPreset {
  id: string;
  name: string;
  isLight: boolean;
  background: string;
  palette: TerminalColorPalette;
}

export const TERMINAL_COLOR_PRESETS: TerminalColorPreset[] = [
  {
    id: "deep-slate",
    name: "深海黑 (Deep Slate)",
    isLight: false,
    background: "#0f172a",
    palette: {
      foreground: "#e2e8f0",
      cursor: "#38bdf8",
      selectionBackground: "#334155",
      black: "#1e293b",
      red: "#f87171",
      green: "#4ade80",
      yellow: "#facc15",
      blue: "#60a5fa",
      magenta: "#c084fc",
      cyan: "#22d3ee",
      white: "#e2e8f0",
      brightBlack: "#64748b",
      brightRed: "#fca5a5",
      brightGreen: "#86efac",
      brightYellow: "#fde047",
      brightBlue: "#93c5fd",
      brightMagenta: "#d8b4fe",
      brightCyan: "#67e8f9",
      brightWhite: "#f8fafc",
    },
  },
  {
    id: "konsole-breeze",
    name: "Konsole Breeze",
    isLight: false,
    background: "#232629",
    palette: {
      foreground: "#fcfcfc",
      cursor: "#3daee9",
      selectionBackground: "#3b5769",
      black: "#232629",
      red: "#ed1515",
      green: "#11d116",
      yellow: "#f67400",
      blue: "#1d99f3",
      magenta: "#9b59b6",
      cyan: "#1abc9c",
      white: "#fcfcfc",
      brightBlack: "#7f8c8d",
      brightRed: "#c0392b",
      brightGreen: "#1cdc9a",
      brightYellow: "#fdbc4b",
      brightBlue: "#3daee9",
      brightMagenta: "#8e44ad",
      brightCyan: "#16a085",
      brightWhite: "#ffffff",
    },
  },
  {
    id: "dracula",
    name: "Dracula",
    isLight: false,
    background: "#282a36",
    palette: {
      foreground: "#f8f8f2",
      cursor: "#ff79c6",
      selectionBackground: "#44475a",
      black: "#21222c",
      red: "#ff5555",
      green: "#50fa7b",
      yellow: "#f1fa8c",
      blue: "#bd93f9",
      magenta: "#ff79c6",
      cyan: "#8be9fd",
      white: "#f8f8f2",
      brightBlack: "#6272a4",
      brightRed: "#ff6e6e",
      brightGreen: "#69ff94",
      brightYellow: "#ffffa5",
      brightBlue: "#d6acff",
      brightMagenta: "#ff92df",
      brightCyan: "#a4ffff",
      brightWhite: "#ffffff",
    },
  },
  {
    id: "nord",
    name: "Nord",
    isLight: false,
    background: "#2e3440",
    palette: {
      foreground: "#d8dee9",
      cursor: "#88c0d0",
      selectionBackground: "#434c5e",
      black: "#3b4252",
      red: "#bf616a",
      green: "#a3be8c",
      yellow: "#ebcb8b",
      blue: "#81a1c1",
      magenta: "#b48ead",
      cyan: "#88c0d0",
      white: "#e5e9f0",
      brightBlack: "#4c566a",
      brightRed: "#d08770",
      brightGreen: "#a3be8c",
      brightYellow: "#ebcb8b",
      brightBlue: "#81a1c1",
      brightMagenta: "#b48ead",
      brightCyan: "#8fbcbb",
      brightWhite: "#eceff4",
    },
  },
  {
    id: "solarized-dark",
    name: "Solarized Dark",
    isLight: false,
    background: "#002b36",
    palette: {
      foreground: "#93a1a1",
      cursor: "#2aa198",
      selectionBackground: "#073642",
      black: "#073642",
      red: "#dc322f",
      green: "#859900",
      yellow: "#b58900",
      blue: "#268bd2",
      magenta: "#d33682",
      cyan: "#2aa198",
      white: "#eee8d5",
      brightBlack: "#586e75",
      brightRed: "#cb4b16",
      brightGreen: "#719e07",
      brightYellow: "#b58900",
      brightBlue: "#839496",
      brightMagenta: "#6c71c4",
      brightCyan: "#93a1a1",
      brightWhite: "#fdf6e3",
    },
  },
  {
    id: "gruvbox-dark",
    name: "Gruvbox Dark",
    isLight: false,
    background: "#282828",
    palette: {
      foreground: "#ebdbb2",
      cursor: "#fabd2f",
      selectionBackground: "#504945",
      black: "#282828",
      red: "#cc241d",
      green: "#98971a",
      yellow: "#d79921",
      blue: "#458588",
      magenta: "#b16286",
      cyan: "#689d6a",
      white: "#a89984",
      brightBlack: "#928374",
      brightRed: "#fb4934",
      brightGreen: "#b8bb26",
      brightYellow: "#fabd2f",
      brightBlue: "#83a598",
      brightMagenta: "#d3869b",
      brightCyan: "#8ec07c",
      brightWhite: "#ebdbb2",
    },
  },
  {
    id: "phosphor-green",
    name: "复古绿屏 (Phosphor)",
    isLight: false,
    background: "#0d1610",
    palette: {
      foreground: "#6ee7b7",
      cursor: "#34d399",
      selectionBackground: "#1f4230",
      black: "#0f1e15",
      red: "#f87171",
      green: "#34d399",
      yellow: "#facc15",
      blue: "#38bdf8",
      magenta: "#c084fc",
      cyan: "#2dd4bf",
      white: "#a7f3d0",
      brightBlack: "#4b7b63",
      brightRed: "#fca5a5",
      brightGreen: "#6ee7b7",
      brightYellow: "#fde047",
      brightBlue: "#7dd3fc",
      brightMagenta: "#d8b4fe",
      brightCyan: "#5eead4",
      brightWhite: "#ecfdf5",
    },
  },
  {
    id: "paper-light",
    name: "素白纸张 (Light)",
    isLight: true,
    background: "#f8fafc",
    palette: {
      foreground: "#1e293b",
      cursor: "#0284c7",
      selectionBackground: "#bae6fd",
      black: "#1e293b",
      red: "#dc2626",
      green: "#16a34a",
      yellow: "#ca8a04",
      blue: "#2563eb",
      magenta: "#9333ea",
      cyan: "#0891b2",
      white: "#64748b",
      brightBlack: "#475569",
      brightRed: "#ef4444",
      brightGreen: "#22c55e",
      brightYellow: "#eab308",
      brightBlue: "#3b82f6",
      brightMagenta: "#a855f7",
      brightCyan: "#06b6d4",
      brightWhite: "#0f172a",
    },
  },
  {
    id: "solarized-light",
    name: "Solarized Light",
    isLight: true,
    background: "#fdf6e3",
    palette: {
      foreground: "#586e75",
      cursor: "#268bd2",
      selectionBackground: "#eee8d5",
      black: "#073642",
      red: "#dc322f",
      green: "#859900",
      yellow: "#b58900",
      blue: "#268bd2",
      magenta: "#d33682",
      cyan: "#2aa198",
      white: "#eee8d5",
      brightBlack: "#657b83",
      brightRed: "#cb4b16",
      brightGreen: "#586e75",
      brightYellow: "#657b83",
      brightBlue: "#268bd2",
      brightMagenta: "#6c71c4",
      brightCyan: "#2aa198",
      brightWhite: "#002b36",
    },
  },
];

export const DEFAULT_DISPLAY_ITEMS: DisplayItemsConfig = {
  showSidebar: true,
  showHostInfo: true,
  showUptimeLoad: true,
  showCpu: true,
  showMemory: true,
  showSwap: true,
  showGpuUtil: true,
  showGpuVram: false,
  showTopProcesses: true,
  showNetworkChart: true,
  showLatencyChart: true,
  showDiagnosticButtons: true,
  showDisks: true,
  showBottomPanel: true,
  showCommandBar: true,
};

export const DEFAULT_TERMINAL_APPEARANCE: TerminalAppearanceConfig = {
  backgroundMode: "preset_solid",
  colorPresetId: "deep-slate",
  customBgColor: "#181c24",
  useCustomPalette: false,
  customPalette: { ...TERMINAL_COLOR_PRESETS[0].palette },
  wallpaperPath: "",
  wallpaperOverlayColor: "#0f172a",
  wallpaperOverlayOpacity: 0.45,
  wallpaperBlurPx: 0,
  wallpaperFit: "cover",
};

export function resolveTerminalPreset(presetId?: string): TerminalColorPreset {
  return (
    TERMINAL_COLOR_PRESETS.find((p) => p.id === presetId) ?? TERMINAL_COLOR_PRESETS[0]
  );
}

export function resolveTerminalEffectiveBg(cfg: TerminalAppearanceConfig): string {
  if (cfg.backgroundMode === "custom_solid") {
    return cfg.customBgColor || "#0f172a";
  }
  return resolveTerminalPreset(cfg.colorPresetId).background;
}

export function resolveTerminalEffectivePalette(
  cfg: TerminalAppearanceConfig
): TerminalColorPalette {
  if (cfg.useCustomPalette && cfg.customPalette) {
    return cfg.customPalette;
  }
  return resolveTerminalPreset(cfg.colorPresetId).palette;
}
