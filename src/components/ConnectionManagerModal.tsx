import React, { useState } from "react";
import {
  X,
  Plus,
  FolderPlus,
  Search,
  Settings2,
  Trash2,
  Server,
  Folder,
  AlertTriangle,
  KeyRound,
} from "lucide-react";
import type { AuthMethod, ConnectionFolder, ConnectionProfile, TunnelRule } from "../types";
import { api } from "../services/tauriApi";
import { useDialog } from "./DialogProvider";

interface Props {
  open: boolean;
  folders: ConnectionFolder[];
  connections: ConnectionProfile[];
  closeOnConnect: boolean;
  onToggleCloseOnConnect: (val: boolean) => void;
  onClose: () => void;
  onConnect: (profile: ConnectionProfile) => void;
  onSaveConnection: (profile: ConnectionProfile) => Promise<void>;
  onDeleteConnection: (id: string) => Promise<void>;
  onCreateFolder: (name: string) => Promise<void>;
  onDeleteFolder: (id: string) => Promise<void>;
  onOpenSshImport: () => void;
}

const emptyProfile = (): ConnectionProfile => ({
  id: "",
  folderId: null,
  name: "",
  host: "",
  port: 22,
  username: "root",
  authMethod: "password",
  password: "",
  privateKeyPath: "",
  privateKeyPassphrase: "",
  remark: "",
  proxy: { enabled: false, proxyType: "socks5", host: "", port: 1080 },
  tunnels: [],
  advanced: {
    charset: "UTF-8",
    startupCommand: "",
    backspaceSequence: "del",
    deleteSequence: "vt220",
    keepaliveIntervalSecs: 30,
    disableMonitor: false,
  },
});

export const ConnectionManagerModal: React.FC<Props> = ({
  open,
  folders,
  connections,
  closeOnConnect,
  onToggleCloseOnConnect,
  onClose,
  onConnect,
  onSaveConnection,
  onDeleteConnection,
  onCreateFolder,
  onDeleteFolder,
  onOpenSshImport,
}) => {
  const { prompt, confirm } = useDialog();
  const [search, setSearch] = useState("");
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [editing, setEditing] = useState<ConnectionProfile | null>(null);
  const [editTab, setEditTab] = useState<"ssh" | "advanced" | "proxy" | "tunnels">("ssh");
  const [validationMsg, setValidationMsg] = useState<string | null>(null);

  if (!open) return null;

  const filtered = connections.filter((c) => {
    const matchFolder = !selectedFolderId || c.folderId === selectedFolderId;
    const matchQuery =
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      c.host.toLowerCase().includes(search.toLowerCase()) ||
      c.username.toLowerCase().includes(search.toLowerCase());
    return matchFolder && matchQuery;
  });

  const handleSave = async () => {
    if (!editing) return;
    if (!editing.host.trim()) {
      setValidationMsg("请输入主机地址");
      return;
    }
    const payload: ConnectionProfile = {
      ...editing,
      name: editing.name.trim() || editing.host.trim(),
    };
    await onSaveConnection(payload);
    setEditing(null);
    setValidationMsg(null);
  };

  const addTunnelRule = () => {
    if (!editing) return;
    const rule: TunnelRule = {
      id: crypto.randomUUID(),
      name: `转发-${editing.tunnels.length + 1}`,
      tunnelType: "local",
      bindHost: "127.0.0.1",
      bindPort: 8080,
      targetHost: "127.0.0.1",
      targetPort: 80,
      enabled: true,
    };
    setEditing({ ...editing, tunnels: [...editing.tunnels, rule] });
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/30 backdrop-blur-[1px]">
      <div className="flex h-[540px] max-h-[92vh] w-[760px] max-w-[95vw] flex-col overflow-hidden rounded-lg border border-slate-300 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        {/* Title bar */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-700 dark:bg-slate-800">
          <span className="text-sm font-semibold">连接管理器</span>
          <button onClick={onClose} className="rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 dark:border-slate-700">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                setEditing({ ...emptyProfile(), folderId: selectedFolderId });
                setEditTab("ssh");
                setValidationMsg(null);
              }}
              className="inline-flex items-center gap-1 rounded bg-sky-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-700"
            >
              <Plus className="h-3.5 w-3.5" />
              新建 SSH 连接
            </button>
            <button
              onClick={async () => {
                const name = await prompt({
                  title: "新建连接文件夹",
                  label: "请输入文件夹名称：",
                  placeholder: "例如：生产服务器",
                });
                if (name?.trim()) onCreateFolder(name.trim());
              }}
              className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              新建文件夹
            </button>
            <button
              onClick={onOpenSshImport}
              className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800"
            >
              <KeyRound className="h-3.5 w-3.5 text-sky-600" />
              导入 ~/.ssh
            </button>
          </div>
          <div className="relative w-56">
            <Search className="pointer-events-none absolute left-2 top-1.5 h-3.5 w-3.5 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索主机、名称或用户名..."
              className="w-full rounded border border-slate-300 bg-white py-1 pl-7 pr-2 text-xs outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-800"
            />
          </div>
        </div>

        {/* List */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Folder filter sidebar */}
          <div className="w-40 shrink-0 overflow-y-auto border-r border-slate-200 bg-slate-50/60 p-2 dark:border-slate-700 dark:bg-slate-800/40">
            <button
              onClick={() => setSelectedFolderId(null)}
              className={`mb-1 flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs ${
                selectedFolderId === null
                  ? "bg-sky-100 font-medium text-sky-700 dark:bg-sky-900/50 dark:text-sky-300"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              <span>全部连接</span>
              <span className="text-[10px] text-slate-400">{connections.length}</span>
            </button>
            {folders.map((folder) => (
              <div
                key={folder.id}
                onClick={() => setSelectedFolderId(folder.id)}
                className={`group mb-0.5 flex cursor-pointer items-center justify-between gap-1 rounded px-2 py-1 text-xs ${
                  selectedFolderId === folder.id
                    ? "bg-sky-100 font-medium text-sky-700 dark:bg-sky-900/50 dark:text-sky-300"
                    : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                  <span className="truncate">{folder.name}</span>
                </span>
                <button
                  title="删除文件夹"
                  onClick={async (e) => {
                    e.stopPropagation();
                    const ok = await confirm({
                      title: "删除文件夹",
                      message: `确认删除文件夹「${folder.name}」吗？（其中连接将移至未分组）`,
                      confirmText: "删除",
                      danger: true,
                    });
                    if (ok) {
                      if (selectedFolderId === folder.id) setSelectedFolderId(null);
                      onDeleteFolder(folder.id);
                    }
                  }}
                  className="rounded p-0.5 text-rose-500 opacity-0 hover:bg-rose-100 group-hover:opacity-100 dark:hover:bg-rose-900/40"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-2">
          {filtered.map((conn) => (
            <div
              key={conn.id}
              onDoubleClick={() => {
                onConnect(conn);
                if (closeOnConnect) onClose();
              }}
              className="group grid cursor-pointer grid-cols-12 items-center rounded px-2.5 py-1.5 text-xs hover:bg-sky-50 dark:hover:bg-slate-800"
            >
              <div className="col-span-4 flex items-center gap-2 font-medium">
                <Server className="h-3.5 w-3.5 text-sky-600" />
                <span className="truncate">{conn.name}</span>
              </div>
              <div className="col-span-4 truncate font-mono text-slate-500">{conn.host}</div>
              <div className="col-span-1 font-mono text-slate-500">{conn.port}</div>
              <div className="col-span-2 truncate text-slate-500">{conn.username}</div>
              <div className="col-span-1 flex justify-end gap-1 opacity-0 group-hover:opacity-100">
                <button
                  title="编辑"
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditing({ ...conn });
                    setEditTab("ssh");
                    setValidationMsg(null);
                  }}
                  className="rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                </button>
                <button
                  title="删除"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteConnection(conn.id);
                  }}
                  className="rounded p-1 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-900/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
          <label className="flex cursor-pointer items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={closeOnConnect}
              onChange={(e) => onToggleCloseOnConnect(e.target.checked)}
            />
            连接后关闭窗口
          </label>
          <span className="text-slate-400">双击条目建立 SSH 会话</span>
        </div>
      </div>

      {/* Sub-modal: Edit / New Connection */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35">
          <div className="flex h-[500px] max-h-[90vh] w-[660px] max-w-[94vw] flex-col overflow-hidden rounded-lg border border-slate-300 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-700 dark:bg-slate-800">
              <span className="text-sm font-semibold">
                {editing.id ? `${editing.name} - 编辑` : "新建 SSH 连接"}
              </span>
              <button onClick={() => setEditing(null)} className="rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-700">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-1 overflow-hidden">
              {/* Left nav */}
              <div className="w-32 border-r border-slate-200 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-800/60">
                {[
                  { id: "ssh", label: "SSH 连接" },
                  { id: "advanced", label: "高级" },
                  { id: "proxy", label: "代理服务器" },
                  { id: "tunnels", label: "隧道" },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setEditTab(t.id as typeof editTab)}
                    className={`mb-1 w-full rounded px-2.5 py-1.5 text-left text-xs ${
                      editTab === t.id
                        ? "bg-sky-600 font-medium text-white"
                        : "text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Right form */}
              <div className="flex-1 overflow-y-auto p-4 text-xs">
                {validationMsg && (
                  <div className="mb-3 flex items-center gap-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    {validationMsg}
                  </div>
                )}

                {editTab === "ssh" && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-12 items-center gap-2">
                      <label className="col-span-2 text-right text-slate-500">名称</label>
                      <input
                        value={editing.name}
                        onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                        placeholder="如 hk.glqyu.cn"
                        className="col-span-6 rounded border border-slate-300 px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                      />
                      <label className="col-span-1 text-right text-slate-500">分组</label>
                      <select
                        value={editing.folderId ?? ""}
                        onChange={(e) =>
                          setEditing({ ...editing, folderId: e.target.value || null })
                        }
                        className="col-span-3 rounded border border-slate-300 px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                      >
                        <option value="">未分组</option>
                        {folders.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-12 items-center gap-2">
                      <label className="col-span-2 text-right text-slate-500">主机</label>
                      <input
                        value={editing.host}
                        onChange={(e) => setEditing({ ...editing, host: e.target.value })}
                        placeholder="IP 或域名"
                        className="col-span-7 rounded border border-slate-300 px-2 py-1 font-mono dark:border-slate-600 dark:bg-slate-800"
                      />
                      <label className="col-span-1 text-right text-slate-500">端口</label>
                      <input
                        type="number"
                        value={editing.port}
                        onChange={(e) =>
                          setEditing({ ...editing, port: Number(e.target.value) || 22 })
                        }
                        className="col-span-2 rounded border border-slate-300 px-2 py-1 font-mono dark:border-slate-600 dark:bg-slate-800"
                      />
                    </div>

                    <div className="border-t border-slate-200 pt-3 dark:border-slate-700">
                      <div className="mb-2 font-medium text-slate-600 dark:text-slate-300">认证</div>
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-12 items-center gap-2">
                          <label className="col-span-2 text-right text-slate-500">方式</label>
                          <select
                            value={editing.authMethod}
                            onChange={(e) =>
                              setEditing({ ...editing, authMethod: e.target.value as AuthMethod })
                            }
                            className="col-span-5 rounded border border-slate-300 px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                          >
                            <option value="password">密码</option>
                            <option value="public_key">公钥</option>
                            <option value="keyboard_interactive">KeyboardInteractive</option>
                          </select>
                        </div>
                        <div className="grid grid-cols-12 items-center gap-2">
                          <label className="col-span-2 text-right text-slate-500">用户名</label>
                          <input
                            value={editing.username}
                            onChange={(e) => setEditing({ ...editing, username: e.target.value })}
                            className="col-span-10 rounded border border-slate-300 px-2 py-1 font-mono dark:border-slate-600 dark:bg-slate-800"
                          />
                        </div>
                        {editing.authMethod !== "public_key" ? (
                          <div className="grid grid-cols-12 items-center gap-2">
                            <label className="col-span-2 text-right text-slate-500">密码</label>
                            <input
                              type="password"
                              value={editing.password ?? ""}
                              onChange={(e) => setEditing({ ...editing, password: e.target.value })}
                              className="col-span-10 rounded border border-slate-300 px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                            />
                          </div>
                        ) : (
                          <>
                            <div className="grid grid-cols-12 items-center gap-2">
                              <label className="col-span-2 text-right text-slate-500">私钥</label>
                              <input
                                value={editing.privateKeyPath ?? ""}
                                onChange={(e) =>
                                  setEditing({ ...editing, privateKeyPath: e.target.value })
                                }
                                placeholder="~/.ssh/id_ed25519"
                                className="col-span-8 rounded border border-slate-300 px-2 py-1 font-mono dark:border-slate-600 dark:bg-slate-800"
                              />
                              <button
                                onClick={async () => {
                                  const p = await api.pickFile("选择 SSH 私钥文件");
                                  if (p) setEditing({ ...editing, privateKeyPath: p });
                                }}
                                className="col-span-2 rounded border border-slate-300 py-1 hover:bg-slate-50 dark:border-slate-600"
                              >
                                浏览...
                              </button>
                            </div>
                            <div className="grid grid-cols-12 items-center gap-2">
                              <label className="col-span-2 text-right text-slate-500">口令</label>
                              <input
                                type="password"
                                value={editing.privateKeyPassphrase ?? ""}
                                onChange={(e) =>
                                  setEditing({ ...editing, privateKeyPassphrase: e.target.value })
                                }
                                placeholder="私钥无口令可留空"
                                className="col-span-10 rounded border border-slate-300 px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                              />
                            </div>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-12 items-start gap-2 pt-2">
                      <label className="col-span-2 pt-1 text-right text-slate-500">备注</label>
                      <textarea
                        rows={2}
                        value={editing.remark}
                        onChange={(e) => setEditing({ ...editing, remark: e.target.value })}
                        className="col-span-10 rounded border border-slate-300 px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                      />
                    </div>
                  </div>
                )}

                {editTab === "advanced" && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-12 items-center gap-2">
                      <label className="col-span-3 text-right text-slate-500">字符编码</label>
                      <select
                        value={editing.advanced.charset}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            advanced: { ...editing.advanced, charset: e.target.value },
                          })
                        }
                        className="col-span-5 rounded border border-slate-300 px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                      >
                        <option value="UTF-8">UTF-8</option>
                        <option value="GBK">GBK</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-12 items-center gap-2">
                      <label className="col-span-3 text-right text-slate-500">登录时执行命令</label>
                      <input
                        value={editing.advanced.startupCommand}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            advanced: { ...editing.advanced, startupCommand: e.target.value },
                          })
                        }
                        placeholder="如 cd /srv && ls"
                        className="col-span-9 rounded border border-slate-300 px-2 py-1 font-mono dark:border-slate-600 dark:bg-slate-800"
                      />
                    </div>
                    <div className="grid grid-cols-12 items-center gap-2">
                      <label className="col-span-3 text-right text-slate-500">心跳间隔(秒)</label>
                      <input
                        type="number"
                        value={editing.advanced.keepaliveIntervalSecs}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            advanced: {
                              ...editing.advanced,
                              keepaliveIntervalSecs: Number(e.target.value) || 30,
                            },
                          })
                        }
                        className="col-span-3 rounded border border-slate-300 px-2 py-1 font-mono dark:border-slate-600 dark:bg-slate-800"
                      />
                    </div>
                    <div className="pl-28">
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={editing.advanced.disableMonitor}
                          onChange={(e) =>
                            setEditing({
                              ...editing,
                              advanced: { ...editing.advanced, disableMonitor: e.target.checked },
                            })
                          }
                        />
                        无权限或受限主机禁用左侧性能监控采集
                      </label>
                    </div>
                  </div>
                )}

                {editTab === "proxy" && (
                  <div className="space-y-3">
                    <label className="flex items-center gap-2 font-medium">
                      <input
                        type="checkbox"
                        checked={editing.proxy.enabled}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            proxy: { ...editing.proxy, enabled: e.target.checked },
                          })
                        }
                      />
                      启用代理服务器（适配本地 Mihomo / Clash SOCKS5 或 HTTP 代理）
                    </label>
                    <div className="grid grid-cols-12 items-center gap-2">
                      <label className="col-span-2 text-right text-slate-500">类型</label>
                      <select
                        value={editing.proxy.proxyType}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            proxy: {
                              ...editing.proxy,
                              proxyType: e.target.value as "http" | "socks5",
                            },
                          })
                        }
                        className="col-span-4 rounded border border-slate-300 px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                      >
                        <option value="socks5">SOCKS5</option>
                        <option value="http">HTTP CONNECT</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-12 items-center gap-2">
                      <label className="col-span-2 text-right text-slate-500">代理主机</label>
                      <input
                        value={editing.proxy.host}
                        onChange={(e) =>
                          setEditing({ ...editing, proxy: { ...editing.proxy, host: e.target.value } })
                        }
                        placeholder="127.0.0.1"
                        className="col-span-6 rounded border border-slate-300 px-2 py-1 font-mono dark:border-slate-600 dark:bg-slate-800"
                      />
                      <label className="col-span-1 text-right text-slate-500">端口</label>
                      <input
                        type="number"
                        value={editing.proxy.port}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            proxy: { ...editing.proxy, port: Number(e.target.value) || 7890 },
                          })
                        }
                        className="col-span-3 rounded border border-slate-300 px-2 py-1 font-mono dark:border-slate-600 dark:bg-slate-800"
                      />
                    </div>
                    <div className="grid grid-cols-12 items-center gap-2">
                      <label className="col-span-2 text-right text-slate-500">用户名</label>
                      <input
                        value={editing.proxy.username ?? ""}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            proxy: { ...editing.proxy, username: e.target.value },
                          })
                        }
                        placeholder="可选"
                        className="col-span-4 rounded border border-slate-300 px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                      />
                      <label className="col-span-2 text-right text-slate-500">密码</label>
                      <input
                        type="password"
                        value={editing.proxy.password ?? ""}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            proxy: { ...editing.proxy, password: e.target.value },
                          })
                        }
                        placeholder="可选"
                        className="col-span-4 rounded border border-slate-300 px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                      />
                    </div>
                  </div>
                )}

                {editTab === "tunnels" && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">SSH 端口转发隧道列表</span>
                      <button
                        onClick={addTunnelRule}
                        className="rounded bg-sky-600 px-2.5 py-1 text-white hover:bg-sky-700"
                      >
                        + 添加规则
                      </button>
                    </div>
                    {editing.tunnels.length === 0 ? (
                      <div className="rounded border border-dashed border-slate-300 p-6 text-center text-slate-400">
                        暂无隧道规则
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {editing.tunnels.map((rule, idx) => (
                          <div
                            key={rule.id}
                            className="space-y-1.5 rounded border border-slate-200 p-2 dark:border-slate-700"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <label className="flex items-center gap-1.5">
                                <input
                                  type="checkbox"
                                  checked={rule.enabled}
                                  onChange={(e) => {
                                    const next = [...editing.tunnels];
                                    next[idx] = { ...rule, enabled: e.target.checked };
                                    setEditing({ ...editing, tunnels: next });
                                  }}
                                />
                                <span>启用</span>
                              </label>
                              <input
                                value={rule.name}
                                onChange={(e) => {
                                  const next = [...editing.tunnels];
                                  next[idx] = { ...rule, name: e.target.value };
                                  setEditing({ ...editing, tunnels: next });
                                }}
                                placeholder="规则名称"
                                className="flex-1 rounded border border-slate-300 px-1.5 py-0.5 dark:border-slate-600 dark:bg-slate-800"
                              />
                              <select
                                value={rule.tunnelType}
                                onChange={(e) => {
                                  const next = [...editing.tunnels];
                                  next[idx] = {
                                    ...rule,
                                    tunnelType: e.target.value as "local" | "dynamic",
                                  };
                                  setEditing({ ...editing, tunnels: next });
                                }}
                                className="rounded border border-slate-300 px-1.5 py-0.5 dark:border-slate-600 dark:bg-slate-800"
                              >
                                <option value="local">本地端口转发</option>
                                <option value="dynamic">动态 SOCKS5</option>
                              </select>
                              <button
                                onClick={() =>
                                  setEditing({
                                    ...editing,
                                    tunnels: editing.tunnels.filter((r) => r.id !== rule.id),
                                  })
                                }
                                className="text-rose-500 hover:underline"
                              >
                                删除
                              </button>
                            </div>
                            <div className="grid grid-cols-12 items-center gap-1.5">
                              <input
                                value={rule.bindHost}
                                onChange={(e) => {
                                  const next = [...editing.tunnels];
                                  next[idx] = { ...rule, bindHost: e.target.value };
                                  setEditing({ ...editing, tunnels: next });
                                }}
                                placeholder="本地监听地址"
                                className="col-span-3 rounded border border-slate-300 px-1.5 py-0.5 font-mono dark:border-slate-600 dark:bg-slate-800"
                              />
                              <input
                                type="number"
                                value={rule.bindPort}
                                onChange={(e) => {
                                  const next = [...editing.tunnels];
                                  next[idx] = { ...rule, bindPort: Number(e.target.value) };
                                  setEditing({ ...editing, tunnels: next });
                                }}
                                placeholder="本地端口"
                                className="col-span-2 rounded border border-slate-300 px-1.5 py-0.5 font-mono dark:border-slate-600 dark:bg-slate-800"
                              />
                              <span className="col-span-1 text-center text-slate-400">→</span>
                              {rule.tunnelType === "dynamic" ? (
                                <span className="col-span-6 text-slate-400">
                                  SOCKS5 动态目标由客户端请求指定
                                </span>
                              ) : (
                                <>
                                  <input
                                    value={rule.targetHost}
                                    onChange={(e) => {
                                      const next = [...editing.tunnels];
                                      next[idx] = { ...rule, targetHost: e.target.value };
                                      setEditing({ ...editing, tunnels: next });
                                    }}
                                    placeholder="目标主机"
                                    className="col-span-4 rounded border border-slate-300 px-1.5 py-0.5 font-mono dark:border-slate-600 dark:bg-slate-800"
                                  />
                                  <input
                                    type="number"
                                    value={rule.targetPort}
                                    onChange={(e) => {
                                      const next = [...editing.tunnels];
                                      next[idx] = { ...rule, targetPort: Number(e.target.value) };
                                      setEditing({ ...editing, tunnels: next });
                                    }}
                                    placeholder="目标端口"
                                    className="col-span-2 rounded border border-slate-300 px-1.5 py-0.5 font-mono dark:border-slate-600 dark:bg-slate-800"
                                  />
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-700 dark:bg-slate-800">
              <button
                onClick={() => setEditing(null)}
                className="rounded border border-slate-300 px-3.5 py-1 text-xs hover:bg-slate-100 dark:border-slate-600"
              >
                取消
              </button>
              <button
                onClick={handleSave}
                className="rounded bg-sky-600 px-4 py-1 text-xs font-medium text-white hover:bg-sky-700"
              >
                确定
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
