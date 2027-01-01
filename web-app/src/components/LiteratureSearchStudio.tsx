// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Built-in Global Scientific Literature Search & 1-Click Legal Open-Access PDF Downloader.
// Searches OpenAlex (250M+ works), arXiv, and Europe PMC / PubMed directly inside Scientifica.

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Check,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Plus,
  Search,
} from "lucide-react";
import type { Publication } from "../engines/types";
import {
  downloadOpenAccessPDF,
  formatByteSize,
  searchResultToPublication,
  searchScientificLiterature,
  type AIStagedContextItem,
  type LiteratureSearchResult,
  type LiteratureSort,
  type LiteratureSource,
  type PDFDownloadProgress,
} from "../services/network";
import { scoreTitleSimilarity } from "../engines/legacyParity";

interface LiteratureSearchStudioProps {
  publications: Publication[];
  initialQuery?: string;
  onAddAndAttachPDF: (pub: Publication, pdfFile: File | null, openInReader: boolean) => Promise<void>;
  onOpenExistingPublication: (pubId: string) => void;
  onAddRecordToChat?: (ctx: AIStagedContextItem) => void;
  onToast: (msg: string) => void;
}

const EXAMPLE_QUERIES = [
  "Attention Is All You Need",
  "AlphaFold protein structure prediction",
  "CRISPR prime editing",
  "DerSimonian Laird meta-analysis",
  "statcheck Nuijten",
];

export function LiteratureSearchStudio({
  publications,
  initialQuery = "",
  onAddAndAttachPDF,
  onOpenExistingPublication,
  onAddRecordToChat,
  onToast,
}: LiteratureSearchStudioProps) {
  const [query, setQuery] = useState(initialQuery);
  const [source, setSource] = useState<LiteratureSource>("all");
  const [sort, setSort] = useState<LiteratureSort>("relevance");
  const [openAccessOnly, setOpenAccessOnly] = useState(false);
  const [yearFrom, setYearFrom] = useState("");
  const [results, setResults] = useState<LiteratureSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<PDFDownloadProgress | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    return () => abortRef.current?.abort();
  }, []);

  useEffect(() => {
    const trimmed = initialQuery.trim();
    if (trimmed) {
      setQuery(trimmed);
      void runSearch(trimmed);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  const findExistingMatch = (hit: LiteratureSearchResult): Publication | undefined => {
    const normDoi = (d?: string) =>
      d
        ?.trim()
        .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
        .replace(/^doi:\s*/i, "")
        .toLowerCase();
    const normArxiv = (a?: string) =>
      a
        ?.trim()
        .replace(/^arXiv:\s*/i, "")
        .replace(/v\d+$/i, "")
        .toLowerCase();
    const hitDoi = normDoi(hit.doi);
    const hitArxiv = normArxiv(hit.arxivID);
    const hitTitle = hit.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    return publications.find(p => {
      const pDoi = normDoi(p.doi);
      const pArxiv = normArxiv(p.arxivID);
      if (hitDoi && pDoi && pDoi === hitDoi) return true;
      if (hitArxiv && pArxiv && pArxiv === hitArxiv) return true;
      const pTitle = p.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      return pTitle.length > 12 && pTitle === hitTitle;
    });
  };

  const runSearch = async (overrideQuery?: string, overrideSource?: LiteratureSource, overrideSort?: LiteratureSort, overrideOA?: boolean) => {
    const q = (overrideQuery ?? query).trim();
    if (!q) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setLoading(true);
    setErrorMsg(null);
    setHasSearched(true);
    try {
      const yNum = Number.parseInt(yearFrom, 10);
      const hits = await searchScientificLiterature({
        query: q,
        source: overrideSource ?? source,
        sort: overrideSort ?? sort,
        openAccessOnly: overrideOA ?? openAccessOnly,
        yearFrom: Number.isFinite(yNum) && yNum >= 1900 ? yNum : undefined,
        signal: ctrl.signal,
      });
      if (!ctrl.signal.aborted) {
        setResults(hits);
      }
    } catch (err) {
      if (!ctrl.signal.aborted) {
        setErrorMsg(err instanceof Error ? err.message : "Search failed.");
      }
    } finally {
      if (!ctrl.signal.aborted) {
        setLoading(false);
      }
    }
  };

  const handleDownloadAndRead = async (hit: LiteratureSearchResult, existing?: Publication) => {
    setBusyId(hit.id);
    setDownloadProgress(null);
    try {
      const targetPub = existing ?? searchResultToPublication(hit);
      const { file, sourceUrl } = await downloadOpenAccessPDF(
        {
          title: targetPub.title,
          citekey: targetPub.citekey,
          pdfUrl: hit.pdfUrl,
          arxivID: targetPub.arxivID ?? hit.arxivID,
          doi: targetPub.doi ?? hit.doi,
          pmcid: hit.pmcid,
        },
        p => setDownloadProgress(p)
      );
      await onAddAndAttachPDF(targetPub, file, true);
      const host = (() => {
        try {
          return new URL(sourceUrl).hostname;
        } catch {
          return "open-access mirror";
        }
      })();
      onToast(`Downloaded ${formatByteSize(file.size)} from ${host} → Local IndexedDB.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Direct PDF unavailable.";
      // Still save metadata if not already in library so the user keeps the reference
      if (!existing) {
        const fallbackPub = searchResultToPublication(hit);
        await onAddAndAttachPDF(fallbackPub, null, false);
        onToast(`Added metadata (PDF gated: ${msg})`);
      } else {
        onToast(`PDF download unavailable: ${msg}`);
      }
    } finally {
      setBusyId(null);
      setDownloadProgress(null);
    }
  };

  const handleAddMetadataOnly = async (hit: LiteratureSearchResult) => {
    setBusyId(hit.id);
    try {
      const pub = searchResultToPublication(hit);
      await onAddAndAttachPDF(pub, null, false);
      onToast(`Added to library: ${pub.citekey}`);
    } finally {
      setBusyId(null);
    }
  };

  const oaCount = useMemo(() => results.filter(r => Boolean(r.pdfUrl)).length, [results]);

  // Day-1 Zotero publication-panel disambiguation: when searching a specific title (>= 4 words),
  // separate confident title matches (>= 0.65) from weak/unverified alternatives so researchers never cite the wrong paper.
  const { primaryResults, unverifiedResults, isTitleVerificationMode } = useMemo(() => {
    const words = query.trim().split(/\s+/).filter(Boolean);
    const titleMode = words.length >= 4 && !/^10\.\d{4,9}\//.test(query.trim());
    if (!titleMode || results.length <= 3) {
      return { primaryResults: results, unverifiedResults: [] as LiteratureSearchResult[], isTitleVerificationMode: false };
    }
    const scored = results.map(r => ({ r, score: scoreTitleSimilarity(query, r.title) }));
    const strong = scored.filter(s => s.score >= 0.65).sort((a, b) => b.score - a.score);
    if (strong.length === 0 || strong.length === results.length) {
      return { primaryResults: results, unverifiedResults: [] as LiteratureSearchResult[], isTitleVerificationMode: false };
    }
    const strongSet = new Set(strong.map(s => s.r.id));
    return {
      primaryResults: strong.map(s => s.r),
      unverifiedResults: results.filter(r => !strongSet.has(r.id)),
      isTitleVerificationMode: true,
    };
  }, [query, results]);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg)]">
      {/* Search Bar & Controls */}
      <div className="shrink-0 border-b border-[var(--border)] bg-[var(--surface)] px-5 py-2.5">
        <div className="mx-auto max-w-5xl space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-2">
              <h1 className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--ink)]">
                Literature Index
              </h1>
              <span className="hidden font-mono text-[11px] text-[var(--muted)] sm:inline">
                OpenAlex · arXiv · Europe PMC
              </span>
            </div>
            {hasSearched && !loading && (
              <div className="font-mono text-[11px] tabular-nums text-[var(--muted)]">
                {results.length} works · <span className="text-[var(--ok)]">{oaCount} OA PDF</span>
              </div>
            )}
          </div>

          <form
            onSubmit={e => {
              e.preventDefault();
              runSearch();
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <div className="relative min-w-[240px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
              <input
                ref={inputRef}
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search title, topic, author, DOI (10.1038/…), or arXiv ID (1706.03762)…"
                className="h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] pl-9 pr-3 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !query.trim()}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[var(--accent)] px-4 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
              <span>Search</span>
            </button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div
              role="tablist"
              aria-label="Literature index source"
              className="inline-flex h-7 items-center rounded-md border border-[var(--border)] bg-[var(--surface-alt)] p-0.5"
            >
              {(
                [
                  ["all", "All Sources"],
                  ["openalex", "OpenAlex"],
                  ["arxiv", "arXiv"],
                  ["europepmc", "PubMed / PMC"],
                ] as Array<[LiteratureSource, string]>
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  role="tab"
                  aria-selected={source === val}
                  onClick={() => {
                    setSource(val);
                    if (query.trim()) runSearch(query, val, sort, openAccessOnly);
                  }}
                  className={`h-6 rounded-[4px] px-2.5 text-[11.5px] font-medium transition-colors ${
                    source === val
                      ? "bg-[var(--surface)] text-[var(--ink)] shadow-2xs ring-1 ring-black/5 dark:ring-white/10"
                      : "text-[var(--muted)] hover:text-[var(--ink)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                role="switch"
                aria-checked={openAccessOnly}
                onClick={() => {
                  const next = !openAccessOnly;
                  setOpenAccessOnly(next);
                  if (query.trim()) runSearch(query, source, sort, next);
                }}
                className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[11.5px] font-medium transition-colors ${
                  openAccessOnly
                    ? "border-[var(--ok)]/40 bg-[var(--ok-subtle)] text-[var(--ok)]"
                    : "border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]"
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${openAccessOnly ? "bg-[var(--ok)]" : "bg-[var(--border-strong)]"}`} />
                <span>OA PDF only</span>
              </button>

              <input
                type="number"
                inputMode="numeric"
                min={1900}
                max={2030}
                value={yearFrom}
                onChange={e => setYearFrom(e.target.value)}
                placeholder="Year ≥"
                aria-label="Minimum publication year"
                className="h-7 w-[74px] rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[11px] tabular-nums text-[var(--ink)] outline-none transition-colors [appearance:textfield] focus:border-[var(--accent)] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />

              <select
                value={sort}
                onChange={e => {
                  const next = e.target.value as LiteratureSort;
                  setSort(next);
                  if (query.trim()) runSearch(query, source, next, openAccessOnly);
                }}
                aria-label="Sort results"
                className="h-7 rounded border border-[var(--border)] bg-[var(--bg)] px-2 text-[11.5px] text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              >
                <option value="relevance">Sort: Relevance</option>
                <option value="citations">Sort: Most Cited</option>
                <option value="newest">Sort: Newest</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Results Body */}
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <div className="mx-auto max-w-5xl">
          {errorMsg && (
            <div className="mb-4 rounded-md border border-[var(--danger)]/30 bg-[var(--danger-subtle)] px-3.5 py-2.5 text-xs text-[var(--danger)]">
              {errorMsg}
            </div>
          )}

          {!hasSearched ? (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6">
              <div className="text-xs font-semibold text-[var(--ink)]">Quick Scientific Searches</div>
              <p className="mt-1 text-xs text-[var(--muted)]">
                Try a landmark paper, clinical topic, DOI, or arXiv ID. Open-Access PDFs download straight into your local library and open immediately in the PDF Studio Reader.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {EXAMPLE_QUERIES.map(ex => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => {
                      setQuery(ex);
                      runSearch(ex);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    <Search className="h-3 w-3 text-[var(--muted)]" />
                    <span>{ex}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-xs text-[var(--muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              <span>Querying OpenAlex, arXiv &amp; Europe PMC…</span>
            </div>
          ) : results.length === 0 ? (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-10 text-center text-xs text-[var(--muted)]">
              No matching works found. Try broadening your query or unchecking &ldquo;Direct PDF only&rdquo;.
            </div>
          ) : (
            <div className="space-y-4">
              {isTitleVerificationMode && (
                <div className="rounded-md border border-[var(--accent)]/30 bg-[var(--accent-subtle)] px-3 py-2 text-xs text-[var(--accent)]">
                  <strong>{primaryResults.length} confident title {primaryResults.length === 1 ? "match" : "matches"}</strong> · verify authors &amp; year before citing. {unverifiedResults.length} lower-similarity record(s) collapsed below.
                </div>
              )}
              <div className="divide-y divide-[var(--border)] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
              {primaryResults.map(hit => {
                const existing = findExistingMatch(hit);
                const isBusy = busyId === hit.id;
                const isExpanded = expandedId === hit.id;
                const canDirectDownload = Boolean(hit.pdfUrl || hit.arxivID || hit.pmcid);
                const isExact = isTitleVerificationMode && scoreTitleSimilarity(query, hit.title) >= 0.8;

                return (
                  <div key={hit.id} className="p-4 transition-colors hover:bg-[var(--surface-alt)]/40">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10.5px]">
                          {isExact && (
                            <span className="rounded bg-[var(--accent-subtle)] px-1.5 py-0.5 font-semibold text-[var(--accent)]">
                              Exact title match
                            </span>
                          )}
                          {hit.sources.map(src => (
                            <span
                              key={src}
                              className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 text-[var(--muted)]"
                            >
                              {src}
                            </span>
                          ))}
                          {canDirectDownload ? (
                            <span className="rounded bg-[var(--ok-subtle)] px-1.5 py-0.5 font-semibold text-[var(--ok)]">
                              Open-Access PDF
                            </span>
                          ) : (
                            <span className="rounded bg-[var(--surface-alt)] px-1.5 py-0.5 text-[var(--muted)]">
                              Publisher / Gated
                            </span>
                          )}
                          {hit.isRetracted && (
                            <span className="inline-flex items-center gap-1 rounded bg-[var(--danger-subtle)] px-1.5 py-0.5 font-semibold text-[var(--danger)]">
                              <AlertTriangle className="h-3 w-3" />
                              RETRACTED
                            </span>
                          )}
                          {hit.citedByCount !== null && (
                            <span className="tabular-nums text-[var(--muted)]">
                              {hit.citedByCount.toLocaleString()} citations
                            </span>
                          )}
                        </div>

                        <h2 className="mt-1.5 text-[13.5px] font-semibold leading-snug text-[var(--ink)]">
                          {hit.title}
                        </h2>
                        <p className="mt-0.5 text-xs text-[var(--muted)]">
                          {hit.authors}
                          {hit.year ? ` (${hit.year})` : ""}
                          {hit.venue ? ` · ${hit.venue}` : ""}
                        </p>

                        <div className="mt-1 flex flex-wrap items-center gap-3 font-mono text-[11px] text-[var(--muted)]">
                          {hit.doi && <span>DOI: {hit.doi}</span>}
                          {hit.arxivID && <span>arXiv: {hit.arxivID}</span>}
                          {hit.pmcid && <span>{hit.pmcid}</span>}
                        </div>

                        {hit.abstractText && (
                          <div className="mt-2">
                            <p
                              className={`text-xs leading-relaxed text-[var(--muted)] ${
                                isExpanded ? "" : "line-clamp-2"
                              }`}
                            >
                              {hit.abstractText}
                            </p>
                            {hit.abstractText.length > 220 && (
                              <button
                                type="button"
                                onClick={() => setExpandedId(isExpanded ? null : hit.id)}
                                className="mt-0.5 text-[11px] font-medium text-[var(--accent)] hover:underline"
                              >
                                {isExpanded ? "Collapse abstract" : "Show full abstract"}
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Right Action Column */}
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:flex-col sm:items-end">
                        {existing?.hasLocalPDF ? (
                          <button
                            type="button"
                            onClick={() => onOpenExistingPublication(existing.id)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--ok)]/40 bg-[var(--ok-subtle)] px-3 text-xs font-medium text-[var(--ok)] hover:opacity-90"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>Open Local PDF</span>
                          </button>
                        ) : canDirectDownload ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDownloadAndRead(hit, existing)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Download className="h-3.5 w-3.5" />
                            )}
                            <span>{existing ? "Download & Open PDF" : "Download & Read PDF"}</span>
                          </button>
                        ) : null}

                        {!existing ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleAddMetadataOnly(hit)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)] disabled:opacity-50"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Add Metadata</span>
                          </button>
                        ) : !existing.hasLocalPDF ? (
                          <button
                            type="button"
                            onClick={() => onOpenExistingPublication(existing.id)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                          >
                            <BookOpen className="h-3.5 w-3.5" />
                            <span>In Library</span>
                          </button>
                        ) : null}

                        {onAddRecordToChat && (
                          <button
                            type="button"
                            onClick={() => {
                              const recText = [
                                `Title: ${hit.title}`,
                                `Authors: ${hit.authors}`,
                                `Year: ${hit.year ?? "n.d."} | Venue: ${hit.venue || "n/a"}`,
                                hit.doi ? `DOI: ${hit.doi}` : "",
                                hit.arxivID ? `arXiv: ${hit.arxivID}` : "",
                                hit.abstractText ? `Abstract: ${hit.abstractText}` : "",
                              ]
                                .filter(Boolean)
                                .join("\n");
                              onAddRecordToChat({
                                id: `search-${hit.id}`,
                                kind: "paper",
                                label: `Indexed record: ${hit.title.slice(0, 48)}`,
                                text: recText,
                              });
                            }}
                            title="Attach indexed publication details to Scientific AI chat"
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs font-medium text-[var(--accent)] hover:border-[var(--accent)]"
                          >
                            <span>+ Chat</span>
                          </button>
                        )}

                        {hit.landingUrl && (
                          <a
                            href={hit.landingUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-7 items-center gap-1 px-1.5 font-mono text-[11px] text-[var(--muted)] hover:text-[var(--accent)]"
                          >
                            <FileText className="h-3 w-3" />
                            <span>Source</span>
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        )}
                      </div>
                    </div>

                    {isBusy && downloadProgress && (
                      <div className="mt-3 space-y-1.5 border-t border-[var(--border)] pt-2.5 font-mono text-[11px]">
                        <div className="flex items-center justify-between gap-2 text-[var(--ink)]">
                          <span className="truncate">{downloadProgress.message}</span>
                          {downloadProgress.percent !== null && (
                            <span className="shrink-0 tabular-nums text-[var(--accent)]">
                              {downloadProgress.percent}%
                            </span>
                          )}
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-sm bg-[var(--surface-alt)]">
                          <div
                            className={`h-full bg-[var(--accent)] transition-[width] duration-150 ${
                              downloadProgress.percent === null ? "w-1/3 animate-pulse" : ""
                            }`}
                            style={
                              downloadProgress.percent !== null
                                ? { width: `${downloadProgress.percent}%` }
                                : undefined
                            }
                          />
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[10.5px] text-[var(--muted)]">
                          <span className="truncate">
                            <span className="text-[var(--ink)]">From:</span>{" "}
                            {downloadProgress.sourceUrl ?? downloadProgress.sourceHost}
                          </span>
                          <span>
                            <span className="text-[var(--ink)]">To:</span> {downloadProgress.destination}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              </div>
              {unverifiedResults.length > 0 && (
                <details className="rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                  <summary className="cursor-pointer select-none px-4 py-2.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)]">
                    {unverifiedResults.length} other results · not verified as an exact title match
                  </summary>
                  <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
                    {unverifiedResults.map(hit => {
                      const existing = findExistingMatch(hit);
                      const isBusy = busyId === hit.id;
                      const canDirectDownload = Boolean(hit.pdfUrl || hit.arxivID || hit.pmcid);
                      return (
                        <div key={hit.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-[var(--ink)]">{hit.title}</div>
                            <div className="mt-0.5 text-[11px] text-[var(--muted)]">
                              {hit.authors}
                              {hit.year ? ` (${hit.year})` : ""}
                              {hit.doi ? ` · DOI ${hit.doi}` : ""}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {existing?.hasLocalPDF ? (
                              <button
                                type="button"
                                onClick={() => onOpenExistingPublication(existing.id)}
                                className="rounded border border-[var(--ok)]/40 bg-[var(--ok-subtle)] px-2 py-1 text-[11px] font-medium text-[var(--ok)]"
                              >
                                Open Local PDF
                              </button>
                            ) : canDirectDownload ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDownloadAndRead(hit, existing)}
                                className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--accent)]"
                              >
                                Download PDF
                              </button>
                            ) : null}
                            {hit.landingUrl && (
                              <a
                                href={hit.landingUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="px-1.5 font-mono text-[11px] text-[var(--accent)] hover:underline"
                              >
                                Source
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </details>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
