import React, { useEffect, useState } from "react";
import {
  FolderKanban,
  Plus,
  X,
  ArrowUpDown,
  Moon,
  Sun,
  Minus,
  Square,
  Copy,
  Settings,
} from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { TransferEvent, WorkspaceTab } from "../types";
import { isTauriEnv } from "../services/tauriApi";
import { RainShellLogo } from "./RainShellLogo";

interface Props {
  tabs: WorkspaceTab[];
  activeTabId: string;
  transfers: TransferEvent[];
  darkMode: boolean;
  onSelectTab: (id: string) => void;
  onCloseTab: (tab: WorkspaceTab) => void;
  onOpenManager: () => void;
  onToggleTransfer: () => void;
  onToggleDarkMode: () => void;
  onOpenSettings: () => void;
}

export const TitleBar: React.FC<Props> = ({
  tabs,
  activeTabId,
  transfers,
  darkMode,
  onSelectTab,
  onCloseTab,
  onOpenManager,
  onToggleTransfer,
  onToggleDarkMode,
  onOpenSettings,
}) => {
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

  return (
    <>
      {/* Frameless window resize handles when not maximized */}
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
          {/* macOS traffic-light window controls */}
          {tauri && isMac && (
            <div className="mr-1.5 flex shrink-0 items-center gap-1.5 pl-0.5">
              <button
                title="关闭"
                onClick={() => getCurrentWindow().close().catch(() => {})}
                className="h-3 w-3 rounded-full border border-rose-600/30 bg-[#ff5f57] transition hover:brightness-90"
              />
              <button
                title="最小化"
                onClick={() => getCurrentWindow().minimize().catch(() => {})}
                className="h-3 w-3 rounded-full border border-amber-600/30 bg-[#febc2e] transition hover:brightness-90"
              />
              <button
                title={maximized ? "还原" : "最大化"}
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

          {/* Brand Logo + Name */}
          <div className="mr-1 flex shrink-0 items-center gap-1.5 pr-1">
            <RainShellLogo className="h-5 w-5 shadow-sm" />
            <span className="text-xs font-bold tracking-tight text-slate-800 dark:text-slate-100">
              RainShell
            </span>
          </div>

          <button
            title="连接管理器"
            onClick={onOpenManager}
            className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-sky-700 hover:bg-sky-100 dark:text-sky-300 dark:hover:bg-slate-800"
          >
            <FolderKanban className="h-3.5 w-3.5" />
          </button>

          {/* Tabs */}
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto pt-1">
            {tabs.map((tab, idx) => (
              <div
                key={tab.id}
                data-tab-item="true"
                onClick={() => onSelectTab(tab.id)}
                className={`group flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-t-md border px-2.5 text-xs transition ${
                  activeTabId === tab.id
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
                  {idx + 1} {tab.title}
                </span>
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
            ))}

            <button
              title="新建连接"
              onClick={onOpenManager}
              className="mb-1 shrink-0 rounded p-1 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Right tools + Custom Window Controls */}
        <div className="flex shrink-0 items-center gap-0.5 pl-2">
          <button
            title="传输列表"
            onClick={onToggleTransfer}
            className="relative rounded p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
            {transfers.some((t) => t.status === "running") && (
              <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-sky-500" />
            )}
          </button>
          <button
            title="切换深色/浅色主题"
            onClick={onToggleDarkMode}
            className="rounded p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
          <button
            title="设置"
            onClick={onOpenSettings}
            className="rounded p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>

          {tauri && !isMac && (
            <div className="ml-1 flex items-center border-l border-slate-300/80 pl-1 dark:border-slate-700">
              <button
                title="最小化"
                onClick={() => getCurrentWindow().minimize().catch(() => {})}
                className="flex h-7 w-7 items-center justify-center rounded text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <button
                title={maximized ? "还原" : "最大化"}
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
                title="关闭"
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
