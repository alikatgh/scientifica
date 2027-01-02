// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Unified Add Paper Modal: Single DOI/arXiv/Title lookup, Batch DOIs/BibTeX/RIS paste, and Manual Entry.

import { useState } from "react";
import { FileText, Layers, Loader2, Plus, Search, X } from "lucide-react";
import type { Publication } from "../engines/types";
import { parseBibTeX, parseCSLJSON, parseRIS } from "../engines/parityEngines";
import { resolveDOIorArxiv } from "../services/network";

export function extractBatchIdentifiers(raw: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (val: string) => {
    const clean = val.trim().replace(/[),.;]+$/, "");
    const key = clean.toLowerCase();
    if (clean.length >= 6 && !seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  };
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const doiMatches = t.match(/10\.\d{4,9}\/[^\s"<>]+/g);
    const arxivMatches = t.match(/(?:arXiv:)?\d{4}\.\d{4,5}(?:v\d+)?/gi);
    if (doiMatches && doiMatches.length > 0) {
      for (const m of doiMatches) push(m);
    } else if (arxivMatches && arxivMatches.length > 0) {
      for (const m of arxivMatches) push(m.replace(/^arXiv:/i, ""));
    } else {
      push(t);
    }
  }
  return out.slice(0, 30);
}

interface AddPaperModalProps {
  onAddPublications: (pubs: Publication[]) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

type AddMode = "single" | "batch" | "manual";

export function AddPaperModal({ onAddPublications, onClose, onToast }: AddPaperModalProps) {
  const [tab, setTab] = useState<AddMode>("single");

  // Single lookup
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);

  // Batch paste
  const [batchText, setBatchText] = useState("");
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number; failed: number } | null>(null);

  // Manual entry
  const [title, setTitle] = useState("");
  const [authors, setAuthors] = useState("");
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [venue, setVenue] = useState("");
  const [citekey, setCitekey] = useState("");
  const [doi, setDoi] = useState("");
  const [arxivID, setArxivID] = useState("");
  const [tagsRaw, setTagsRaw] = useState("");
  const [abstractText, setAbstractText] = useState("");

  const [error, setError] = useState<string | null>(null);

  const handleSingleResolve = async () => {
    if (busy || !query.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const pub = await resolveDOIorArxiv(query.trim());
      onAddPublications([pub]);
      onToast(`Resolved '${pub.title.slice(0, 48)}' (${pub.integrityStatus}).`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleBatchImport = async () => {
    const raw = batchText.trim();
    if (busy || !raw) return;
    setError(null);

    // 1. Auto-detect BibTeX, RIS, or CSL-JSON paste
    if (/@[a-zA-Z]+\s*\{/.test(raw)) {
      const parsed = parseBibTeX(raw);
      if (parsed.length > 0) {
        onAddPublications(parsed);
        onToast(`Imported ${parsed.length} BibTeX reference(s).`);
        onClose();
        return;
      }
    }
    if (/^TY\s{1,2}-\s/m.test(raw)) {
      const parsed = parseRIS(raw);
      if (parsed.length > 0) {
        onAddPublications(parsed);
        onToast(`Imported ${parsed.length} RIS reference(s).`);
        onClose();
        return;
      }
    }
    if (raw.startsWith("[") || raw.startsWith("{")) {
      const parsed = parseCSLJSON(raw);
      if (parsed.length > 0) {
        onAddPublications(parsed);
        onToast(`Imported ${parsed.length} CSL-JSON reference(s).`);
        onClose();
        return;
      }
    }

    // 2. Otherwise resolve batch DOIs / arXiv IDs (paced <= 3 concurrent)
    const ids = extractBatchIdentifiers(raw);
    if (ids.length === 0) {
      setError("Paste one or more DOIs, arXiv IDs, BibTeX entries, RIS records, or CSL-JSON.");
      return;
    }
    setBusy(true);
    setBatchProgress({ done: 0, total: ids.length, failed: 0 });
    const added: Publication[] = [];
    let failed = 0;
    let cursor = 0;
    const worker = async () => {
      while (cursor < ids.length) {
        const idx = cursor++;
        try {
          const pub = await resolveDOIorArxiv(ids[idx]);
          added.push(pub);
        } catch {
          failed++;
        }
        setBatchProgress({ done: added.length + failed, total: ids.length, failed });
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, ids.length) }, () => worker()));
    setBusy(false);
    if (added.length > 0) {
      onAddPublications(added);
      onToast(`Resolved ${added.length}/${ids.length} paper(s)${failed > 0 ? ` (${failed} failed)` : ""}.`);
      onClose();
    } else {
      setError(`Could not resolve any of the ${ids.length} identifier(s). Check network or formatting.`);
    }
  };

  const handleManualAdd = () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError("Paper title is required.");
      return;
    }
    const parsedYear = Number.parseInt(year.trim(), 10);
    const validYear = Number.isFinite(parsedYear) && parsedYear >= 1600 && parsedYear <= 2100 ? parsedYear : null;
    const cleanAuthors = authors.trim() || "Unknown Author";
    const firstSurname = cleanAuthors.split(/[;,]/)[0].trim().split(/\s+/).pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "ref";
    const titleSlug = cleanTitle.toLowerCase().split(/\s+/).find(w => w.length >= 4)?.replace(/[^a-z0-9]/g, "") || "paper";
    const key = citekey.trim() || `${firstSurname}${validYear ?? "nd"}${titleSlug}`;
    const tags = tagsRaw
      .split(/[,;]+/)
      .map(t => t.trim())
      .filter(Boolean);

    const pub: Publication = {
      id: crypto.randomUUID(),
      title: cleanTitle,
      authors: cleanAuthors,
      year: validYear,
      venue: venue.trim(),
      doi: doi.trim() || undefined,
      arxivID: arxivID.trim() || undefined,
      citekey: key,
      abstractText: abstractText.trim(),
      tags,
      isFavorite: false,
      inReadingQueue: true,
      integrityStatus: "unchecked",
      evidence: { researchQuestion: "", method: "", datasetOrCohort: "", keyResult: "", limitations: "" },
      notes: "",
      createdAt: new Date().toISOString(),
    };
    onAddPublications([pub]);
    onToast(`Added '${pub.title.slice(0, 48)}' (${pub.citekey}).`);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4"
      onClick={() => { if (!busy) onClose(); }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-paper-modal-title"
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-4 py-3">
          <div>
            <h3 id="add-paper-modal-title" className="text-sm font-semibold text-[var(--ink)]">
              Add to Library
            </h3>
            <p className="font-mono text-[10.5px] text-[var(--muted)]">
              Crossref · OpenAlex · arXiv · BibTeX · RIS · Manual
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 3-Tab Switcher */}
        <div className="border-b border-[var(--border)] bg-[var(--surface-alt)]/60 px-4 py-2">
          <div className="grid grid-cols-3 gap-1 rounded border border-[var(--border)] bg-[var(--bg)] p-0.5 text-[11.5px]">
            {(
              [
                ["single", "DOI / arXiv", Search],
                ["batch", "Batch / BibTeX", Layers],
                ["manual", "Manual Entry", FileText],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                disabled={busy}
                onClick={() => { setTab(id); setError(null); }}
                className={`inline-flex h-7 items-center justify-center gap-1.5 rounded font-medium transition-colors ${
                  tab === id
                    ? "bg-[var(--accent)] text-white"
                    : "text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
                }`}
              >
                <Icon className="h-3 w-3" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3 p-4 text-xs">
          {error && (
            <div className="rounded border border-red-500/30 bg-red-500/10 px-3 py-2 text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {tab === "single" && (
            <>
              <label htmlFor="doi-resolver-input" className="block text-xs font-medium text-[var(--ink)]">
                DOI, arXiv ID, or paper title
              </label>
              <input
                id="doi-resolver-input"
                autoFocus
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") void handleSingleResolve(); }}
                placeholder="10.1038/s41586-021-03819-2 or 1706.03762"
                className="h-9 w-full rounded border border-[var(--border)] bg-[var(--surface)] px-3 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              />
              <p className="text-[11px] text-[var(--muted)]">
                Resolves structured bibliographic metadata and retraction checks directly from Crossref, OpenAlex, and arXiv.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-8 rounded border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy || !query.trim()}
                  onClick={() => void handleSingleResolve()}
                  className="inline-flex h-8 items-center gap-1.5 rounded bg-[var(--accent)] px-3.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{busy ? "Resolving…" : "Resolve & Add"}</span>
                </button>
              </div>
            </>
          )}

          {tab === "batch" && (
            <>
              <label htmlFor="batch-paste-input" className="block text-xs font-medium text-[var(--ink)]">
                Paste DOIs / arXiv IDs (up to 30 lines), BibTeX, RIS, or CSL-JSON
              </label>
              <textarea
                id="batch-paste-input"
                autoFocus
                rows={7}
                value={batchText}
                onChange={e => setBatchText(e.target.value)}
                placeholder={"10.1038/s41586-021-03819-2\n1706.03762\n— or paste @article{...} BibTeX / RIS records —"}
                className="w-full rounded border border-[var(--border)] bg-[var(--surface)] p-2.5 font-mono text-[11px] text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              />
              {batchProgress && (
                <div className="space-y-1 font-mono text-[11px]">
                  <div className="flex justify-between text-[var(--muted)]">
                    <span>Resolving batch…</span>
                    <span>
                      {batchProgress.done}/{batchProgress.total}
                      {batchProgress.failed > 0 ? ` (${batchProgress.failed} failed)` : ""}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-sm bg-[var(--surface-alt)]">
                    <div
                      className="h-full bg-[var(--accent)] transition-[width]"
                      style={{ width: `${Math.round((batchProgress.done / Math.max(1, batchProgress.total)) * 100)}%` }}
                    />
                  </div>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={onClose}
                  className="h-8 rounded border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy || !batchText.trim()}
                  onClick={() => void handleBatchImport()}
                  className="inline-flex h-8 items-center gap-1.5 rounded bg-[var(--accent)] px-3.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{busy ? "Importing…" : "Import Batch"}</span>
                </button>
              </div>
            </>
          )}

          {tab === "manual" && (
            <div className="space-y-2.5">
              <div>
                <label className="text-[11px] font-medium text-[var(--muted)]">Title *</label>
                <input
                  autoFocus
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                  placeholder="Full paper, book, or protocol title"
                  className="mt-1 h-8 w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="text-[11px] font-medium text-[var(--muted)]">Authors</label>
                  <input
                    value={authors}
                    onChange={e => setAuthors(e.target.value)}
                    placeholder="Curie, M., Curie, P."
                    className="mt-1 h-8 w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-[var(--muted)]">Year</label>
                  <input
                    value={year}
                    onChange={e => setYear(e.target.value.replace(/[^\d]/g, "").slice(0, 4))}
                    placeholder="2027"
                    className="mt-1 h-8 w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-medium text-[var(--muted)]">Journal / Venue</label>
                  <input
                    value={venue}
                    onChange={e => setVenue(e.target.value)}
                    placeholder="Nature Methods"
                    className="mt-1 h-8 w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-[var(--muted)]">Citekey (optional)</label>
                  <input
                    value={citekey}
                    onChange={e => setCitekey(e.target.value)}
                    placeholder="auto-generated"
                    className="mt-1 h-8 w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-medium text-[var(--muted)]">DOI (optional)</label>
                  <input
                    value={doi}
                    onChange={e => setDoi(e.target.value)}
                    placeholder="10.1038/..."
                    className="mt-1 h-8 w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-[var(--muted)]">Tags (comma-separated)</label>
                  <input
                    value={tagsRaw}
                    onChange={e => setTagsRaw(e.target.value)}
                    placeholder="methods, assay, replication"
                    className="mt-1 h-8 w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] font-medium text-[var(--muted)]">Abstract (optional)</label>
                <textarea
                  rows={2}
                  value={abstractText}
                  onChange={e => setAbstractText(e.target.value)}
                  placeholder="Summary or key abstract…"
                  className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-8 rounded border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleManualAdd}
                  className="inline-flex h-8 items-center gap-1.5 rounded bg-[var(--accent)] px-3.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Paper</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
