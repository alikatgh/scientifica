// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Canonical rotation-invariant PDF coordinate geometry, selection rect merging,
// CropBox-aware PDF point mapping, and Organize Pages annotation remapping.

import type { NormPoint, NormRect, PageAnnotation, PdfBookmark } from "./pdfAnnotations";

export interface PdfBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PageRemapOp {
  /** 1-indexed original page number, or 0 for newly inserted blank page */
  sourcePage: number;
  /** Additional clockwise rotation in degrees (0, 90, 180, 270) */
  rotateDelta: number;
}

export function normalizeAngle(deg: number): 0 | 90 | 180 | 270 {
  const n = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  if (n === 90 || n === 180 || n === 270) return n;
  return 0;
}

/**
 * Converts a normalized (0..1) point from a screen viewport rotated by `viewRotation`
 * clockwise back into canonical unrotated (`viewRotation === 0`) CropBox coordinates.
 */
export function screenToCanonicalPoint(pt: NormPoint, viewRotation: number): NormPoint {
  const r = normalizeAngle(viewRotation);
  const x = Math.max(0, Math.min(1, pt.x));
  const y = Math.max(0, Math.min(1, pt.y));
  switch (r) {
    case 90:
      // Screen (sx, sy) came from canonical (sy, 1 - sx)
      return { x: y, y: 1 - x };
    case 180:
      return { x: 1 - x, y: 1 - y };
    case 270:
      return { x: 1 - y, y: x };
    case 0:
    default:
      return { x, y };
  }
}

/**
 * Projects a canonical unrotated (0..1) point into screen viewport coordinates rotated
 * clockwise by `viewRotation`. Exact inverse of `screenToCanonicalPoint`.
 */
export function canonicalToScreenPoint(pt: NormPoint, viewRotation: number): NormPoint {
  const r = normalizeAngle(viewRotation);
  const x = Math.max(0, Math.min(1, pt.x));
  const y = Math.max(0, Math.min(1, pt.y));
  switch (r) {
    case 90:
      return { x: 1 - y, y: x };
    case 180:
      return { x: 1 - x, y: 1 - y };
    case 270:
      return { x: y, y: 1 - x };
    case 0:
    default:
      return { x, y };
  }
}

export function screenToCanonicalRect(rect: NormRect, viewRotation: number): NormRect {
  const p1 = screenToCanonicalPoint({ x: rect.x, y: rect.y }, viewRotation);
  const p2 = screenToCanonicalPoint({ x: rect.x + rect.w, y: rect.y + rect.h }, viewRotation);
  const x = Math.min(p1.x, p2.x);
  const y = Math.min(p1.y, p2.y);
  return {
    x,
    y,
    w: Math.max(0, Math.max(p1.x, p2.x) - x),
    h: Math.max(0, Math.max(p1.y, p2.y) - y),
  };
}

export function canonicalToScreenRect(rect: NormRect, viewRotation: number): NormRect {
  const p1 = canonicalToScreenPoint({ x: rect.x, y: rect.y }, viewRotation);
  const p2 = canonicalToScreenPoint({ x: rect.x + rect.w, y: rect.y + rect.h }, viewRotation);
  const x = Math.min(p1.x, p2.x);
  const y = Math.min(p1.y, p2.y);
  return {
    x,
    y,
    w: Math.max(0, Math.max(p1.x, p2.x) - x),
    h: Math.max(0, Math.max(p1.y, p2.y) - y),
  };
}

/**
 * Maps a canonical (0..1) visual point (top-left origin on the page as rendered at
 * `viewRotation === 0`, honoring intrinsic `pageRotate`) into raw PDF user-space
 * coordinates (bottom-left origin inside `cropBox`) for `pdf-lib` drawing calls.
 */
export function canonicalToPdfUserPoint(
  pt: NormPoint,
  cropBox: PdfBox,
  intrinsicRotate: number
): { x: number; y: number } {
  const r = normalizeAngle(intrinsicRotate);
  // First undo intrinsic /Rotate so (ux, uy) is normalized in raw unrotated CropBox (top-left origin)
  const rawTopLeft = screenToCanonicalPoint(pt, r);
  return {
    x: cropBox.x + rawTopLeft.x * cropBox.width,
    y: cropBox.y + (1 - rawTopLeft.y) * cropBox.height,
  };
}

export function canonicalToPdfUserRect(
  rect: NormRect,
  cropBox: PdfBox,
  intrinsicRotate: number
): PdfBox {
  const p1 = canonicalToPdfUserPoint({ x: rect.x, y: rect.y }, cropBox, intrinsicRotate);
  const p2 = canonicalToPdfUserPoint({ x: rect.x + rect.w, y: rect.y + rect.h }, cropBox, intrinsicRotate);
  const x = Math.min(p1.x, p2.x);
  const y = Math.min(p1.y, p2.y);
  return {
    x,
    y,
    width: Math.max(1, Math.max(p1.x, p2.x) - x),
    height: Math.max(1, Math.max(p1.y, p2.y) - y),
  };
}

/**
 * Merges overlapping or adjacent same-line selection rectangles from `Range.getClientRects()`
 * to eliminate dark overlapping seams on translucent SVG and exported PDF highlights.
 */
export function mergeSelectionRects(rects: NormRect[]): NormRect[] {
  const valid = rects.filter(r => r.w > 0.002 && r.h > 0.003);
  if (valid.length <= 1) return valid;

  // Transitive sort strictly by y then x so row merging never violates strict weak ordering
  const sorted = [...valid].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: NormRect[][] = [];
  for (const r of sorted) {
    const rMidY = r.y + r.h * 0.5;
    let placed = false;
    for (const row of rows) {
      const ref = row[0]!;
      const refMidY = ref.y + ref.h * 0.5;
      if (Math.abs(rMidY - refMidY) <= Math.max(ref.h, r.h) * 0.55) {
        row.push(r);
        placed = true;
        break;
      }
    }
    if (!placed) rows.push([r]);
  }
  const merged: NormRect[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    for (const r of row) {
      const prev = merged[merged.length - 1];
      if (!prev) {
        merged.push({ ...r });
        continue;
      }
      const prevMidY = prev.y + prev.h * 0.5;
      const rMidY = r.y + r.h * 0.5;
      const sameLine = Math.abs(prevMidY - rMidY) <= Math.max(prev.h, r.h) * 0.55;
      const horizontalClose = r.x <= prev.x + prev.w + 0.012 && r.x + r.w >= prev.x - 0.006;

      if (sameLine && horizontalClose) {
        const x1 = Math.min(prev.x, r.x);
        const y1 = Math.min(prev.y, r.y);
        const x2 = Math.max(prev.x + prev.w, r.x + r.w);
        const y2 = Math.max(prev.y + prev.h, r.y + r.h);
        prev.x = x1;
        prev.y = y1;
        prev.w = x2 - x1;
        prev.h = y2 - y1;
      } else {
        merged.push({ ...r });
      }
    }
  }
  return merged;
}

/**
 * Rotates a single annotation's canonical coordinates clockwise by `delta` degrees
 * when a page is permanently rotated in Organize Pages.
 */
export function rotateAnnotationCanonical(ann: PageAnnotation, delta: number): PageAnnotation {
  const r = normalizeAngle(delta);
  if (r === 0) return ann;

  switch (ann.kind) {
    case "highlight":
    case "underline":
    case "squiggly":
    case "strikethrough":
      return {
        ...ann,
        rects: ann.rects.map(rect => canonicalToScreenRect(rect, r)),
      };
    case "areaHighlight":
    case "rect":
    case "ellipse":
    case "redaction":
    case "stamp":
    case "signature":
      return {
        ...ann,
        rect: canonicalToScreenRect(ann.rect, r),
      };
    case "ink":
      return {
        ...ann,
        points: ann.points.map(pt => canonicalToScreenPoint(pt, r)),
      };
    case "line":
    case "arrow":
    case "measure":
      return {
        ...ann,
        start: canonicalToScreenPoint(ann.start, r),
        end: canonicalToScreenPoint(ann.end, r),
      };
    case "note":
    case "text": {
      const p = canonicalToScreenPoint({ x: ann.x, y: ann.y }, r);
      return { ...ann, x: p.x, y: p.y };
    }
  }
}

/**
 * Remaps all annotations after Organize Pages (reorder, delete, rotate, duplicate, insert blank)
 * so markups stay locked to their exact pages and orientations.
 */
export function remapAnnotationsAfterOrganize(
  annotations: PageAnnotation[],
  operations: PageRemapOp[]
): PageAnnotation[] {
  const out: PageAnnotation[] = [];
  const bySource = new Map<number, PageAnnotation[]>();
  for (const a of annotations) {
    const list = bySource.get(a.page);
    if (list) list.push(a);
    else bySource.set(a.page, [a]);
  }

  const seenCount = new Map<number, number>();
  const usedIds = new Set<string>();
  for (let i = 0; i < operations.length; i++) {
    const op = operations[i]!;
    if (op.sourcePage <= 0) continue; // newly inserted blank page
    const newPage = i + 1;
    const origList = bySource.get(op.sourcePage);
    if (!origList) continue;
    const dupIndex = seenCount.get(op.sourcePage) ?? 0;
    seenCount.set(op.sourcePage, dupIndex + 1);

    for (const ann of origList) {
      const rotated = rotateAnnotationCanonical(ann, op.rotateDelta);
      let nextId = dupIndex === 0 ? rotated.id : `${rotated.id}-dup${dupIndex}`;
      let bump = dupIndex + 1;
      while (usedIds.has(nextId)) {
        nextId = `${rotated.id}-dup${bump++}`;
      }
      usedIds.add(nextId);
      out.push({
        ...rotated,
        id: nextId,
        page: newPage,
      });
    }
  }
  return out;
}

export function remapBookmarksAfterOrganize(
  bookmarks: PdfBookmark[],
  operations: PageRemapOp[]
): PdfBookmark[] {
  const firstNewPage = new Map<number, number>();
  operations.forEach((op, idx) => {
    if (op.sourcePage > 0 && !firstNewPage.has(op.sourcePage)) {
      firstNewPage.set(op.sourcePage, idx + 1);
    }
  });
  return bookmarks
    .filter(b => firstNewPage.has(b.page))
    .map(b => ({ ...b, page: firstNewPage.get(b.page)! }))
    .sort((a, b) => a.page - b.page);
}

/**
 * Parses a human page range string such as `"1-3, 5, 8-10"` into sorted 1-based page indices.
 */
export function parsePageRange(input: string, maxPages: number): number[] {
  if (maxPages <= 0) return [];
  const trimmed = input.trim().toLowerCase();
  if (!trimmed || trimmed === "all") {
    return Array.from({ length: maxPages }, (_, i) => i + 1);
  }
  const normalized = trimmed.replace(/\s*[-–—]\s*/g, "-");
  const set = new Set<number>();
  for (const part of normalized.split(/[,\s;]+/)) {
    if (!part) continue;
    const rangeMatch = /^(\d+)-(\d+)$/.exec(part);
    if (rangeMatch) {
      const rawA = Number(rangeMatch[1]);
      const rawB = Number(rangeMatch[2]);
      const rawLo = Math.min(rawA, rawB);
      const rawHi = Math.max(rawA, rawB);
      if (rawHi < 1 || rawLo > maxPages) continue;
      const lo = Math.max(1, rawLo);
      const hi = Math.min(maxPages, rawHi);
      for (let p = lo; p <= hi; p++) set.add(p);
    } else if (/^\d+$/.test(part)) {
      const p = Number(part);
      if (p >= 1 && p <= maxPages) set.add(p);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

/**
 * Computes physical distance between two canonical normalized points on a PDF page
 * using a calibrated scale bar (pixels/points per physical unit).
 */
export function computeCalibratedDistance(
  start: NormPoint,
  end: NormPoint,
  pageWidthPt: number,
  pageHeightPt: number,
  unitsPerPt: number
): number {
  const dxPt = (end.x - start.x) * pageWidthPt;
  const dyPt = (end.y - start.y) * pageHeightPt;
  return Math.hypot(dxPt, dyPt) * unitsPerPt;
}
