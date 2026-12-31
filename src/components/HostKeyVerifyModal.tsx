import React from "react";
import { ShieldAlert, ShieldQuestion, X } from "lucide-react";
import type { HostKeyVerifyAction, HostKeyVerifyRequest } from "../types";
import { useI18n } from "../i18n";

interface Props {
  request: HostKeyVerifyRequest | null;
  onDecide: (action: HostKeyVerifyAction) => void;
}

export const HostKeyVerifyModal: React.FC<Props> = ({ request, onDecide }) => {
  const { t, locale } = useI18n();
  if (!request) return null;

  const isMismatch = request.status === "mismatch";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[1px]">
      <div className="w-[520px] max-w-[92vw] overflow-hidden rounded-lg border border-slate-300 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div
          className={`flex items-center justify-between border-b px-4 py-2.5 ${
            isMismatch
              ? "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200"
              : "border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          }`}
        >
          <span className="flex items-center gap-2 text-sm font-semibold">
            {isMismatch ? (
              <ShieldAlert className="h-4 w-4 text-rose-600 dark:text-rose-400" />
            ) : (
              <ShieldQuestion className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            )}
            {isMismatch ? t("hostKey.mismatchTitle") : t("hostKey.firstConnectTitle")}
          </span>
          <button
            onClick={() => onDecide("reject")}
            className="rounded p-1 hover:bg-black/10 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4 text-xs text-slate-700 dark:text-slate-200">
          {isMismatch ? (
            <p className="rounded border border-rose-200 bg-rose-50/80 p-2.5 leading-relaxed text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
              {t("hostKey.mismatchPrefix")}<span className="font-mono font-semibold">{request.host}:{request.port}</span>{t("hostKey.mismatchMid")}<code className="font-mono">~/.ssh/known_hosts</code>{t("hostKey.mismatchSuffix")}
            </p>
          ) : locale === "zh_CN" ? (
            <p className="leading-relaxed text-slate-600 dark:text-slate-300">
              {t("hostKey.firstPrefix")}<code className="font-mono">~/.ssh/known_hosts</code>{t("hostKey.firstMid")}<span className="font-mono font-semibold">{request.host}:{request.port}</span>{t("hostKey.firstSuffix")}
            </p>
          ) : (
            <p className="leading-relaxed text-slate-600 dark:text-slate-300">
              {t("hostKey.firstPrefix")}<span className="font-mono font-semibold">{request.host}:{request.port}</span>{t("hostKey.firstMid")}<code className="font-mono">~/.ssh/known_hosts</code>{t("hostKey.firstSuffix")}
            </p>
          )}

          <div className="space-y-2 rounded border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-800/70">
            <div>
              <span className="font-sans text-slate-500">{t("hostKey.keyType")}</span>
              <span className="font-semibold">{request.keyType}</span>
            </div>
            <div className="break-all">
              <span className="font-sans text-slate-500">{t("hostKey.sha256Fingerprint")}</span>
              <span className="font-semibold text-sky-700 dark:text-sky-300">{request.fingerprint}</span>
            </div>
            {isMismatch && request.expectedFingerprint && (
              <div className="break-all border-t border-slate-200 pt-2 dark:border-slate-700">
                <span className="font-sans text-slate-500">
                  {t("hostKey.expectedFingerprint", { type: request.expectedKeyType ?? "unknown" })}
                </span>
                <span className="text-rose-600 dark:text-rose-400">{request.expectedFingerprint}</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button
              onClick={() => onDecide("reject")}
              className="rounded border border-slate-300 px-3 py-1.5 font-medium hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
            >
              {t("hostKey.rejectBtn")}
            </button>
            <button
              onClick={() => onDecide("trust_once")}
              className="rounded border border-slate-300 px-3 py-1.5 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
            >
              {t("hostKey.trustOnceBtn")}
            </button>
            {isMismatch ? (
              <button
                onClick={() => onDecide("replace_and_trust")}
                className="rounded bg-rose-600 px-3.5 py-1.5 font-medium text-white hover:bg-rose-700"
              >
                {t("hostKey.replaceAndTrustBtn")}
              </button>
            ) : (
              <button
                onClick={() => onDecide("trust_and_save")}
                className="rounded bg-sky-600 px-3.5 py-1.5 font-medium text-white hover:bg-sky-700"
              >
                {t("hostKey.trustAndSaveBtn")}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
