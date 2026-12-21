import React, { useEffect, useRef } from "react";
import {
  Columns2,
  Rows2,
  FolderPlus,
  PanelLeft,
  PanelTop,
  X,
  ArrowRightToLine,
  ArrowDownToLine,
  Unlink,
  Server,
} from "lucide-react";
import type {
  ConnectionProfile,
  SplitDirection,
  TabBarPosition,
  TabGroupItem,
  WorkspaceTab,
} from "../../types";

export const TAB_GROUP_COLORS = [
  "#0284c7",
  "#059669",
  "#d97706",
  "#7c3aed",
  "#e11d48",
  "#0891b2",
];

interface Props {
  x: number;
  y: number;
  tab: WorkspaceTab;
  activeTab: WorkspaceTab;
  allTabs: WorkspaceTab[];
  tabGroups: TabGroupItem[];
  connections: ConnectionProfile[];
  tabBarPosition: TabBarPosition;
  onCloseMenu: () => void;
  onSplitDuplicate: (tabId: string, direction: SplitDirection) => void;
  onSplitWithConnection: (
    tabId: string,
    profile: ConnectionProfile,
    direction: SplitDirection
  ) => void;
  onMergeTabIntoTarget: (
    sourceTabId: string,
    targetTabId: string,
    direction: SplitDirection
  ) => void;
  onAssignGroup: (tabId: string, groupId: string | null) => void;
  onCreateGroupForTab: (tabId: string) => void;
  onToggleTabBarPosition: () => void;
  onCloseTab: (tab: WorkspaceTab) => void;
  onCloseOtherTabs: (keepTabId: string) => void;
}

export const TabContextMenu: React.FC<Props> = ({
  x,
  y,
  tab,
  activeTab,
  allTabs,
  tabGroups,
  connections,
  tabBarPosition,
  onCloseMenu,
  onSplitDuplicate,
  onSplitWithConnection,
  onMergeTabIntoTarget,
  onAssignGroup,
  onCreateGroupForTab,
  onToggleTabBarPosition,
  onCloseTab,
  onCloseOtherTabs,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onCloseMenu();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseMenu();
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [onCloseMenu]);

  const clampedX = Math.min(x, Math.max(8, window.innerWidth - 260));
  const clampedY = Math.min(y, Math.max(8, window.innerHeight - 380));

  const isTerminal = tab.kind === "terminal";
  const otherTerminalTabs = allTabs.filter(
    (t) => t.kind === "terminal" && t.id !== tab.id
  );
  const canMergeIntoActive =
    isTerminal && activeTab.kind === "terminal" && activeTab.id !== tab.id;

  return (
    <div
      ref={menuRef}
      style={{ top: clampedY, left: clampedX }}
      className="fixed z-[120] max-h-[82vh] w-64 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 text-xs text-slate-700 shadow-2xl dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
      onContextMenu={(e) => e.preventDefault()}
    >
      {isTerminal && (
        <>
          <div className="px-3 py-1 text-[10px] font-semibold text-slate-400">
            终端分屏
          </div>
          <button
            onClick={() => {
              onSplitDuplicate(tab.id, "horizontal");
              onCloseMenu();
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-sky-50 dark:hover:bg-slate-700"
          >
            <Columns2 className="h-3.5 w-3.5 text-sky-600" />
            向右分屏（新建同主机连接）
          </button>
          <button
            onClick={() => {
              onSplitDuplicate(tab.id, "vertical");
              onCloseMenu();
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-sky-50 dark:hover:bg-slate-700"
          >
            <Rows2 className="h-3.5 w-3.5 text-sky-600" />
            向下分屏（新建同主机连接）
          </button>

          {canMergeIntoActive && (
            <>
              <div className="my-1 border-t border-slate-100 dark:border-slate-700" />
              <div className="px-3 py-1 text-[10px] font-semibold text-slate-400">
                并入当前活动标签页 ({activeTab.title})
              </div>
              <button
                onClick={() => {
                  onMergeTabIntoTarget(tab.id, activeTab.id, "horizontal");
                  onCloseMenu();
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-sky-50 dark:hover:bg-slate-700"
              >
                <ArrowRightToLine className="h-3.5 w-3.5 text-emerald-600" />
                并入当前标签页（向右分屏）
              </button>
              <button
                onClick={() => {
                  onMergeTabIntoTarget(tab.id, activeTab.id, "vertical");
                  onCloseMenu();
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-sky-50 dark:hover:bg-slate-700"
              >
                <ArrowDownToLine className="h-3.5 w-3.5 text-emerald-600" />
                并入当前标签页（向下分屏）
              </button>
            </>
          )}

          {otherTerminalTabs.length > 0 && (
            <>
              <div className="my-1 border-t border-slate-100 dark:border-slate-700" />
              <div className="px-3 py-1 text-[10px] font-semibold text-slate-400">
                将其他标签页并入此分屏
              </div>
              <div className="max-h-28 overflow-y-auto px-1">
                {otherTerminalTabs.map((other) => (
                  <div
                    key={other.id}
                    className="flex items-center justify-between gap-1 rounded px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-700/70"
                  >
                    <span className="truncate text-[11px]">{other.title}</span>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        title="向右并入此标签页"
                        onClick={() => {
                          onMergeTabIntoTarget(other.id, tab.id, "horizontal");
                          onCloseMenu();
                        }}
                        className="rounded border border-slate-300 px-1 py-0.5 text-[10px] hover:border-sky-500 hover:text-sky-600 dark:border-slate-600"
                      >
                        右
                      </button>
                      <button
                        title="向下并入此标签页"
                        onClick={() => {
                          onMergeTabIntoTarget(other.id, tab.id, "vertical");
                          onCloseMenu();
                        }}
                        className="rounded border border-slate-300 px-1 py-0.5 text-[10px] hover:border-sky-500 hover:text-sky-600 dark:border-slate-600"
                      >
                        下
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {connections.length > 0 && (
            <>
              <div className="my-1 border-t border-slate-100 dark:border-slate-700" />
              <div className="px-3 py-1 text-[10px] font-semibold text-slate-400">
                从已存主机新建分屏
              </div>
              <div className="max-h-28 overflow-y-auto px-1">
                {connections.slice(0, 12).map((conn) => (
                  <div
                    key={conn.id}
                    className="flex items-center justify-between gap-1 rounded px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-700/70"
                  >
                    <span className="flex min-w-0 items-center gap-1 text-[11px]">
                      <Server className="h-3 w-3 shrink-0 text-slate-400" />
                      <span className="truncate">{conn.name || conn.host}</span>
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        title="向右分屏打开"
                        onClick={() => {
                          onSplitWithConnection(tab.id, conn, "horizontal");
                          onCloseMenu();
                        }}
                        className="rounded border border-slate-300 px-1 py-0.5 text-[10px] hover:border-sky-500 hover:text-sky-600 dark:border-slate-600"
                      >
                        右
                      </button>
                      <button
                        title="向下分屏打开"
                        onClick={() => {
                          onSplitWithConnection(tab.id, conn, "vertical");
                          onCloseMenu();
                        }}
                        className="rounded border border-slate-300 px-1 py-0.5 text-[10px] hover:border-sky-500 hover:text-sky-600 dark:border-slate-600"
                      >
                        下
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
          <div className="my-1 border-t border-slate-100 dark:border-slate-700" />
        </>
      )}

      {/* Tab groups */}
      {tab.kind !== "start" && (
        <>
          <div className="px-3 py-1 text-[10px] font-semibold text-slate-400">
            标签分组
          </div>
          {tabGroups.map((g) => (
            <button
              key={g.id}
              onClick={() => {
                onAssignGroup(tab.id, g.id);
                onCloseMenu();
              }}
              className="flex w-full items-center justify-between px-3 py-1 text-left hover:bg-sky-50 dark:hover:bg-slate-700"
            >
              <span className="flex items-center gap-2 truncate">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: g.color }}
                />
                <span className="truncate">{g.name}</span>
              </span>
              {tab.groupId === g.id && (
                <span className="text-[10px] text-sky-600">当前</span>
              )}
            </button>
          ))}
          <button
            onClick={() => {
              onCloseMenu();
              onCreateGroupForTab(tab.id);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-sky-50 dark:hover:bg-slate-700"
          >
            <FolderPlus className="h-3.5 w-3.5 text-amber-500" />
            新建分组并归入...
          </button>
          {tab.groupId && (
            <button
              onClick={() => {
                onAssignGroup(tab.id, null);
                onCloseMenu();
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-sky-50 dark:hover:bg-slate-700"
            >
              <Unlink className="h-3.5 w-3.5 text-slate-400" />
              移出分组
            </button>
          )}
          <div className="my-1 border-t border-slate-100 dark:border-slate-700" />
        </>
      )}

      {/* Layout & Close */}
      <button
        onClick={() => {
          onToggleTabBarPosition();
          onCloseMenu();
        }}
        className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-sky-50 dark:hover:bg-slate-700"
      >
        {tabBarPosition === "top" ? (
          <>
            <PanelLeft className="h-3.5 w-3.5 text-slate-500" />
            切换为左侧垂直标签栏
          </>
        ) : (
          <>
            <PanelTop className="h-3.5 w-3.5 text-slate-500" />
            切换为顶部水平标签栏
          </>
        )}
      </button>
      {tab.kind !== "start" && (
        <button
          onClick={() => {
            onCloseTab(tab);
            onCloseMenu();
          }}
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
        >
          <X className="h-3.5 w-3.5" />
          关闭标签页
        </button>
      )}
      {allTabs.filter((t) => t.kind !== "start" && t.id !== tab.id).length > 0 && (
        <button
          onClick={() => {
            onCloseOtherTabs(tab.id);
            onCloseMenu();
          }}
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
        >
          <X className="h-3.5 w-3.5" />
          关闭其他标签页
        </button>
      )}
    </div>
  );
};
