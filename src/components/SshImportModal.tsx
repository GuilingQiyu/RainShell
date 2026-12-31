import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  X,
  FolderSearch,
  KeyRound,
  Server,
  Search,
  CheckSquare,
  Square,
  AlertCircle,
  Download,
} from "lucide-react";
import type { ConnectionFolder, ConnectionProfile, SshDirScanReport, SshImportCandidate } from "../types";
import { api, isTauriEnv } from "../services/tauriApi";
import { LOCALE_MESSAGES, useI18n } from "../i18n";

interface Props {
  open: boolean;
  folders: ConnectionFolder[];
  existingConnections: ConnectionProfile[];
  onClose: () => void;
  onImported: () => Promise<void> | void;
}

export const SshImportModal: React.FC<Props> = ({
  open,
  folders,
  existingConnections,
  onClose,
  onImported,
}) => {
  const { t, locale } = useI18n();
  const [report, setReport] = useState<SshDirScanReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sourceFilter, setSourceFilter] = useState<"all" | "config" | "known_hosts">("all");
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [folderMode, setFolderMode] = useState<string>("__new__");
  const [newFolderName, setNewFolderName] = useState(() => t("sshImport.defaultNewFolder"));
  const [overrideKeyPath, setOverrideKeyPath] = useState<string>("__auto__");
  const [overrideUser, setOverrideUser] = useState<string>("");

  const existingSignatures = useMemo(() => {
    const set = new Set<string>();
    for (const c of existingConnections) {
      set.add(`${c.host.toLowerCase()}:${c.port}:${c.username}`);
    }
    return set;
  }, [existingConnections]);

  const isDuplicate = useCallback(
    (cand: SshImportCandidate) => {
      const user = overrideUser.trim() || cand.username;
      return existingSignatures.has(`${cand.host.toLowerCase()}:${cand.port}:${user}`);
    },
    [existingSignatures, overrideUser]
  );

  const scanDir = useCallback(
    async (customDir?: string) => {
      if (!isTauriEnv()) return;
      setLoading(true);
      setError(null);
      try {
        const res = await api.scanSshDir(customDir);
        setReport(res);
        const defaults = new Set<string>();
        for (const c of res.candidates) {
          const sig = `${c.host.toLowerCase()}:${c.port}:${c.username}`;
          if (c.source === "config" && !c.isCodeHost && !existingSignatures.has(sig)) {
            defaults.add(c.id);
          }
        }
        setSelectedIds(defaults);
      } catch (e) {
        setError(String(e));
      } finally {
        setLoading(false);
      }
    },
    [existingSignatures]
  );

  useEffect(() => {
    const defaultNames = new Set(
      Object.values(LOCALE_MESSAGES).map((dict) => dict["sshImport.defaultNewFolder"])
    );
    setNewFolderName((prev) =>
      !prev.trim() || defaultNames.has(prev) ? t("sshImport.defaultNewFolder") : prev
    );
  }, [locale, open, t]);

  useEffect(() => {
    if (open) {
      scanDir();
    }
  }, [open, scanDir]);

  if (!open) return null;

  const candidates = report?.candidates ?? [];
  const filtered = candidates.filter((c) => {
    const matchSource = sourceFilter === "all" || c.source === sourceFilter;
    const q = query.trim().toLowerCase();
    const matchQuery =
      !q ||
      c.alias.toLowerCase().includes(q) ||
      c.host.toLowerCase().includes(q) ||
      c.username.toLowerCase().includes(q);
    return matchSource && matchQuery;
  });

  const configCount = candidates.filter((c) => c.source === "config").length;
  const khCount = candidates.filter((c) => c.source === "known_hosts").length;
  const allFilteredSelected =
    filtered.length > 0 && filtered.every((c) => selectedIds.has(c.id));

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const c of filtered) next.delete(c.id);
      } else {
        for (const c of filtered) next.add(c.id);
      }
      return next;
    });
  };

  const handleImport = async () => {
    const chosen = candidates.filter((c) => selectedIds.has(c.id));
    if (chosen.length === 0) return;

    setImporting(true);
    setError(null);
    try {
      const profiles: ConnectionProfile[] = chosen.map((c) => {
        const effectiveKey =
          overrideKeyPath === "__auto__"
            ? c.privateKeyPath ?? ""
            : overrideKeyPath === "__password__"
              ? ""
              : overrideKeyPath;
        const effectiveAuth =
          overrideKeyPath === "__password__"
            ? "password"
            : effectiveKey
              ? "public_key"
              : c.authMethod;

        return {
          id: "",
          folderId: null,
          name: c.alias || c.host,
          host: c.host,
          port: c.port,
          username: overrideUser.trim() || c.username,
          authMethod: effectiveAuth,
          password: "",
          privateKeyPath: effectiveKey,
          privateKeyPassphrase: "",
          remark: c.remark,
          proxy: c.proxy,
          tunnels: c.tunnels,
          advanced: {
            charset: "UTF-8",
            startupCommand: "",
            backspaceSequence: "del",
            deleteSequence: "vt220",
            keepaliveIntervalSecs: c.keepaliveIntervalSecs || 30,
            disableMonitor: false,
          },
          lastConnectedAt: null,
        };
      });

      const targetFolderId =
        folderMode === "__new__" || folderMode === "__none__" ? null : folderMode;
      const folderToCreate =
        folderMode === "__new__"
          ? newFolderName.trim() || t("sshImport.defaultNewFolder")
          : null;

      await api.importSshConnections(profiles, targetFolderId, folderToCreate);
      await onImported();
      onClose();
    } catch (e) {
      setError(String(e));
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]">
      <div className="flex h-[580px] max-h-[92vh] w-[820px] max-w-[95vw] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-700 dark:bg-slate-800">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Download className="h-4 w-4 text-sky-600" />
            <span>{t("sshImport.title")}</span>
          </div>
          <button
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Directory & Summary Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/50 px-4 py-2 text-xs dark:border-slate-700 dark:bg-slate-800/40">
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-slate-500">{t("sshImport.scanDirLabel")}</span>
            <span className="max-w-xs truncate rounded bg-slate-200/70 px-2 py-0.5 font-mono text-[11px] dark:bg-slate-700">
              {report?.sshDir ?? "~/.ssh"}
            </span>
            <button
              disabled={loading}
              onClick={async () => {
                const dir = await api.pickDirectory(t("sshImport.pickSshDir"));
                if (dir) scanDir(dir);
              }}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700"
            >
              <FolderSearch className="h-3.5 w-3.5 text-sky-600" />
              {t("sshImport.selectDirBtn")}
            </button>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-slate-500">
            <span>Config: {configCount}</span>
            <span>known_hosts: {khCount}</span>
            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
              <KeyRound className="h-3 w-3" />
              {t("sshImport.keysCount", { count: report?.keys.length ?? 0 })}
            </span>
          </div>
        </div>

        {/* Filter Toolbar */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-2 text-xs dark:border-slate-700">
          <div className="flex items-center gap-1.5">
            {(
              [
                ["all", t("sshImport.filterAll", { count: candidates.length })],
                ["config", `SSH Config (${configCount})`],
                ["known_hosts", `known_hosts (${khCount})`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setSourceFilter(k)}
                className={`rounded px-2.5 py-1 ${
                  sourceFilter === k
                    ? "bg-sky-600 font-medium text-white"
                    : "border border-slate-300 text-slate-600 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                {label}
              </button>
            ))}
            <button
              onClick={toggleAllFiltered}
              className="ml-2 inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-slate-600 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {allFilteredSelected ? (
                <CheckSquare className="h-3.5 w-3.5 text-sky-600" />
              ) : (
                <Square className="h-3.5 w-3.5" />
              )}
              {allFilteredSelected ? t("sshImport.unselectAll") : t("sshImport.selectAll")}
            </button>
          </div>
          <div className="relative w-56">
            <Search className="pointer-events-none absolute left-2 top-1.5 h-3.5 w-3.5 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("sshImport.searchPlaceholder")}
              className="w-full rounded border border-slate-300 bg-white py-1 pl-7 pr-2 text-xs outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-800"
            />
          </div>
        </div>

        {error && (
          <div className="flex items-center gap-1.5 border-b border-rose-200 bg-rose-50 px-4 py-1.5 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            {error}
          </div>
        )}

        {/* Candidate List */}
        <div className="flex-1 overflow-y-auto p-2">
          {loading ? (
            <div className="py-16 text-center text-xs text-slate-400">
              {t("sshImport.scanning")}
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-16 text-center text-xs text-slate-400">
              {t("sshImport.empty")}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 rounded border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
              {filtered.map((c) => {
                const checked = selectedIds.has(c.id);
                const dup = isDuplicate(c);
                return (
                  <label
                    key={c.id}
                    className="grid cursor-pointer grid-cols-12 items-center gap-2 px-3 py-1.5 text-xs hover:bg-sky-50/70 dark:hover:bg-slate-800/70"
                  >
                    <div className="col-span-4 flex items-center gap-2 font-medium">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleOne(c.id)}
                      />
                      <Server className="h-3.5 w-3.5 shrink-0 text-sky-600" />
                      <span className="truncate">{c.alias}</span>
                      {dup && (
                        <span className="shrink-0 rounded bg-amber-100 px-1 text-[10px] text-amber-700 dark:bg-amber-900/50 dark:text-amber-300">
                          {t("sshImport.existsBadge")}
                        </span>
                      )}
                      {c.isCodeHost && (
                        <span className="shrink-0 rounded bg-slate-200 px-1 text-[10px] text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                          Git
                        </span>
                      )}
                    </div>
                    <div className="col-span-3 truncate font-mono text-slate-500">
                      {c.host}:{c.port}
                    </div>
                    <div className="col-span-2 truncate text-slate-600 dark:text-slate-300">
                      {overrideUser.trim() || c.username}
                    </div>
                    <div className="col-span-2 truncate font-mono text-[11px] text-slate-400">
                      {c.privateKeyPath ? c.privateKeyPath.split(/[\\/]/).pop() : t("sshImport.passwordFallback")}
                    </div>
                    <div className="col-span-1 text-right">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] ${
                          c.source === "config"
                            ? "bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300"
                            : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                        }`}
                      >
                        {c.source === "config" ? "cfg" : "kh"}
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        {/* Batch Options & Footer */}
        <div className="space-y-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-800">
          <div className="grid grid-cols-12 items-center gap-2">
            <label className="col-span-2 text-slate-500">{t("sshImport.targetGroupLabel")}</label>
            <select
              value={folderMode}
              onChange={(e) => setFolderMode(e.target.value)}
              className="col-span-3 rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-600 dark:bg-slate-900"
            >
              <option value="__new__">{t("sshImport.newFolderOpt")}</option>
              <option value="__none__">{t("sshImport.noGroupOpt")}</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            {folderMode === "__new__" && (
              <input
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder={t("sshImport.folderNamePlaceholder")}
                className="col-span-2 rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-600 dark:bg-slate-900"
              />
            )}
            <label className="col-span-1 text-right text-slate-500">{t("sshImport.userLabel")}</label>
            <input
              value={overrideUser}
              onChange={(e) => setOverrideUser(e.target.value)}
              placeholder={t("sshImport.keepOriginalPlaceholder")}
              className="col-span-2 rounded border border-slate-300 bg-white px-2 py-1 font-mono dark:border-slate-600 dark:bg-slate-900"
            />
            <select
              value={overrideKeyPath}
              onChange={(e) => setOverrideKeyPath(e.target.value)}
              className="col-span-2 rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-600 dark:bg-slate-900"
              title={t("sshImport.overrideKeyTooltip")}
            >
              <option value="__auto__">{t("sshImport.autoMatchKey")}</option>
              <option value="__password__">{t("sshImport.usePasswordAuth")}</option>
              {(report?.keys ?? []).map((k) => (
                <option key={k.path} value={k.displayPath}>
                  {k.name} ({k.keyType})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] text-slate-400">
              {t("sshImport.footerHint")}
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={onClose}
                className="rounded border border-slate-300 px-3.5 py-1 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-700"
              >
                {t("common.cancel")}
              </button>
              <button
                disabled={importing || selectedIds.size === 0}
                onClick={handleImport}
                className="rounded bg-sky-600 px-4 py-1 font-medium text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {importing
                  ? t("sshImport.importingBtn")
                  : t("sshImport.importSelectedBtn", { count: selectedIds.size })}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
