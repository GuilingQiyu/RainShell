import React, { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, Skull, Search } from "lucide-react";
import type { ProcessDetail } from "../types";
import { api } from "../services/tauriApi";
import { useDialog } from "./DialogProvider";

interface Props {
  sessionId: string;
  refreshIntervalMs?: number;
}

export const ProcessTab: React.FC<Props> = ({ sessionId, refreshIntervalMs = 2000 }) => {
  const delayMs = Math.min(10000, Math.max(500, refreshIntervalMs || 2000));
  const { confirm } = useDialog();
  const [procs, setProcs] = useState<ProcessDetail[]>([]);
  const [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const inFlightRef = useRef(false);

  const load = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setLoading(true);
    try {
      const list = await api.listProcesses(sessionId);
      setProcs(list);
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const scheduleNext = () => {
      if (cancelled) return;
      timer = setTimeout(tick, delayMs);
    };

    const tick = async () => {
      if (cancelled) return;
      if (!document.hidden) {
        await load().catch(() => {});
      }
      scheduleNext();
    };

    const onVisibility = () => {
      if (!document.hidden && !cancelled) {
        if (timer) clearTimeout(timer);
        tick();
      }
    };

    tick();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [load, delayMs]);

  const filtered = procs.filter(
    (p) =>
      p.command.toLowerCase().includes(filter.toLowerCase()) ||
      p.user.toLowerCase().includes(filter.toLowerCase()) ||
      String(p.pid).includes(filter)
  );

  return (
    <div className="flex h-full flex-col bg-white text-xs dark:bg-slate-900">
      <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2 dark:border-slate-700">
        <div className="relative w-72">
          <Search className="pointer-events-none absolute left-2 top-1.5 h-3.5 w-3.5 text-slate-400" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="过滤 PID / 用户 / 命令行..."
            className="w-full rounded border border-slate-300 py-1 pl-7 pr-2 dark:border-slate-600 dark:bg-slate-800"
          />
        </div>
        <button
          onClick={load}
          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 hover:bg-slate-50 dark:border-slate-600"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          刷新 ({filtered.length})
        </button>
      </div>
      <div className="flex-1 overflow-y-auto">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 bg-slate-50 text-slate-500 dark:bg-slate-800">
            <tr>
              <th className="px-3 py-1.5">PID</th>
              <th className="px-2 py-1.5">用户</th>
              <th className="px-2 py-1.5 text-right">内存</th>
              <th className="px-2 py-1.5 text-right">CPU%</th>
              <th className="px-2 py-1.5">名称 / 命令行</th>
              <th className="px-2 py-1.5">位置</th>
              <th className="px-2 py-1.5 text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono dark:divide-slate-800">
            {filtered.map((p) => (
              <tr key={p.pid} className="hover:bg-sky-50 dark:hover:bg-slate-800/70">
                <td className="px-3 py-1">{p.pid}</td>
                <td className="px-2 py-1 font-sans">{p.user}</td>
                <td className="px-2 py-1 text-right">{p.memMb.toFixed(1)} M</td>
                <td className="px-2 py-1 text-right text-rose-600">{p.cpuPct.toFixed(1)}</td>
                <td className="max-w-md truncate px-2 py-1" title={p.command}>
                  {p.command}
                </td>
                <td className="max-w-xs truncate px-2 py-1 text-slate-500" title={p.exePath}>
                  {p.exePath || "-"}
                </td>
                <td className="px-2 py-1 text-right">
                  <div className="inline-flex items-center gap-1">
                    <button
                      title="发送 SIGTERM (-15) 温和结束"
                      onClick={async () => {
                        const ok = await confirm({
                          title: "结束进程 (SIGTERM)",
                          message: `确定要结束进程 ${p.pid} (${p.command.slice(0, 60)}) 吗？`,
                          confirmText: "结束进程",
                          danger: true,
                        });
                        if (!ok) return;
                        await api.killProcess(sessionId, p.pid, false);
                        load();
                      }}
                      className="rounded px-1.5 py-0.5 text-[11px] text-amber-600 hover:bg-amber-100 dark:hover:bg-amber-900/40"
                    >
                      结束
                    </button>
                    <button
                      title="发送 SIGKILL (-9) 强制杀死"
                      onClick={async () => {
                        const ok = await confirm({
                          title: "强制杀死进程 (SIGKILL -9)",
                          message: `确定要强制杀死进程 ${p.pid} (${p.command.slice(0, 60)}) 吗？`,
                          confirmText: "强制杀死",
                          danger: true,
                        });
                        if (!ok) return;
                        await api.killProcess(sessionId, p.pid, true);
                        load();
                      }}
                      className="rounded p-1 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-900/40"
                    >
                      <Skull className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
