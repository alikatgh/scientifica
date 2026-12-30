// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Client-side Binary PDF Engine (powered by pdf-lib, dynamically imported for 0 KB initial load):
// Burn visual annotations permanently into a standalone PDF, Organize Pages (rotate/reorder/delete/extract),
// and Merge multiple PDFs into a single camera-ready submission document.

import { MARKUP_COLORS, type PageAnnotation } from "./pdfAnnotations";

export interface PageOperation {
  /** 1-indexed original page number */
  sourcePage: number;
  /** Additional clockwise rotation in degrees (0, 90, 180, 270) */
  rotateDelta: number;
}

function sanitizeWinAnsi(text: string): string {
  // pdf-lib StandardFonts (Helvetica) support WinAnsi (Latin-1 + basic punctuation); replace unsupported glyphs cleanly
  return text
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[—–]/g, "-")
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "?");
}

/**
 * Permanently burns highlights, underlines, strikethroughs, freehand ink strokes, rectangles,
 * text callouts, and sticky-note badges into a valid standalone PDF binary.
 */
export async function exportAnnotatedPdf(
  sourceBytes: Uint8Array,
  annotations: PageAnnotation[]
): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const pdfDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const pages = pdfDoc.getPages();

  for (const ann of annotations) {
    const page = pages[ann.page - 1];
    if (!page) continue;
    const { width: pw, height: ph } = page.getSize();
    const [r, g, b] = MARKUP_COLORS[ann.color].rgb;
    const c = rgb(r, g, b);

    if (ann.kind === "highlight") {
      for (const box of ann.rects) {
        const x = box.x * pw;
        const w = Math.max(1, box.w * pw);
        const h = Math.max(2, box.h * ph);
        const y = ph - (box.y + box.h) * ph;
        page.drawRectangle({ x, y, width: w, height: h, color: c, opacity: 0.30 });
      }
    } else if (ann.kind === "underline") {
      for (const box of ann.rects) {
        const x1 = box.x * pw;
        const x2 = (box.x + box.w) * pw;
        const y = ph - (box.y + box.h) * ph + 1;
        page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: 1.4, color: c, opacity: 0.9 });
      }
    } else if (ann.kind === "strikethrough") {
      for (const box of ann.rects) {
        const x1 = box.x * pw;
        const x2 = (box.x + box.w) * pw;
        const y = ph - (box.y + box.h * 0.5) * ph;
        page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: 1.4, color: c, opacity: 0.9 });
      }
    } else if (ann.kind === "ink") {
      if (ann.points.length < 2) continue;
      for (let i = 1; i < ann.points.length; i++) {
        const prev = ann.points[i - 1]!;
        const curr = ann.points[i]!;
        page.drawLine({
          start: { x: prev.x * pw, y: ph - prev.y * ph },
          end: { x: curr.x * pw, y: ph - curr.y * ph },
          thickness: Math.max(1, ann.strokeWidth * 0.85),
          color: c,
          opacity: 0.9,
        });
      }
    } else if (ann.kind === "rect") {
      const x = ann.rect.x * pw;
      const w = Math.max(2, ann.rect.w * pw);
      const h = Math.max(2, ann.rect.h * ph);
      const y = ph - (ann.rect.y + ann.rect.h) * ph;
      page.drawRectangle({
        x,
        y,
        width: w,
        height: h,
        borderColor: c,
        borderWidth: Math.max(1, ann.strokeWidth * 0.85),
        color: c,
        opacity: 0.06,
        borderOpacity: 0.92,
      });
    } else if (ann.kind === "text") {
      const clean = sanitizeWinAnsi(ann.text).trim();
      if (!clean) continue;
      const size = Math.max(8, Math.min(32, ann.fontSize || 11));
      const x = ann.x * pw;
      let y = ph - ann.y * ph - size;
      for (const line of clean.split("\n")) {
        page.drawText(line, { x, y, size, font, color: c });
        y -= size * 1.25;
      }
    } else if (ann.kind === "note") {
      const x = Math.min(pw - 18, Math.max(4, ann.x * pw));
      const y = Math.min(ph - 18, Math.max(4, ph - ann.y * ph - 14));
      // Draw crisp sticky-note marker + compact text callout box next to it
      page.drawRectangle({
        x,
        y,
        width: 12,
        height: 12,
        color: c,
        opacity: 0.9,
      });
      const label = sanitizeWinAnsi(ann.text).replace(/\s+/g, " ").trim().slice(0, 120);
      if (label) {
        const boxW = Math.min(200, Math.max(70, label.length * 4.5 + 10));
        const boxX = x + 15 + boxW > pw ? Math.max(6, x - boxW - 4) : x + 15;
        page.drawRectangle({
          x: boxX,
          y: Math.max(6, y - 6),
          width: boxW,
          height: 20,
          color: rgb(0.99, 0.98, 0.94),
          borderColor: c,
          borderWidth: 0.8,
          opacity: 0.95,
        });
        page.drawText(label.slice(0, 42), {
          x: boxX + 4,
          y: Math.max(11, y),
          size: 7.5,
          font: fontBold,
          color: rgb(0.08, 0.09, 0.11),
        });
      }
    }
  }

  return await pdfDoc.save();
}

/**
 * Reorders, rotates individually, deletes, or extracts pages into a new standalone PDF.
 */
export async function organizePdfPages(
  sourceBytes: Uint8Array,
  operations: PageOperation[]
): Promise<Uint8Array> {
  if (operations.length === 0) {
    throw new Error("Cannot create an empty PDF. Keep at least one page.");
  }
  const { PDFDocument, degrees } = await import("pdf-lib");
  const srcDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const total = srcDoc.getPageCount();
  const outDoc = await PDFDocument.create();

  const indices = operations.map(op => {
    const idx = op.sourcePage - 1;
    if (idx < 0 || idx >= total) {
      throw new Error(`Invalid page number ${op.sourcePage} (document has ${total} pages).`);
    }
    return idx;
  });

  const copied = await outDoc.copyPages(srcDoc, indices);
  for (let i = 0; i < copied.length; i++) {
    const page = copied[i]!;
    const delta = ((operations[i]!.rotateDelta % 360) + 360) % 360;
    if (delta !== 0) {
      const existingAngle = page.getRotation().angle;
      page.setRotation(degrees((existingAngle + delta) % 360));
    }
    outDoc.addPage(page);
  }
  return await outDoc.save();
}

/**
 * Merges one or more PDF byte arrays sequentially into a single standalone PDF document.
 */
export async function mergePdfDocuments(pdfBuffers: Uint8Array[]): Promise<Uint8Array> {
  if (pdfBuffers.length === 0) {
    throw new Error("Provide at least one PDF document to merge.");
  }
  const { PDFDocument } = await import("pdf-lib");
  const outDoc = await PDFDocument.create();
  for (const buf of pdfBuffers) {
    const doc = await PDFDocument.load(buf, { ignoreEncryption: true });
    const indices = doc.getPageIndices();
    const copied = await outDoc.copyPages(doc, indices);
    for (const p of copied) outDoc.addPage(p);
  }
  return await outDoc.save();
}
