import React, { useCallback, useEffect, useState } from "react";
import {
  Terminal as TerminalIcon,
  FolderOpen,
  Command as CommandIcon,
} from "lucide-react";
import type {
  AppStateStore,
  ConnectionProfile,
  QuickCommand,
  ServerMetrics,
  SystemInfoDetail,
  TransferEvent,
  WorkspaceTab,
} from "./types";
import { api, isTauriEnv } from "./services/tauriApi";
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

const START_TAB: WorkspaceTab = { id: "start", kind: "start", title: "起始页" };

export default function App() {
  const [store, setStore] = useState<AppStateStore>({
    folders: [],
    connections: [],
    commandGroups: [],
    quickCommands: [],
  });
  const [tabs, setTabs] = useState<WorkspaceTab[]>([START_TAB]);
  const [activeTabId, setActiveTabId] = useState<string>("start");
  const [bottomTab, setBottomTab] = useState<"files" | "commands">("files");

  const [managerOpen, setManagerOpen] = useState(false);
  const [sshImportOpen, setSshImportOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [speedTestOpen, setSpeedTestOpen] = useState(false);
  const [sysInfoOpen, setSysInfoOpen] = useState(false);
  const [sysInfo, setSysInfo] = useState<SystemInfoDetail | null>(null);
  const [darkMode, setDarkMode] = useState(false);

  const [metricsBySession, setMetricsBySession] = useState<Record<string, ServerMetrics>>({});
  const [pingHistory, setPingHistory] = useState<Record<string, number[]>>({});
  const [netHistory, setNetHistory] = useState<
    Record<string, Record<string, { rx: number; tx: number }[]>>
  >({});
  const [transfers, setTransfers] = useState<TransferEvent[]>([]);

  const reloadStore = useCallback(async () => {
    if (!isTauriEnv()) return;
    const data = await api.getAppState();
    setStore(data);
    setDarkMode(data.settings?.theme === "dark");
  }, []);

  useEffect(() => {
    reloadStore();
  }, [reloadStore]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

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

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? START_TAB;
  const activeSessionId = activeTab.sessionId ?? null;
  const activeTerminalTab = activeSessionId
    ? tabs.find((t) => t.kind === "terminal" && t.sessionId === activeSessionId)
    : undefined;
  const isActiveSessionConnected = activeTerminalTab?.status === "connected";

  // Poll server metrics + local Ping RTT every 2.5s only when the active session is connected
  useEffect(() => {
    if (!activeSessionId || !isActiveSessionConnected || !isTauriEnv()) return;
    let cancelled = false;
    const poll = async () => {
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
    };
    poll();
    const timer = setInterval(poll, 2500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [activeSessionId, isActiveSessionConnected]);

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

  const downloadDir = store.settings?.downloadDir ?? "~/Downloads/rainshell-downloads";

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
        onToggleDarkMode={() => setDarkMode((v) => !v)}
      />

      {/* Main Split Workspace */}
      <div className="flex min-h-0 flex-1">
        <MonitorSidebar
          metrics={activeSessionId ? metricsBySession[activeSessionId] ?? null : null}
          pingHistory={activeSessionId ? pingHistory[activeSessionId] ?? [] : []}
          netHistoryByNic={activeSessionId ? netHistory[activeSessionId] ?? {} : {}}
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

        <main className="flex min-w-0 flex-1 flex-col">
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
                  <div className="min-h-0 flex-[3]">
                    <TerminalTab
                      sessionId={t.sessionId!}
                      active={isVisible}
                      status={t.status ?? "connecting"}
                      errorMessage={t.errorMessage}
                      fontSize={store.settings?.terminalFontSize ?? 14}
                      fontFamily={
                        store.settings?.terminalFontFamily ??
                        "'JetBrains Mono', 'Cascadia Mono', 'SF Mono', 'Menlo', 'Consolas', 'Noto Sans Mono', monospace"
                      }
                      backspaceSequence={t.profile?.advanced.backspaceSequence ?? "del"}
                      deleteSequence={t.profile?.advanced.deleteSequence ?? "vt220"}
                      onBroadcastCommand={broadcastToAllTerminals}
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
                  <div className="flex min-h-0 flex-[2] flex-col border-t border-slate-300 dark:border-slate-700">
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
                </div>
              );
            })}
        </main>
      </div>

      {/* Modals & Popovers */}
      <ConnectionManagerModal
        open={managerOpen}
        folders={store.folders}
        connections={store.connections}
        closeOnConnect={store.settings?.closeManagerOnConnect ?? true}
        onToggleCloseOnConnect={async (val) => {
          if (!store.settings) return;
          const next = { ...store.settings, closeManagerOnConnect: val };
          await api.updateSettings(next);
          reloadStore();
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
          if (!store.settings) return;
          await api.updateSettings({ ...store.settings, downloadDir: dir });
          reloadStore();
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
    </div>
  );
}
