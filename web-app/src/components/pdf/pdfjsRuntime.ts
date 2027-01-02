// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Canonical Mozilla PDF.js 6.5 Runtime Configuration:
// - Full CMap (CJK/Arabic/Cyrillic/Math CID fonts), Standard 14 fonts, ICC profiles & WASM image decoders
// - GPU Hardware-Accelerated Canvas (enableHWA) & MV3 Chrome Extension CSP compliance (isEvalSupported: false)
// - Works identically on https://app.scientifica.aulenor.com (/) and chrome-extension://<id>/app/index.html (./)

import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export function resolvePdfjsAssetBaseUrl(): string {
  if (typeof document !== "undefined" && document.baseURI) {
    try {
      return new URL("./pdfjs/", document.baseURI).href;
    } catch {
      // fall through
    }
  }
  return "/pdfjs/";
}

export function buildPdfDocumentOptions(data: Uint8Array) {
  const base = resolvePdfjsAssetBaseUrl();
  return {
    data,
    cMapUrl: `${base}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${base}standard_fonts/`,
    iccUrl: `${base}iccs/`,
    wasmUrl: `${base}wasm/`,
    useSystemFonts: false,
    enableHWA: true,
    isEvalSupported: false,
    disableFontFace: false,
  };
}

/**
 * Computes Mozilla PDF.js "Automatic Zoom": fits page width on narrow viewports
 * while capping cleanly at 1.25x on wide monitors so typography stays crisp and readable.
 */
export function computeAutomaticZoom(
  stageWidthPx: number,
  pageWidthPt: number,
  cols = 1,
  minZoom = 0.45,
  maxZoom = 1.25
): number {
  const usable = Math.max(240, stageWidthPx - 48 - (cols > 1 ? 16 : 0));
  const target = usable / Math.max(100, pageWidthPt * cols);
  return Math.max(minZoom, Math.min(maxZoom, Number(target.toFixed(2))));
}
