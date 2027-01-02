// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Virtualized High-DPI PDF Page Tile (Acrobat Pro + Scientific PDF Pro):
// - Honors intrinsic PDF /Rotate + view rotation with zero GPU memory leaks when off-screen
// - Rotation-invariant canonical (0..1) visual annotations (13 kinds: highlight, underline,
//   squiggly, strikethrough, area highlight, ink, line, arrow, rect, ellipse, sticky note,
//   editable text callout, stamp, forensic redaction, signature, calibrated scale-bar ruler)
// - Multi-span PDF.js 6.5 search highlighting, 300-DPI Figure Snip, and Table Extractor marquee

import { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { AlertCircle, Check, Loader2, MessageSquare, Trash2, X } from "lucide-react";
import {
  MARKUP_COLORS,
  MARKUP_COLOR_LIST,
  type MarkupColor,
  type MarkupTool,
  type NormPoint,
  type NormRect,
  type PageAnnotation,
  type SavedSignature,
  type ScaleCalibration,
  type StampPreset,
} from "./pdfAnnotations";
import {
  canonicalToScreenPoint,
  canonicalToScreenRect,
  computeCalibratedDistance,
  screenToCanonicalPoint,
  screenToCanonicalRect,
} from "./pdfGeometry";
import { extractTableFromTextBoxes, type ExtractedTable, type RawTextGlyphBox } from "./pdfTableExtractor";
import { resolveDestinationToPage } from "./pdfTypes";
import { detectBibliographyRowAtSpan, type TextSpanBox } from "../../engines/legacyParity";

interface LinkAnnotationBox {
  id: string;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  url?: string;
  dest?: string | unknown[];
}

export interface SnippedFigurePayload {
  page: number;
  dataUrl: string;
  widthPx: number;
  heightPx: number;
}

export interface PDFPageTileProps {
  doc: PDFDocumentProxy;
  pageNumber: number;
  pageLabel?: string | null;
  scale: number;
  rotation: number;
  themeFilter: string;
  tool: MarkupTool;
  markupColor: MarkupColor;
  strokeWidth: number;
  stampPreset: StampPreset;
  activeSignature: SavedSignature | null;
  scaleCalibration: ScaleCalibration;
  researcherName?: string;
  baseWidthPt: number;
  baseHeightPt: number;
  isVisible: boolean;
  isActiveSearchPage?: boolean;
  searchHighlightQuery?: string;
  searchCaseSensitive?: boolean;
  searchWholeWord?: boolean;
  sidebarHighlightCountOnPage?: number;
  annotations?: PageAnnotation[];
  badge?: string;
  onAddAnnotation?: (ann: PageAnnotation) => void;
  onUpdateAnnotation?: (ann: PageAnnotation) => void;
  onDeleteAnnotation?: (id: string) => void;
  onCalibrateScale?: (pageWidthPt: number, pageHeightPt: number, start: NormPoint, end: NormPoint) => void;
  onFigureSnipped?: (payload: SnippedFigurePayload) => void;
  onTableExtracted?: (page: number, table: ExtractedTable) => void;
  onJumpToPage?: (page: number) => void;
  isReferencesPage?: boolean;
  selectedBibIndex?: number | null;
  onBibliographyRowClick?: (refIndex: number, page: number) => void;
  onRotatePageView?: (delta: number) => void;
  onAskAiAboutPage?: (page: number) => void;
  registerPageElement?: (pageNumber: number, el: HTMLDivElement | null) => void;
}

export function PDFPageTile({
  doc,
  pageNumber,
  pageLabel,
  scale,
  rotation,
  themeFilter,
  tool,
  markupColor,
  strokeWidth,
  stampPreset,
  activeSignature,
  scaleCalibration,
  researcherName = "Researcher",
  baseWidthPt,
  baseHeightPt,
  isVisible,
  isActiveSearchPage = false,
  searchHighlightQuery = "",
  searchCaseSensitive = false,
  searchWholeWord = false,
  sidebarHighlightCountOnPage = 0,
  annotations = [],
  badge,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onCalibrateScale,
  onFigureSnipped,
  onTableExtracted,
  onJumpToPage,
  isReferencesPage = false,
  selectedBibIndex = null,
  onBibliographyRowClick,
  onRotatePageView,
  onAskAiAboutPage,
  registerPageElement,
}: PDFPageTileProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const pageBoxRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const pageDimsPtRef = useRef<{ w: number; h: number }>({ w: baseWidthPt, h: baseHeightPt });

  const [rendered, setRendered] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [links, setLinks] = useState<LinkAnnotationBox[]>([]);
  const [selecting, setSelecting] = useState(false);

  // Live drawing states (in screen-space while dragging, converted to canonical on commit)
  const [draftInk, setDraftInk] = useState<NormPoint[] | null>(null);
  const [draftDrag, setDraftDrag] = useState<{ start: NormPoint; end: NormPoint } | null>(null);

  // Inline creator for Sticky Note or Direct Text Callout
  const [draftPlacement, setDraftPlacement] = useState<{
    kind: "note" | "text";
    screenX: number;
    screenY: number;
    value: string;
    fontSize: number;
  } | null>(null);

  // Open note/text editor with buffered draft (prevents blowing away Undo stack on every keystroke!)
  const [openNoteId, setOpenNoteId] = useState<string | null>(null);
  const [openNoteDraft, setOpenNoteDraft] = useState("");
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [editingTextDraft, setEditingTextDraft] = useState("");

  // Universal Drag-to-Move & Bottom-Right Resize for all placed objects in Select mode
  const [transformAnn, setTransformAnn] = useState<{
    ann: PageAnnotation;
    mode: "move" | "resize";
    startClientX: number;
    startClientY: number;
    dx: number;
    dy: number;
    moved: boolean;
  } | null>(null);
  const lastDragMovedRef = useRef(false);

  // Right-click context menu on annotations or empty page surface
  const [ctxMenu, setCtxMenu] = useState<{
    xPct: number;
    yPct: number;
    ann?: PageAnnotation;
  } | null>(null);

  const beginTransformPlaced = (
    e: React.PointerEvent<HTMLElement>,
    ann: PageAnnotation,
    mode: "move" | "resize" = "move"
  ) => {
    if (tool !== "select" || e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setCtxMenu(null);
    lastDragMovedRef.current = false;
    setTransformAnn({ ann, mode, startClientX: e.clientX, startClientY: e.clientY, dx: 0, dy: 0, moved: false });
  };

  const stepTransformPlaced = (e: React.PointerEvent<HTMLElement>) => {
    if (!transformAnn) return;
    e.stopPropagation();
    const box = pageBoxRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0 || box.height <= 0) return;
    const dx = (e.clientX - transformAnn.startClientX) / box.width;
    const dy = (e.clientY - transformAnn.startClientY) / box.height;
    const moved =
      transformAnn.moved ||
      Math.hypot(e.clientX - transformAnn.startClientX, e.clientY - transformAnn.startClientY) > 4;
    setTransformAnn(prev => (prev ? { ...prev, dx, dy, moved } : null));
  };

  const previewScreenRect = (baseR: NormRect, annId: string): NormRect => {
    if (!transformAnn || transformAnn.ann.id !== annId) return baseR;
    if (transformAnn.mode === "resize") {
      return {
        x: baseR.x,
        y: baseR.y,
        w: Math.max(0.025, Math.min(1 - baseR.x, baseR.w + transformAnn.dx)),
        h: Math.max(0.018, Math.min(1 - baseR.y, baseR.h + transformAnn.dy)),
      };
    }
    return {
      x: Math.max(0, Math.min(1 - baseR.w, baseR.x + transformAnn.dx)),
      y: Math.max(0, Math.min(1 - baseR.h, baseR.y + transformAnn.dy)),
      w: baseR.w,
      h: baseR.h,
    };
  };

  const commitTransformPlaced = (e?: React.PointerEvent<HTMLElement>) => {
    if (!transformAnn) return;
    e?.stopPropagation();
    const { ann, mode, dx, dy, moved } = transformAnn;
    lastDragMovedRef.current = moved;
    setTransformAnn(null);
    if (!moved || !onUpdateAnnotation) return;
    if (
      ann.kind === "stamp" ||
      ann.kind === "signature" ||
      ann.kind === "rect" ||
      ann.kind === "ellipse" ||
      ann.kind === "areaHighlight" ||
      ann.kind === "redaction"
    ) {
      const scr = canonicalToScreenRect(ann.rect, rotation);
      const nextScr: NormRect =
        mode === "resize"
          ? {
              x: scr.x,
              y: scr.y,
              w: Math.max(0.025, Math.min(1 - scr.x, scr.w + dx)),
              h: Math.max(0.018, Math.min(1 - scr.y, scr.h + dy)),
            }
          : {
              x: Math.max(0, Math.min(1 - scr.w, scr.x + dx)),
              y: Math.max(0, Math.min(1 - scr.h, scr.y + dy)),
              w: scr.w,
              h: scr.h,
            };
      onUpdateAnnotation({ ...ann, rect: screenToCanonicalRect(nextScr, rotation) });
    } else if (ann.kind === "note" || ann.kind === "text") {
      const scr = canonicalToScreenPoint({ x: ann.x, y: ann.y }, rotation);
      const nextCanon = screenToCanonicalPoint(
        { x: Math.max(0.01, Math.min(0.98, scr.x + dx)), y: Math.max(0.01, Math.min(0.98, scr.y + dy)) },
        rotation
      );
      onUpdateAnnotation({ ...ann, x: nextCanon.x, y: nextCanon.y });
    }
  };

  const openAnnotationContextMenu = (e: React.MouseEvent, ann?: PageAnnotation) => {
    e.preventDefault();
    e.stopPropagation();
    const pt = getScreenPoint(e.clientX, e.clientY);
    if (!pt) return;
    setCtxMenu({ xPct: Math.min(72, Math.max(2, pt.x * 100)), yPct: Math.min(78, Math.max(2, pt.y * 100)), ann });
  };

  const isRotatedSideways = rotation % 180 !== 0;
  const [pageDimsPt, setPageDimsPt] = useState<{ w: number; h: number } | null>(null);
  const effectiveBaseW = pageDimsPt?.w ?? baseWidthPt;
  const effectiveBaseH = pageDimsPt?.h ?? baseHeightPt;
  const width = Math.max(1, Math.floor((isRotatedSideways ? effectiveBaseH : effectiveBaseW) * scale));
  const height = Math.max(1, Math.floor((isRotatedSideways ? effectiveBaseW : effectiveBaseH) * scale));

  useEffect(() => {
    registerPageElement?.(pageNumber, wrapperRef.current);
    return () => registerPageElement?.(pageNumber, null);
  }, [pageNumber, registerPageElement]);

  // Clear text-selection drag state even if mouseup occurs outside this page tile
  useEffect(() => {
    if (!selecting) return;
    const onWinUp = () => setSelecting(false);
    window.addEventListener("mouseup", onWinUp, { once: true });
    return () => window.removeEventListener("mouseup", onWinUp);
  }, [selecting]);

  // Reset cached dimensions/links when PDF document instance changes (e.g. Organize/Crop/Watermark replace)
  useEffect(() => {
    setPageDimsPt(null);
    setLinks([]);
    setRendered(false);
  }, [doc]);

  // Render High-DPI Canvas + Real Selectable TextLayer + Links when visible; RELEASE GPU RAM when off-screen!
  useEffect(() => {
    if (!isVisible) {
      const canvas = canvasRef.current;
      if (canvas && (canvas.width > 0 || canvas.height > 0)) {
        canvas.width = 0;
        canvas.height = 0;
      }
      if (textLayerRef.current && textLayerRef.current.childElementCount > 0) {
        textLayerRef.current.innerHTML = "";
      }
      setRendered(false);
      setRendering(false);
      return;
    }

    let cancelled = false;
    let renderTask: RenderTask | null = null;
    let textLayerInstance: pdfjsLib.TextLayer | null = null;
    setRendering(true);
    setError(null);

    (async () => {
      try {
        const page = await doc.getPage(pageNumber);
        if (cancelled) return;

        // P0 FIX: Always honor intrinsic page.rotate + view rotation!
        const intrinsicRotate = page.rotate || 0;
        const baseVp = page.getViewport({ scale: 1, rotation: intrinsicRotate });
        pageDimsPtRef.current = { w: baseVp.width, h: baseVp.height };
        setPageDimsPt({ w: baseVp.width, h: baseVp.height });

        const totalRotation = (intrinsicRotate + rotation) % 360;
        const viewport = page.getViewport({ scale, rotation: totalRotation });
        // Full 3x Retina HiDPI alignment + double-buffered offscreen canvas = ZERO white flicker during zoom!
        const outputScale = Math.min(window.devicePixelRatio || 1, 3);
        const cssW = Math.floor(viewport.width);
        const cssH = Math.floor(viewport.height);
        const targetPxW = Math.max(1, Math.floor(viewport.width * outputScale));
        const targetPxH = Math.max(1, Math.floor(viewport.height * outputScale));

        const canvas = canvasRef.current;
        if (!canvas) return;
        // Smoothly stretch previous frame to the new CSS box while rendering crisp HiDPI pixels offscreen
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;

        const offscreen = document.createElement("canvas");
        offscreen.width = targetPxW;
        offscreen.height = targetPxH;
        const offCtx = offscreen.getContext("2d", { alpha: false });
        if (!offCtx) return;

        offCtx.fillStyle = "#ffffff";
        offCtx.fillRect(0, 0, targetPxW, targetPxH);

        const transform = outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined;
        renderTask = page.render({ canvasContext: offCtx, viewport, transform, canvas: offscreen });
        await renderTask.promise;
        if (cancelled) {
          offscreen.width = 0;
          offscreen.height = 0;
          return;
        }

        // Atomic 1-frame blit onto the visible canvas (zero blanking flash!)
        const ctx = canvas.getContext("2d", { alpha: false });
        if (ctx) {
          canvas.width = targetPxW;
          canvas.height = targetPxH;
          ctx.drawImage(offscreen, 0, 0);
        }
        offscreen.width = 0;
        offscreen.height = 0;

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
          // Append official PDF.js endOfContent sentinel to stop 2-column selection jumps
          const endDiv = document.createElement("div");
          endDiv.className = "endOfContent";
          tlContainer.appendChild(endDiv);
        }

        try {
          const annots = await page.getAnnotations({ intent: "display" });
          if (!cancelled) {
            const boxes: LinkAnnotationBox[] = [];
            for (const a of annots) {
              if (a.subtype !== "Link" || !Array.isArray(a.rect) || a.rect.length < 4) continue;
              const url =
                typeof a.url === "string" && /^(https?:|mailto:)/i.test(a.url) ? a.url : undefined;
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

  // P1 FIX: Multi-span search highlighting (catches multi-word & split-span queries + Case/WholeWord!)
  useEffect(() => {
    const tl = textLayerRef.current;
    if (!tl || !rendered) return;
    const spans = Array.from(tl.querySelectorAll("span"));
    spans.forEach(sp => {
      sp.classList.remove("pdf-search-hit", "pdf-search-hit-active");
    });

    const rawQ = searchHighlightQuery.trim();
    if (!rawQ || spans.length === 0) return;

    // Build concatenated stream with span boundaries so phrases spanning multiple spans match cleanly
    const boundaries: Array<{ span: HTMLSpanElement; start: number; end: number }> = [];
    let full = "";
    for (const sp of spans) {
      const t = sp.textContent ?? "";
      const start = full.length;
      full += t;
      boundaries.push({ span: sp, start, end: full.length });
      full += " ";
    }

    const escaped = rawQ.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    const pattern = searchWholeWord ? `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])` : escaped;
    let regex: RegExp;
    try {
      regex = new RegExp(pattern, searchCaseSensitive ? "gu" : "giu");
    } catch {
      return;
    }

    const hitRanges: Array<[number, number]> = [];
    let match: RegExpExecArray | null;
    while ((match = regex.exec(full)) !== null) {
      if (match[0].length === 0) {
        regex.lastIndex++;
        continue;
      }
      hitRanges.push([match.index, match.index + match[0].length]);
      if (hitRanges.length > 250) break;
    }

    if (hitRanges.length === 0) return;
    const cls = isActiveSearchPage ? "pdf-search-hit-active" : "pdf-search-hit";
    for (const b of boundaries) {
      if (hitRanges.some(([hs, he]) => b.end > hs && b.start < he)) {
        b.span.classList.add(cls);
      }
    }
  }, [searchHighlightQuery, searchCaseSensitive, searchWholeWord, isActiveSearchPage, rendered]);

  const getScreenPoint = (clientX: number, clientY: number): NormPoint | null => {
    const box = pageBoxRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0 || box.height <= 0) return null;
    return {
      x: Math.max(0, Math.min(1, (clientX - box.left) / box.width)),
      y: Math.max(0, Math.min(1, (clientY - box.top) / box.height)),
    };
  };

  const isDragTool =
    tool === "areaHighlight" ||
    tool === "line" ||
    tool === "arrow" ||
    tool === "rect" ||
    tool === "ellipse" ||
    tool === "redact" ||
    tool === "measure" ||
    tool === "snip" ||
    tool === "tableExtract";

  const isClickPlaceTool = tool === "note" || tool === "text" || tool === "stamp" || tool === "sign";
  const isInteractiveOverlay = tool === "ink" || isDragTool || isClickPlaceTool;

  const handleSnipAt300Dpi = async (screenRect: NormRect) => {
    if (!onFigureSnipped) return;
    try {
      const page = await doc.getPage(pageNumber);
      const totalRot = ((page.rotate || 0) + rotation) % 360;
      const snipScale = 300 / 72; // Publication 300 DPI!
      const vp = page.getViewport({ scale: snipScale, rotation: totalRot });
      const fullCanvas = document.createElement("canvas");
      fullCanvas.width = Math.max(1, Math.floor(vp.width));
      fullCanvas.height = Math.max(1, Math.floor(vp.height));
      const fctx = fullCanvas.getContext("2d", { alpha: false });
      if (!fctx) return;
      fctx.fillStyle = "#ffffff";
      fctx.fillRect(0, 0, fullCanvas.width, fullCanvas.height);
      await page.render({ canvasContext: fctx, viewport: vp, canvas: fullCanvas }).promise;

      const sx = Math.max(0, Math.floor(screenRect.x * fullCanvas.width));
      const sy = Math.max(0, Math.floor(screenRect.y * fullCanvas.height));
      const sw = Math.max(8, Math.min(fullCanvas.width - sx, Math.floor(screenRect.w * fullCanvas.width)));
      const sh = Math.max(8, Math.min(fullCanvas.height - sy, Math.floor(screenRect.h * fullCanvas.height)));

      const cropCanvas = document.createElement("canvas");
      cropCanvas.width = sw;
      cropCanvas.height = sh;
      const cctx = cropCanvas.getContext("2d", { alpha: false });
      if (!cctx) return;
      cctx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
      const dataUrl = cropCanvas.toDataURL("image/png");

      fullCanvas.width = 0;
      fullCanvas.height = 0;
      cropCanvas.width = 0;
      cropCanvas.height = 0;

      onFigureSnipped({ page: pageNumber, dataUrl, widthPx: sw, heightPx: sh });
    } catch {
      // ignore snip failure
    }
  };

  const handleExtractTable = async (screenRect: NormRect) => {
    if (!onTableExtracted) return;
    try {
      const page = await doc.getPage(pageNumber);
      // Extract in canonical page.rotate coordinates so 90/180/270 view rotations work accurately
      const canonRect = screenToCanonicalRect(screenRect, rotation);
      const vp = page.getViewport({ scale: 1, rotation: page.rotate || 0 });
      const tc = await page.getTextContent();
      const boxes: RawTextGlyphBox[] = [];
      for (const item of tc.items) {
        if (!("str" in item) || typeof item.str !== "string" || !item.str.trim()) continue;
        const tx = pdfjsLib.Util.transform(vp.transform, item.transform);
        const xPx = tx[4]!;
        const yPx = tx[5]!;
        const hPx = Math.hypot(tx[2]!, tx[3]!) || item.height || 10;
        const wPx = Math.max(4, item.width || item.str.length * (hPx * 0.5));
        boxes.push({
          str: item.str,
          x: xPx / vp.width,
          y: (yPx - hPx) / vp.height,
          w: wPx / vp.width,
          h: hPx / vp.height,
        });
      }
      const table = extractTableFromTextBoxes(boxes, canonRect);
      onTableExtracted(pageNumber, table);
    } catch {
      // ignore extraction error
    }
  };

  const handleOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isInteractiveOverlay || e.button !== 0) return;
    const pt = getScreenPoint(e.clientX, e.clientY);
    if (!pt) return;

    if (tool === "ink") {
      e.preventDefault();
      (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
      setDraftInk([pt]);
    } else if (isDragTool) {
      e.preventDefault();
      (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
      setDraftDrag({ start: pt, end: pt });
    } else if (tool === "note" || tool === "text") {
      e.preventDefault();
      setDraftPlacement({ kind: tool, screenX: pt.x, screenY: pt.y, value: "", fontSize: 12 });
    } else if (tool === "stamp" && onAddAnnotation) {
      e.preventDefault();
      const boxScreen: NormRect = {
        x: Math.max(0.02, Math.min(0.72, pt.x - 0.13)),
        y: Math.max(0.02, Math.min(0.90, pt.y - 0.032)),
        w: 0.26,
        h: 0.064,
      };
      onAddAnnotation({
        id: `ann-stamp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: "stamp",
        page: pageNumber,
        color: stampPreset === "APPROVED" || stampPreset === "ACCEPTED" ? "emerald" : stampPreset === "CONFIDENTIAL" || stampPreset === "MAJOR REVISION" ? "red" : markupColor,
        rect: screenToCanonicalRect(boxScreen, rotation),
        label: stampPreset,
        sublabel: `${researcherName} · ${new Date().toISOString().slice(0, 10)}`,
        author: researcherName,
        createdAt: new Date().toISOString(),
      });
    } else if (tool === "sign" && activeSignature && onAddAnnotation) {
      e.preventDefault();
      const sigScreen: NormRect = {
        x: Math.max(0.02, Math.min(0.74, pt.x - 0.11)),
        y: Math.max(0.02, Math.min(0.90, pt.y - 0.035)),
        w: 0.22,
        h: 0.07,
      };
      onAddAnnotation({
        id: `ann-sig-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: "signature",
        page: pageNumber,
        color: "blue",
        rect: screenToCanonicalRect(sigScreen, rotation),
        dataUrl: activeSignature.dataUrl,
        signerName: activeSignature.name,
        author: researcherName,
        createdAt: new Date().toISOString(),
      });
    }
  };

  const handleOverlayPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draftInk) {
      const pt = getScreenPoint(e.clientX, e.clientY);
      if (!pt) return;
      const last = draftInk[draftInk.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 0.0025) {
        setDraftInk(prev => (prev ? [...prev, pt] : [pt]));
      }
    } else if (draftDrag) {
      const pt = getScreenPoint(e.clientX, e.clientY);
      if (pt) setDraftDrag(prev => (prev ? { ...prev, end: pt } : null));
    }
  };

  const handleOverlayPointerUp = () => {
    const now = new Date().toISOString();
    if (draftInk) {
      if (draftInk.length >= 2 && onAddAnnotation) {
        onAddAnnotation({
          id: `ann-ink-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: "ink",
          page: pageNumber,
          color: markupColor,
          points: draftInk.map(p => screenToCanonicalPoint(p, rotation)),
          strokeWidth,
          author: researcherName,
          createdAt: now,
        });
      }
      setDraftInk(null);
    }

    if (draftDrag) {
      const { start, end } = draftDrag;
      const dist = Math.hypot(end.x - start.x, end.y - start.y);
      const sx = Math.min(start.x, end.x);
      const sy = Math.min(start.y, end.y);
      const sw = Math.abs(end.x - start.x);
      const sh = Math.abs(end.y - start.y);
      const screenRect: NormRect = { x: sx, y: sy, w: sw, h: sh };
      const canonStart = screenToCanonicalPoint(start, rotation);
      const canonEnd = screenToCanonicalPoint(end, rotation);
      const canonRect = screenToCanonicalRect(screenRect, rotation);

      if (tool === "snip") {
        if (sw > 0.015 && sh > 0.015) handleSnipAt300Dpi(screenRect);
      } else if (tool === "tableExtract") {
        if (sw > 0.02 && sh > 0.02) handleExtractTable(screenRect);
      } else if (tool === "measure") {
        if (dist > 0.01 && onAddAnnotation) {
          const { w: pw, h: ph } = pageDimsPtRef.current;
          const val = computeCalibratedDistance(canonStart, canonEnd, pw, ph, scaleCalibration.unitsPerPt);
          const formatted = val >= 100 ? val.toFixed(1) : val >= 10 ? val.toFixed(2) : val.toFixed(3);
          onAddAnnotation({
            id: `ann-meas-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: "measure",
            page: pageNumber,
            color: markupColor,
            start: canonStart,
            end: canonEnd,
            value: val,
            unit: scaleCalibration.unit,
            label: `${formatted} ${scaleCalibration.unit}`,
            author: researcherName,
            createdAt: now,
          });
          onCalibrateScale?.(pw, ph, canonStart, canonEnd);
        }
      } else if ((tool === "line" || tool === "arrow") && dist > 0.01 && onAddAnnotation) {
        onAddAnnotation({
          id: `ann-${tool}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: tool,
          page: pageNumber,
          color: markupColor,
          start: canonStart,
          end: canonEnd,
          strokeWidth,
          author: researcherName,
          createdAt: now,
        });
      } else if (
        (tool === "rect" || tool === "ellipse" || tool === "areaHighlight" || tool === "redact") &&
        sw > 0.008 &&
        sh > 0.008 &&
        onAddAnnotation
      ) {
        if (tool === "redact") {
          onAddAnnotation({
            id: `ann-redact-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: "redaction",
            page: pageNumber,
            color: "red",
            rect: canonRect,
            overlayText: "[REDACTED]",
            author: researcherName,
            createdAt: now,
          });
        } else if (tool === "areaHighlight") {
          onAddAnnotation({
            id: `ann-area-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: "areaHighlight",
            page: pageNumber,
            color: markupColor,
            rect: canonRect,
            author: researcherName,
            createdAt: now,
          });
        } else {
          onAddAnnotation({
            id: `ann-${tool}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: tool,
            page: pageNumber,
            color: markupColor,
            rect: canonRect,
            strokeWidth,
            author: researcherName,
            createdAt: now,
          });
        }
      }
      setDraftDrag(null);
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
    const canonPt = screenToCanonicalPoint({ x: draftPlacement.screenX, y: draftPlacement.screenY }, rotation);
    if (draftPlacement.kind === "note") {
      onAddAnnotation({
        id: `ann-note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: "note",
        page: pageNumber,
        color: markupColor,
        x: canonPt.x,
        y: canonPt.y,
        text,
        author: researcherName,
        createdAt: new Date().toISOString(),
      });
    } else {
      onAddAnnotation({
        id: `ann-text-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: "text",
        page: pageNumber,
        color: markupColor,
        x: canonPt.x,
        y: canonPt.y,
        text,
        fontSize: draftPlacement.fontSize,
        author: researcherName,
        createdAt: new Date().toISOString(),
      });
    }
    setDraftPlacement(null);
  };

  // Exact distinct mark count: on-page annotations + sidebar-only highlights
  const totalMarks = annotations.length + sidebarHighlightCountOnPage;
  const eraserClass = tool === "eraser" ? "pointer-events-auto cursor-pointer" : "";
  const placedInteractive = tool === "select" || tool === "eraser";

  return (
    <div
      ref={wrapperRef}
      data-pdf-page={pageNumber}
      className="relative inline-flex shrink-0 flex-col items-center"
    >
      <div
        ref={pageBoxRef}
        data-pdf-page-box={pageNumber}
        onContextMenu={e => openAnnotationContextMenu(e)}
        onClick={() => ctxMenu && setCtxMenu(null)}
        className="pdf-page-sheet relative bg-white"
        style={{
          width: `${width}px`,
          height: `${height}px`,
        }}
      >
        {/* Inner clipped layer for Canvas + SVG + TextLayer + Links */}
        <div className="absolute inset-0 overflow-hidden">
          {/* 1. High-DPI PDF Canvas */}
          <canvas
            ref={canvasRef}
            className="block"
            style={{ filter: themeFilter, transition: "filter 140ms ease" }}
          />

          {/* 2. Rotation-Invariant Persistent SVG Markup Layer */}
          {(annotations.length > 0 || draftInk || draftDrag) && (
            <svg
              viewBox="0 0 1000 1000"
              preserveAspectRatio="none"
              className={`absolute inset-0 ${tool === "eraser" ? "z-[5]" : "z-[1]"} h-full w-full pointer-events-none`}
            >
              <defs>
                {Object.entries(MARKUP_COLORS).map(([k, v]) => (
                  <marker
                    key={k}
                    id={`arrow-${pageNumber}-${k}`}
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1 L 10 5 L 0 9 z" fill={v.hex} />
                  </marker>
                ))}
              </defs>

              {annotations.map(ann => {
                const col = MARKUP_COLORS[ann.color];
                if (ann.kind === "highlight") {
                  return (
                    <g key={ann.id} className={eraserClass} onClick={() => tool === "eraser" && onDeleteAnnotation?.(ann.id)}>
                      {ann.rects.map((cr, i) => {
                        const r = canonicalToScreenRect(cr, rotation);
                        return (
                          <rect
                            key={i}
                            x={r.x * 1000}
                            y={r.y * 1000}
                            width={r.w * 1000}
                            height={r.h * 1000}
                            fill={col.fillRgba}
                            style={{ mixBlendMode: "multiply" }}
                          />
                        );
                      })}
                    </g>
                  );
                }
                if (ann.kind === "areaHighlight") {
                  const r = previewScreenRect(canonicalToScreenRect(ann.rect, rotation), ann.id);
                  return (
                    <rect
                      key={ann.id}
                      x={r.x * 1000}
                      y={r.y * 1000}
                      width={r.w * 1000}
                      height={r.h * 1000}
                      fill={col.fillRgba}
                      style={{ mixBlendMode: "multiply" }}
                      className={eraserClass}
                      onClick={() => tool === "eraser" && onDeleteAnnotation?.(ann.id)}
                    />
                  );
                }
                if (ann.kind === "underline" || ann.kind === "squiggly") {
                  return (
                    <g key={ann.id} className={eraserClass} onClick={() => tool === "eraser" && onDeleteAnnotation?.(ann.id)}>
                      {ann.rects.map((cr, i) => {
                        const r = canonicalToScreenRect(cr, rotation);
                        const p1 = canonicalToScreenPoint({ x: cr.x, y: cr.y + cr.h }, rotation);
                        const p2 = canonicalToScreenPoint({ x: cr.x + cr.w, y: cr.y + cr.h }, rotation);
                        return (
                          <g key={i}>
                            {tool === "eraser" && (
                              <rect x={r.x * 1000} y={r.y * 1000} width={r.w * 1000} height={r.h * 1000} fill="transparent" />
                            )}
                            <line
                              x1={p1.x * 1000}
                              y1={p1.y * 1000}
                              x2={p2.x * 1000}
                              y2={p2.y * 1000}
                              stroke={col.hex}
                              strokeWidth={2.4}
                              strokeDasharray={ann.kind === "squiggly" ? "3 2" : undefined}
                              vectorEffect="non-scaling-stroke"
                            />
                          </g>
                        );
                      })}
                    </g>
                  );
                }
                if (ann.kind === "strikethrough") {
                  return (
                    <g key={ann.id} className={eraserClass} onClick={() => tool === "eraser" && onDeleteAnnotation?.(ann.id)}>
                      {ann.rects.map((cr, i) => {
                        const r = canonicalToScreenRect(cr, rotation);
                        const p1 = canonicalToScreenPoint({ x: cr.x, y: cr.y + cr.h * 0.52 }, rotation);
                        const p2 = canonicalToScreenPoint({ x: cr.x + cr.w, y: cr.y + cr.h * 0.52 }, rotation);
                        return (
                          <g key={i}>
                            {tool === "eraser" && (
                              <rect x={r.x * 1000} y={r.y * 1000} width={r.w * 1000} height={r.h * 1000} fill="transparent" />
                            )}
                            <line
                              x1={p1.x * 1000}
                              y1={p1.y * 1000}
                              x2={p2.x * 1000}
                              y2={p2.y * 1000}
                              stroke={col.hex}
                              strokeWidth={2.2}
                              vectorEffect="non-scaling-stroke"
                            />
                          </g>
                        );
                      })}
                    </g>
                  );
                }
                if (ann.kind === "ink") {
                  const pts = ann.points
                    .map(p => canonicalToScreenPoint(p, rotation))
                    .map(p => `${(p.x * 1000).toFixed(1)},${(p.y * 1000).toFixed(1)}`)
                    .join(" ");
                  return (
                    <g key={ann.id} className={eraserClass} onClick={() => tool === "eraser" && onDeleteAnnotation?.(ann.id)}>
                      {tool === "eraser" && (
                        <polyline points={pts} fill="none" stroke="transparent" strokeWidth={16} vectorEffect="non-scaling-stroke" />
                      )}
                      <polyline
                        points={pts}
                        fill="none"
                        stroke={col.hex}
                        strokeWidth={ann.strokeWidth * scale}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        vectorEffect="non-scaling-stroke"
                      />
                    </g>
                  );
                }
                if (ann.kind === "line" || ann.kind === "arrow") {
                  const p1 = canonicalToScreenPoint(ann.start, rotation);
                  const p2 = canonicalToScreenPoint(ann.end, rotation);
                  return (
                    <g key={ann.id} className={eraserClass} onClick={() => tool === "eraser" && onDeleteAnnotation?.(ann.id)}>
                      {tool === "eraser" && (
                        <line x1={p1.x * 1000} y1={p1.y * 1000} x2={p2.x * 1000} y2={p2.y * 1000} stroke="transparent" strokeWidth={16} vectorEffect="non-scaling-stroke" />
                      )}
                      <line
                        x1={p1.x * 1000}
                        y1={p1.y * 1000}
                        x2={p2.x * 1000}
                        y2={p2.y * 1000}
                        stroke={col.hex}
                        strokeWidth={ann.strokeWidth * scale}
                        markerEnd={ann.kind === "arrow" ? `url(#arrow-${pageNumber}-${ann.color})` : undefined}
                        vectorEffect="non-scaling-stroke"
                      />
                    </g>
                  );
                }
                if (ann.kind === "measure") {
                  const p1 = canonicalToScreenPoint(ann.start, rotation);
                  const p2 = canonicalToScreenPoint(ann.end, rotation);
                  return (
                    <g key={ann.id} className={eraserClass} onClick={() => tool === "eraser" && onDeleteAnnotation?.(ann.id)}>
                      {tool === "eraser" && (
                        <line x1={p1.x * 1000} y1={p1.y * 1000} x2={p2.x * 1000} y2={p2.y * 1000} stroke="transparent" strokeWidth={16} vectorEffect="non-scaling-stroke" />
                      )}
                      <line
                        x1={p1.x * 1000}
                        y1={p1.y * 1000}
                        x2={p2.x * 1000}
                        y2={p2.y * 1000}
                        stroke={col.hex}
                        strokeWidth={2}
                        strokeDasharray="4 2"
                        vectorEffect="non-scaling-stroke"
                      />
                      <circle cx={p1.x * 1000} cy={p1.y * 1000} r={4} fill={col.hex} />
                      <circle cx={p2.x * 1000} cy={p2.y * 1000} r={4} fill={col.hex} />
                    </g>
                  );
                }
                if (ann.kind === "rect") {
                  const r = previewScreenRect(canonicalToScreenRect(ann.rect, rotation), ann.id);
                  return (
                    <rect
                      key={ann.id}
                      x={r.x * 1000}
                      y={r.y * 1000}
                      width={r.w * 1000}
                      height={r.h * 1000}
                      fill={col.fillRgba}
                      fillOpacity={0.14}
                      stroke={col.hex}
                      strokeWidth={ann.strokeWidth * scale}
                      vectorEffect="non-scaling-stroke"
                      className={eraserClass}
                      onClick={() => tool === "eraser" && onDeleteAnnotation?.(ann.id)}
                    />
                  );
                }
                if (ann.kind === "ellipse") {
                  const r = previewScreenRect(canonicalToScreenRect(ann.rect, rotation), ann.id);
                  return (
                    <ellipse
                      key={ann.id}
                      cx={(r.x + r.w / 2) * 1000}
                      cy={(r.y + r.h / 2) * 1000}
                      rx={(r.w / 2) * 1000}
                      ry={(r.h / 2) * 1000}
                      fill={col.fillRgba}
                      fillOpacity={0.14}
                      stroke={col.hex}
                      strokeWidth={ann.strokeWidth * scale}
                      vectorEffect="non-scaling-stroke"
                      className={eraserClass}
                      onClick={() => tool === "eraser" && onDeleteAnnotation?.(ann.id)}
                    />
                  );
                }
                if (ann.kind === "redaction") {
                  const r = previewScreenRect(canonicalToScreenRect(ann.rect, rotation), ann.id);
                  return (
                    <rect
                      key={ann.id}
                      x={r.x * 1000}
                      y={r.y * 1000}
                      width={r.w * 1000}
                      height={r.h * 1000}
                      fill="rgba(17, 20, 25, 0.88)"
                      stroke="#dc2626"
                      strokeWidth={1.8}
                      strokeDasharray="4 2"
                      vectorEffect="non-scaling-stroke"
                      className={eraserClass}
                      onClick={() => tool === "eraser" && onDeleteAnnotation?.(ann.id)}
                    />
                  );
                }
                return null;
              })}

              {/* Live Ink Preview */}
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

              {/* Live Drag Preview (Line, Arrow, Measure, Rect, Ellipse, Redact, Snip, Table, AreaHighlight) */}
              {draftDrag && (tool === "line" || tool === "arrow" || tool === "measure") && (
                <line
                  x1={draftDrag.start.x * 1000}
                  y1={draftDrag.start.y * 1000}
                  x2={draftDrag.end.x * 1000}
                  y2={draftDrag.end.y * 1000}
                  stroke={MARKUP_COLORS[markupColor].hex}
                  strokeWidth={strokeWidth * scale}
                  strokeDasharray={tool === "measure" ? "4 2" : undefined}
                  markerEnd={tool === "arrow" ? `url(#arrow-${pageNumber}-${markupColor})` : undefined}
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {draftDrag && tool === "ellipse" && (
                <ellipse
                  cx={((draftDrag.start.x + draftDrag.end.x) / 2) * 1000}
                  cy={((draftDrag.start.y + draftDrag.end.y) / 2) * 1000}
                  rx={(Math.abs(draftDrag.end.x - draftDrag.start.x) / 2) * 1000}
                  ry={(Math.abs(draftDrag.end.y - draftDrag.start.y) / 2) * 1000}
                  fill={MARKUP_COLORS[markupColor].fillRgba}
                  fillOpacity={0.18}
                  stroke={MARKUP_COLORS[markupColor].hex}
                  strokeWidth={strokeWidth * scale}
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {draftDrag &&
                (tool === "rect" ||
                  tool === "areaHighlight" ||
                  tool === "redact" ||
                  tool === "snip" ||
                  tool === "tableExtract") && (
                  <rect
                    x={Math.min(draftDrag.start.x, draftDrag.end.x) * 1000}
                    y={Math.min(draftDrag.start.y, draftDrag.end.y) * 1000}
                    width={Math.abs(draftDrag.end.x - draftDrag.start.x) * 1000}
                    height={Math.abs(draftDrag.end.y - draftDrag.start.y) * 1000}
                    fill={
                      tool === "redact"
                        ? "rgba(211, 21, 16, 0.24)"
                        : tool === "snip" || tool === "tableExtract"
                          ? "rgba(2, 101, 220, 0.14)"
                          : MARKUP_COLORS[markupColor].fillRgba
                    }
                    fillOpacity={tool === "areaHighlight" ? 0.35 : 0.25}
                    stroke={
                      tool === "redact"
                        ? "#d31510"
                        : tool === "snip" || tool === "tableExtract"
                          ? "#0265dc"
                          : MARKUP_COLORS[markupColor].hex
                    }
                    strokeWidth={1.8}
                    strokeDasharray={tool === "redact" || tool === "snip" || tool === "tableExtract" ? "5 3" : undefined}
                    vectorEffect="non-scaling-stroke"
                  />
                )}
            </svg>
          )}

          {/* 3. Real Selectable PDF.js TextLayer (with .endOfContent anti-column-jump guard + clickable bibliography rows) */}
          <div
            ref={textLayerRef}
            onMouseDown={() => tool === "select" && setSelecting(true)}
            onMouseUp={() => setSelecting(false)}
            onMouseMove={e => {
              if (!isReferencesPage || tool !== "select" || selecting || !onBibliographyRowClick) return;
              const tl = textLayerRef.current;
              if (!tl) return;
              const target = e.target instanceof HTMLSpanElement ? e.target : null;
              const spans = Array.from(tl.querySelectorAll<HTMLSpanElement>("span"));
              const clearHover = () => {
                for (const s of spans) {
                  if (s.dataset.bibHover) delete s.dataset.bibHover;
                }
              };
              if (!target) {
                clearHover();
                return;
              }
              const idx = spans.indexOf(target);
              if (idx < 0) {
                clearHover();
                return;
              }
              const boxes: TextSpanBox[] = spans.map(s => {
                const r = s.getBoundingClientRect();
                return {
                  text: s.textContent ?? "",
                  left: r.left,
                  top: r.top,
                  width: r.width,
                  height: r.height,
                  right: r.right,
                  bottom: r.bottom,
                };
              });
              const hit = detectBibliographyRowAtSpan(boxes, idx, isReferencesPage);
              clearHover();
              if (hit) {
                for (const si of hit.spanIndices) {
                  const sp = spans[si];
                  if (sp) {
                    sp.dataset.bibHover = "true";
                    sp.title = `Reference [${hit.index}] — click to inspect & fetch public PDF`;
                  }
                }
              }
            }}
            onMouseLeave={() => {
              const tl = textLayerRef.current;
              if (!tl) return;
              for (const s of tl.querySelectorAll<HTMLSpanElement>("span[data-bib-hover]")) {
                delete s.dataset.bibHover;
              }
            }}
            onClick={e => {
              if (tool !== "select" || !onBibliographyRowClick) return;
              const sel = window.getSelection();
              if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;
              const tl = textLayerRef.current;
              if (!tl) return;
              const target = e.target instanceof HTMLSpanElement ? e.target : null;
              if (!target) return;
              const spans = Array.from(tl.querySelectorAll<HTMLSpanElement>("span"));
              const idx = spans.indexOf(target);
              if (idx < 0) return;
              const boxes: TextSpanBox[] = spans.map(s => {
                const r = s.getBoundingClientRect();
                return {
                  text: s.textContent ?? "",
                  left: r.left,
                  top: r.top,
                  width: r.width,
                  height: r.height,
                  right: r.right,
                  bottom: r.bottom,
                };
              });
              const hit = detectBibliographyRowAtSpan(boxes, idx, isReferencesPage);
              if (hit) {
                for (const s of spans) {
                  if (s.dataset.bibSelected) delete s.dataset.bibSelected;
                }
                for (const si of hit.spanIndices) {
                  if (spans[si]) spans[si]!.dataset.bibSelected = "true";
                }
                onBibliographyRowClick(hit.index, pageNumber);
              }
            }}
            data-selected-bib={selectedBibIndex ?? undefined}
            className={`scientifica-text-layer ${selecting ? "selecting" : ""} ${tool !== "select" ? "hand-mode" : ""}`}
          />

          {/* 4. Clickable PDF Link Annotations (only pointer-active when not dragging a selection) */}
          {tool === "select" && !selecting && links.length > 0 && (
            <div className="pointer-events-none absolute inset-0 z-[3]">
              {links.map(link =>
                link.url ? (
                  <a
                    key={link.id}
                    href={link.url}
                    target="_blank"
                    rel="noreferrer"
                    title={link.url}
                    className="pointer-events-auto absolute block rounded-xs transition-colors hover:bg-[#0265dc]/15"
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
                    className="pointer-events-auto absolute block cursor-pointer rounded-xs transition-colors hover:bg-[#0265dc]/15"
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

          {/* 5. Interactive Drawing / Marquee Capture Surface */}
          {isInteractiveOverlay && (
            <div
              onPointerDown={handleOverlayPointerDown}
              onPointerMove={handleOverlayPointerMove}
              onPointerUp={handleOverlayPointerUp}
              onPointerCancel={() => {
                setDraftInk(null);
                setDraftDrag(null);
              }}
              className={`absolute inset-0 z-[4] touch-none ${
                isClickPlaceTool ? "cursor-copy" : "cursor-crosshair"
              }`}
            />
          )}

          {/* 6. Loading / Placeholder / Error */}
          {(!isVisible || (rendering && !rendered)) && !error && (
            <div className="pointer-events-none absolute inset-0 z-[7] flex items-center justify-center bg-[var(--bg)]/60">
              {isVisible ? (
                <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
              ) : (
                <span className="font-mono text-[11px] tabular-nums text-[var(--muted)]">
                  {pageLabel ? `${pageLabel} (p.${pageNumber})` : `p. ${pageNumber}`}
                </span>
              )}
            </div>
          )}

          {error && (
            <div className="absolute inset-0 z-[8] flex flex-col items-center justify-center gap-2 bg-white p-4 text-center text-xs text-[var(--danger)]">
              <AlertCircle className="h-5 w-5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* 7. Unclipped Overlay Layer: Stamps, Signatures, Shapes Move/Resize, Text Callouts & Sticky Note Popovers */}
        <div className={`pointer-events-none absolute inset-0 z-[6] ${placedInteractive ? "" : "[&_*]:pointer-events-none"}`}>
          {annotations.map(ann => {
            if (ann.kind === "rect" || ann.kind === "ellipse" || ann.kind === "areaHighlight" || ann.kind === "redaction") {
              const r = previewScreenRect(canonicalToScreenRect(ann.rect, rotation), ann.id);
              const showRedactionText = ann.kind === "redaction" && ann.overlayText;
              if (tool !== "select" && !showRedactionText) return null;
              return (
                <div
                  key={`${ann.id}-box`}
                  onPointerDown={e => beginTransformPlaced(e, ann, "move")}
                  onPointerMove={stepTransformPlaced}
                  onPointerUp={commitTransformPlaced}
                  onPointerCancel={() => setTransformAnn(null)}
                  onContextMenu={e => openAnnotationContextMenu(e, ann)}
                  onClick={e => {
                    e.stopPropagation();
                    if (tool === "eraser") onDeleteAnnotation?.(ann.id);
                  }}
                  style={{
                    left: `${r.x * 100}%`,
                    top: `${r.y * 100}%`,
                    width: `${r.w * 100}%`,
                    height: `${r.h * 100}%`,
                  }}
                  className={`group pointer-events-auto absolute touch-none ${
                    tool === "eraser"
                      ? "cursor-pointer"
                      : tool === "select"
                        ? "cursor-move hover:ring-1 hover:ring-[var(--accent)]"
                        : ""
                  }`}
                >
                  {showRedactionText && (
                    <div className="flex h-full w-full items-center justify-center overflow-hidden font-mono text-[9px] font-bold tracking-wider text-white select-none">
                      {ann.overlayText}
                    </div>
                  )}
                  {tool === "select" && (
                    <div
                      title="Drag corner to resize"
                      onPointerDown={e => beginTransformPlaced(e, ann, "resize")}
                      onPointerMove={stepTransformPlaced}
                      onPointerUp={commitTransformPlaced}
                      onPointerCancel={() => setTransformAnn(null)}
                      className="absolute -right-1 -bottom-1 h-2.5 w-2.5 cursor-nwse-resize rounded-xs border border-white bg-[var(--accent)] opacity-0 shadow-xs transition-opacity group-hover:opacity-100"
                    />
                  )}
                </div>
              );
            }

            if (ann.kind === "stamp") {
              const r = previewScreenRect(canonicalToScreenRect(ann.rect, rotation), ann.id);
              const col = MARKUP_COLORS[ann.color];
              return (
                <div
                  key={ann.id}
                  onPointerDown={e => beginTransformPlaced(e, ann, "move")}
                  onPointerMove={stepTransformPlaced}
                  onPointerUp={commitTransformPlaced}
                  onPointerCancel={() => setTransformAnn(null)}
                  onContextMenu={e => openAnnotationContextMenu(e, ann)}
                  onClick={e => {
                    e.stopPropagation();
                    if (tool === "eraser") onDeleteAnnotation?.(ann.id);
                  }}
                  style={{
                    left: `${r.x * 100}%`,
                    top: `${r.y * 100}%`,
                    width: `${r.w * 100}%`,
                    height: `${r.h * 100}%`,
                    borderColor: col.hex,
                    color: col.hex,
                    backgroundColor: "rgba(255,255,255,0.84)",
                  }}
                  className={`group pointer-events-auto absolute flex flex-col justify-center rounded-xs border-2 px-2 py-0.5 select-none touch-none ${
                    tool === "eraser" ? "cursor-pointer ring-2 ring-red-400" : tool === "select" ? "cursor-move" : ""
                  }`}
                >
                  <div className="truncate font-mono text-[11px] font-bold tracking-wider uppercase leading-none">
                    {ann.label}
                  </div>
                  {ann.sublabel && (
                    <div className="mt-0.5 truncate font-mono text-[8.5px] opacity-85 leading-none">
                      {ann.sublabel}
                    </div>
                  )}
                  {tool === "select" && (
                    <div
                      title="Drag corner to resize"
                      onPointerDown={e => beginTransformPlaced(e, ann, "resize")}
                      onPointerMove={stepTransformPlaced}
                      onPointerUp={commitTransformPlaced}
                      onPointerCancel={() => setTransformAnn(null)}
                      className="absolute -right-1 -bottom-1 h-2.5 w-2.5 cursor-nwse-resize rounded-xs border border-white bg-[var(--accent)] opacity-0 shadow-xs transition-opacity group-hover:opacity-100"
                    />
                  )}
                </div>
              );
            }

            if (ann.kind === "signature") {
              const r = previewScreenRect(canonicalToScreenRect(ann.rect, rotation), ann.id);
              return (
                <div
                  key={ann.id}
                  onPointerDown={e => beginTransformPlaced(e, ann, "move")}
                  onPointerMove={stepTransformPlaced}
                  onPointerUp={commitTransformPlaced}
                  onPointerCancel={() => setTransformAnn(null)}
                  onContextMenu={e => openAnnotationContextMenu(e, ann)}
                  onClick={e => {
                    e.stopPropagation();
                    if (tool === "eraser") onDeleteAnnotation?.(ann.id);
                  }}
                  style={{
                    left: `${r.x * 100}%`,
                    top: `${r.y * 100}%`,
                    width: `${r.w * 100}%`,
                    height: `${r.h * 100}%`,
                  }}
                  className={`group pointer-events-auto absolute flex items-center justify-center touch-none ${
                    tool === "eraser" ? "cursor-pointer rounded ring-2 ring-red-400" : tool === "select" ? "cursor-move hover:ring-1 hover:ring-[var(--accent)]" : ""
                  }`}
                >
                  <img src={ann.dataUrl} alt={ann.signerName || "Signature"} className="h-full w-full object-contain" />
                  {tool === "select" && (
                    <div
                      title="Drag corner to resize"
                      onPointerDown={e => beginTransformPlaced(e, ann, "resize")}
                      onPointerMove={stepTransformPlaced}
                      onPointerUp={commitTransformPlaced}
                      onPointerCancel={() => setTransformAnn(null)}
                      className="absolute -right-1 -bottom-1 h-2.5 w-2.5 cursor-nwse-resize rounded-xs border border-white bg-[var(--accent)] opacity-0 shadow-xs transition-opacity group-hover:opacity-100"
                    />
                  )}
                </div>
              );
            }

            if (ann.kind === "measure") {
              const p1 = canonicalToScreenPoint(ann.start, rotation);
              const p2 = canonicalToScreenPoint(ann.end, rotation);
              const mx = ((p1.x + p2.x) / 2) * 100;
              const my = ((p1.y + p2.y) / 2) * 100;
              return (
                <div
                  key={ann.id}
                  onContextMenu={e => openAnnotationContextMenu(e, ann)}
                  onClick={e => {
                    e.stopPropagation();
                    if (tool === "eraser") onDeleteAnnotation?.(ann.id);
                  }}
                  style={{
                    left: `${mx}%`,
                    top: `${my}%`,
                    borderColor: MARKUP_COLORS[ann.color].hex,
                    color: MARKUP_COLORS[ann.color].hex,
                  }}
                  className="pointer-events-auto absolute -translate-x-1/2 -translate-y-full rounded border bg-[#ffffff]/95 px-1.5 py-0.5 font-mono text-[10px] font-semibold whitespace-nowrap shadow-xs"
                >
                  {ann.label}
                </div>
              );
            }

            if (ann.kind === "text") {
              const baseP = canonicalToScreenPoint({ x: ann.x, y: ann.y }, rotation);
              const isMoving = transformAnn?.ann.id === ann.id;
              const p = isMoving
                ? { x: Math.max(0.01, Math.min(0.95, baseP.x + transformAnn.dx)), y: Math.max(0.01, Math.min(0.95, baseP.y + transformAnn.dy)) }
                : baseP;
              const isEditing = editingTextId === ann.id;
              return (
                <div
                  key={ann.id}
                  onPointerDown={e => !isEditing && beginTransformPlaced(e, ann, "move")}
                  onPointerMove={stepTransformPlaced}
                  onPointerUp={commitTransformPlaced}
                  onPointerCancel={() => setTransformAnn(null)}
                  onContextMenu={e => openAnnotationContextMenu(e, ann)}
                  onClick={e => {
                    e.stopPropagation();
                    if (lastDragMovedRef.current) {
                      lastDragMovedRef.current = false;
                      return;
                    }
                    if (tool === "eraser") {
                      onDeleteAnnotation?.(ann.id);
                    } else if (!isEditing) {
                      setEditingTextId(ann.id);
                      setEditingTextDraft(ann.text);
                    }
                  }}
                  style={{
                    left: `${p.x * 100}%`,
                    top: `${p.y * 100}%`,
                    color: MARKUP_COLORS[ann.color].hex,
                    fontSize: `${Math.max(10, Math.round(ann.fontSize * scale))}px`,
                  }}
                  className={`pointer-events-auto absolute max-w-[48%] whitespace-pre-wrap rounded px-1 py-0.5 font-sans font-medium leading-tight touch-none ${
                    tool === "eraser"
                      ? "cursor-pointer bg-red-100/80 ring-1 ring-red-400"
                      : "cursor-move bg-[#ffffff]/90 hover:ring-1 hover:ring-[var(--border-strong)]"
                  }`}
                >
                  {isEditing ? (
                    <div onClick={e => e.stopPropagation()} className="w-52 rounded border border-[var(--border-strong)] bg-[var(--bg)] p-1.5 text-xs shadow-lg">
                      <textarea
                        autoFocus
                        rows={2}
                        value={editingTextDraft}
                        onChange={e => setEditingTextDraft(e.target.value)}
                        onBlur={() => {
                          const trimmed = editingTextDraft.trim();
                          if (trimmed && trimmed !== ann.text) {
                            onUpdateAnnotation?.({ ...ann, text: trimmed });
                          }
                          setEditingTextId(null);
                        }}
                        className="w-full resize-none rounded border border-[var(--border)] bg-[var(--surface-alt)] p-1 text-xs text-[var(--ink)] outline-none"
                      />
                    </div>
                  ) : (
                    ann.text
                  )}
                </div>
              );
            }

            if (ann.kind === "note") {
              const baseP = canonicalToScreenPoint({ x: ann.x, y: ann.y }, rotation);
              const isMoving = transformAnn?.ann.id === ann.id;
              const p = isMoving
                ? { x: Math.max(0.02, Math.min(0.98, baseP.x + transformAnn.dx)), y: Math.max(0.02, Math.min(0.98, baseP.y + transformAnn.dy)) }
                : baseP;
              const isOpen = openNoteId === ann.id;
              // P1 FIX: Flip popover left/up near right or bottom page edges so it is NEVER clipped!
              const flipLeft = p.x > 0.58;
              const flipUp = p.y > 0.68;

              return (
                <div
                  key={ann.id}
                  style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
                  className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2"
                >
                  <button
                    type="button"
                    title={`${ann.text} (drag to move, right-click for options)`}
                    onPointerDown={e => beginTransformPlaced(e, ann, "move")}
                    onPointerMove={stepTransformPlaced}
                    onPointerUp={commitTransformPlaced}
                    onPointerCancel={() => setTransformAnn(null)}
                    onContextMenu={e => openAnnotationContextMenu(e, ann)}
                    onClick={e => {
                      e.stopPropagation();
                      if (lastDragMovedRef.current) {
                        lastDragMovedRef.current = false;
                        return;
                      }
                      if (tool === "eraser") {
                        onDeleteAnnotation?.(ann.id);
                      } else if (isOpen) {
                        if (openNoteDraft.trim() && openNoteDraft !== ann.text) {
                          onUpdateAnnotation?.({ ...ann, text: openNoteDraft.trim() });
                        }
                        setOpenNoteId(null);
                      } else {
                        setOpenNoteId(ann.id);
                        setOpenNoteDraft(ann.text);
                      }
                    }}
                    style={{ backgroundColor: MARKUP_COLORS[ann.color].hex }}
                    className="flex h-6 w-6 cursor-move items-center justify-center rounded border border-white text-white shadow-sm touch-none hover:scale-105"
                  >
                    <MessageSquare className="h-3 w-3" />
                  </button>

                  {isOpen && (
                    <div
                      onClick={e => e.stopPropagation()}
                      className={`absolute z-30 w-60 rounded border border-[var(--border-strong)] bg-[var(--bg)] p-2.5 text-left text-xs shadow-xl ${
                        flipLeft ? "right-7" : "left-7"
                      } ${flipUp ? "bottom-0" : "top-0"}`}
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
                            onClick={() => {
                              if (openNoteDraft.trim() && openNoteDraft !== ann.text) {
                                onUpdateAnnotation?.({ ...ann, text: openNoteDraft.trim() });
                              }
                              setOpenNoteId(null);
                            }}
                            className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--muted)] hover:text-[var(--ink)]"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                      <textarea
                        value={openNoteDraft}
                        onChange={e => setOpenNoteDraft(e.target.value)}
                        onBlur={() => {
                          if (openNoteDraft.trim() && openNoteDraft !== ann.text) {
                            onUpdateAnnotation?.({ ...ann, text: openNoteDraft.trim() });
                          }
                        }}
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

          {/* Right-Click Context Menu on Annotation or Empty Page */}
          {ctxMenu && (
            <div
              onClick={e => e.stopPropagation()}
              style={{ left: `${ctxMenu.xPct}%`, top: `${ctxMenu.yPct}%` }}
              className="pointer-events-auto absolute z-40 w-44 rounded border border-[var(--border-strong)] bg-[var(--bg)] p-1 font-mono text-[11px] shadow-xl"
            >
              {ctxMenu.ann ? (
                <>
                  <div className="border-b border-[var(--border)] px-2 py-1 text-[10px] text-[var(--muted)] uppercase">
                    {ctxMenu.ann.kind} · p.{pageNumber}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const a = ctxMenu.ann!;
                      const idx = MARKUP_COLOR_LIST.indexOf(a.color);
                      const nextCol = MARKUP_COLOR_LIST[(idx + 1) % MARKUP_COLOR_LIST.length]!;
                      onUpdateAnnotation?.({ ...a, color: nextCol });
                      setCtxMenu(null);
                    }}
                    className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                  >
                    <span>Cycle Color</span>
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: MARKUP_COLORS[ctxMenu.ann.color].hex }} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const a = ctxMenu.ann!;
                      onUpdateAnnotation?.({ ...a, status: a.status === "resolved" ? "open" : "resolved" });
                      setCtxMenu(null);
                    }}
                    className="block w-full rounded px-2 py-1 text-left text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                  >
                    {ctxMenu.ann.status === "resolved" ? "Reopen Mark" : "Mark Resolved"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const a = ctxMenu.ann!;
                      const id = `ann-dup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
                      if ("rect" in a) {
                        onAddAnnotation?.({
                          ...a,
                          id,
                          rect: { ...a.rect, x: Math.min(0.92, a.rect.x + 0.02), y: Math.min(0.92, a.rect.y + 0.02) },
                        });
                      } else if ("x" in a) {
                        onAddAnnotation?.({
                          ...a,
                          id,
                          x: Math.min(0.95, a.x + 0.03),
                          y: Math.min(0.95, a.y + 0.03),
                        });
                      }
                      setCtxMenu(null);
                    }}
                    className="block w-full rounded px-2 py-1 text-left text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                  >
                    Duplicate
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteAnnotation?.(ctxMenu.ann!.id);
                      setCtxMenu(null);
                    }}
                    className="block w-full rounded px-2 py-1 text-left text-[var(--danger)] hover:bg-red-50"
                  >
                    Delete
                  </button>
                </>
              ) : (
                <>
                  <div className="border-b border-[var(--border)] px-2 py-1 text-[10px] text-[var(--muted)]">
                    Page {pageNumber} Quick Markup
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftPlacement({ kind: "note", screenX: ctxMenu.xPct / 100, screenY: ctxMenu.yPct / 100, value: "", fontSize: 12 });
                      setCtxMenu(null);
                    }}
                    className="block w-full rounded px-2 py-1 text-left text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                  >
                    + Sticky Note Here
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftPlacement({ kind: "text", screenX: ctxMenu.xPct / 100, screenY: ctxMenu.yPct / 100, value: "", fontSize: 12 });
                      setCtxMenu(null);
                    }}
                    className="block w-full rounded px-2 py-1 text-left text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                  >
                    + Text Callout Here
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const boxScreen: NormRect = {
                        x: Math.max(0.02, Math.min(0.72, ctxMenu.xPct / 100 - 0.13)),
                        y: Math.max(0.02, Math.min(0.90, ctxMenu.yPct / 100 - 0.032)),
                        w: 0.26,
                        h: 0.064,
                      };
                      onAddAnnotation?.({
                        id: `ann-stamp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                        kind: "stamp",
                        page: pageNumber,
                        color: markupColor,
                        rect: screenToCanonicalRect(boxScreen, rotation),
                        label: stampPreset,
                        sublabel: `${researcherName} · ${new Date().toISOString().slice(0, 10)}`,
                        author: researcherName,
                        createdAt: new Date().toISOString(),
                      });
                      setCtxMenu(null);
                    }}
                    className="block w-full rounded px-2 py-1 text-left text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                  >
                    + Place Stamp ({stampPreset})
                  </button>
                  {onRotatePageView && (
                    <>
                      <div className="my-1 border-t border-[var(--border)]" />
                      <button
                        type="button"
                        onClick={() => {
                          onRotatePageView(90);
                          setCtxMenu(null);
                        }}
                        className="block w-full rounded px-2 py-1 text-left text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                      >
                        ↻ Rotate View 90° CW
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onRotatePageView(270);
                          setCtxMenu(null);
                        }}
                        className="block w-full rounded px-2 py-1 text-left text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                      >
                        ↺ Rotate View 90° CCW
                      </button>
                    </>
                  )}
                  {onAskAiAboutPage && (
                    <button
                      type="button"
                      onClick={() => {
                        onAskAiAboutPage(pageNumber);
                        setCtxMenu(null);
                      }}
                      className="block w-full rounded px-2 py-1 text-left font-medium text-[var(--accent)] hover:bg-[var(--surface-alt)]"
                    >
                      Ask AI about p. {pageNumber}
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          {/* Inline Creator Popup for New Sticky Note or Text Callout */}
          {draftPlacement && (
            <div
              onClick={e => e.stopPropagation()}
              style={{
                left: `${Math.min(68, Math.max(4, draftPlacement.screenX * 100))}%`,
                top: `${Math.min(78, Math.max(4, draftPlacement.screenY * 100))}%`,
              }}
              className="pointer-events-auto absolute z-30 w-64 rounded border border-[var(--border-strong)] bg-[var(--bg)] p-2 shadow-xl"
            >
              <div className="mb-1 flex items-center justify-between font-mono text-[10px] font-semibold text-[var(--muted)]">
                <span>
                  {draftPlacement.kind === "note" ? "New Sticky Note" : "Insert Text Callout"} · p.{pageNumber}
                </span>
                {draftPlacement.kind === "text" && (
                  <select
                    value={draftPlacement.fontSize}
                    onChange={e =>
                      setDraftPlacement(prev => (prev ? { ...prev, fontSize: Number(e.target.value) } : null))
                    }
                    className="h-5 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-1 font-mono text-[10px]"
                  >
                    {[9, 11, 12, 14, 18, 24].map(sz => (
                      <option key={sz} value={sz}>
                        {sz}pt
                      </option>
                    ))}
                  </select>
                )}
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
      </div>

      <div className="mt-1.5 flex items-center gap-2 font-mono text-[10.5px] tabular-nums text-[var(--muted)]">
        <span>
          {pageLabel && pageLabel !== String(pageNumber)
            ? `${pageLabel} · ${badge ?? `p. ${pageNumber}`}`
            : badge ?? `p. ${pageNumber}`}
        </span>
        {totalMarks > 0 && (
          <span className="rounded bg-[var(--accent-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]">
            {totalMarks} {totalMarks === 1 ? "mark" : "marks"}
          </span>
        )}
      </div>
    </div>
  );
}
