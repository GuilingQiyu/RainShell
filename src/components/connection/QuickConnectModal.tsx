import React, { useEffect, useState } from "react";
import {
  X,
  Zap,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  Plus,
  Trash2,
} from "lucide-react";
import type { AuthMethod, ConnectionProfile, TunnelRule } from "../../types";
import { api, isTauriEnv } from "../../services/tauriApi";
import { useI18n } from "../../i18n";

interface Props {
  open: boolean;
  connections?: ConnectionProfile[];
  onClose: () => void;
  onConnectTemporary: (profile: ConnectionProfile) => void;
}

interface ParsedQuickCommand {
  host?: string;
  port?: number;
  username?: string;
  privateKeyPath?: string;
  tunnels: TunnelRule[];
  noShell: boolean;
  keepaliveIntervalSecs?: number;
  keepaliveMax?: number;
  exitOnForwardFailure: boolean;
}

function splitForwardSpec(spec: string): string[] {
  const parts: string[] = [];
  let cur = "";
  let inBracket = false;
  for (let i = 0; i < spec.length; i++) {
    const ch = spec[i];
    if (ch === "[") {
      inBracket = true;
    } else if (ch === "]") {
      inBracket = false;
    } else if (ch === ":" && !inBracket) {
      parts.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  parts.push(cur);
  return parts;
}

function parsePort(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number(raw.trim());
  return Number.isInteger(n) && n > 0 && n <= 65535 ? n : null;
}

function normalizeBindHost(raw: string, gatewayPorts: boolean): string {
  const trimmed = raw.trim().replace(/^\[|\]$/g, "");
  if (!trimmed || trimmed === "*") {
    return gatewayPorts ? "0.0.0.0" : "127.0.0.1";
  }
  return trimmed;
}

function parseLocalForwardSpec(
  spec: string,
  gatewayPorts: boolean,
  index: number
): TunnelRule | null {
  const parts = splitForwardSpec(spec.trim());
  if (parts.length === 3) {
    const bindPort = parsePort(parts[0]);
    const targetHost = parts[1].trim().replace(/^\[|\]$/g, "");
    const targetPort = parsePort(parts[2]);
    if (!bindPort || !targetHost || !targetPort) return null;
    return {
      id: `temp-fwd-${index}-${bindPort}-${targetPort}`,
      name: `Local ${bindPort}→${targetPort}`,
      tunnelType: "local",
      bindHost: gatewayPorts ? "0.0.0.0" : "127.0.0.1",
      bindPort,
      targetHost,
      targetPort,
      enabled: true,
    };
  }
  if (parts.length === 4) {
    const bindHost = normalizeBindHost(parts[0], true);
    const bindPort = parsePort(parts[1]);
    const targetHost = parts[2].trim().replace(/^\[|\]$/g, "");
    const targetPort = parsePort(parts[3]);
    if (!bindPort || !targetHost || !targetPort) return null;
    return {
      id: `temp-fwd-${index}-${bindPort}-${targetPort}`,
      name: `Local ${bindPort}→${targetPort}`,
      tunnelType: "local",
      bindHost,
      bindPort,
      targetHost,
      targetPort,
      enabled: true,
    };
  }
  return null;
}

function parseDynamicForwardSpec(
  spec: string,
  gatewayPorts: boolean,
  index: number
): TunnelRule | null {
  const parts = splitForwardSpec(spec.trim());
  if (parts.length === 1) {
    const bindPort = parsePort(parts[0]);
    if (!bindPort) return null;
    return {
      id: `temp-dyn-${index}-${bindPort}`,
      name: `SOCKS5 :${bindPort}`,
      tunnelType: "dynamic",
      bindHost: gatewayPorts ? "0.0.0.0" : "127.0.0.1",
      bindPort,
      targetHost: "",
      targetPort: 0,
      enabled: true,
    };
  }
  if (parts.length === 2) {
    const bindHost = normalizeBindHost(parts[0], true);
    const bindPort = parsePort(parts[1]);
    if (!bindPort) return null;
    return {
      id: `temp-dyn-${index}-${bindPort}`,
      name: `SOCKS5 :${bindPort}`,
      tunnelType: "dynamic",
      bindHost,
      bindPort,
      targetHost: "",
      targetPort: 0,
      enabled: true,
    };
  }
  return null;
}

function unquoteToken(tok: string): string {
  if (
    (tok.startsWith('"') && tok.endsWith('"')) ||
    (tok.startsWith("'") && tok.endsWith("'"))
  ) {
    return tok.slice(1, -1);
  }
  return tok;
}

function parseYesNo(val: string): boolean {
  const lower = val.trim().toLowerCase();
  return lower === "yes" || lower === "true" || lower === "1";
}

// OpenSSH single-letter flags that consume a following argument
const VALUE_FLAGS = new Set([
  "b",
  "B",
  "c",
  "D",
  "E",
  "e",
  "F",
  "I",
  "i",
  "J",
  "L",
  "l",
  "m",
  "O",
  "o",
  "p",
  "P",
  "Q",
  "R",
  "S",
  "W",
  "w",
]);

export function parseQuickTarget(raw: string): ParsedQuickCommand {
  let text = raw.trim();
  const empty: ParsedQuickCommand = {
    tunnels: [],
    noShell: false,
    exitOnForwardFailure: false,
  };
  if (!text) return empty;

  let port: number | undefined;
  let username: string | undefined;
  let privateKeyPath: string | undefined;
  let noShell = false;
  let gatewayPorts = false;
  let keepaliveIntervalSecs: number | undefined;
  let keepaliveMax: number | undefined;
  let exitOnForwardFailure = false;
  const rawLocalForwards: string[] = [];
  const rawDynamicForwards: string[] = [];

  if (/^ssh(?:\.exe)?\s+/i.test(text)) {
    text = text.replace(/^ssh(?:\.exe)?\s+/i, "").trim();
    const tokens = text.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [];
    let targetToken = "";
    let afterDoubleDash = false;

    const applyOption = (optRaw: string) => {
      const cleaned = optRaw.trim();
      const eqIdx = cleaned.indexOf("=");
      let key = "";
      let val = "";
      if (eqIdx > 0) {
        key = cleaned.slice(0, eqIdx).trim().toLowerCase();
        val = cleaned.slice(eqIdx + 1).trim();
      } else {
        const spIdx = cleaned.search(/\s+/);
        if (spIdx > 0) {
          key = cleaned.slice(0, spIdx).trim().toLowerCase();
          val = cleaned.slice(spIdx).trim();
        }
      }
      if (!key) return;
      if (key === "serveraliveinterval") {
        const secs = Number(val);
        if (Number.isFinite(secs) && secs > 0) keepaliveIntervalSecs = Math.round(secs);
      } else if (key === "serveralivecountmax") {
        const cnt = Number(val);
        if (Number.isFinite(cnt) && cnt > 0) keepaliveMax = Math.round(cnt);
      } else if (key === "exitonforwardfailure") {
        exitOnForwardFailure = parseYesNo(val);
      } else if (key === "port") {
        const p = parsePort(val);
        if (p) port = p;
      } else if (key === "user" && val) {
        username = val;
      } else if (key === "identityfile" && val) {
        privateKeyPath = val;
      } else if (key === "gatewayports") {
        gatewayPorts = parseYesNo(val);
      } else if (key === "localforward" && val) {
        const lfParts = val.split(/\s+/).filter(Boolean);
        if (lfParts.length === 2) {
          rawLocalForwards.push(`${lfParts[0]}:${lfParts[1]}`);
        }
      } else if (key === "dynamicforward" && val) {
        rawDynamicForwards.push(val);
      }
    };

    const handleFlagValue = (flag: string, val: string) => {
      if (flag === "p" || flag === "P") {
        const p = parsePort(val);
        if (p) port = p;
      } else if (flag === "l") {
        if (val) username = val;
      } else if (flag === "i") {
        if (val) privateKeyPath = val;
      } else if (flag === "L") {
        if (val) rawLocalForwards.push(val);
      } else if (flag === "D") {
        if (val) rawDynamicForwards.push(val);
      } else if (flag === "o") {
        applyOption(val);
      }
    };

    for (let i = 0; i < tokens.length; i++) {
      const tok = unquoteToken(tokens[i]);
      if (afterDoubleDash) {
        if (!targetToken) targetToken = tok;
        continue;
      }
      if (tok === "--") {
        afterDoubleDash = true;
        continue;
      }
      if (tok.startsWith("-") && tok.length >= 2) {
        const first = tok[1];
        if (VALUE_FLAGS.has(first)) {
          const attached = tok.slice(2);
          if (attached) {
            handleFlagValue(first, unquoteToken(attached));
          } else if (i + 1 < tokens.length) {
            handleFlagValue(first, unquoteToken(tokens[++i]));
          }
        } else {
          // Combined short boolean flags like -N, -Nf, -NT, -g
          for (let j = 1; j < tok.length; j++) {
            const ch = tok[j];
            if (ch === "N") noShell = true;
            else if (ch === "g") gatewayPorts = true;
            else if (VALUE_FLAGS.has(ch)) {
              const rest = tok.slice(j + 1);
              if (rest) {
                handleFlagValue(ch, unquoteToken(rest));
              } else if (i + 1 < tokens.length) {
                handleFlagValue(ch, unquoteToken(tokens[++i]));
              }
              break;
            }
          }
        }
      } else if (!targetToken) {
        targetToken = tok;
      }
    }
    text = targetToken;
  }

  const tunnels: TunnelRule[] = [];
  rawLocalForwards.forEach((spec, idx) => {
    const rule = parseLocalForwardSpec(spec, gatewayPorts, idx + 1);
    if (rule) tunnels.push(rule);
  });
  rawDynamicForwards.forEach((spec, idx) => {
    const rule = parseDynamicForwardSpec(spec, gatewayPorts, idx + 1);
    if (rule) tunnels.push(rule);
  });

  if (!text) {
    return {
      port,
      username,
      privateKeyPath,
      tunnels,
      noShell,
      keepaliveIntervalSecs,
      keepaliveMax,
      exitOnForwardFailure,
    };
  }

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
      const p = parsePort(ipv6Match[2]);
      if (p) port = p;
    }
  } else {
    const colonCount = (text.match(/:/g) ?? []).length;
    if (colonCount === 1) {
      const [h, pStr] = text.split(":");
      const p = parsePort(pStr);
      if (h && p) {
        host = h;
        port = p;
      }
    }
  }

  return {
    host: host || undefined,
    port,
    username,
    privateKeyPath,
    tunnels,
    noShell,
    keepaliveIntervalSecs,
    keepaliveMax,
    exitOnForwardFailure,
  };
}

export const QuickConnectModal: React.FC<Props> = ({
  open,
  connections = [],
  onClose,
  onConnectTemporary,
}) => {
  const { t } = useI18n();
  const [quickInput, setQuickInput] = useState("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState(22);
  const [username, setUsername] = useState("root");
  const [authMethod, setAuthMethod] = useState<AuthMethod>("password");
  const [password, setPassword] = useState("");
  const [privateKeyPath, setPrivateKeyPath] = useState("");
  const [privateKeyPassphrase, setPrivateKeyPassphrase] = useState("");
  const [tunnels, setTunnels] = useState<TunnelRule[]>([]);
  const [showForwards, setShowForwards] = useState(false);
  const [noShell, setNoShell] = useState(false);
  const [keepaliveIntervalSecs, setKeepaliveIntervalSecs] = useState(30);
  const [keepaliveMax, setKeepaliveMax] = useState<number | undefined>(undefined);
  const [exitOnForwardFailure, setExitOnForwardFailure] = useState(false);
  const [matchedSavedName, setMatchedSavedName] = useState<string | null>(null);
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

    // If the command refers to a host/alias already in saved connections, prefill defaults
    // (still connects purely as an ephemeral session without modifying saved profiles)
    const matched = parsed.host
      ? connections.find(
          (c) =>
            c.host.toLowerCase() === parsed.host!.toLowerCase() ||
            c.name.toLowerCase() === parsed.host!.toLowerCase()
        )
      : undefined;

    if (matched) {
      setMatchedSavedName(matched.name || matched.host);
      setHost(matched.host);
      setPort(parsed.port ?? matched.port);
      setUsername(parsed.username ?? matched.username);
      if (parsed.privateKeyPath) {
        setPrivateKeyPath(parsed.privateKeyPath);
        setAuthMethod("public_key");
      } else {
        setAuthMethod(matched.authMethod);
        setPassword(matched.password ?? "");
        setPrivateKeyPath(matched.privateKeyPath ?? "");
        setPrivateKeyPassphrase(matched.privateKeyPassphrase ?? "");
      }
      if (matched.proxy?.enabled) {
        setProxyEnabled(true);
        setProxyType(matched.proxy.proxyType);
        setProxyHost(matched.proxy.host);
        setProxyPort(matched.proxy.port);
        setProxyUsername(matched.proxy.username ?? "");
        setProxyPassword(matched.proxy.password ?? "");
      }
    } else {
      setMatchedSavedName(null);
      if (parsed.host) setHost(parsed.host);
      if (parsed.port) setPort(parsed.port);
      if (parsed.username) setUsername(parsed.username);
      if (parsed.privateKeyPath) {
        setPrivateKeyPath(parsed.privateKeyPath);
        setAuthMethod("public_key");
      }
    }

    setNoShell(parsed.noShell);
    setExitOnForwardFailure(parsed.exitOnForwardFailure);
    if (parsed.keepaliveIntervalSecs !== undefined) {
      setKeepaliveIntervalSecs(parsed.keepaliveIntervalSecs);
    } else if (!value.trim()) {
      setKeepaliveIntervalSecs(30);
    }
    setKeepaliveMax(parsed.keepaliveMax);

    if (parsed.tunnels.length > 0) {
      setTunnels(parsed.tunnels);
      setShowForwards(true);
    } else if (/^ssh(?:\.exe)?\s+/i.test(value.trim()) || !value.trim()) {
      setTunnels([]);
    }
  };

  const addForwardRule = () => {
    setTunnels((prev) => [
      ...prev,
      {
        id: `temp-fwd-${crypto.randomUUID()}`,
        name: t("connEdit.tunnelRuleDefaultName", { n: prev.length + 1 }),
        tunnelType: "local",
        bindHost: "127.0.0.1",
        bindPort: 9091 + prev.length,
        targetHost: "127.0.0.1",
        targetPort: 9091 + prev.length,
        enabled: true,
      },
    ]);
    setShowForwards(true);
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    setErrorMsg(null);
    const trimmedHost = host.trim();
    const trimmedUser = username.trim();
    if (!trimmedHost) {
      setErrorMsg(t("quickConnect.errHostRequired"));
      return;
    }
    if (!trimmedUser) {
      setErrorMsg(t("quickConnect.errUserRequired"));
      return;
    }
    if (authMethod === "public_key" && !privateKeyPath.trim()) {
      setErrorMsg(t("quickConnect.errKeyRequired"));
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
      remark: t("quickConnect.tempRemark"),
      proxy: {
        enabled: proxyEnabled && Boolean(proxyHost.trim()),
        proxyType,
        host: proxyHost.trim(),
        port: Number(proxyPort) || 1080,
        username: proxyUsername.trim() || undefined,
        password: proxyPassword || undefined,
      },
      tunnels,
      advanced: {
        charset: "UTF-8",
        startupCommand: "",
        backspaceSequence: "del",
        deleteSequence: "vt220",
        keepaliveIntervalSecs: Math.max(10, keepaliveIntervalSecs || 30),
        keepaliveMax,
        noShell,
        exitOnForwardFailure,
        disableMonitor: noShell,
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
        className="flex max-h-[90vh] w-[580px] max-w-[95vw] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-700 dark:bg-slate-800">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-amber-500" />
            <span className="text-sm font-semibold">{t("quickConnect.title")}</span>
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
              {t("quickConnect.quickParseLabel")}
            </label>
            <input
              autoFocus
              value={quickInput}
              onChange={(e) => applyQuickInput(e.target.value)}
              placeholder={t("quickConnect.quickParsePlaceholder")}
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-800"
            />
            {matchedSavedName && (
              <div className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                {t("quickConnect.matchedSavedHint", { name: matchedSavedName })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-12 gap-2">
            <div className="col-span-9">
              <label className="mb-1 block text-[11px] text-slate-500">{t("quickConnect.hostLabel")}</label>
              <input
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder={t("quickConnect.hostPlaceholder")}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-800"
              />
            </div>
            <div className="col-span-3">
              <label className="mb-1 block text-[11px] text-slate-500">{t("quickConnect.portLabel")}</label>
              <input
                type="number"
                value={port}
                onChange={(e) => setPort(Number(e.target.value) || 22)}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-800"
              />
            </div>
          </div>

          <div className="grid grid-cols-12 gap-2">
            <div className="col-span-6">
              <label className="mb-1 block text-[11px] text-slate-500">{t("quickConnect.usernameLabel")}</label>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="root"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-800"
              />
            </div>
            <div className="col-span-6">
              <label className="mb-1 block text-[11px] text-slate-500">{t("quickConnect.authMethodLabel")}</label>
              <select
                value={authMethod}
                onChange={(e) => setAuthMethod(e.target.value as AuthMethod)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-800"
              >
                <option value="password">{t("quickConnect.authPassword")}</option>
                <option value="public_key">{t("quickConnect.authPublicKey")}</option>
                <option value="keyboard_interactive">{t("quickConnect.authInteractive")}</option>
              </select>
            </div>
          </div>

          {authMethod === "password" && (
            <div>
              <label className="mb-1 block text-[11px] text-slate-500">{t("quickConnect.passwordLabel")}</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t("quickConnect.passwordPlaceholder")}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-800"
              />
            </div>
          )}

          {authMethod === "public_key" && (
            <div className="space-y-2">
              <div>
                <label className="mb-1 block text-[11px] text-slate-500">{t("quickConnect.keyPathLabel")}</label>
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
                        const selected = await api.pickFile(t("connEdit.pickPrivateKey"));
                        if (selected) setPrivateKeyPath(selected);
                      }}
                      className="rounded border border-slate-300 px-2.5 py-1.5 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
                    >
                      {t("common.browse")}
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-500">
                  {t("quickConnect.keyPassphraseLabel")}
                </label>
                <input
                  type="password"
                  value={privateKeyPassphrase}
                  onChange={(e) => setPrivateKeyPassphrase(e.target.value)}
                  placeholder={t("quickConnect.keyPassphrasePlaceholder")}
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 outline-none focus:border-sky-500 dark:border-slate-600 dark:bg-slate-800"
                />
              </div>
            </div>
          )}

          {/* Collapsible SSH Port Forwarding & Session Options */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setShowForwards((v) => !v)}
              className="flex w-full items-center justify-between px-3 py-2 text-left text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/60"
            >
              <span className="flex items-center gap-2">
                <span>{t("quickConnect.forwardsSection")}</span>
                {tunnels.length > 0 && (
                  <span className="rounded bg-sky-100 px-1.5 py-0.5 font-mono text-[10px] text-sky-700 dark:bg-sky-900/50 dark:text-sky-300">
                    {t("quickConnect.rulesCount", { count: tunnels.length })}
                  </span>
                )}
                {noShell && (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] text-amber-700 dark:bg-amber-900/50 dark:text-amber-300">
                    {t("quickConnect.noShellBadge")}
                  </span>
                )}
              </span>
              {showForwards ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
            {showForwards && (
              <div className="space-y-2.5 border-t border-slate-200 p-3 dark:border-slate-700">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={noShell}
                      onChange={(e) => setNoShell(e.target.checked)}
                    />
                    <span>{t("quickConnect.noShellLabel")}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={exitOnForwardFailure}
                      onChange={(e) => setExitOnForwardFailure(e.target.checked)}
                    />
                    <span>{t("quickConnect.exitOnForwardFailureLabel")}</span>
                  </label>
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <label className="col-span-3 text-[11px] text-slate-500">
                    {t("quickConnect.keepaliveIntervalLabel")}
                  </label>
                  <input
                    type="number"
                    min={10}
                    value={keepaliveIntervalSecs}
                    onChange={(e) =>
                      setKeepaliveIntervalSecs(Math.max(10, Number(e.target.value) || 30))
                    }
                    className="col-span-3 rounded border border-slate-300 bg-white px-2 py-1 font-mono dark:border-slate-600 dark:bg-slate-800"
                  />
                  <label className="col-span-3 text-right text-[11px] text-slate-500">
                    {t("quickConnect.keepaliveMaxLabel")}
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={keepaliveMax ?? 3}
                    onChange={(e) =>
                      setKeepaliveMax(Math.max(1, Number(e.target.value) || 3))
                    }
                    className="col-span-3 rounded border border-slate-300 bg-white px-2 py-1 font-mono dark:border-slate-600 dark:bg-slate-800"
                  />
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    {t("quickConnect.forwardsListLabel")}
                  </span>
                  <button
                    type="button"
                    onClick={addForwardRule}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-0.5 text-[11px] hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
                  >
                    <Plus className="h-3 w-3" />
                    {t("quickConnect.addRuleBtn")}
                  </button>
                </div>

                {tunnels.length > 0 && (
                  <div className="space-y-2">
                    {tunnels.map((rule, idx) => (
                      <div
                        key={rule.id}
                        className="space-y-1.5 rounded border border-slate-200 p-2 dark:border-slate-700"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <select
                            value={rule.tunnelType}
                            onChange={(e) => {
                              const next = [...tunnels];
                              next[idx] = {
                                ...rule,
                                tunnelType: e.target.value as "local" | "dynamic",
                              };
                              setTunnels(next);
                            }}
                            className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] dark:border-slate-600 dark:bg-slate-800"
                          >
                            <option value="local">{t("quickConnect.tunnelLocalOpt")}</option>
                            <option value="dynamic">{t("quickConnect.tunnelDynamicOpt")}</option>
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              setTunnels(tunnels.filter((r) => r.id !== rule.id))
                            }
                            className="rounded p-0.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            title={t("quickConnect.deleteRuleTooltip")}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="grid grid-cols-12 items-center gap-1.5">
                          <input
                            value={rule.bindHost}
                            onChange={(e) => {
                              const next = [...tunnels];
                              next[idx] = { ...rule, bindHost: e.target.value };
                              setTunnels(next);
                            }}
                            placeholder={t("quickConnect.bindHostPlaceholder")}
                            className="col-span-3 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono dark:border-slate-600 dark:bg-slate-800"
                          />
                          <input
                            type="number"
                            value={rule.bindPort}
                            onChange={(e) => {
                              const next = [...tunnels];
                              next[idx] = { ...rule, bindPort: Number(e.target.value) };
                              setTunnels(next);
                            }}
                            placeholder={t("quickConnect.bindPortPlaceholder")}
                            className="col-span-2 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono dark:border-slate-600 dark:bg-slate-800"
                          />
                          <span className="col-span-1 text-center font-bold text-sky-500">→</span>
                          {rule.tunnelType === "dynamic" ? (
                            <span className="col-span-6 text-[10px] text-slate-400">
                              {t("quickConnect.dynamicHint")}
                            </span>
                          ) : (
                            <>
                              <input
                                value={rule.targetHost}
                                onChange={(e) => {
                                  const next = [...tunnels];
                                  next[idx] = { ...rule, targetHost: e.target.value };
                                  setTunnels(next);
                                }}
                                placeholder={t("quickConnect.targetHostPlaceholder")}
                                className="col-span-4 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono dark:border-slate-600 dark:bg-slate-800"
                              />
                              <input
                                type="number"
                                value={rule.targetPort}
                                onChange={(e) => {
                                  const next = [...tunnels];
                                  next[idx] = { ...rule, targetPort: Number(e.target.value) };
                                  setTunnels(next);
                                }}
                                placeholder={t("quickConnect.targetPortPlaceholder")}
                                className="col-span-2 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono dark:border-slate-600 dark:bg-slate-800"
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

          {/* Collapsible optional proxy */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setShowProxy((v) => !v)}
              className="flex w-full items-center justify-between px-3 py-2 text-left text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/60"
            >
              <span>{t("quickConnect.proxySection")}</span>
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
                  <span>{t("quickConnect.enableProxyLabel")}</span>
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
                    placeholder={t("quickConnect.proxyUserPlaceholder")}
                    className="rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                  />
                  <input
                    type="password"
                    value={proxyPassword}
                    onChange={(e) => setProxyPassword(e.target.value)}
                    placeholder={t("quickConnect.proxyPassPlaceholder")}
                    className="rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-600 dark:bg-slate-800"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-800">
          <span className="text-[11px] text-slate-500">
            {t("quickConnect.footerHint")}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-slate-300 px-3 py-1 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-700"
            >
              {t("common.cancel")}
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded bg-sky-600 px-3.5 py-1 font-medium text-white hover:bg-sky-700"
            >
              <Zap className="h-3.5 w-3.5" />
              {t("quickConnect.connectNowBtn")}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
