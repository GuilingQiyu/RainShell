import React from "react";
import { Folder, FileText, Link2 } from "lucide-react";
import type { RemoteFileEntry, SftpViewMode } from "../../types";
import { formatBytes } from "../../services/tauriApi";
import { useI18n } from "../../i18n";

interface Props {
  connected: boolean;
  loading: boolean;
  entries: RemoteFileEntry[];
  viewMode: SftpViewMode;
  selectedPath: string | null;
  onSelectPath: (path: string | null) => void;
  onOpenEntry: (entry: RemoteFileEntry) => void;
  onContextMenu: (e: React.MouseEvent, entry: RemoteFileEntry) => void;
}

export const SftpFileListView: React.FC<Props> = ({
  connected,
  loading,
  entries,
  viewMode,
  selectedPath,
  onSelectPath,
  onOpenEntry,
  onContextMenu,
}) => {
  const { t } = useI18n();
  return (
    <div
      className="h-full min-w-0 flex-1 overflow-auto"
      onClick={() => onSelectPath(null)}
    >
      {!connected ? (
        <div className="flex h-full items-center justify-center text-slate-400">
          {t("sftp.waitingSsh")}
        </div>
      ) : !loading && entries.length === 0 ? (
        <div className="flex h-full items-center justify-center text-slate-400">
          {t("sftp.emptyDir")}
        </div>
      ) : viewMode === "grid" ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2 p-2.5">
          {entries.map((entry) => {
            const isSelected = selectedPath === entry.path;
            const kindLabel = entry.isDir ? t("sftp.folderWord") : t("sftp.fileWord");
            const tooltip = `${entry.name}\n${t("sftp.tooltipType")}: ${kindLabel}${
              entry.isSymlink ? t("sftp.symlinkTag") : ""
            }\n${t("sftp.tooltipSize")}: ${entry.isDir ? "-" : formatBytes(entry.size)}\n${t("sftp.tooltipModified")}: ${
              entry.modifiedAt
            }\n${t("sftp.tooltipPermissions")}: ${entry.permissions} (${entry.owner}:${entry.group})`;
            return (
              <div
                key={entry.path}
                title={tooltip}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectPath(entry.path);
                }}
                onDoubleClick={() => onOpenEntry(entry)}
                onContextMenu={(e) => onContextMenu(e, entry)}
                className={`flex cursor-pointer select-none flex-col items-center gap-1 rounded-lg border p-2 transition ${
                  isSelected
                    ? "border-sky-400 bg-sky-50 ring-1 ring-sky-400/50 dark:border-sky-500 dark:bg-sky-900/35"
                    : "border-transparent hover:border-slate-200 hover:bg-sky-50/70 dark:hover:border-slate-700 dark:hover:bg-slate-800/80"
                }`}
              >
                <div className="relative flex h-10 w-10 items-center justify-center">
                  {entry.isDir ? (
                    <Folder className="h-8 w-8 text-amber-500" />
                  ) : (
                    <FileText className="h-8 w-8 text-slate-400 dark:text-slate-500" />
                  )}
                  {entry.isSymlink && (
                    <span className="absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-white bg-sky-500 text-white dark:border-slate-900">
                      <Link2 className="h-2 w-2" />
                    </span>
                  )}
                </div>
                <span className="line-clamp-2 w-full break-all text-center text-xs font-medium leading-tight">
                  {entry.name}
                </span>
                <span className="font-mono text-[10px] text-slate-400">
                  {entry.isDir ? t("sftp.folderWord") : formatBytes(entry.size)}
                </span>
              </div>
            );
          })}
        </div>
      ) : (
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 bg-slate-50 text-slate-500 dark:bg-slate-800">
            <tr>
              <th className="px-2.5 py-1 font-medium">{t("sftp.colFileName")}</th>
              <th className="px-2 py-1 text-right font-medium">{t("sftp.colSize")}</th>
              <th className="px-2 py-1 font-medium">{t("sftp.colType")}</th>
              <th className="px-2 py-1 font-medium">{t("sftp.colModified")}</th>
              <th className="px-2 py-1 font-mono font-medium">{t("sftp.colPermissions")}</th>
              <th className="px-2 py-1 font-medium">{t("sftp.colOwnerGroup")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {entries.map((entry) => {
              const isSelected = selectedPath === entry.path;
              return (
                <tr
                  key={entry.path}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectPath(entry.path);
                  }}
                  onDoubleClick={() => onOpenEntry(entry)}
                  onContextMenu={(e) => onContextMenu(e, entry)}
                  className={`cursor-pointer ${
                    isSelected
                      ? "bg-sky-100/80 dark:bg-sky-900/35"
                      : "hover:bg-sky-50 dark:hover:bg-slate-800/80"
                  }`}
                >
                  <td className="flex items-center gap-1.5 px-2.5 py-1 font-medium">
                    {entry.isDir ? (
                      <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    ) : (
                      <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    )}
                    <span className="truncate">{entry.name}</span>
                  </td>
                  <td className="px-2 py-1 text-right font-mono text-slate-500">
                    {entry.isDir ? "-" : formatBytes(entry.size)}
                  </td>
                  <td className="px-2 py-1 text-slate-500">
                    {entry.isDir ? t("sftp.folderWord") : t("sftp.fileWord")}
                  </td>
                  <td className="px-2 py-1 font-mono text-slate-500">
                    {entry.modifiedAt}
                  </td>
                  <td className="px-2 py-1 font-mono text-slate-500">
                    {entry.permissions}
                  </td>
                  <td className="px-2 py-1 text-slate-500">
                    {entry.owner}:{entry.group}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
};
