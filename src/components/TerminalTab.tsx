import React, { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import "@xterm/xterm/css/xterm.css";
import { Send, History, Radio } from "lucide-react";
import { api } from "../services/tauriApi";

interface Props {
  sessionId: string;
  active: boolean;
  status?: "connecting" | "connected" | "disconnected" | "error";
  errorMessage?: string;
  fontSize?: number;
  fontFamily?: string;
  backspaceSequence?: "del" | "bs";
  deleteSequence?: "vt220" | "del";
  onBroadcastCommand: (cmd: string) => void;
  onSessionClosed?: () => void;
  onReconnect?: () => void;
}

export const TerminalTab: React.FC<Props> = ({
  sessionId,
  active,
  status = "connecting",
  errorMessage,
  fontSize = 14,
  fontFamily = "'JetBrains Mono', 'Noto Sans Mono', monospace",
  backspaceSequence = "del",
  deleteSequence = "vt220",
  onBroadcastCommand,
  onSessionClosed,
  onReconnect,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const backspaceRef = useRef(backspaceSequence);
  const deleteRef = useRef(deleteSequence);
  const onSessionClosedRef = useRef(onSessionClosed);

  backspaceRef.current = backspaceSequence;
  deleteRef.current = deleteSequence;
  onSessionClosedRef.current = onSessionClosed;

  const [cmdInput, setCmdInput] = useState("");
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [broadcastMode, setBroadcastMode] = useState(false);

  useEffect(() => {
    if (!containerRef.current) return;
    const term = new Terminal({
      cursorBlink: true,
      fontSize,
      fontFamily,
      theme: {
        background: "#0f172a",
        foreground: "#e2e8f0",
        cursor: "#38bdf8",
        selectionBackground: "#334155",
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.loadAddon(new WebLinksAddon());
    term.open(containerRef.current);
    fit.fit();
    term.writeln("\x1b[36m[RainShell]\x1b[0m 正在连接主机...");

    termRef.current = term;
    fitRef.current = fit;

    const disposable = term.onData((data) => {
      let mapped = data;
      if (mapped === "\x7f" && backspaceRef.current === "bs") {
        mapped = "\x08";
      } else if (mapped === "\x1b[3~" && deleteRef.current === "del") {
        mapped = "\x7f";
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
      disposable.dispose();
      unlistenOut?.();
      unlistenClosed?.();
      term.dispose();
    };
  }, [sessionId, fontSize, fontFamily]);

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
    setCmdHistory((prev) => [trimmed, ...prev.filter((c) => c !== trimmed)].slice(0, 30));
    if (broadcastMode) {
      onBroadcastCommand(`${trimmed}\n`);
    } else {
      api.sshWrite(sessionId, `${trimmed}\n`).catch(() => {});
    }
    setCmdInput("");
  };

  return (
    <div className="flex h-full flex-col bg-slate-900">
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
      <div ref={containerRef} className="min-h-0 flex-1 p-1" />

      {/* Bottom Command Input Bar (FinalShell style) */}
      <div className="relative flex items-center gap-1.5 border-t border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-200">
        <input
          value={cmdInput}
          onChange={(e) => setCmdInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") sendCommandBar();
          }}
          placeholder="命令输入（回车发送到终端，可切换广播至全部标签页）"
          className="flex-1 rounded bg-slate-900 px-2 py-1 font-mono text-xs text-slate-100 outline-none ring-1 ring-slate-700 focus:ring-sky-500"
        />
        <button
          onClick={() => setShowHistory((v) => !v)}
          className="inline-flex items-center gap-1 rounded border border-slate-600 px-2 py-1 hover:bg-slate-700"
        >
          <History className="h-3.5 w-3.5" />
          历史
        </button>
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

        {showHistory && cmdHistory.length > 0 && (
          <div className="absolute bottom-9 right-2 z-20 max-h-48 w-80 overflow-y-auto rounded border border-slate-600 bg-slate-900 p-1 shadow-xl">
            {cmdHistory.map((item, idx) => (
              <button
                key={idx}
                onClick={() => {
                  setCmdInput(item);
                  setShowHistory(false);
                }}
                className="block w-full truncate rounded px-2 py-1 text-left font-mono text-xs hover:bg-slate-700"
              >
                {item}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
