import React, { useCallback, useEffect, useRef, useState } from "react";
import type { Terminal } from "@xterm/xterm";
import { Search, ChevronUp, ChevronDown, X } from "lucide-react";
import { useI18n } from "../../i18n";

interface Props {
  open: boolean;
  term: Terminal | null;
  seedQuery?: { text: string; seq: number } | null;
  onClose: () => void;
}

interface SearchHit {
  row: number;
  col: number;
  len: number;
}

export const TerminalSearchBar: React.FC<Props> = ({
  open,
  term,
  seedQuery,
  onClose,
}) => {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [regexError, setRegexError] = useState<string | null>(null);
  const [matches, setMatches] = useState<SearchHit[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);

  const runSearch = useCallback(
    (q: string, cs: boolean, reMode: boolean, jumpToIdx?: number) => {
      setRegexError(null);
      if (!term || !q) {
        setMatches([]);
        setActiveIdx(0);
        term?.clearSelection();
        return;
      }

      let matcher: RegExp | null = null;
      if (reMode) {
        try {
          matcher = new RegExp(q, cs ? "g" : "gi");
        } catch {
          setRegexError(t("terminalSearch.invalidRegex"));
          setMatches([]);
          setActiveIdx(0);
          return;
        }
      }

      const buf = term.buffer.active;
      const hits: SearchHit[] = [];
      const needle = cs ? q : q.toLowerCase();

      for (let row = 0; row < buf.length; row++) {
        const line = buf.getLine(row)?.translateToString(true);
        if (!line) continue;

        if (matcher) {
          matcher.lastIndex = 0;
          let m: RegExpExecArray | null;
          while ((m = matcher.exec(line)) !== null) {
            if (m[0].length === 0) {
              matcher.lastIndex += 1;
              continue;
            }
            hits.push({ row, col: m.index, len: m[0].length });
          }
        } else {
          const hay = cs ? line : line.toLowerCase();
          let from = 0;
          while (from < hay.length) {
            const pos = hay.indexOf(needle, from);
            if (pos === -1) break;
            hits.push({ row, col: pos, len: q.length });
            from = pos + Math.max(1, q.length);
          }
        }
      }

      setMatches(hits);
      if (hits.length > 0) {
        const idx =
          jumpToIdx !== undefined
            ? ((jumpToIdx % hits.length) + hits.length) % hits.length
            : hits.length - 1;
        setActiveIdx(idx);
        const hit = hits[idx];
        term.scrollToLine(Math.max(0, hit.row - 4));
        term.select(hit.col, hit.row, hit.len);
      } else {
        setActiveIdx(0);
        term.clearSelection();
      }
    },
    [term]
  );

  useEffect(() => {
    if (open) {
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 20);
      if (query) runSearch(query, caseSensitive, useRegex);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || !seedQuery?.seq || !seedQuery.text) return;
    setQuery(seedQuery.text);
    setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 20);
    runSearch(seedQuery.text, caseSensitive, useRegex);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedQuery?.seq, open]);

  if (!open) return null;

  return (
    <div className="absolute right-3 top-2 z-30 flex items-center gap-1 rounded-md border border-slate-600 bg-slate-900/95 px-2 py-1 text-xs text-slate-100 shadow-xl backdrop-blur">
      <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => {
          const next = e.target.value;
          setQuery(next);
          runSearch(next, caseSensitive, useRegex);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            term?.clearSelection();
            onClose();
            term?.focus();
          } else if (e.key === "Enter") {
            e.preventDefault();
            runSearch(query, caseSensitive, useRegex, e.shiftKey ? activeIdx - 1 : activeIdx + 1);
          }
        }}
        placeholder={t("terminalSearch.placeholder")}
        className="w-52 bg-transparent font-mono text-xs outline-none placeholder:text-slate-500"
      />
      <button
        title={t("terminalSearch.caseSensitive")}
        onClick={() => {
          const next = !caseSensitive;
          setCaseSensitive(next);
          runSearch(query, next, useRegex);
        }}
        className={`rounded px-1 py-0.5 font-mono text-[10px] font-semibold transition ${
          caseSensitive
            ? "bg-sky-600 text-white"
            : "text-slate-400 hover:bg-slate-700 hover:text-slate-200"
        }`}
      >
        Aa
      </button>
      <button
        title={t("terminalSearch.regex")}
        onClick={() => {
          const next = !useRegex;
          setUseRegex(next);
          runSearch(query, caseSensitive, next);
        }}
        className={`rounded px-1 py-0.5 font-mono text-[10px] font-semibold transition ${
          useRegex
            ? "bg-sky-600 text-white"
            : "text-slate-400 hover:bg-slate-700 hover:text-slate-200"
        }`}
      >
        .*
      </button>
      <span
        className={`min-w-[46px] text-center font-mono text-[10px] ${
          regexError ? "text-rose-400" : "text-slate-400"
        }`}
        title={regexError ?? undefined}
      >
        {regexError ? t("terminalSearch.invalidShort") : matches.length > 0 ? `${activeIdx + 1}/${matches.length}` : "0/0"}
      </span>
      <button
        title={t("terminalSearch.prev")}
        onClick={() => runSearch(query, caseSensitive, useRegex, activeIdx - 1)}
        className="rounded p-0.5 hover:bg-slate-700"
      >
        <ChevronUp className="h-3.5 w-3.5" />
      </button>
      <button
        title={t("terminalSearch.next")}
        onClick={() => runSearch(query, caseSensitive, useRegex, activeIdx + 1)}
        className="rounded p-0.5 hover:bg-slate-700"
      >
        <ChevronDown className="h-3.5 w-3.5" />
      </button>
      <button
        title={t("terminalSearch.close")}
        onClick={() => {
          term?.clearSelection();
          onClose();
          term?.focus();
        }}
        className="rounded p-0.5 hover:bg-slate-700"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
