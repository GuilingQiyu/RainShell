import React, { useCallback, useEffect, useRef, useState } from "react";
import type {
  PaneNode,
  SplitDirection,
  TerminalAppearanceConfig,
  TerminalSessionMeta,
} from "../../types";
import { CommandInputBar } from "./CommandInputBar";
import { TerminalPane } from "./TerminalPane";
import {
  extractSingleLineSelection,
  getTerminalController,
} from "./terminalRegistry";
import { countPaneLeaves } from "./terminalUtils";
import { useI18n } from "../../i18n";

interface Props {
  paneRoot: PaneNode;
  focusedSessionId: string;
  sessionsById: Record<string, TerminalSessionMeta>;
  tabActive: boolean;
  fontSize: number;
  fontFamily: string;
  appearance?: TerminalAppearanceConfig;
  wallpaperDataUrl?: string | null;
  showCommandBar: boolean;
  followTerminalCwd: boolean;
  onFocusSession: (sessionId: string) => void;
  onUpdateRatio: (splitId: string, ratio: number) => void;
  onSplitPane: (targetSessionId: string, direction: SplitDirection) => void;
  onDetachPane: (sessionId: string) => void;
  onClosePane: (sessionId: string) => void;
  onBroadcastCommand: (cmd: string) => void;
  onTerminalCwdChange: (sessionId: string, path: string) => void;
  onSessionClosed: (sessionId: string) => void;
  onReconnect: (sessionId: string) => void;
}

export const SplitTerminalWorkspace: React.FC<Props> = ({
  paneRoot,
  focusedSessionId,
  sessionsById,
  tabActive,
  fontSize,
  fontFamily,
  appearance,
  wallpaperDataUrl,
  showCommandBar,
  followTerminalCwd,
  onFocusSession,
  onUpdateRatio,
  onSplitPane,
  onDetachPane,
  onClosePane,
  onBroadcastCommand,
  onTerminalCwdChange,
  onSessionClosed,
  onReconnect,
}) => {
  const { t } = useI18n();
  const [searchState, setSearchState] = useState<{
    sessionId: string;
    seed?: { text: string; seq: number };
  } | null>(null);
  const seedSeqRef = useRef(0);
  const totalPanes = countPaneLeaves(paneRoot);
  const focusedSession = sessionsById[focusedSessionId];

  const openSearchForSession = useCallback((sessionId: string, seedText?: string) => {
    const trimmed = seedText?.trim();
    if (trimmed) {
      seedSeqRef.current += 1;
      setSearchState({
        sessionId,
        seed: { text: trimmed, seq: seedSeqRef.current },
      });
    } else {
      setSearchState({ sessionId });
    }
  }, []);

  useEffect(() => {
    if (!tabActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        const term = getTerminalController(focusedSessionId)?.term;
        openSearchForSession(
          focusedSessionId,
          term ? extractSingleLineSelection(term) : undefined
        );
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tabActive, focusedSessionId, openSearchForSession]);

  const startSplitDrag = (
    e: React.MouseEvent,
    splitId: string,
    direction: SplitDirection
  ) => {
    e.preventDefault();
    const container = (e.currentTarget as HTMLElement).parentElement;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const prevSelect = document.body.style.userSelect;
    document.body.style.userSelect = "none";

    const onMove = (ev: MouseEvent) => {
      if (direction === "horizontal") {
        const nextRatio = (ev.clientX - rect.left) / Math.max(1, rect.width);
        onUpdateRatio(splitId, nextRatio);
      } else {
        const nextRatio = (ev.clientY - rect.top) / Math.max(1, rect.height);
        onUpdateRatio(splitId, nextRatio);
      }
    };

    const onUp = () => {
      document.body.style.userSelect = prevSelect;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const renderNode = (node: PaneNode): React.ReactNode => {
    if (node.type === "leaf") {
      const session = sessionsById[node.sessionId];
      if (!session) return null;
      return (
        <TerminalPane
          session={session}
          tabActive={tabActive}
          isFocused={focusedSessionId === node.sessionId}
          isSplit={totalPanes > 1}
          searchOpen={searchState?.sessionId === node.sessionId}
          searchSeed={
            searchState?.sessionId === node.sessionId ? searchState.seed ?? null : null
          }
          showCommandBar={showCommandBar}
          fontSize={fontSize}
          fontFamily={fontFamily}
          appearance={appearance}
          wallpaperDataUrl={wallpaperDataUrl}
          followTerminalCwd={followTerminalCwd}
          onFocus={() => onFocusSession(node.sessionId)}
          onOpenSearch={(seedText) => openSearchForSession(node.sessionId, seedText)}
          onCloseSearch={() => setSearchState(null)}
          onTerminalCwdChange={(path) => onTerminalCwdChange(node.sessionId, path)}
          onSessionClosed={() => onSessionClosed(node.sessionId)}
          onReconnect={() => onReconnect(node.sessionId)}
          onSplitPane={(dir) => onSplitPane(node.sessionId, dir)}
          onDetachPane={() => onDetachPane(node.sessionId)}
          onClosePane={() => onClosePane(node.sessionId)}
        />
      );
    }

    const isHorizontal = node.direction === "horizontal";
    const firstPct = `${(node.ratio * 100).toFixed(2)}%`;
    const secondPct = `${((1 - node.ratio) * 100).toFixed(2)}%`;

    return (
      <div
        className={`flex h-full w-full min-h-0 min-w-0 ${
          isHorizontal ? "flex-row" : "flex-col"
        }`}
      >
        <div
          style={isHorizontal ? { width: firstPct } : { height: firstPct }}
          className="min-h-0 min-w-0 overflow-hidden"
        >
          {renderNode(node.first)}
        </div>
        <div
          onMouseDown={(e) => startSplitDrag(e, node.id, node.direction)}
          className={`shrink-0 bg-slate-700/80 transition hover:bg-sky-500 ${
            isHorizontal ? "w-1 cursor-col-resize" : "h-1 cursor-row-resize"
          }`}
          title={t("terminal.dragSplitTooltip")}
        />
        <div
          style={isHorizontal ? { width: secondPct } : { height: secondPct }}
          className="min-h-0 min-w-0 overflow-hidden"
        >
          {renderNode(node.second)}
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full w-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-hidden">{renderNode(paneRoot)}</div>
      {showCommandBar && focusedSession && (
        <CommandInputBar
          sessionId={focusedSession.sessionId}
          status={focusedSession.status}
          followTerminalCwd={followTerminalCwd}
          onBroadcastCommand={onBroadcastCommand}
          onTerminalCwdChange={onTerminalCwdChange}
          onOpenTerminalSearch={() => {
            const term = getTerminalController(focusedSession.sessionId)?.term;
            openSearchForSession(
              focusedSession.sessionId,
              term ? extractSingleLineSelection(term) : undefined
            );
          }}
        />
      )}
    </div>
  );
};
