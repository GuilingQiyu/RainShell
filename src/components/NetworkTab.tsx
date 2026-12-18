import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { NetworkConnectionEntry } from "../types";
import { api } from "../services/tauriApi";

interface Props {
  sessionId: string;
}

/**
 * FIX #3: FinalShell's Network tab stays completely blank on Debian 13/14 because `netstat` is gone.
 * RainShell reads live socket aggregation from `ss -tunapH`.
 */
export const NetworkTab: React.FC<Props> = ({ sessionId }) => {
  const [rows, setRows] = useState<NetworkConnectionEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listNetworkConnections(sessionId);
      setRows(list);
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 4000);
    return () => clearInterval(timer);
  }, [load]);

  return (
    <div className="flex h-full flex-col bg-white text-xs dark:bg-slate-900">
      <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2 dark:border-slate-700">
        <span className="font-medium text-slate-600 dark:text-slate-300">
          实时套接字与端口监听（基于 iproute2 <code className="font-mono">ss -tunapH</code>）
        </span>
        <button
          onClick={load}
          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 hover:bg-slate-50 dark:border-slate-600"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          刷新 ({rows.length})
        </button>
      </div>
      <div className="flex-1 overflow-y-auto">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 bg-slate-50 text-slate-500 dark:bg-slate-800">
            <tr>
              <th className="px-3 py-1.5">PID</th>
              <th className="px-2 py-1.5">名称</th>
              <th className="px-2 py-1.5">协议</th>
              <th className="px-2 py-1.5">监听 IP</th>
              <th className="px-2 py-1.5 text-right">端口</th>
              <th className="px-2 py-1.5 text-right">对端 IP 数</th>
              <th className="px-2 py-1.5 text-right">连接数</th>
              <th className="px-2 py-1.5">状态</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono dark:divide-slate-800">
            {rows.map((r, i) => (
              <tr key={`${r.pid}-${r.port}-${r.state}-${i}`} className="hover:bg-sky-50 dark:hover:bg-slate-800/70">
                <td className="px-3 py-1">{r.pid ?? "-"}</td>
                <td className="px-2 py-1 font-sans font-medium">{r.processName}</td>
                <td className="px-2 py-1">{r.protocol}</td>
                <td className="px-2 py-1">{r.listenIp}</td>
                <td className="px-2 py-1 text-right text-sky-600">{r.port}</td>
                <td className="px-2 py-1 text-right">{r.remoteIpCount}</td>
                <td className="px-2 py-1 text-right font-semibold">{r.connectionCount}</td>
                <td className="px-2 py-1">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] ${
                      r.state === "LISTEN"
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                        : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    {r.state}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
