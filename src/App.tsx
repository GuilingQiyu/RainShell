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
  SplitDirection,
  SystemInfoDetail,
  TabGroupItem,
  TerminalSessionMeta,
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
import { ConnectionManagerModal } from "./components/connection/ConnectionManagerModal";
import { QuickConnectModal } from "./components/connection/QuickConnectModal";
import { MonitorSidebar } from "./components/MonitorSidebar";
import { TitleBar } from "./components/tabs/TitleBar";
import { VerticalTabRail } from "./components/tabs/VerticalTabRail";
import { TabContextMenu, TAB_GROUP_COLORS } from "./components/tabs/TabContextMenu";
import { SplitTerminalWorkspace } from "./components/terminal/SplitTerminalWorkspace";
import {
  collectPaneSessionIds,
  findFirstSessionId,
  removeLeafFromNode,
  splitPaneNode,
  updateSplitRatio,
} from "./components/terminal/terminalUtils";
import { destroyTerminalController } from "./components/terminal/terminalRegistry";
import { SftpPanel } from "./components/sftp/SftpPanel";
import { QuickCommandsPanel } from "./components/QuickCommandsPanel";
import { ProcessTab } from "./components/ProcessTab";
import { NetworkTab } from "./components/NetworkTab";
import { TracerouteTab } from "./components/TracerouteTab";
import { SpeedTestModal } from "./components/SpeedTestModal";
import { SystemInfoModal } from "./components/SystemInfoModal";
import { TransferPopover } from "./components/TransferPopover";
import { SshImportModal } from "./components/SshImportModal";
import { SettingsModal } from "./components/settings/SettingsModal";
import { HostKeyVerifyModal } from "./components/HostKeyVerifyModal";
import { useDialog } from "./components/DialogProvider";
import { normalizeAppLanguage, useI18n } from "./i18n";
import { useMetricsPolling } from "./hooks/useMetricsPolling";
import {
  BOTTOM_MIN,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
  VTAB_MAX,
  VTAB_MIN,
  clamp,
  usePanelResize,
} from "./hooks/usePanelResize";

const START_TAB: WorkspaceTab = { id: "start", kind: "start", title: "起始页" };

const DEFAULT_SETTINGS: AppSettings = {
  downloadDir: "~/Downloads/rainshell-downloads",
  closeManagerOnConnect: true,
  theme: "light",
  language: "system",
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
  sftpShowTree: true,
  sftpTreeWidth: 190,
  tabBarPosition: "top",
  verticalTabWidth: 196,
  metricsRefreshIntervalMs: 2000,
  displayItems: DEFAULT_DISPLAY_ITEMS,
  terminalAppearance: DEFAULT_TERMINAL_APPEARANCE,
};

export default function App() {
  const { t, setLanguage } = useI18n();
  const { prompt, confirm } = useDialog();
  const [store, setStore] = useState<AppStateStore>({
    folders: [],
    connections: [],
    commandGroups: [],
    quickCommands: [],
    tabGroups: [],
    settings: DEFAULT_SETTINGS,
  });
  const [tabs, setTabs] = useState<WorkspaceTab[]>([START_TAB]);
  const [tabGroups, setTabGroups] = useState<TabGroupItem[]>([]);
  const [sessionsById, setSessionsById] = useState<Record<string, TerminalSessionMeta>>({});
  const [activeTabId, setActiveTabId] = useState<string>("start");
  const [bottomTab, setBottomTab] = useState<"files" | "commands">("files");

  const [tabCtxMenu, setTabCtxMenu] = useState<{
    x: number;
    y: number;
    tab: WorkspaceTab;
  } | null>(null);

  const [managerOpen, setManagerOpen] = useState(false);
  const [quickConnectOpen, setQuickConnectOpen] = useState(false);
  const [sshImportOpen, setSshImportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [speedTestOpen, setSpeedTestOpen] = useState(false);
  const [sysInfoOpen, setSysInfoOpen] = useState(false);
  const [sysInfo, setSysInfo] = useState<SystemInfoDetail | null>(null);
  const [hostKeyQueue, setHostKeyQueue] = useState<HostKeyVerifyRequest[]>([]);
  const [decryptWarnings, setDecryptWarnings] = useState<string[]>([]);
  const [darkMode, setDarkMode] = useState(false);
  const [wallpaperDataUrl, setWallpaperDataUrl] = useState<string | null>(null);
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
  const tabBarPosition = currentSettings.tabBarPosition ?? "top";
  const sftpShowTree = currentSettings.sftpShowTree ?? true;
  const sftpTreeWidth = currentSettings.sftpTreeWidth ?? 190;

  const resolveDarkMode = useCallback((theme: AppSettings["theme"]) => {
    if (theme === "dark") return true;
    if (theme === "light") return false;
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  }, []);

  const persistSettings = useCallback(async (next: AppSettings) => {
    setStore((prev) => ({ ...prev, settings: next }));
    if (isTauriEnv()) {
      await api.updateSettings(next);
    }
  }, []);

  const persistTabGroups = useCallback((groups: TabGroupItem[]) => {
    setTabGroups(groups);
    if (isTauriEnv()) {
      api.saveTabGroups(groups).catch(() => {});
    }
  }, []);

  const {
    sidebarWidth,
    setSidebarWidth,
    bottomHeight,
    setBottomHeight,
    verticalTabWidth,
    setVerticalTabWidth,
    resizingKind,
    setResizingKind,
  } = usePanelResize(
    splitContainerRef,
    settingsRef,
    persistSettings,
    tabBarPosition === "left" ? 196 : 0
  );

  const reloadStore = useCallback(async () => {
    if (!isTauriEnv()) return;
    const data = await api.getAppState();
    setStore(data);
    if (data.tabGroups) {
      setTabGroups(data.tabGroups);
    }
    if (data.decryptWarnings && data.decryptWarnings.length > 0) {
      setDecryptWarnings(data.decryptWarnings);
    }
    if (data.settings) {
      setDarkMode(resolveDarkMode(data.settings.theme));
      setLanguage(normalizeAppLanguage(data.settings.language));
      if (data.settings.sidebarWidth) {
        setSidebarWidth(clamp(data.settings.sidebarWidth, SIDEBAR_MIN, SIDEBAR_MAX));
      }
      if (data.settings.bottomPanelHeight) {
        setBottomHeight(Math.max(BOTTOM_MIN, data.settings.bottomPanelHeight));
      }
      if (data.settings.verticalTabWidth) {
        setVerticalTabWidth(clamp(data.settings.verticalTabWidth, VTAB_MIN, VTAB_MAX));
      }
    }
  }, [resolveDarkMode, setLanguage, setSidebarWidth, setBottomHeight, setVerticalTabWidth]);

  useEffect(() => {
    reloadStore();
  }, [reloadStore]);

  // Apply light/dark + UI color theme + fonts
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

  // Apply native WebView GUI zoom (75%-200%)
  useEffect(() => {
    const pct = clamp(currentSettings.uiScalePct ?? 100, 75, 200);
    if (isTauriEnv()) {
      api.setUiZoom(pct).catch(() => {});
    } else {
      (document.documentElement.style as unknown as { zoom?: string }).zoom = `${pct}%`;
    }
  }, [currentSettings.uiScalePct]);

  // Load wallpaper data URL in memory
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

  // SFTP transfer progress & host-key verification listeners
  useEffect(() => {
    if (!isTauriEnv()) return;
    let unlistenTransfer: (() => void) | null = null;
    let unlistenHostKey: (() => void) | null = null;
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
        unlistenTransfer = fn;
      });
    api
      .onHostKeyVerify((req) => setHostKeyQueue((prev) => [...prev, req]))
      .then((fn) => {
        unlistenHostKey = fn;
      });
    return () => {
      unlistenTransfer?.();
      unlistenHostKey?.();
    };
  }, []);

  const handleHostKeyDecision = async (action: HostKeyVerifyAction) => {
    const current = hostKeyQueue[0];
    if (!current) return;
    setHostKeyQueue((prev) => prev.slice(1));
    await api.respondHostKeyVerify(current.requestId, action).catch(() => {});
  };

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? START_TAB;
  const activeSessionId =
    activeTab.kind === "terminal"
      ? activeTab.focusedSessionId ?? activeTab.sessionId ?? null
      : activeTab.sessionId ?? null;
  const activeSessionMeta = activeSessionId ? sessionsById[activeSessionId] : undefined;
  const isActiveSessionConnected =
    activeTab.kind === "terminal"
      ? activeSessionMeta?.status === "connected"
      : activeTab.status === "connected";

  const metricsRefreshIntervalMs = currentSettings.metricsRefreshIntervalMs ?? 2000;
  const { metricsBySession, pingHistory, netHistory } = useMetricsPolling(
    activeSessionId,
    isActiveSessionConnected,
    displayItems.showSidebar,
    metricsRefreshIntervalMs
  );

  const establishConnection = useCallback(
    async (
      sessionId: string,
      connectionId: string,
      ephemeralProfile?: ConnectionProfile
    ) => {
      if (!isTauriEnv()) return;
      try {
        if (ephemeralProfile) {
          await api.sshConnectEphemeral(sessionId, ephemeralProfile, 120, 32);
        } else {
          await api.sshConnect(sessionId, connectionId, 120, 32);
        }
        setSessionsById((prev) => ({
          ...prev,
          [sessionId]: prev[sessionId]
            ? { ...prev[sessionId], status: "connected", errorMessage: undefined }
            : prev[sessionId],
        }));
        setTabs((prev) =>
          prev.map((t) => {
            if (t.kind !== "terminal") return t;
            const ids = t.paneRoot
              ? collectPaneSessionIds(t.paneRoot)
              : t.sessionId
                ? [t.sessionId]
                : [];
            if (ids.includes(sessionId)) {
              return { ...t, status: "connected", connected: true, errorMessage: undefined };
            }
            return t;
          })
        );
        if (!ephemeralProfile) {
          reloadStore();
        }
      } catch (e) {
        const msg = String(e);
        setSessionsById((prev) => ({
          ...prev,
          [sessionId]: prev[sessionId]
            ? { ...prev[sessionId], status: "error", errorMessage: msg }
            : prev[sessionId],
        }));
        setTabs((prev) =>
          prev.map((t) =>
            t.sessionId === sessionId
              ? { ...t, status: "error", connected: false, errorMessage: msg }
              : t
          )
        );
      }
    },
    [reloadStore]
  );

  const createSessionMeta = (
    sessionId: string,
    profile: ConnectionProfile,
    isTemporary = false
  ): TerminalSessionMeta => ({
    sessionId,
    connectionId: profile.id,
    title: isTemporary
      ? `${t("app.tempPrefix")} ${profile.username}@${profile.host}`
      : profile.name || profile.host,
    host: profile.host,
    status: "connecting",
    profile,
    isTemporary,
  });

  const handleConnect = async (
    profile: ConnectionProfile,
    opts?: { temporary?: boolean }
  ) => {
    const isTemporary = Boolean(opts?.temporary || profile.id.startsWith("temp-"));
    const effectiveProfile: ConnectionProfile = isTemporary
      ? {
          ...profile,
          id: profile.id.trim() || `temp-${crypto.randomUUID()}`,
          name: profile.name.trim() || `${profile.username}@${profile.host}`,
        }
      : profile;
    const sessionId = crypto.randomUUID();
    const meta = createSessionMeta(sessionId, effectiveProfile, isTemporary);
    setSessionsById((prev) => ({ ...prev, [sessionId]: meta }));
    const tab: WorkspaceTab = {
      id: sessionId,
      kind: "terminal",
      title: meta.title,
      paneRoot: { type: "leaf", sessionId },
      focusedSessionId: sessionId,
      sessionId,
      connectionId: effectiveProfile.id,
      host: effectiveProfile.host,
      connected: false,
      status: "connecting",
      profile: effectiveProfile,
    };
    setTabs((prev) => [...prev, tab]);
    setActiveTabId(tab.id);
    await establishConnection(
      sessionId,
      effectiveProfile.id,
      isTemporary ? effectiveProfile : undefined
    );
  };

  const handleReconnectSession = useCallback(
    async (sessionId: string) => {
      const meta = sessionsById[sessionId];
      if (!meta) return;
      setSessionsById((prev) => ({
        ...prev,
        [sessionId]: { ...prev[sessionId], status: "connecting", errorMessage: undefined },
      }));
      const isTemp = Boolean(meta.isTemporary || meta.connectionId.startsWith("temp-"));
      await establishConnection(
        sessionId,
        meta.connectionId,
        isTemp ? meta.profile : undefined
      );
    },
    [sessionsById, establishConnection]
  );

  const handleSessionClosed = useCallback((sessionId: string) => {
    setSessionsById((prev) =>
      prev[sessionId]
        ? { ...prev, [sessionId]: { ...prev[sessionId], status: "disconnected" } }
        : prev
    );
    setTabs((prev) =>
      prev.map((t) =>
        t.focusedSessionId === sessionId || t.sessionId === sessionId
          ? { ...t, status: "disconnected", connected: false }
          : t
      )
    );
  }, []);

  const disposeSessions = (ids: string[]) => {
    for (const sid of ids) {
      if (isTauriEnv()) {
        api.sshDisconnect(sid).catch(() => {});
      }
      destroyTerminalController(sid);
    }
    setSessionsById((prev) => {
      const next = { ...prev };
      for (const sid of ids) delete next[sid];
      return next;
    });
  };

  const closeTab = (tab: WorkspaceTab) => {
    if (tab.kind === "terminal") {
      const ids = tab.paneRoot
        ? collectPaneSessionIds(tab.paneRoot)
        : tab.sessionId
          ? [tab.sessionId]
          : [];
      disposeSessions(ids);
    }
    setTabs((prev) => {
      const next = prev.filter((t) => t.id !== tab.id);
      if (activeTabId === tab.id) {
        setActiveTabId(next[next.length - 1]?.id ?? "start");
      }
      return next.length > 0 ? next : [START_TAB];
    });
  };

  const closeOtherTabs = (keepTabId: string) => {
    const toClose = tabs.filter((t) => t.kind !== "start" && t.id !== keepTabId);
    for (const t of toClose) {
      if (t.kind === "terminal") {
        const ids = t.paneRoot
          ? collectPaneSessionIds(t.paneRoot)
          : t.sessionId
            ? [t.sessionId]
            : [];
        disposeSessions(ids);
      }
    }
    setTabs((prev) => prev.filter((t) => t.kind === "start" || t.id === keepTabId));
    setActiveTabId(keepTabId);
  };

  // --- Split Pane Actions ---
  const splitWithProfile = async (
    tabId: string,
    targetSessionId: string,
    profile: ConnectionProfile,
    direction: SplitDirection
  ) => {
    const newSessionId = crypto.randomUUID();
    const isTemporary = profile.id.startsWith("temp-");
    const meta = createSessionMeta(newSessionId, profile, isTemporary);
    setSessionsById((prev) => ({ ...prev, [newSessionId]: meta }));
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== tabId || t.kind !== "terminal" || !t.paneRoot) return t;
        const nextRoot = splitPaneNode(t.paneRoot, targetSessionId, newSessionId, direction);
        return {
          ...t,
          paneRoot: nextRoot,
          focusedSessionId: newSessionId,
          sessionId: newSessionId,
          host: profile.host,
        };
      })
    );
    setActiveTabId(tabId);
    await establishConnection(
      newSessionId,
      profile.id,
      isTemporary ? profile : undefined
    );
  };

  const handleSplitDuplicate = (tabId: string, direction: SplitDirection) => {
    const tab = tabs.find((t) => t.id === tabId);
    if (!tab || tab.kind !== "terminal") return;
    const targetSid = tab.focusedSessionId ?? tab.sessionId;
    if (!targetSid) return;
    const meta = sessionsById[targetSid];
    if (!meta?.profile) return;
    splitWithProfile(tabId, targetSid, meta.profile, direction);
  };

  const handleMergeTabIntoTarget = (
    sourceTabId: string,
    targetTabId: string,
    direction: SplitDirection
  ) => {
    if (sourceTabId === targetTabId) return;
    const sourceTab = tabs.find((t) => t.id === sourceTabId);
    const targetTab = tabs.find((t) => t.id === targetTabId);
    if (
      !sourceTab ||
      !targetTab ||
      sourceTab.kind !== "terminal" ||
      targetTab.kind !== "terminal" ||
      !sourceTab.paneRoot ||
      !targetTab.paneRoot
    ) {
      return;
    }
    const mergedFirstSid = findFirstSessionId(sourceTab.paneRoot);
    setTabs((prev) =>
      prev
        .filter((t) => t.id !== sourceTabId)
        .map((t) => {
          if (t.id !== targetTabId || !t.paneRoot) return t;
          return {
            ...t,
            paneRoot: {
              type: "split",
              id: crypto.randomUUID(),
              direction,
              ratio: 0.5,
              first: t.paneRoot,
              second: sourceTab.paneRoot!,
            },
            focusedSessionId: mergedFirstSid,
            sessionId: mergedFirstSid,
          };
        })
    );
    setActiveTabId(targetTabId);
  };

  const handleDetachPane = (tabId: string, sessionId: string) => {
    const meta = sessionsById[sessionId];
    if (!meta) return;
    setTabs((prev) => {
      const updated: WorkspaceTab[] = [];
      for (const t of prev) {
        if (t.id !== tabId || !t.paneRoot) {
          updated.push(t);
          continue;
        }
        const remaining = removeLeafFromNode(t.paneRoot, sessionId);
        if (!remaining) {
          updated.push(t);
          continue;
        }
        const nextFocus = findFirstSessionId(remaining);
        updated.push({
          ...t,
          paneRoot: remaining,
          focusedSessionId: nextFocus,
          sessionId: nextFocus,
          host: sessionsById[nextFocus]?.host ?? t.host,
        });
      }
      updated.push({
        id: sessionId,
        kind: "terminal",
        title: meta.title,
        paneRoot: { type: "leaf", sessionId },
        focusedSessionId: sessionId,
        sessionId,
        connectionId: meta.connectionId,
        host: meta.host,
        connected: meta.status === "connected",
        status: meta.status,
        profile: meta.profile,
      });
      return updated;
    });
    setActiveTabId(sessionId);
  };

  const handleCloseSplitPane = (tabId: string, sessionId: string) => {
    const tab = tabs.find((t) => t.id === tabId);
    if (!tab || !tab.paneRoot) return;
    const remaining = removeLeafFromNode(tab.paneRoot, sessionId);
    if (!remaining) {
      closeTab(tab);
      return;
    }
    disposeSessions([sessionId]);
    const nextFocus = findFirstSessionId(remaining);
    setTabs((prev) =>
      prev.map((t) =>
        t.id === tabId
          ? {
              ...t,
              paneRoot: remaining,
              focusedSessionId: nextFocus,
              sessionId: nextFocus,
              host: sessionsById[nextFocus]?.host ?? t.host,
            }
          : t
      )
    );
  };

  // --- Tab Group Actions ---
  const createTabGroup = async (assignTabId?: string) => {
    const name = await prompt({
      title: t("app.createTabGroupTitle"),
      label: t("app.createTabGroupLabel"),
      placeholder: t("app.createTabGroupPlaceholder"),
    });
    if (!name?.trim()) return;
    const color = TAB_GROUP_COLORS[tabGroups.length % TAB_GROUP_COLORS.length];
    const group: TabGroupItem = {
      id: crypto.randomUUID(),
      name: name.trim(),
      color,
      collapsed: false,
    };
    persistTabGroups([...tabGroups, group]);
    if (assignTabId) {
      setTabs((prev) =>
        prev.map((t) => (t.id === assignTabId ? { ...t, groupId: group.id } : t))
      );
    }
  };

  const handleGroupContextMenu = async (e: React.MouseEvent, group: TabGroupItem) => {
    e.preventDefault();
    const ok = await confirm({
      title: t("app.manageGroupTitle", { name: group.name }),
      message: t("app.manageGroupMessage"),
      confirmText: t("app.manageGroupConfirm"),
      danger: true,
    });
    if (!ok) return;
    persistTabGroups(tabGroups.filter((g) => g.id !== group.id));
    setTabs((prev) =>
      prev.map((t) => (t.groupId === group.id ? { ...t, groupId: null } : t))
    );
  };

  const openDiagnosticTab = (kind: "process" | "network" | "traceroute") => {
    if (!activeSessionId) return;
    const host = activeSessionMeta?.host ?? activeTab.host;
    if (!host) return;
    const prefix =
      kind === "process"
        ? t("app.diagPrefixProcess")
        : kind === "network"
          ? t("app.diagPrefixNetwork")
          : t("app.diagPrefixTraceroute");
    const id = `${kind}-${activeSessionId}`;
    if (!tabs.some((t) => t.id === id)) {
      setTabs((prev) => [
        ...prev,
        {
          id,
          kind,
          title: `${prefix}-${host}`,
          sessionId: activeSessionId,
          host,
        },
      ]);
    }
    setActiveTabId(id);
  };

  const broadcastToAllTerminals = (cmd: string) => {
    for (const sid of Object.keys(sessionsById)) {
      api.sshWrite(sid, cmd).catch(() => {});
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
    persistSettings({ ...currentSettings, theme: nextDark ? "dark" : "light" }).catch(() => {});
  };

  const handleToggleTabBarPosition = () => {
    const nextPos = tabBarPosition === "top" ? "left" : "top";
    persistSettings({ ...currentSettings, tabBarPosition: nextPos }).catch(() => {});
  };

  const handleToggleFollowCwd = () => {
    persistSettings({ ...currentSettings, followTerminalCwd: !followTerminalCwd }).catch(() => {});
  };

  const downloadDir = currentSettings.downloadDir || "~/Downloads/rainshell-downloads";

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-50 text-slate-800 dark:bg-slate-950 dark:text-slate-100">
      <TitleBar
        tabs={tabs}
        tabGroups={tabGroups}
        activeTabId={activeTabId}
        tabBarPosition={tabBarPosition}
        transfers={transfers}
        darkMode={darkMode}
        onSelectTab={setActiveTabId}
        onCloseTab={closeTab}
        onTabContextMenu={(e, tab) => setTabCtxMenu({ x: e.clientX, y: e.clientY, tab })}
        onToggleGroupCollapse={(gid) =>
          persistTabGroups(
            tabGroups.map((g) => (g.id === gid ? { ...g, collapsed: !g.collapsed } : g))
          )
        }
        onGroupContextMenu={handleGroupContextMenu}
        onToggleTabBarPosition={handleToggleTabBarPosition}
        onOpenManager={() => setManagerOpen(true)}
        onOpenQuickConnect={() => setQuickConnectOpen(true)}
        onToggleTransfer={() => setTransferOpen((v) => !v)}
        onToggleDarkMode={handleToggleDarkMode}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {decryptWarnings.length > 0 && (
        <div className="flex items-center justify-between gap-3 border-b border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/70 dark:text-amber-200">
          <span className="truncate">
            {t("app.decryptWarning", { warnings: decryptWarnings.join("；") })}
          </span>
          <button
            onClick={() => setDecryptWarnings([])}
            className="shrink-0 rounded border border-amber-400/70 px-2 py-0.5 text-[11px] hover:bg-amber-100 dark:border-amber-700 dark:hover:bg-amber-900/60"
          >
            {t("common.gotIt")}
          </button>
        </div>
      )}

      {/* Main Workspace */}
      <div className="relative flex min-h-0 flex-1">
        {tabBarPosition === "left" && (
          <>
            <div style={{ width: verticalTabWidth }} className="h-full shrink-0">
              <VerticalTabRail
                tabs={tabs}
                tabGroups={tabGroups}
                activeTabId={activeTabId}
                onSelectTab={setActiveTabId}
                onCloseTab={closeTab}
                onTabContextMenu={(e, tab) => setTabCtxMenu({ x: e.clientX, y: e.clientY, tab })}
                onToggleGroupCollapse={(gid) =>
                  persistTabGroups(
                    tabGroups.map((g) => (g.id === gid ? { ...g, collapsed: !g.collapsed } : g))
                  )
                }
                onGroupContextMenu={handleGroupContextMenu}
                onCreateGroup={() => createTabGroup()}
                onOpenManager={() => setManagerOpen(true)}
                onSwitchToTopTabs={handleToggleTabBarPosition}
              />
            </div>
            <div
              onMouseDown={(e) => {
                e.preventDefault();
                setResizingKind("vtab");
              }}
              title={t("app.resizeVtabTooltip")}
              className={`w-1 shrink-0 cursor-col-resize transition ${
                resizingKind === "vtab" ? "bg-sky-500" : "bg-transparent hover:bg-sky-400/70"
              }`}
            />
          </>
        )}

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
            <div
              onMouseDown={(e) => {
                e.preventDefault();
                setResizingKind("sidebar");
              }}
              title={t("app.resizeSidebarTooltip")}
              className={`w-1 shrink-0 cursor-col-resize transition ${
                resizingKind === "sidebar" ? "bg-sky-500" : "bg-transparent hover:bg-sky-400/70"
              }`}
            />
          </>
        )}

        <main ref={splitContainerRef} className="flex min-w-0 flex-1 flex-col">
          {activeTab.kind === "start" && (
            <StartPage
              connections={store.connections}
              onConnect={handleConnect}
              onOpenQuickConnect={() => setQuickConnectOpen(true)}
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
            <ProcessTab
              sessionId={activeTab.sessionId}
              refreshIntervalMs={metricsRefreshIntervalMs}
            />
          )}

          {activeTab.kind === "network" && activeTab.sessionId && (
            <NetworkTab
              sessionId={activeTab.sessionId}
              refreshIntervalMs={metricsRefreshIntervalMs}
            />
          )}

          {activeTab.kind === "traceroute" && activeTab.host && (
            <TracerouteTab targetHost={activeTab.host} />
          )}

          {tabs
            .filter((tabItem) => tabItem.kind === "terminal" && tabItem.paneRoot)
            .map((tabItem) => {
              const isVisible = activeTab.id === tabItem.id;
              const focusedSid =
                tabItem.focusedSessionId && sessionsById[tabItem.focusedSessionId]
                  ? tabItem.focusedSessionId
                  : findFirstSessionId(tabItem.paneRoot!);
              const focusedMeta = sessionsById[focusedSid];
              return (
                <div
                  key={tabItem.id}
                  className={isVisible ? "flex min-h-0 flex-1 flex-col" : "hidden"}
                >
                  <div className="min-h-[160px] flex-1">
                    <SplitTerminalWorkspace
                      paneRoot={tabItem.paneRoot!}
                      focusedSessionId={focusedSid}
                      sessionsById={sessionsById}
                      tabActive={isVisible}
                      fontSize={currentSettings.terminalFontSize}
                      fontFamily={currentSettings.terminalFontFamily}
                      appearance={terminalAppearance}
                      wallpaperDataUrl={wallpaperDataUrl}
                      showCommandBar={displayItems.showCommandBar}
                      followTerminalCwd={followTerminalCwd}
                      onFocusSession={(sid) =>
                        setTabs((prev) =>
                          prev.map((item) =>
                            item.id === tabItem.id
                              ? {
                                  ...item,
                                  focusedSessionId: sid,
                                  sessionId: sid,
                                  host: sessionsById[sid]?.host ?? item.host,
                                }
                              : item
                          )
                        )
                      }
                      onUpdateRatio={(splitId, ratio) =>
                        setTabs((prev) =>
                          prev.map((item) =>
                            item.id === tabItem.id && item.paneRoot
                              ? { ...item, paneRoot: updateSplitRatio(item.paneRoot, splitId, ratio) }
                              : item
                          )
                        )
                      }
                      onSplitPane={(targetSid, dir) => {
                        const prof = sessionsById[targetSid]?.profile;
                        if (prof) splitWithProfile(tabItem.id, targetSid, prof, dir);
                      }}
                      onDetachPane={(sid) => handleDetachPane(tabItem.id, sid)}
                      onClosePane={(sid) => handleCloseSplitPane(tabItem.id, sid)}
                      onBroadcastCommand={broadcastToAllTerminals}
                      onTerminalCwdChange={handleTerminalCwdChange}
                      onSessionClosed={handleSessionClosed}
                      onReconnect={handleReconnectSession}
                    />
                  </div>

                  {displayItems.showBottomPanel && focusedMeta && (
                    <>
                      <div
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setResizingKind("bottom");
                        }}
                        title={t("app.resizeBottomTooltip")}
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
                            {t("app.bottomTabFiles")}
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
                            {t("app.bottomTabCommands")}
                          </button>
                          <span className="ml-auto flex items-center gap-1 pb-1 text-[11px] text-slate-400">
                            <TerminalIcon className="h-3 w-3" />
                            {focusedMeta.host} · {t("app.dragDropHint")}
                          </span>
                        </div>
                        <div className="min-h-0 flex-1">
                          {bottomTab === "files" ? (
                            <SftpPanel
                              sessionId={focusedMeta.sessionId}
                              downloadDir={downloadDir}
                              active={isVisible && bottomTab === "files"}
                              connected={focusedMeta.status === "connected"}
                              followTerminalCwd={followTerminalCwd}
                              onToggleFollowCwd={handleToggleFollowCwd}
                              terminalCwdSync={cwdSyncBySession[focusedMeta.sessionId] ?? null}
                              viewMode={currentSettings.sftpViewMode ?? "list"}
                              onChangeViewMode={(mode) =>
                                persistSettings({ ...currentSettings, sftpViewMode: mode }).catch(() => {})
                              }
                              showTree={sftpShowTree}
                              onToggleShowTree={() =>
                                persistSettings({ ...currentSettings, sftpShowTree: !sftpShowTree }).catch(() => {})
                              }
                              treeWidth={sftpTreeWidth}
                              onChangeTreeWidth={(w) =>
                                persistSettings({ ...currentSettings, sftpTreeWidth: w }).catch(() => {})
                              }
                            />
                          ) : (
                            <QuickCommandsPanel
                              groups={store.commandGroups}
                              commands={store.quickCommands}
                              onRunCommand={(cmd, broadcast) => {
                                if (broadcast) broadcastToAllTerminals(cmd);
                                else api.sshWrite(focusedMeta.sessionId, cmd).catch(() => {});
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

        {resizingKind && (
          <div
            className={`fixed inset-0 z-40 ${
              resizingKind === "bottom" ? "cursor-row-resize" : "cursor-col-resize"
            }`}
          />
        )}
      </div>

      {tabCtxMenu && (
        <TabContextMenu
          x={tabCtxMenu.x}
          y={tabCtxMenu.y}
          tab={tabCtxMenu.tab}
          activeTab={activeTab}
          allTabs={tabs}
          tabGroups={tabGroups}
          connections={store.connections}
          tabBarPosition={tabBarPosition}
          onCloseMenu={() => setTabCtxMenu(null)}
          onSplitDuplicate={handleSplitDuplicate}
          onSplitWithConnection={(tabId, profile, dir) => {
            const target = tabs.find((t) => t.id === tabId);
            const targetSid = target?.focusedSessionId ?? target?.sessionId;
            if (targetSid) splitWithProfile(tabId, targetSid, profile, dir);
          }}
          onMergeTabIntoTarget={handleMergeTabIntoTarget}
          onAssignGroup={(tabId, groupId) =>
            setTabs((prev) =>
              prev.map((t) => (t.id === tabId ? { ...t, groupId } : t))
            )
          }
          onCreateGroupForTab={(tabId) => createTabGroup(tabId)}
          onToggleTabBarPosition={handleToggleTabBarPosition}
          onCloseTab={closeTab}
          onCloseOtherTabs={closeOtherTabs}
        />
      )}

      <SettingsModal
        open={settingsOpen}
        settings={currentSettings}
        onClose={() => setSettingsOpen(false)}
        onSave={async (next) => {
          setDarkMode(resolveDarkMode(next.theme));
          setLanguage(normalizeAppLanguage(next.language));
          setSidebarWidth(clamp(next.sidebarWidth ?? 224, SIDEBAR_MIN, SIDEBAR_MAX));
          setBottomHeight(Math.max(BOTTOM_MIN, next.bottomPanelHeight ?? 250));
          setVerticalTabWidth(clamp(next.verticalTabWidth ?? 196, VTAB_MIN, VTAB_MAX));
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
        onOpenQuickConnect={() => setQuickConnectOpen(true)}
      />

      <QuickConnectModal
        open={quickConnectOpen}
        connections={store.connections}
        onClose={() => setQuickConnectOpen(false)}
        onConnectTemporary={(profile) => handleConnect(profile, { temporary: true })}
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
        hostLabel={activeSessionMeta?.host ?? activeTab.host ?? ""}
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
