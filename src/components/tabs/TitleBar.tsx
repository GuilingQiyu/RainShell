import React, { useEffect, useState } from "react";
import {
  FolderKanban,
  Zap,
  Plus,
  X,
  ArrowUpDown,
  Moon,
  Sun,
  Minus,
  Square,
  Copy,
  Settings,
  PanelLeft,
  PanelTop,
  ChevronRight,
  ChevronDown,
} from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type {
  TabBarPosition,
  TabGroupItem,
  TransferEvent,
  WorkspaceTab,
} from "../../types";
import { isTauriEnv } from "../../services/tauriApi";
import { RainShellLogo } from "../RainShellLogo";
import { countPaneLeaves } from "../terminal/terminalUtils";
import { useI18n } from "../../i18n";

interface Props {
  tabs: WorkspaceTab[];
  tabGroups: TabGroupItem[];
  activeTabId: string;
  tabBarPosition: TabBarPosition;
  transfers: TransferEvent[];
  darkMode: boolean;
  onSelectTab: (id: string) => void;
  onCloseTab: (tab: WorkspaceTab) => void;
  onTabContextMenu: (e: React.MouseEvent, tab: WorkspaceTab) => void;
  onToggleGroupCollapse: (groupId: string) => void;
  onGroupContextMenu: (e: React.MouseEvent, group: TabGroupItem) => void;
  onToggleTabBarPosition: () => void;
  onOpenManager: () => void;
  onOpenQuickConnect: () => void;
  onToggleTransfer: () => void;
  onToggleDarkMode: () => void;
  onOpenSettings: () => void;
}

export const TitleBar: React.FC<Props> = ({
  tabs,
  tabGroups,
  activeTabId,
  tabBarPosition,
  transfers,
  darkMode,
  onSelectTab,
  onCloseTab,
  onTabContextMenu,
  onToggleGroupCollapse,
  onGroupContextMenu,
  onToggleTabBarPosition,
  onOpenManager,
  onOpenQuickConnect,
  onToggleTransfer,
  onToggleDarkMode,
  onOpenSettings,
}) => {
  const { t } = useI18n();
  const [maximized, setMaximized] = useState(false);
  const tauri = isTauriEnv();
  const isMac =
    typeof navigator !== "undefined" &&
    /Mac|iPod|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

  useEffect(() => {
    if (!tauri) return;
    const win = getCurrentWindow();
    win.isMaximized().then(setMaximized).catch(() => {});
    const onResize = () => {
      win.isMaximized().then(setMaximized).catch(() => {});
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [tauri]);

  const startDrag = (e: React.MouseEvent) => {
    if (!tauri || e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest("button, [data-tab-item]")) return;
    if (e.detail === 2) {
      getCurrentWindow().toggleMaximize().catch(() => {});
    } else {
      getCurrentWindow().startDragging().catch(() => {});
    }
  };

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const activeGroup = activeTab?.groupId
    ? tabGroups.find((g) => g.id === activeTab.groupId)
    : undefined;

  const renderTabPill = (tab: WorkspaceTab, idx: number, accentColor?: string) => {
    const paneCount = tab.paneRoot ? countPaneLeaves(tab.paneRoot) : 1;
    const isActive = activeTabId === tab.id;
    return (
      <div
        key={tab.id}
        data-tab-item="true"
        onClick={() => onSelectTab(tab.id)}
        onContextMenu={(e) => {
          e.preventDefault();
          onTabContextMenu(e, tab);
        }}
        style={
          accentColor
            ? { borderTopColor: accentColor, borderTopWidth: "2px" }
            : undefined
        }
        className={`group flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-t-md border px-2.5 text-xs transition ${
          isActive
            ? "border-slate-300 border-b-white bg-white font-medium text-slate-800 dark:border-slate-700 dark:border-b-slate-900 dark:bg-slate-800 dark:text-slate-100"
            : "border-transparent text-slate-600 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800/60"
        }`}
      >
        {tab.kind === "terminal" && (
          <span
            className={`h-2 w-2 rounded-full ${
              tab.status === "connected"
                ? "bg-emerald-500"
                : tab.status === "connecting"
                  ? "animate-pulse bg-amber-400"
                  : tab.status === "error"
                    ? "bg-rose-500"
                    : "bg-slate-400"
            }`}
          />
        )}
        <span className="max-w-[140px] truncate">
          {idx + 1} {tab.kind === "start" ? t("app.startTabTitle") : tab.title}
        </span>
        {paneCount > 1 && (
          <span className="rounded bg-sky-100 px-1 py-0 text-[10px] font-medium text-sky-700 dark:bg-sky-900/50 dark:text-sky-300">
            {t("titleBar.panesCount", { count: paneCount })}
          </span>
        )}
        {tab.kind !== "start" && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onCloseTab(tab);
            }}
            className="rounded p-0.5 opacity-60 hover:bg-slate-200 hover:opacity-100 dark:hover:bg-slate-700"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>
    );
  };

  // Order horizontal tabs: ungrouped first (start tab stays first), then each group with collapsible pill
  const ungroupedTabs = tabs.filter(
    (t) => !t.groupId || !tabGroups.some((g) => g.id === t.groupId)
  );
  let displayIndex = 0;

  return (
    <>
      {tauri && !maximized && (
        <>
          <div
            onMouseDown={() => getCurrentWindow().startResizeDragging("North").catch(() => {})}
            className="fixed left-1.5 right-1.5 top-0 z-50 h-1 cursor-n-resize"
          />
          <div
            onMouseDown={() => getCurrentWindow().startResizeDragging("South").catch(() => {})}
            className="fixed bottom-0 left-1.5 right-1.5 z-50 h-1 cursor-s-resize"
          />
          <div
            onMouseDown={() => getCurrentWindow().startResizeDragging("West").catch(() => {})}
            className="fixed bottom-1.5 left-0 top-1.5 z-50 w-1 cursor-w-resize"
          />
          <div
            onMouseDown={() => getCurrentWindow().startResizeDragging("East").catch(() => {})}
            className="fixed bottom-1.5 right-0 top-1.5 z-50 w-1 cursor-e-resize"
          />
          <div
            onMouseDown={() => getCurrentWindow().startResizeDragging("NorthWest").catch(() => {})}
            className="fixed left-0 top-0 z-50 h-2 w-2 cursor-nw-resize"
          />
          <div
            onMouseDown={() => getCurrentWindow().startResizeDragging("NorthEast").catch(() => {})}
            className="fixed right-0 top-0 z-50 h-2 w-2 cursor-ne-resize"
          />
          <div
            onMouseDown={() => getCurrentWindow().startResizeDragging("SouthWest").catch(() => {})}
            className="fixed bottom-0 left-0 z-50 h-2 w-2 cursor-sw-resize"
          />
          <div
            onMouseDown={() => getCurrentWindow().startResizeDragging("SouthEast").catch(() => {})}
            className="fixed bottom-0 right-0 z-50 h-2 w-2 cursor-se-resize"
          />
        </>
      )}

      <header
        onMouseDown={startDrag}
        className="flex h-10 shrink-0 select-none items-center justify-between border-b border-slate-200 bg-slate-100/95 pl-2.5 pr-1 dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {tauri && isMac && (
            <div className="mr-1.5 flex shrink-0 items-center gap-1.5 pl-0.5">
              <button
                title={t("titleBar.close")}
                onClick={() => getCurrentWindow().close().catch(() => {})}
                className="h-3 w-3 rounded-full border border-rose-600/30 bg-[#ff5f57] transition hover:brightness-90"
              />
              <button
                title={t("titleBar.minimize")}
                onClick={() => getCurrentWindow().minimize().catch(() => {})}
                className="h-3 w-3 rounded-full border border-amber-600/30 bg-[#febc2e] transition hover:brightness-90"
              />
              <button
                title={maximized ? t("titleBar.restore") : t("titleBar.maximize")}
                onClick={() =>
                  getCurrentWindow()
                    .toggleMaximize()
                    .then(() => getCurrentWindow().isMaximized().then(setMaximized))
                    .catch(() => {})
                }
                className="h-3 w-3 rounded-full border border-emerald-600/30 bg-[#28c840] transition hover:brightness-90"
              />
            </div>
          )}

          <div className="mr-1 flex shrink-0 items-center gap-1.5 pr-1">
            <RainShellLogo className="h-5 w-5 shadow-sm" />
            <span className="text-xs font-bold tracking-tight text-slate-800 dark:text-slate-100">
              RainShell
            </span>
          </div>

          <button
            title={t("titleBar.connectionManager")}
            onClick={onOpenManager}
            className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-sky-700 hover:bg-sky-100 dark:text-sky-300 dark:hover:bg-slate-800"
          >
            <FolderKanban className="h-3.5 w-3.5" />
          </button>
          <button
            title={t("titleBar.quickConnectTooltip")}
            onClick={onOpenQuickConnect}
            className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-amber-600 hover:bg-amber-100 dark:text-amber-400 dark:hover:bg-slate-800"
          >
            <Zap className="h-3.5 w-3.5" />
          </button>

          {tabBarPosition === "top" ? (
            <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto pt-1">
              {ungroupedTabs.map((tab) => renderTabPill(tab, displayIndex++))}

              {tabGroups.map((group) => {
                const members = tabs.filter((t) => t.groupId === group.id);
                if (members.length === 0) return null;
                return (
                  <div key={group.id} className="flex shrink-0 items-center gap-0.5">
                    <button
                      data-tab-item="true"
                      onClick={() => onToggleGroupCollapse(group.id)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        onGroupContextMenu(e, group);
                      }}
                      title={t("titleBar.groupTooltip", { name: group.name, count: members.length })}
                      style={{
                        backgroundColor: `${group.color}22`,
                        borderColor: `${group.color}66`,
                        color: group.color,
                      }}
                      className="mb-0.5 inline-flex h-6 shrink-0 items-center gap-0.5 rounded border px-1.5 text-[11px] font-semibold"
                    >
                      {group.collapsed ? (
                        <ChevronRight className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )}
                      <span className="max-w-[90px] truncate">{group.name}</span>
                      <span className="font-mono text-[10px] opacity-80">
                        {members.length}
                      </span>
                    </button>
                    {!group.collapsed &&
                      members.map((tab) =>
                        renderTabPill(tab, displayIndex++, group.color)
                      )}
                  </div>
                );
              })}

              <button
                title={t("titleBar.newConnection")}
                onClick={onOpenManager}
                className="mb-1 shrink-0 rounded p-1 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex min-w-0 flex-1 items-center gap-2 pl-2 text-xs text-slate-500 dark:text-slate-400">
              {activeGroup && (
                <span
                  style={{
                    backgroundColor: `${activeGroup.color}22`,
                    color: activeGroup.color,
                  }}
                  className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                >
                  {activeGroup.name}
                </span>
              )}
              <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                {activeTab?.kind === "start" ? t("app.startTabTitle") : activeTab?.title ?? t("app.startTabTitle")}
              </span>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-0.5 pl-2">
          <button
            title={
              tabBarPosition === "top"
                ? t("titleBar.switchToLeftTabs")
                : t("titleBar.switchToTopTabs")
            }
            onClick={onToggleTabBarPosition}
            className={`rounded p-1.5 hover:bg-slate-200 dark:hover:bg-slate-800 ${
              tabBarPosition === "left"
                ? "text-sky-600 dark:text-sky-400"
                : "text-slate-600 dark:text-slate-300"
            }`}
          >
            {tabBarPosition === "top" ? (
              <PanelLeft className="h-3.5 w-3.5" />
            ) : (
              <PanelTop className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            title={t("titleBar.transferList")}
            onClick={onToggleTransfer}
            className="relative rounded p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
            {transfers.some((t) => t.status === "running") && (
              <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-sky-500" />
            )}
          </button>
          <button
            title={t("titleBar.toggleTheme")}
            onClick={onToggleDarkMode}
            className="rounded p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
          <button
            title={t("titleBar.settings")}
            onClick={onOpenSettings}
            className="rounded p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>

          {tauri && !isMac && (
            <div className="ml-1 flex items-center border-l border-slate-300/80 pl-1 dark:border-slate-700">
              <button
                title={t("titleBar.minimize")}
                onClick={() => getCurrentWindow().minimize().catch(() => {})}
                className="flex h-7 w-7 items-center justify-center rounded text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <button
                title={maximized ? t("titleBar.restore") : t("titleBar.maximize")}
                onClick={() =>
                  getCurrentWindow()
                    .toggleMaximize()
                    .then(() => getCurrentWindow().isMaximized().then(setMaximized))
                    .catch(() => {})
                }
                className="flex h-7 w-7 items-center justify-center rounded text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {maximized ? <Copy className="h-3 w-3" /> : <Square className="h-3 w-3" />}
              </button>
              <button
                title={t("titleBar.close")}
                onClick={() => getCurrentWindow().close().catch(() => {})}
                className="flex h-7 w-7 items-center justify-center rounded text-slate-600 hover:bg-rose-500 hover:text-white dark:text-slate-300 dark:hover:bg-rose-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </header>
    </>
  );
};
