import React, { useState } from "react";
import { X, Plus, Trash2, AlertTriangle } from "lucide-react";
import type {
  AuthMethod,
  ConnectionFolder,
  ConnectionProfile,
  TunnelRule,
} from "../../types";
import { api } from "../../services/tauriApi";

interface Props {
  editing: ConnectionProfile;
  folders: ConnectionFolder[];
  onChange: (next: ConnectionProfile) => void;
  onClose: () => void;
  onSave: (profile: ConnectionProfile) => Promise<void>;
}

export const ConnectionEditModal: React.FC<Props> = ({
  editing,
  folders,
  onChange,
  onClose,
  onSave,
}) => {
  const [editTab, setEditTab] = useState<"ssh" | "advanced" | "proxy" | "tunnels">("ssh");
  const [validationMsg, setValidationMsg] = useState<string | null>(null);

  const setEditing = (next: ConnectionProfile | null) => {
    if (!next) onClose();
    else onChange(next);
  };

  const handleSave = async () => {
    setValidationMsg(null);
    if (!editing.host.trim()) {
      setValidationMsg("请填写主机地址");
      return;
    }
    if (!editing.username.trim()) {
      setValidationMsg("请填写用户名");
      return;
    }
    if (
      editing.authMethod === "public_key" &&
      !editing.privateKeyPath?.trim()
    ) {
      setValidationMsg("公钥认证需要选择私钥文件路径");
      return;
    }
    await onSave({
      ...editing,
      name: editing.name.trim() || editing.host.trim(),
    });
    onClose();
  };

  const addTunnelRule = () => {
    const rule: TunnelRule = {
      id: crypto.randomUUID(),
      name: `转发规则 ${editing.tunnels.length + 1}`,
      tunnelType: "local",
      bindHost: "127.0.0.1",
      bindPort: 8080 + editing.tunnels.length,
      targetHost: "127.0.0.1",
      targetPort: 80,
      enabled: true,
    };
    onChange({ ...editing, tunnels: [...editing.tunnels, rule] });
  };

  return (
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
              <div className="w-36 shrink-0 border-r border-slate-200 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-800/60">
                {[
                  { id: "ssh", label: "SSH 连接" },
                  { id: "advanced", label: "高级" },
                  { id: "proxy", label: "代理服务器" },
                  { id: "tunnels", label: "SSH 端口转发" },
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
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-medium text-slate-800 dark:text-slate-100">
                          SSH 端口转发
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          将本机（客户端）监听端口的流量经由当前 SSH 服务端转发至远端可见目标
                        </div>
                      </div>
                      <button
                        onClick={addTunnelRule}
                        className="shrink-0 rounded bg-sky-600 px-2.5 py-1 text-white hover:bg-sky-700"
                      >
                        + 添加规则
                      </button>
                    </div>
                    {editing.tunnels.length === 0 ? (
                      <div className="rounded border border-dashed border-slate-300 p-6 text-center text-slate-400 dark:border-slate-700">
                        暂无 SSH 端口转发规则
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {editing.tunnels.map((rule, idx) => (
                          <div
                            key={rule.id}
                            className="space-y-2 rounded-lg border border-slate-200 p-2.5 dark:border-slate-700"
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
                                <option value="local">本地转发 (-L)：本机 → 远端目标</option>
                                <option value="dynamic">动态代理 (-D)：本机 SOCKS5 → 经由远端访问</option>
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
                            <div className="grid grid-cols-12 items-end gap-1.5">
                              <div className="col-span-3">
                                <label className="mb-0.5 block text-[10px] text-slate-400">
                                  本机监听地址
                                </label>
                                <input
                                  value={rule.bindHost}
                                  onChange={(e) => {
                                    const next = [...editing.tunnels];
                                    next[idx] = { ...rule, bindHost: e.target.value };
                                    setEditing({ ...editing, tunnels: next });
                                  }}
                                  placeholder="127.0.0.1"
                                  className="w-full rounded border border-slate-300 px-1.5 py-0.5 font-mono dark:border-slate-600 dark:bg-slate-800"
                                />
                              </div>
                              <div className="col-span-2">
                                <label className="mb-0.5 block text-[10px] text-slate-400">
                                  本机端口
                                </label>
                                <input
                                  type="number"
                                  value={rule.bindPort}
                                  onChange={(e) => {
                                    const next = [...editing.tunnels];
                                    next[idx] = { ...rule, bindPort: Number(e.target.value) };
                                    setEditing({ ...editing, tunnels: next });
                                  }}
                                  placeholder="9091"
                                  className="w-full rounded border border-slate-300 px-1.5 py-0.5 font-mono dark:border-slate-600 dark:bg-slate-800"
                                />
                              </div>
                              <span className="col-span-1 pb-1 text-center font-bold text-sky-500">→</span>
                              {rule.tunnelType === "dynamic" ? (
                                <div className="col-span-6 pb-1 text-[11px] text-slate-400">
                                  客户端连接本机 SOCKS5 代理，由 SSH 服务端动态转发
                                </div>
                              ) : (
                                <>
                                  <div className="col-span-4">
                                    <label className="mb-0.5 block text-[10px] text-slate-400">
                                      远端可见目标主机
                                    </label>
                                    <input
                                      value={rule.targetHost}
                                      onChange={(e) => {
                                        const next = [...editing.tunnels];
                                        next[idx] = { ...rule, targetHost: e.target.value };
                                        setEditing({ ...editing, tunnels: next });
                                      }}
                                      placeholder="127.0.0.1（远端自身）"
                                      className="w-full rounded border border-slate-300 px-1.5 py-0.5 font-mono dark:border-slate-600 dark:bg-slate-800"
                                    />
                                  </div>
                                  <div className="col-span-2">
                                    <label className="mb-0.5 block text-[10px] text-slate-400">
                                      远端目标端口
                                    </label>
                                    <input
                                      type="number"
                                      value={rule.targetPort}
                                      onChange={(e) => {
                                        const next = [...editing.tunnels];
                                        next[idx] = { ...rule, targetPort: Number(e.target.value) };
                                        setEditing({ ...editing, tunnels: next });
                                      }}
                                      placeholder="9091"
                                      className="w-full rounded border border-slate-300 px-1.5 py-0.5 font-mono dark:border-slate-600 dark:bg-slate-800"
                                    />
                                  </div>
                                </>
                              )}
                            </div>
                            <div className="rounded bg-slate-50 px-2 py-1 font-mono text-[10px] text-slate-500 dark:bg-slate-800/70 dark:text-slate-400">
                              {rule.tunnelType === "dynamic"
                                ? `本机开启 SOCKS5 代理 ${rule.bindHost || "127.0.0.1"}:${rule.bindPort} → 流量经由 SSH 服务端动态访问外部目标`
                                : `访问本机 ${rule.bindHost || "127.0.0.1"}:${rule.bindPort} → 经由 SSH 服务端转发至远端 ${rule.targetHost || "127.0.0.1"}:${rule.targetPort}`}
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

  );
};
