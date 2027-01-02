// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Manuscript v1 vs v2 Visual Pixel-Overlay & Semantic Word-Level Diff Studio.

import { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { buildPdfDocumentOptions } from "./pdfjsRuntime";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { ChevronLeft, ChevronRight, Download, GitCompare, Loader2, Upload, X } from "lucide-react";
import {
  computeVisualPixelDiff,
  diffPageText,
  exportDiffSummaryMarkdown,
  type PageTextDiffResult,
} from "./pdfDiffEngine";

interface PDFDiffModalProps {
  baseDoc: PDFDocumentProxy;
  baseName: string;
  baseExtractedPages: Array<{ page: number; text: string }>;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function PDFDiffModal({
  baseDoc,
  baseName,
  baseExtractedPages,
  onClose,
  onToast,
}: PDFDiffModalProps) {
  const [revisedDoc, setRevisedDoc] = useState<PDFDocumentProxy | null>(null);
  const [revisedName, setRevisedName] = useState("");
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [viewMode, setViewMode] = useState<"overlay" | "text">("overlay");
  const [changePct, setChangePct] = useState<number | null>(null);
  const [pageDiffs, setPageDiffs] = useState<PageTextDiffResult[]>([]);

  const diffCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const revisedTaskRef = useRef<pdfjsLib.PDFDocumentLoadingTask | null>(null);

  useEffect(() => {
    return () => {
      if (revisedTaskRef.current) {
        revisedTaskRef.current.destroy().catch(() => {});
        revisedTaskRef.current = null;
      }
    };
  }, []);

  const maxPages = revisedDoc ? Math.max(baseDoc.numPages, revisedDoc.numPages) : baseDoc.numPages;

  const handleLoadRevised = async (file: File | null | undefined) => {
    if (!file) return;
    setLoading(true);
    let prevTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const task = pdfjsLib.getDocument(buildPdfDocumentOptions(buf));
      const doc = await task.promise;
      prevTask = revisedTaskRef.current;
      revisedTaskRef.current = task;
      if (prevTask) prevTask.destroy().catch(() => {});
      setRevisedDoc(doc);
      setRevisedName(file.name);
      setPage(1);

      // Extract revised page text and run semantic diff across all pages (extracting v1 on demand if pending)
      const total = Math.max(baseDoc.numPages, doc.numPages);
      const results: PageTextDiffResult[] = [];
      for (let p = 1; p <= total; p++) {
        let textA = baseExtractedPages.find(x => x.page === p)?.text ?? "";
        if (!textA && p <= baseDoc.numPages) {
          const pgA = await baseDoc.getPage(p);
          const tcA = await pgA.getTextContent();
          textA = tcA.items
            .map(it => ("str" in it && typeof it.str === "string" ? it.str : ""))
            .join(" ")
            .replace(/\s+/g, " ")
            .trim();
        }
        let textB = "";
        if (p <= doc.numPages) {
          const pg = await doc.getPage(p);
          const tc = await pg.getTextContent();
          textB = tc.items
            .map(it => ("str" in it && typeof it.str === "string" ? it.str : ""))
            .join(" ")
            .replace(/\s+/g, " ")
            .trim();
        }
        results.push(diffPageText(textA, textB, p));
      }
      setPageDiffs(results);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not load revised PDF.");
    } finally {
      setLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  // Render Pixel-Overlay Diff for active page
  useEffect(() => {
    if (!revisedDoc || viewMode !== "overlay") return;
    let cancelled = false;

    (async () => {
      let cA: HTMLCanvasElement | null = null;
      let cB: HTMLCanvasElement | null = null;
      try {
        const scale = 1.25;
        const renderToCanvas = async (d: PDFDocumentProxy, p: number) => {
          const c = document.createElement("canvas");
          if (p > d.numPages) {
            c.width = 612;
            c.height = 792;
            const ctx = c.getContext("2d")!;
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, c.width, c.height);
            return c;
          }
          const pg = await d.getPage(p);
          const vp = pg.getViewport({ scale, rotation: pg.rotate });
          c.width = Math.max(1, Math.floor(vp.width));
          c.height = Math.max(1, Math.floor(vp.height));
          const ctx = c.getContext("2d", { alpha: false })!;
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, c.width, c.height);
          await pg.render({ canvasContext: ctx, viewport: vp, canvas: c }).promise;
          return c;
        };

        [cA, cB] = await Promise.all([renderToCanvas(baseDoc, page), renderToCanvas(revisedDoc, page)]);
        if (cancelled) return;

        const w = Math.max(cA.width, cB.width);
        const h = Math.max(cA.height, cB.height);
        const norm = (src: HTMLCanvasElement) => {
          const tmp = document.createElement("canvas");
          tmp.width = w;
          tmp.height = h;
          try {
            const ctx = tmp.getContext("2d")!;
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(src, 0, 0);
            return ctx.getImageData(0, 0, w, h);
          } finally {
            tmp.width = 0;
            tmp.height = 0;
          }
        };

        const dataA = norm(cA);
        const dataB = norm(cB);
        const outCanvas = diffCanvasRef.current;
        if (!outCanvas || cancelled) return;
        outCanvas.width = w;
        outCanvas.height = h;
        const outCtx = outCanvas.getContext("2d")!;
        const outImg = outCtx.createImageData(w, h);
        const stats = computeVisualPixelDiff(dataA.data, dataB.data, outImg.data);
        outCtx.putImageData(outImg, 0, 0);
        setChangePct(stats.changePercent);
      } catch {
        // ignore render error
      } finally {
        if (cA) {
          cA.width = 0;
          cA.height = 0;
        }
        if (cB) {
          cB.width = 0;
          cB.height = 0;
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [baseDoc, revisedDoc, page, viewMode]);

  const activeTextDiff = pageDiffs.find(d => d.page === page) ?? null;

  const handleDownloadSummary = () => {
    const md = exportDiffSummaryMarkdown(baseName, revisedName, pageDiffs);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `revision-diff-summary.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onToast("Exported revision diff summary (.md).");
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Compare Manuscript Versions"
    >
      <div
        className="flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded border border-[var(--border-strong)] bg-[var(--bg)] shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={e => handleLoadRevised(e.target.files?.[0])}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2.5">
          <div className="flex items-center gap-2">
            <GitCompare className="h-4 w-4 text-[var(--accent)]" />
            <div>
              <h2 className="font-serif text-sm font-semibold text-[var(--ink)]">
                Manuscript Visual &amp; Text Diff (v1 vs v2)
              </h2>
              <p className="font-mono text-[10.5px] text-[var(--muted)]">
                Baseline: {baseName} {revisedName ? `→ Revised: ${revisedName}` : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {revisedDoc && (
              <>
                <div className="inline-flex rounded border border-[var(--border)] bg-[var(--bg)] p-0.5 font-mono text-[10.5px]">
                  <button
                    type="button"
                    onClick={() => setViewMode("overlay")}
                    className={`rounded px-2 py-0.5 ${viewMode === "overlay" ? "bg-[var(--accent-subtle)] font-semibold text-[var(--accent)]" : "text-[var(--muted)]"}`}
                  >
                    Visual Overlay
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("text")}
                    className={`rounded px-2 py-0.5 ${viewMode === "text" ? "bg-[var(--accent-subtle)] font-semibold text-[var(--accent)]" : "text-[var(--muted)]"}`}
                  >
                    Word Diff
                  </button>
                </div>

                <div className="inline-flex items-center rounded border border-[var(--border)] bg-[var(--bg)] font-mono text-[11px]">
                  <button type="button" disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))} className="inline-flex h-7 w-7 items-center justify-center disabled:opacity-35">
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="px-1.5 tabular-nums">p.{page}/{maxPages}</span>
                  <button type="button" disabled={page >= maxPages} onClick={() => setPage(p => Math.min(maxPages, p + 1))} className="inline-flex h-7 w-7 items-center justify-center disabled:opacity-35">
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleDownloadSummary}
                  className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-[10.5px] text-[var(--ink)] hover:border-[var(--accent)]"
                >
                  <Download className="h-3 w-3" />
                  <span>Summary .md</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-7 items-center gap-1 rounded bg-[var(--accent)] px-2.5 font-mono text-[10.5px] font-medium text-white hover:bg-[var(--accent-hover)]"
            >
              <Upload className="h-3 w-3" />
              <span>{revisedDoc ? "Load Another v2…" : "Choose Revised PDF (v2)…"}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Diff Studio"
              className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--bg)] hover:text-[var(--ink)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto p-4">
          {loading && (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-[var(--muted)]">
              <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" />
              <span>Comparing manuscript revisions locally…</span>
            </div>
          )}

          {!loading && !revisedDoc && (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <div className="max-w-md rounded border border-dashed border-[var(--border-strong)] bg-[var(--surface-alt)] p-6">
                <GitCompare className="mx-auto h-6 w-6 text-[var(--accent)]" />
                <h3 className="mt-2 font-serif text-sm font-semibold text-[var(--ink)]">
                  Compare Against a Revised PDF (R1 → R2 / Preprint → Proof)
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">
                  Select a revised PDF from disk to run local pixel-level overlay comparison (crimson = removed, cobalt = added) and word-level statistical/text diffing.
                </p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-4 inline-flex h-8 items-center gap-1.5 rounded bg-[var(--accent)] px-3 font-mono text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Select Revised PDF…</span>
                </button>
              </div>
            </div>
          )}

          {!loading && revisedDoc && viewMode === "overlay" && (
            <div className="flex flex-col items-center gap-3">
              <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[var(--muted)]">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#c62828]" /> Removed from v1
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#1c44ac]" /> Added in v2
                </span>
                {changePct !== null && (
                  <span className="font-semibold text-[var(--ink)]">
                    Pixel delta: {changePct.toFixed(2)}%
                  </span>
                )}
                {activeTextDiff && (
                  <span>
                    Text: <strong className="text-[var(--ok)]">+{activeTextDiff.insertions}</strong> /{" "}
                    <strong className="text-[var(--danger)]">-{activeTextDiff.deletions}</strong> words
                  </span>
                )}
              </div>
              <div className="overflow-auto rounded border border-[var(--border)] bg-white shadow-sm">
                <canvas ref={diffCanvasRef} className="block max-w-full" />
              </div>
            </div>
          )}

          {!loading && revisedDoc && viewMode === "text" && activeTextDiff && (
            <div className="mx-auto max-w-3xl space-y-4">
              {activeTextDiff.changedNumbers.length > 0 && (
                <div className="rounded border border-[var(--warn)] bg-[var(--warn-subtle)] p-3">
                  <div className="font-mono text-[11px] font-semibold text-[var(--warn)]">
                    Numeric / Statistical Values Modified on Page {page}
                  </div>
                  <ul className="mt-1.5 space-y-1 font-mono text-[11px]">
                    {activeTextDiff.changedNumbers.map((cn, idx) => (
                      <li key={idx}>
                        <span className="line-through text-[var(--danger)]">{cn.before}</span> →{" "}
                        <span className="font-semibold text-[var(--ok)]">{cn.after}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="rounded border border-[var(--border)] bg-[var(--surface-alt)] p-4 text-[13px] leading-relaxed">
                {activeTextDiff.tokens.length === 0 ? (
                  <span className="text-[var(--muted)]">No selectable text on page {page}.</span>
                ) : (
                  activeTextDiff.tokens.map((tok, idx) =>
                    tok.op === "equal" ? (
                      <span key={idx}>{tok.text} </span>
                    ) : tok.op === "insert" ? (
                      <ins key={idx} className="rounded-xs bg-emerald-500/20 px-0.5 font-medium text-[var(--ok)] no-underline">
                        {tok.text}{" "}
                      </ins>
                    ) : (
                      <del key={idx} className="rounded-xs bg-red-500/20 px-0.5 text-[var(--danger)]">
                        {tok.text}{" "}
                      </del>
                    )
                  )
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
