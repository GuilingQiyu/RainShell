import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import "@xterm/xterm/css/xterm.css";
import { Send, History, Radio, RefreshCw, Search, ChevronUp, ChevronDown, X } from "lucide-react";
import type { TerminalAppearanceConfig } from "../types";
import { api, isTauriEnv } from "../services/tauriApi";
import {
  DEFAULT_TERMINAL_APPEARANCE,
  resolveTerminalEffectiveBg,
  resolveTerminalEffectivePalette,
} from "../themes/presets";

interface Props {
  sessionId: string;
  active: boolean;
  status?: "connecting" | "connected" | "disconnected" | "error";
  errorMessage?: string;
  fontSize?: number;
  fontFamily?: string;
  appearance?: TerminalAppearanceConfig;
  wallpaperDataUrl?: string | null;
  showCommandBar?: boolean;
  followTerminalCwd?: boolean;
  backspaceSequence?: "del" | "bs";
  deleteSequence?: "vt220" | "del";
  onBroadcastCommand: (cmd: string) => void;
  onTerminalCwdChange?: (path: string) => void;
  onSessionClosed?: () => void;
  onReconnect?: () => void;
}

function parseOsc7Path(data: string): string | null {
  // Format: file://hostname/path/to/dir
  const match = data.match(/^file:\/\/[^/]*(\/.*)$/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function parseOscTitlePath(data: string): string | null {
  // Format: "user@host: /path/to/dir" or "user@host:~/dir"
  const m = data.trim().match(/^[^@\s]+@[^:\s]+:\s*(~(?:\/.*)?|\/.*)$/);
  return m ? m[1].trim() : null;
}

function extractCdTargetFromCommandLine(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  // Strip common shell prompt prefix ending in "$ ", "# ", "% ", "> "
  const promptSplit = trimmed.match(/^(?:.*?[$#%>]\s+)(.*)$/);
  const cmdPart = promptSplit ? promptSplit[1].trim() : trimmed;
  // Handle chained commands like "cd /var/log && ls"
  const segments = cmdPart.split(/&&|;/);
  let lastCdTarget: string | null = null;
  for (const seg of segments) {
    const s = seg.trim();
    if (s === "cd") {
      lastCdTarget = "~";
      continue;
    }
    const m = s.match(/^cd\s+(?:"([^"]+)"|'([^']+)'|(\S+))$/);
    if (m) {
      lastCdTarget = (m[1] ?? m[2] ?? m[3] ?? "").trim() || "~";
    }
  }
  return lastCdTarget;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `rgba(15, 23, 42, ${alpha})`;
}

export const TerminalTab: React.FC<Props> = ({
  sessionId,
  active,
  status = "connecting",
  errorMessage,
  fontSize = 14,
  fontFamily = "'JetBrains Mono', 'Cascadia Mono', 'SF Mono', 'Menlo', 'Consolas', 'Noto Sans Mono', monospace",
  appearance = DEFAULT_TERMINAL_APPEARANCE,
  wallpaperDataUrl = null,
  showCommandBar = true,
  followTerminalCwd = true,
  backspaceSequence = "del",
  deleteSequence = "vt220",
  onBroadcastCommand,
  onTerminalCwdChange,
  onSessionClosed,
  onReconnect,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const backspaceRef = useRef(backspaceSequence);
  const deleteRef = useRef(deleteSequence);
  const onSessionClosedRef = useRef(onSessionClosed);
  const onCwdChangeRef = useRef(onTerminalCwdChange);
  const followCwdRef = useRef(followTerminalCwd);
  const oscUpdatedAtRef = useRef<number>(0);

  backspaceRef.current = backspaceSequence;
  deleteRef.current = deleteSequence;
  onSessionClosedRef.current = onSessionClosed;
  onCwdChangeRef.current = onTerminalCwdChange;
  followCwdRef.current = followTerminalCwd;

  const [cmdInput, setCmdInput] = useState("");
  const [remoteHistory, setRemoteHistory] = useState<string[]>([]);
  const [historySources, setHistorySources] = useState<string[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState("");
  const [historyNavIdx, setHistoryNavIdx] = useState(-1);
  const [showHistory, setShowHistory] = useState(false);
  const [broadcastMode, setBroadcastMode] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchMatches, setSearchMatches] = useState<{ row: number; col: number; len: number }[]>([]);
  const [searchIdx, setSearchIdx] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const runBufferSearch = useCallback((query: string, jumpToIdx?: number) => {
    const term = termRef.current;
    const trimmed = query.trim();
    if (!term || !trimmed) {
      setSearchMatches([]);
      setSearchIdx(0);
      term?.clearSelection();
      return;
    }
    const needle = trimmed.toLowerCase();
    const buf = term.buffer.active;
    const hits: { row: number; col: number; len: number }[] = [];
    for (let row = 0; row < buf.length; row++) {
      const line = buf.getLine(row)?.translateToString(true);
      if (!line) continue;
      const lower = line.toLowerCase();
      let from = 0;
      while (from < lower.length) {
        const pos = lower.indexOf(needle, from);
        if (pos === -1) break;
        hits.push({ row, col: pos, len: trimmed.length });
        from = pos + Math.max(1, trimmed.length);
      }
    }
    setSearchMatches(hits);
    if (hits.length > 0) {
      const idx =
        jumpToIdx !== undefined
          ? ((jumpToIdx % hits.length) + hits.length) % hits.length
          : hits.length - 1;
      setSearchIdx(idx);
      const hit = hits[idx];
      term.scrollToLine(Math.max(0, hit.row - 4));
      term.select(hit.col, hit.row, hit.len);
    } else {
      setSearchIdx(0);
      term.clearSelection();
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setSearchOpen(true);
        setTimeout(() => searchInputRef.current?.focus(), 20);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active]);

  const cmdInputRef = useRef<HTMLInputElement>(null);
  const historyContainerRef = useRef<HTMLDivElement>(null);
  const historyReqSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadRemoteHistory = useCallback(async () => {
    if (!isTauriEnv() || status !== "connected") return;
    const seq = ++historyReqSeqRef.current;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await api.getRemoteCommandHistory(sessionId, 200);
      if (!mountedRef.current || seq !== historyReqSeqRef.current) return;
      setRemoteHistory(res.commands ?? []);
      setHistorySources(res.sources ?? []);
    } catch (e) {
      if (!mountedRef.current || seq !== historyReqSeqRef.current) return;
      setHistoryError(String(e));
    } finally {
      if (mountedRef.current && seq === historyReqSeqRef.current) {
        setHistoryLoading(false);
      }
    }
  }, [sessionId, status]);

  useEffect(() => {
    if (status === "connected") {
      loadRemoteHistory();
    }
  }, [status, loadRemoteHistory]);

  // Close history popover when clicking outside
  useEffect(() => {
    if (!showHistory) return;
    const onMouseDown = (e: MouseEvent) => {
      if (
        historyContainerRef.current &&
        !historyContainerRef.current.contains(e.target as Node)
      ) {
        setShowHistory(false);
      }
    };
    window.addEventListener("mousedown", onMouseDown);
    return () => window.removeEventListener("mousedown", onMouseDown);
  }, [showHistory]);

  const filteredHistory = useMemo(() => {
    const q = historyFilter.trim().toLowerCase();
    if (!q) return remoteHistory;
    return remoteHistory.filter((item) => item.toLowerCase().includes(q));
  }, [remoteHistory, historyFilter]);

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

  // Create xterm instance ONCE per sessionId so changing fonts/themes/wallpaper never loses buffer
  useEffect(() => {
    if (!containerRef.current) return;
    const term = new Terminal({
      allowTransparency: true,
      cursorBlink: true,
      fontSize,
      fontFamily,
      theme: xtermTheme,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.loadAddon(new WebLinksAddon());
    term.open(containerRef.current);
    fit.fit();
    term.writeln("\x1b[36m[RainShell]\x1b[0m 正在连接主机...");

    termRef.current = term;
    fitRef.current = fit;

    const emitOscCwd = (path: string | null) => {
      if (!path || !followCwdRef.current) return;
      if (term.buffer.active.type !== "normal") return;
      oscUpdatedAtRef.current = Date.now();
      onCwdChangeRef.current?.(path);
    };

    const osc7 = term.parser.registerOscHandler(7, (data) => {
      emitOscCwd(parseOsc7Path(data));
      return false;
    });
    const osc0 = term.parser.registerOscHandler(0, (data) => {
      emitOscCwd(parseOscTitlePath(data));
      return false;
    });
    const osc2 = term.parser.registerOscHandler(2, (data) => {
      emitOscCwd(parseOscTitlePath(data));
      return false;
    });

    const disposable = term.onData((data) => {
      let mapped = data;
      if (mapped === "\x7f" && backspaceRef.current === "bs") {
        mapped = "\x08";
      } else if (mapped === "\x1b[3~" && deleteRef.current === "del") {
        mapped = "\x7f";
      }

      // Fallback `cd` detection when shell does not emit OSC 7/0/2
      if (
        followCwdRef.current &&
        term.buffer.active.type === "normal" &&
        (data === "\r" || data === "\n")
      ) {
        const buf = term.buffer.active;
        const absLine = buf.baseY + buf.cursorY;
        const lineText = buf.getLine(absLine)?.translateToString(true) ?? "";
        const cdTarget = extractCdTargetFromCommandLine(lineText);
        if (cdTarget) {
          const pressedAt = Date.now();
          setTimeout(() => {
            if (followCwdRef.current && oscUpdatedAtRef.current < pressedAt) {
              onCwdChangeRef.current?.(cdTarget);
            }
          }, 260);
        }
      }

      api.sshWrite(sessionId, mapped).catch(() => {});
    });

    let unlistenOut: (() => void) | null = null;
    let unlistenClosed: (() => void) | null = null;

    api.onSshOutput(sessionId, (chunk) => term.write(chunk)).then((fn) => {
      unlistenOut = fn;
    });
    api
      .onSshClosed(sessionId, () => {
        term.writeln("\r\n\x1b[33m[RainShell] SSH 会话已关闭\x1b[0m");
        onSessionClosedRef.current?.();
      })
      .then((fn) => {
        unlistenClosed = fn;
      });

    const syncSize = () => {
      if (!containerRef.current || containerRef.current.clientWidth === 0) return;
      fit.fit();
      api.sshResize(sessionId, term.cols, term.rows).catch(() => {});
    };

    const observer = new ResizeObserver(syncSize);
    observer.observe(containerRef.current);
    window.addEventListener("resize", syncSize);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", syncSize);
      osc7.dispose();
      osc0.dispose();
      osc2.dispose();
      disposable.dispose();
      unlistenOut?.();
      unlistenClosed?.();
      term.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // Dynamically apply font / color / transparency changes without recreating xterm
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    term.options.fontSize = fontSize;
    term.options.fontFamily = fontFamily;
    term.options.theme = xtermTheme;
    if (containerRef.current && containerRef.current.clientWidth > 0) {
      fitRef.current?.fit();
      api.sshResize(sessionId, term.cols, term.rows).catch(() => {});
    }
  }, [fontSize, fontFamily, xtermTheme, sessionId]);

  useEffect(() => {
    if (active && status === "connected" && fitRef.current && termRef.current) {
      const timer = setTimeout(() => {
        fitRef.current?.fit();
        if (termRef.current) {
          api.sshResize(sessionId, termRef.current.cols, termRef.current.rows).catch(() => {});
          termRef.current.focus();
        }
      }, 40);
      return () => clearTimeout(timer);
    }
  }, [active, status, sessionId]);

  const sendCommandBar = () => {
    const trimmed = cmdInput.trim();
    if (!trimmed) return;
    setHistoryNavIdx(-1);

    if (followCwdRef.current) {
      const cdTarget = extractCdTargetFromCommandLine(trimmed);
      if (cdTarget) {
        const pressedAt = Date.now();
        setTimeout(() => {
          if (followCwdRef.current && oscUpdatedAtRef.current < pressedAt) {
            onCwdChangeRef.current?.(cdTarget);
          }
        }, 280);
      }
    }

    if (broadcastMode) {
      onBroadcastCommand(`${trimmed}\n`);
    } else {
      api.sshWrite(sessionId, `${trimmed}\n`).catch(() => {});
    }
    setCmdInput("");
  };

  const bgFitStyle: React.CSSProperties =
    appearance.wallpaperFit === "repeat"
      ? { backgroundRepeat: "repeat", backgroundSize: "auto" }
      : appearance.wallpaperFit === "fill"
        ? { backgroundRepeat: "no-repeat", backgroundSize: "100% 100%" }
        : { backgroundRepeat: "no-repeat", backgroundSize: appearance.wallpaperFit };

  return (
    <div
      className="flex h-full flex-col"
      style={{ backgroundColor: effectiveBg }}
    >
      {(status === "disconnected" || status === "error") && (
        <div className="flex items-center justify-between border-b border-slate-700 bg-slate-800/90 px-3 py-1.5 text-xs text-slate-200">
          <span className={status === "error" ? "text-rose-400" : "text-amber-300"}>
            {status === "error"
              ? `连接失败: ${errorMessage || "未知错误"}`
              : "SSH 会话已断开"}
          </span>
          {onReconnect && (
            <button
              onClick={() => {
                termRef.current?.writeln("\r\n\x1b[36m[RainShell]\x1b[0m 正在重新连接...");
                onReconnect();
              }}
              className="rounded bg-sky-600 px-2.5 py-0.5 text-xs font-medium text-white hover:bg-sky-700"
            >
              重新连接
            </button>
          )}
        </div>
      )}

      {/* Terminal viewport with optional Konsole-style wallpaper layer */}
      <div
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
        {searchOpen && (
          <div className="absolute right-3 top-2 z-30 flex items-center gap-1 rounded-md border border-slate-600 bg-slate-900/95 px-2 py-1 text-xs text-slate-100 shadow-xl backdrop-blur">
            <Search className="h-3.5 w-3.5 text-slate-400" />
            <input
              ref={searchInputRef}
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                runBufferSearch(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setSearchOpen(false);
                  termRef.current?.clearSelection();
                  termRef.current?.focus();
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  runBufferSearch(searchQuery, e.shiftKey ? searchIdx - 1 : searchIdx + 1);
                }
              }}
              placeholder="搜索终端输出 (Enter/Shift+Enter)..."
              className="w-52 bg-transparent font-mono text-xs outline-none placeholder:text-slate-500"
            />
            <span className="min-w-[44px] text-center font-mono text-[10px] text-slate-400">
              {searchMatches.length > 0 ? `${searchIdx + 1}/${searchMatches.length}` : "0/0"}
            </span>
            <button
              title="上一个 (Shift+Enter)"
              onClick={() => runBufferSearch(searchQuery, searchIdx - 1)}
              className="rounded p-0.5 hover:bg-slate-700"
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </button>
            <button
              title="下一个 (Enter)"
              onClick={() => runBufferSearch(searchQuery, searchIdx + 1)}
              className="rounded p-0.5 hover:bg-slate-700"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
            <button
              title="关闭 (Esc)"
              onClick={() => {
                setSearchOpen(false);
                termRef.current?.clearSelection();
                termRef.current?.focus();
              }}
              className="rounded p-0.5 hover:bg-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        <div ref={containerRef} className="relative z-10 h-full w-full p-1" />
      </div>

      {/* Optional Bottom Command Input Bar */}
      {showCommandBar && (
        <div className="relative flex items-center gap-1.5 border-t border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-200">
          <input
            ref={cmdInputRef}
            value={cmdInput}
            onChange={(e) => {
              setCmdInput(e.target.value);
              setHistoryNavIdx(-1);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                sendCommandBar();
              } else if (e.key === "Escape" && showHistory) {
                setShowHistory(false);
              } else if (e.key === "ArrowUp" && remoteHistory.length > 0) {
                e.preventDefault();
                const nextIdx = Math.min(historyNavIdx + 1, remoteHistory.length - 1);
                setHistoryNavIdx(nextIdx);
                setCmdInput(remoteHistory[nextIdx]);
              } else if (e.key === "ArrowDown" && historyNavIdx >= 0) {
                e.preventDefault();
                const nextIdx = historyNavIdx - 1;
                setHistoryNavIdx(nextIdx);
                setCmdInput(nextIdx >= 0 ? remoteHistory[nextIdx] : "");
              }
            }}
            placeholder="命令输入（回车发送，↑/↓ 切换服务器历史，可切换广播至全部标签页）"
            className="flex-1 rounded bg-slate-900 px-2 py-1 font-mono text-xs text-slate-100 outline-none ring-1 ring-slate-700 focus:ring-sky-500"
          />
          <div ref={historyContainerRef} className="relative">
            <button
              onClick={() => {
                setShowHistory((v) => {
                  const next = !v;
                  if (next) {
                    setHistoryFilter("");
                    loadRemoteHistory();
                  }
                  return next;
                });
              }}
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 ${
                showHistory
                  ? "border-sky-500 bg-sky-500/20 text-sky-300"
                  : "border-slate-600 hover:bg-slate-700"
              }`}
            >
              <History className="h-3.5 w-3.5" />
              历史
            </button>

            {showHistory && (
              <div className="absolute bottom-9 right-0 z-20 flex w-96 flex-col overflow-hidden rounded-lg border border-slate-600 bg-slate-900 shadow-xl">
                <div className="flex items-center justify-between gap-2 border-b border-slate-700 bg-slate-800/80 px-2.5 py-1.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="shrink-0 text-[11px] font-medium text-slate-200">
                      服务器命令历史
                    </span>
                    {historySources.length > 0 && (
                      <span
                        title={historySources.join(", ")}
                        className="truncate rounded bg-slate-700 px-1.5 py-0.5 font-mono text-[10px] text-slate-300"
                      >
                        {historySources.join(", ")}
                      </span>
                    )}
                  </div>
                  <button
                    title="重新读取服务器历史文件"
                    disabled={historyLoading || status !== "connected"}
                    onClick={loadRemoteHistory}
                    className="rounded p-1 text-slate-300 hover:bg-slate-700 disabled:opacity-40"
                  >
                    <RefreshCw className={`h-3 w-3 ${historyLoading ? "animate-spin" : ""}`} />
                  </button>
                </div>
                <div className="border-b border-slate-700/80 p-1.5">
                  <input
                    autoFocus
                    value={historyFilter}
                    onChange={(e) => setHistoryFilter(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") setShowHistory(false);
                    }}
                    placeholder="搜索服务器历史命令..."
                    className="w-full rounded bg-slate-800 px-2 py-1 font-mono text-[11px] text-slate-100 outline-none ring-1 ring-slate-700 focus:ring-sky-500"
                  />
                </div>
                <div className="max-h-56 overflow-y-auto p-1">
                  {historyLoading && remoteHistory.length === 0 ? (
                    <div className="px-2 py-4 text-center text-[11px] text-slate-400">
                      正在读取服务器历史文件...
                    </div>
                  ) : historyError && remoteHistory.length === 0 ? (
                    <div className="px-2 py-4 text-center text-[11px] text-rose-400">
                      读取失败: {historyError}
                    </div>
                  ) : filteredHistory.length === 0 ? (
                    <div className="px-2 py-4 text-center text-[11px] text-slate-400">
                      {historyFilter.trim()
                        ? "未找到匹配的服务器历史命令"
                        : "服务器上暂无历史命令记录"}
                    </div>
                  ) : (
                    filteredHistory.map((item, idx) => (
                      <button
                        key={`${idx}-${item}`}
                        title={item}
                        onClick={() => {
                          setCmdInput(item);
                          setHistoryNavIdx(-1);
                          setShowHistory(false);
                          cmdInputRef.current?.focus();
                        }}
                        className="block w-full truncate rounded px-2 py-1 text-left font-mono text-xs text-slate-200 hover:bg-slate-700"
                      >
                        {item}
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
          <button
            onClick={() => setBroadcastMode((v) => !v)}
            title="向所有打开的终端标签页同时发送命令"
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 ${
              broadcastMode
                ? "border-amber-400 bg-amber-500/20 text-amber-300"
                : "border-slate-600 hover:bg-slate-700"
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            {broadcastMode ? "广播开" : "单发"}
          </button>
          <button
            onClick={sendCommandBar}
            className="inline-flex items-center gap-1 rounded bg-sky-600 px-2.5 py-1 font-medium text-white hover:bg-sky-700"
          >
            <Send className="h-3.5 w-3.5" />
            发送
          </button>
        </div>
      )}
    </div>
  );
};
