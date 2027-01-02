// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Lightweight non-blocking PDF.js text extraction helper used to index newly downloaded
// and pre-existing IndexedDB PDFs so cross-citations automatically light up the Knowledge Graph.

import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export async function extractPdfPagesFromBlob(
  blob: Blob,
  maxPages = 60
): Promise<Array<{ page: number; text: string }>> {
  const buf = await blob.arrayBuffer();
  const task = pdfjsLib.getDocument({ data: new Uint8Array(buf) });
  try {
    const doc = await task.promise;
    const limit = Math.min(doc.numPages, maxPages);
    const pages: Array<{ page: number; text: string }> = [];
    for (let p = 1; p <= limit; p++) {
      const pg = await doc.getPage(p);
      const content = await pg.getTextContent();
      const text = content.items
        .map(it => ("str" in it && typeof it.str === "string" ? it.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (text) pages.push({ page: p, text: text.slice(0, 12_000) });
    }
    return pages;
  } finally {
    task.destroy().catch(() => {});
  }
}
