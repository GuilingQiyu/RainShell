import React, { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, Route, ShieldAlert, ShieldCheck, Network } from "lucide-react";
import type { LocalNetworkInterface, TracerouteReport } from "../types";
import { api } from "../services/tauriApi";
import { useDialog } from "./DialogProvider";

interface Props {
  targetHost: string;
}

export const TracerouteTab: React.FC<Props> = ({ targetHost }) => {
  const { confirm } = useDialog();
  const [interfaces, setInterfaces] = useState<LocalNetworkInterface[]>([]);
  const [selectedIface, setSelectedIface] = useState<string>("");
  const [report, setReport] = useState<TracerouteReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dismissedElevation, setDismissedElevation] = useState(false);
  const initialRunDoneRef = useRef(false);

  useEffect(() => {
    api
      .listLocalInterfaces()
      .then(setInterfaces)
      .catch(() => {});
  }, []);

  const run = useCallback(
    async (ifaceOverride?: string, elevated = false) => {
      const iface = ifaceOverride !== undefined ? ifaceOverride : selectedIface;
      setLoading(true);
      setError(null);
      if (elevated) setDismissedElevation(false);
      try {
        const res = await api.runTraceroute(
          targetHost,
          iface || null,
          elevated
        );
        setReport(res);
        setLoading(false);

        if (res.needsElevation && !elevated) {
          const ok = await confirm({
            title: "需要管理员权限以完成路由追踪",
            message:
              res.elevationReason ||
              "绑定指定网卡或使用原始 ICMP 套接字进行路由追踪需要系统管理员授权。是否立即弹出系统提权确认并重新追踪？",
            confirmText: "申请提权并重新追踪",
            cancelText: "暂不提权",
          });
          if (ok) {
            await run(iface, true);
          } else {
            setDismissedElevation(true);
          }
        }
      } catch (e) {
        setError(String(e));
        setLoading(false);
      }
    },
    [targetHost, selectedIface, confirm]
  );

  useEffect(() => {
    if (!initialRunDoneRef.current) {
      initialRunDoneRef.current = true;
      run("", false);
    }
  }, [run]);

  return (
    <div className="flex h-full flex-col bg-white text-xs dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 dark:border-slate-700">
        <div className="flex flex-wrap items-center gap-2">
          <Route className="h-4 w-4 text-sky-600" />
          <span className="font-semibold">
            路由追踪: {targetHost} {report ? `(${report.resolvedIp})` : ""}
          </span>
          {report && (
            <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {report.elevated && <ShieldCheck className="h-3 w-3 text-emerald-500" />}
              引擎: {report.method}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1 text-slate-500">
            <Network className="h-3.5 w-3.5" />
            <span>网卡:</span>
            <select
              disabled={loading}
              value={selectedIface}
              onChange={(e) => {
                const next = e.target.value;
                setSelectedIface(next);
                setDismissedElevation(false);
                run(next, false);
              }}
              className="max-w-[240px] rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="">自动（系统默认路由）</option>
              {interfaces.map((nic) => (
                <option key={nic.name} value={nic.name}>
                  {nic.name}
                  {nic.ipv4 ? ` (${nic.ipv4})` : nic.ipv6 ? ` (${nic.ipv6})` : ""}
                  {nic.isDefault ? " · 默认" : nic.isVirtual ? " · 虚拟/TUN" : ""}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={loading}
            onClick={() => run(selectedIface, true)}
            title="使用系统管理员授权（Polkit / pkexec）执行 ICMP / 网卡绑定追踪"
            className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2.5 py-1 text-amber-800 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            提权追踪
          </button>
          <button
            disabled={loading}
            onClick={() => run(selectedIface, false)}
            className="inline-flex items-center gap-1 rounded bg-sky-600 px-2.5 py-1 text-white hover:bg-sky-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            {loading ? "追踪中..." : "重新追踪"}
          </button>
        </div>
      </div>

      {error && (
        <div className="border-b border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
          {error}
        </div>
      )}

      {report?.needsElevation && dismissedElevation && (
        <div className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
          <span>{report.elevationReason}</span>
          <button
            disabled={loading}
            onClick={() => run(selectedIface, true)}
            className="shrink-0 rounded bg-amber-600 px-2.5 py-0.5 font-medium text-white hover:bg-amber-700"
          >
            立即提权追踪
          </button>
        </div>
      )}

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
