import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw, Route } from "lucide-react";
import type { TracerouteReport } from "../types";
import { api } from "../services/tauriApi";

interface Props {
  targetHost: string;
}

/**
 * FIX #4: Replaces FinalShell's all-`*` traceroute & broken IANA-BLK WHOIS
 * with unprivileged mtr/traceroute/tracepath + live GeoIP/ASN & RDAP lookup.
 */
export const TracerouteTab: React.FC<Props> = ({ targetHost }) => {
  const [report, setReport] = useState<TracerouteReport | null>(null);
  const [loading, setLoading] = useState(false);

  const run = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.runTraceroute(targetHost);
      setReport(res);
    } finally {
      setLoading(false);
    }
  }, [targetHost]);

  useEffect(() => {
    run();
  }, [run]);

  return (
    <div className="flex h-full flex-col bg-white text-xs dark:bg-slate-900">
      <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2 dark:border-slate-700">
        <div className="flex items-center gap-2">
          <Route className="h-4 w-4 text-sky-600" />
          <span className="font-semibold">
            路由追踪: {targetHost} {report ? `(${report.resolvedIp})` : ""}
          </span>
          {report && (
            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              引擎: {report.method}
            </span>
          )}
        </div>
        <button
          disabled={loading}
          onClick={run}
          className="inline-flex items-center gap-1 rounded bg-sky-600 px-2.5 py-1 text-white hover:bg-sky-700 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          {loading ? "追踪中..." : "重新追踪"}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 bg-slate-50 text-slate-500 dark:bg-slate-800">
            <tr>
              <th className="w-12 px-3 py-1.5">跳数</th>
              <th className="px-2 py-1.5">IP</th>
              <th className="px-2 py-1.5 text-right">延迟 (ms)</th>
              <th className="px-2 py-1.5 text-right">丢包%</th>
              <th className="px-2 py-1.5">地理位置 / 运营商</th>
              <th className="px-2 py-1.5">ASN</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono dark:divide-slate-800">
            {(report?.hops ?? []).map((h) => (
              <tr key={h.hop} className="hover:bg-sky-50 dark:hover:bg-slate-800/70">
                <td className="px-3 py-1 text-slate-500">{h.hop}</td>
                <td className="px-2 py-1">{h.ip}</td>
                <td className="px-2 py-1 text-right text-sky-600">
                  {h.rttMs != null ? h.rttMs.toFixed(1) : "*"}
                </td>
                <td className="px-2 py-1 text-right">{h.lossPct.toFixed(0)}%</td>
                <td className="px-2 py-1 font-sans">{h.location || "-"}</td>
                <td className="px-2 py-1 text-slate-500">{h.asn || "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Bottom RDAP / WHOIS panel */}
      <div className="h-32 overflow-y-auto border-t border-slate-200 bg-slate-50 p-3 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-800/60">
        <div className="mb-1 font-sans font-semibold text-slate-600 dark:text-slate-300">
          目标主机 RDAP / WHOIS 归属信息
        </div>
        <pre className="whitespace-pre-wrap text-slate-700 dark:text-slate-300">
          {report?.whoisSummary || "正在查询 RDAP 归属信息..."}
        </pre>
      </div>
    </div>
  );
};
