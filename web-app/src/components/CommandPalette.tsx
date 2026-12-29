// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import { useEffect, useMemo, useRef, useState } from "react";
import { Search, Copy, ArrowRight, X } from "lucide-react";
import { TOTAL_INDEXED_CAPABILITIES } from "../engines/scientificData";
import { searchOmniCatalog, type OmniResult } from "../engines/scientificMath";
import type { Publication } from "../engines/types";

interface Props {
  open: boolean;
  onClose: () => void;
  publications: Publication[];
  onNavigate: (dest: string, subtab?: string) => void;
  onOpenPaper: (id: string) => void;
  onToast: (msg: string) => void;
}

const STARTER_QUERIES = [
  "532 nm to eV",
  "MW CuSO4·5H2O",
  "grim 3.45 18",
  "37 C to K",
  "codon AUG",
  "EcoRI",
  "hbar",
];

export function CommandPalette({ open, onClose, publications, onNavigate, onOpenPaper, onToast }: Props) {
  const [query, setQuery] = useState("");
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => searchOmniCatalog(query, publications, 24), [query, publications]);
  const liveAnswer = query.trim().length > 0 && results[0] && !results[0].action ? results[0] : null;

  useEffect(() => {
    if (open) {
      setQuery("");
      setIdx(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  useEffect(() => {
    setIdx(0);
  }, [query]);

  if (!open) return null;

  const execute = (item: OmniResult) => {
    if (item.action?.type === "nav") {
      onNavigate(item.action.dest, item.action.subtab);
    } else if (item.action?.type === "paper") {
      onOpenPaper(item.action.id);
    } else {
      const val = item.copyValue ?? item.title;
      navigator.clipboard?.writeText(val).catch(() => {});
      onToast(`Copied: ${item.title}`);
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-4 pt-16 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-[var(--border)] px-4 py-3.5">
          <Search className="h-4 w-4 shrink-0 text-[var(--accent)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Escape") onClose();
              else if (e.key === "ArrowDown") { e.preventDefault(); setIdx(i => Math.min(results.length - 1, i + 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setIdx(i => Math.max(0, i - 1)); }
              else if (e.key === "Enter" && results[idx]) { e.preventDefault(); execute(results[idx]!); }
            }}
            placeholder="Compute or jump: 532 nm to eV · MW CuSO4·5H2O · grim 3.45 18 · EcoRI · paper title…"
            className="w-full bg-transparent font-mono text-[13.5px] outline-none placeholder:font-sans placeholder:text-[var(--muted)]"
          />
          <span className="shrink-0 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--muted)]">
            {TOTAL_INDEXED_CAPABILITIES}+ tools
          </span>
          <button onClick={onClose} className="rounded p-1 text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]" aria-label="Close palette">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Starter Discovery Chips when empty */}
        {!query.trim() && (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border)] bg-[var(--bg)] px-4 py-2.5">
            <span className="mr-1 font-mono text-[10px] uppercase tracking-wider text-[var(--muted)]">Try instant:</span>
            {STARTER_QUERIES.map(sq => (
              <button
                key={sq}
                onClick={() => { setQuery(sq); inputRef.current?.focus(); }}
                className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                {sq}
              </button>
            ))}
          </div>
        )}

        {/* Pinned Live Calculation Result Banner */}
        {liveAnswer && (
          <div className="flex items-center justify-between gap-4 border-b border-[var(--border)] bg-[var(--accent)]/8 px-4 py-3">
            <div className="min-w-0">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                Instant Offline Answer · {liveAnswer.category}
              </div>
              <div className="mt-0.5 truncate font-mono text-base font-bold text-[var(--ink)]">{liveAnswer.title}</div>
              <div className="truncate text-xs text-[var(--muted)]">{liveAnswer.subtitle}</div>
            </div>
            <button
              onClick={() => execute(liveAnswer)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
            >
              <Copy className="h-3.5 w-3.5" /> Copy
            </button>
          </div>
        )}

        <div className="max-h-96 overflow-y-auto p-2">
          {results.map((item, i) => (
            <button
              key={item.id}
              onMouseEnter={() => setIdx(i)}
              onClick={() => execute(item)}
              className={`flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left transition ${
                i === idx ? "bg-[var(--accent)]/12" : "hover:bg-[var(--surface-alt)]"
              }`}
            >
              <div className="min-w-0">
                <div className="truncate text-[13px] font-semibold text-[var(--ink)]">{item.title}</div>
                <div className="truncate text-xs text-[var(--muted)]">{item.subtitle}</div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--muted)]">
                  {item.category}
                </span>
                {item.action ? <ArrowRight className="h-3.5 w-3.5 text-[var(--muted)]" /> : <Copy className="h-3.5 w-3.5 text-[var(--accent)]" />}
              </div>
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border)] bg-[var(--bg)] px-4 py-2 font-mono text-[10.5px] text-[var(--muted)]">
          <span>↵ Execute or copy · ↑↓ Navigate · Esc Close</span>
          <button
            onClick={() => { onNavigate("toolkit", "chemistry"); onClose(); }}
            className="font-sans text-xs font-semibold text-[var(--accent)] hover:underline"
          >
            Open Full Toolkit →
          </button>
        </div>
      </div>
    </div>
  );
}
