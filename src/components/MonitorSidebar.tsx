import React, { useEffect, useState } from "react";
import { Copy, Check, Cpu, Scale, HardDrive, Network, Gauge, Route } from "lucide-react";
import type { DisplayItemsConfig, ServerMetrics } from "../types";
import { api, formatBytes } from "../services/tauriApi";
import { DEFAULT_DISPLAY_ITEMS } from "../themes/presets";
import { formatLocalizedUptime, useI18n } from "../i18n";

interface Props {
  metrics: ServerMetrics | null;
  pingHistory: number[];
  netHistoryByNic: Record<string, { rx: number; tx: number }[]>;
  displayItems?: DisplayItemsConfig;
  onOpenSystemInfo: () => void;
  onOpenProcessTab: () => void;
  onOpenNetworkTab: () => void;
  onOpenTracerouteTab: () => void;
  onOpenSpeedTest: () => void;
}

const buildPolyline = (vals: number[], minV: number, maxV: number, w: number, h: number) => {
  const safe = vals.length > 1 ? vals : [vals[0] ?? 0, vals[0] ?? 0];
  const span = Math.max(maxV - minV, 0.2);
  return safe
    .map((v, i) => {
      const x = (i / Math.max(safe.length - 1, 1)) * w;
      const y = h - 3 - ((v - minV) / span) * (h - 7);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
};

const NetworkChart: React.FC<{ points: { rx: number; tx: number }[] }> = ({ points }) => {
  const w = 180;
  const h = 42;
  const rxVals = points.map((p) => p.rx);
  const txVals = points.map((p) => p.tx);
  const peak = Math.max(1024, ...rxVals, ...txVals);
  const rxLine = buildPolyline(rxVals, 0, peak, w, h);
  const txLine = buildPolyline(txVals, 0, peak, w, h);
  const rxArea = `0,${h} ${rxLine} ${w},${h}`;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-11 w-full rounded bg-slate-100/90 dark:bg-slate-800/80">
      <line x1="0" y1={h / 2} x2={w} y2={h / 2} stroke="currentColor" strokeOpacity="0.08" strokeDasharray="2 2" />
      <polygon fill="#10b981" fillOpacity="0.16" points={rxArea} />
      <polyline fill="none" stroke="#10b981" strokeWidth="1.6" points={rxLine} />
      <polyline fill="none" stroke="#f43f5e" strokeWidth="1.3" strokeOpacity="0.85" points={txLine} />
    </svg>
  );
};

const LatencyChart: React.FC<{ values: number[] }> = ({ values }) => {
  const w = 180;
  const h = 42;
  const safe = values.length > 0 ? values : [0];
  const minVal = Math.min(...safe);
  const maxVal = Math.max(...safe);
  const pad = Math.max((maxVal - minVal) * 0.25, maxVal * 0.15, 0.4);
  const low = Math.max(0, minVal - pad);
  const high = maxVal + pad;
  const line = buildPolyline(safe, low, high, w, h);
  const area = `0,${h} ${line} ${w},${h}`;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-11 w-full rounded bg-slate-100/90 dark:bg-slate-800/80">
      <line x1="0" y1={h / 2} x2={w} y2={h / 2} stroke="currentColor" strokeOpacity="0.08" strokeDasharray="2 2" />
      <polygon fill="#0284c7" fillOpacity="0.16" points={area} />
      <polyline fill="none" stroke="#0284c7" strokeWidth="1.6" points={line} />
    </svg>
  );
};

export const MonitorSidebar: React.FC<Props> = ({
  metrics,
  pingHistory,
  netHistoryByNic,
  displayItems = DEFAULT_DISPLAY_ITEMS,
  onOpenSystemInfo,
  onOpenProcessTab,
  onOpenNetworkTab,
  onOpenTracerouteTab,
  onOpenSpeedTest,
}) => {
  const { t, locale } = useI18n();
  const [copied, setCopied] = useState(false);
  const [sortBy, setSortBy] = useState<"cpu" | "mem">("cpu");
  const [selectedNic, setSelectedNic] = useState<string>("");

  useEffect(() => {
    setSelectedNic("");
  }, [metrics?.host]);

  const activeNic =
    metrics?.nics.find((n) => n.name === selectedNic) ?? metrics?.nics[0] ?? null;
  const activeNicHistory = activeNic ? netHistoryByNic[activeNic.name] ?? [] : [];

  const sortedTop = [...(metrics?.topProcesses ?? [])]
    .sort((a, b) => (sortBy === "cpu" ? b.cpuPct - a.cpuPct : b.memMb - a.memMb))
    .slice(0, 5);

  const copyIp = () => {
    if (!metrics?.host) return;
    navigator.clipboard.writeText(metrics.host);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const showResourceBars =
    displayItems.showCpu ||
    displayItems.showMemory ||
    displayItems.showSwap ||
    displayItems.showGpuUtil ||
    displayItems.showGpuVram;

  return (
    <aside className="flex h-full w-full flex-col overflow-y-auto border-r border-slate-200 bg-slate-50/90 p-2.5 text-[11px] dark:border-slate-700 dark:bg-slate-900">
      {/* Host + System Info button */}
      {displayItems.showHostInfo && (
        <>
          <div className="mb-2 flex items-center justify-between">
            <span className="truncate font-mono font-semibold text-slate-700 dark:text-slate-200">
              IP {metrics?.host ?? "-"}
            </span>
            <button
              onClick={copyIp}
              className="inline-flex shrink-0 items-center gap-0.5 text-sky-600 hover:underline"
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copied ? t("common.copied") : t("common.copy")}
            </button>
          </div>

          <button
            disabled={!metrics}
            onClick={onOpenSystemInfo}
            className="mb-2.5 w-full rounded border border-slate-300 bg-white py-1 text-center font-medium text-slate-700 hover:bg-sky-50 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
          >
            {t("monitor.systemInfo")}
          </button>
        </>
      )}

      {/* Uptime & Load */}
      {displayItems.showUptimeLoad && (
        <div className="mb-2 space-y-0.5 text-slate-600 dark:text-slate-400">
          <div>{t("monitor.uptime")} {formatLocalizedUptime(metrics?.uptimeText, locale)}</div>
          <div className="font-mono">
            {t("monitor.load")}{" "}
            {metrics
              ? metrics.loadAvg.map((v) => v.toFixed(2)).join(", ")
              : "0.00, 0.00, 0.00"}
          </div>
        </div>
      )}

      {/* CPU / Mem / Swap / GPU bars */}
      {showResourceBars && (
        <div className="mb-2.5 space-y-1.5">
          {[
            ...(displayItems.showCpu
              ? [
                  {
                    key: "cpu",
                    label: "CPU",
                    pct: metrics?.cpuPct ?? 0,
                    right: `${(metrics?.cpuPct ?? 0).toFixed(0)}%`,
                    color: "bg-emerald-500",
                    title: undefined as string | undefined,
                  },
                ]
              : []),
            ...(displayItems.showMemory
              ? [
                  {
                    key: "mem",
                    label: t("monitor.mem"),
                    pct: metrics?.memPct ?? 0,
                    right: metrics
                      ? `${(metrics.memUsedMb / 1024).toFixed(1)}G/${(metrics.memTotalMb / 1024).toFixed(1)}G`
                      : "0/0",
                    color: "bg-amber-500",
                    title: undefined as string | undefined,
                  },
                ]
              : []),
            ...(displayItems.showSwap
              ? [
                  {
                    key: "swap",
                    label: t("monitor.swap"),
                    pct: metrics?.swapPct ?? 0,
                    right: metrics
                      ? `${metrics.swapUsedMb.toFixed(0)}M/${(metrics.swapTotalMb / 1024).toFixed(1)}G`
                      : "0/0",
                    color: "bg-sky-500",
                    title: undefined as string | undefined,
                  },
                ]
              : []),
          ].map((bar) => (
            <div key={bar.key} title={bar.title}>
              <div className="mb-0.5 flex justify-between text-[11px]">
                <span className="font-medium">{bar.label}</span>
                <span className="font-mono text-slate-500">{bar.right}</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded bg-slate-200 dark:bg-slate-700">
                <div
                  className={`h-full transition-all ${bar.color}`}
                  style={{ width: `${Math.min(100, Math.max(0, bar.pct))}%` }}
                />
              </div>
            </div>
          ))}

          {/* GPU Utilization & optional VRAM */}
          {(displayItems.showGpuUtil || displayItems.showGpuVram) &&
            (metrics?.gpus && metrics.gpus.length > 0 ? (
              metrics.gpus.map((gpu) => {
                const tag = metrics.gpus.length > 1 ? `GPU${gpu.index}` : "GPU";
                return (
                  <React.Fragment key={gpu.index}>
                    {displayItems.showGpuUtil && (
                      <div title={gpu.name}>
                        <div className="mb-0.5 flex justify-between text-[11px]">
                          <span className="font-medium">{tag}</span>
                          <span className="font-mono text-slate-500">
                            {gpu.utilPct.toFixed(0)}%
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded bg-slate-200 dark:bg-slate-700">
                          <div
                            className="h-full bg-violet-500 transition-all"
                            style={{ width: `${Math.min(100, Math.max(0, gpu.utilPct))}%` }}
                          />
                        </div>
                      </div>
                    )}
                    {displayItems.showGpuVram && (
                      <div title={`${gpu.name} ${t("monitor.vram")}`}>
                        <div className="mb-0.5 flex justify-between text-[11px]">
                          <span className="font-medium">{tag} {t("monitor.vram")}</span>
                          <span className="font-mono text-slate-500">
                            {gpu.vramTotalMb > 0
                              ? `${(gpu.vramUsedMb / 1024).toFixed(1)}G/${(gpu.vramTotalMb / 1024).toFixed(1)}G (${gpu.vramPct.toFixed(0)}%)`
                              : "-"}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded bg-slate-200 dark:bg-slate-700">
                          <div
                            className="h-full bg-fuchsia-500 transition-all"
                            style={{ width: `${Math.min(100, Math.max(0, gpu.vramPct))}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </React.Fragment>
                );
              })
            ) : (
              <>
                {displayItems.showGpuUtil && (
                  <div>
                    <div className="mb-0.5 flex justify-between text-[11px]">
                      <span className="font-medium">GPU</span>
                      <span className="font-mono text-slate-400">
                        {metrics ? t("monitor.noDedicatedGpu") : "-"}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded bg-slate-200 dark:bg-slate-700">
                      <div className="h-full w-0 bg-violet-500" />
                    </div>
                  </div>
                )}
                {displayItems.showGpuVram && (
                  <div>
                    <div className="mb-0.5 flex justify-between text-[11px]">
                      <span className="font-medium">{t("monitor.gpuVram")}</span>
                      <span className="font-mono text-slate-400">
                        {metrics ? t("monitor.noDedicatedGpu") : "-"}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded bg-slate-200 dark:bg-slate-700">
                      <div className="h-full w-0 bg-fuchsia-500" />
                    </div>
                  </div>
                )}
              </>
            ))}
        </div>
      )}

      {/* Top processes mini-table (click to open full Process tab) */}
      {displayItems.showTopProcesses && (
        <div className="mb-2.5 rounded border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800/60">
          <div className="grid grid-cols-12 border-b border-slate-200 bg-slate-100 text-center font-medium dark:border-slate-700 dark:bg-slate-800">
            <button
              onClick={() => setSortBy("mem")}
              className={`col-span-4 py-0.5 ${sortBy === "mem" ? "bg-sky-600 text-white" : ""}`}
            >
              {t("monitor.mem")}
            </button>
            <button
              onClick={() => setSortBy("cpu")}
              className={`col-span-3 py-0.5 ${sortBy === "cpu" ? "bg-rose-500 text-white" : ""}`}
            >
              CPU
            </button>
            <button
              onClick={onOpenProcessTab}
              title={t("monitor.openProcessTab")}
              className="col-span-5 py-0.5 hover:text-sky-600"
            >
              {t("monitor.topProcCmd")}
            </button>
          </div>
          <div onClick={onOpenProcessTab} className="cursor-pointer divide-y divide-slate-100 dark:divide-slate-700/60">
            {sortedTop.length === 0 ? (
              <div className="py-2 text-center text-slate-400">{t("monitor.noProcessData")}</div>
            ) : (
              sortedTop.map((p) => (
                <div key={p.pid} className="grid grid-cols-12 px-1.5 py-0.5 font-mono">
                  <span className="col-span-4 truncate text-slate-500">{p.memMb.toFixed(1)}M</span>
                  <span className="col-span-3 text-right text-rose-600">{p.cpuPct.toFixed(1)}</span>
                  <span className="col-span-5 truncate pl-1">{p.command}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Network throughput chart */}
      {displayItems.showNetworkChart && (
        <div className="mb-2.5">
          <div className="mb-1 flex items-center justify-between">
            <div className="flex items-center gap-1.5 font-mono text-[10px]">
              <span className="text-rose-500">↑{formatBytes(activeNic?.txBytesPerSec ?? 0)}/s</span>
              <span className="text-emerald-600">↓{formatBytes(activeNic?.rxBytesPerSec ?? 0)}/s</span>
            </div>
            {metrics && metrics.nics.length > 0 && (
              <select
                value={activeNic?.name ?? ""}
                onChange={(e) => setSelectedNic(e.target.value)}
                className="max-w-[82px] truncate rounded border border-slate-300 bg-white px-1 py-0 text-[10px] dark:border-slate-600 dark:bg-slate-800"
              >
                {metrics.nics.map((n) => (
                  <option key={n.name} value={n.name}>
                    {n.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div onClick={onOpenNetworkTab} className="cursor-pointer" title={t("monitor.openNetworkTab")}>
            <NetworkChart points={activeNicHistory} />
          </div>
        </div>
      )}

      {/* Real-time Latency Graph */}
      {displayItems.showLatencyChart && (
        <div className="mb-2.5">
          <div className="mb-1 flex items-center justify-between">
            <span className="font-mono font-semibold text-sky-600">
              {metrics?.pingMs != null ? `${metrics.pingMs.toFixed(1)} ms` : "-- ms"}
            </span>
            <span className="rounded bg-slate-200 px-1 text-[10px] text-slate-600 dark:bg-slate-700 dark:text-slate-300">
              {t("monitor.localPing", { method: metrics?.pingMethod ?? "ICMP" })}
            </span>
          </div>
          <LatencyChart values={pingHistory} />
        </div>
      )}

      {/* Quick Diagnostics Buttons */}
      {displayItems.showDiagnosticButtons && (
        <div className="mb-2.5 grid grid-cols-2 gap-1">
          <button
            disabled={!metrics}
            onClick={onOpenProcessTab}
            className="inline-flex items-center justify-center gap-1 rounded border border-slate-200 bg-white py-1 hover:bg-sky-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800"
          >
            <Cpu className="h-3 w-3 text-sky-600" />
            {t("monitor.procBtn")}
          </button>
          <button
            disabled={!metrics}
            onClick={onOpenNetworkTab}
            className="inline-flex items-center justify-center gap-1 rounded border border-slate-200 bg-white py-1 hover:bg-sky-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800"
          >
            <Network className="h-3 w-3 text-emerald-600" />
            {t("monitor.netBtn")}
          </button>
          <button
            disabled={!metrics}
            onClick={onOpenTracerouteTab}
            className="inline-flex items-center justify-center gap-1 rounded border border-slate-200 bg-white py-1 hover:bg-sky-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800"
          >
            <Route className="h-3 w-3 text-amber-600" />
            {t("monitor.traceBtn")}
          </button>
          <button
            disabled={!metrics}
            onClick={onOpenSpeedTest}
            className="inline-flex items-center justify-center gap-1 rounded border border-slate-200 bg-white py-1 hover:bg-sky-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800"
          >
            <Gauge className="h-3 w-3 text-violet-600" />
            {t("monitor.speedBtn")}
          </button>
        </div>
      )}

      {/* Disks */}
      {displayItems.showDisks && (
        <div className="mt-auto border-t border-slate-200 pt-2 dark:border-slate-700">
          <div className="mb-1 flex items-center justify-between font-medium text-slate-600 dark:text-slate-300">
            <span className="inline-flex items-center gap-1">
              <HardDrive className="h-3 w-3" /> {t("monitor.diskPath")}
            </span>
            <span>{t("monitor.diskAvailTotal")}</span>
          </div>
          <div className="space-y-1">
            {(metrics?.disks ?? []).map((d) => (
              <div key={d.mount} className="flex items-center justify-between font-mono text-[10px]">
                <span className="max-w-[110px] truncate" title={d.mount}>
                  {d.mount}
                </span>
                <span className="text-slate-500">
                  {formatBytes(d.availBytes)}/{formatBytes(d.totalBytes)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className={`${displayItems.showDisks ? "mt-2" : "mt-auto"} flex items-center justify-between border-t border-slate-200 pt-1.5 text-[10px] text-slate-400 dark:border-slate-700`}>
        <button
          onClick={() => api.openExternalUrl("https://www.gnu.org/licenses/agpl-3.0.html")}
          title="GNU Affero General Public License v3.0 or later"
          className="inline-flex items-center gap-1 hover:text-sky-600 dark:hover:text-sky-400"
        >
          <Scale className="h-3 w-3 text-sky-600" />
          GNU AGPL-3.0+
        </button>
        <span>v0.4.0</span>
      </div>
    </aside>
  );
};
