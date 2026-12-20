import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  RefreshCw,
  ArrowUp,
  Upload,
  FolderUp,
  Package,
  Download,
  Folder,
  FileText,
  FilePlus,
  AlertCircle,
  Plus,
  Link2,
  LayoutList,
  LayoutGrid,
} from "lucide-react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import type { RemoteFileEntry, SftpListResult, SftpViewMode } from "../types";
import { api, formatBytes, isTauriEnv } from "../services/tauriApi";
import { useDialog } from "./DialogProvider";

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

  const dirCacheRef = useRef<Map<string, SftpListResult>>(new Map());
  const prevCwdRef = useRef<string>("/");
  const lastSyncSeqRef = useRef<number>(0);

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
        } else {
          setPathInput(targetPath);
        }
      }

      setLoading(true);
      if (!silentOnError) setError(null);
      try {
        const res = await api.sftpListDir(sessionId, targetPath, resolveSymlink);
        dirCacheRef.current.set(res.cwd, res);
        setCwd((prev) => {
          if (prev && prev !== res.cwd) prevCwdRef.current = prev;
          return res.cwd;
        });
        setPathInput(res.cwd);
        setEntries(res.entries);
        setWarning(res.warning ?? null);
        setError(null);
      } catch (e) {
        if (!silentOnError) setError(String(e));
      } finally {
        setLoading(false);
      }
    },
    [sessionId]
  );

  useEffect(() => {
    if (connected) {
      loadDir();
    }
  }, [connected, loadDir]);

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

  // Native Tauri Drag-and-Drop upload only when this tab & Files sub-panel are active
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
      if (action === "download") {
        await handleDownload(entry, false);
        return;
      }
      if (action === "download_to") {
        await handleDownload(entry, true);
        return;
      }
      if (action === "download_packed") {
        await handleDownloadPacked(entry, false);
        return;
      }
      if (action === "download_packed_to") {
        await handleDownloadPacked(entry, true);
        return;
      }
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
      await loadDir(cwd);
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

  return (
    <div
      className="flex h-full flex-col bg-white text-xs dark:bg-slate-900"
      onClick={() => setContextMenu(null)}
    >
      {/* Address & action bar */}
      <div className="flex items-center gap-1.5 border-b border-slate-200 px-2 py-1 dark:border-slate-700">
        <input
          value={pathInput}
          onChange={(e) => setPathInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") loadDir(pathInput);
          }}
          className="flex-1 rounded border border-slate-300 px-2 py-0.5 font-mono text-xs dark:border-slate-600 dark:bg-slate-800"
        />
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
              loadDir(cwd);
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
              loadDir(cwd);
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

      {/* Warning banner if fallback mode active (replaces FinalShell's NPE crash!) */}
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

      {/* File List / Grid */}
      <div
        className="flex-1 overflow-y-auto"
        onClick={() => setSelectedPath(null)}
      >
        {!connected ? (
          <div className="flex h-full items-center justify-center text-slate-400">
            正在等待 SSH 会话就绪...
          </div>
        ) : !loading && entries.length === 0 ? (
          <div className="flex h-full items-center justify-center text-slate-400">
            当前目录为空
          </div>
        ) : viewMode === "grid" ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2 p-2.5">
            {entries.map((entry) => {
              const isSelected = selectedPath === entry.path;
              const tooltip = `${entry.name}\n类型: ${entry.isDir ? "文件夹" : "文件"}${
                entry.isSymlink ? " (符号链接)" : ""
              }\n大小: ${entry.isDir ? "-" : formatBytes(entry.size)}\n修改时间: ${
                entry.modifiedAt
              }\n权限: ${entry.permissions} (${entry.owner}:${entry.group})`;
              return (
                <div
                  key={entry.path}
                  title={tooltip}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedPath(entry.path);
                    setContextMenu(null);
                  }}
                  onDoubleClick={() => handleEntryOpen(entry)}
                  onContextMenu={(e) => handleEntryContextMenu(e, entry)}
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
                    {entry.isDir ? "文件夹" : formatBytes(entry.size)}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 bg-slate-50 text-slate-500 dark:bg-slate-800">
            <tr>
              <th className="px-2.5 py-1 font-medium">文件名</th>
              <th className="px-2 py-1 text-right font-medium">大小</th>
              <th className="px-2 py-1 font-medium">类型</th>
              <th className="px-2 py-1 font-medium">修改时间</th>
              <th className="px-2 py-1 font-mono font-medium">权限</th>
              <th className="px-2 py-1 font-medium">用户/组</th>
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
                  setSelectedPath(entry.path);
                  setContextMenu(null);
                }}
                onDoubleClick={() => handleEntryOpen(entry)}
                onContextMenu={(e) => handleEntryContextMenu(e, entry)}
                className={`cursor-pointer ${
                  isSelected
                    ? "bg-sky-100/80 dark:bg-sky-900/35"
                    : "hover:bg-sky-50 dark:hover:bg-slate-800/80"
                }`}
              >
                <td className="flex items-center gap-1.5 px-2.5 py-1 font-medium">
                  {entry.isDir ? (
                    <Folder className="h-3.5 w-3.5 text-amber-500" />
                  ) : (
                    <FileText className="h-3.5 w-3.5 text-slate-400" />
                  )}
                  <span className="truncate">{entry.name}</span>
                </td>
                <td className="px-2 py-1 text-right font-mono text-slate-500">
                  {entry.isDir ? "-" : formatBytes(entry.size)}
                </td>
                <td className="px-2 py-1 text-slate-500">{entry.isDir ? "文件夹" : "文件"}</td>
                <td className="px-2 py-1 font-mono text-slate-500">{entry.modifiedAt}</td>
                <td className="px-2 py-1 font-mono text-slate-500">{entry.permissions}</td>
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
