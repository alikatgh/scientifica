// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Local On-Device Scanned PDF Detection & Browser Shape-Detection OCR Engine (0 KB bundle overhead, 0 cloud uploads).

import type { PDFDocumentProxy } from "pdfjs-dist";

export interface ScannedPageAudit {
  totalPages: number;
  scannedPages: number[]; // 1-indexed pages with < minChars text
  textPages: number;
}

export interface BrowserOcrPageOutput {
  pageNumber: number;
  text: string;
  charCount: number;
  engine: "browser-text-detector" | "none";
}

export function detectScannedPages(pageTexts: string[], minChars = 20): ScannedPageAudit {
  const scannedPages: number[] = [];
  for (let i = 0; i < pageTexts.length; i++) {
    const nonWs = (pageTexts[i] || "").replace(/\s+/g, "").length;
    if (nonWs < minChars) scannedPages.push(i + 1);
  }
  return {
    totalPages: pageTexts.length,
    scannedPages,
    textPages: Math.max(0, pageTexts.length - scannedPages.length),
  };
}

interface TextDetectorLike {
  detect(source: CanvasImageSource): Promise<Array<{ rawValue?: string }>>;
}

export function isBrowserTextDetectorAvailable(): boolean {
  return typeof globalThis !== "undefined" && typeof (globalThis as Record<string, unknown>).TextDetector === "function";
}

/**
 * Runs 100% local on-device OCR on scanned PDF pages using the browser's built-in Shape Detection
 * `TextDetector` API when available (macOS Vision / Chrome native backend), enforcing a hard 12 MP
 * per-page canvas cap and 30-page batch ceiling. Never sends bytes off-device.
 */
export async function runLocalBrowserOcrOnPages(
  pdfDoc: PDFDocumentProxy,
  pages: number[],
  onProgress?: (done: number, total: number) => void
): Promise<BrowserOcrPageOutput[]> {
  if (!isBrowserTextDetectorAvailable()) {
    return [];
  }
  const DetectorCtor = (globalThis as unknown as { TextDetector: new () => TextDetectorLike }).TextDetector;
  const detector = new DetectorCtor();
  const bounded = pages.filter(p => p >= 1 && p <= pdfDoc.numPages).slice(0, 30);
  const results: BrowserOcrPageOutput[] = [];
  const maxPixels = 12_000_000;

  for (let i = 0; i < bounded.length; i++) {
    const pageNum = bounded[i]!;
    const page = await pdfDoc.getPage(pageNum);
    const baseVp = page.getViewport({ scale: 1 });
    let scale = 2.0;
    const rawPx = baseVp.width * scale * baseVp.height * scale;
    if (rawPx > maxPixels) {
      scale *= Math.sqrt(maxPixels / rawPx);
    }
    const vp = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext("2d");
    if (!ctx) continue;
    await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
    const blocks = await detector.detect(canvas);
    const text = blocks
      .map(b => (b.rawValue || "").trim())
      .filter(Boolean)
      .join("\n");
    canvas.width = 0;
    canvas.height = 0;
    results.push({
      pageNumber: pageNum,
      text,
      charCount: text.length,
      engine: "browser-text-detector",
    });
    onProgress?.(i + 1, bounded.length);
  }
  return results;
}
