import React from "react";
import { LayoutList, LayoutGrid, RotateCcw } from "lucide-react";
import type { AppSettings } from "../../types";
import { api } from "../../services/tauriApi";
import { useI18n } from "../../i18n";

interface Props {
  draft: AppSettings;
  setDraft: React.Dispatch<React.SetStateAction<AppSettings>>;
}

export const BehaviorSettingsTab: React.FC<Props> = ({ draft, setDraft }) => {
  const { t } = useI18n();
  const intervalMs = Math.min(10000, Math.max(500, draft.metricsRefreshIntervalMs ?? 2000));
  const intervalPresets = [
    { ms: 500, label: "0.5s" },
    { ms: 1000, label: "1s" },
    { ms: 2000, label: t("settings.behavior.interval2sDefault") },
    { ms: 3000, label: "3s" },
    { ms: 5000, label: "5s" },
    { ms: 10000, label: "10s" },
  ];

  return (
              <div className="space-y-4">
                <section className="space-y-3 rounded-lg border border-slate-200 p-4 dark:border-slate-700">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-slate-700 dark:text-slate-200">
                        {t("settings.behavior.metricsIntervalTitle")}
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        {t("settings.behavior.metricsIntervalDesc")}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-sky-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-sky-700 dark:bg-sky-900/50 dark:text-sky-300">
                      {t("settings.behavior.intervalUnit", { sec: (intervalMs / 1000).toFixed(1) })}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-[11px] text-slate-400">0.5s</span>
                    <input
                      type="range"
                      min={500}
                      max={10000}
                      step={500}
                      value={intervalMs}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          metricsRefreshIntervalMs: Number(e.target.value),
                        }))
                      }
                      className="h-1.5 flex-1 cursor-pointer accent-sky-600"
                    />
                    <span className="font-mono text-[11px] text-slate-400">10s</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {intervalPresets.map((p) => (
                      <button
                        key={p.ms}
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            metricsRefreshIntervalMs: p.ms,
                          }))
                        }
                        className={`rounded border px-2 py-0.5 text-[11px] transition ${
                          intervalMs === p.ms
                            ? "border-sky-600 bg-sky-600 font-medium text-white"
                            : "border-slate-300 text-slate-600 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800"
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </section>

                <section className="space-y-3 rounded-lg border border-slate-200 p-4 dark:border-slate-700">
                  <h3 className="font-semibold text-slate-700 dark:text-slate-200">{t("settings.behavior.terminalSftpSync")}</h3>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={draft.followTerminalCwd ?? true}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          followTerminalCwd: e.target.checked,
                        }))
                      }
                    />
                    <span>{t("settings.behavior.followCwdLabel")}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={draft.closeManagerOnConnect}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          closeManagerOnConnect: e.target.checked,
                        }))
                      }
                    />
                    <span>{t("settings.behavior.closeManagerLabel")}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={draft.sftpShowTree ?? true}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          sftpShowTree: e.target.checked,
                        }))
                      }
                    />
                    <span>{t("settings.behavior.sftpShowTreeLabel")}</span>
                  </label>
                  <div className="flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                    <div>
                      <div className="font-medium text-slate-700 dark:text-slate-200">
                        {t("settings.behavior.sftpDefaultViewTitle")}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {t("settings.behavior.sftpDefaultViewDesc")}
                      </div>
                    </div>
                    <div className="inline-flex overflow-hidden rounded-lg border border-slate-300 dark:border-slate-600">
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({ ...prev, sftpViewMode: "list" }))
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1 transition ${
                          (draft.sftpViewMode ?? "list") === "list"
                            ? "bg-sky-600 font-medium text-white"
                            : "bg-white text-slate-600 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                        }`}
                      >
                        <LayoutList className="h-3.5 w-3.5" />
                        {t("settings.behavior.listView")}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({ ...prev, sftpViewMode: "grid" }))
                        }
                        className={`inline-flex items-center gap-1 border-l border-slate-300 px-2.5 py-1 transition dark:border-slate-600 ${
                          draft.sftpViewMode === "grid"
                            ? "bg-sky-600 font-medium text-white"
                            : "bg-white text-slate-600 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                        }`}
                      >
                        <LayoutGrid className="h-3.5 w-3.5" />
                        {t("settings.behavior.gridView")}
                      </button>
                    </div>
                  </div>
                </section>

                <section className="space-y-3 rounded-lg border border-slate-200 p-4 dark:border-slate-700">
                  <h3 className="font-semibold text-slate-700 dark:text-slate-200">{t("settings.behavior.defaultDownloadDir")}</h3>
                  <div className="flex items-center gap-2">
                    <input
                      value={draft.downloadDir}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, downloadDir: e.target.value }))
                      }
                      className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1 font-mono dark:border-slate-600 dark:bg-slate-800"
                    />
                    <button
                      onClick={async () => {
                        const dir = await api.pickDirectory(t("settings.behavior.pickDownloadDirTitle"));
                        if (dir) setDraft((prev) => ({ ...prev, downloadDir: dir }));
                      }}
                      className="rounded border border-slate-300 px-3 py-1 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
                    >
                      {t("common.browse")}
                    </button>
                  </div>
                </section>

                <section className="flex items-center justify-between rounded-lg border border-slate-200 p-4 dark:border-slate-700">
                  <div>
                    <div className="font-semibold text-slate-700 dark:text-slate-200">
                      {t("settings.behavior.resetLayoutTitle")}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {t("settings.behavior.resetLayoutDesc", {
                        sidebar: draft.sidebarWidth ?? 224,
                        bottom: draft.bottomPanelHeight ?? 250,
                      })}
                    </div>
                  </div>
                  <button
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        sidebarWidth: 224,
                        bottomPanelHeight: 250,
                        verticalTabWidth: 196,
                        sftpTreeWidth: 190,
                      }))
                    }
                    className="inline-flex items-center gap-1 rounded border border-slate-300 px-3 py-1 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t("settings.behavior.restoreDefault")}
                  </button>
                </section>
              </div>
  );
};
