// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Built-in Article Browser & Legal Open-Access PDF Finder.
// Runs Unpaywall + OpenAlex + Semantic Scholar + Europe PMC + arXiv discovery,
// previews embeddable OA pages in-app, offers 1-click Google Scholar / Publisher / Institutional
// search launchers, direct `.pdf` URL import, and drag-and-drop local PDF attachment.

import { useEffect, useRef, useState } from "react";
import {
  Download,
  ExternalLink,
  FileText,
  Globe,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  Upload,
  X,
} from "lucide-react";
import {
  discoverArticleLocations,
  downloadOpenAccessPDF,
  formatByteSize,
  type ArticleDiscoveryResult,
  type PDFDownloadProgress,
} from "../services/network";

export interface ArticleBrowserTarget {
  title: string;
  authors?: string;
  year?: number | string | null;
  venue?: string;
  doi?: string;
  arxivID?: string;
  citekey?: string;
  abstractText?: string;
  notes?: string;
}

export interface ArticleBrowserPanelProps {
  target: ArticleBrowserTarget;
  inline?: boolean;
  autoFetchOnMount?: boolean;
  onAttachPDF: (file: File) => Promise<void>;
  onClose?: () => void;
  onToast?: (msg: string) => void;
}

export function ArticleBrowserPanel({
  target,
  inline = false,
  autoFetchOnMount = false,
  onAttachPDF,
  onClose,
  onToast,
}: ArticleBrowserPanelProps) {
  const [discovering, setDiscovering] = useState(true);
  const [discovery, setDiscovery] = useState<ArticleDiscoveryResult | null>(null);
  const [fetching, setFetching] = useState(false);
  const [progress, setProgress] = useState<PDFDownloadProgress | null>(null);
  const [lastFailure, setLastFailure] = useState<string | null>(null);
  const [customPdfUrl, setCustomPdfUrl] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const autoTriedKeyRef = useRef<string>("");

  const cleanDoi = target.doi?.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "");
  const cleanArxiv = target.arxivID?.trim().replace(/^https?:\/\/arxiv\.org\/(abs|pdf)\//i, "").replace(/\.pdf$/i, "");
  const numericYear =
    typeof target.year === "number"
      ? target.year
      : typeof target.year === "string" && /^\d{4}$/.test(target.year)
        ? Number.parseInt(target.year, 10)
        : null;

  const targetKey = `${target.citekey || ""}|${cleanDoi || ""}|${cleanArxiv || ""}|${target.title}`;

  // Build smart external scholarly discovery URLs (for institutional login / author preprints / Google Scholar PDFs)
  const effectiveTitle = discovery?.title || target.title;
  const effectiveDoi = discovery?.doi || cleanDoi;
  const effectiveArxiv = discovery?.arxivID || cleanArxiv;
  const firstAuthorWord = (discovery?.authors || target.authors || "").split(/[,;\s]+/).find(w => w.length >= 3) || "";
  const scholarPdfUrl = `https://scholar.google.com/scholar?q=${encodeURIComponent(`"${effectiveTitle}" filetype:pdf`)}`;
  const scholarPageUrl = `https://scholar.google.com/scholar?q=${encodeURIComponent([effectiveTitle, firstAuthorWord, numericYear ?? ""].filter(Boolean).join(" "))}`;
  const semanticScholarUrl = `https://www.semanticscholar.org/search?q=${encodeURIComponent(effectiveTitle)}`;
  const arxivSearchUrl = `https://arxiv.org/search/?query=${encodeURIComponent(effectiveTitle)}&searchtype=title`;
  const europePmcSearchUrl = `https://europepmc.org/search?query=${encodeURIComponent(`TITLE:"${effectiveTitle}"`)}`;
  const doiUrl = effectiveDoi ? `https://doi.org/${encodeURI(effectiveDoi)}` : null;

  const runDirectDownload = async (opts: {
    pdfUrl?: string;
    pdfCandidates?: string[];
    doi?: string;
    arxivID?: string;
    pmcid?: string;
    silentFailure?: boolean;
  }) => {
    setFetching(true);
    setProgress(null);
    setLastFailure(null);
    try {
      const { file, sourceUrl } = await downloadOpenAccessPDF(
        {
          title: effectiveTitle,
          citekey: target.citekey,
          pdfUrl: opts.pdfUrl,
          pdfCandidates: opts.pdfCandidates,
          doi: opts.doi ?? effectiveDoi,
          arxivID: opts.arxivID ?? effectiveArxiv,
          pmcid: opts.pmcid ?? discovery?.pmcid,
        },
        p => setProgress(p)
      );
      await onAttachPDF(file);
      let host = "open-access repository";
      try {
        host = new URL(sourceUrl).hostname;
      } catch {
        // ignore
      }
      onToast?.(`Downloaded ${file.name} (${formatByteSize(file.size)}) from ${host}.`);
      onClose?.();
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "No direct Open-Access PDF was downloadable.";
      setLastFailure(msg);
      if (!opts.silentFailure) onToast?.(msg);
      return false;
    } finally {
      setFetching(false);
      setProgress(null);
    }
  };

  // Discover all OA locations & optionally auto-fetch legal OA PDF once on mount
  useEffect(() => {
    let cancelled = false;
    setDiscovering(true);
    setDiscovery(null);
    setLastFailure(null);
    setPreviewUrl(null);

    (async () => {
      try {
        const res = await discoverArticleLocations({
          title: target.title,
          authors: target.authors,
          year: numericYear,
          doi: cleanDoi,
          arxivID: cleanArxiv,
        });
        if (cancelled) return;
        setDiscovery(res);
        setDiscovering(false);

        const firstEmbed = res.landingPages.find(l => l.isEmbeddable && !l.isPdf);
        if (firstEmbed) setPreviewUrl(firstEmbed.url);

        if (autoFetchOnMount && autoTriedKeyRef.current !== targetKey) {
          autoTriedKeyRef.current = targetKey;
          if (res.pdfCandidates.length > 0 || res.arxivID || res.pmcid || res.doi) {
            await runDirectDownload({
              pdfCandidates: res.pdfCandidates,
              doi: res.doi,
              arxivID: res.arxivID,
              pmcid: res.pmcid,
              silentFailure: true,
            });
          } else {
            setLastFailure("No direct Open-Access PDF found — browse institutional, Scholar, or publisher sources below.");
          }
        }
      } catch {
        if (!cancelled) {
          setDiscovering(false);
          setLastFailure("Could not reach discovery index. Try external links or drop a local PDF.");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey]);

  const handleLocalFile = async (file: File | null | undefined) => {
    if (!file) return;
    if (file.type && file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      onToast?.("Please attach a valid .pdf file.");
      return;
    }
    await onAttachPDF(file);
    onToast?.(`Attached ${file.name} (${formatByteSize(file.size)}) to library.`);
    onClose?.();
  };

  const handleCustomUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customPdfUrl.trim();
    if (!trimmed.startsWith("https://")) {
      onToast?.("Paste an HTTPS link to a direct .pdf file.");
      return;
    }
    await runDirectDownload({ pdfUrl: trimmed, pdfCandidates: [trimmed] });
  };

  return (
    <div
      className={`flex h-full min-h-0 flex-col bg-[var(--bg)] text-[var(--ink)] ${dragging ? "ring-2 ring-inset ring-[var(--accent)]" : ""}`}
      onDragOver={e => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={async e => {
        e.preventDefault();
        setDragging(false);
        await handleLocalFile(e.dataTransfer.files?.[0]);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={async e => {
          const f = e.target.files?.[0];
          e.target.value = "";
          await handleLocalFile(f);
        }}
      />

      {/* Top Browser Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded bg-[var(--accent-subtle)] text-[var(--accent)]">
            <Globe className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate font-serif text-[14px] font-semibold leading-tight text-[var(--ink)]">
              {effectiveTitle}
            </h3>
            <p className="truncate font-mono text-[10.5px] text-[var(--muted)]">
              {[discovery?.authors || target.authors, discovery?.year || numericYear, discovery?.venue || target.venue]
                .filter(Boolean)
                .join(" · ") || "Built-in Article Browser & OA PDF Finder"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-7 items-center gap-1.5 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[11.5px] font-medium text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Attach Local PDF…</span>
          </button>
          {!inline && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Article Browser"
              className="inline-flex h-7 w-7 items-center justify-center rounded border border-[var(--border)] text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Live Auto-Fetch / Download Progress Banner */}
      {(fetching || discovering) && (
        <div className="border-b border-[var(--border)] bg-[var(--accent-subtle)] px-4 py-2 font-mono text-[11px]">
          <div className="flex items-center justify-between gap-2 text-[var(--accent)]">
            <span className="inline-flex items-center gap-1.5 truncate font-medium">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              {fetching
                ? progress?.message || "Downloading legal Open-Access PDF…"
                : "Searching Unpaywall, OpenAlex, Semantic Scholar, Europe PMC & arXiv…"}
            </span>
            {progress?.percent !== null && progress?.percent !== undefined && (
              <span className="shrink-0 tabular-nums">{progress.percent}%</span>
            )}
          </div>
          {fetching && (
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--border)]">
              <div
                className={`h-full bg-[var(--accent)] transition-all ${
                  progress?.percent === null || progress?.percent === undefined ? "w-1/3 animate-pulse" : ""
                }`}
                style={
                  progress?.percent !== null && progress?.percent !== undefined
                    ? { width: `${progress.percent}%` }
                    : undefined
                }
              />
            </div>
          )}
        </div>
      )}

      {/* Direct PDF URL Paste Bar */}
      <form
        onSubmit={e => void handleCustomUrlSubmit(e)}
        className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2"
      >
        <div className="relative min-w-[220px] flex-1">
          <Link2 className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
          <input
            type="url"
            value={customPdfUrl}
            onChange={e => setCustomPdfUrl(e.target.value)}
            placeholder="Paste a direct HTTPS .pdf URL (university, arXiv, PMLR, PMC, publisher OA) to fetch & save locally…"
            className="h-7 w-full rounded border border-[var(--border)] bg-[var(--bg)] pl-8 pr-2.5 font-mono text-[11px] text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent)]"
          />
        </div>
        <button
          type="submit"
          disabled={fetching || !customPdfUrl.trim()}
          className="inline-flex h-7 items-center gap-1.5 rounded bg-[var(--accent)] px-2.5 text-[11.5px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-45"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Fetch URL</span>
        </button>
      </form>

      {/* Main Two-Column Content: Discovered Sources & Launchers (Left) + Built-in Preview / Abstract (Right) */}
      <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[var(--border)] overflow-hidden lg:grid-cols-[360px_1fr] lg:divide-x lg:divide-y-0">
        {/* Left Rail: OA PDF Candidates + Publisher / Scholar Launchers */}
        <div className="min-h-0 space-y-4 overflow-y-auto p-4 text-xs">
          {lastFailure && (
            <div className="rounded border border-[var(--warn)]/40 bg-[var(--warn-subtle)] p-2.5 text-[11.5px] text-[var(--ink)]">
              <div className="font-semibold text-[var(--warn)]">No automatic direct PDF downloaded</div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ink-2)]">{lastFailure}</p>
              <p className="mt-1 text-[10.5px] text-[var(--muted)]">
                Use the links below to open the publisher or author preprint page (with institutional access if gated), then drop the saved <span className="font-mono">.pdf</span> right here.
              </p>
            </div>
          )}

          {/* Direct OA PDF Mirrors discovered */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
                Open-Access PDF Mirrors ({discovery?.pdfCandidates.length ?? 0})
              </h4>
              <button
                type="button"
                disabled={fetching}
                onClick={() =>
                  void runDirectDownload({
                    pdfCandidates: discovery?.pdfCandidates,
                    doi: effectiveDoi,
                    arxivID: effectiveArxiv,
                    pmcid: discovery?.pmcid,
                  })
                }
                className="inline-flex items-center gap-1 font-mono text-[10.5px] font-medium text-[var(--accent)] hover:underline disabled:opacity-45"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Try All Mirrors</span>
              </button>
            </div>

            {discovery && discovery.pdfCandidates.length > 0 ? (
              <ul className="space-y-1.5">
                {discovery.pdfCandidates.map(url => {
                  let host = url;
                  try {
                    host = new URL(url).hostname;
                  } catch {
                    // ignore
                  }
                  return (
                    <li
                      key={url}
                      className="flex items-center justify-between gap-2 rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-mono text-[11px] font-medium text-[var(--ink)]">{host}</div>
                        <div className="truncate font-mono text-[10px] text-[var(--muted)]">{url}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={fetching}
                          onClick={() => void runDirectDownload({ pdfUrl: url, pdfCandidates: [url] })}
                          className="inline-flex h-6 items-center gap-1 rounded bg-[var(--accent)] px-2 text-[10.5px] font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-45"
                        >
                          <Download className="h-3 w-3" />
                          <span>Save</span>
                        </button>
                        <a
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          title="Open PDF in browser tab"
                          className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border)] text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--ink)]"
                        >
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : !discovering ? (
              <p className="rounded border border-dashed border-[var(--border)] px-2.5 py-2 text-[11px] text-[var(--muted)]">
                No direct OA PDF URL indexed in Unpaywall/OpenAlex/Semantic Scholar for this record.
              </p>
            ) : null}
          </section>

          {/* Built-in Scholarly Discovery Launchers (Always finds the article page!) */}
          <section className="space-y-2">
            <h4 className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
              Find Article &amp; Institutional Access
            </h4>
            <div className="grid grid-cols-2 gap-1.5">
              <a
                href={scholarPdfUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center justify-center gap-1.5 rounded bg-[var(--accent)] px-2.5 text-[11.5px] font-semibold text-white no-underline hover:bg-[var(--accent-hover)]"
              >
                <Search className="h-3.5 w-3.5" />
                <span>Scholar [PDF]</span>
              </a>
              <a
                href={scholarPageUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center justify-center gap-1.5 rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[11.5px] font-medium text-[var(--ink)] no-underline hover:border-[var(--accent)]"
              >
                <Globe className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Google Scholar</span>
              </a>
              <a
                href={semanticScholarUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center justify-center gap-1.5 rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[11.5px] font-medium text-[var(--ink)] no-underline hover:border-[var(--accent)]"
              >
                <ExternalLink className="h-3 w-3 text-[var(--muted)]" />
                <span>Semantic Scholar</span>
              </a>
              <a
                href={arxivSearchUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center justify-center gap-1.5 rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[11.5px] font-medium text-[var(--ink)] no-underline hover:border-[var(--accent)]"
              >
                <ExternalLink className="h-3 w-3 text-[var(--muted)]" />
                <span>arXiv Search</span>
              </a>
              <a
                href={europePmcSearchUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center justify-center gap-1.5 rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[11.5px] font-medium text-[var(--ink)] no-underline hover:border-[var(--accent)]"
              >
                <ExternalLink className="h-3 w-3 text-[var(--muted)]" />
                <span>Europe PMC</span>
              </a>
              {doiUrl && (
                <a
                  href={doiUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 items-center justify-center gap-1.5 rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[11.5px] font-medium text-[var(--ink)] no-underline hover:border-[var(--accent)]"
                >
                  <ExternalLink className="h-3 w-3 text-[var(--accent)]" />
                  <span>Publisher DOI</span>
                </a>
              )}
            </div>
          </section>

          {/* Discovered Landing Pages (click to preview in-app or open externally) */}
          {discovery && discovery.landingPages.length > 0 && (
            <section className="space-y-1.5">
              <h4 className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
                Discovered Article Pages ({discovery.landingPages.length})
              </h4>
              <ul className="space-y-1">
                {discovery.landingPages.slice(0, 8).map(src => (
                  <li
                    key={src.url}
                    className="flex items-center justify-between gap-2 rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-[var(--ink)]">{src.label}</div>
                      <div className="truncate font-mono text-[10px] text-[var(--muted)]">{src.host}</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {src.isEmbeddable && (
                        <button
                          type="button"
                          onClick={() => setPreviewUrl(src.url)}
                          className={`h-6 rounded px-2 font-mono text-[10px] font-medium ${
                            previewUrl === src.url
                              ? "bg-[var(--accent)] text-white"
                              : "border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--accent)]"
                          }`}
                        >
                          Preview
                        </button>
                      )}
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border)] text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--ink)]"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* Right Pane: Built-in Web Preview + Abstract + Drag-Drop Zone */}
        <div className="flex min-h-0 flex-col bg-[var(--surface-alt)]">
          {previewUrl ? (
            <>
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 font-mono text-[10.5px]">
                <span className="truncate text-[var(--muted)]">{previewUrl}</span>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewUrl(null)}
                    className="text-[var(--muted)] hover:text-[var(--ink)]"
                  >
                    Abstract
                  </button>
                  <a
                    href={previewUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline"
                  >
                    <span>Open Tab</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
              <iframe
                src={previewUrl}
                title={`Article preview: ${effectiveTitle}`}
                sandbox="allow-same-origin allow-scripts allow-popups allow-forms"
                referrerPolicy="no-referrer"
                className="min-h-[360px] w-full flex-1 border-0 bg-white"
              />
            </>
          ) : (
            <div className="flex flex-1 flex-col justify-between overflow-y-auto p-6">
              <div className="mx-auto w-full max-w-xl space-y-4">
                <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-5">
                  <div className="flex items-center gap-2 font-mono text-[10.5px] text-[var(--muted)]">
                    <FileText className="h-3.5 w-3.5 text-[var(--pdf-red)]" />
                    <span>{target.citekey || "article"}</span>
                    {effectiveDoi && <span>· DOI {effectiveDoi}</span>}
                    {effectiveArxiv && <span>· arXiv:{effectiveArxiv}</span>}
                  </div>
                  <h4 className="mt-2 font-serif text-[17px] font-semibold leading-snug text-[var(--ink)]">
                    {effectiveTitle}
                  </h4>
                  {(discovery?.authors || target.authors) && (
                    <p className="mt-1 text-[12.5px] text-[var(--ink-2)]">{discovery?.authors || target.authors}</p>
                  )}
                  {(discovery?.abstractText || target.abstractText) && (
                    <p className="mt-3 border-t border-[var(--border)] pt-3 text-[12.5px] leading-relaxed text-[var(--ink-2)]">
                      {discovery?.abstractText || target.abstractText}
                    </p>
                  )}
                </div>

                {/* Instant Drag-and-Drop PDF Catcher */}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex w-full flex-col items-center justify-center rounded-md border border-dashed border-[var(--border-strong)] bg-[var(--surface)] px-5 py-6 text-center transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent-subtle)]/35"
                >
                  <Upload className="h-5 w-5 text-[var(--accent)]" />
                  <span className="mt-2 text-xs font-semibold text-[var(--ink)]">
                    Drop downloaded .pdf anywhere here (or click to attach)
                  </span>
                  <span className="mt-0.5 font-mono text-[10.5px] text-[var(--muted)]">
                    Saved 100% locally in IndexedDB · immediately indexed &amp; linked into Citation Graph
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function ArticleBrowserModal(props: ArticleBrowserPanelProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") props.onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props]);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Article Browser: ${props.target.title}`}
      onClick={e => {
        if (e.target === e.currentTarget) props.onClose?.();
      }}
    >
      <div className="flex h-[min(86vh,760px)] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] shadow-2xl">
        <ArticleBrowserPanel {...props} inline={false} />
      </div>
    </div>
  );
}
