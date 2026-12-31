import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  Columns2,
  Rows2,
  ExternalLink,
  X,
} from "lucide-react";
import type {
  SplitDirection,
  TerminalAppearanceConfig,
  TerminalSessionMeta,
} from "../../types";
import {
  copyTextToClipboard,
  readTextFromClipboard,
} from "../../services/tauriApi";
import {
  DEFAULT_TERMINAL_APPEARANCE,
  resolveTerminalEffectiveBg,
  resolveTerminalEffectivePalette,
} from "../../themes/presets";
import {
  acquireTerminalController,
  ensureTerminalOpened,
  extractSingleLineSelection,
  fitAndResizeTerminal,
  getTerminalController,
  updateTerminalControllerOptions,
} from "./terminalRegistry";
import { TerminalContextMenu } from "./TerminalContextMenu";
import { TerminalSearchBar } from "./TerminalSearchBar";
import { hexToRgba } from "./terminalUtils";
import { useI18n } from "../../i18n";

interface Props {
  session: TerminalSessionMeta;
  tabActive: boolean;
  isFocused: boolean;
  isSplit: boolean;
  searchOpen: boolean;
  searchSeed?: { text: string; seq: number } | null;
  showCommandBar: boolean;
  fontSize: number;
  fontFamily: string;
  appearance?: TerminalAppearanceConfig;
  wallpaperDataUrl?: string | null;
  followTerminalCwd: boolean;
  onFocus: () => void;
  onOpenSearch: (seedText?: string) => void;
  onCloseSearch: () => void;
  onTerminalCwdChange: (path: string) => void;
  onSessionClosed: () => void;
  onReconnect: () => void;
  onSplitPane: (direction: SplitDirection) => void;
  onDetachPane: () => void;
  onClosePane: () => void;
}

export const TerminalPane: React.FC<Props> = ({
  session,
  tabActive,
  isFocused,
  isSplit,
  searchOpen,
  searchSeed = null,
  showCommandBar,
  fontSize,
  fontFamily,
  appearance = DEFAULT_TERMINAL_APPEARANCE,
  wallpaperDataUrl = null,
  followTerminalCwd,
  onFocus,
  onOpenSearch,
  onCloseSearch,
  onTerminalCwdChange,
  onSessionClosed,
  onReconnect,
  onSplitPane,
  onDetachPane,
  onClosePane,
}) => {
  const { t } = useI18n();
  const slotRef = useRef<HTMLDivElement>(null);
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    selectedText: string;
  } | null>(null);
  const effectiveBg = useMemo(() => resolveTerminalEffectiveBg(appearance), [appearance]);
  const effectivePalette = useMemo(
    () => resolveTerminalEffectivePalette(appearance),
    [appearance]
  );
  const hasWallpaper = appearance.backgroundMode === "wallpaper" && Boolean(wallpaperDataUrl);

  const xtermTheme = useMemo(
    () => ({
      background: hasWallpaper ? "rgba(0,0,0,0)" : effectiveBg,
      foreground: effectivePalette.foreground,
      cursor: effectivePalette.cursor,
      cursorAccent: effectiveBg,
      selectionBackground: effectivePalette.selectionBackground,
      black: effectivePalette.black,
      red: effectivePalette.red,
      green: effectivePalette.green,
      yellow: effectivePalette.yellow,
      blue: effectivePalette.blue,
      magenta: effectivePalette.magenta,
      cyan: effectivePalette.cyan,
      white: effectivePalette.white,
      brightBlack: effectivePalette.brightBlack,
      brightRed: effectivePalette.brightRed,
      brightGreen: effectivePalette.brightGreen,
      brightYellow: effectivePalette.brightYellow,
      brightBlue: effectivePalette.brightBlue,
      brightMagenta: effectivePalette.brightMagenta,
      brightCyan: effectivePalette.brightCyan,
      brightWhite: effectivePalette.brightWhite,
    }),
    [hasWallpaper, effectiveBg, effectivePalette]
  );

  // Attach persistent xterm DOM element (reparenting preserves scrollback & live SSH session!)
  useEffect(() => {
    const slotEl = slotRef.current;
    if (!slotEl) return;

    const controller = acquireTerminalController(session.sessionId, {
      fontSize,
      fontFamily,
      theme: xtermTheme,
      backspaceSequence: session.profile?.advanced.backspaceSequence ?? "del",
      deleteSequence: session.profile?.advanced.deleteSequence ?? "vt220",
      followTerminalCwd,
      onTerminalCwdChange,
      onSessionClosed,
      onRequestSearch: onOpenSearch,
    });

    if (controller.hostElement.parentElement !== slotEl) {
      slotEl.appendChild(controller.hostElement);
    }
    ensureTerminalOpened(session.sessionId);

    const syncSize = () => fitAndResizeTerminal(session.sessionId);
    const rafId = requestAnimationFrame(syncSize);
    const observer = new ResizeObserver(syncSize);
    observer.observe(slotEl);
    window.addEventListener("resize", syncSize);

    const timer = setTimeout(syncSize, 25);
    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(timer);
      observer.disconnect();
      window.removeEventListener("resize", syncSize);
      if (controller.hostElement.parentElement === slotEl) {
        slotEl.removeChild(controller.hostElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.sessionId]);

  useEffect(() => {
    updateTerminalControllerOptions(session.sessionId, {
      fontSize,
      fontFamily,
      theme: xtermTheme,
      backspaceSequence: session.profile?.advanced.backspaceSequence ?? "del",
      deleteSequence: session.profile?.advanced.deleteSequence ?? "vt220",
      followTerminalCwd,
      onTerminalCwdChange,
      onSessionClosed,
      onRequestSearch: onOpenSearch,
    });
    if (tabActive) {
      fitAndResizeTerminal(session.sessionId);
    }
  }, [
    session.sessionId,
    session.profile?.advanced.backspaceSequence,
    session.profile?.advanced.deleteSequence,
    fontSize,
    fontFamily,
    xtermTheme,
    followTerminalCwd,
    onTerminalCwdChange,
    onSessionClosed,
    onOpenSearch,
    tabActive,
  ]);

  useEffect(() => {
    if (tabActive && isFocused && session.status === "connected") {
      const timer = setTimeout(() => {
        fitAndResizeTerminal(session.sessionId);
        if (!searchOpen) {
          getTerminalController(session.sessionId)?.term.focus();
        }
      }, 35);
      return () => clearTimeout(timer);
    }
  }, [tabActive, isFocused, session.status, session.sessionId, searchOpen]);

  const bgFitStyle: React.CSSProperties =
    appearance.wallpaperFit === "repeat"
      ? { backgroundRepeat: "repeat", backgroundSize: "auto" }
      : appearance.wallpaperFit === "fill"
        ? { backgroundRepeat: "no-repeat", backgroundSize: "100% 100%" }
        : { backgroundRepeat: "no-repeat", backgroundSize: appearance.wallpaperFit };

  const activeTerm = getTerminalController(session.sessionId)?.term ?? null;

  return (
    <div
      onMouseDown={onFocus}
      className={`group relative flex h-full w-full min-h-0 min-w-0 flex-col overflow-hidden ${
        isSplit
          ? isFocused
            ? "ring-1 ring-inset ring-sky-500/80"
            : "ring-1 ring-inset ring-slate-700/70"
          : ""
      }`}
      style={{ backgroundColor: effectiveBg }}
    >
      {/* Compact pane header shown when tab contains split panes */}
      {isSplit && (
        <div className="flex h-6 shrink-0 items-center justify-between border-b border-slate-700/80 bg-slate-900/90 px-2 text-[11px] text-slate-300">
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                session.status === "connected"
                  ? "bg-emerald-500"
                  : session.status === "connecting"
                    ? "animate-pulse bg-amber-400"
                    : session.status === "error"
                      ? "bg-rose-500"
                      : "bg-slate-400"
              }`}
            />
            <span className="truncate font-medium">
              {session.title || session.host}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              title={t("terminal.searchPaneTooltip")}
              onClick={(e) => {
                e.stopPropagation();
                onFocus();
                if (searchOpen) onCloseSearch();
                else onOpenSearch();
              }}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
            >
              <Search className="h-3 w-3" />
            </button>
            <button
              title={t("terminal.splitRightTooltip")}
              onClick={(e) => {
                e.stopPropagation();
                onSplitPane("horizontal");
              }}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
            >
              <Columns2 className="h-3 w-3" />
            </button>
            <button
              title={t("terminal.splitDownTooltip")}
              onClick={(e) => {
                e.stopPropagation();
                onSplitPane("vertical");
              }}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
            >
              <Rows2 className="h-3 w-3" />
            </button>
            <button
              title={t("terminal.detachPaneTooltip")}
              onClick={(e) => {
                e.stopPropagation();
                onDetachPane();
              }}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
            >
              <ExternalLink className="h-3 w-3" />
            </button>
            <button
              title={t("terminal.closePaneTooltip")}
              onClick={(e) => {
                e.stopPropagation();
                onClosePane();
              }}
              className="rounded p-0.5 text-slate-400 hover:bg-rose-600 hover:text-white"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}

      {(session.status === "disconnected" || session.status === "error") && (
        <div className="flex shrink-0 items-center justify-between border-b border-slate-700 bg-slate-800/90 px-3 py-1.5 text-xs text-slate-200">
          <span className={session.status === "error" ? "text-rose-400" : "text-amber-300"}>
            {session.status === "error"
              ? t("terminal.connectFailed", { msg: session.errorMessage || t("common.unknownError") })
              : t("terminal.sessionDisconnected")}
          </span>
          <button
            onClick={() => {
              activeTerm?.writeln(`\r\n\x1b[36m[RainShell]\x1b[0m ${t("terminal.reconnectingMsg")}`);
              onReconnect();
            }}
            className="rounded bg-sky-600 px-2.5 py-0.5 text-xs font-medium text-white hover:bg-sky-700"
          >
            {t("terminal.reconnectBtn")}
          </button>
        </div>
      )}

      <div
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onFocus();
          const term = getTerminalController(session.sessionId)?.term;
          setCtxMenu({
            x: e.clientX,
            y: e.clientY,
            selectedText: term?.getSelection() ?? "",
          });
        }}
        className={`relative min-h-0 flex-1 overflow-hidden ${hasWallpaper ? "xterm-transparent" : ""}`}
        style={{ backgroundColor: effectiveBg }}
      >
        {hasWallpaper && wallpaperDataUrl && (
          <>
            <div
              className="pointer-events-none absolute inset-0 bg-center"
              style={{
                backgroundImage: `url("${wallpaperDataUrl}")`,
                filter:
                  appearance.wallpaperBlurPx > 0
                    ? `blur(${appearance.wallpaperBlurPx}px)`
                    : undefined,
                transform: appearance.wallpaperBlurPx > 0 ? "scale(1.04)" : undefined,
                ...bgFitStyle,
              }}
            />
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                backgroundColor: hexToRgba(
                  appearance.wallpaperOverlayColor || "#0f172a",
                  Math.min(0.95, Math.max(0, appearance.wallpaperOverlayOpacity ?? 0.45))
                ),
              }}
            />
          </>
        )}

        {!isSplit && !showCommandBar && !searchOpen && (
          <button
            title={t("terminal.searchTerminalTooltip")}
            onClick={(e) => {
              e.stopPropagation();
              onOpenSearch();
            }}
            className="absolute right-2.5 top-2 z-20 rounded border border-slate-600/80 bg-slate-900/80 p-1 text-slate-300 opacity-0 shadow transition hover:bg-slate-800 hover:text-white group-hover:opacity-100"
          >
            <Search className="h-3.5 w-3.5" />
          </button>
        )}

        <TerminalSearchBar
          open={searchOpen}
          term={activeTerm}
          seedQuery={searchSeed}
          onClose={onCloseSearch}
        />
        <div ref={slotRef} className="relative z-10 h-full w-full p-1" />
      </div>

      {ctxMenu && (
        <TerminalContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          selectedText={ctxMenu.selectedText}
          status={session.status}
          isSplit={isSplit}
          onClose={() => setCtxMenu(null)}
          onCopy={() => {
            if (ctxMenu.selectedText) {
              copyTextToClipboard(ctxMenu.selectedText).catch(() => {});
            }
          }}
          onPaste={() => {
            const term = getTerminalController(session.sessionId)?.term;
            if (!term) return;
            readTextFromClipboard()
              .then((text) => {
                if (text) term.paste(text);
                term.focus();
              })
              .catch(() => {});
          }}
          onSelectAll={() => {
            const term = getTerminalController(session.sessionId)?.term;
            term?.selectAll();
            term?.focus();
          }}
          onSearchSelection={(text) => {
            onFocus();
            onOpenSearch(text);
          }}
          onOpenSearch={() => {
            const term = getTerminalController(session.sessionId)?.term;
            onFocus();
            onOpenSearch(term ? extractSingleLineSelection(term) : undefined);
          }}
          onSplitHorizontal={() => onSplitPane("horizontal")}
          onSplitVertical={() => onSplitPane("vertical")}
          onDetachPane={onDetachPane}
          onClosePane={onClosePane}
          onClearScrollback={() => {
            const term = getTerminalController(session.sessionId)?.term;
            term?.clear();
            term?.focus();
          }}
          onResetTerminal={() => {
            const term = getTerminalController(session.sessionId)?.term;
            term?.reset();
            term?.focus();
          }}
          onReconnect={() => {
            const term = getTerminalController(session.sessionId)?.term;
            term?.writeln(`\r\n\x1b[36m[RainShell]\x1b[0m ${t("terminal.reconnectingMsg")}`);
            onReconnect();
          }}
        />
      )}
    </div>
  );
};
