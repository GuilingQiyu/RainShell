import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Send, History, Radio, RefreshCw, Search, X } from "lucide-react";
import { api, isTauriEnv } from "../../services/tauriApi";
import type { SessionStatus } from "../../types";
import { getTerminalController } from "./terminalRegistry";
import { extractCdTargetFromCommandLine } from "./terminalUtils";
import { useI18n } from "../../i18n";

interface Props {
  sessionId: string;
  status: SessionStatus;
  followTerminalCwd: boolean;
  onBroadcastCommand: (cmd: string) => void;
  onTerminalCwdChange: (sessionId: string, path: string) => void;
  onOpenTerminalSearch: () => void;
}

export const CommandInputBar: React.FC<Props> = ({
  sessionId,
  status,
  followTerminalCwd,
  onBroadcastCommand,
  onTerminalCwdChange,
  onOpenTerminalSearch,
}) => {
  const { t } = useI18n();
  const [cmdInput, setCmdInput] = useState("");
  const [remoteHistory, setRemoteHistory] = useState<string[]>([]);
  const [historySources, setHistorySources] = useState<string[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState("");
  const [historyNavIdx, setHistoryNavIdx] = useState(-1);
  const [showHistory, setShowHistory] = useState(false);
  const [broadcastMode, setBroadcastMode] = useState(false);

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

  const sendCommandBar = () => {
    const trimmed = cmdInput.trim();
    if (!trimmed) return;
    setHistoryNavIdx(-1);

    if (followTerminalCwd) {
      const cdTarget = extractCdTargetFromCommandLine(trimmed);
      if (cdTarget) {
        const pressedAt = Date.now();
        setTimeout(() => {
          const ctrl = getTerminalController(sessionId);
          if (followTerminalCwd && (!ctrl || ctrl.oscUpdatedAt < pressedAt)) {
            onTerminalCwdChange(sessionId, cdTarget);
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

  return (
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
        placeholder={t("cmdBar.placeholder")}
        className="flex-1 rounded bg-slate-900 px-2 py-1 font-mono text-xs text-slate-100 outline-none ring-1 ring-slate-700 focus:ring-sky-500"
      />
      <button
        title={t("cmdBar.searchTerminalTooltip")}
        onClick={onOpenTerminalSearch}
        className="inline-flex items-center gap-1 rounded border border-slate-600 px-2 py-1 hover:bg-slate-700"
      >
        <Search className="h-3.5 w-3.5" />
        {t("cmdBar.searchTerminalBtn")}
      </button>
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
          {t("cmdBar.historyBtn")}
        </button>

        {showHistory && (
          <div className="absolute bottom-9 right-0 z-30 flex w-96 flex-col overflow-hidden rounded-lg border border-slate-600 bg-slate-900 shadow-xl">
            <div className="flex items-center justify-between gap-2 border-b border-slate-700 bg-slate-800/80 px-2.5 py-1.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="shrink-0 text-[11px] font-medium text-slate-200">
                  {t("cmdBar.remoteHistoryTitle")}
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
              <div className="flex shrink-0 items-center gap-1.5">
                <span className="font-mono text-[10px] text-slate-400">
                  {historyFilter.trim()
                    ? `${filteredHistory.length}/${remoteHistory.length}`
                    : t("cmdBar.historyCount", { count: remoteHistory.length })}
                </span>
                <button
                  title={t("cmdBar.reloadHistoryTooltip")}
                  disabled={historyLoading || status !== "connected"}
                  onClick={loadRemoteHistory}
                  className="rounded p-1 text-slate-300 hover:bg-slate-700 disabled:opacity-40"
                >
                  <RefreshCw className={`h-3 w-3 ${historyLoading ? "animate-spin" : ""}`} />
                </button>
              </div>
            </div>
            <div className="border-b border-slate-700/80 p-1.5">
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2 h-3 w-3 text-slate-400" />
                <input
                  autoFocus
                  value={historyFilter}
                  onChange={(e) => setHistoryFilter(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setShowHistory(false);
                  }}
                  placeholder={t("cmdBar.searchHistoryPlaceholder")}
                  className="w-full rounded bg-slate-800 py-1 pl-6 pr-6 font-mono text-[11px] text-slate-100 outline-none ring-1 ring-slate-700 focus:ring-sky-500"
                />
                {historyFilter && (
                  <button
                    title={t("cmdBar.clearSearch")}
                    onClick={() => setHistoryFilter("")}
                    className="absolute right-1.5 rounded p-0.5 text-slate-400 hover:text-slate-200"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
            <div className="max-h-56 overflow-y-auto p-1">
              {historyLoading && remoteHistory.length === 0 ? (
                <div className="px-2 py-4 text-center text-[11px] text-slate-400">
                  {t("cmdBar.loadingHistory")}
                </div>
              ) : historyError && remoteHistory.length === 0 ? (
                <div className="px-2 py-4 text-center text-[11px] text-rose-400">
                  {t("cmdBar.loadFailed", { err: historyError })}
                </div>
              ) : filteredHistory.length === 0 ? (
                <div className="px-2 py-4 text-center text-[11px] text-slate-400">
                  {historyFilter.trim()
                    ? t("cmdBar.noMatchingHistory")
                    : t("cmdBar.noHistory")}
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
        title={t("cmdBar.broadcastTooltip")}
        className={`inline-flex items-center gap-1 rounded border px-2 py-1 ${
          broadcastMode
            ? "border-amber-400 bg-amber-500/20 text-amber-300"
            : "border-slate-600 hover:bg-slate-700"
        }`}
      >
        <Radio className="h-3.5 w-3.5" />
        {broadcastMode ? t("cmdBar.broadcastOn") : t("cmdBar.singleSend")}
      </button>
      <button
        onClick={sendCommandBar}
        className="inline-flex items-center gap-1 rounded bg-sky-600 px-2.5 py-1 font-medium text-white hover:bg-sky-700"
      >
        <Send className="h-3.5 w-3.5" />
        {t("cmdBar.sendBtn")}
      </button>
    </div>
  );
};
