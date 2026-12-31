export type AuthMethod = "password" | "public_key" | "keyboard_interactive";

export interface ProxyConfig {
  enabled: boolean;
  proxyType: "http" | "socks5";
  host: string;
  port: number;
  username?: string;
  password?: string;
}

export interface TunnelRule {
  id: string;
  name: string;
  tunnelType: "local" | "remote" | "dynamic";
  bindHost: string;
  bindPort: number;
  targetHost: string;
  targetPort: number;
  enabled: boolean;
}

export interface AdvancedConfig {
  charset: string;
  startupCommand: string;
  backspaceSequence: "del" | "bs";
  deleteSequence: "vt220" | "del";
  keepaliveIntervalSecs: number;
  keepaliveMax?: number;
  noShell?: boolean;
  exitOnForwardFailure?: boolean;
  disableMonitor: boolean;
}

export interface ConnectionProfile {
  id: string;
  folderId?: string | null;
  name: string;
  host: string;
  port: number;
  username: string;
  authMethod: AuthMethod;
  password?: string;
  privateKeyPath?: string;
  privateKeyPassphrase?: string;
  remark: string;
  proxy: ProxyConfig;
  tunnels: TunnelRule[];
  advanced: AdvancedConfig;
  lastConnectedAt?: string | null;
}

export interface ConnectionFolder {
  id: string;
  name: string;
  parentId?: string | null;
}

export interface QuickCommandGroup {
  id: string;
  name: string;
}

export interface QuickCommand {
  id: string;
  groupId: string;
  name: string;
  command: string;
  autoEnter: boolean;
}

export interface DisplayItemsConfig {
  showSidebar: boolean;
  showHostInfo: boolean;
  showUptimeLoad: boolean;
  showCpu: boolean;
  showMemory: boolean;
  showSwap: boolean;
  showGpuUtil: boolean;
  showGpuVram: boolean;
  showTopProcesses: boolean;
  showNetworkChart: boolean;
  showLatencyChart: boolean;
  showDiagnosticButtons: boolean;
  showDisks: boolean;
  showBottomPanel: boolean;
  showCommandBar: boolean;
}

export interface TerminalColorPalette {
  foreground: string;
  cursor: string;
  selectionBackground: string;
  black: string;
  red: string;
  green: string;
  yellow: string;
  blue: string;
  magenta: string;
  cyan: string;
  white: string;
  brightBlack: string;
  brightRed: string;
  brightGreen: string;
  brightYellow: string;
  brightBlue: string;
  brightMagenta: string;
  brightCyan: string;
  brightWhite: string;
}

export interface TerminalAppearanceConfig {
  backgroundMode: "preset_solid" | "custom_solid" | "wallpaper";
  colorPresetId: string;
  customBgColor: string;
  useCustomPalette: boolean;
  customPalette: TerminalColorPalette;
  wallpaperPath: string;
  wallpaperOverlayColor: string;
  wallpaperOverlayOpacity: number;
  wallpaperBlurPx: number;
  wallpaperFit: "cover" | "contain" | "fill" | "repeat";
}

export type SftpViewMode = "list" | "grid";

export type TabBarPosition = "top" | "left";

export type AppLanguage = "system" | "zh_CN" | "en_US";

export type Locale = "zh_CN" | "en_US";

export interface TabGroupItem {
  id: string;
  name: string;
  color: string;
  collapsed?: boolean;
}

export interface AppSettings {
  downloadDir: string;
  closeManagerOnConnect: boolean;
  theme: "light" | "dark" | "system";
  language?: AppLanguage;
  terminalFontSize: number;
  terminalFontFamily: string;
  uiColorTheme?: string;
  uiFontFamily?: string;
  uiFontSize?: number;
  uiScalePct?: number;
  sidebarWidth?: number;
  bottomPanelHeight?: number;
  followTerminalCwd?: boolean;
  sftpViewMode?: SftpViewMode;
  sftpShowTree?: boolean;
  sftpTreeWidth?: number;
  tabBarPosition?: TabBarPosition;
  verticalTabWidth?: number;
  metricsRefreshIntervalMs?: number;
  displayItems?: DisplayItemsConfig;
  terminalAppearance?: TerminalAppearanceConfig;
}

export interface RemoteCommandHistory {
  commands: string[];
  sources: string[];
}

export interface AppStateStore {
  folders: ConnectionFolder[];
  connections: ConnectionProfile[];
  commandGroups: QuickCommandGroup[];
  quickCommands: QuickCommand[];
  tabGroups?: TabGroupItem[];
  settings?: AppSettings;
  decryptWarnings?: string[];
}

export interface TopProcessItem {
  pid: number;
  memMb: number;
  cpuPct: number;
  command: string;
}

export interface DiskUsageItem {
  mount: string;
  usedBytes: number;
  availBytes: number;
  totalBytes: number;
  usePct: number;
}

export interface NicThroughput {
  name: string;
  rxBytesPerSec: number;
  txBytesPerSec: number;
}

export interface GpuUsageItem {
  index: number;
  name: string;
  utilPct: number;
  vramUsedMb: number;
  vramTotalMb: number;
  vramPct: number;
}

export interface ServerMetrics {
  host: string;
  uptimeText: string;
  loadAvg: [number, number, number];
  cpuPct: number;
  memUsedMb: number;
  memTotalMb: number;
  memPct: number;
  swapUsedMb: number;
  swapTotalMb: number;
  swapPct: number;
  gpus: GpuUsageItem[];
  topProcesses: TopProcessItem[];
  nics: NicThroughput[];
  disks: DiskUsageItem[];
  pingMs: number | null;
  pingMethod: string;
}

export interface SystemInfoDetail {
  hostname: string;
  osPrettyName: string;
  kernel: string;
  arch: string;
  cpuModel: string;
  cpuCores: number;
  memTotalMb: number;
  swapTotalMb: number;
  virtualization: string;
  ipAddresses: string[];
  uptimeText: string;
}

export interface ProcessDetail {
  pid: number;
  user: string;
  memMb: number;
  cpuPct: number;
  command: string;
  exePath: string;
  state: string;
}

export interface NetworkConnectionEntry {
  pid: number | null;
  processName: string;
  protocol: string;
  listenIp: string;
  port: number;
  remoteIpCount: number;
  connectionCount: number;
  state: string;
}

export interface TracerouteHop {
  hop: number;
  ip: string;
  rttMs: number | null;
  lossPct: number;
  location: string;
  asn: string;
}

export interface LocalNetworkInterface {
  name: string;
  ipv4?: string | null;
  ipv6?: string | null;
  isDefault: boolean;
  isVirtual: boolean;
}

export interface TracerouteReport {
  targetHost: string;
  resolvedIp: string;
  method: string;
  interface?: string | null;
  elevated?: boolean;
  needsElevation?: boolean;
  elevationReason?: string | null;
  hops: TracerouteHop[];
  whoisSummary: string;
}

export interface UpdateCheckReport {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  publishedAt?: string | null;
  releaseNotes: string;
}

export interface SpeedTestProgress {
  sessionId: string;
  phase: "download" | "upload" | "done" | "error";
  downloadBps: number;
  uploadBps: number;
  progressPct: number;
  message?: string;
}

export interface RemoteFileEntry {
  name: string;
  path: string;
  isDir: boolean;
  isSymlink: boolean;
  size: number;
  modifiedAt: string;
  permissions: string;
  owner: string;
  group: string;
}

export interface SftpListResult {
  cwd: string;
  entries: RemoteFileEntry[];
  fallbackMode: boolean;
  warning?: string | null;
}

export interface TransferEvent {
  id: string;
  sessionId: string;
  direction: "upload" | "download";
  fileName: string;
  localPath: string;
  remotePath: string;
  transferredBytes: number;
  totalBytes: number;
  speedBps: number;
  status: "running" | "completed" | "error";
  error?: string | null;
}

export interface DiscoveredSshKey {
  path: string;
  displayPath: string;
  name: string;
  keyType: string;
}

export interface SshImportCandidate {
  id: string;
  source: "config" | "known_hosts";
  alias: string;
  host: string;
  port: number;
  username: string;
  authMethod: AuthMethod;
  privateKeyPath?: string | null;
  proxy: ProxyConfig;
  tunnels: TunnelRule[];
  keepaliveIntervalSecs: number;
  remark: string;
  isCodeHost: boolean;
}

export interface SshDirScanReport {
  sshDir: string;
  configFound: boolean;
  knownHostsFound: boolean;
  keys: DiscoveredSshKey[];
  candidates: SshImportCandidate[];
  warnings: string[];
}

export type TabKind = "start" | "terminal" | "process" | "network" | "traceroute";

export type SessionStatus = "connecting" | "connected" | "disconnected" | "error";

export type SplitDirection = "horizontal" | "vertical";

export type PaneNode =
  | { type: "leaf"; sessionId: string }
  | {
      type: "split";
      id: string;
      direction: SplitDirection;
      ratio: number;
      first: PaneNode;
      second: PaneNode;
    };

export interface TerminalSessionMeta {
  sessionId: string;
  connectionId: string;
  title: string;
  host: string;
  status: SessionStatus;
  errorMessage?: string;
  profile?: ConnectionProfile;
  isTemporary?: boolean;
}

export interface WorkspaceTab {
  id: string;
  kind: TabKind;
  title: string;
  groupId?: string | null;
  paneRoot?: PaneNode;
  focusedSessionId?: string;
  sessionId?: string;
  connectionId?: string;
  host?: string;
  connected?: boolean;
  status?: SessionStatus;
  errorMessage?: string;
  profile?: ConnectionProfile;
}

export interface HostKeyVerifyRequest {
  requestId: string;
  sessionId: string;
  host: string;
  port: number;
  keyType: string;
  fingerprint: string;
  status: "unknown" | "mismatch";
  expectedKeyType?: string | null;
  expectedFingerprint?: string | null;
}

export type HostKeyVerifyAction =
  | "trust_once"
  | "trust_and_save"
  | "replace_and_trust"
  | "reject";
