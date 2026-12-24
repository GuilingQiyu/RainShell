import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
              .catch((e) => setError(`上传失败: ${e}`));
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
    const file = await api.pickFile("选择要上传的本地文件");
    if (!file) return;
    try {
      await api.sftpUpload(sessionId, file, cwd);
      await loadDir(cwd);
    } catch (e) {
      setError(String(e));
    }
  };

  const handleUploadFolderPick = async () => {
    const dir = await api.pickDirectory("选择要直接上传的本地文件夹");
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
      ? await api.pickDirectory("选择要打包上传的文件夹")
      : await api.pickFile("选择要打包上传的文件");
    if (!localPath) return;

    const name = localPath.split(/[\\/]/).pop() || localPath;
    const { confirmed, checked } = await confirmWithOption({
      title: "打包上传 (.tar.gz)",
      message: `将压缩打包「${name}」后上传至 ${cwd}`,
      confirmText: "开始上传",
      checkboxLabel: "上传完成后自动在远端解压并清理 .tar.gz 包",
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
    const targetDir = customDir ? await api.pickDirectory("选择下载文件夹") : downloadDir;
    if (!targetDir) return;
    try {
      await api.sftpDownload(sessionId, entry.path, targetDir);
    } catch (e) {
      setError(String(e));
    }
  };

  const handleDownloadPacked = async (entry: RemoteFileEntry, customDir?: boolean) => {
    const targetDir = customDir ? await api.pickDirectory("选择保存压缩包的目录") : downloadDir;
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
          title: "重命名",
          label: "请输入新的名称：",
          defaultValue: entry.name,
        });
        if (!nextName?.trim() || nextName.trim() === entry.name) return;
        const parent = cwd === "/" ? "" : cwd;
        await api.sftpFileAction(sessionId, "rename", entry.path, `${parent}/${nextName.trim()}`);
      } else if (action === "chmod") {
        const mode = await prompt({
          title: "修改权限 (chmod)",
          label: `为「${entry.name}」设置八进制权限：`,
          defaultValue: "644",
          placeholder: "如 755 或 644",
        });
        if (!mode?.trim()) return;
        await api.sftpFileAction(sessionId, "chmod", entry.path, mode.trim());
      } else if (action === "delete") {
        const ok = await confirm({
          title: "删除确认",
          message: `确认永久删除 ${entry.isDir ? "文件夹" : "文件"}「${entry.name}」吗？此操作不可撤销。`,
          confirmText: "删除",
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
    setSelectedPath(entry.path);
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
            title={showTree ? "隐藏左侧目录树" : "显示左侧目录树"}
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
            历史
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
                    placeholder="搜索已访问路径..."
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
                    暂无匹配路径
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
          title="上级目录"
          onClick={goParent}
          className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <ArrowUp className="h-3.5 w-3.5" />
        </button>
        <button
          title="刷新"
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
                ? "终端 cd 目录自动跟随已开启（点击关闭）"
                : "终端 cd 目录自动跟随已关闭（点击开启）"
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
            aria-label="文件列表视图切换"
          >
            <button
              title="列表视图"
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
              title="网格视图"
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
          title="新建文件夹"
          disabled={!connected}
          onClick={async () => {
            const name = await prompt({
              title: "新建文件夹",
              label: `在 ${cwd} 下创建文件夹：`,
              placeholder: "请输入文件夹名称",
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
          title="新建空文件"
          disabled={!connected}
          onClick={async () => {
            const name = await prompt({
              title: "新建空文件",
              label: `在 ${cwd} 下创建文件：`,
              placeholder: "请输入文件名称",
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
          title="上传文件 (或直接拖拽文件/文件夹到列表)"
          disabled={!connected}
          onClick={handleUploadPick}
          className="inline-flex items-center gap-1 rounded bg-sky-600 px-2 py-0.5 text-white hover:bg-sky-700 disabled:opacity-40"
        >
          <Upload className="h-3 w-3" />
          传文件
        </button>
        <button
          title="直接递归上传本地文件夹"
          disabled={!connected}
          onClick={handleUploadFolderPick}
          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-0.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <FolderUp className="h-3 w-3 text-amber-500" />
          传文件夹
        </button>
        <button
          title="将本地文件夹压缩打包为 .tar.gz 上传（可选自动解压）"
          disabled={!connected}
          onClick={() => handleUploadPacked(true)}
          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-0.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <Package className="h-3 w-3 text-violet-500" />
          打包上传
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
              title="拖拽调整目录树宽度"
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
          style={{ top: contextMenu.y, left: contextMenu.x }}
          className="fixed z-50 w-44 rounded-lg border border-slate-200 bg-white py-1 shadow-xl dark:border-slate-700 dark:bg-slate-800"
        >
          {[
            {
              id: "download",
              label: contextMenu.entry.isDir ? "下载文件夹" : "下载",
              icon: Download,
            },
            { id: "download_to", label: "下载到..." },
            { id: "download_packed", label: "打包下载 (.tar.gz)" },
            { id: "download_packed_to", label: "打包下载到..." },
            { id: "copy_path", label: "复制完整路径" },
            { id: "rename", label: "重命名" },
            { id: "chmod", label: "修改权限 (chmod)" },
            { id: "tar", label: "远端打包 (.tar.gz)" },
            { id: "delete", label: "删除", danger: true },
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
