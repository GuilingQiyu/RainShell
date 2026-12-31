import React, { useState } from "react";
import { FolderOpen, Settings, Trash2, Upload, Download } from "lucide-react";
import type { TransferEvent } from "../types";
import { api, formatSpeed } from "../services/tauriApi";
import { useI18n } from "../i18n";

interface Props {
  open: boolean;
  transfers: TransferEvent[];
  downloadDir: string;
  onChangeDownloadDir: (dir: string) => void;
  onClearFinished: () => void;
}

export const TransferPopover: React.FC<Props> = ({
  open,
  transfers,
  downloadDir,
  onChangeDownloadDir,
  onClearFinished,
}) => {
  const { t } = useI18n();
  const [openError, setOpenError] = useState<string | null>(null);

  if (!open) return null;

  return (
    <div className="fixed right-3 top-10 z-50 w-80 rounded-lg border border-slate-300 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
      <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2 text-xs dark:border-slate-700">
        <span className="font-semibold">{t("transfer.title", { count: transfers.length })}</span>
        <div className="flex items-center gap-1.5">
          <button
            title={t("transfer.openDirTooltip")}
            onClick={async () => {
              setOpenError(null);
              try {
                await api.openLocalFolder(downloadDir);
              } catch (e) {
                setOpenError(String(e));
              }
            }}
            className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <FolderOpen className="h-3.5 w-3.5 text-sky-600" />
          </button>
          <button
            title={t("transfer.changeDirTooltip")}
            onClick={async () => {
              const dir = await api.pickDirectory(t("settings.behavior.pickDownloadDirTitle"));
              if (dir) onChangeDownloadDir(dir);
            }}
            className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
          <button
            title={t("transfer.clearFinishedTooltip")}
            onClick={onClearFinished}
            className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Trash2 className="h-3.5 w-3.5 text-slate-400" />
          </button>
        </div>
      </div>

      <div className="border-b border-slate-100 bg-slate-50 px-3 py-1 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60">
        {t("transfer.downloadPath")} <span className="font-mono">{downloadDir}</span>
      </div>
      {openError && (
        <div className="border-b border-rose-200 bg-rose-50 px-3 py-1 text-[11px] text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
          {openError}
        </div>
      )}

      <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
        {transfers.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">{t("transfer.empty")}</div>
        ) : (
          transfers.map((t) => {
            const pct = t.totalBytes > 0 ? Math.min(100, (t.transferredBytes / t.totalBytes) * 100) : 100;
            return (
              <div key={t.id} className="px-3 py-2 text-xs">
                <div className="mb-1 flex items-center justify-between">
                  <span className="flex items-center gap-1 truncate font-medium">
                    {t.direction === "upload" ? (
                      <Upload className="h-3 w-3 text-sky-600" />
                    ) : (
                      <Download className="h-3 w-3 text-emerald-600" />
                    )}
                    {t.fileName}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {pct.toFixed(1)}% · {formatSpeed(t.speedBps)}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded bg-slate-200 dark:bg-slate-700">
                  <div
                    className={`h-full ${
                      t.status === "completed" ? "bg-emerald-500" : "bg-sky-500"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
