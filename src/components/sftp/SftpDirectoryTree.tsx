import React, { useEffect, useRef } from "react";
import { ChevronRight, ChevronDown, Folder, Loader2 } from "lucide-react";
import type { RemoteFileEntry } from "../../types";
import { useI18n } from "../../i18n";

interface Props {
  cwd: string;
  connected: boolean;
  treeChildrenByPath: Record<string, RemoteFileEntry[]>;
  expandedPaths: Set<string>;
  loadingPaths: Set<string>;
  onToggleExpand: (path: string) => void;
  onSelectDir: (path: string) => void;
}

export const SftpDirectoryTree: React.FC<Props> = ({
  cwd,
  connected,
  treeChildrenByPath,
  expandedPaths,
  loadingPaths,
  onToggleExpand,
  onSelectDir,
}) => {
  const { t } = useI18n();
  const activeRowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    activeRowRef.current?.scrollIntoView({ block: "nearest" });
  }, [cwd]);

  const renderNode = (path: string, name: string, depth: number): React.ReactNode => {
    const isExpanded = expandedPaths.has(path);
    const isLoading = loadingPaths.has(path);
    const isActive = cwd === path;
    const children = treeChildrenByPath[path];
    const hasKnownEmpty = children !== undefined && children.length === 0;

    return (
      <div key={path}>
        <div
          ref={isActive ? activeRowRef : undefined}
          style={{ paddingLeft: `${Math.min(depth * 14 + 6, 180)}px` }}
          onClick={() => onSelectDir(path)}
          title={path}
          className={`flex cursor-pointer select-none items-center gap-1 rounded py-0.5 pr-2 text-xs transition ${
            isActive
              ? "bg-sky-100 font-semibold text-sky-800 dark:bg-sky-900/50 dark:text-sky-200"
              : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70"
          }`}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleExpand(path);
            }}
            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded hover:bg-slate-200 dark:hover:bg-slate-700 ${
              hasKnownEmpty ? "invisible" : ""
            }`}
          >
            {isLoading ? (
              <Loader2 className="h-3 w-3 animate-spin text-sky-500" />
            ) : isExpanded ? (
              <ChevronDown className="h-3 w-3 text-slate-400" />
            ) : (
              <ChevronRight className="h-3 w-3 text-slate-400" />
            )}
          </button>
          <Folder
            className={`h-3.5 w-3.5 shrink-0 ${
              isActive ? "text-sky-600 dark:text-sky-400" : "text-sky-500/80 dark:text-sky-400/70"
            }`}
          />
          <span className="truncate">{name}</span>
        </div>

        {isExpanded && children && children.length > 0 && (
          <div>
            {children.map((child) =>
              renderNode(child.path, child.name, depth + 1)
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="h-full w-full overflow-auto bg-slate-50/40 p-1 dark:bg-slate-900/60">
      {!connected ? (
        <div className="px-2 py-4 text-center text-[11px] text-slate-400">
          {t("sftp.notConnected")}
        </div>
      ) : (
        renderNode("/", "/", 0)
      )}
    </div>
  );
};
