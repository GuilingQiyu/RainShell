import React, { useEffect, useState } from "react";
import { X, Gauge, Play, Square } from "lucide-react";
import type { SpeedTestProgress } from "../types";
import { api, formatMbps, formatSpeed } from "../services/tauriApi";
import { useI18n } from "../i18n";

interface Props {
  open: boolean;
  sessionId: string | null;
  hostLabel: string;
  onClose: () => void;
}

export const SpeedTestModal: React.FC<Props> = ({ open, sessionId, hostLabel, onClose }) => {
  const { t } = useI18n();
  const [sizeMb, setSizeMb] = useState(16);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<SpeedTestProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !sessionId) return;
    let unlisten: (() => void) | null = null;
    api
      .onSpeedTestProgress((evt) => {
        if (evt.sessionId === sessionId) setProgress(evt);
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      unlisten?.();
    };
  }, [open, sessionId]);

  const handleCancel = async () => {
    if (!sessionId || !running) return;
    await api.cancelSpeedTest(sessionId).catch(() => {});
  };

  const handleClose = () => {
    if (running && sessionId) {
      api.cancelSpeedTest(sessionId).catch(() => {});
    }
    onClose();
  };

  if (!open || !sessionId) return null;

  const startTest = async () => {
    setRunning(true);
    setError(null);
    setProgress(null);
    try {
      const res = await api.runSpeedTest(sessionId, sizeMb);
      setProgress(res);
    } catch (e) {
      setError(String(e));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35">
      <div className="max-h-[90vh] w-[420px] max-w-[94vw] overflow-y-auto rounded-lg border border-slate-300 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-700 dark:bg-slate-800">
          <span className="flex items-center gap-1.5 text-sm font-semibold">
            <Gauge className="h-4 w-4 text-sky-600" />
            {t("speedtest.title", { host: hostLabel })}
          </span>
          <button onClick={handleClose} className="rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-500">{t("speedtest.dataSizeLabel")}</span>
            <select
              disabled={running}
              value={sizeMb}
              onChange={(e) => setSizeMb(Number(e.target.value))}
              className="rounded border border-slate-300 px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
            >
              <option value={8}>8 MB</option>
              <option value={16}>16 MB</option>
              <option value={32}>32 MB</option>
            </select>
          </div>

          <div className="rounded-md bg-emerald-50 p-3 dark:bg-emerald-950/40">
            <div className="mb-1 flex justify-between font-medium text-emerald-700 dark:text-emerald-300">
              <span>{t("speedtest.downloadSpeed")}</span>
              <span className="font-mono">
                {progress ? `${formatSpeed(progress.downloadBps)} (${formatMbps(progress.downloadBps)})` : "- /s"}
              </span>
            </div>
          </div>

          <div className="rounded-md bg-amber-50 p-3 dark:bg-amber-950/40">
            <div className="mb-1 flex justify-between font-medium text-amber-700 dark:text-amber-300">
              <span>{t("speedtest.uploadSpeed")}</span>
              <span className="font-mono">
                {progress ? `${formatSpeed(progress.uploadBps)} (${formatMbps(progress.uploadBps)})` : "- /s"}
              </span>
            </div>
          </div>

          <div className="h-2 w-full overflow-hidden rounded bg-slate-200 dark:bg-slate-700">
            <div
              className="h-full bg-sky-600 transition-all"
              style={{ width: `${progress?.progressPct ?? 0}%` }}
            />
          </div>

          {error && <div className="text-rose-600">{error}</div>}
          {progress?.message && <div className="text-slate-500">{progress.message}</div>}

          <div className="flex justify-end gap-2">
            {running && (
              <button
                onClick={handleCancel}
                className="inline-flex items-center gap-1.5 rounded border border-rose-300 bg-rose-50 px-3 py-1.5 font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
              >
                <Square className="h-3 w-3 fill-current" />
                {t("speedtest.stopBtn")}
              </button>
            )}
            <button
              disabled={running}
              onClick={startTest}
              className="inline-flex items-center gap-1.5 rounded bg-sky-600 px-4 py-1.5 font-medium text-white hover:bg-sky-700 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {running ? t("speedtest.runningBtn") : t("speedtest.startBtn")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
