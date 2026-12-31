import React, { useState } from "react";
import { X, Plus, Trash2, AlertTriangle } from "lucide-react";
import type {
  AuthMethod,
  ConnectionFolder,
  ConnectionProfile,
  TunnelRule,
} from "../../types";
import { api } from "../../services/tauriApi";
import { useI18n } from "../../i18n";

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
  const { t } = useI18n();
  const [editTab, setEditTab] = useState<"ssh" | "advanced" | "proxy" | "tunnels">("ssh");
  const [validationMsg, setValidationMsg] = useState<string | null>(null);

  const setEditing = (next: ConnectionProfile | null) => {
    if (!next) onClose();
    else onChange(next);
  };

  const handleSave = async () => {
    setValidationMsg(null);
    if (!editing.host.trim()) {
      setValidationMsg(t("connEdit.errHostRequired"));
      return;
    }
    if (!editing.username.trim()) {
      setValidationMsg(t("connEdit.errUserRequired"));
      return;
    }
    if (
      editing.authMethod === "public_key" &&
      !editing.privateKeyPath?.trim()
    ) {
      setValidationMsg(t("connEdit.errKeyRequired"));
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
      name: t("connEdit.tunnelRuleDefaultName", { n: editing.tunnels.length + 1 }),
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
                {editing.id ? t("connEdit.editTitle", { name: editing.name }) : t("connEdit.newTitle")}
              </span>
              <button onClick={() => setEditing(null)} className="rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-700">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-1 overflow-hidden">
              {/* Left nav */}
              <div className="w-36 shrink-0 border-r border-slate-200 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-800/60">
                {[
                  { id: "ssh", label: t("connEdit.tabSsh") },
                  { id: "advanced", label: t("connEdit.tabAdvanced") },
                  { id: "proxy", label: t("connEdit.tabProxy") },
                  { id: "tunnels", label: t("connEdit.tabTunnels") },
                ].map((tabItem) => (
                  <button
                    key={tabItem.id}
                    onClick={() => setEditTab(tabItem.id as typeof editTab)}
                    className={`mb-1 w-full rounded px-2.5 py-1.5 text-left text-xs ${
                      editTab === tabItem.id
                        ? "bg-sky-600 font-medium text-white"
                        : "text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
                    }`}
                  >
                    {tabItem.label}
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
                      <label className="col-span-2 text-right text-slate-500">{t("connEdit.nameLabel")}</label>
                      <input
                        value={editing.name}
                        onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                        placeholder={t("connEdit.namePlaceholder")}
                        className="col-span-6 rounded border border-slate-300 px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                      />
                      <label className="col-span-1 text-right text-slate-500">{t("connEdit.folderLabel")}</label>
                      <select
                        value={editing.folderId ?? ""}
                        onChange={(e) =>
                          setEditing({ ...editing, folderId: e.target.value || null })
                        }
                        className="col-span-3 rounded border border-slate-300 px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                      >
                        <option value="">{t("connEdit.ungrouped")}</option>
                        {folders.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-12 items-center gap-2">
                      <label className="col-span-2 text-right text-slate-500">{t("connEdit.hostLabel")}</label>
                      <input
                        value={editing.host}
                        onChange={(e) => setEditing({ ...editing, host: e.target.value })}
                        placeholder={t("connEdit.hostPlaceholder")}
                        className="col-span-7 rounded border border-slate-300 px-2 py-1 font-mono dark:border-slate-600 dark:bg-slate-800"
                      />
                      <label className="col-span-1 text-right text-slate-500">{t("connEdit.portLabel")}</label>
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
                      <div className="mb-2 font-medium text-slate-600 dark:text-slate-300">{t("connEdit.authSection")}</div>
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-12 items-center gap-2">
                          <label className="col-span-2 text-right text-slate-500">{t("connEdit.authMethodLabel")}</label>
                          <select
                            value={editing.authMethod}
                            onChange={(e) =>
                              setEditing({ ...editing, authMethod: e.target.value as AuthMethod })
                            }
                            className="col-span-5 rounded border border-slate-300 px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                          >
                            <option value="password">{t("connEdit.authPassword")}</option>
                            <option value="public_key">{t("connEdit.authPublicKey")}</option>
                            <option value="keyboard_interactive">KeyboardInteractive</option>
                          </select>
                        </div>
                        <div className="grid grid-cols-12 items-center gap-2">
                          <label className="col-span-2 text-right text-slate-500">{t("connEdit.usernameLabel")}</label>
                          <input
                            value={editing.username}
                            onChange={(e) => setEditing({ ...editing, username: e.target.value })}
                            className="col-span-10 rounded border border-slate-300 px-2 py-1 font-mono dark:border-slate-600 dark:bg-slate-800"
                          />
                        </div>
                        {editing.authMethod !== "public_key" ? (
                          <div className="grid grid-cols-12 items-center gap-2">
                            <label className="col-span-2 text-right text-slate-500">{t("connEdit.passwordLabel")}</label>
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
                              <label className="col-span-2 text-right text-slate-500">{t("connEdit.privateKeyLabel")}</label>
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
                                  const p = await api.pickFile(t("connEdit.pickPrivateKey"));
                                  if (p) setEditing({ ...editing, privateKeyPath: p });
                                }}
                                className="col-span-2 rounded border border-slate-300 py-1 hover:bg-slate-50 dark:border-slate-600"
                              >
                                {t("common.browse")}
                              </button>
                            </div>
                            <div className="grid grid-cols-12 items-center gap-2">
                              <label className="col-span-2 text-right text-slate-500">{t("connEdit.passphraseLabel")}</label>
                              <input
                                type="password"
                                value={editing.privateKeyPassphrase ?? ""}
                                onChange={(e) =>
                                  setEditing({ ...editing, privateKeyPassphrase: e.target.value })
                                }
                                placeholder={t("connEdit.passphrasePlaceholder")}
                                className="col-span-10 rounded border border-slate-300 px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                              />
                            </div>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-12 items-start gap-2 pt-2">
                      <label className="col-span-2 pt-1 text-right text-slate-500">{t("connEdit.remarkLabel")}</label>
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
                      <label className="col-span-3 text-right text-slate-500">{t("connEdit.charsetLabel")}</label>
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
                      <label className="col-span-3 text-right text-slate-500">{t("connEdit.startupCmdLabel")}</label>
                      <input
                        value={editing.advanced.startupCommand}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            advanced: { ...editing.advanced, startupCommand: e.target.value },
                          })
                        }
                        placeholder={t("connEdit.startupCmdPlaceholder")}
                        className="col-span-9 rounded border border-slate-300 px-2 py-1 font-mono dark:border-slate-600 dark:bg-slate-800"
                      />
                    </div>
                    <div className="grid grid-cols-12 items-center gap-2">
                      <label className="col-span-3 text-right text-slate-500">{t("connEdit.keepaliveLabel")}</label>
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
                        {t("connEdit.disableMonitorLabel")}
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
                      {t("connEdit.enableProxyLabel")}
                    </label>
                    <div className="grid grid-cols-12 items-center gap-2">
                      <label className="col-span-2 text-right text-slate-500">{t("connEdit.proxyTypeLabel")}</label>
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
                      <label className="col-span-2 text-right text-slate-500">{t("connEdit.proxyHostLabel")}</label>
                      <input
                        value={editing.proxy.host}
                        onChange={(e) =>
                          setEditing({ ...editing, proxy: { ...editing.proxy, host: e.target.value } })
                        }
                        placeholder="127.0.0.1"
                        className="col-span-6 rounded border border-slate-300 px-2 py-1 font-mono dark:border-slate-600 dark:bg-slate-800"
                      />
                      <label className="col-span-1 text-right text-slate-500">{t("connEdit.portLabel")}</label>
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
                      <label className="col-span-2 text-right text-slate-500">{t("connEdit.usernameLabel")}</label>
                      <input
                        value={editing.proxy.username ?? ""}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            proxy: { ...editing.proxy, username: e.target.value },
                          })
                        }
                        placeholder={t("common.optional")}
                        className="col-span-4 rounded border border-slate-300 px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                      />
                      <label className="col-span-2 text-right text-slate-500">{t("connEdit.passwordLabel")}</label>
                      <input
                        type="password"
                        value={editing.proxy.password ?? ""}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            proxy: { ...editing.proxy, password: e.target.value },
                          })
                        }
                        placeholder={t("common.optional")}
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
                          {t("connEdit.tunnelsTitle")}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {t("connEdit.tunnelsDesc")}
                        </div>
                      </div>
                      <button
                        onClick={addTunnelRule}
                        className="shrink-0 rounded bg-sky-600 px-2.5 py-1 text-white hover:bg-sky-700"
                      >
                        {t("connEdit.addRuleBtn")}
                      </button>
                    </div>
                    {editing.tunnels.length === 0 ? (
                      <div className="rounded border border-dashed border-slate-300 p-6 text-center text-slate-400 dark:border-slate-700">
                        {t("connEdit.noTunnels")}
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
                                <span>{t("common.enable")}</span>
                              </label>
                              <input
                                value={rule.name}
                                onChange={(e) => {
                                  const next = [...editing.tunnels];
                                  next[idx] = { ...rule, name: e.target.value };
                                  setEditing({ ...editing, tunnels: next });
                                }}
                                placeholder={t("connEdit.ruleNamePlaceholder")}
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
                                <option value="local">{t("connEdit.tunnelLocalOpt")}</option>
                                <option value="dynamic">{t("connEdit.tunnelDynamicOpt")}</option>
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
                                {t("common.delete")}
                              </button>
                            </div>
                            <div className="grid grid-cols-12 items-end gap-1.5">
                              <div className="col-span-3">
                                <label className="mb-0.5 block text-[10px] text-slate-400">
                                  {t("connEdit.bindHostLabel")}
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
                                  {t("connEdit.bindPortLabel")}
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
                                  {t("connEdit.dynamicHint")}
                                </div>
                              ) : (
                                <>
                                  <div className="col-span-4">
                                    <label className="mb-0.5 block text-[10px] text-slate-400">
                                      {t("connEdit.targetHostLabel")}
                                    </label>
                                    <input
                                      value={rule.targetHost}
                                      onChange={(e) => {
                                        const next = [...editing.tunnels];
                                        next[idx] = { ...rule, targetHost: e.target.value };
                                        setEditing({ ...editing, tunnels: next });
                                      }}
                                      placeholder={t("connEdit.targetHostPlaceholder")}
                                      className="w-full rounded border border-slate-300 px-1.5 py-0.5 font-mono dark:border-slate-600 dark:bg-slate-800"
                                    />
                                  </div>
                                  <div className="col-span-2">
                                    <label className="mb-0.5 block text-[10px] text-slate-400">
                                      {t("connEdit.targetPortLabel")}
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
                                ? t("connEdit.dynamicSummary", {
                                    bindHost: rule.bindHost || "127.0.0.1",
                                    bindPort: rule.bindPort,
                                  })
                                : t("connEdit.localSummary", {
                                    bindHost: rule.bindHost || "127.0.0.1",
                                    bindPort: rule.bindPort,
                                    targetHost: rule.targetHost || "127.0.0.1",
                                    targetPort: rule.targetPort,
                                  })}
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
                {t("common.cancel")}
              </button>
              <button
                onClick={handleSave}
                className="rounded bg-sky-600 px-4 py-1 text-xs font-medium text-white hover:bg-sky-700"
              >
                {t("common.confirm")}
              </button>
            </div>
          </div>
        </div>

  );
};
