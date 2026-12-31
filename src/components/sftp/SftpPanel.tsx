import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  RefreshCw,
  ArrowUp,
  Upload,
  FolderUp,
  Package,
  Download,
  FilePlus,
  AlertCircle,
  Plus,
  Link2,
  LayoutList,
  LayoutGrid,
  FolderTree,
  Search,
  X,
} from "lucide-react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import type { RemoteFileEntry, SftpListResult, SftpViewMode } from "../../types";
import { api, isTauriEnv } from "../../services/tauriApi";
import { useDialog } from "../DialogProvider";
import { SftpDirectoryTree } from "./SftpDirectoryTree";
import { SftpFileListView } from "./SftpFileListView";
import { useI18n } from "../../i18n";

interface Props {
  sessionId: string;
  downloadDir: string;
  active: boolean;
  connected: boolean;
  followTerminalCwd?: boolean;
  onToggleFollowCwd?: () => void;
  terminalCwdSync?: { path: string; seq: number } | null;
  viewMode?: SftpViewMode;
  onChangeViewMode?: (mode: SftpViewMode) => void;
  showTree?: boolean;
  onToggleShowTree?: () => void;
  treeWidth?: number;
  onChangeTreeWidth?: (width: number) => void;
}

function resolveRelativeRemotePath(baseDir: string, target: string, prevDir: string): string {
  const t = target.trim();
  if (!t || t === "~") return "~";
  if (t === "-") return prevDir || baseDir;
  if (t.startsWith("/") || t.startsWith("~/")) return t;
  const parts = baseDir.split("/").filter(Boolean);
  for (const seg of t.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return "/" + parts.join("/");
}

function getAncestorPaths(path: string): string[] {
  const clean = path.trim();
  if (!clean.startsWith("/") || clean === "/") return ["/"];
  const parts = clean.split("/").filter(Boolean);
  const ancestors: string[] = ["/"];
  let acc = "";
  for (let i = 0; i < parts.length - 1; i++) {
    acc += `/${parts[i]}`;
    ancestors.push(acc);
  }
  return ancestors;
}

function sortDirsAlpha(entries: RemoteFileEntry[]): RemoteFileEntry[] {
  return entries
    .filter((e) => e.isDir)
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

export const SftpPanel: React.FC<Props> = ({
  sessionId,
  downloadDir,
  active,
  connected,
  followTerminalCwd = true,
  onToggleFollowCwd,
  terminalCwdSync = null,
  viewMode = "list",
  onChangeViewMode,
  showTree = true,
  onToggleShowTree,
  treeWidth = 190,
  onChangeTreeWidth,
}) => {
  const { t } = useI18n();
  const { prompt, confirm, confirmWithOption } = useDialog();
  const [cwd, setCwd] = useState<string>("/");
  const [pathInput, setPathInput] = useState<string>("/");
  const [entries, setEntries] = useState<RemoteFileEntry[]>([]);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    entry: RemoteFileEntry;
  } | null>(null);
  const [contextMenuPos, setContextMenuPos] = useState<{ left: number; top: number }>({
    left: 0,
    top: 0,
  });
  const contextMenuRef = useRef<HTMLDivElement>(null);

  // Tree view state
  const [treeChildrenByPath, setTreeChildrenByPath] = useState<
    Record<string, RemoteFileEntry[]>
  >({});
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(
    () => new Set(["/"])
  );
  const [loadingTreePaths, setLoadingTreePaths] = useState<Set<string>>(
    () => new Set()
  );
  const [localTreeWidth, setLocalTreeWidth] = useState<number>(treeWidth);

  // Visited path history popover state
  const [visitedPaths, setVisitedPaths] = useState<string[]>([]);
  const [pathHistoryOpen, setPathHistoryOpen] = useState(false);
  const [pathHistoryFilter, setPathHistoryFilter] = useState("");
  const historyBtnRef = useRef<HTMLDivElement>(null);

  const dirCacheRef = useRef<Map<string, SftpListResult>>(new Map());
  const prevCwdRef = useRef<string>("/");
  const lastSyncSeqRef = useRef<number>(0);
  const loadReqSeqRef = useRef<number>(0);

  useEffect(() => {
    setLocalTreeWidth(treeWidth);
  }, [treeWidth]);

  useEffect(() => {
    if (!pathHistoryOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (
        historyBtnRef.current &&
        !historyBtnRef.current.contains(e.target as Node)
      ) {
        setPathHistoryOpen(false);
      }
    };
    window.addEventListener("mousedown", onMouseDown);
    return () => window.removeEventListener("mousedown", onMouseDown);
  }, [pathHistoryOpen]);

  // Adaptively flip SFTP context menu upward/leftward when viewport space is tight
  useLayoutEffect(() => {
    if (!contextMenu) return;
    const el = contextMenuRef.current;
    if (!el) return;
    const pad = 8;
    const rect = el.getBoundingClientRect();
    let left = contextMenu.x;
    let top = contextMenu.y;

    if (top + rect.height > window.innerHeight - pad) {
      top = contextMenu.y - rect.height;
    }
    if (left + rect.width > window.innerWidth - pad) {
      left = contextMenu.x - rect.width;
    }

    const maxLeft = Math.max(pad, window.innerWidth - rect.width - pad);
    const maxTop = Math.max(pad, window.innerHeight - rect.height - pad);
    setContextMenuPos({
      left: Math.min(Math.max(pad, left), maxLeft),
      top: Math.min(Math.max(pad, top), maxTop),
    });
  }, [contextMenu]);

  // Dismiss SFTP context menu when clicking anywhere outside (capture phase), pressing Esc, or losing focus
  useEffect(() => {
    if (!contextMenu) return;
    const onMouseDown = (e: MouseEvent) => {
      if (
        contextMenuRef.current &&
        !contextMenuRef.current.contains(e.target as Node)
      ) {
        setContextMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setContextMenu(null);
    };
    const onClose = () => setContextMenu(null);

    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", onClose);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", onClose);
      window.removeEventListener("resize", onClose);
    };
  }, [contextMenu]);

  const fetchTreeDirOnly = useCallback(
    async (targetPath: string) => {
      const cached = dirCacheRef.current.get(targetPath);
      if (cached) {
        setTreeChildrenByPath((prev) => ({
          ...prev,
          [cached.cwd]: sortDirsAlpha(cached.entries),
        }));
        return;
      }
      setLoadingTreePaths((prev) => {
        const next = new Set(prev);
        next.add(targetPath);
        return next;
      });
      try {
        const res = await api.sftpListDir(sessionId, targetPath, false);
        dirCacheRef.current.set(res.cwd, res);
        setTreeChildrenByPath((prev) => ({
          ...prev,
          [res.cwd]: sortDirsAlpha(res.entries),
        }));
      } catch {
        // Ignore transient tree expand failures
      } finally {
        setLoadingTreePaths((prev) => {
          const next = new Set(prev);
          next.delete(targetPath);
          return next;
        });
      }
    },
    [sessionId]
  );

  const loadDir = useCallback(
    async (
      targetPath?: string,
      opts?: { resolveSymlink?: boolean; bypassCache?: boolean; silentOnError?: boolean }
    ) => {
      const resolveSymlink = opts?.resolveSymlink ?? false;
      const bypassCache = opts?.bypassCache ?? false;
      const silentOnError = opts?.silentOnError ?? false;

      if (targetPath && !resolveSymlink && !bypassCache) {
        const cached = dirCacheRef.current.get(targetPath);
        if (cached) {
          setCwd(cached.cwd);
          setPathInput(cached.cwd);
          setEntries(cached.entries);
          setWarning(cached.warning ?? null);
          setTreeChildrenByPath((prev) => ({
            ...prev,
            [cached.cwd]: sortDirsAlpha(cached.entries),
          }));
        } else {
          setPathInput(targetPath);
        }
      }

      const seq = ++loadReqSeqRef.current;
      setLoading(true);
      if (!silentOnError) setError(null);
      try {
        const res = await api.sftpListDir(sessionId, targetPath, resolveSymlink);
        dirCacheRef.current.set(res.cwd, res);
        setTreeChildrenByPath((prev) => ({
          ...prev,
          [res.cwd]: sortDirsAlpha(res.entries),
        }));
        if (seq !== loadReqSeqRef.current) return;
        setCwd((prev) => {
          if (prev && prev !== res.cwd) prevCwdRef.current = prev;
          return res.cwd;
        });
        setPathInput(res.cwd);
        setEntries(res.entries);
        setWarning(res.warning ?? null);
        setError(null);
        setVisitedPaths((prev) =>
          [res.cwd, ...prev.filter((p) => p !== res.cwd)].slice(0, 40)
        );
      } catch (e) {
        if (seq === loadReqSeqRef.current && !silentOnError) setError(String(e));
      } finally {
        if (seq === loadReqSeqRef.current) setLoading(false);
      }
    },
    [sessionId]
  );

  useEffect(() => {
    if (connected) {
      loadDir();
    }
  }, [connected, loadDir]);

  // Automatically expand ancestor directories in the left tree down to `cwd`
  useEffect(() => {
    if (!connected || !showTree || !cwd.startsWith("/")) return;
    const ancestors = getAncestorPaths(cwd).slice(0, 8);
    setExpandedPaths((prev) => {
      const next = new Set(prev);
      for (const a of ancestors) next.add(a);
      return next;
    });
    const missing = ancestors.filter((anc) => !dirCacheRef.current.has(anc));
    if (missing.length > 0) {
      Promise.all(missing.map((anc) => fetchTreeDirOnly(anc))).catch(() => {});
    }
  }, [connected, showTree, cwd, fetchTreeDirOnly]);

  // Follow terminal `cd` changes when enabled
  useEffect(() => {
    if (!connected || !followTerminalCwd || !terminalCwdSync) return;
    if (terminalCwdSync.seq === lastSyncSeqRef.current) return;
    lastSyncSeqRef.current = terminalCwdSync.seq;
    const resolvedTarget = resolveRelativeRemotePath(
      cwd,
      terminalCwdSync.path,
      prevCwdRef.current
    );
    if (resolvedTarget === cwd) return;
    loadDir(resolvedTarget, { resolveSymlink: true, silentOnError: true });
  }, [connected, followTerminalCwd, terminalCwdSync, cwd, loadDir]);

  // Native Tauri Drag-and-Drop upload
  useEffect(() => {
    if (!isTauriEnv() || !active || !connected) return;
    let unlisten: (() => void) | null = null;
    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === "drop") {
          for (const localPath of event.payload.paths) {
            api
              .sftpUpload(sessionId, localPath, cwd)
              .then(() => loadDir(cwd))
              .catch((e) => setError(t("sftp.uploadFailed", { err: String(e) })));
          }
        }
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      unlisten?.();
    };
  }, [active, connected, sessionId, cwd, loadDir]);

  useEffect(() => {
    setSelectedPath(null);
  }, [cwd]);

  const handleToggleExpand = (path: string) => {
    setExpandedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
        fetchTreeDirOnly(path);
      }
      return next;
    });
  };

  const startTreeResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = localTreeWidth;
    let latest = startWidth;
    const prevSelect = document.body.style.userSelect;
    document.body.style.userSelect = "none";

    const onMove = (ev: MouseEvent) => {
      latest = Math.min(360, Math.max(120, startWidth + (ev.clientX - startX)));
      setLocalTreeWidth(latest);
    };
    const onUp = () => {
      document.body.style.userSelect = prevSelect;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      onChangeTreeWidth?.(Math.round(latest));
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const goParent = () => {
    if (cwd === "/") return;
    const parts = cwd.split("/").filter(Boolean);
    parts.pop();
    loadDir("/" + parts.join("/"));
  };

  const handleUploadPick = async () => {
    const file = await api.pickFile(t("sftp.pickUploadFile"));
    if (!file) return;
    try {
      await api.sftpUpload(sessionId, file, cwd);
      await loadDir(cwd);
    } catch (e) {
      setError(String(e));
    }
  };

  const handleUploadFolderPick = async () => {
    const dir = await api.pickDirectory(t("sftp.pickUploadFolder"));
    if (!dir) return;
    try {
      await api.sftpUpload(sessionId, dir, cwd);
      await loadDir(cwd);
    } catch (e) {
      setError(String(e));
    }
  };

  const handleUploadPacked = async (pickDir: boolean) => {
    const localPath = pickDir
      ? await api.pickDirectory(t("sftp.pickPackFolder"))
      : await api.pickFile(t("sftp.pickPackFile"));
    if (!localPath) return;

    const name = localPath.split(/[\\/]/).pop() || localPath;
    const { confirmed, checked } = await confirmWithOption({
      title: t("sftp.packUploadTitle"),
      message: t("sftp.packUploadMsg", { name, cwd }),
      confirmText: t("sftp.packUploadConfirm"),
      checkboxLabel: t("sftp.packUploadAutoExtract"),
      checkboxDefaultChecked: true,
    });
    if (!confirmed) return;

    try {
      await api.sftpUploadPacked(sessionId, localPath, cwd, checked);
      await loadDir(cwd);
    } catch (e) {
      setError(String(e));
    }
  };

  const handleDownload = async (entry: RemoteFileEntry, customDir?: boolean) => {
    const targetDir = customDir ? await api.pickDirectory(t("sftp.pickDownloadDir")) : downloadDir;
    if (!targetDir) return;
    try {
      await api.sftpDownload(sessionId, entry.path, targetDir);
    } catch (e) {
      setError(String(e));
    }
  };

  const handleDownloadPacked = async (entry: RemoteFileEntry, customDir?: boolean) => {
    const targetDir = customDir ? await api.pickDirectory(t("sftp.pickDownloadPackedDir")) : downloadDir;
    if (!targetDir) return;
    try {
      await api.sftpDownloadPacked(sessionId, entry.path, targetDir);
    } catch (e) {
      setError(String(e));
    }
  };

  const runAction = async (action: string, entry: RemoteFileEntry) => {
    setContextMenu(null);
    try {
      if (action === "download") return void (await handleDownload(entry, false));
      if (action === "download_to") return void (await handleDownload(entry, true));
      if (action === "download_packed") return void (await handleDownloadPacked(entry, false));
      if (action === "download_packed_to") return void (await handleDownloadPacked(entry, true));
      if (action === "copy_path") {
        navigator.clipboard.writeText(entry.path);
        return;
      }
      if (action === "rename") {
        const nextName = await prompt({
          title: t("sftp.renameTitle"),
          label: t("sftp.renameLabel"),
          defaultValue: entry.name,
        });
        if (!nextName?.trim() || nextName.trim() === entry.name) return;
        const parent = cwd === "/" ? "" : cwd;
        await api.sftpFileAction(sessionId, "rename", entry.path, `${parent}/${nextName.trim()}`);
      } else if (action === "chmod") {
        const mode = await prompt({
          title: t("sftp.chmodTitle"),
          label: t("sftp.chmodLabel", { name: entry.name }),
          defaultValue: "644",
          placeholder: t("sftp.chmodPlaceholder"),
        });
        if (!mode?.trim()) return;
        await api.sftpFileAction(sessionId, "chmod", entry.path, mode.trim());
      } else if (action === "delete") {
        const ok = await confirm({
          title: t("sftp.deleteTitle"),
          message: t("sftp.deleteMsg", {
            kind: entry.isDir ? t("sftp.folderWord") : t("sftp.fileWord"),
            name: entry.name,
          }),
          confirmText: t("common.delete"),
          danger: true,
        });
        if (!ok) return;
        await api.sftpFileAction(sessionId, "delete", entry.path);
      } else if (action === "tar") {
        await api.sftpFileAction(sessionId, "tar", entry.path);
      }
      dirCacheRef.current.delete(cwd);
      await loadDir(cwd, { bypassCache: true });
    } catch (e) {
      setError(String(e));
    }
  };

  const handleEntryOpen = (entry: RemoteFileEntry) => {
    if (entry.isDir) {
      loadDir(entry.path, { resolveSymlink: entry.isSymlink });
    } else {
      handleDownload(entry, false);
    }
  };

  const handleEntryContextMenu = (e: React.MouseEvent, entry: RemoteFileEntry) => {
    e.preventDefault();
    e.stopPropagation();
    setSelectedPath(entry.path);
    setContextMenuPos({ left: e.clientX, top: e.clientY });
    setContextMenu({ x: e.clientX, y: e.clientY, entry });
  };

  const filteredVisitedPaths = useMemo(() => {
    const q = pathHistoryFilter.trim().toLowerCase();
    if (!q) return visitedPaths;
    return visitedPaths.filter((p) => p.toLowerCase().includes(q));
  }, [visitedPaths, pathHistoryFilter]);

  return (
    <div
      className="flex h-full flex-col bg-white text-xs dark:bg-slate-900"
      onClick={() => setContextMenu(null)}
    >
      {/* Address & action bar */}
      <div className="flex items-center gap-1.5 border-b border-slate-200 px-2 py-1 dark:border-slate-700">
        {onToggleShowTree && (
          <button
            title={showTree ? t("sftp.hideTree") : t("sftp.showTree")}
            onClick={onToggleShowTree}
            className={`rounded p-1 ${
              showTree
                ? "bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300"
                : "text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            }`}
          >
            <FolderTree className="h-3.5 w-3.5" />
          </button>
        )}
        <input
          value={pathInput}
          onChange={(e) => setPathInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") loadDir(pathInput);
          }}
          className="min-w-0 flex-1 rounded border border-slate-300 px-2 py-0.5 font-mono text-xs dark:border-slate-600 dark:bg-slate-800"
        />
        {/* Visited path history button & searchable popover */}
        <div ref={historyBtnRef} className="relative shrink-0">
          <button
            onClick={() => {
              setPathHistoryOpen((v) => !v);
              setPathHistoryFilter("");
            }}
            className={`rounded border px-2 py-0.5 text-xs ${
              pathHistoryOpen
                ? "border-sky-500 bg-sky-50 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300"
                : "border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
            }`}
          >
            {t("sftp.historyBtn")}
          </button>
          {pathHistoryOpen && (
            <div className="absolute right-0 top-7 z-40 flex w-72 flex-col overflow-hidden rounded-lg border border-slate-300 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-800">
              <div className="border-b border-slate-200 p-1.5 dark:border-slate-700">
                <div className="relative flex items-center">
                  <Search className="pointer-events-none absolute left-2 h-3 w-3 text-slate-400" />
                  <input
                    autoFocus
                    value={pathHistoryFilter}
                    onChange={(e) => setPathHistoryFilter(e.target.value)}
                    placeholder={t("sftp.searchHistoryPlaceholder")}
                    className="w-full rounded border border-slate-300 bg-slate-50 py-1 pl-6 pr-6 font-mono text-[11px] outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-900"
                  />
                  {pathHistoryFilter && (
                    <button
                      onClick={() => setPathHistoryFilter("")}
                      className="absolute right-1.5 rounded p-0.5 text-slate-400 hover:text-slate-600"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
              <div className="max-h-48 overflow-y-auto p-1">
                {filteredVisitedPaths.length === 0 ? (
                  <div className="py-3 text-center text-[11px] text-slate-400">
                    {t("sftp.noMatchingPaths")}
                  </div>
                ) : (
                  filteredVisitedPaths.map((p) => (
                    <button
                      key={p}
                      title={p}
                      onClick={() => {
                        setPathHistoryOpen(false);
                        loadDir(p);
                      }}
                      className="block w-full truncate rounded px-2 py-1 text-left font-mono text-[11px] hover:bg-sky-50 dark:hover:bg-slate-700"
                    >
                      {p}
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
        <button
          title={t("sftp.parentDir")}
          onClick={goParent}
          className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <ArrowUp className="h-3.5 w-3.5" />
        </button>
        <button
          title={t("common.refresh")}
          onClick={() => {
            dirCacheRef.current.delete(cwd);
            loadDir(cwd, { bypassCache: true });
          }}
          className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
        {onToggleFollowCwd && (
          <button
            title={
              followTerminalCwd
                ? t("sftp.followCwdOn")
                : t("sftp.followCwdOff")
            }
            onClick={onToggleFollowCwd}
            className={`rounded p-1 ${
              followTerminalCwd
                ? "bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300"
                : "text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            <Link2 className="h-3.5 w-3.5" />
          </button>
        )}
        {onChangeViewMode && (
          <div
            className="inline-flex shrink-0 overflow-hidden rounded border border-slate-300 dark:border-slate-600"
            role="group"
            aria-label={t("sftp.viewModeAria")}
          >
            <button
              title={t("sftp.listView")}
              onClick={() => onChangeViewMode("list")}
              className={`p-1 transition ${
                viewMode === "list"
                  ? "bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300"
                  : "text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              }`}
            >
              <LayoutList className="h-3.5 w-3.5" />
            </button>
            <button
              title={t("sftp.gridView")}
              onClick={() => onChangeViewMode("grid")}
              className={`border-l border-slate-300 p-1 transition dark:border-slate-600 ${
                viewMode === "grid"
                  ? "bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300"
                  : "text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        <button
          title={t("sftp.newFolder")}
          disabled={!connected}
          onClick={async () => {
            const name = await prompt({
              title: t("sftp.newFolder"),
              label: t("sftp.newFolderLabel", { cwd }),
              placeholder: t("sftp.newFolderPlaceholder"),
            });
            if (!name?.trim()) return;
            const full = cwd === "/" ? `/${name.trim()}` : `${cwd}/${name.trim()}`;
            try {
              await api.sftpFileAction(sessionId, "mkdir", full);
              dirCacheRef.current.delete(cwd);
              loadDir(cwd, { bypassCache: true });
            } catch (e) {
              setError(String(e));
            }
          }}
          className="rounded p-1 hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <button
          title={t("sftp.newFile")}
          disabled={!connected}
          onClick={async () => {
            const name = await prompt({
              title: t("sftp.newFile"),
              label: t("sftp.newFileLabel", { cwd }),
              placeholder: t("sftp.newFilePlaceholder"),
            });
            if (!name?.trim()) return;
            const full = cwd === "/" ? `/${name.trim()}` : `${cwd}/${name.trim()}`;
            try {
              await api.sftpFileAction(sessionId, "touch", full);
              dirCacheRef.current.delete(cwd);
              loadDir(cwd, { bypassCache: true });
            } catch (e) {
              setError(String(e));
            }
          }}
          className="rounded p-1 hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800"
        >
          <FilePlus className="h-3.5 w-3.5" />
        </button>
        <button
          title={t("sftp.uploadFileTooltip")}
          disabled={!connected}
          onClick={handleUploadPick}
          className="inline-flex items-center gap-1 rounded bg-sky-600 px-2 py-0.5 text-white hover:bg-sky-700 disabled:opacity-40"
        >
          <Upload className="h-3 w-3" />
          {t("sftp.uploadFileBtn")}
        </button>
        <button
          title={t("sftp.uploadFolderTooltip")}
          disabled={!connected}
          onClick={handleUploadFolderPick}
          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-0.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <FolderUp className="h-3 w-3 text-amber-500" />
          {t("sftp.uploadFolderBtn")}
        </button>
        <button
          title={t("sftp.uploadPackedTooltip")}
          disabled={!connected}
          onClick={() => handleUploadPacked(true)}
          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-0.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <Package className="h-3 w-3 text-violet-500" />
          {t("sftp.uploadPackedBtn")}
        </button>
      </div>

      {warning && (
        <div className="flex items-center gap-1.5 border-b border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          {warning}
        </div>
      )}
      {error && (
        <div className="flex items-center gap-1.5 border-b border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          {error}
        </div>
      )}

      {/* Split body: Left Directory Tree + Right File List/Grid */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {showTree && (
          <>
            <div
              style={{ width: localTreeWidth }}
              className="h-full shrink-0 border-r border-slate-200 dark:border-slate-700"
            >
              <SftpDirectoryTree
                cwd={cwd}
                connected={connected}
                treeChildrenByPath={treeChildrenByPath}
                expandedPaths={expandedPaths}
                loadingPaths={loadingTreePaths}
                onToggleExpand={handleToggleExpand}
                onSelectDir={(path) => loadDir(path)}
              />
            </div>
            <div
              onMouseDown={startTreeResize}
              title={t("sftp.resizeTreeTooltip")}
              className="flex w-1.5 shrink-0 cursor-col-resize items-center justify-center bg-slate-100 transition hover:bg-sky-400/60 dark:bg-slate-800"
            >
              <span className="h-5 w-0.5 rounded bg-slate-300 dark:bg-slate-600" />
            </div>
          </>
        )}
        <SftpFileListView
          connected={connected}
          loading={loading}
          entries={entries}
          viewMode={viewMode}
          selectedPath={selectedPath}
          onSelectPath={setSelectedPath}
          onOpenEntry={handleEntryOpen}
          onContextMenu={handleEntryContextMenu}
        />
      </div>

      {/* Right-click context menu */}
      {contextMenu && (
        <div
          ref={contextMenuRef}
          style={{ top: contextMenuPos.top, left: contextMenuPos.left }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onMouseDown={(e) => e.stopPropagation()}
          className="fixed z-[120] max-h-[calc(100vh-16px)] w-44 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-xl dark:border-slate-700 dark:bg-slate-800"
        >
          {[
            {
              id: "download",
              label: contextMenu.entry.isDir ? t("sftp.ctxDownloadFolder") : t("sftp.ctxDownload"),
              icon: Download,
            },
            { id: "download_to", label: t("sftp.ctxDownloadTo") },
            { id: "download_packed", label: t("sftp.ctxDownloadPacked") },
            { id: "download_packed_to", label: t("sftp.ctxDownloadPackedTo") },
            { id: "copy_path", label: t("sftp.ctxCopyPath") },
            { id: "rename", label: t("sftp.ctxRename") },
            { id: "chmod", label: t("sftp.ctxChmod") },
            { id: "tar", label: t("sftp.ctxRemoteTar") },
            { id: "delete", label: t("common.delete"), danger: true },
          ].map((m) => (
            <button
              key={m.id}
              onClick={() => runAction(m.id, contextMenu.entry)}
              className={`block w-full px-3 py-1 text-left text-xs hover:bg-sky-50 dark:hover:bg-slate-700 ${
                m.danger ? "text-rose-600" : ""
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
