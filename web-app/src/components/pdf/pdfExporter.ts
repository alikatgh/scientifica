// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Full Adobe Acrobat Pro Client-Side Binary PDF Engine (lazy-loaded pdf-lib: 0 KB initial load):
// - CropBox & /Rotate-accurate annotation burning (13 annotation kinds + ISO 32000 /Text annots)
// - True forensic rasterized Redaction + Metadata/XMP stripping (Double-Blind Sanitizer)
// - Watermarks (diagonal & tiled), Headers/Footers & Bates Numbering
// - CropBox Margin Trimming, Interactive AcroForm Inspection/Filling/Flattening
// - Organize Pages (reorder, rotate, delete, duplicate, insert blank, split, merge, images-to-PDF)

import { auditDoubleBlind, auditPdfPages } from "../../engines/manuscriptEngine";
import type { LabEntry, RebuttalProject } from "../../engines/types";
import { MARKUP_COLORS, type PageAnnotation } from "./pdfAnnotations";
import {
  canonicalToPdfUserPoint,
  canonicalToPdfUserRect,
  normalizeAngle,
  parsePageRange,
  type PdfBox,
} from "./pdfGeometry";

export interface PageOperation {
  /** 1-indexed original page number, or 0 to insert a blank page */
  sourcePage: number;
  /** Additional clockwise rotation in degrees (0, 90, 180, 270) */
  rotateDelta: number;
}

export interface WatermarkOptions {
  text: string;
  opacity?: number; // 0.05..0.8
  fontSize?: number; // 18..96
  angleDeg?: number; // e.g. 45
  tiled?: boolean;
  colorRgb?: [number, number, number];
  pageRange?: string; // e.g. "all" or "1-3, 5"
}

export interface HeaderFooterBatesOptions {
  headerLeft?: string;
  headerCenter?: string;
  headerRight?: string;
  footerLeft?: string;
  footerCenter?: string;
  footerRight?: string;
  batesPrefix?: string;
  batesStart?: number;
  batesDigits?: number;
  batesSuffix?: string;
  batesPosition?: "footerRight" | "footerLeft" | "headerRight" | "headerLeft";
  fontSize?: number;
  skipFirstPage?: boolean;
  documentTitle?: string;
  pageRange?: string;
}

export interface CropMarginsPct {
  top: number; // 0..35 (%)
  right: number;
  bottom: number;
  left: number;
  pageRange?: string;
}

export interface PdfMetadataFields {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
}

export interface AcroFormFieldInfo {
  name: string;
  type: "text" | "checkbox" | "dropdown" | "radio" | "unknown";
  value: string | boolean;
  options?: string[];
  readOnly: boolean;
}

function sanitizeWinAnsi(text: string): string {
  return text
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[—–]/g, "-")
    .replace(/…/g, "...")
    .replace(/µ|μ/g, "u")
    .replace(/±/g, "+/-")
    .replace(/≤/g, "<=")
    .replace(/≥/g, ">=")
    .replace(/≈/g, "~=")
    .replace(/×/g, "x")
    .replace(/°/g, " deg")
    .replace(/α/g, "alpha")
    .replace(/β/g, "beta")
    .replace(/γ/g, "gamma")
    .replace(/δ/g, "delta")
    .replace(/σ/g, "sigma")
    .replace(/χ/g, "chi")
    .replace(/²/g, "^2")
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "?");
}

function wrapLines(text: string, maxChars: number, maxLines = 6): string[] {
  const words = sanitizeWinAnsi(text).replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if ((cur + " " + w).length <= maxChars) {
      cur += " " + w;
    } else {
      lines.push(cur);
      cur = w;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

function getEffectiveCropBox(page: { getCropBox: () => PdfBox; getMediaBox: () => PdfBox }): PdfBox {
  try {
    const cb = page.getCropBox();
    if (cb && cb.width > 0 && cb.height > 0) return cb;
  } catch {
    // fallback
  }
  return page.getMediaBox();
}

function dataUrlToBytes(dataUrl: string): Uint8Array | null {
  const comma = dataUrl.indexOf(",");
  if (comma === -1) return null;
  const b64 = dataUrl.slice(comma + 1);
  if (typeof atob === "function") {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  // Node / Vitest fallback
  return Uint8Array.from(Buffer.from(b64, "base64"));
}

async function loadMutablePdf(sourceBytes: Uint8Array) {
  const pdfLib = await import("pdf-lib");
  const pdfDoc = await pdfLib.PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  if (pdfDoc.isEncrypted) {
    throw new Error(
      "This PDF is encrypted/password-protected. Decrypt it (e.g. via Print → Save as PDF) before modifying, annotating, or sanitizing."
    );
  }
  return { pdfLib, pdfDoc };
}

function stripAllMetadataDeep(
  pdfDoc: Awaited<ReturnType<typeof import("pdf-lib")["PDFDocument"]["load"]>>,
  pdfLib: typeof import("pdf-lib")
): void {
  const { PDFName, PDFRef } = pdfLib;
  pdfDoc.setTitle("");
  pdfDoc.setAuthor("");
  pdfDoc.setSubject("");
  pdfDoc.setKeywords([]);
  pdfDoc.setCreator("");
  pdfDoc.setProducer("");

  try {
    const metaVal = pdfDoc.catalog.get(PDFName.of("Metadata"));
    pdfDoc.catalog.delete(PDFName.of("Metadata"));
    if (metaVal instanceof PDFRef) pdfDoc.context.delete(metaVal);
  } catch {
    // ignore
  }
  try {
    pdfDoc.catalog.delete(PDFName.of("OpenAction"));
    pdfDoc.catalog.delete(PDFName.of("AA"));
  } catch {
    // ignore
  }
  try {
    const infoRef = pdfDoc.context.trailerInfo.Info;
    if (infoRef instanceof PDFRef) {
      pdfDoc.context.delete(infoRef);
    }
    delete pdfDoc.context.trailerInfo.Info;
  } catch {
    // ignore
  }
  for (const page of pdfDoc.getPages()) {
    try {
      const pMeta = page.node.get(PDFName.of("Metadata"));
      page.node.delete(PDFName.of("Metadata"));
      if (pMeta instanceof PDFRef) pdfDoc.context.delete(pMeta);
      page.node.delete(PDFName.of("AA"));
    } catch {
      // ignore
    }
  }
}

/**
 * Permanently burns all 13 Acrobat/Scientific annotation kinds into a standalone PDF binary,
 * accurately respecting every page's CropBox origin and intrinsic /Rotate angle, AND attaches
 * standard ISO 32000 /Annot /Subtype /Text comment popups for sticky notes.
 */
export async function exportAnnotatedPdf(
  sourceBytes: Uint8Array,
  annotations: PageAnnotation[]
): Promise<Uint8Array> {
  const { pdfLib, pdfDoc } = await loadMutablePdf(sourceBytes);
  const { PDFName, PDFString, StandardFonts, degrees, rgb } = pdfLib;
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const pages = pdfDoc.getPages();

  for (const ann of annotations) {
    const page = pages[ann.page - 1];
    if (!page) continue;
    const cropBox = getEffectiveCropBox(page);
    const intrinsicRotate = page.getRotation().angle;
    const [r, g, b] = MARKUP_COLORS[ann.color].rgb;
    const c = rgb(r, g, b);

    if (ann.kind === "highlight") {
      for (const box of ann.rects) {
        const u = canonicalToPdfUserRect(box, cropBox, intrinsicRotate);
        page.drawRectangle({ x: u.x, y: u.y, width: u.width, height: u.height, color: c, opacity: 0.30 });
      }
    } else if (ann.kind === "areaHighlight") {
      const u = canonicalToPdfUserRect(ann.rect, cropBox, intrinsicRotate);
      page.drawRectangle({ x: u.x, y: u.y, width: u.width, height: u.height, color: c, opacity: 0.28 });
    } else if (ann.kind === "underline" || ann.kind === "squiggly") {
      for (const box of ann.rects) {
        const p1 = canonicalToPdfUserPoint({ x: box.x, y: box.y + box.h }, cropBox, intrinsicRotate);
        const p2 = canonicalToPdfUserPoint({ x: box.x + box.w, y: box.y + box.h }, cropBox, intrinsicRotate);
        page.drawLine({
          start: p1,
          end: p2,
          thickness: ann.kind === "squiggly" ? 1.6 : 1.3,
          color: c,
          opacity: 0.92,
          dashArray: ann.kind === "squiggly" ? [2, 2] : undefined,
        });
      }
    } else if (ann.kind === "strikethrough") {
      for (const box of ann.rects) {
        const p1 = canonicalToPdfUserPoint({ x: box.x, y: box.y + box.h * 0.5 }, cropBox, intrinsicRotate);
        const p2 = canonicalToPdfUserPoint({ x: box.x + box.w, y: box.y + box.h * 0.5 }, cropBox, intrinsicRotate);
        page.drawLine({ start: p1, end: p2, thickness: 1.4, color: c, opacity: 0.92 });
      }
    } else if (ann.kind === "ink") {
      if (ann.points.length < 2) continue;
      for (let i = 1; i < ann.points.length; i++) {
        const p1 = canonicalToPdfUserPoint(ann.points[i - 1]!, cropBox, intrinsicRotate);
        const p2 = canonicalToPdfUserPoint(ann.points[i]!, cropBox, intrinsicRotate);
        page.drawLine({
          start: p1,
          end: p2,
          thickness: Math.max(1, ann.strokeWidth * 0.85),
          color: c,
          opacity: 0.92,
        });
      }
    } else if (ann.kind === "line" || ann.kind === "arrow") {
      const p1 = canonicalToPdfUserPoint(ann.start, cropBox, intrinsicRotate);
      const p2 = canonicalToPdfUserPoint(ann.end, cropBox, intrinsicRotate);
      const thick = Math.max(1, ann.strokeWidth * 0.85);
      page.drawLine({ start: p1, end: p2, thickness: thick, color: c, opacity: 0.95 });
      if (ann.kind === "arrow") {
        const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
        const headLen = 8 + thick * 1.5;
        const left = {
          x: p2.x - headLen * Math.cos(angle - Math.PI / 6),
          y: p2.y - headLen * Math.sin(angle - Math.PI / 6),
        };
        const right = {
          x: p2.x - headLen * Math.cos(angle + Math.PI / 6),
          y: p2.y - headLen * Math.sin(angle + Math.PI / 6),
        };
        page.drawLine({ start: p2, end: left, thickness: thick, color: c, opacity: 0.95 });
        page.drawLine({ start: p2, end: right, thickness: thick, color: c, opacity: 0.95 });
      }
    } else if (ann.kind === "rect") {
      const u = canonicalToPdfUserRect(ann.rect, cropBox, intrinsicRotate);
      page.drawRectangle({
        x: u.x,
        y: u.y,
        width: u.width,
        height: u.height,
        borderColor: c,
        borderWidth: Math.max(1, ann.strokeWidth * 0.85),
        color: c,
        opacity: 0.07,
        borderOpacity: 0.92,
      });
    } else if (ann.kind === "ellipse") {
      const u = canonicalToPdfUserRect(ann.rect, cropBox, intrinsicRotate);
      page.drawEllipse({
        x: u.x + u.width / 2,
        y: u.y + u.height / 2,
        xScale: Math.max(2, u.width / 2),
        yScale: Math.max(2, u.height / 2),
        borderColor: c,
        borderWidth: Math.max(1, ann.strokeWidth * 0.85),
        color: c,
        opacity: 0.07,
        borderOpacity: 0.92,
      });
    } else if (ann.kind === "redaction") {
      const u = canonicalToPdfUserRect(ann.rect, cropBox, intrinsicRotate);
      page.drawRectangle({
        x: u.x,
        y: u.y,
        width: u.width,
        height: u.height,
        color: rgb(0.04, 0.04, 0.05),
        opacity: 1,
      });
      if (ann.overlayText) {
        const label = sanitizeWinAnsi(ann.overlayText).slice(0, 32);
        const sz = Math.max(6, Math.min(11, u.height * 0.55));
        page.drawText(label, {
          x: u.x + 3,
          y: u.y + Math.max(2, (u.height - sz) / 2),
          size: sz,
          font: fontBold,
          color: rgb(1, 1, 1),
          rotate: degrees(intrinsicRotate),
        });
      }
    } else if (ann.kind === "stamp") {
      const u = canonicalToPdfUserRect(ann.rect, cropBox, intrinsicRotate);
      page.drawRectangle({
        x: u.x,
        y: u.y,
        width: u.width,
        height: u.height,
        borderColor: c,
        borderWidth: 2,
        color: c,
        opacity: 0.08,
        borderOpacity: 0.92,
      });
      const mainLabel = sanitizeWinAnsi(ann.label).toUpperCase().slice(0, 28);
      const sz = Math.max(8, Math.min(16, u.height * 0.42));
      page.drawText(mainLabel, {
        x: u.x + 6,
        y: u.y + u.height * 0.45,
        size: sz,
        font: fontBold,
        color: c,
        rotate: degrees(intrinsicRotate),
      });
      if (ann.sublabel) {
        page.drawText(sanitizeWinAnsi(ann.sublabel).slice(0, 36), {
          x: u.x + 6,
          y: u.y + Math.max(3, u.height * 0.16),
          size: Math.max(6.5, sz * 0.55),
          font,
          color: c,
          rotate: degrees(intrinsicRotate),
        });
      }
    } else if (ann.kind === "signature") {
      const u = canonicalToPdfUserRect(ann.rect, cropBox, intrinsicRotate);
      const imgBytes = dataUrlToBytes(ann.dataUrl);
      if (imgBytes && imgBytes.length > 16) {
        try {
          const isPng = imgBytes[0] === 0x89 && imgBytes[1] === 0x50;
          const img = isPng ? await pdfDoc.embedPng(imgBytes) : await pdfDoc.embedJpg(imgBytes);
          const rot = normalizeAngle(intrinsicRotate);
          // Preserve image aspect ratio (object-contain) inside the target box
          const boxW = rot === 90 || rot === 270 ? u.height : u.width;
          const boxH = rot === 90 || rot === 270 ? u.width : u.height;
          const imgScale = Math.min(boxW / Math.max(1, img.width), boxH / Math.max(1, img.height));
          const drawW = img.width * imgScale;
          const drawH = img.height * imgScale;
          const offX = (boxW - drawW) / 2;
          const offY = (boxH - drawH) / 2;
          const imgOpts =
            rot === 90
              ? { x: u.x + u.width - offY, y: u.y + offX, width: drawW, height: drawH, rotate: degrees(90) }
              : rot === 180
                ? { x: u.x + u.width - offX, y: u.y + u.height - offY, width: drawW, height: drawH, rotate: degrees(180) }
                : rot === 270
                  ? { x: u.x + offY, y: u.y + u.height - offX, width: drawW, height: drawH, rotate: degrees(270) }
                  : { x: u.x + offX, y: u.y + offY, width: drawW, height: drawH };
          page.drawImage(img, imgOpts);
        } catch {
          // fallback text signature if malformed image
          page.drawText(sanitizeWinAnsi(ann.signerName || "Signed"), {
            x: u.x + 4,
            y: u.y + u.height * 0.4,
            size: 12,
            font: fontBold,
            color: c,
          });
        }
      }
    } else if (ann.kind === "measure") {
      const p1 = canonicalToPdfUserPoint(ann.start, cropBox, intrinsicRotate);
      const p2 = canonicalToPdfUserPoint(ann.end, cropBox, intrinsicRotate);
      page.drawLine({ start: p1, end: p2, thickness: 1.5, color: c, opacity: 0.95 });
      const midX = (p1.x + p2.x) / 2;
      const midY = (p1.y + p2.y) / 2;
      const lbl = sanitizeWinAnsi(ann.label);
      const boxW = Math.max(38, lbl.length * 4.8 + 8);
      page.drawRectangle({
        x: midX - boxW / 2,
        y: midY + 3,
        width: boxW,
        height: 13,
        color: rgb(0.99, 0.99, 0.97),
        borderColor: c,
        borderWidth: 0.8,
        opacity: 0.95,
      });
      page.drawText(lbl, {
        x: midX - boxW / 2 + 4,
        y: midY + 6.5,
        size: 7.5,
        font: fontBold,
        color: c,
      });
    } else if (ann.kind === "text") {
      const clean = sanitizeWinAnsi(ann.text).trim();
      if (!clean) continue;
      const pt = canonicalToPdfUserPoint({ x: ann.x, y: ann.y }, cropBox, intrinsicRotate);
      const size = Math.max(8, Math.min(32, ann.fontSize || 11));
      const rot = normalizeAngle(intrinsicRotate);
      // Visual "down" vector in raw PDF user space for each intrinsic /Rotate angle
      const downDx = rot === 90 ? 1 : rot === 270 ? -1 : 0;
      const downDy = rot === 0 ? -1 : rot === 180 ? 1 : 0;
      const step = size * 1.25;
      let curX = pt.x + downDx * size;
      let curY = pt.y + downDy * size;
      for (const line of clean.split("\n")) {
        page.drawText(line, {
          x: curX,
          y: curY,
          size,
          font,
          color: c,
          rotate: degrees(rot),
        });
        curX += downDx * step;
        curY += downDy * step;
      }
    } else if (ann.kind === "note") {
      const pt = canonicalToPdfUserPoint({ x: ann.x, y: ann.y }, cropBox, intrinsicRotate);
      const x = Math.min(cropBox.x + cropBox.width - 18, Math.max(cropBox.x + 4, pt.x - 6));
      const y = Math.min(cropBox.y + cropBox.height - 18, Math.max(cropBox.y + 4, pt.y - 6));

      // 1. Visual sticky-note marker + multi-line wrapped callout (no silent 42-char truncation!)
      page.drawRectangle({ x, y, width: 12, height: 12, color: c, opacity: 0.92 });
      const lines = wrapLines(ann.text, 44, 6);
      if (lines.length > 0) {
        const lineH = 9.5;
        const boxH = lines.length * lineH + 8;
        const maxLen = Math.max(...lines.map(l => l.length));
        const boxW = Math.min(220, Math.max(84, maxLen * 4.4 + 12));
        const boxX = x + 15 + boxW > cropBox.x + cropBox.width ? Math.max(cropBox.x + 6, x - boxW - 4) : x + 15;
        const boxY = Math.max(cropBox.y + 6, y - boxH + 12);
        page.drawRectangle({
          x: boxX,
          y: boxY,
          width: boxW,
          height: boxH,
          color: rgb(0.99, 0.98, 0.94),
          borderColor: c,
          borderWidth: 0.85,
          opacity: 0.96,
        });
        lines.forEach((line, li) => {
          page.drawText(line, {
            x: boxX + 5,
            y: boxY + boxH - 10 - li * lineH,
            size: 7.5,
            font: li === 0 ? fontBold : font,
            color: rgb(0.08, 0.09, 0.11),
          });
        });
      }

      // 2. Also attach a real ISO 32000 /Annot /Subtype /Text comment so Acrobat's Comments panel reads it natively!
      try {
        const annotRef = pdfDoc.context.register(
          pdfDoc.context.obj({
            Type: PDFName.of("Annot"),
            Subtype: PDFName.of("Text"),
            Rect: [x, y, x + 14, y + 14],
            Contents: PDFString.of(sanitizeWinAnsi(ann.text)),
            T: PDFString.of(sanitizeWinAnsi(ann.author || "Scientifica")),
            C: [r, g, b],
            Name: PDFName.of("Comment"),
          })
        );
        page.node.addAnnot(annotRef);
      } catch {
        // non-fatal if PDF has unusual Annots structure
      }
    }
  }

  return await pdfDoc.save();
}

/**
 * True Irreversible Forensic Redaction:
 * Replaces redacted pages with flattened raster PNG images (where redaction boxes have already
 * been painted opaque black over the canvas so ZERO underlying text/glyph operators survive!)
 * AND strips all Info & XMP metadata from the resulting PDF.
 */
export async function applyForensicRedactionsToPdf(
  sourceBytes: Uint8Array,
  rasterizedPages: Map<number, Uint8Array>,
  stripMetadata = true
): Promise<Uint8Array> {
  const { pdfLib, pdfDoc: srcDoc } = await loadMutablePdf(sourceBytes);
  const { PDFDocument } = pdfLib;
  const outDoc = await PDFDocument.create();
  const total = srcDoc.getPageCount();

  for (let p = 1; p <= total; p++) {
    const rasterPng = rasterizedPages.get(p);
    if (rasterPng) {
      const origPage = srcDoc.getPage(p - 1);
      const cb = getEffectiveCropBox(origPage);
      const rot = origPage.getRotation().angle;
      const sideways = rot % 180 !== 0;
      const targetW = sideways ? cb.height : cb.width;
      const targetH = sideways ? cb.width : cb.height;
      const newPage = outDoc.addPage([targetW, targetH]);
      const embedded = await outDoc.embedPng(rasterPng);
      newPage.drawImage(embedded, { x: 0, y: 0, width: targetW, height: targetH });
    } else {
      const [copied] = await outDoc.copyPages(srcDoc, [p - 1]);
      if (copied) outDoc.addPage(copied);
    }
  }

  if (stripMetadata) {
    stripAllMetadataDeep(outDoc, pdfLib);
  }
  return await outDoc.save();
}

/**
 * Applies a centered diagonal or tiled text watermark across chosen pages.
 */
export async function applyWatermarkToPdf(
  sourceBytes: Uint8Array,
  opts: WatermarkOptions
): Promise<Uint8Array> {
  const text = sanitizeWinAnsi(opts.text).replace(/[\r\n]+/g, " ").trim();
  if (!text) throw new Error("Watermark text cannot be empty.");
  const { pdfLib, pdfDoc } = await loadMutablePdf(sourceBytes);
  const { StandardFonts, degrees, rgb } = pdfLib;
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const pages = pdfDoc.getPages();
  const targetPages = new Set(parsePageRange(opts.pageRange || "all", pages.length));
  const opacity = Math.max(0.05, Math.min(0.8, opts.opacity ?? 0.16));
  const fontSize = Math.max(14, Math.min(96, opts.fontSize ?? 48));
  const angle = opts.angleDeg ?? 45;
  const [r, g, b] = opts.colorRgb ?? [0.45, 0.12, 0.12];
  const color = rgb(r, g, b);

  pages.forEach((page, idx) => {
    if (!targetPages.has(idx + 1)) return;
    const cb = getEffectiveCropBox(page);
    const pageRot = normalizeAngle(page.getRotation().angle);
    const drawAngle = (angle + pageRot) % 360;
    const textW = fontBold.widthOfTextAtSize(text, fontSize);
    if (opts.tiled) {
      const stepX = Math.max(180, textW * 1.35);
      const stepY = Math.max(150, fontSize * 3.5);
      for (let x = cb.x + 20; x < cb.x + cb.width; x += stepX) {
        for (let y = cb.y + 40; y < cb.y + cb.height; y += stepY) {
          page.drawText(text, { x, y, size: fontSize * 0.65, font: fontBold, color, opacity, rotate: degrees(drawAngle) });
        }
      }
    } else {
      const cx = cb.x + cb.width / 2;
      const cy = cb.y + cb.height / 2;
      const rad = (drawAngle * Math.PI) / 180;
      page.drawText(text, {
        x: cx - (textW / 2) * Math.cos(rad),
        y: cy - (textW / 2) * Math.sin(rad),
        size: fontSize,
        font: fontBold,
        color,
        opacity,
        rotate: degrees(drawAngle),
      });
    }
  });

  return await pdfDoc.save();
}

/**
 * Stamps Headers, Footers, and/or sequential Bates Numbers (`STUDY-0001`) onto selected pages.
 */
export async function applyHeaderFooterAndBates(
  sourceBytes: Uint8Array,
  opts: HeaderFooterBatesOptions
): Promise<Uint8Array> {
  const { pdfLib, pdfDoc } = await loadMutablePdf(sourceBytes);
  const { StandardFonts, degrees, rgb } = pdfLib;
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const pages = pdfDoc.getPages();
  const total = pages.length;
  const targetPages = new Set(parsePageRange(opts.pageRange || "all", total));
  const fontSize = Math.max(7, Math.min(18, opts.fontSize ?? 9));
  const today = new Date().toISOString().slice(0, 10);
  const color = rgb(0.22, 0.25, 0.30);

  let batesCounter = opts.batesStart ?? 1;
  const batesDigits = Math.max(1, Math.min(10, opts.batesDigits ?? 4));
  const hasBates = Boolean((opts.batesPrefix ?? "").trim() || (opts.batesSuffix ?? "").trim() || opts.batesStart !== undefined);

  const expand = (tpl: string | undefined, pageNum: number): string => {
    if (!tpl) return "";
    return sanitizeWinAnsi(
      tpl
        .replace(/\{page\}/gi, String(pageNum))
        .replace(/\{total\}/gi, String(total))
        .replace(/\{date\}/gi, today)
        .replace(/\{title\}/gi, opts.documentTitle || "")
    )
      .replace(/[\r\n]+/g, " ")
      .trim();
  };

  pages.forEach((page, idx) => {
    const pageNum = idx + 1;
    if (!targetPages.has(pageNum)) return;
    if (opts.skipFirstPage && pageNum === 1) return;

    const cb = getEffectiveCropBox(page);
    const pageRot = normalizeAngle(page.getRotation().angle);
    const visW = pageRot % 180 !== 0 ? cb.height : cb.width;
    const visH = pageRot % 180 !== 0 ? cb.width : cb.height;
    const marginX = 32;
    const headerNormY = Math.max(0.015, 22 / Math.max(1, visH));
    const footerNormY = Math.min(0.985, 1 - 14 / Math.max(1, visH));

    const batesStr = hasBates
      ? sanitizeWinAnsi(
          `${opts.batesPrefix ?? ""}${String(batesCounter++).padStart(batesDigits, "0")}${opts.batesSuffix ?? ""}`
        )
          .replace(/[\r\n]+/g, " ")
          .trim()
      : "";

    let hL = expand(opts.headerLeft, pageNum);
    const hC = expand(opts.headerCenter, pageNum);
    let hR = expand(opts.headerRight, pageNum);
    let fL = expand(opts.footerLeft, pageNum);
    const fC = expand(opts.footerCenter, pageNum);
    let fR = expand(opts.footerRight, pageNum);

    if (batesStr) {
      const pos = opts.batesPosition ?? "footerRight";
      if (pos === "footerRight") fR = fR ? `${fR}  ${batesStr}` : batesStr;
      else if (pos === "footerLeft") fL = fL ? `${batesStr}  ${fL}` : batesStr;
      else if (pos === "headerRight") hR = hR ? `${hR}  ${batesStr}` : batesStr;
      else if (pos === "headerLeft") hL = hL ? `${batesStr}  ${hL}` : batesStr;
    }

    const drawAligned = (txt: string, normY: number, align: "left" | "center" | "right") => {
      if (!txt) return;
      const w = font.widthOfTextAtSize(txt, fontSize);
      const visX =
        align === "left"
          ? marginX
          : align === "center"
            ? (visW - w) / 2
            : visW - marginX - w;
      const pt = canonicalToPdfUserPoint({ x: Math.max(0, Math.min(1, visX / Math.max(1, visW))), y: normY }, cb, pageRot);
      page.drawText(txt, { x: pt.x, y: pt.y, size: fontSize, font, color, rotate: degrees(pageRot) });
    };

    drawAligned(hL, headerNormY, "left");
    drawAligned(hC, headerNormY, "center");
    drawAligned(hR, headerNormY, "right");
    drawAligned(fL, footerNormY, "left");
    drawAligned(fC, footerNormY, "center");
    drawAligned(fR, footerNormY, "right");
  });

  return await pdfDoc.save();
}

/**
 * Crops PDF page margins cleanly via standard PDF /CropBox adjustment.
 */
export async function cropPdfPages(
  sourceBytes: Uint8Array,
  margins: CropMarginsPct
): Promise<Uint8Array> {
  const { pdfDoc } = await loadMutablePdf(sourceBytes);
  const pages = pdfDoc.getPages();
  const targetPages = new Set(parsePageRange(margins.pageRange || "all", pages.length));

  const clampPct = (v: number) => Math.max(0, Math.min(35, v)) / 100;
  const topF = clampPct(margins.top);
  const bottomF = clampPct(margins.bottom);
  const leftF = clampPct(margins.left);
  const rightF = clampPct(margins.right);

  pages.forEach((page, idx) => {
    if (!targetPages.has(idx + 1)) return;
    const cb = getEffectiveCropBox(page);
    // Permute visual (top, bottom, left, right) margins into raw PDF user-space box for /Rotate 90/180/270
    const rot = normalizeAngle(page.getRotation().angle);
    let uLeft = leftF, uRight = rightF, uBottom = bottomF, uTop = topF;
    if (rot === 90) {
      uLeft = topF; uRight = bottomF; uBottom = leftF; uTop = rightF;
    } else if (rot === 180) {
      uLeft = rightF; uRight = leftF; uBottom = topF; uTop = bottomF;
    } else if (rot === 270) {
      uLeft = bottomF; uRight = topF; uBottom = rightF; uTop = leftF;
    }
    const minW = Math.min(72, cb.width);
    const minH = Math.min(72, cb.height);
    const newW = Math.max(minW, cb.width * (1 - uLeft - uRight));
    const newH = Math.max(minH, cb.height * (1 - uTop - uBottom));
    const newX = Math.min(cb.x + cb.width - newW, cb.x + cb.width * uLeft);
    const newY = Math.min(cb.y + cb.height - newH, cb.y + cb.height * uBottom);
    page.setCropBox(newX, newY, newW, newH);
  });

  return await pdfDoc.save();
}

/**
 * Reads PDF Info metadata fields directly via pdf-lib.
 */
export async function readPdfMetadata(sourceBytes: Uint8Array): Promise<PdfMetadataFields> {
  const { PDFDocument } = await import("pdf-lib");
  const pdfDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  return {
    title: pdfDoc.getTitle() ?? "",
    author: pdfDoc.getAuthor() ?? "",
    subject: pdfDoc.getSubject() ?? "",
    keywords: pdfDoc.getKeywords() ?? "",
    creator: pdfDoc.getCreator() ?? "",
    producer: pdfDoc.getProducer() ?? "",
  };
}

/**
 * Updates PDF Info metadata or performs 1-click Double-Blind Metadata Sanitization
 * (strips Info dictionary + indirect XMP XML stream + JavaScript/AA catalog actions).
 */
export async function updatePdfMetadata(
  sourceBytes: Uint8Array,
  fields: PdfMetadataFields,
  sanitizeForDoubleBlind = false
): Promise<Uint8Array> {
  const { pdfLib, pdfDoc } = await loadMutablePdf(sourceBytes);

  if (sanitizeForDoubleBlind) {
    stripAllMetadataDeep(pdfDoc, pdfLib);
  } else {
    pdfDoc.setTitle(fields.title);
    pdfDoc.setAuthor(fields.author);
    pdfDoc.setSubject(fields.subject);
    pdfDoc.setKeywords(
      fields.keywords
        .split(",")
        .map(s => s.trim())
        .filter(Boolean)
    );
    pdfDoc.setCreator(fields.creator);
    pdfDoc.setProducer(fields.producer);
  }

  return await pdfDoc.save();
}

/**
 * Inspects embedded AcroForm fields (Text, CheckBox, Dropdown, RadioGroup) inside a PDF.
 */
export async function inspectAcroFormFields(sourceBytes: Uint8Array): Promise<AcroFormFieldInfo[]> {
  const { PDFCheckBox, PDFDocument, PDFDropdown, PDFRadioGroup, PDFTextField } = await import("pdf-lib");
  const pdfDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  let form;
  try {
    form = pdfDoc.getForm();
  } catch {
    return [];
  }
  const fields = form.getFields();
  return fields.map(f => {
    const name = f.getName();
    const readOnly = f.isReadOnly();
    if (f instanceof PDFTextField) {
      return { name, type: "text", value: f.getText() ?? "", readOnly };
    }
    if (f instanceof PDFCheckBox) {
      return { name, type: "checkbox", value: f.isChecked(), readOnly };
    }
    if (f instanceof PDFDropdown) {
      const selected = f.getSelected();
      return { name, type: "dropdown", value: selected[0] ?? "", options: f.getOptions(), readOnly };
    }
    if (f instanceof PDFRadioGroup) {
      return { name, type: "radio", value: f.getSelected() ?? "", options: f.getOptions(), readOnly };
    }
    return { name, type: "unknown", value: "", readOnly };
  });
}

/**
 * Fills embedded AcroForm fields and optionally flattens them into static PDF content.
 */
export async function fillAcroFormPdf(
  sourceBytes: Uint8Array,
  values: Record<string, string | boolean>,
  flatten = false
): Promise<Uint8Array> {
  const { pdfLib, pdfDoc } = await loadMutablePdf(sourceBytes);
  const { PDFCheckBox, PDFDropdown, PDFRadioGroup, PDFTextField } = pdfLib;
  const form = pdfDoc.getForm();

  for (const field of form.getFields()) {
    const name = field.getName();
    if (!(name in values) || field.isReadOnly()) continue;
    const val = values[name];
    try {
      if (field instanceof PDFTextField && typeof val === "string") {
        field.setText(sanitizeWinAnsi(val));
      } else if (field instanceof PDFCheckBox && typeof val === "boolean") {
        if (val) field.check();
        else field.uncheck();
      } else if (field instanceof PDFDropdown && typeof val === "string") {
        if (val) field.select(val);
        else field.clear();
      } else if (field instanceof PDFRadioGroup && typeof val === "string") {
        if (val) field.select(val);
        else field.clear();
      }
    } catch {
      // ignore invalid option assignment cleanly
    }
  }

  if (flatten) {
    form.flatten();
  }
  return await pdfDoc.save();
}

/**
 * Reorders, rotates individually, deletes, duplicates, inserts blank pages (`sourcePage === 0`),
 * or extracts pages into a new standalone PDF.
 */
export async function organizePdfPages(
  sourceBytes: Uint8Array,
  operations: PageOperation[]
): Promise<Uint8Array> {
  if (operations.length === 0) {
    throw new Error("Cannot create an empty PDF. Keep at least one page.");
  }
  const { pdfLib, pdfDoc: srcDoc } = await loadMutablePdf(sourceBytes);
  const { PDFDocument, degrees } = pdfLib;
  const total = srcDoc.getPageCount();
  const outDoc = await PDFDocument.create();

  // Reference page dimensions for newly inserted blank pages
  const refSize = total > 0 ? srcDoc.getPage(0).getSize() : { width: 612, height: 792 };

  for (const op of operations) {
    if (op.sourcePage === 0) {
      const blank = outDoc.addPage([refSize.width, refSize.height]);
      const delta = ((op.rotateDelta % 360) + 360) % 360;
      if (delta !== 0) blank.setRotation(degrees(delta));
      continue;
    }
    const idx = op.sourcePage - 1;
    if (idx < 0 || idx >= total) {
      throw new Error(`Invalid page number ${op.sourcePage} (document has ${total} pages).`);
    }
    const [copied] = await outDoc.copyPages(srcDoc, [idx]);
    if (!copied) continue;
    const delta = ((op.rotateDelta % 360) + 360) % 360;
    if (delta !== 0) {
      const existingAngle = copied.getRotation().angle;
      copied.setRotation(degrees((existingAngle + delta) % 360));
    }
    outDoc.addPage(copied);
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
    const { pdfDoc: doc } = await loadMutablePdf(buf);
    const indices = doc.getPageIndices();
    const copied = await outDoc.copyPages(doc, indices);
    for (const p of copied) outDoc.addPage(p);
  }
  return await outDoc.save();
}

/**
 * Creates a clean multi-page PDF from one or more local PNG/JPEG image buffers
 * (ideal for converting microscope images, whiteboard photos, or scanned lab notebook sheets).
 */
export async function createPdfFromImages(
  images: Array<{ bytes: Uint8Array; mime: string }>
): Promise<Uint8Array> {
  if (images.length === 0) throw new Error("Provide at least one PNG or JPEG image.");
  const { PDFDocument } = await import("pdf-lib");
  const outDoc = await PDFDocument.create();

  for (const item of images) {
    const isPng = item.mime.includes("png") || (item.bytes[0] === 0x89 && item.bytes[1] === 0x50);
    const embedded = isPng ? await outDoc.embedPng(item.bytes) : await outDoc.embedJpg(item.bytes);
    const pageW = 612;
    const pageH = 792;
    const margin = 36;
    const availW = pageW - margin * 2;
    const availH = pageH - margin * 2;
    const scale = Math.min(availW / embedded.width, availH / embedded.height, 1);
    const drawW = embedded.width * scale;
    const drawH = embedded.height * scale;
    const page = outDoc.addPage([pageW, pageH]);
    page.drawImage(embedded, {
      x: (pageW - drawW) / 2,
      y: (pageH - drawH) / 2,
      width: drawW,
      height: drawH,
    });
  }
  return await outDoc.save();
}

export interface PdfOutlineItemSpec {
  title: string;
  page: number; // 1-indexed
}

export interface PdfOptimizeResult {
  bytes: Uint8Array;
  originalBytes: number;
  optimizedBytes: number;
  savedPercent: number;
}

export type PreflightProfile = "ieee" | "nih" | "nature" | "blind" | "general";

export interface PdfPreflightCheck {
  code: string;
  title: string;
  severity: "pass" | "warn" | "fail";
  detail: string;
}

export interface PdfPreflightReport {
  profile: PreflightProfile;
  passed: boolean;
  failCount: number;
  warnCount: number;
  pageCount: number;
  fileBytes: number;
  checks: PdfPreflightCheck[];
}

/**
 * Embeds structured bookmarks directly into the PDF's standard ISO 32000 §12.3.3 `/Outlines` TOC tree
 * so Adobe Reader, macOS Preview, Chrome, and Zotero display clickable TOC bookmarks offline.
 */
export async function embedOutlinesIntoPdf(
  sourceBytes: Uint8Array,
  entries: PdfOutlineItemSpec[]
): Promise<Uint8Array> {
  if (entries.length === 0) {
    throw new Error("Add at least one bookmark before saving PDF /Outlines.");
  }
  const { pdfLib, pdfDoc } = await loadMutablePdf(sourceBytes);
  const { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber } = pdfLib;
  const pages = pdfDoc.getPages();
  if (pages.length === 0) throw new Error("PDF has zero pages.");

  const ctx = pdfDoc.context;
  const outlinesRef = ctx.nextRef();
  const itemRefs = entries.map(() => ctx.nextRef());

  entries.forEach((entry, idx) => {
    const pIdx = Math.max(0, Math.min(pages.length - 1, entry.page - 1));
    const pageRef = pages[pIdx]!.ref;
    const dest = PDFArray.withContext(ctx);
    dest.push(pageRef);
    dest.push(PDFName.of("Fit"));

    const itemDict = PDFDict.withContext(ctx);
    itemDict.set(PDFName.of("Title"), PDFHexString.fromText(entry.title));
    itemDict.set(PDFName.of("Parent"), outlinesRef);
    itemDict.set(PDFName.of("Dest"), dest);
    if (idx > 0) itemDict.set(PDFName.of("Prev"), itemRefs[idx - 1]!);
    if (idx + 1 < entries.length) itemDict.set(PDFName.of("Next"), itemRefs[idx + 1]!);
    ctx.assign(itemRefs[idx]!, itemDict);
  });

  const outlinesDict = PDFDict.withContext(ctx);
  outlinesDict.set(PDFName.of("Type"), PDFName.of("Outlines"));
  outlinesDict.set(PDFName.of("First"), itemRefs[0]!);
  outlinesDict.set(PDFName.of("Last"), itemRefs[itemRefs.length - 1]!);
  outlinesDict.set(PDFName.of("Count"), PDFNumber.of(entries.length));
  ctx.assign(outlinesRef, outlinesDict);

  pdfDoc.catalog.set(PDFName.of("Outlines"), outlinesRef);
  pdfDoc.catalog.set(PDFName.of("PageMode"), PDFName.of("UseOutlines"));
  return await pdfDoc.save();
}

/**
 * Optimizes & compresses a PDF locally by cloning reachable pages into a fresh PDF 1.5
 * object-stream document (purging stale incremental revisions & unreachable orphan objects).
 */
export async function optimizePdfDocument(
  sourceBytes: Uint8Array,
  stripMetadata = false
): Promise<PdfOptimizeResult> {
  const { pdfLib, pdfDoc: src } = await loadMutablePdf(sourceBytes);
  const { PDFDocument, PDFName } = pdfLib;
  const hasOutlinesOrForms =
    src.catalog.has(PDFName.of("Outlines")) || src.catalog.has(PDFName.of("AcroForm"));

  let out: Awaited<ReturnType<typeof PDFDocument.create>>;
  if (hasOutlinesOrForms) {
    // Preserve interactive AcroForms & /Outlines TOC in-place while still compacting via PDF 1.5 object streams
    out = src;
    if (stripMetadata) stripAllMetadataDeep(out, pdfLib);
  } else {
    out = await PDFDocument.create();
    const copied = await out.copyPages(src, src.getPageIndices());
    for (const p of copied) out.addPage(p);

    if (!stripMetadata) {
      if (src.getTitle()) out.setTitle(src.getTitle()!);
      if (src.getAuthor()) out.setAuthor(src.getAuthor()!);
      if (src.getSubject()) out.setSubject(src.getSubject()!);
      if (src.getKeywords()) out.setKeywords([src.getKeywords()!]);
      if (src.getCreator()) out.setCreator(src.getCreator()!);
      if (src.getProducer()) out.setProducer(src.getProducer()!);
    } else {
      stripAllMetadataDeep(out, pdfLib);
    }
  }

  const bytes = await out.save({ useObjectStreams: true, addDefaultPage: false });
  const originalBytes = sourceBytes.byteLength;
  const optimizedBytes = bytes.byteLength;
  const savedPercent = originalBytes > 0 ? ((originalBytes - optimizedBytes) / originalBytes) * 100 : 0;
  return { bytes, originalBytes, optimizedBytes, savedPercent };
}

/**
 * Runs a local Journal Submission PDF Preflight compliance audit (IEEE PDF eXpress, NIH eRA,
 * Nature/Science, Double-Blind, or General) directly on the binary PDF + extracted pages.
 */
export async function preflightPdfDocument(
  sourceBytes: Uint8Array,
  extractedPages: Array<{ page: number; text: string }>,
  profile: PreflightProfile = "ieee"
): Promise<PdfPreflightReport> {
  const { PDFDict, PDFDocument, PDFName } = await import("pdf-lib");

  const checks: PdfPreflightCheck[] = [];
  const pdfDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const encrypted = pdfDoc.isEncrypted;
  checks.push({
    code: "ENCRYPT",
    title: "No PDF Encryption / Password Lock",
    severity: encrypted ? "fail" : "pass",
    detail: encrypted
      ? "Contains /Encrypt dictionary — rejected by IEEE PDF eXpress, NIH eRA Commons & arXiv."
      : "Unencrypted PDF (portal-compatible).",
  });

  // Walk parsed indirect PDF objects (handles PDF 1.5 compressed object streams & avoids body-gap misses!)
  const activeHitSet = new Set<string>();
  const suspiciousNames = ["JavaScript", "JS", "Launch", "OpenAction", "AA"];
  for (const [, obj] of pdfDoc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict)) continue;
    for (const key of suspiciousNames) {
      if (obj.has(PDFName.of(key))) {
        activeHitSet.add(`/${key}`);
      }
    }
    const sVal = obj.get(PDFName.of("S"));
    if (sVal instanceof PDFName) {
      const decoded = sVal.decodeText();
      if (decoded === "JavaScript" || decoded === "Launch") {
        activeHitSet.add(`/${decoded}`);
      }
    }
  }
  const activeHits = Array.from(activeHitSet);
  checks.push({
    code: "ACTIVE_CONTENT",
    title: "No Embedded JavaScript / Launch / OpenAction",
    severity: activeHits.length === 0 ? "pass" : "fail",
    detail:
      activeHits.length === 0
        ? "Zero active scripts or auto-actions detected."
        : `Found disallowed active triggers: ${activeHits.join(", ")}`,
  });

  const pages = pdfDoc.getPages();
  const pageCount = pages.length;

  let editableForms = 0;
  try {
    editableForms = pdfDoc
      .getForm()
      .getFields()
      .filter(f => !f.isReadOnly()).length;
  } catch {
    editableForms = 0;
  }
  checks.push({
    code: "ACROFORM_FLATTENED",
    title: "Interactive Forms Flattened",
    severity: editableForms === 0 ? "pass" : profile === "nih" || profile === "ieee" ? "fail" : "warn",
    detail:
      editableForms === 0
        ? "No unflattened editable AcroForm fields."
        : `${editableForms} editable form field(s) should be flattened in the Forms tab before submission.`,
  });

  const dims = new Set(pages.map(p => `${Math.round(p.getWidth())}×${Math.round(p.getHeight())}`));
  checks.push({
    code: "PAGE_GEOMETRY",
    title: "Consistent Page Geometry",
    severity: dims.size <= 1 ? "pass" : "warn",
    detail:
      dims.size <= 1
        ? `${pageCount} page(s), uniform ${Array.from(dims)[0] ?? "612×792"} pt.`
        : `${dims.size} distinct page sizes across ${pageCount} pages.`,
  });

  const maxMb = profile === "nih" ? 10 : profile === "nature" ? 30 : profile === "ieee" ? 40 : 25;
  const sizeOk = sourceBytes.byteLength <= maxMb * 1024 * 1024;
  checks.push({
    code: "FILE_SIZE_BUDGET",
    title: `Portal File-Size Cap (≤ ${maxMb} MB)`,
    severity: sizeOk ? "pass" : "fail",
    detail: `${(sourceBytes.byteLength / (1024 * 1024)).toFixed(2)} MB (${sourceBytes.byteLength.toLocaleString()} bytes).`,
  });

  const authorMeta = (pdfDoc.getAuthor() ?? "").trim();
  const fullText = extractedPages.map(p => p.text).join("\n\n");
  const textLeaks = auditDoubleBlind(fullText);
  const hasAuthorMeta = Boolean(authorMeta);
  const blindIssues = textLeaks.length + (hasAuthorMeta ? 1 : 0);
  checks.push({
    code: "DOUBLE_BLIND",
    title: "Double-Blind Metadata & Text Hygiene",
    severity: blindIssues === 0 ? "pass" : profile === "blind" ? "fail" : "warn",
    detail:
      blindIssues === 0
        ? "0 author metadata or text identity leaks detected."
        : `${textLeaks.length} text leak(s) · Binary /Author: ${authorMeta || "empty"}`,
  });

  const pdfAudit = auditPdfPages(extractedPages);
  const decErrors = pdfAudit.stats.filter(f => f.status === "decisionError").length;
  checks.push({
    code: "STATCHECK",
    title: "In-PDF Statistical Reporting (statcheck)",
    severity: decErrors === 0 ? "pass" : profile === "nature" || profile === "blind" ? "fail" : "warn",
    detail: `${pdfAudit.stats.length} inline statistic(s) verified, ${decErrors} gross decision error(s).`,
  });

  const failCount = checks.filter(c => c.severity === "fail").length;
  const warnCount = checks.filter(c => c.severity === "warn").length;
  return {
    profile,
    passed: failCount === 0,
    failCount,
    warnCount,
    pageCount,
    fileBytes: sourceBytes.byteLength,
    checks,
  };
}

/**
 * Renders a publication-grade multi-page US Letter PDF report (lazy-loaded pdf-lib)
 * for SHA-256 Witnessed ELN protocols and Point-by-Point Referee Rebuttal Letters.
 */
export async function renderFormattedReportPdf(opts: {
  title: string;
  subtitle: string;
  footer: string;
  sections: Array<{ heading: string; body: string }>;
}): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.setTitle(sanitizeWinAnsi(opts.title));
  doc.setProducer("Scientifica Camera-Ready Report Engine");

  const wrapParagraphs = (text: string, maxChars: number): string[] => {
    const out: string[] = [];
    for (const para of sanitizeWinAnsi(text).split(/\r?\n/)) {
      const p = para.trim();
      if (!p) {
        out.push("");
        continue;
      }
      let cur = "";
      for (const word of p.split(/\s+/)) {
        if (!cur) cur = word;
        else if (cur.length + 1 + word.length <= maxChars) cur += " " + word;
        else {
          out.push(cur);
          cur = word;
        }
      }
      if (cur) out.push(cur);
    }
    return out;
  };

  type FlowItem = { kind: "title" | "subtitle" | "rule" | "heading" | "body" | "spacer"; text: string };
  const flow: FlowItem[] = [];
  for (const l of wrapParagraphs(opts.title, 54)) if (l) flow.push({ kind: "title", text: l });
  if (opts.subtitle.trim()) {
    for (const l of wrapParagraphs(opts.subtitle, 78)) if (l) flow.push({ kind: "subtitle", text: l });
  }
  flow.push({ kind: "rule", text: "" });
  for (const sec of opts.sections) {
    if (sec.heading.trim()) {
      flow.push({ kind: "spacer", text: "" });
      for (const hl of wrapParagraphs(sec.heading, 68)) if (hl) flow.push({ kind: "heading", text: hl });
    }
    for (const bl of wrapParagraphs(sec.body, 86)) {
      flow.push({ kind: bl ? "body" : "spacer", text: bl });
    }
  }

  let page = doc.addPage([612, 792]);
  let y = 736;
  for (const item of flow) {
    const need =
      item.kind === "title"
        ? 22
        : item.kind === "subtitle" || item.kind === "rule"
          ? 14
          : item.kind === "heading"
            ? 18
            : item.kind === "body"
              ? 13.5
              : 8;
    if (y - need < 68) {
      page = doc.addPage([612, 792]);
      y = 736;
    }
    if (item.kind === "title") {
      page.drawText(item.text, { x: 54, y, size: 16, font: bold, color: rgb(0.08, 0.09, 0.11) });
    } else if (item.kind === "subtitle") {
      page.drawText(item.text, { x: 54, y, size: 9.5, font: regular, color: rgb(0.38, 0.4, 0.44) });
    } else if (item.kind === "rule") {
      page.drawLine({ start: { x: 54, y: y + 4 }, end: { x: 558, y: y + 4 }, thickness: 0.8, color: rgb(0.78, 0.8, 0.84) });
    } else if (item.kind === "heading") {
      page.drawText(item.text, { x: 54, y, size: 11.5, font: bold, color: rgb(0.07, 0.16, 0.32) });
    } else if (item.kind === "body") {
      page.drawText(item.text, { x: 54, y, size: 10, font: regular, color: rgb(0.12, 0.13, 0.15) });
    }
    y -= need;
  }

  const allPages = doc.getPages();
  const safeFooter = sanitizeWinAnsi(opts.footer || "Generated locally by Scientifica").slice(0, 78);
  allPages.forEach((p, idx) => {
    p.drawLine({ start: { x: 54, y: 46 }, end: { x: 558, y: 46 }, thickness: 0.5, color: rgb(0.82, 0.84, 0.87) });
    p.drawText(safeFooter, { x: 54, y: 32, size: 8, font: regular, color: rgb(0.42, 0.44, 0.48) });
    p.drawText(`Page ${idx + 1} of ${allPages.length}`, { x: 496, y: 32, size: 8, font: regular, color: rgb(0.42, 0.44, 0.48) });
  });

  return await doc.save();
}

/**
 * Generates a camera-ready SHA-256 Witnessed Electronic Lab Notebook PDF locally.
 */
export async function renderLabEntryPdf(entry: LabEntry): Promise<Uint8Array> {
  const witnessLine = entry.witnessSHA256
    ? `SHA-256 Witness: ${entry.witnessSHA256.slice(0, 40)}...`
    : "UNSEALED DRAFT — Seal in Scientifica ELN before archival";
  const sections: Array<{ heading: string; body: string }> = [
    {
      heading: "1. Metadata & Cryptographic Provenance",
      body: [
        `Experiment Code: ${entry.projectCode}`,
        `Researcher: ${entry.authorName || "Unspecified"}`,
        `Hypothesis Status: ${entry.hypothesisStatus}`,
        `Updated: ${entry.updatedAt}`,
        entry.witnessedAt ? `Witnessed At: ${entry.witnessedAt}` : "Witnessed At: Not yet sealed",
        entry.witnessSHA256 ? `Canonical SHA-256 Digest: ${entry.witnessSHA256}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    },
    { heading: "2. Falsifiable Hypothesis", body: entry.hypothesis || "Not recorded." },
    { heading: "3. Protocol & Methods", body: entry.protocolSteps || "Not recorded." },
    { heading: "4. Observations & Quantitative Results", body: entry.observations || "Not recorded." },
  ];
  if (entry.parameters.length > 0) {
    sections.push({
      heading: "5. Recorded Experimental Parameters",
      body: entry.parameters.map(p => `- ${p.key}: ${p.value} ${p.unit ?? ""}`.trim()).join("\n"),
    });
  }
  return renderFormattedReportPdf({
    title: `${entry.projectCode}: ${entry.title}`,
    subtitle: `Electronic Lab Notebook Record · ${entry.authorName || "Researcher"} · ${entry.hypothesisStatus}`,
    footer: witnessLine,
    sections,
  });
}

/**
 * Generates a camera-ready Point-by-Point Referee Rebuttal Letter PDF locally.
 */
export async function renderRebuttalPdf(project: RebuttalProject): Promise<Uint8Array> {
  const sections: Array<{ heading: string; body: string }> = [
    { heading: "Cover Letter", body: project.coverLetterOpening || "We thank the Editor and Reviewers for their thoughtful feedback." },
  ];
  for (const c of project.comments) {
    const cites = c.evidenceCitekeys.length > 0 ? `\n\nSupporting References: ${c.evidenceCitekeys.map(k => `[${k}]`).join(", ")}` : "";
    const change = c.manuscriptChange.trim() ? `\n\nManuscript Revision:\n${c.manuscriptChange}` : "";
    sections.push({
      heading: `${c.commentCode} (${c.reviewerLabel} · ${c.severity} · ${c.status})`,
      body: `Reviewer Comment:\n${c.reviewerComment || "(No verbatim comment entered)"}\n\nAuthor Response:\n${c.authorResponse || "(Response pending)"}${change}${cites}`,
    });
  }
  return renderFormattedReportPdf({
    title: `Response to Reviewers — ${project.manuscriptTitle}`,
    subtitle: `${project.targetJournal} · ${project.roundLabel} · ${project.comments.length} Referee Comment(s)`,
    footer: `Scientifica Peer-Review Rebuttal · ${project.targetJournal}`,
    sections,
  });
}

/**
 * Merges multiple library PDFs into a single combined Reading Packet PDF AND injects
 * clickable ISO 32000 `/Outlines` TOC bookmarks pointing to the exact start page of each paper.
 */
export async function mergeReadingPacketPdf(
  items: Array<{ title: string; bytes: Uint8Array }>
): Promise<Uint8Array> {
  if (items.length === 0) throw new Error("Select at least one paper with a local PDF.");
  const { PDFDocument } = await import("pdf-lib");
  const out = await PDFDocument.create();
  out.setTitle("Scientifica Reading Packet");
  out.setProducer("Scientifica PDF Studio");
  const outlines: PdfOutlineItemSpec[] = [];
  let nextStartPage = 1;

  for (const item of items) {
    const { pdfDoc: src } = await loadMutablePdf(item.bytes);
    const indices = src.getPageIndices();
    if (indices.length === 0) continue;
    outlines.push({ title: item.title.slice(0, 88), page: nextStartPage });
    const copied = await out.copyPages(src, indices);
    for (const p of copied) out.addPage(p);
    nextStartPage += copied.length;
  }
  if (out.getPageCount() === 0) throw new Error("None of the selected PDFs contained readable pages.");
  const rawMerged = await out.save();
  return embedOutlinesIntoPdf(rawMerged, outlines);
}

/**
 * Splits a single PDF into multiple standalone PDF files according to labeled 1-indexed page ranges
 * (e.g. custom range groups `1-3; 4-7` or auto-detected section headings).
 */
export async function splitPdfByRanges(
  sourceBytes: Uint8Array,
  ranges: Array<{ label: string; pages: number[] }>
): Promise<Array<{ label: string; pageCount: number; bytes: Uint8Array }>> {
  const { pdfLib, pdfDoc: src } = await loadMutablePdf(sourceBytes);
  const { PDFDocument } = pdfLib;
  const total = src.getPageCount();
  const outputs: Array<{ label: string; pageCount: number; bytes: Uint8Array }> = [];

  for (const r of ranges) {
    const valid = r.pages.filter(p => p >= 1 && p <= total);
    if (valid.length === 0) continue;
    const out = await PDFDocument.create();
    const copied = await out.copyPages(src, valid.map(p => p - 1));
    for (const p of copied) out.addPage(p);
    outputs.push({
      label: r.label,
      pageCount: copied.length,
      bytes: await out.save(),
    });
  }
  if (outputs.length === 0) throw new Error("No valid page ranges matched the PDF.");
  return outputs;
}

/**
 * Converts extracted PDF page text into clean de-hyphenated Markdown (.md).
 */
export function exportPdfAsCleanMarkdown(
  pages: Array<{ pageNumber: number; text: string }>,
  title: string
): string {
  const lines: string[] = [`# ${title}`, ""];
  for (const p of pages) {
    const cleaned = p.text
      .replace(/([a-zA-Z])-\s*\n\s*([a-zA-Z])/g, "$1$2")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    lines.push(`## Page ${p.pageNumber}`, "", cleaned || "_(No selectable text on this page)_", "");
  }
  return lines.join("\n");
}

/**
 * Converts extracted PDF page text into a Word / Pages / LibreOffice-compatible Rich Text (.rtf) file.
 */
export function exportPdfAsWordRtf(
  pages: Array<{ pageNumber: number; text: string }>,
  title: string
): string {
  const esc = (s: string) =>
    s
      .replace(/\\/g, "\\\\")
      .replace(/\{/g, "\\{")
      .replace(/\}/g, "\\}")
      .replace(/[^\x20-\x7E\n]/g, ch => `\\u${ch.charCodeAt(0)}?`)
      .replace(/\n/g, "\\par\n");
  const body = pages
    .map(p => {
      const cleaned = p.text.replace(/([a-zA-Z])-\s*\n\s*([a-zA-Z])/g, "$1$2").trim();
      return `{\\b\\fs22 Page ${p.pageNumber}}\\par\n${esc(cleaned)}\\par\\par\n`;
    })
    .join("");
  return `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Georgia;}}\\f0\\fs21\n{\\b\\fs28 ${esc(title)}}\\par\\par\n${body}}`;
}
