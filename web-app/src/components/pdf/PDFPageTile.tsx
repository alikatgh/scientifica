// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Virtualized High-DPI PDF Page Tile with real PDF.js 6.5 Selectable TextLayer,
// clickable internal/external PDF link annotations, search hit highlighting, and saved highlight markers.

import { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { AlertCircle, Loader2 } from "lucide-react";
import { resolveDestinationToPage, type InteractionTool } from "./pdfTypes";

interface LinkAnnotationBox {
  id: string;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  url?: string;
  dest?: string | unknown[];
}

export interface PDFPageTileProps {
  doc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  rotation: number;
  themeFilter: string;
  tool: InteractionTool;
  baseWidthPt: number;
  baseHeightPt: number;
  isVisible: boolean;
  searchHighlightQuery?: string;
  highlightCountOnPage?: number;
  badge?: string;
  onJumpToPage?: (page: number) => void;
  registerPageElement?: (pageNumber: number, el: HTMLDivElement | null) => void;
}

export function PDFPageTile({
  doc,
  pageNumber,
  scale,
  rotation,
  themeFilter,
  tool,
  baseWidthPt,
  baseHeightPt,
  isVisible,
  searchHighlightQuery = "",
  highlightCountOnPage = 0,
  badge,
  onJumpToPage,
  registerPageElement,
}: PDFPageTileProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);

  const [rendered, setRendered] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [links, setLinks] = useState<LinkAnnotationBox[]>([]);

  const isRotatedSideways = rotation % 180 !== 0;
  const estWidth = Math.round((isRotatedSideways ? baseHeightPt : baseWidthPt) * scale);
  const estHeight = Math.round((isRotatedSideways ? baseWidthPt : baseHeightPt) * scale);
  const [exactSize, setExactSize] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    registerPageElement?.(pageNumber, wrapperRef.current);
    return () => registerPageElement?.(pageNumber, null);
  }, [pageNumber, registerPageElement]);

  // Render high-DPI Canvas + real Selectable TextLayer + Clickable Link Annotations when visible
  useEffect(() => {
    if (!isVisible) return;

    let cancelled = false;
    let renderTask: RenderTask | null = null;
    let textLayerInstance: pdfjsLib.TextLayer | null = null;
    setRendering(true);
    setError(null);

    (async () => {
      try {
        const page = await doc.getPage(pageNumber);
        if (cancelled) return;

        const viewport = page.getViewport({ scale, rotation });
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const cssW = Math.floor(viewport.width);
        const cssH = Math.floor(viewport.height);
        setExactSize({ w: cssW, h: cssH });

        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) return;

        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, viewport.width, viewport.height);

        renderTask = page.render({ canvasContext: ctx, viewport, canvas });
        await renderTask.promise;
        if (cancelled) return;

        // Render pixel-aligned PDF.js 6.5 TextLayer for real text selection & copy
        const tlContainer = textLayerRef.current;
        if (tlContainer) {
          tlContainer.innerHTML = "";
          tlContainer.style.setProperty("--total-scale-factor", String(viewport.scale));
          const textContent = await page.getTextContent();
          if (cancelled) return;
          textLayerInstance = new pdfjsLib.TextLayer({
            textContentSource: textContent,
            container: tlContainer,
            viewport,
          });
          await textLayerInstance.render();
        }

        // Extract clickable internal/external PDF link annotations
        try {
          const annots = await page.getAnnotations({ intent: "display" });
          if (!cancelled) {
            const boxes: LinkAnnotationBox[] = [];
            for (const a of annots) {
              if (a.subtype !== "Link" || !Array.isArray(a.rect) || a.rect.length < 4) continue;
              const url = typeof a.url === "string" && /^https?:\/\//i.test(a.url) ? a.url : undefined;
              const dest = a.dest as string | unknown[] | undefined;
              if (!url && !dest) continue;
              const [x1, y1] = viewport.convertToViewportPoint(a.rect[0], a.rect[1]);
              const [x2, y2] = viewport.convertToViewportPoint(a.rect[2], a.rect[3]);
              const left = Math.min(x1, x2);
              const top = Math.min(y1, y2);
              const w = Math.abs(x2 - x1);
              const h = Math.abs(y2 - y1);
              if (w < 2 || h < 2) continue;
              boxes.push({
                id: String(a.id ?? `${pageNumber}-${boxes.length}`),
                leftPct: (left / viewport.width) * 100,
                topPct: (top / viewport.height) * 100,
                widthPct: (w / viewport.width) * 100,
                heightPct: (h / viewport.height) * 100,
                url,
                dest,
              });
            }
            setLinks(boxes);
          }
        } catch {
          // Ignore malformed annotation streams cleanly
        }

        if (!cancelled) {
          setRendered(true);
          setRendering(false);
        }
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg.toLowerCase().includes("cancel")) {
          setError(msg || "Unable to render PDF page.");
        }
        setRendering(false);
      }
    })();

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore
        }
      }
      if (textLayerInstance) {
        try {
          textLayerInstance.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [doc, pageNumber, scale, rotation, isVisible]);

  // Apply search hit highlights inside the rendered TextLayer spans
  useEffect(() => {
    const tl = textLayerRef.current;
    if (!tl || !rendered) return;
    const q = searchHighlightQuery.trim().toLowerCase();
    const spans = tl.querySelectorAll("span");
    spans.forEach(sp => {
      if (!q) {
        sp.classList.remove("pdf-search-hit");
        return;
      }
      const txt = sp.textContent?.toLowerCase() ?? "";
      if (txt.includes(q)) sp.classList.add("pdf-search-hit");
      else sp.classList.remove("pdf-search-hit");
    });
  }, [searchHighlightQuery, rendered]);

  const width = exactSize?.w ?? estWidth;
  const height = exactSize?.h ?? estHeight;

  return (
    <div
      ref={wrapperRef}
      data-pdf-page={pageNumber}
      className="relative inline-flex shrink-0 flex-col items-center"
    >
      <div
        className="relative overflow-hidden border border-[var(--border)] bg-white"
        style={{
          width: `${width}px`,
          height: `${height}px`,
          boxShadow: "0 1px 4px rgba(20, 23, 28, 0.08)",
        }}
      >
        {/* High-DPI PDF Canvas (receives paper/sepia/night filter) */}
        <canvas
          ref={canvasRef}
          className="block"
          style={{ filter: themeFilter, transition: "filter 140ms ease" }}
        />

        {/* Real Selectable PDF.js TextLayer */}
        <div
          ref={textLayerRef}
          data-pdf-page={pageNumber}
          className={`scientifica-text-layer ${tool === "hand" ? "hand-mode" : ""}`}
        />

        {/* Clickable Internal & External PDF Link Annotations */}
        {tool === "select" && links.length > 0 && (
          <div className="pointer-events-none absolute inset-0 z-[3]">
            {links.map(link =>
              link.url ? (
                <a
                  key={link.id}
                  href={link.url}
                  target="_blank"
                  rel="noreferrer"
                  title={link.url}
                  className="pointer-events-auto absolute block rounded-xs transition-colors hover:bg-[#1c447c]/15"
                  style={{
                    left: `${link.leftPct}%`,
                    top: `${link.topPct}%`,
                    width: `${link.widthPct}%`,
                    height: `${link.heightPct}%`,
                  }}
                />
              ) : (
                <button
                  key={link.id}
                  type="button"
                  title="Jump to referenced section/figure"
                  onClick={async e => {
                    e.stopPropagation();
                    const targetPage = await resolveDestinationToPage(doc, link.dest);
                    if (targetPage && onJumpToPage) onJumpToPage(targetPage);
                  }}
                  className="pointer-events-auto absolute block cursor-pointer rounded-xs transition-colors hover:bg-[#1c447c]/15"
                  style={{
                    left: `${link.leftPct}%`,
                    top: `${link.topPct}%`,
                    width: `${link.widthPct}%`,
                    height: `${link.heightPct}%`,
                  }}
                />
              )
            )}
          </div>
        )}

        {/* Placeholder / Loading Overlay */}
        {(!isVisible || (rendering && !rendered)) && !error && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[var(--bg)]/60">
            {isVisible ? (
              <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
            ) : (
              <span className="font-mono text-[11px] tabular-nums text-[var(--muted)]">p. {pageNumber}</span>
            )}
          </div>
        )}

        {error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white p-4 text-center text-xs text-[var(--danger)]">
            <AlertCircle className="h-5 w-5" />
            <span>{error}</span>
          </div>
        )}
      </div>

      <div className="mt-1.5 flex items-center gap-2 font-mono text-[10.5px] tabular-nums text-[var(--muted)]">
        <span>{badge ?? `p. ${pageNumber}`}</span>
        {highlightCountOnPage > 0 && (
          <span className="rounded bg-[var(--accent-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]">
            {highlightCountOnPage} {highlightCountOnPage === 1 ? "note" : "notes"}
          </span>
        )}
      </div>
    </div>
  );
}
