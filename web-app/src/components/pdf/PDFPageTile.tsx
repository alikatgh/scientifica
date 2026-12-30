// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Virtualized High-DPI PDF Page Tile with:
// - PDF.js 6.5 Selectable TextLayer + Search Hit Highlighting
// - Clickable Internal/External PDF Link Annotations
// - Acrobat-Level Persistent On-Page Annotation Layer (Highlights, Underlines, Strikethroughs,
//   Freehand Ink Pen, Callout Boxes, Sticky Note Pins, Direct Text Callouts & Eraser)

import { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { AlertCircle, Check, Loader2, MessageSquare, Trash2, X } from "lucide-react";
import {
  MARKUP_COLORS,
  type MarkupColor,
  type MarkupTool,
  type NormPoint,
  type NormRect,
  type PageAnnotation,
} from "./pdfAnnotations";
import { resolveDestinationToPage } from "./pdfTypes";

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
  tool: MarkupTool;
  markupColor: MarkupColor;
  strokeWidth: number;
  baseWidthPt: number;
  baseHeightPt: number;
  isVisible: boolean;
  searchHighlightQuery?: string;
  highlightCountOnPage?: number;
  annotations?: PageAnnotation[];
  badge?: string;
  onAddAnnotation?: (ann: PageAnnotation) => void;
  onUpdateAnnotation?: (ann: PageAnnotation) => void;
  onDeleteAnnotation?: (id: string) => void;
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
  markupColor,
  strokeWidth,
  baseWidthPt,
  baseHeightPt,
  isVisible,
  searchHighlightQuery = "",
  highlightCountOnPage = 0,
  annotations = [],
  badge,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onJumpToPage,
  registerPageElement,
}: PDFPageTileProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const pageBoxRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);

  const [rendered, setRendered] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [links, setLinks] = useState<LinkAnnotationBox[]>([]);

  // Live drawing state for Ink Pen & Rectangle Box
  const [draftInk, setDraftInk] = useState<NormPoint[] | null>(null);
  const [draftRect, setDraftRect] = useState<{ start: NormPoint; end: NormPoint } | null>(null);
  // Inline creator for Sticky Note or Direct Text Callout
  const [draftPlacement, setDraftPlacement] = useState<{
    kind: "note" | "text";
    x: number;
    y: number;
    value: string;
  } | null>(null);
  const [openNoteId, setOpenNoteId] = useState<string | null>(null);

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

  const getNormPoint = (clientX: number, clientY: number): NormPoint | null => {
    const box = pageBoxRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0 || box.height <= 0) return null;
    return {
      x: Math.max(0, Math.min(1, (clientX - box.left) / box.width)),
      y: Math.max(0, Math.min(1, (clientY - box.top) / box.height)),
    };
  };

  const isDrawingTool = tool === "ink" || tool === "rect" || tool === "note" || tool === "text";

  const handleOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDrawingTool || e.button !== 0) return;
    const pt = getNormPoint(e.clientX, e.clientY);
    if (!pt) return;

    if (tool === "ink") {
      e.preventDefault();
      (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
      setDraftInk([pt]);
    } else if (tool === "rect") {
      e.preventDefault();
      (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
      setDraftRect({ start: pt, end: pt });
    } else if (tool === "note" || tool === "text") {
      e.preventDefault();
      setDraftPlacement({ kind: tool, x: pt.x, y: pt.y, value: "" });
    }
  };

  const handleOverlayPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draftInk) {
      const pt = getNormPoint(e.clientX, e.clientY);
      if (!pt) return;
      const last = draftInk[draftInk.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 0.0025) {
        setDraftInk(prev => (prev ? [...prev, pt] : [pt]));
      }
    } else if (draftRect) {
      const pt = getNormPoint(e.clientX, e.clientY);
      if (pt) setDraftRect(prev => (prev ? { ...prev, end: pt } : null));
    }
  };

  const handleOverlayPointerUp = () => {
    if (draftInk) {
      if (draftInk.length >= 2 && onAddAnnotation) {
        onAddAnnotation({
          id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: "ink",
          page: pageNumber,
          color: markupColor,
          points: draftInk,
          strokeWidth,
          createdAt: new Date().toISOString(),
        });
      }
      setDraftInk(null);
    }
    if (draftRect) {
      const x = Math.min(draftRect.start.x, draftRect.end.x);
      const y = Math.min(draftRect.start.y, draftRect.end.y);
      const w = Math.abs(draftRect.end.x - draftRect.start.x);
      const h = Math.abs(draftRect.end.y - draftRect.start.y);
      if (w > 0.008 && h > 0.008 && onAddAnnotation) {
        const rect: NormRect = { x, y, w, h };
        onAddAnnotation({
          id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: "rect",
          page: pageNumber,
          color: markupColor,
          rect,
          strokeWidth,
          createdAt: new Date().toISOString(),
        });
      }
      setDraftRect(null);
    }
  };

  const commitDraftPlacement = () => {
    if (!draftPlacement || !onAddAnnotation) {
      setDraftPlacement(null);
      return;
    }
    const text = draftPlacement.value.trim();
    if (!text) {
      setDraftPlacement(null);
      return;
    }
    if (draftPlacement.kind === "note") {
      onAddAnnotation({
        id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: "note",
        page: pageNumber,
        color: markupColor,
        x: draftPlacement.x,
        y: draftPlacement.y,
        text,
        createdAt: new Date().toISOString(),
      });
    } else {
      onAddAnnotation({
        id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: "text",
        page: pageNumber,
        color: markupColor,
        x: draftPlacement.x,
        y: draftPlacement.y,
        text,
        fontSize: 12,
        createdAt: new Date().toISOString(),
      });
    }
    setDraftPlacement(null);
  };

  const width = exactSize?.w ?? estWidth;
  const height = exactSize?.h ?? estHeight;
  const totalNotesBadge = highlightCountOnPage + annotations.length;

  return (
    <div
      ref={wrapperRef}
      data-pdf-page={pageNumber}
      className="relative inline-flex shrink-0 flex-col items-center"
    >
      <div
        ref={pageBoxRef}
        data-pdf-page-box={pageNumber}
        className="relative overflow-hidden border border-[var(--border)] bg-white"
        style={{
          width: `${width}px`,
          height: `${height}px`,
          boxShadow: "0 1px 4px rgba(20, 23, 28, 0.08)",
        }}
      >
        {/* 1. High-DPI PDF Canvas */}
        <canvas
          ref={canvasRef}
          className="block"
          style={{ filter: themeFilter, transition: "filter 140ms ease" }}
        />

        {/* 2. Persistent SVG Visual Markup Layer (Highlights, Underlines, Strikethroughs, Ink, Boxes) */}
        {(annotations.length > 0 || draftInk || draftRect) && (
          <svg
            viewBox="0 0 1000 1000"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 z-[1] h-full w-full"
          >
            {annotations.map(ann => {
              const col = MARKUP_COLORS[ann.color];
              if (ann.kind === "highlight") {
                return (
                  <g
                    key={ann.id}
                    className={tool === "eraser" ? "pointer-events-auto cursor-pointer" : ""}
                    onClick={() => tool === "eraser" && onDeleteAnnotation?.(ann.id)}
                  >
                    {ann.rects.map((r, i) => (
                      <rect
                        key={i}
                        x={r.x * 1000}
                        y={r.y * 1000}
                        width={r.w * 1000}
                        height={r.h * 1000}
                        fill={col.fillRgba}
                        style={{ mixBlendMode: "multiply" }}
                      />
                    ))}
                  </g>
                );
              }
              if (ann.kind === "underline") {
                return (
                  <g
                    key={ann.id}
                    className={tool === "eraser" ? "pointer-events-auto cursor-pointer" : ""}
                    onClick={() => tool === "eraser" && onDeleteAnnotation?.(ann.id)}
                  >
                    {ann.rects.map((r, i) => (
                      <line
                        key={i}
                        x1={r.x * 1000}
                        y1={(r.y + r.h) * 1000}
                        x2={(r.x + r.w) * 1000}
                        y2={(r.y + r.h) * 1000}
                        stroke={col.hex}
                        strokeWidth={2.5}
                        vectorEffect="non-scaling-stroke"
                      />
                    ))}
                  </g>
                );
              }
              if (ann.kind === "strikethrough") {
                return (
                  <g
                    key={ann.id}
                    className={tool === "eraser" ? "pointer-events-auto cursor-pointer" : ""}
                    onClick={() => tool === "eraser" && onDeleteAnnotation?.(ann.id)}
                  >
                    {ann.rects.map((r, i) => (
                      <line
                        key={i}
                        x1={r.x * 1000}
                        y1={(r.y + r.h * 0.52) * 1000}
                        x2={(r.x + r.w) * 1000}
                        y2={(r.y + r.h * 0.52) * 1000}
                        stroke={col.hex}
                        strokeWidth={2.2}
                        vectorEffect="non-scaling-stroke"
                      />
                    ))}
                  </g>
                );
              }
              if (ann.kind === "ink") {
                const pts = ann.points.map(p => `${(p.x * 1000).toFixed(1)},${(p.y * 1000).toFixed(1)}`).join(" ");
                return (
                  <polyline
                    key={ann.id}
                    points={pts}
                    fill="none"
                    stroke={col.hex}
                    strokeWidth={ann.strokeWidth * scale}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                    className={tool === "eraser" ? "pointer-events-auto cursor-pointer" : ""}
                    onClick={() => tool === "eraser" && onDeleteAnnotation?.(ann.id)}
                  />
                );
              }
              if (ann.kind === "rect") {
                return (
                  <rect
                    key={ann.id}
                    x={ann.rect.x * 1000}
                    y={ann.rect.y * 1000}
                    width={ann.rect.w * 1000}
                    height={ann.rect.h * 1000}
                    fill={col.fillRgba}
                    fillOpacity={0.18}
                    stroke={col.hex}
                    strokeWidth={ann.strokeWidth * scale}
                    vectorEffect="non-scaling-stroke"
                    className={tool === "eraser" ? "pointer-events-auto cursor-pointer" : ""}
                    onClick={() => tool === "eraser" && onDeleteAnnotation?.(ann.id)}
                  />
                );
              }
              return null;
            })}

            {/* Live Freehand Ink Stroke Preview */}
            {draftInk && draftInk.length >= 2 && (
              <polyline
                points={draftInk.map(p => `${(p.x * 1000).toFixed(1)},${(p.y * 1000).toFixed(1)}`).join(" ")}
                fill="none"
                stroke={MARKUP_COLORS[markupColor].hex}
                strokeWidth={strokeWidth * scale}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            )}

            {/* Live Rectangle Callout Preview */}
            {draftRect && (
              <rect
                x={Math.min(draftRect.start.x, draftRect.end.x) * 1000}
                y={Math.min(draftRect.start.y, draftRect.end.y) * 1000}
                width={Math.abs(draftRect.end.x - draftRect.start.x) * 1000}
                height={Math.abs(draftRect.end.y - draftRect.start.y) * 1000}
                fill={MARKUP_COLORS[markupColor].fillRgba}
                fillOpacity={0.2}
                stroke={MARKUP_COLORS[markupColor].hex}
                strokeWidth={strokeWidth * scale}
                vectorEffect="non-scaling-stroke"
              />
            )}
          </svg>
        )}

        {/* 3. Real Selectable PDF.js TextLayer */}
        <div
          ref={textLayerRef}
          data-pdf-page={pageNumber}
          className={`scientifica-text-layer ${tool !== "select" ? "hand-mode" : ""}`}
        />

        {/* 4. Clickable Internal & External PDF Link Annotations */}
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

        {/* 5. Interactive Drawing Capture Surface (active only in Ink / Box / Note / Text modes) */}
        {isDrawingTool && (
          <div
            onPointerDown={handleOverlayPointerDown}
            onPointerMove={handleOverlayPointerMove}
            onPointerUp={handleOverlayPointerUp}
            className={`absolute inset-0 z-[4] touch-none ${
              tool === "ink" || tool === "rect" ? "cursor-crosshair" : "cursor-copy"
            }`}
          />
        )}

        {/* 6. Sticky Note Pins & Direct Text Callouts */}
        <div className="pointer-events-none absolute inset-0 z-[5]">
          {annotations.map(ann => {
            if (ann.kind === "text") {
              return (
                <div
                  key={ann.id}
                  onClick={e => {
                    e.stopPropagation();
                    if (tool === "eraser") onDeleteAnnotation?.(ann.id);
                  }}
                  style={{
                    left: `${ann.x * 100}%`,
                    top: `${ann.y * 100}%`,
                    color: MARKUP_COLORS[ann.color].hex,
                    fontSize: `${Math.max(10, Math.round(ann.fontSize * scale))}px`,
                  }}
                  className={`pointer-events-auto absolute max-w-[45%] whitespace-pre-wrap rounded px-1 py-0.5 font-sans font-medium leading-tight ${
                    tool === "eraser"
                      ? "cursor-pointer bg-red-100/70 ring-1 ring-red-400"
                      : "bg-[#fbfbf8]/85"
                  }`}
                >
                  {ann.text}
                </div>
              );
            }
            if (ann.kind === "note") {
              const isOpen = openNoteId === ann.id;
              return (
                <div
                  key={ann.id}
                  style={{ left: `${ann.x * 100}%`, top: `${ann.y * 100}%` }}
                  className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2"
                >
                  <button
                    type="button"
                    title={ann.text}
                    onClick={e => {
                      e.stopPropagation();
                      if (tool === "eraser") {
                        onDeleteAnnotation?.(ann.id);
                      } else {
                        setOpenNoteId(isOpen ? null : ann.id);
                      }
                    }}
                    style={{ backgroundColor: MARKUP_COLORS[ann.color].hex }}
                    className="flex h-6 w-6 items-center justify-center rounded border border-white text-white shadow-sm hover:scale-105"
                  >
                    <MessageSquare className="h-3 w-3" />
                  </button>
                  {isOpen && (
                    <div
                      onClick={e => e.stopPropagation()}
                      className="absolute left-7 top-0 z-20 w-56 rounded border border-[var(--border-strong)] bg-[var(--bg)] p-2.5 text-left text-xs shadow-xl"
                    >
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="font-mono text-[10px] font-semibold text-[var(--muted)]">
                          Sticky Note · p.{pageNumber}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteAnnotation?.(ann.id);
                              setOpenNoteId(null);
                            }}
                            title="Delete note"
                            className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--muted)] hover:text-[var(--danger)]"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setOpenNoteId(null)}
                            className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--muted)] hover:text-[var(--ink)]"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                      <textarea
                        value={ann.text}
                        onChange={e => onUpdateAnnotation?.({ ...ann, text: e.target.value })}
                        rows={3}
                        className="w-full resize-none rounded border border-[var(--border)] bg-[var(--surface-alt)] p-1.5 text-[11.5px] leading-snug text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                  )}
                </div>
              );
            }
            return null;
          })}

          {/* Inline Creator Popup for New Sticky Note or Text Callout */}
          {draftPlacement && (
            <div
              onClick={e => e.stopPropagation()}
              style={{
                left: `${Math.min(72, Math.max(4, draftPlacement.x * 100))}%`,
                top: `${Math.min(82, Math.max(4, draftPlacement.y * 100))}%`,
              }}
              className="pointer-events-auto absolute z-30 w-60 rounded border border-[var(--border-strong)] bg-[var(--bg)] p-2 shadow-xl"
            >
              <div className="mb-1 font-mono text-[10px] font-semibold text-[var(--muted)]">
                {draftPlacement.kind === "note" ? "New Sticky Note" : "Insert Text Callout"} · p.{pageNumber}
              </div>
              <textarea
                autoFocus
                rows={2}
                value={draftPlacement.value}
                onChange={e => setDraftPlacement(prev => (prev ? { ...prev, value: e.target.value } : null))}
                onKeyDown={e => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    commitDraftPlacement();
                  } else if (e.key === "Escape") {
                    setDraftPlacement(null);
                  }
                }}
                placeholder={draftPlacement.kind === "note" ? "Enter note comment…" : "Type text to place on page…"}
                className="w-full resize-none rounded border border-[var(--border)] bg-[var(--surface-alt)] p-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              />
              <div className="mt-1.5 flex justify-end gap-1">
                <button
                  type="button"
                  onClick={() => setDraftPlacement(null)}
                  className="rounded border border-[var(--border)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--muted)] hover:text-[var(--ink)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={commitDraftPlacement}
                  className="inline-flex items-center gap-1 rounded bg-[var(--accent)] px-2 py-0.5 font-mono text-[10.5px] font-medium text-white hover:bg-[var(--accent-hover)]"
                >
                  <Check className="h-3 w-3" />
                  Place
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 7. Placeholder / Loading Overlay */}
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
        {totalNotesBadge > 0 && (
          <span className="rounded bg-[var(--accent-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]">
            {totalNotesBadge} {totalNotesBadge === 1 ? "mark" : "marks"}
          </span>
        )}
      </div>
    </div>
  );
}
