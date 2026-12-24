import React, { useEffect, useState } from "react";
import { X, Zap, ChevronDown, ChevronRight, AlertTriangle } from "lucide-react";
import type { AuthMethod, ConnectionProfile } from "../../types";
import { api, isTauriEnv } from "../../services/tauriApi";

interface Props {
  open: boolean;
  onClose: () => void;
  onConnectTemporary: (profile: ConnectionProfile) => void;
}

function parseQuickTarget(raw: string): {
  host?: string;
  port?: number;
  username?: string;
  privateKeyPath?: string;
} {
  let text = raw.trim();
  if (!text) return {};

  let port: number | undefined;
  let username: string | undefined;
  let privateKeyPath: string | undefined;

  if (/^ssh\s+/i.test(text)) {
    text = text.replace(/^ssh\s+/i, "").trim();
    const tokens = text.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [];
    let targetToken = "";
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i].replace(/^["']|["']$/g, "");
      if ((tok === "-p" || tok === "-P") && i + 1 < tokens.length) {
        const p = Number(tokens[++i].replace(/^["']|["']$/g, ""));
        if (Number.isFinite(p) && p > 0 && p <= 65535) port = p;
      } else if (tok === "-l" && i + 1 < tokens.length) {
        username = tokens[++i].replace(/^["']|["']$/g, "");
      } else if (tok === "-i" && i + 1 < tokens.length) {
        privateKeyPath = tokens[++i].replace(/^["']|["']$/g, "");
      } else if (!tok.startsWith("-") && !targetToken) {
        targetToken = tok;
      }
    }
    text = targetToken;
  }

  if (!text) return { port, username, privateKeyPath };

  if (text.includes("@")) {
    const atIdx = text.lastIndexOf("@");
    const u = text.slice(0, atIdx).trim();
    if (u) username = u;
    text = text.slice(atIdx + 1).trim();
  }

  let host = text;
  const ipv6Match = text.match(/^\[([^\]]+)\](?::(\d+))?$/);
  if (ipv6Match) {
    host = ipv6Match[1];
    if (ipv6Match[2]) {
      const p = Number(ipv6Match[2]);
      if (Number.isFinite(p) && p > 0 && p <= 65535) port = p;
    }
  } else {
    const colonCount = (text.match(/:/g) ?? []).length;
    if (colonCount === 1) {
      const [h, pStr] = text.split(":");
      const p = Number(pStr);
      if (h && Number.isFinite(p) && p > 0 && p <= 65535) {
        host = h;
        port = p;
      }
    }
  }

  return { host: host || undefined, port, username, privateKeyPath };
}

export const QuickConnectModal: React.FC<Props> = ({
  open,
  onClose,
  onConnectTemporary,
}) => {
  const [quickInput, setQuickInput] = useState("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState(22);
  const [username, setUsername] = useState("root");
  const [authMethod, setAuthMethod] = useState<AuthMethod>("password");
  const [password, setPassword] = useState("");
  const [privateKeyPath, setPrivateKeyPath] = useState("");
  const [privateKeyPassphrase, setPrivateKeyPassphrase] = useState("");
  const [showProxy, setShowProxy] = useState(false);
  const [proxyEnabled, setProxyEnabled] = useState(false);
  const [proxyType, setProxyType] = useState<"http" | "socks5">("socks5");
  const [proxyHost, setProxyHost] = useState("");
  const [proxyPort, setProxyPort] = useState(1080);
  const [proxyUsername, setProxyUsername] = useState("");
  const [proxyPassword, setProxyPassword] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setErrorMsg(null);
    }
  }, [open]);

  if (!open) return null;

  const applyQuickInput = (value: string) => {
    setQuickInput(value);
    const parsed = parseQuickTarget(value);
    if (parsed.host) setHost(parsed.host);
    if (parsed.port) setPort(parsed.port);
    if (parsed.username) setUsername(parsed.username);
    if (parsed.privateKeyPath) {
      setPrivateKeyPath(parsed.privateKeyPath);
      setAuthMethod("public_key");
    }
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    setErrorMsg(null);
    const trimmedHost = host.trim();
    const trimmedUser = username.trim();
    if (!trimmedHost) {
      setErrorMsg("请输入主机地址（IP 或域名）");
      return;
    }
    if (!trimmedUser) {
      setErrorMsg("请输入用户名");
      return;
    }
    if (authMethod === "public_key" && !privateKeyPath.trim()) {
      setErrorMsg("请选择私钥文件路径");
      return;
    }

    const tempProfile: ConnectionProfile = {
      id: `temp-${crypto.randomUUID()}`,
      folderId: null,
      name: `${trimmedUser}@${trimmedHost}`,
      host: trimmedHost,
      port: Number.isFinite(port) && port > 0 && port <= 65535 ? port : 22,
      username: trimmedUser,
      authMethod,
      password: authMethod === "password" ? password : "",
      privateKeyPath: authMethod === "public_key" ? privateKeyPath.trim() : "",
      privateKeyPassphrase:
        authMethod === "public_key" ? privateKeyPassphrase : "",
      remark: "临时连接（未保存）",
      proxy: {
        enabled: proxyEnabled && Boolean(proxyHost.trim()),
        proxyType,
        host: proxyHost.trim(),
        port: Number(proxyPort) || 1080,
        username: proxyUsername.trim() || undefined,
        password: proxyPassword || undefined,
      },
      tunnels: [],
      advanced: {
        charset: "UTF-8",
        startupCommand: "",
        backspaceSequence: "del",
        deleteSequence: "vt220",
        keepaliveIntervalSecs: 30,
        disableMonitor: false,
      },
    };

    onConnectTemporary(tempProfile);
    setPassword("");
    setPrivateKeyPassphrase("");
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
      onMouseDown={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onMouseDown={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-[520px] max-w-[94vw] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-700 dark:bg-slate-800">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-amber-500" />
            <span className="text-sm font-semibold">临时 SSH 连接</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 overflow-y-auto p-4 text-xs">
          {errorMsg && (
            <div className="flex items-center gap-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {errorMsg}
            </div>
          )}

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">
              快捷解析（可选）
            </label>
            <input
              autoFocus
              value={quickInput}
              onChange={(e) => applyQuickInput(e.target.value)}
              placeholder="例如：root@192.168.1.10:2222 或 ssh -p 2222 -i ~/.ssh/id_ed25519 user@host"
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-800"
            />
          </div>

          <div className="grid grid-cols-12 gap-2">
            <div className="col-span-9">
              <label className="mb-1 block text-[11px] text-slate-500">主机地址</label>
              <input
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="IP 或域名"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-800"
              />
            </div>
            <div className="col-span-3">
              <label className="mb-1 block text-[11px] text-slate-500">端口</label>
              <input
                type="number"
                value={port}
                onChange={(e) => setPort(Number(e.target.value) || 22)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-800"
              />
            </div>
          </div>

          <div className="grid grid-cols-12 gap-2">
            <div className="col-span-6">
              <label className="mb-1 block text-[11px] text-slate-500">用户名</label>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="root"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-800"
              />
            </div>
            <div className="col-span-6">
              <label className="mb-1 block text-[11px] text-slate-500">认证方式</label>
              <select
                value={authMethod}
                onChange={(e) => setAuthMethod(e.target.value as AuthMethod)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-800"
              >
                <option value="password">密码</option>
                <option value="public_key">公钥私钥</option>
                <option value="keyboard_interactive">键盘交互</option>
              </select>
            </div>
          </div>

          {authMethod === "password" && (
            <div>
              <label className="mb-1 block text-[11px] text-slate-500">密码</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="输入登录密码"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-800"
              />
            </div>
          )}

          {authMethod === "public_key" && (
            <div className="space-y-2">
              <div>
                <label className="mb-1 block text-[11px] text-slate-500">私钥路径</label>
                <div className="flex items-center gap-2">
                  <input
                    value={privateKeyPath}
                    onChange={(e) => setPrivateKeyPath(e.target.value)}
                    placeholder="~/.ssh/id_ed25519"
                    className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-800"
                  />
                  {isTauriEnv() && (
                    <button
                      type="button"
                      onClick={async () => {
                        const selected = await api.pickFile("选择 SSH 私钥文件");
                        if (selected) setPrivateKeyPath(selected);
                      }}
                      className="rounded border border-slate-300 px-2.5 py-1.5 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
                    >
                      浏览...
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-500">
                  私钥口令（可选）
                </label>
                <input
                  type="password"
                  value={privateKeyPassphrase}
                  onChange={(e) => setPrivateKeyPassphrase(e.target.value)}
                  placeholder="无口令请留空"
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-800"
                />
              </div>
            </div>
          )}

          {/* Collapsible optional proxy */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setShowProxy((v) => !v)}
              className="flex w-full items-center justify-between px-3 py-2 text-left text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/60"
            >
              <span>代理设置（可选）</span>
              {showProxy ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
            {showProxy && (
              <div className="space-y-2 border-t border-slate-200 p-3 dark:border-slate-700">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={proxyEnabled}
                    onChange={(e) => setProxyEnabled(e.target.checked)}
                  />
                  <span>启用代理连接</span>
                </label>
                <div className="grid grid-cols-12 gap-2">
                  <select
                    value={proxyType}
                    onChange={(e) => setProxyType(e.target.value as "http" | "socks5")}
                    className="col-span-3 rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                  >
                    <option value="socks5">SOCKS5</option>
                    <option value="http">HTTP</option>
                  </select>
                  <input
                    value={proxyHost}
                    onChange={(e) => setProxyHost(e.target.value)}
                    placeholder="127.0.0.1"
                    className="col-span-6 rounded border border-slate-300 bg-white px-2 py-1 font-mono dark:border-slate-600 dark:bg-slate-800"
                  />
                  <input
                    type="number"
                    value={proxyPort}
                    onChange={(e) => setProxyPort(Number(e.target.value) || 1080)}
                    className="col-span-3 rounded border border-slate-300 bg-white px-2 py-1 font-mono dark:border-slate-600 dark:bg-slate-800"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={proxyUsername}
                    onChange={(e) => setProxyUsername(e.target.value)}
                    placeholder="代理用户名（可选）"
                    className="rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                  />
                  <input
                    type="password"
                    value={proxyPassword}
                    onChange={(e) => setProxyPassword(e.target.value)}
                    placeholder="代理密码（可选）"
                    className="rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-800">
          <span className="text-[11px] text-slate-500">
            仅建立本次内存会话，不会写入本地连接列表或配置文件
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-slate-300 px-3 py-1 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-700"
            >
              取消
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded bg-sky-600 px-3.5 py-1 font-medium text-white hover:bg-sky-700"
            >
              <Zap className="h-3.5 w-3.5" />
              立即连接
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
