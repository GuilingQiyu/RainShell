import React, { useState } from "react";
import {
  Github,
  ExternalLink,
  Copy,
  Check,
  RefreshCw,
  Scale,
  ArrowUpCircle,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import type { UpdateCheckReport } from "../../types";
import { api } from "../../services/tauriApi";
import { RainShellLogo } from "../RainShellLogo";
import { useI18n } from "../../i18n";

const REPO_URL = "https://github.com/GuilingQiyu/RainShell";
const RELEASES_URL = `${REPO_URL}/releases`;
const ISSUES_URL = `${REPO_URL}/issues`;
const LICENSE_URL = "https://www.gnu.org/licenses/agpl-3.0.html";
const APP_VERSION = "0.4.0";

export const AboutSettingsTab: React.FC = () => {
  const { t } = useI18n();
  const [checking, setChecking] = useState(false);
  const [report, setReport] = useState<UpdateCheckReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleCheckUpdate = async () => {
    setChecking(true);
    setError(null);
    try {
      const res = await api.checkAppUpdate();
      setReport(res);
    } catch (e) {
      setError(String(e));
    } finally {
      setChecking(false);
    }
  };

  const handleCopyUrl = () => {
    navigator.clipboard.writeText(REPO_URL).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-4">
      <section className="flex items-start gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/50">
        <RainShellLogo className="h-12 w-12 shrink-0 shadow-md" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-bold text-slate-800 dark:text-slate-100">
              RainShell
            </h3>
            <span className="rounded bg-sky-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-sky-700 dark:bg-sky-900/50 dark:text-sky-300">
              v{APP_VERSION}
            </span>
          </div>
          <p className="leading-relaxed text-slate-600 dark:text-slate-300">
            {t("settings.about.descriptionPrefix")}<strong>Tauri 2.0 + Rust (russh / russh-sftp) + React</strong>{t("settings.about.descriptionSuffix")}
          </p>
          <div className="pt-1">
            <button
              onClick={() => api.openExternalUrl(LICENSE_URL)}
              className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 hover:text-sky-600 dark:text-slate-400 dark:hover:text-sky-400"
            >
              <Scale className="h-3.5 w-3.5 text-sky-600" />
              {t("settings.about.licenseLabel")}
            </button>
          </div>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
        <div className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
          <Github className="h-4 w-4" />
          {t("settings.about.githubTitle")}
        </div>
        <div className="flex items-center gap-2">
          <input
            readOnly
            value={REPO_URL}
            className="flex-1 rounded border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
          />
          <button
            onClick={handleCopyUrl}
            className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1.5 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                {t("common.copied")}
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                {t("common.copy")}
              </>
            )}
          </button>
          <button
            onClick={() => api.openExternalUrl(REPO_URL)}
            className="inline-flex items-center gap-1 rounded bg-sky-600 px-3 py-1.5 font-medium text-white hover:bg-sky-700"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            {t("settings.about.visit")}
          </button>
        </div>
        <div className="flex flex-wrap gap-2 pt-0.5 text-[11px]">
          <button
            onClick={() => api.openExternalUrl(RELEASES_URL)}
            className="text-sky-600 hover:underline dark:text-sky-400"
          >
            {t("settings.about.viewAllReleases")}
          </button>
          <span className="text-slate-300 dark:text-slate-600">·</span>
          <button
            onClick={() => api.openExternalUrl(ISSUES_URL)}
            className="text-sky-600 hover:underline dark:text-sky-400"
          >
            {t("settings.about.reportIssues")}
          </button>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
        <div className="flex items-center justify-between">
          <div>
            <div className="font-semibold text-slate-700 dark:text-slate-200">
              {t("settings.about.checkUpdateTitle")}
            </div>
            <div className="text-[11px] text-slate-500">
              {t("settings.about.currentVersionPrefix")}<span className="font-mono">v{APP_VERSION}</span>{t("settings.about.currentVersionSuffix")}
            </div>
          </div>
          <button
            disabled={checking}
            onClick={handleCheckUpdate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-1.5 font-medium text-white hover:bg-sky-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} />
            {checking ? t("settings.about.checkingBtn") : t("settings.about.checkUpdateBtn")}
          </button>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="break-all">{error}</div>
          </div>
        )}

        {report && !report.hasUpdate && (
          <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
            <span className="flex items-center gap-2 font-medium">
              <CheckCircle2 className="h-4 w-4" />
              {t("settings.about.upToDate", { version: report.currentVersion })}
            </span>
            <span className="font-mono text-[11px] opacity-80">
              {t("settings.about.remoteLatest", { version: report.latestVersion })}
            </span>
          </div>
        )}

        {report && report.hasUpdate && (
          <div className="space-y-2.5 rounded-lg border border-sky-300 bg-sky-50/80 p-3 dark:border-sky-700 dark:bg-sky-950/40">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 font-semibold text-sky-800 dark:text-sky-200">
                <ArrowUpCircle className="h-4 w-4 text-sky-600" />
                {t("settings.about.newVersionFound", { version: report.latestVersion })}
              </span>
              {report.publishedAt && (
                <span className="font-mono text-[10px] text-slate-500">
                  {report.publishedAt.slice(0, 10)}
                </span>
              )}
            </div>
            {report.releaseNotes.trim() && (
              <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded border border-sky-200 bg-white p-2 font-mono text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                {report.releaseNotes.trim()}
              </pre>
            )}
            <div className="flex justify-end">
              <button
                onClick={() => api.openExternalUrl(report.releaseUrl)}
                className="inline-flex items-center gap-1.5 rounded bg-sky-600 px-3 py-1.5 font-medium text-white hover:bg-sky-700"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {t("settings.about.goToRelease")}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
