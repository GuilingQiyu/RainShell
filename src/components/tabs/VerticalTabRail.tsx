import React from "react";
import {
  Plus,
  FolderPlus,
  ChevronRight,
  ChevronDown,
  X,
  PanelTop,
} from "lucide-react";
import type { TabGroupItem, WorkspaceTab } from "../../types";
import { countPaneLeaves } from "../terminal/terminalUtils";
import { useI18n } from "../../i18n";

interface Props {
  tabs: WorkspaceTab[];
  tabGroups: TabGroupItem[];
  activeTabId: string;
  onSelectTab: (id: string) => void;
  onCloseTab: (tab: WorkspaceTab) => void;
  onTabContextMenu: (e: React.MouseEvent, tab: WorkspaceTab) => void;
  onToggleGroupCollapse: (groupId: string) => void;
  onGroupContextMenu: (e: React.MouseEvent, group: TabGroupItem) => void;
  onCreateGroup: () => void;
  onOpenManager: () => void;
  onSwitchToTopTabs: () => void;
}

export const VerticalTabRail: React.FC<Props> = ({
  tabs,
  tabGroups,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onTabContextMenu,
  onToggleGroupCollapse,
  onGroupContextMenu,
  onCreateGroup,
  onOpenManager,
  onSwitchToTopTabs,
}) => {
  const { t } = useI18n();
  const ungrouped = tabs.filter(
    (t) => !t.groupId || !tabGroups.some((g) => g.id === t.groupId)
  );

  const renderItem = (tab: WorkspaceTab, indented = false) => {
    const isActive = activeTabId === tab.id;
    const paneCount = tab.paneRoot ? countPaneLeaves(tab.paneRoot) : 1;
    return (
      <div
        key={tab.id}
        onClick={() => onSelectTab(tab.id)}
        onContextMenu={(e) => {
          e.preventDefault();
          onTabContextMenu(e, tab);
        }}
        className={`group flex cursor-pointer items-center justify-between gap-1.5 rounded-md py-1.5 pr-1.5 text-xs transition ${
          indented ? "pl-5" : "pl-2"
        } ${
          isActive
            ? "bg-sky-100 font-medium text-sky-800 dark:bg-sky-900/50 dark:text-sky-200"
            : "text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
        }`}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          {tab.kind === "terminal" && (
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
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
          <span className="truncate">{tab.kind === "start" ? t("app.startTabTitle") : tab.title}</span>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {paneCount > 1 && (
            <span className="rounded bg-sky-200/70 px-1 text-[10px] font-medium text-sky-800 dark:bg-sky-900 dark:text-sky-300">
              {t("titleBar.panesCount", { count: paneCount })}
            </span>
          )}
          {tab.kind !== "start" && (
            <button
              title={t("verticalTabs.closeTab")}
              onClick={(e) => {
                e.stopPropagation();
                onCloseTab(tab);
              }}
              className="rounded p-0.5 opacity-0 transition hover:bg-slate-300/70 group-hover:opacity-100 dark:hover:bg-slate-700"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <aside className="flex h-full w-full flex-col border-r border-slate-200 bg-slate-50/90 text-xs dark:border-slate-700 dark:bg-slate-900">
      <div className="flex items-center justify-between border-b border-slate-200 px-2.5 py-2 dark:border-slate-700">
        <span className="font-semibold text-slate-600 dark:text-slate-300">
          {t("verticalTabs.title", { count: tabs.length })}
        </span>
        <div className="flex items-center gap-0.5">
          <button
            title={t("verticalTabs.createGroup")}
            onClick={onCreateGroup}
            className="rounded p-1 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
          <button
            title={t("verticalTabs.newConnection")}
            onClick={onOpenManager}
            className="rounded p-1 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            title={t("verticalTabs.switchToTopTabs")}
            onClick={onSwitchToTopTabs}
            className="rounded p-1 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
          >
            <PanelTop className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-1 overflow-y-auto p-1.5">
        {ungrouped.map((t) => renderItem(t, false))}

        {tabGroups.map((group) => {
          const members = tabs.filter((t) => t.groupId === group.id);
          return (
            <div key={group.id} className="pt-1">
              <button
                onClick={() => onToggleGroupCollapse(group.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  onGroupContextMenu(e, group);
                }}
                className="flex w-full items-center justify-between rounded px-1.5 py-1 text-left text-[11px] font-semibold hover:bg-slate-200/70 dark:hover:bg-slate-800"
              >
                <span className="flex min-w-0 items-center gap-1">
                  {group.collapsed ? (
                    <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" />
                  )}
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: group.color }}
                  />
                  <span className="truncate" style={{ color: group.color }}>
                    {group.name}
                  </span>
                </span>
                <span className="font-mono text-[10px] text-slate-400">
                  {members.length}
                </span>
              </button>
              {!group.collapsed && (
                <div className="mt-0.5 space-y-0.5">
                  {members.length === 0 ? (
                    <div className="py-1 pl-6 text-[10px] text-slate-400">
                      {t("verticalTabs.emptyGroupHint")}
                    </div>
                  ) : (
                    members.map((t) => renderItem(t, true))
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="border-t border-slate-200 px-2.5 py-1.5 text-[10px] text-slate-400 dark:border-slate-700">
        {t("verticalTabs.footerHint")}
      </div>
    </aside>
  );
};
