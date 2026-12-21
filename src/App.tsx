import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Terminal as TerminalIcon,
  FolderOpen,
  Command as CommandIcon,
} from "lucide-react";
import type {
  AppSettings,
  AppStateStore,
  ConnectionProfile,
  HostKeyVerifyAction,
  HostKeyVerifyRequest,
  ServerMetrics,
  SystemInfoDetail,
  TransferEvent,
  WorkspaceTab,
} from "./types";
import { api, isTauriEnv } from "./services/tauriApi";
import {
  DEFAULT_DISPLAY_ITEMS,
  DEFAULT_TERMINAL_APPEARANCE,
  UI_FONT_PRESETS,
} from "./themes/presets";
import { StartPage } from "./components/StartPage";
import { ConnectionManagerModal } from "./components/ConnectionManagerModal";
import { MonitorSidebar } from "./components/MonitorSidebar";
import { TitleBar } from "./components/TitleBar";
import { TerminalTab } from "./components/TerminalTab";
import { SftpPanel } from "./components/SftpPanel";
import { QuickCommandsPanel } from "./components/QuickCommandsPanel";
import { ProcessTab } from "./components/ProcessTab";
import { NetworkTab } from "./components/NetworkTab";
import { TracerouteTab } from "./components/TracerouteTab";
import { SpeedTestModal } from "./components/SpeedTestModal";
import { SystemInfoModal } from "./components/SystemInfoModal";
import { TransferPopover } from "./components/TransferPopover";
import { SshImportModal } from "./components/SshImportModal";
import { SettingsModal } from "./components/SettingsModal";
import { HostKeyVerifyModal } from "./components/HostKeyVerifyModal";

const START_TAB: WorkspaceTab = { id: "start", kind: "start", title: "起始页" };
const SIDEBAR_MIN = 190;
const SIDEBAR_MAX = 420;
const BOTTOM_MIN = 140;
const TERMINAL_MIN = 160;

const DEFAULT_SETTINGS: AppSettings = {
  downloadDir: "~/Downloads/rainshell-downloads",
  closeManagerOnConnect: true,
  theme: "light",
  terminalFontSize: 14,
  terminalFontFamily:
    "'JetBrains Mono', 'Cascadia Mono', 'SF Mono', 'Menlo', 'Consolas', 'Noto Sans Mono', monospace",
  uiColorTheme: "ocean",
  uiFontFamily: UI_FONT_PRESETS[0].value,
  uiFontSize: 13,
  uiScalePct: 100,
  sidebarWidth: 224,
  bottomPanelHeight: 250,
  followTerminalCwd: true,
  sftpViewMode: "list",
  displayItems: DEFAULT_DISPLAY_ITEMS,
  terminalAppearance: DEFAULT_TERMINAL_APPEARANCE,
};

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export default function App() {
  const [store, setStore] = useState<AppStateStore>({
    folders: [],
    connections: [],
    commandGroups: [],
    quickCommands: [],
    settings: DEFAULT_SETTINGS,
  });
  const [tabs, setTabs] = useState<WorkspaceTab[]>([START_TAB]);
  const [activeTabId, setActiveTabId] = useState<string>("start");
  const [bottomTab, setBottomTab] = useState<"files" | "commands">("files");

  const [managerOpen, setManagerOpen] = useState(false);
  const [sshImportOpen, setSshImportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [speedTestOpen, setSpeedTestOpen] = useState(false);
  const [sysInfoOpen, setSysInfoOpen] = useState(false);
  const [sysInfo, setSysInfo] = useState<SystemInfoDetail | null>(null);
  const [hostKeyQueue, setHostKeyQueue] = useState<HostKeyVerifyRequest[]>([]);
  const [decryptWarnings, setDecryptWarnings] = useState<string[]>([]);
  const [darkMode, setDarkMode] = useState(false);

  const [sidebarWidth, setSidebarWidth] = useState<number>(224);
  const [bottomHeight, setBottomHeight] = useState<number>(250);
  const [resizingKind, setResizingKind] = useState<"sidebar" | "bottom" | null>(null);
  const [wallpaperDataUrl, setWallpaperDataUrl] = useState<string | null>(null);

  const [metricsBySession, setMetricsBySession] = useState<Record<string, ServerMetrics>>({});
  const [pingHistory, setPingHistory] = useState<Record<string, number[]>>({});
  const [netHistory, setNetHistory] = useState<
    Record<string, Record<string, { rx: number; tx: number }[]>>
  >({});
  const [cwdSyncBySession, setCwdSyncBySession] = useState<
    Record<string, { path: string; seq: number }>
  >({});
  const [transfers, setTransfers] = useState<TransferEvent[]>([]);

  const splitContainerRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);

  const currentSettings: AppSettings = useMemo(
    () => ({
      ...DEFAULT_SETTINGS,
      ...(store.settings ?? {}),
      displayItems: { ...DEFAULT_DISPLAY_ITEMS, ...(store.settings?.displayItems ?? {}) },
      terminalAppearance: {
        ...DEFAULT_TERMINAL_APPEARANCE,
        ...(store.settings?.terminalAppearance ?? {}),
        customPalette: {
          ...DEFAULT_TERMINAL_APPEARANCE.customPalette,
          ...(store.settings?.terminalAppearance?.customPalette ?? {}),
        },
      },
    }),
    [store.settings]
  );
  settingsRef.current = currentSettings;

  const displayItems = currentSettings.displayItems ?? DEFAULT_DISPLAY_ITEMS;
  const terminalAppearance =
    currentSettings.terminalAppearance ?? DEFAULT_TERMINAL_APPEARANCE;
  const followTerminalCwd = currentSettings.followTerminalCwd ?? true;

  const resolveDarkMode = useCallback((theme: AppSettings["theme"]) => {
    if (theme === "dark") return true;
    if (theme === "light") return false;
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  }, []);

  const reloadStore = useCallback(async () => {
    if (!isTauriEnv()) return;
    const data = await api.getAppState();
    setStore(data);
    if (data.decryptWarnings && data.decryptWarnings.length > 0) {
      setDecryptWarnings(data.decryptWarnings);
    }
    if (data.settings) {
      setDarkMode(resolveDarkMode(data.settings.theme));
      if (data.settings.sidebarWidth) {
        setSidebarWidth(clamp(data.settings.sidebarWidth, SIDEBAR_MIN, SIDEBAR_MAX));
      }
      if (data.settings.bottomPanelHeight) {
        setBottomHeight(Math.max(BOTTOM_MIN, data.settings.bottomPanelHeight));
      }
    }
  }, [resolveDarkMode]);

  const persistSettings = useCallback(async (next: AppSettings) => {
    setStore((prev) => ({ ...prev, settings: next }));
    if (isTauriEnv()) {
      await api.updateSettings(next);
    }
  }, []);

  useEffect(() => {
    reloadStore();
  }, [reloadStore]);

  // Apply light/dark class + UI color theme + UI font variables
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", darkMode);
    root.setAttribute("data-ui-theme", currentSettings.uiColorTheme ?? "ocean");
    root.style.setProperty(
      "--rs-ui-font-family",
      currentSettings.uiFontFamily ?? UI_FONT_PRESETS[0].value
    );
    root.style.setProperty("--rs-ui-font-size", `${currentSettings.uiFontSize ?? 13}px`);
  }, [
    darkMode,
    currentSettings.uiColorTheme,
    currentSettings.uiFontFamily,
    currentSettings.uiFontSize,
  ]);

  // Apply native WebView GUI zoom scaling (75% - 200%)
  useEffect(() => {
    const pct = clamp(currentSettings.uiScalePct ?? 100, 75, 200);
    if (isTauriEnv()) {
      api.setUiZoom(pct).catch(() => {});
    } else {
      (document.documentElement.style as unknown as { zoom?: string }).zoom = `${pct}%`;
    }
  }, [currentSettings.uiScalePct]);

  // Load wallpaper image as data URL in memory (never saved inside store.json)
  useEffect(() => {
    if (
      terminalAppearance.backgroundMode !== "wallpaper" ||
      !terminalAppearance.wallpaperPath
    ) {
      setWallpaperDataUrl(null);
      return;
    }
    if (!isTauriEnv()) return;
    let cancelled = false;
    api
      .loadImageDataUrl(terminalAppearance.wallpaperPath)
      .then((url) => {
        if (!cancelled) setWallpaperDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setWallpaperDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [terminalAppearance.backgroundMode, terminalAppearance.wallpaperPath]);

  // Listen to SFTP transfer progress
  useEffect(() => {
    if (!isTauriEnv()) return;
    let unlisten: (() => void) | null = null;
    api
      .onTransferProgress((evt) => {
        setTransfers((prev) => {
          const idx = prev.findIndex((t) => t.id === evt.id);
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = evt;
            return copy;
          }
          return [evt, ...prev];
        });
        setTransferOpen(true);
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      unlisten?.();
    };
  }, []);

  // Drag handlers for resizable left sidebar & bottom panel
  useEffect(() => {
    if (!resizingKind) return;
    const prevSelect = document.body.style.userSelect;
    document.body.style.userSelect = "none";

    let latestSidebar = sidebarWidth;
    let latestBottom = bottomHeight;

    const onMove = (e: MouseEvent) => {
      if (resizingKind === "sidebar") {
        latestSidebar = clamp(e.clientX, SIDEBAR_MIN, SIDEBAR_MAX);
        setSidebarWidth(latestSidebar);
      } else if (resizingKind === "bottom" && splitContainerRef.current) {
        const rect = splitContainerRef.current.getBoundingClientRect();
        const maxBottom = Math.max(BOTTOM_MIN, rect.height - TERMINAL_MIN);
        latestBottom = clamp(rect.bottom - e.clientY, BOTTOM_MIN, maxBottom);
        setBottomHeight(latestBottom);
      }
    };

    const onUp = () => {
      setResizingKind(null);
      const next: AppSettings = {
        ...settingsRef.current,
        sidebarWidth: Math.round(latestSidebar),
        bottomPanelHeight: Math.round(latestBottom),
      };
      persistSettings(next).catch(() => {});
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      document.body.style.userSelect = prevSelect;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resizingKind, persistSettings]);

  useEffect(() => {
    if (!isTauriEnv()) return;
    let unlisten: (() => void) | null = null;
    api
      .onHostKeyVerify((req) => {
        setHostKeyQueue((prev) => [...prev, req]);
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      unlisten?.();
    };
  }, []);

  const handleHostKeyDecision = async (action: HostKeyVerifyAction) => {
    const current = hostKeyQueue[0];
    if (!current) return;
    setHostKeyQueue((prev) => prev.slice(1));
    await api.respondHostKeyVerify(current.requestId, action).catch(() => {});
  };

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? START_TAB;
  const activeSessionId = activeTab.sessionId ?? null;
  const activeTerminalTab = activeSessionId
    ? tabs.find((t) => t.kind === "terminal" && t.sessionId === activeSessionId)
    : undefined;
  const isActiveSessionConnected = activeTerminalTab?.status === "connected";

  // Poll server metrics + local Ping RTT sequentially (2.5s after previous poll finishes)
  // only when the active session is connected, sidebar is visible, and window is not hidden
  useEffect(() => {
    if (
      !activeSessionId ||
      !isActiveSessionConnected ||
      !displayItems.showSidebar ||
      !isTauriEnv()
    ) {
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const scheduleNext = () => {
      if (cancelled) return;
      timer = setTimeout(poll, 2500);
    };

    const poll = async () => {
      if (cancelled) return;
      if (!document.hidden) {
        try {
          const m = await api.getServerMetrics(activeSessionId);
          if (cancelled) return;
          setMetricsBySession((prev) => ({ ...prev, [activeSessionId]: m }));
          if (m.pingMs != null) {
            setPingHistory((prev) => ({
              ...prev,
              [activeSessionId]: [...(prev[activeSessionId] ?? []), m.pingMs!].slice(-30),
            }));
          }
          setNetHistory((prev) => {
            const prevSession = prev[activeSessionId] ?? {};
            const nextSession: Record<string, { rx: number; tx: number }[]> = { ...prevSession };
            for (const nic of m.nics) {
              nextSession[nic.name] = [
                ...(prevSession[nic.name] ?? []),
                { rx: nic.rxBytesPerSec, tx: nic.txBytesPerSec },
              ].slice(-30);
            }
            return { ...prev, [activeSessionId]: nextSession };
          });
        } catch {
          // Ignore transient poll errors
        }
      }
      scheduleNext();
    };

    const onVisibility = () => {
      if (!document.hidden && !cancelled) {
        if (timer) clearTimeout(timer);
        poll();
      }
    };

    poll();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [activeSessionId, isActiveSessionConnected, displayItems.showSidebar]);

  const establishConnection = useCallback(
    async (sessionId: string, connectionId: string) => {
      if (!isTauriEnv()) return;
      try {
        await api.sshConnect(sessionId, connectionId, 120, 32);
        setTabs((prev) =>
          prev.map((t) =>
            t.id === sessionId
              ? { ...t, status: "connected", connected: true, errorMessage: undefined }
              : t
          )
        );
        reloadStore();
      } catch (e) {
        setTabs((prev) =>
          prev.map((t) =>
            t.id === sessionId
              ? { ...t, status: "error", connected: false, errorMessage: String(e) }
              : t
          )
        );
      }
    },
    [reloadStore]
  );

  const handleConnect = async (profile: ConnectionProfile) => {
    const sessionId = crypto.randomUUID();
    const tab: WorkspaceTab = {
      id: sessionId,
      kind: "terminal",
      title: profile.name || profile.host,
      sessionId,
      connectionId: profile.id,
      host: profile.host,
      connected: false,
      status: "connecting",
      profile,
    };
    setTabs((prev) => [...prev, tab]);
    setActiveTabId(tab.id);
    await establishConnection(sessionId, profile.id);
  };

  const handleReconnect = async (tab: WorkspaceTab) => {
    if (!tab.sessionId || !tab.connectionId) return;
    setTabs((prev) =>
      prev.map((t) =>
        t.id === tab.id
          ? { ...t, status: "connecting", connected: false, errorMessage: undefined }
          : t
      )
    );
    await establishConnection(tab.sessionId, tab.connectionId);
  };

  const closeTab = async (tab: WorkspaceTab) => {
    if (tab.kind === "terminal" && tab.sessionId && isTauriEnv()) {
      await api.sshDisconnect(tab.sessionId).catch(() => {});
    }
    setTabs((prev) => {
      const next = prev.filter((t) => t.id !== tab.id);
      if (activeTabId === tab.id) {
        setActiveTabId(next[next.length - 1]?.id ?? "start");
      }
      return next.length > 0 ? next : [START_TAB];
    });
  };

  const openDiagnosticTab = (kind: "process" | "network" | "traceroute") => {
    if (!activeSessionId || !activeTab.host) return;
    const prefix = kind === "process" ? "进程" : kind === "network" ? "网络" : "路由";
    const id = `${kind}-${activeSessionId}`;
    if (!tabs.some((t) => t.id === id)) {
      setTabs((prev) => [
        ...prev,
        {
          id,
          kind,
          title: `${prefix}-${activeTab.host}`,
          sessionId: activeSessionId,
          host: activeTab.host,
        },
      ]);
    }
    setActiveTabId(id);
  };

  const broadcastToAllTerminals = (cmd: string) => {
    for (const t of tabs) {
      if (t.kind === "terminal" && t.sessionId) {
        api.sshWrite(t.sessionId, cmd).catch(() => {});
      }
    }
  };

  const handleTerminalCwdChange = useCallback((sessionId: string, path: string) => {
    setCwdSyncBySession((prev) => ({
      ...prev,
      [sessionId]: { path, seq: (prev[sessionId]?.seq ?? 0) + 1 },
    }));
  }, []);

  const handleToggleDarkMode = () => {
    const nextDark = !darkMode;
    setDarkMode(nextDark);
    const nextSettings: AppSettings = {
      ...currentSettings,
      theme: nextDark ? "dark" : "light",
    };
    persistSettings(nextSettings).catch(() => {});
  };

  const handleToggleFollowCwd = () => {
    const nextSettings: AppSettings = {
      ...currentSettings,
      followTerminalCwd: !followTerminalCwd,
    };
    persistSettings(nextSettings).catch(() => {});
  };

  const downloadDir = currentSettings.downloadDir || "~/Downloads/rainshell-downloads";

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-50 text-slate-800 dark:bg-slate-950 dark:text-slate-100">
      {/* Custom Frameless Title Bar */}
      <TitleBar
        tabs={tabs}
        activeTabId={activeTabId}
        transfers={transfers}
        darkMode={darkMode}
        onSelectTab={setActiveTabId}
        onCloseTab={closeTab}
        onOpenManager={() => setManagerOpen(true)}
        onToggleTransfer={() => setTransferOpen((v) => !v)}
        onToggleDarkMode={handleToggleDarkMode}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {decryptWarnings.length > 0 && (
        <div className="flex items-center justify-between gap-3 border-b border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/70 dark:text-amber-200">
          <span className="truncate">
            凭据解密提示：{decryptWarnings.join("；")}（如刚迁移配置或重建密钥，请在连接管理器中重新填写密码并保存）
          </span>
          <button
            onClick={() => setDecryptWarnings([])}
            className="shrink-0 rounded border border-amber-400/70 px-2 py-0.5 text-[11px] hover:bg-amber-100 dark:border-amber-700 dark:hover:bg-amber-900/60"
          >
            知道了
          </button>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="relative flex min-h-0 flex-1">
        {displayItems.showSidebar && (
          <>
            <div style={{ width: sidebarWidth }} className="h-full shrink-0">
              <MonitorSidebar
                metrics={activeSessionId ? metricsBySession[activeSessionId] ?? null : null}
                pingHistory={activeSessionId ? pingHistory[activeSessionId] ?? [] : []}
                netHistoryByNic={activeSessionId ? netHistory[activeSessionId] ?? {} : {}}
                displayItems={displayItems}
                onOpenSystemInfo={async () => {
                  if (!activeSessionId) return;
                  setSysInfoOpen(true);
                  setSysInfo(null);
                  const info = await api.getSystemInfo(activeSessionId);
                  setSysInfo(info);
                }}
                onOpenProcessTab={() => openDiagnosticTab("process")}
                onOpenNetworkTab={() => openDiagnosticTab("network")}
                onOpenTracerouteTab={() => openDiagnosticTab("traceroute")}
                onOpenSpeedTest={() => setSpeedTestOpen(true)}
              />
            </div>
            {/* Vertical resize handle */}
            <div
              onMouseDown={(e) => {
                e.preventDefault();
                setResizingKind("sidebar");
              }}
              title="拖拽调整左侧边栏宽度"
              className={`w-1 shrink-0 cursor-col-resize transition ${
                resizingKind === "sidebar"
                  ? "bg-sky-500"
                  : "bg-transparent hover:bg-sky-400/70"
              }`}
            />
          </>
        )}

        <main ref={splitContainerRef} className="flex min-w-0 flex-1 flex-col">
          {activeTab.kind === "start" && (
            <StartPage
              connections={store.connections}
              onConnect={handleConnect}
              onOpenManager={() => setManagerOpen(true)}
              onOpenSshImport={() => setSshImportOpen(true)}
              onClearHistory={async () => {
                if (isTauriEnv()) {
                  await api.clearRecentConnections();
                  reloadStore();
                } else {
                  setStore((prev) => ({
                    ...prev,
                    connections: prev.connections.map((c) => ({ ...c, lastConnectedAt: null })),
                  }));
                }
              }}
            />
          )}

          {activeTab.kind === "process" && activeTab.sessionId && (
            <ProcessTab sessionId={activeTab.sessionId} />
          )}

          {activeTab.kind === "network" && activeTab.sessionId && (
            <NetworkTab sessionId={activeTab.sessionId} />
          )}

          {activeTab.kind === "traceroute" && activeTab.host && (
            <TracerouteTab targetHost={activeTab.host} />
          )}

          {/* Keep all open Terminal tabs mounted so xterm buffers persist across tab switches */}
          {tabs
            .filter((t) => t.kind === "terminal" && t.sessionId)
            .map((t) => {
              const isVisible = activeTab.id === t.id;
              return (
                <div
                  key={t.id}
                  className={isVisible ? "flex min-h-0 flex-1 flex-col" : "hidden"}
                >
                  <div className="min-h-[160px] flex-1">
                    <TerminalTab
                      sessionId={t.sessionId!}
                      active={isVisible}
                      status={t.status ?? "connecting"}
                      errorMessage={t.errorMessage}
                      fontSize={currentSettings.terminalFontSize}
                      fontFamily={currentSettings.terminalFontFamily}
                      appearance={terminalAppearance}
                      wallpaperDataUrl={wallpaperDataUrl}
                      showCommandBar={displayItems.showCommandBar}
                      followTerminalCwd={followTerminalCwd}
                      backspaceSequence={t.profile?.advanced.backspaceSequence ?? "del"}
                      deleteSequence={t.profile?.advanced.deleteSequence ?? "vt220"}
                      onBroadcastCommand={broadcastToAllTerminals}
                      onTerminalCwdChange={(path) => handleTerminalCwdChange(t.sessionId!, path)}
                      onSessionClosed={() =>
                        setTabs((prev) =>
                          prev.map((item) =>
                            item.id === t.id
                              ? { ...item, status: "disconnected", connected: false }
                              : item
                          )
                        )
                      }
                      onReconnect={() => handleReconnect(t)}
                    />
                  </div>

                  {displayItems.showBottomPanel && (
                    <>
                      {/* Horizontal resize handle */}
                      <div
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setResizingKind("bottom");
                        }}
                        title="拖拽调整底部面板高度"
                        className={`h-1 shrink-0 cursor-row-resize border-t border-slate-300 transition dark:border-slate-700 ${
                          resizingKind === "bottom"
                            ? "bg-sky-500"
                            : "bg-transparent hover:bg-sky-400/70"
                        }`}
                      />
                      <div
                        style={{ height: bottomHeight }}
                        className="flex min-h-[140px] shrink-0 flex-col"
                      >
                        <div className="flex items-center gap-1 border-b border-slate-200 bg-slate-50 px-2 pt-1 text-xs dark:border-slate-700 dark:bg-slate-800">
                          <button
                            onClick={() => setBottomTab("files")}
                            className={`inline-flex items-center gap-1 rounded-t px-2.5 py-1 ${
                              bottomTab === "files"
                                ? "border border-b-0 border-slate-200 bg-white font-medium text-sky-700 dark:border-slate-700 dark:bg-slate-900 dark:text-sky-300"
                                : "text-slate-500"
                            }`}
                          >
                            <FolderOpen className="h-3.5 w-3.5" />
                            文件
                          </button>
                          <button
                            onClick={() => setBottomTab("commands")}
                            className={`inline-flex items-center gap-1 rounded-t px-2.5 py-1 ${
                              bottomTab === "commands"
                                ? "border border-b-0 border-slate-200 bg-white font-medium text-sky-700 dark:border-slate-700 dark:bg-slate-900 dark:text-sky-300"
                                : "text-slate-500"
                            }`}
                          >
                            <CommandIcon className="h-3.5 w-3.5" />
                            命令
                          </button>
                          <span className="ml-auto flex items-center gap-1 pb-1 text-[11px] text-slate-400">
                            <TerminalIcon className="h-3 w-3" />
                            支持直接拖拽文件或文件夹上传
                          </span>
                        </div>
                        <div className="min-h-0 flex-1">
                          {bottomTab === "files" ? (
                            <SftpPanel
                              sessionId={t.sessionId!}
                              downloadDir={downloadDir}
                              active={isVisible && bottomTab === "files"}
                              connected={t.status === "connected"}
                              followTerminalCwd={followTerminalCwd}
                              onToggleFollowCwd={handleToggleFollowCwd}
                              terminalCwdSync={cwdSyncBySession[t.sessionId!] ?? null}
                              viewMode={currentSettings.sftpViewMode ?? "list"}
                              onChangeViewMode={(mode) => {
                                persistSettings({
                                  ...currentSettings,
                                  sftpViewMode: mode,
                                }).catch(() => {});
                              }}
                            />
                          ) : (
                            <QuickCommandsPanel
                              groups={store.commandGroups}
                              commands={store.quickCommands}
                              onRunCommand={(cmd, broadcast) => {
                                if (broadcast) broadcastToAllTerminals(cmd);
                                else api.sshWrite(t.sessionId!, cmd).catch(() => {});
                              }}
                              onAddGroup={async (name) => {
                                await api.createCommandGroup(name);
                                reloadStore();
                              }}
                              onDeleteGroup={async (id) => {
                                await api.deleteCommandGroup(id);
                                reloadStore();
                              }}
                              onAddCommand={async (cmd) => {
                                await api.saveQuickCommand(cmd);
                                reloadStore();
                              }}
                              onDeleteCommand={async (id) => {
                                await api.deleteQuickCommand(id);
                                reloadStore();
                              }}
                            />
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
        </main>

        {/* Transparent drag shield to avoid losing mousemove over xterm canvas */}
        {resizingKind && (
          <div
            className={`fixed inset-0 z-40 ${
              resizingKind === "sidebar" ? "cursor-col-resize" : "cursor-row-resize"
            }`}
          />
        )}
      </div>

      {/* Modals & Popovers */}
      <SettingsModal
        open={settingsOpen}
        settings={currentSettings}
        onClose={() => setSettingsOpen(false)}
        onSave={async (next) => {
          setDarkMode(resolveDarkMode(next.theme));
          setSidebarWidth(clamp(next.sidebarWidth ?? 224, SIDEBAR_MIN, SIDEBAR_MAX));
          setBottomHeight(Math.max(BOTTOM_MIN, next.bottomPanelHeight ?? 250));
          await persistSettings(next);
        }}
      />

      <ConnectionManagerModal
        open={managerOpen}
        folders={store.folders}
        connections={store.connections}
        closeOnConnect={currentSettings.closeManagerOnConnect}
        onToggleCloseOnConnect={async (val) => {
          await persistSettings({ ...currentSettings, closeManagerOnConnect: val });
        }}
        onClose={() => setManagerOpen(false)}
        onConnect={handleConnect}
        onSaveConnection={async (p) => {
          await api.saveConnection(p);
          reloadStore();
        }}
        onDeleteConnection={async (id) => {
          await api.deleteConnection(id);
          reloadStore();
        }}
        onCreateFolder={async (name) => {
          await api.createFolder(name);
          reloadStore();
        }}
        onDeleteFolder={async (id) => {
          await api.deleteFolder(id);
          reloadStore();
        }}
        onOpenSshImport={() => setSshImportOpen(true)}
      />

      <SshImportModal
        open={sshImportOpen}
        folders={store.folders}
        existingConnections={store.connections}
        onClose={() => setSshImportOpen(false)}
        onImported={reloadStore}
      />

      <TransferPopover
        open={transferOpen}
        transfers={transfers}
        downloadDir={downloadDir}
        onChangeDownloadDir={async (dir) => {
          await persistSettings({ ...currentSettings, downloadDir: dir });
        }}
        onClearFinished={() =>
          setTransfers((prev) => prev.filter((t) => t.status === "running"))
        }
      />

      <SpeedTestModal
        open={speedTestOpen}
        sessionId={activeSessionId}
        hostLabel={activeTab.host ?? ""}
        onClose={() => setSpeedTestOpen(false)}
      />

      <SystemInfoModal
        open={sysInfoOpen}
        info={sysInfo}
        onClose={() => setSysInfoOpen(false)}
      />

      <HostKeyVerifyModal
        request={hostKeyQueue[0] ?? null}
        onDecide={handleHostKeyDecision}
      />
    </div>
  );
}
