import "@xterm/xterm/css/xterm.css";
import { Terminal, type ITheme } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import {
  api,
  copyTextToClipboard,
  readTextFromClipboard,
} from "../../services/tauriApi";
import {
  extractCdTargetFromCommandLine,
  parseOsc7Path,
  parseOscTitlePath,
} from "./terminalUtils";
import { tGlobal } from "../../i18n";

export interface TerminalControllerCallbacks {
  backspaceSequence: "del" | "bs";
  deleteSequence: "vt220" | "del";
  followTerminalCwd: boolean;
  onTerminalCwdChange?: (path: string) => void;
  onSessionClosed?: () => void;
  onRequestSearch?: (seedText?: string) => void;
}

export interface TerminalControllerOptions extends TerminalControllerCallbacks {
  fontSize: number;
  fontFamily: string;
  theme: ITheme;
}

export interface TerminalController {
  sessionId: string;
  term: Terminal;
  fit: FitAddon;
  hostElement: HTMLDivElement;
  opened: boolean;
  callbacks: TerminalControllerCallbacks;
  oscUpdatedAt: number;
  dispose: () => void;
}

export function extractSingleLineSelection(term: Terminal): string | undefined {
  const raw = term.getSelection();
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes("\n") || trimmed.includes("\r")) return undefined;
  return trimmed.slice(0, 80);
}

export function openSafeTerminalUrl(rawUri: string): void {
  const trimmed = rawUri.trim();
  if (!trimmed) return;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== "http:" &&
      parsed.protocol !== "https:" &&
      parsed.protocol !== "mailto:"
    ) {
      return;
    }
    api.openExternalUrl(parsed.toString()).catch(() => {});
  } catch {
    // Ignore malformed URLs
  }
}

const registry = new Map<string, TerminalController>();

export function acquireTerminalController(
  sessionId: string,
  opts: TerminalControllerOptions
): TerminalController {
  const existing = registry.get(sessionId);
  if (existing) {
    existing.callbacks = {
      backspaceSequence: opts.backspaceSequence,
      deleteSequence: opts.deleteSequence,
      followTerminalCwd: opts.followTerminalCwd,
      onTerminalCwdChange: opts.onTerminalCwdChange,
      onSessionClosed: opts.onSessionClosed,
      onRequestSearch: opts.onRequestSearch,
    };
    return existing;
  }

  const hostElement = document.createElement("div");
  hostElement.className = "h-full w-full";

  const term = new Terminal({
    allowTransparency: true,
    cursorBlink: true,
    fontSize: opts.fontSize,
    fontFamily: opts.fontFamily,
    theme: opts.theme,
    scrollback: 5000,
    linkHandler: {
      activate: (_event, text) => {
        openSafeTerminalUrl(text);
      },
      allowNonHttpProtocols: false,
    },
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.loadAddon(
    new WebLinksAddon((_event, uri) => {
      openSafeTerminalUrl(uri);
    })
  );

  const controller: TerminalController = {
    sessionId,
    term,
    fit,
    hostElement,
    opened: false,
    oscUpdatedAt: 0,
    callbacks: {
      backspaceSequence: opts.backspaceSequence,
      deleteSequence: opts.deleteSequence,
      followTerminalCwd: opts.followTerminalCwd,
      onTerminalCwdChange: opts.onTerminalCwdChange,
      onSessionClosed: opts.onSessionClosed,
      onRequestSearch: opts.onRequestSearch,
    },
    dispose: () => {},
  };

  term.attachCustomKeyEventHandler((e) => {
    if (e.type !== "keydown") return true;
    const mod = e.ctrlKey || e.metaKey;
    if (!mod || !e.shiftKey) return true;
    const key = e.key.toLowerCase();

    if (key === "c") {
      if (term.hasSelection()) {
        e.preventDefault();
        copyTextToClipboard(term.getSelection()).catch(() => {});
        return false;
      }
      return true;
    }
    if (key === "v") {
      e.preventDefault();
      readTextFromClipboard()
        .then((text) => {
          if (text) term.paste(text);
        })
        .catch(() => {});
      return false;
    }
    if (key === "f") {
      e.preventDefault();
      controller.callbacks.onRequestSearch?.(extractSingleLineSelection(term));
      return false;
    }
    return true;
  });

  const emitOscCwd = (path: string | null) => {
    if (!path || !controller.callbacks.followTerminalCwd) return;
    if (term.buffer.active.type !== "normal") return;
    controller.oscUpdatedAt = Date.now();
    controller.callbacks.onTerminalCwdChange?.(path);
  };

  const osc7 = term.parser.registerOscHandler(7, (data) => {
    emitOscCwd(parseOsc7Path(data));
    return false;
  });
  const osc0 = term.parser.registerOscHandler(0, (data) => {
    emitOscCwd(parseOscTitlePath(data));
    return false;
  });
  const osc2 = term.parser.registerOscHandler(2, (data) => {
    emitOscCwd(parseOscTitlePath(data));
    return false;
  });

  const dataDisposable = term.onData((data) => {
    let mapped = data;
    if (mapped === "\x7f" && controller.callbacks.backspaceSequence === "bs") {
      mapped = "\x08";
    } else if (mapped === "\x1b[3~" && controller.callbacks.deleteSequence === "del") {
      mapped = "\x7f";
    }

    if (
      controller.callbacks.followTerminalCwd &&
      term.buffer.active.type === "normal" &&
      (data === "\r" || data === "\n")
    ) {
      const buf = term.buffer.active;
      const absLine = buf.baseY + buf.cursorY;
      const lineText = buf.getLine(absLine)?.translateToString(true) ?? "";
      const cdTarget = extractCdTargetFromCommandLine(lineText);
      if (cdTarget) {
        const pressedAt = Date.now();
        setTimeout(() => {
          if (
            controller.callbacks.followTerminalCwd &&
            controller.oscUpdatedAt < pressedAt
          ) {
            controller.callbacks.onTerminalCwdChange?.(cdTarget);
          }
        }, 260);
      }
    }

    api.sshWrite(sessionId, mapped).catch(() => {});
  });

  let unlistenOut: (() => void) | null = null;
  let unlistenClosed: (() => void) | null = null;
  let disposed = false;

  api.onSshOutput(sessionId, (chunk) => term.write(chunk)).then((fn) => {
    if (disposed) fn();
    else unlistenOut = fn;
  });

  api
    .onSshClosed(sessionId, () => {
      term.writeln(`\r\n\x1b[33m[RainShell] ${tGlobal("terminal.sessionClosedMsg")}\x1b[0m`);
      controller.callbacks.onSessionClosed?.();
    })
    .then((fn) => {
      if (disposed) fn();
      else unlistenClosed = fn;
    });

  controller.dispose = () => {
    disposed = true;
    osc7.dispose();
    osc0.dispose();
    osc2.dispose();
    dataDisposable.dispose();
    unlistenOut?.();
    unlistenClosed?.();
    term.dispose();
    hostElement.remove();
    registry.delete(sessionId);
  };

  registry.set(sessionId, controller);
  return controller;
}

export function getTerminalController(sessionId: string): TerminalController | undefined {
  return registry.get(sessionId);
}

export function updateTerminalControllerOptions(
  sessionId: string,
  opts: Partial<TerminalControllerOptions>
) {
  const c = registry.get(sessionId);
  if (!c) return;
  if (opts.backspaceSequence !== undefined) c.callbacks.backspaceSequence = opts.backspaceSequence;
  if (opts.deleteSequence !== undefined) c.callbacks.deleteSequence = opts.deleteSequence;
  if (opts.followTerminalCwd !== undefined) c.callbacks.followTerminalCwd = opts.followTerminalCwd;
  if (opts.onTerminalCwdChange !== undefined) c.callbacks.onTerminalCwdChange = opts.onTerminalCwdChange;
  if (opts.onSessionClosed !== undefined) c.callbacks.onSessionClosed = opts.onSessionClosed;
  if (opts.onRequestSearch !== undefined) c.callbacks.onRequestSearch = opts.onRequestSearch;
  if (opts.fontSize !== undefined) c.term.options.fontSize = opts.fontSize;
  if (opts.fontFamily !== undefined) c.term.options.fontFamily = opts.fontFamily;
  if (opts.theme !== undefined) c.term.options.theme = opts.theme;
}

export function ensureTerminalOpened(sessionId: string) {
  const c = registry.get(sessionId);
  if (!c || !c.hostElement.isConnected) return;
  if (!c.opened) {
    c.term.open(c.hostElement);
    c.opened = true;
    c.term.writeln(`\x1b[36m[RainShell]\x1b[0m ${tGlobal("terminal.connectingMsg")}`);
  } else {
    c.term.refresh(0, Math.max(0, c.term.rows - 1));
  }
  fitAndResizeTerminal(sessionId);
}

export function fitAndResizeTerminal(sessionId: string) {
  const c = registry.get(sessionId);
  if (!c || !c.opened) return;
  if (c.hostElement.clientWidth === 0 || c.hostElement.clientHeight === 0) return;
  try {
    c.fit.fit();
    api.sshResize(sessionId, c.term.cols, c.term.rows).catch(() => {});
  } catch {
    // Ignore transient layout errors
  }
}

export function destroyTerminalController(sessionId: string) {
  const c = registry.get(sessionId);
  if (c) c.dispose();
}
