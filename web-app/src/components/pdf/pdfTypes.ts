// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Core PDF reader layout, spread grouping, outline resolution & document metadata helpers.

import type { PDFDocumentProxy } from "pdfjs-dist";

export type ScrollMode = "vertical" | "page" | "horizontal" | "wrapped";
export type SpreadMode = "none" | "odd" | "even";
export type InteractionTool = "select" | "hand";
export type ZoomPreset = "fit-width" | "fit-page" | "custom";

export interface OutlineNode {
  id: string;
  title: string;
  pageNumber: number | null;
  children: OutlineNode[];
}

export interface PdfDocProperties {
  fileName: string;
  fileSizeBytes: number;
  pageCount: number;
  pageWidthPt: number;
  pageHeightPt: number;
  pageSizeLabel: string;
  pdfVersion: string;
  title: string;
  author: string;
  subject: string;
  creator: string;
  producer: string;
  creationDate: string;
}

/**
 * Groups page numbers `1..numPages` into spread rows matching Firefox PDF.js / Adobe Acrobat:
 * - `none`: `[1], [2], [3], ...`
 * - `odd`: `[1, 2], [3, 4], ...`
 * - `even`: `[1], [2, 3], [4, 5], ...` (book cover on page 1)
 */
export function groupPagesForSpreads(numPages: number, spreadMode: SpreadMode): number[][] {
  if (!Number.isInteger(numPages) || numPages <= 0) return [];
  if (spreadMode === "none") {
    return Array.from({ length: numPages }, (_, i) => [i + 1]);
  }
  const rows: number[][] = [];
  let p = 1;
  if (spreadMode === "even") {
    rows.push([1]);
    p = 2;
  }
  while (p <= numPages) {
    if (p + 1 <= numPages) {
      rows.push([p, p + 1]);
      p += 2;
    } else {
      rows.push([p]);
      p += 1;
    }
  }
  return rows;
}

export function formatPageDimensions(widthPt: number, heightPt: number): string {
  if (!Number.isFinite(widthPt) || !Number.isFinite(heightPt) || widthPt <= 0 || heightPt <= 0) {
    return "Unknown";
  }
  const wMm = (widthPt * 25.4) / 72;
  const hMm = (heightPt * 25.4) / 72;
  const wIn = widthPt / 72;
  const hIn = heightPt / 72;

  const near = (a: number, b: number) => Math.abs(a - b) <= 3.5;
  let std = "";
  if ((near(wMm, 215.9) && near(hMm, 279.4)) || (near(wMm, 279.4) && near(hMm, 215.9))) {
    std = " (US Letter)";
  } else if ((near(wMm, 210) && near(hMm, 297)) || (near(wMm, 297) && near(hMm, 210))) {
    std = " (A4)";
  } else if ((near(wMm, 215.9) && near(hMm, 355.6)) || (near(wMm, 355.6) && near(hMm, 215.9))) {
    std = " (US Legal)";
  }
  const orient = wMm > hMm ? "Landscape" : "Portrait";
  return `${wMm.toFixed(1)} × ${hMm.toFixed(1)} mm (${wIn.toFixed(2)} × ${hIn.toFixed(2)} in)${std}, ${orient}`;
}

export function computeFitScale(
  mode: "fit-width" | "fit-page",
  containerWidth: number,
  containerHeight: number,
  pageWidthPt: number,
  pageHeightPt: number,
  spreadColumns = 1,
  minScale = 0.5,
  maxScale = 3.0
): number {
  if (containerWidth <= 40 || containerHeight <= 40 || pageWidthPt <= 0 || pageHeightPt <= 0) {
    return 1.25;
  }
  const paddingX = spreadColumns > 1 ? 64 : 48;
  const paddingY = 48;
  const availW = Math.max(200, containerWidth - paddingX);
  const availH = Math.max(200, containerHeight - paddingY);
  const targetW = pageWidthPt * spreadColumns;

  const scaleW = availW / targetW;
  const scaleH = availH / pageHeightPt;
  const raw = mode === "fit-width" ? scaleW : Math.min(scaleW, scaleH);
  return Math.max(minScale, Math.min(maxScale, Number(raw.toFixed(2))));
}

export async function resolveDestinationToPage(
  doc: PDFDocumentProxy,
  dest: string | unknown[] | null | undefined
): Promise<number | null> {
  if (!dest) return null;
  try {
    const resolved = typeof dest === "string" ? await doc.getDestination(dest) : dest;
    if (!Array.isArray(resolved) || resolved.length === 0) return null;
    const ref = resolved[0];
    if (typeof ref === "number") return ref + 1;
    if (ref && typeof ref === "object") {
      const idx = await doc.getPageIndex(ref as Parameters<PDFDocumentProxy["getPageIndex"]>[0]);
      return idx + 1;
    }
  } catch {
    return null;
  }
  return null;
}

export async function extractPdfOutline(doc: PDFDocumentProxy): Promise<OutlineNode[]> {
  try {
    const raw = await doc.getOutline();
    if (!raw || raw.length === 0) return [];
    let counter = 0;
    const walk = async (items: typeof raw): Promise<OutlineNode[]> => {
      const out: OutlineNode[] = [];
      for (const item of items) {
        const pageNumber = await resolveDestinationToPage(doc, item.dest);
        const children = item.items && item.items.length > 0 ? await walk(item.items) : [];
        out.push({
          id: `ol-${++counter}`,
          title: (item.title || "Untitled Section").trim(),
          pageNumber,
          children,
        });
      }
      return out;
    };
    return await walk(raw);
  } catch {
    return [];
  }
}

export async function extractPdfProperties(
  doc: PDFDocumentProxy,
  fileName: string,
  fileSizeBytes: number,
  pageWidthPt: number,
  pageHeightPt: number
): Promise<PdfDocProperties> {
  let info: Record<string, unknown> = {};
  try {
    const meta = await doc.getMetadata();
    if (meta?.info && typeof meta.info === "object") {
      info = meta.info as Record<string, unknown>;
    }
  } catch {
    // ignore metadata read errors
  }

  const str = (k: string) => (typeof info[k] === "string" ? (info[k] as string).trim() : "");
  const formatPdfDate = (raw: string): string => {
    const m = /^D:(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?/.exec(raw);
    if (!m) return raw || "—";
    return `${m[1]}-${m[2]}-${m[3]}${m[4] && m[5] ? ` ${m[4]}:${m[5]}` : ""}`;
  };

  return {
    fileName,
    fileSizeBytes,
    pageCount: doc.numPages,
    pageWidthPt,
    pageHeightPt,
    pageSizeLabel: formatPageDimensions(pageWidthPt, pageHeightPt),
    pdfVersion: str("PDFFormatVersion") || "—",
    title: str("Title") || "—",
    author: str("Author") || "—",
    subject: str("Subject") || "—",
    creator: str("Creator") || "—",
    producer: str("Producer") || "—",
    creationDate: formatPdfDate(str("CreationDate")),
  };
}
