import React, { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { NetworkConnectionEntry } from "../types";
import { api } from "../services/tauriApi";
import { useI18n } from "../i18n";

interface Props {
  sessionId: string;
  refreshIntervalMs?: number;
}

export const NetworkTab: React.FC<Props> = ({ sessionId, refreshIntervalMs = 2000 }) => {
  const { t } = useI18n();
  const delayMs = Math.min(10000, Math.max(500, refreshIntervalMs || 2000));
  const [rows, setRows] = useState<NetworkConnectionEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const inFlightRef = useRef(false);

  const load = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setLoading(true);
    try {
      const list = await api.listNetworkConnections(sessionId);
      setRows(list);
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

    document.addEventListener("visibilitychange", onVisibility);
    tick();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [load, delayMs]);

  return (
    <div className="flex h-full flex-col bg-white text-xs dark:bg-slate-900">
      <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2 dark:border-slate-700">
        <span className="font-medium text-slate-600 dark:text-slate-300">
          {t("network.headerPrefix")}<code className="font-mono">ss</code> / <code className="font-mono">netstat</code> / <code className="font-mono">/proc/net/tcp</code>{t("network.headerSuffix")}
        </span>
        <button
          onClick={load}
          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 hover:bg-slate-50 dark:border-slate-600"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          {t("network.refresh", { count: rows.length })}
        </button>
      </div>
      <div className="flex-1 overflow-y-auto">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 bg-slate-50 text-slate-500 dark:bg-slate-800">
            <tr>
              <th className="px-3 py-1.5">PID</th>
              <th className="px-2 py-1.5">{t("network.colName")}</th>
              <th className="px-2 py-1.5">{t("network.colProto")}</th>
              <th className="px-2 py-1.5">{t("network.colListenIp")}</th>
              <th className="px-2 py-1.5 text-right">{t("network.colPort")}</th>
              <th className="px-2 py-1.5 text-right">{t("network.colRemoteIps")}</th>
              <th className="px-2 py-1.5 text-right">{t("network.colConns")}</th>
              <th className="px-2 py-1.5">{t("network.colState")}</th>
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
