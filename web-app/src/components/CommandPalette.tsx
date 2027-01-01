// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import { useEffect, useMemo, useRef, useState } from "react";
import { Search, Copy, ArrowRight, X } from "lucide-react";
import { searchOmniCatalog, type OmniResult } from "../engines/scientificMath";
import { searchPdfFulltextIndex } from "../engines/legacyParity";
import type { FulltextIndexedPaper, Publication } from "../engines/types";

interface Props {
  open: boolean;
  onClose: () => void;
  publications: Publication[];
  fulltextIndex?: FulltextIndexedPaper[];
  onNavigate: (dest: string, subtab?: string) => void;
  onOpenPaper: (id: string, page?: number) => void;
  onToast: (msg: string) => void;
}

const STARTER_QUERIES = [
  "532 nm to eV",
  "MW CuSO4·5H2O",
  "grim 3.45 18",
  "grimmer 5.00 1.00 10",
  "37 C to K",
  "codon AUG",
  "EcoRI",
  "hbar",
];

export function CommandPalette({
  open,
  onClose,
  publications,
  fulltextIndex = [],
  onNavigate,
  onOpenPaper,
  onToast,
}: Props) {
  const [query, setQuery] = useState("");
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const results = useMemo(() => {
    const base = searchOmniCatalog(query, publications, 20);
    if (query.trim().length < 3 || fulltextIndex.length === 0) return base;
    const ftHits = searchPdfFulltextIndex(fulltextIndex, query, 6);
    const ftResults: Array<OmniResult & { jumpPage?: number }> = [];
    for (const h of ftHits) {
      const pub = publications.find(p => p.id === h.pubID);
      if (!pub) continue;
      ftResults.push({
        id: `ft-${h.pubID}-${h.page}`,
        title: `${pub.citekey} · p. ${h.page} (${h.matchCount}×)`,
        subtitle: h.snippet,
        category: "PDF Full-Text",
        action: { type: "paper", id: pub.id },
        jumpPage: h.page,
      });
    }
    // Keep instant calculation / catalog answers before PDF full-text snippets so live calculators stay pinned
    const instantAnswers = base.filter(r => !r.action);
    const restBase = base.filter(r => Boolean(r.action));
    return [...instantAnswers, ...ftResults, ...restBase].slice(0, 24);
  }, [query, publications, fulltextIndex]);
  const liveAnswer = query.trim().length > 0 && results[0] && !results[0].action ? results[0] : null;

  useEffect(() => {
    if (!open) return;
    const onWinKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onWinKey);
    return () => window.removeEventListener("keydown", onWinKey);
  }, [open, onClose]);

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

  useEffect(() => {
    itemRefs.current[idx]?.scrollIntoView({ block: "nearest" });
  }, [idx]);

  if (!open) return null;

  const execute = (item: OmniResult & { jumpPage?: number }) => {
    if (item.action?.type === "nav") {
      onNavigate(item.action.dest, item.action.subtab);
    } else if (item.action?.type === "paper") {
      onOpenPaper(item.action.id, item.jumpPage);
    } else {
      const val = item.copyValue ?? item.title;
      navigator.clipboard?.writeText(val).catch(() => {});
      onToast(`Copied: ${item.title}`);
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-4 pt-14 sm:pt-20"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded border border-[var(--border-strong)] bg-[var(--bg)] shadow-xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex h-11 items-center gap-3 border-b border-[var(--border)] px-3.5">
          <Search className="h-4 w-4 shrink-0 text-[var(--accent)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Escape") onClose();
              else if (e.key === "ArrowDown") {
                e.preventDefault();
                setIdx(i => Math.min(Math.max(0, results.length - 1), i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setIdx(i => Math.max(0, i - 1));
              } else if (e.key === "Enter" && results[idx]) {
                e.preventDefault();
                execute(results[idx]!);
              }
            }}
            placeholder="Search papers, navigate studios, or calculate (e.g. 532 nm to eV, MW CuSO4·5H2O)"
            className="w-full bg-transparent font-mono text-[13px] text-[var(--ink)] outline-none placeholder:font-sans placeholder:text-[var(--muted)]"
          />
          <span className="hidden shrink-0 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)] sm:inline">
            offline
          </span>
          <button
            onClick={onClose}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            aria-label="Close palette"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Starter Discovery Chips when empty */}
        {!query.trim() && (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border)] bg-[var(--bg)] px-4 py-2.5">
            <span className="mr-1 text-[11px] font-medium text-[var(--muted)]">Try</span>
            {STARTER_QUERIES.map(sq => (
              <button
                key={sq}
                onClick={() => {
                  setQuery(sq);
                  inputRef.current?.focus();
                }}
                className="h-6 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 font-mono text-[11px] text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                {sq}
              </button>
            ))}
          </div>
        )}

        {/* Pinned Live Calculation Result Banner */}
        {liveAnswer && (
          <div className="flex items-center justify-between gap-4 border-b border-[var(--border)] bg-[var(--accent-subtle)] px-4 py-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[11px]">
                <span className="font-semibold text-[var(--accent)]">Instant result</span>
                <span className="h-3 w-px bg-[var(--border)]" aria-hidden="true" />
                <span className="text-[var(--muted)]">{liveAnswer.category}</span>
              </div>
              <div className="mt-0.5 truncate font-mono text-base font-semibold tabular-nums text-[var(--ink)]">
                {liveAnswer.title}
              </div>
              <div className="truncate text-xs text-[var(--muted)]">{liveAnswer.subtitle}</div>
            </div>
            <button
              onClick={() => execute(liveAnswer)}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Copy</span>
            </button>
          </div>
        )}

        <div className="max-h-80 overflow-y-auto p-1.5 sm:max-h-96">
          {results.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-[var(--muted)]">
              No matching papers, tools, or calculations for <span className="font-mono text-[var(--ink)]">"{query}"</span>.
            </div>
          ) : (
            results.map((item, i) => (
              <button
                key={item.id}
                ref={el => {
                  itemRefs.current[i] = el;
                }}
                onMouseEnter={() => setIdx(i)}
                onClick={() => execute(item)}
                className={`flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left transition-colors ${
                  i === idx ? "bg-[var(--accent-subtle)]" : "hover:bg-[var(--surface-alt)]"
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium text-[var(--ink)]">{item.title}</div>
                  <div className="truncate text-xs text-[var(--muted)]">{item.subtitle}</div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--muted)]">
                    {item.category}
                  </span>
                  {item.action ? (
                    <ArrowRight className="h-3.5 w-3.5 text-[var(--muted)]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-[var(--accent)]" />
                  )}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border)] bg-[var(--bg)] px-4 py-2 text-[11px] text-[var(--muted)]">
          <div className="flex items-center gap-3 font-mono text-[10.5px]">
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-[var(--border)] bg-[var(--surface)] px-1 py-0.5 text-[10px] text-[var(--ink)]">↵</kbd>
              <span>Run</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-[var(--border)] bg-[var(--surface)] px-1 py-0.5 text-[10px] text-[var(--ink)]">↑↓</kbd>
              <span>Move</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-[var(--border)] bg-[var(--surface)] px-1 py-0.5 text-[10px] text-[var(--ink)]">Esc</kbd>
              <span>Close</span>
            </span>
          </div>
          <button
            onClick={() => {
              onNavigate("toolkit", "chemistry");
              onClose();
            }}
            className="text-xs font-medium text-[var(--accent)] hover:underline"
          >
            Open Scientific Toolkit
          </button>
        </div>
      </div>
    </div>
  );
}
