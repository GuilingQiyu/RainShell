import React from "react";
import { Server, Plus, Trash2, FolderKanban, Scale, KeyRound, Zap } from "lucide-react";
import type { ConnectionProfile } from "../types";
import { api } from "../services/tauriApi";
import { RainShellLogo } from "./RainShellLogo";
import { useI18n } from "../i18n";

interface Props {
  connections: ConnectionProfile[];
  onConnect: (profile: ConnectionProfile) => void;
  onOpenQuickConnect: () => void;
  onOpenManager: () => void;
  onOpenSshImport: () => void;
  onClearHistory: () => void;
}

export const StartPage: React.FC<Props> = ({
  connections,
  onConnect,
  onOpenQuickConnect,
  onOpenManager,
  onOpenSshImport,
  onClearHistory,
}) => {
  const { t } = useI18n();
  const sorted = [...connections].sort((a, b) =>
    (b.lastConnectedAt ?? "").localeCompare(a.lastConnectedAt ?? "")
  );

  return (
    <div className="flex h-full flex-col items-center justify-start overflow-y-auto bg-white p-10 dark:bg-slate-900">
      <div className="w-full max-w-3xl">
        <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-700">
          <div className="flex items-center gap-2.5">
            <RainShellLogo className="h-6 w-6" />
            <h2 className="text-base font-semibold text-slate-800 dark:text-slate-100">
              {t("startPage.quickConnectTitle")}
            </h2>
            <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[11px] font-medium text-sky-700 dark:bg-sky-900/50 dark:text-sky-300">
              RainShell v0.4.0
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onOpenQuickConnect}
              className="inline-flex items-center gap-1.5 rounded bg-sky-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-700"
            >
              <Zap className="h-3.5 w-3.5" />
              {t("startPage.tempConnect")}
            </button>
            <button
              onClick={onOpenSshImport}
              className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
            >
              <KeyRound className="h-3.5 w-3.5 text-sky-600" />
              {t("startPage.importSsh")}
            </button>
            <button
              onClick={onOpenManager}
              className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
            >
              <FolderKanban className="h-3.5 w-3.5" />
              {t("startPage.connectionManager")}
            </button>
            <button
              onClick={onClearHistory}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t("startPage.clearHistory")}
            </button>
          </div>
        </div>

        {sorted.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 py-16 text-center dark:border-slate-700">
            <Server className="mb-3 h-10 w-10 text-slate-300 dark:text-slate-600" />
            <p className="mb-3 text-sm text-slate-500 dark:text-slate-400">
              {t("startPage.emptyState")}
            </p>
            <div className="flex items-center gap-2.5">
              <button
                onClick={onOpenQuickConnect}
                className="inline-flex items-center gap-1.5 rounded border border-amber-400 bg-amber-50 px-3.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-900/50"
              >
                <Zap className="h-3.5 w-3.5" />
                {t("startPage.tempConnect")}
              </button>
              <button
                onClick={onOpenManager}
                className="inline-flex items-center gap-1.5 rounded bg-sky-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-sky-700"
              >
                <Plus className="h-3.5 w-3.5" />
                {t("startPage.newSshConnection")}
              </button>
              <button
                onClick={onOpenSshImport}
                className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
              >
                <KeyRound className="h-3.5 w-3.5 text-sky-600" />
                {t("startPage.importFromSsh")}
              </button>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 rounded-md border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
            {sorted.map((conn) => (
              <div
                key={conn.id}
                onClick={() => onConnect(conn)}
                className="grid cursor-pointer grid-cols-12 items-center px-3 py-2 text-xs transition hover:bg-sky-50 dark:hover:bg-slate-800"
              >
                <div className="col-span-4 flex items-center gap-2 font-medium text-slate-800 dark:text-slate-100">
                  <Server className="h-3.5 w-3.5 text-sky-600" />
                  <span className="truncate">{conn.name || conn.host}</span>
                  {conn.lastConnectedAt && (
                    <span className="rounded bg-emerald-100 px-1 py-0 text-[10px] text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                      {t("startPage.recentBadge")}
                    </span>
                  )}
                </div>
                <div className="col-span-4 truncate font-mono text-slate-500 dark:text-slate-400">
                  {conn.host}:{conn.port}
                </div>
                <div className="col-span-2 truncate text-slate-500 dark:text-slate-400">
                  {conn.username}
                </div>
                <div className="col-span-2 text-right text-[11px] text-slate-400">
                  {conn.authMethod === "public_key"
                    ? t("startPage.authPublicKey")
                    : conn.authMethod === "password"
                      ? t("startPage.authPassword")
                      : t("startPage.authInteractive")}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="mt-6 flex items-center justify-between border-t border-slate-200 pt-3 text-[11px] text-slate-400 dark:border-slate-800">
          <span>RainShell 0.4.0 · Tauri 2.0 + Rust (russh)</span>
          <button
            onClick={() => api.openExternalUrl("https://www.gnu.org/licenses/agpl-3.0.html")}
            className="inline-flex items-center gap-1 hover:text-sky-600 dark:hover:text-sky-400"
          >
            <Scale className="h-3.5 w-3.5" />
            {t("startPage.licenseText")}
          </button>
        </div>
      </div>
    </div>
  );
};
