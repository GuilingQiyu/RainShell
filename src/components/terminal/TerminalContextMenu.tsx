import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Copy,
  ClipboardPaste,
  TextSelect,
  Search,
  Columns2,
  Rows2,
  ExternalLink,
  X,
  Trash2,
  RotateCcw,
  RefreshCw,
  Globe,
} from "lucide-react";
import { openSafeTerminalUrl } from "./terminalRegistry";
import { useI18n } from "../../i18n";

interface Props {
  x: number;
  y: number;
  selectedText: string;
  status: "connecting" | "connected" | "disconnected" | "error";
  isSplit: boolean;
  onClose: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onSelectAll: () => void;
  onSearchSelection: (text: string) => void;
  onOpenSearch: () => void;
  onSplitHorizontal: () => void;
  onSplitVertical: () => void;
  onDetachPane: () => void;
  onClosePane: () => void;
  onClearScrollback: () => void;
  onResetTerminal: () => void;
  onReconnect: () => void;
}

export const TerminalContextMenu: React.FC<Props> = ({
  x,
  y,
  selectedText,
  status,
  isSplit,
  onClose,
  onCopy,
  onPaste,
  onSelectAll,
  onSearchSelection,
  onOpenSearch,
  onSplitHorizontal,
  onSplitVertical,
  onDetachPane,
  onClosePane,
  onClearScrollback,
  onResetTerminal,
  onReconnect,
}) => {
  const { t } = useI18n();
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
    const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
    setPos({
      left: Math.min(x, maxLeft),
      top: Math.min(y, maxTop),
    });
  }, [x, y]);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onBlur = () => onClose();

    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", onBlur);
    };
  }, [onClose]);

  const hasSelection = selectedText.length > 0;
  const trimmedSelection = selectedText.trim();
  const isSingleLineSelection =
    trimmedSelection.length > 0 &&
    !trimmedSelection.includes("\n") &&
    !trimmedSelection.includes("\r");
  const searchSeed = isSingleLineSelection ? trimmedSelection.slice(0, 80) : "";
  const searchPreview =
    searchSeed.length > 18 ? `${searchSeed.slice(0, 18)}…` : searchSeed;
  const selectedUrl = (() => {
    if (!isSingleLineSelection) return null;
    try {
      const parsed = new URL(trimmedSelection);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.toString();
      }
    } catch {
      return null;
    }
    return null;
  })();
  const canPaste = status === "connected";
  const showReconnect = status === "disconnected" || status === "error";

  const itemCls =
    "flex w-full items-center justify-between gap-4 px-3 py-1.5 text-left transition hover:bg-sky-50 hover:text-sky-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-inherit dark:hover:bg-slate-700 dark:hover:text-sky-300";

  return (
    <div
      ref={menuRef}
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed z-[130] min-w-[228px] max-w-[280px] rounded-lg border border-slate-200 bg-white/95 py-1 text-xs text-slate-700 shadow-2xl backdrop-blur dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-200"
    >
      {/* Clipboard & selection */}
      <button
        disabled={!hasSelection}
        onClick={() => {
          onCopy();
          onClose();
        }}
        className={itemCls}
      >
        <span className="flex items-center gap-2">
          <Copy className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
          {t("terminalMenu.copy")}
        </span>
        <span className="font-mono text-[10px] text-slate-400">Ctrl+Shift+C</span>
      </button>
      <button
        disabled={!canPaste}
        onClick={() => {
          onPaste();
          onClose();
        }}
        className={itemCls}
      >
        <span className="flex items-center gap-2">
          <ClipboardPaste className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
          {t("terminalMenu.paste")}
        </span>
        <span className="font-mono text-[10px] text-slate-400">Ctrl+Shift+V</span>
      </button>
      <button
        onClick={() => {
          onSelectAll();
          onClose();
        }}
        className={itemCls}
      >
        <span className="flex items-center gap-2">
          <TextSelect className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
          {t("terminalMenu.selectAll")}
        </span>
      </button>

      <div className="my-1 border-t border-slate-100 dark:border-slate-700" />

      {/* Search & Links */}
      {selectedUrl && (
        <button
          onClick={() => {
            openSafeTerminalUrl(selectedUrl);
            onClose();
          }}
          className={itemCls}
        >
          <span className="flex min-w-0 items-center gap-2">
            <Globe className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span className="truncate">{t("terminalMenu.openLinkInBrowser")}</span>
          </span>
        </button>
      )}
      {isSingleLineSelection && (
        <button
          onClick={() => {
            onSearchSelection(searchSeed);
            onClose();
          }}
          className={itemCls}
        >
          <span className="flex min-w-0 items-center gap-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
            <span className="truncate">{t("terminalMenu.searchSelection", { text: searchPreview })}</span>
          </span>
        </button>
      )}
      <button
        onClick={() => {
          onOpenSearch();
          onClose();
        }}
        className={itemCls}
      >
        <span className="flex items-center gap-2">
          <Search className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
          {t("terminalMenu.searchContent")}
        </span>
        <span className="font-mono text-[10px] text-slate-400">Ctrl+Shift+F</span>
      </button>

      <div className="my-1 border-t border-slate-100 dark:border-slate-700" />

      {/* Split actions */}
      <button
        onClick={() => {
          onSplitHorizontal();
          onClose();
        }}
        className={itemCls}
      >
        <span className="flex items-center gap-2">
          <Columns2 className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
          {t("terminalMenu.splitRight")}
        </span>
      </button>
      <button
        onClick={() => {
          onSplitVertical();
          onClose();
        }}
        className={itemCls}
      >
        <span className="flex items-center gap-2">
          <Rows2 className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
          {t("terminalMenu.splitDown")}
        </span>
      </button>
      {isSplit && (
        <>
          <button
            onClick={() => {
              onDetachPane();
              onClose();
            }}
            className={itemCls}
          >
            <span className="flex items-center gap-2">
              <ExternalLink className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
              {t("terminalMenu.detachToTab")}
            </span>
          </button>
          <button
            onClick={() => {
              onClosePane();
              onClose();
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
          >
            <X className="h-3.5 w-3.5" />
            {t("terminalMenu.closeSplit")}
          </button>
        </>
      )}

      <div className="my-1 border-t border-slate-100 dark:border-slate-700" />

      {/* Terminal control */}
      <button
        onClick={() => {
          onClearScrollback();
          onClose();
        }}
        className={itemCls}
      >
        <span className="flex items-center gap-2">
          <Trash2 className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
          {t("terminalMenu.clearScrollback")}
        </span>
      </button>
      <button
        onClick={() => {
          onResetTerminal();
          onClose();
        }}
        className={itemCls}
      >
        <span className="flex items-center gap-2">
          <RotateCcw className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
          {t("terminalMenu.resetTerminal")}
        </span>
      </button>
      {showReconnect && (
        <button
          onClick={() => {
            onReconnect();
            onClose();
          }}
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sky-600 transition hover:bg-sky-50 dark:text-sky-400 dark:hover:bg-slate-700"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          {t("terminalMenu.reconnectSession")}
        </button>
      )}
    </div>
  );
};
