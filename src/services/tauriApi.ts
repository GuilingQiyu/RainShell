import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { tGlobal } from "../i18n";
import type {
  AppSettings,
  AppStateStore,
  ConnectionFolder,
  ConnectionProfile,
  HostKeyVerifyAction,
  HostKeyVerifyRequest,
  LocalNetworkInterface,
  NetworkConnectionEntry,
  ProcessDetail,
  QuickCommand,
  QuickCommandGroup,
  RemoteCommandHistory,
  ServerMetrics,
  SftpListResult,
  SpeedTestProgress,
  SshDirScanReport,
  SystemInfoDetail,
  TabGroupItem,
  TracerouteReport,
  TransferEvent,
  UpdateCheckReport,
} from "../types";

export const isTauriEnv = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatSpeed(bps: number): string {
  return `${formatBytes(bps)}/s`;
}

export function formatMbps(bps: number): string {
  return `${((bps * 8) / 1_000_000).toFixed(1)} Mbps`;
}

export const api = {
  getAppState: () => invoke<AppStateStore>("get_app_state"),
  saveConnection: (profile: ConnectionProfile) =>
    invoke<ConnectionProfile>("save_connection", { profile }),
  deleteConnection: (id: string) => invoke<void>("delete_connection", { id }),
  createFolder: (name: string, parentId?: string | null) =>
    invoke<ConnectionFolder>("create_folder", { name, parentId }),
  deleteFolder: (id: string) => invoke<void>("delete_folder", { id }),
  saveQuickCommand: (cmd: QuickCommand) =>
    invoke<QuickCommand>("save_quick_command", { cmd }),
  deleteQuickCommand: (id: string) => invoke<void>("delete_quick_command", { id }),
  createCommandGroup: (name: string) =>
    invoke<QuickCommandGroup>("create_command_group", { name }),
  deleteCommandGroup: (id: string) => invoke<void>("delete_command_group", { id }),
  clearRecentConnections: () => invoke<void>("clear_recent_connections"),
  scanSshDir: (customDir?: string) =>
    invoke<SshDirScanReport>("scan_ssh_dir", { customDir: customDir ?? null }),
  importSshConnections: (
    profiles: ConnectionProfile[],
    targetFolderId?: string | null,
    newFolderName?: string | null
  ) =>
    invoke<number>("import_ssh_connections", {
      profiles,
      targetFolderId: targetFolderId ?? null,
      newFolderName: newFolderName ?? null,
    }),
  loadImageDataUrl: (path: string) => invoke<string>("load_image_data_url", { path }),
  updateSettings: (settings: AppSettings) =>
    invoke<void>("update_settings", { settings }),

  sshConnect: (sessionId: string, connectionId: string, cols: number, rows: number) =>
    invoke<void>("ssh_connect", { sessionId, connectionId, cols, rows }),
  sshConnectEphemeral: (
    sessionId: string,
    profile: ConnectionProfile,
    cols: number,
    rows: number
  ) => invoke<void>("ssh_connect_ephemeral", { sessionId, profile, cols, rows }),
  respondHostKeyVerify: (requestId: string, action: HostKeyVerifyAction) =>
    invoke<void>("respond_host_key_verify", { requestId, action }),
  sshDisconnect: (sessionId: string) => invoke<void>("ssh_disconnect", { sessionId }),
  sshWrite: (sessionId: string, data: string) => invoke<void>("ssh_write", { sessionId, data }),
  sshResize: (sessionId: string, cols: number, rows: number) =>
    invoke<void>("ssh_resize", { sessionId, cols, rows }),
  getRemoteCommandHistory: (sessionId: string, limit = 200) =>
    invoke<RemoteCommandHistory>("get_remote_command_history", { sessionId, limit }),

  getServerMetrics: (sessionId: string) =>
    invoke<ServerMetrics>("get_server_metrics", { sessionId }),
  getSystemInfo: (sessionId: string) =>
    invoke<SystemInfoDetail>("get_system_info", { sessionId }),
  listProcesses: (sessionId: string) =>
    invoke<ProcessDetail[]>("list_processes", { sessionId }),
  killProcess: (sessionId: string, pid: number, force: boolean) =>
    invoke<void>("kill_process", { sessionId, pid, force }),
  listNetworkConnections: (sessionId: string) =>
    invoke<NetworkConnectionEntry[]>("list_network_connections", { sessionId }),
  listLocalInterfaces: () => invoke<LocalNetworkInterface[]>("list_local_interfaces"),
  runTraceroute: (targetHost: string, iface?: string | null, elevated = false) =>
    invoke<TracerouteReport>("run_traceroute", {
      targetHost,
      interface: iface ?? null,
      elevated,
    }),
  runSpeedTest: (sessionId: string, sizeMb: number) =>
    invoke<SpeedTestProgress>("run_speed_test", { sessionId, sizeMb }),
  cancelSpeedTest: (sessionId: string) =>
    invoke<void>("cancel_speed_test", { sessionId }),

  sftpListDir: (sessionId: string, path?: string, resolveSymlink = false) =>
    invoke<SftpListResult>("sftp_list_dir", {
      sessionId,
      path: path ?? null,
      resolveSymlink,
    }),
  sftpUpload: (sessionId: string, localPath: string, remoteDir: string) =>
    invoke<TransferEvent>("sftp_upload", { sessionId, localPath, remoteDir }),
  sftpDownload: (sessionId: string, remotePath: string, localDir?: string) =>
    invoke<TransferEvent>("sftp_download", {
      sessionId,
      remotePath,
      localDir: localDir ?? null,
    }),
  sftpUploadPacked: (
    sessionId: string,
    localPath: string,
    remoteDir: string,
    autoExtract: boolean
  ) =>
    invoke<TransferEvent>("sftp_upload_packed", {
      sessionId,
      localPath,
      remoteDir,
      autoExtract,
    }),
  sftpDownloadPacked: (sessionId: string, remotePath: string, localDir?: string) =>
    invoke<TransferEvent>("sftp_download_packed", {
      sessionId,
      remotePath,
      localDir: localDir ?? null,
    }),
  sftpFileAction: (sessionId: string, action: string, path: string, arg?: string) =>
    invoke<void>("sftp_file_action", { sessionId, action, path, arg: arg ?? null }),

  pickFile: async (title?: string): Promise<string | null> => {
    const selected = await open({ title: title ?? tGlobal("picker.pickFile"), multiple: false, directory: false });
    return typeof selected === "string" ? selected : null;
  },
  pickDirectory: async (title?: string): Promise<string | null> => {
    const selected = await open({ title: title ?? tGlobal("picker.pickDirectory"), multiple: false, directory: true });
    return typeof selected === "string" ? selected : null;
  },
  pickImageFile: async (title?: string): Promise<string | null> => {
    const selected = await open({
      title: title ?? tGlobal("picker.pickImageFile"),
      multiple: false,
      directory: false,
      filters: [
        { name: tGlobal("picker.imageFilterName"), extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp", "svg"] },
      ],
    });
    return typeof selected === "string" ? selected : null;
  },
  openLocalFolder: (path: string) => invoke<void>("open_local_folder", { path }),
  setUiZoom: (scalePct: number) => invoke<void>("set_ui_zoom", { scalePct }),
  readClipboardText: () => invoke<string>("read_clipboard_text"),
  writeClipboardText: (text: string) => invoke<void>("write_clipboard_text", { text }),
  saveTabGroups: (groups: TabGroupItem[]) => invoke<void>("save_tab_groups", { groups }),
  checkAppUpdate: () => invoke<UpdateCheckReport>("check_app_update"),
  openExternalUrl: (url: string) =>
    isTauriEnv() ? openUrl(url) : Promise.resolve(void window.open(url, "_blank", "noopener,noreferrer")),

  onSshOutput: (sessionId: string, cb: (chunk: string) => void): Promise<UnlistenFn> =>
    listen<string>(`ssh-output-${sessionId}`, (e) => cb(e.payload)),
  onSshClosed: (sessionId: string, cb: () => void): Promise<UnlistenFn> =>
    listen<boolean>(`ssh-closed-${sessionId}`, () => cb()),
  onTransferProgress: (cb: (evt: TransferEvent) => void): Promise<UnlistenFn> =>
    listen<TransferEvent>("sftp-transfer-progress", (e) => cb(e.payload)),
  onSpeedTestProgress: (cb: (evt: SpeedTestProgress) => void): Promise<UnlistenFn> =>
    listen<SpeedTestProgress>("speedtest-progress", (e) => cb(e.payload)),
  onHostKeyVerify: (cb: (req: HostKeyVerifyRequest) => void): Promise<UnlistenFn> =>
    listen<HostKeyVerifyRequest>("ssh-host-key-verify", (e) => cb(e.payload)),
};

export async function copyTextToClipboard(text: string): Promise<void> {
  if (!text) return;
  if (isTauriEnv()) {
    try {
      await api.writeClipboardText(text);
      return;
    } catch {
      // Fallback to browser clipboard API
    }
  }
  await navigator.clipboard.writeText(text);
}

export async function readTextFromClipboard(): Promise<string> {
  if (isTauriEnv()) {
    try {
      return await api.readClipboardText();
    } catch {
      // Fallback to browser clipboard API
    }
  }
  return await navigator.clipboard.readText();
}
