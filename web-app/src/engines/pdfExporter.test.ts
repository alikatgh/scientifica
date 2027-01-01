// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Real binary pdf-lib & Acrobat Pro / Scientific PDF Pro engine unit tests:
// geometry, coordinate rotation, CropBox mapping, Organize remapping, table extraction,
// revision diffing, XFDF/Referee export, all 13 annotation kinds, forensic redaction,
// watermarks, headers/footers/Bates, CropBox trimming, Double-Blind sanitizer, AcroForm & Images->PDF.

import { describe, expect, it } from "vitest";
import { degrees, PDFDocument, PDFName } from "pdf-lib";
import {
  applyForensicRedactionsToPdf,
  applyHeaderFooterAndBates,
  applyWatermarkToPdf,
  createPdfFromImages,
  cropPdfPages,
  embedOutlinesIntoPdf,
  exportAnnotatedPdf,
  exportPdfAsCleanMarkdown,
  exportPdfAsWordRtf,
  fillAcroFormPdf,
  inspectAcroFormFields,
  mergePdfDocuments,
  mergeReadingPacketPdf,
  optimizePdfDocument,
  organizePdfPages,
  preflightPdfDocument,
  readPdfMetadata,
  renderLabEntryPdf,
  renderRebuttalPdf,
  splitPdfByRanges,
  updatePdfMetadata,
} from "../components/pdf/pdfExporter";
import {
  autoDetectPdfHeadings,
  computePdfDocumentStats,
  exportParsedRefsBibTeX,
  normalizePdfText,
  parseBibliographyFromPages,
  parsedRefToPublication,
  resolveFigureOrTableMention,
  resolveInlineCitations,
} from "../components/pdf/pdfReferenceResolver";
import {
  exportAnnotationsXfdf,
  exportRefereeSummaryMarkdown,
  importAnnotationsXfdf,
  type PageAnnotation,
  type PdfBookmark,
} from "../components/pdf/pdfAnnotations";
import {
  canonicalToPdfUserPoint,
  canonicalToScreenPoint,
  canonicalToScreenRect,
  computeCalibratedDistance,
  mergeSelectionRects,
  parsePageRange,
  remapAnnotationsAfterOrganize,
  remapBookmarksAfterOrganize,
  screenToCanonicalPoint,
  screenToCanonicalRect,
} from "../components/pdf/pdfGeometry";
import { extractTableFromTextBoxes, type RawTextGlyphBox } from "../components/pdf/pdfTableExtractor";
import {
  computeVisualPixelDiff,
  diffPageText,
  exportDiffSummaryMarkdown,
} from "../components/pdf/pdfDiffEngine";

// Valid 1x1 red PNG binary (67 bytes) for signature / raster / image-to-PDF tests
const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const TINY_PNG_BYTES = Uint8Array.from(Buffer.from(TINY_PNG_BASE64, "base64"));
const TINY_PNG_DATA_URL = `data:image/png;base64,${TINY_PNG_BASE64}`;

async function makeBlankPdf(pageCount: number, rotateFirst = 0): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    const page = doc.addPage([612, 792]);
    if (i === 0 && rotateFirst !== 0) {
      page.setRotation(degrees(rotateFirst));
    }
  }
  return await doc.save();
}

describe("Canonical PDF geometry, rotation, CropBox & Organize remapping", () => {
  it("round-trips screen <-> canonical points & rects identically across 0/90/180/270°", () => {
    const pt = { x: 0.23, y: 0.67 };
    const rect = { x: 0.15, y: 0.25, w: 0.35, h: 0.12 };
    for (const rot of [0, 90, 180, 270] as const) {
      const sPt = canonicalToScreenPoint(pt, rot);
      const backPt = screenToCanonicalPoint(sPt, rot);
      expect(backPt.x).toBeCloseTo(pt.x, 6);
      expect(backPt.y).toBeCloseTo(pt.y, 6);

      const sRect = canonicalToScreenRect(rect, rot);
      const backRect = screenToCanonicalRect(sRect, rot);
      expect(backRect.x).toBeCloseTo(rect.x, 6);
      expect(backRect.y).toBeCloseTo(rect.y, 6);
      expect(backRect.w).toBeCloseTo(rect.w, 6);
      expect(backRect.h).toBeCloseTo(rect.h, 6);
    }
  });

  it("maps canonical points accurately into non-zero CropBox + /Rotate 90 PDF user space", () => {
    const cropBox = { x: 50, y: 40, width: 500, height: 700 };
    const upright = canonicalToPdfUserPoint({ x: 0.2, y: 0.1 }, cropBox, 0);
    expect(upright.x).toBeCloseTo(150, 4);
    expect(upright.y).toBeCloseTo(40 + 0.9 * 700, 4);

    // On a /Rotate 90 page, visual top-left (0.1, 0.2) maps to raw (x=0.2, y=0.1 from bottom)
    const rot90 = canonicalToPdfUserPoint({ x: 0.1, y: 0.2 }, cropBox, 90);
    expect(rot90.x).toBeCloseTo(50 + 0.2 * 500, 4);
    expect(rot90.y).toBeCloseTo(40 + 0.1 * 700, 4);
  });

  it("merges overlapping same-line selection rects and preserves separate lines", () => {
    const merged = mergeSelectionRects([
      { x: 0.1, y: 0.2, w: 0.15, h: 0.02 },
      { x: 0.24, y: 0.201, w: 0.12, h: 0.02 },
      { x: 0.1, y: 0.26, w: 0.2, h: 0.02 },
    ]);
    expect(merged).toHaveLength(2);
    expect(merged[0]!.x).toBeCloseTo(0.1, 4);
    expect(merged[0]!.w).toBeCloseTo(0.26, 4);
    expect(merged[1]!.y).toBeCloseTo(0.26, 4);
  });

  it("remaps annotations and bookmarks accurately across reorder, rotate, duplicate, delete & blank insert", () => {
    const annots: PageAnnotation[] = [
      {
        id: "n1",
        kind: "note",
        page: 2,
        color: "amber",
        x: 0.1,
        y: 0.2,
        text: "Check Table 1",
        createdAt: "2026-12-30T00:00:00Z",
      },
      {
        id: "n2",
        kind: "note",
        page: 3,
        color: "red",
        x: 0.5,
        y: 0.5,
        text: "Deleted page note",
        createdAt: "2026-12-30T00:00:00Z",
      },
    ];
    const bms: PdfBookmark[] = [
      { id: "b1", page: 2, label: "Results", createdAt: "2026-12-30T00:00:00Z" },
      { id: "b2", page: 3, label: "Appendix", createdAt: "2026-12-30T00:00:00Z" },
    ];

    // New order: [blank, orig p.2 rotated 90°, duplicate of orig p.2 unrotated] (orig p.3 deleted)
    const ops = [
      { sourcePage: 0, rotateDelta: 0 },
      { sourcePage: 2, rotateDelta: 90 },
      { sourcePage: 2, rotateDelta: 0 },
    ];

    const remapped = remapAnnotationsAfterOrganize(annots, ops);
    expect(remapped).toHaveLength(2);
    expect(remapped[0]!.page).toBe(2);
    expect(remapped[0]!.kind).toBe("note");
    if (remapped[0]!.kind === "note") {
      expect(remapped[0]!.x).toBeCloseTo(0.8, 5);
      expect(remapped[0]!.y).toBeCloseTo(0.1, 5);
    }
    expect(remapped[1]!.page).toBe(3);
    expect(remapped[1]!.id).toContain("-dup1");

    const remappedBms = remapBookmarksAfterOrganize(bms, ops);
    expect(remappedBms).toHaveLength(1);
    expect(remappedBms[0]!.page).toBe(2);
  });

  it("parses page ranges and computes calibrated micrograph scale-bar distances", () => {
    expect(parsePageRange("1-3, 5, 8-7", 10)).toEqual([1, 2, 3, 5, 7, 8]);
    expect(parsePageRange("all", 4)).toEqual([1, 2, 3, 4]);

    // 72 pt horizontal segment at 100 um / 72 pt => 100 um
    const dist = computeCalibratedDistance(
      { x: 0.1, y: 0.5 },
      { x: 0.1 + 72 / 612, y: 0.5 },
      612,
      792,
      100 / 72
    );
    expect(dist).toBeCloseTo(100, 4);
  });
});

describe("Scientific Table Extractor & Manuscript Revision Diff Engine", () => {
  it("reconstructs rows/columns into escaped CSV, Markdown, and LaTeX booktabs", () => {
    const boxes: RawTextGlyphBox[] = [
      { str: "Model", x: 0.1, y: 0.2, w: 0.08, h: 0.015 },
      { str: "F1", x: 0.35, y: 0.2, w: 0.04, h: 0.015 },
      { str: "p-value", x: 0.55, y: 0.2, w: 0.09, h: 0.015 },
      { str: "Baseline", x: 0.1, y: 0.24, w: 0.09, h: 0.015 },
      { str: "84.2%", x: 0.35, y: 0.24, w: 0.06, h: 0.015 },
      { str: "0.041", x: 0.55, y: 0.24, w: 0.06, h: 0.015 },
      { str: "A & B", x: 0.1, y: 0.28, w: 0.08, h: 0.015 },
      { str: "91.5%", x: 0.35, y: 0.28, w: 0.06, h: 0.015 },
      { str: "0.002", x: 0.55, y: 0.28, w: 0.06, h: 0.015 },
      // Outside marquee region — must be ignored
      { str: "Footnote", x: 0.1, y: 0.85, w: 0.1, h: 0.015 },
    ];
    const table = extractTableFromTextBoxes(boxes, { x: 0.05, y: 0.15, w: 0.7, h: 0.25 });
    expect(table.rows).toHaveLength(3);
    expect(table.rows[0]).toEqual(["Model", "F1", "p-value"]);
    expect(table.rows[2]).toEqual(["A & B", "91.5%", "0.002"]);
    expect(table.csv).toContain("Baseline,84.2%,0.041");
    expect(table.markdown).toContain("| Model | F1 | p-value |");
    expect(table.latex).toContain("\\toprule");
    expect(table.latex).toContain("A \\& B");
    expect(table.latex).toContain("91.5\\%");
  });

  it("diffs manuscript revisions, flags changed numbers/p-values, and computes pixel deltas", () => {
    const res = diffPageText(
      "The cohort (n = 48) showed p = 0.042 under protocol A.",
      "The cohort (n = 64) showed p = 0.008 under protocol B.",
      2
    );
    expect(res.insertions).toBeGreaterThan(0);
    expect(res.deletions).toBeGreaterThan(0);
    expect(res.changedNumbers.length).toBeGreaterThanOrEqual(2);

    const md = exportDiffSummaryMarkdown("v1.pdf", "v2.pdf", [res]);
    expect(md).toContain("Manuscript Revision Diff Summary");
    expect(md).toContain("Page 2");

    // 2x1 RGBA buffer: pixel 0 identical white, pixel 1 white->black (added ink)
    const imgA = new Uint8ClampedArray([255, 255, 255, 255, 255, 255, 255, 255]);
    const imgB = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]);
    const out = new Uint8ClampedArray(8);
    const stats = computeVisualPixelDiff(imgA, imgB, out);
    expect(stats.changedPixels).toBe(1);
    expect(stats.changePercent).toBeCloseTo(50, 4);
    // Added ink rendered in cobalt blue
    expect(out[6]).toBe(172);
  });
});

describe("Acrobat Pro binary PDF exporter, forms, redaction, Bates & sanitizer", () => {
  it("burns all 13 annotation kinds + ISO 32000 /Text annots onto upright & /Rotate 90 pages", async () => {
    const base = await makeBlankPdf(2, 90);
    const annots: PageAnnotation[] = [
      { id: "a1", kind: "highlight", page: 1, color: "amber", rects: [{ x: 0.1, y: 0.15, w: 0.4, h: 0.03 }], quote: "Primary finding", createdAt: "2026-12-30T00:00:00Z" },
      { id: "a2", kind: "underline", page: 1, color: "emerald", rects: [{ x: 0.1, y: 0.25, w: 0.3, h: 0.02 }], quote: "Method note", createdAt: "2026-12-30T00:00:00Z" },
      { id: "a3", kind: "squiggly", page: 1, color: "red", rects: [{ x: 0.1, y: 0.30, w: 0.25, h: 0.02 }], quote: "Check grammar", createdAt: "2026-12-30T00:00:00Z" },
      { id: "a4", kind: "strikethrough", page: 1, color: "red", rects: [{ x: 0.1, y: 0.35, w: 0.25, h: 0.02 }], quote: "Remove claim", createdAt: "2026-12-30T00:00:00Z" },
      { id: "a5", kind: "areaHighlight", page: 1, color: "amber", rect: { x: 0.5, y: 0.1, w: 0.2, h: 0.1 }, createdAt: "2026-12-30T00:00:00Z" },
      { id: "a6", kind: "ink", page: 1, color: "blue", points: [{ x: 0.2, y: 0.5 }, { x: 0.3, y: 0.55 }, { x: 0.4, y: 0.52 }], strokeWidth: 2, createdAt: "2026-12-30T00:00:00Z" },
      { id: "a7", kind: "line", page: 1, color: "slate", start: { x: 0.1, y: 0.6 }, end: { x: 0.4, y: 0.6 }, strokeWidth: 2, createdAt: "2026-12-30T00:00:00Z" },
      { id: "a8", kind: "arrow", page: 1, color: "blue", start: { x: 0.2, y: 0.65 }, end: { x: 0.5, y: 0.72 }, strokeWidth: 2, createdAt: "2026-12-30T00:00:00Z" },
      { id: "a9", kind: "rect", page: 2, color: "blue", rect: { x: 0.15, y: 0.2, w: 0.5, h: 0.3 }, strokeWidth: 2, createdAt: "2026-12-30T00:00:00Z" },
      { id: "a10", kind: "ellipse", page: 2, color: "emerald", rect: { x: 0.2, y: 0.55, w: 0.2, h: 0.1 }, strokeWidth: 2, createdAt: "2026-12-30T00:00:00Z" },
      { id: "a11", kind: "note", page: 2, color: "amber", x: 0.7, y: 0.25, text: "Verify p-value in Table 2 — check df & exact tail", author: "Reviewer 2", createdAt: "2026-12-30T00:00:00Z" },
      { id: "a12", kind: "text", page: 1, color: "red", x: 0.2, y: 0.7, text: "Referee comment R2.1\nSecond line", fontSize: 12, createdAt: "2026-12-30T00:00:00Z" },
      { id: "a13", kind: "stamp", page: 2, color: "red", rect: { x: 0.55, y: 0.08, w: 0.3, h: 0.08 }, label: "PEER REVIEW", sublabel: "2026-12-30", createdAt: "2026-12-30T00:00:00Z" },
      { id: "a14", kind: "redaction", page: 2, color: "red", rect: { x: 0.1, y: 0.8, w: 0.3, h: 0.04 }, overlayText: "[REDACTED]", createdAt: "2026-12-30T00:00:00Z" },
      { id: "a15", kind: "signature", page: 1, color: "blue", rect: { x: 0.6, y: 0.82, w: 0.22, h: 0.07 }, dataUrl: TINY_PNG_DATA_URL, signerName: "Dr. A. Smith", createdAt: "2026-12-30T00:00:00Z" },
      { id: "a16", kind: "measure", page: 2, color: "blue", start: { x: 0.1, y: 0.9 }, end: { x: 0.3, y: 0.9 }, value: 42.5, unit: "µm", label: "42.5 µm", createdAt: "2026-12-30T00:00:00Z" },
    ];

    const burned = await exportAnnotatedPdf(base, annots);
    const header = new TextDecoder("latin1").decode(burned.subarray(0, 8));
    expect(header.startsWith("%PDF-")).toBe(true);
    expect(burned.byteLength).toBeGreaterThan(base.byteLength);

    const reloaded = await PDFDocument.load(burned);
    expect(reloaded.getPageCount()).toBe(2);
    // Verify ISO 32000 /Annots entry exists on page 2 for the sticky note
    expect(reloaded.getPage(1).node.Annots()).toBeDefined();

    // Verify bidirectional XFDF round-trip and Referee Markdown export
    const xfdf = exportAnnotationsXfdf(annots, "paper.pdf");
    expect(xfdf).toContain("<xfdf xmlns=\"http://ns.adobe.com/xfdf/\"");
    expect(xfdf).toContain("<squiggly ");
    expect(xfdf).toContain("<stamp ");

    const reimported = importAnnotationsXfdf(xfdf);
    expect(reimported.length).toBeGreaterThanOrEqual(8);
    expect(reimported.some(a => a.kind === "squiggly" && a.page === 1)).toBe(true);
    expect(reimported.some(a => a.kind === "stamp" && a.page === 2)).toBe(true);
    expect(reimported.some(a => a.kind === "redaction" && a.page === 2)).toBe(true);

    const reviewMd = exportRefereeSummaryMarkdown("Test Study", "smith2026", annots);
    expect(reviewMd).toContain("PEER REVIEW");
    expect(reviewMd).toContain("42.5 µm");
  });

  it("performs forensic rasterized redaction + strips metadata cleanly", async () => {
    const doc = await PDFDocument.create();
    doc.setAuthor("Secret Author");
    doc.setTitle("Confidential Submission");
    doc.addPage([612, 792]);
    doc.addPage([612, 792]);
    const src = await doc.save();

    const redacted = await applyForensicRedactionsToPdf(src, new Map([[1, TINY_PNG_BYTES]]), true);
    const loaded = await PDFDocument.load(redacted);
    expect(loaded.getPageCount()).toBe(2);
    expect(loaded.getAuthor() || "").toBe("");
    expect(loaded.getTitle() || "").toBe("");
    expect(loaded.catalog.get(PDFName.of("Metadata"))).toBeUndefined();
  });

  it("applies watermarks (diagonal & tiled), headers/footers/Bates, and CropBox trimming", async () => {
    const base = await makeBlankPdf(3);

    const wm = await applyWatermarkToPdf(base, { text: "DRAFT", tiled: true, pageRange: "1-2" });
    expect(wm.byteLength).toBeGreaterThan(base.byteLength);

    const bates = await applyHeaderFooterAndBates(wm, {
      headerRight: "{date}",
      footerCenter: "Page {page} of {total}",
      batesPrefix: "IRB-",
      batesStart: 10,
      batesDigits: 4,
      skipFirstPage: true,
    });
    expect(bates.byteLength).toBeGreaterThan(wm.byteLength);

    const cropped = await cropPdfPages(bates, { top: 10, bottom: 10, left: 10, right: 10, pageRange: "1, 3" });
    const loaded = await PDFDocument.load(cropped);
    const cb0 = loaded.getPage(0).getCropBox();
    const cb1 = loaded.getPage(1).getCropBox();
    expect(cb0.width).toBeCloseTo(612 * 0.8, 1);
    expect(cb0.height).toBeCloseTo(792 * 0.8, 1);
    expect(cb1.width).toBeCloseTo(612, 1);
  });

  it("reads, edits, and double-blind sanitizes PDF metadata", async () => {
    const base = await makeBlankPdf(1);
    const updated = await updatePdfMetadata(base, {
      title: "Neural Scaling",
      author: "Dr. Jane Doe",
      subject: "AI",
      keywords: "scaling, llm",
      creator: "Scientifica",
      producer: "pdf-lib",
    });
    const readBack = await readPdfMetadata(updated);
    expect(readBack.title).toBe("Neural Scaling");
    expect(readBack.author).toBe("Dr. Jane Doe");

    const sanitized = await updatePdfMetadata(updated, readBack, true);
    const readClean = await readPdfMetadata(sanitized);
    expect(readClean.author).toBe("");
    expect(readClean.title).toBe("");
  });

  it("inspects, fills, and flattens embedded AcroForm fields", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([612, 792]);
    const form = doc.getForm();
    const nameField = form.createTextField("pi_name");
    nameField.addToPage(page, { x: 50, y: 700, width: 200, height: 24 });
    const agreeBox = form.createCheckBox("coi_none");
    agreeBox.addToPage(page, { x: 50, y: 650, width: 16, height: 16 });
    const src = await doc.save();

    const fields = await inspectAcroFormFields(src);
    expect(fields.map(f => f.name)).toEqual(["pi_name", "coi_none"]);

    const filled = await fillAcroFormPdf(src, { pi_name: "Dr. A. Researcher", coi_none: true }, false);
    const afterFill = await inspectAcroFormFields(filled);
    expect(afterFill.find(f => f.name === "pi_name")?.value).toBe("Dr. A. Researcher");
    expect(afterFill.find(f => f.name === "coi_none")?.value).toBe(true);

    const flattened = await fillAcroFormPdf(src, { pi_name: "Dr. A. Researcher", coi_none: true }, true);
    const afterFlatten = await inspectAcroFormFields(flattened);
    expect(afterFlatten).toHaveLength(0);
  });

  it("organizes (reorder, rotate, blank insert, duplicate), merges & creates PDFs from images", async () => {
    const doc3 = await makeBlankPdf(3);
    const organized = await organizePdfPages(doc3, [
      { sourcePage: 0, rotateDelta: 0 }, // blank cover page
      { sourcePage: 3, rotateDelta: 90 },
      { sourcePage: 1, rotateDelta: 0 },
    ]);
    const loadedOrg = await PDFDocument.load(organized);
    expect(loadedOrg.getPageCount()).toBe(3);
    expect(loadedOrg.getPage(1).getRotation().angle).toBe(90);

    const doc2 = await makeBlankPdf(2);
    const merged = await mergePdfDocuments([organized, doc2]);
    const loadedMerged = await PDFDocument.load(merged);
    expect(loadedMerged.getPageCount()).toBe(5);

    const fromImg = await createPdfFromImages([
      { bytes: TINY_PNG_BYTES, mime: "image/png" },
      { bytes: TINY_PNG_BYTES, mime: "image/png" },
    ]);
    const loadedImg = await PDFDocument.load(fromImg);
    expect(loadedImg.getPageCount()).toBe(2);
  });

  it("embeds ISO 32000 /Outlines bookmarks, optimizes PDFs, and runs Journal Preflight (IEEE/Blind)", async () => {
    const doc = await PDFDocument.create();
    doc.setAuthor("Dr. Jane Doe");
    doc.setTitle("Experimental Preprint");
    doc.addPage([612, 792]);
    doc.addPage([612, 792]);
    const src = await doc.save();

    const outlined = await embedOutlinesIntoPdf(src, [
      { title: "1. Introduction", page: 1 },
      { title: "2. Results", page: 2 },
    ]);
    const reloaded = await PDFDocument.load(outlined);
    expect(reloaded.catalog.get(PDFName.of("Outlines"))).toBeDefined();
    expect(reloaded.catalog.get(PDFName.of("PageMode"))?.toString()).toBe("/UseOutlines");

    const preFail = await preflightPdfDocument(
      outlined,
      [{ page: 1, text: "Treatment yielded t(28) = 1.20, p = 0.012. Code at github.com/lab/repo." }],
      "blind"
    );
    expect(preFail.passed).toBe(false);
    expect(preFail.failCount).toBeGreaterThanOrEqual(2);

    const opt = await optimizePdfDocument(outlined, true);
    expect(opt.bytes.byteLength).toBeGreaterThan(200);
    const optDoc = await PDFDocument.load(opt.bytes);
    expect(optDoc.getPageCount()).toBe(2);
    expect(optDoc.getAuthor() || "").toBe("");

    const prePass = await preflightPdfDocument(
      opt.bytes,
      [{ page: 1, text: "Anonymous trial yielded t(28) = 2.41, p = 0.023." }],
      "blind"
    );
    expect(prePass.passed).toBe(true);
  });

  it("parses numbered & author-year PDF bibliographies and resolves inline citations & Figure/Table mentions", () => {
    const pages = [
      {
        page: 1,
        text: "Transformers [1] outperform RNNs as shown in Figure 2 and Table 1 (see also Vaswani et al., 2017).",
      },
      {
        page: 2,
        text: "Figure 2: Attention weights across heads.\nTable 1: Benchmark F1 scores across datasets.",
      },
      {
        page: 5,
        text: "References\n[1] Vaswani, A., Shazeer, N., et al. (2017). Attention Is All You Need. NeurIPS. 10.48550/arXiv.1706.03762\n[2] Nuijten, M. B., et al. (2016). Statcheck prevalence in psychology. Behav Res Methods. 10.3758/s13428-015-0664-2",
      },
    ];
    const refs = parseBibliographyFromPages(pages);
    expect(refs).toHaveLength(2);
    expect(refs[0]!.doi).toBe("10.48550/arXiv.1706.03762");

    const byNum = resolveInlineCitations("see [1, 2]", refs);
    expect(byNum).toHaveLength(2);

    const byAy = resolveInlineCitations("(Vaswani et al., 2017)", refs);
    expect(byAy).toHaveLength(1);
    expect(byAy[0]!.index).toBe(1);

    const fig = resolveFigureOrTableMention("as shown in Figure 2", pages);
    expect(fig?.page).toBe(2);
    expect(fig?.label).toBe("Figure 2");

    const tbl = resolveFigureOrTableMention("summarized in Table 1", pages);
    expect(tbl?.page).toBe(2);
    expect(tbl?.label).toBe("Table 1");
  });

  it("normalizes ligatures/hyphens, auto-detects headings, renders ELN/Rebuttal PDFs & merges bookmarked Reading Packets", async () => {
    expect(normalizePdfText("ef\uFB01cient algo-\nrithm \uFB02ow")).toBe("efficient algorithm flow");
    const headings = autoDetectPdfHeadings([
      { page: 1, text: "Abstract\nWe evaluate methods.\n1. Introduction\nBackground text." },
      { page: 2, text: "2.1 Methods\nFigure 1: Pipeline\nReferences\n[1] Smith 2026." },
    ]);
    expect(headings.map(h => h.title)).toEqual(["Abstract", "1. Introduction", "2.1 Methods", "References"]);

    const elnPdf = await renderLabEntryPdf({
      id: "e1",
      projectCode: "EXP-042",
      title: "Catalytic Kinetics Assay",
      authorName: "Dr. Researcher",
      hypothesis: "Lowering pH accelerates turnover by 2x.",
      hypothesisStatus: "Supported",
      protocolSteps: "Prepare 10 mM buffer at 37 C.",
      observations: "Observed 2.1x velocity increase across 12 replicates.",
      parameters: [{ id: "p1", key: "Temp", value: "37", unit: "C" }],
      supportingPubIDs: [],
      contradictingPubIDs: [],
      witnessSHA256: "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
      witnessedAt: "2026-12-31T00:00:00Z",
      updatedAt: "2026-12-31T00:00:00Z",
    });
    expect((await PDFDocument.load(elnPdf)).getPageCount()).toBeGreaterThanOrEqual(1);

    const rebPdf = await renderRebuttalPdf({
      id: "r1",
      manuscriptTitle: "Clean-Room Scientific Computing",
      targetJournal: "Nature Methods",
      roundLabel: "Revision 1",
      coverLetterOpening: "We thank the reviewers for constructive comments.",
      comments: [
        {
          id: "c1",
          reviewerLabel: "Reviewer 1",
          commentCode: "R1.1",
          severity: "Major",
          status: "Resolved",
          assignee: "Lead",
          reviewerComment: "Please provide survival curves.",
          authorResponse: "Added Kaplan-Meier and Log-Rank analysis in Fig. 4.",
          manuscriptChange: "Section 3.2 updated.",
          evidenceCitekeys: ["kaplan1958"],
        },
      ],
      updatedAt: "2026-12-31T00:00:00Z",
    });
    expect((await PDFDocument.load(rebPdf)).getPageCount()).toBeGreaterThanOrEqual(1);

    const packet = await mergeReadingPacketPdf([
      { title: "EXP-042 Witnessed Lab Record", bytes: elnPdf },
      { title: "Revision 1 Rebuttal Letter", bytes: rebPdf },
    ]);
    const packetDoc = await PDFDocument.load(packet);
    expect(packetDoc.getPageCount()).toBeGreaterThanOrEqual(2);
    expect(packetDoc.catalog.get(PDFName.of("Outlines"))).toBeDefined();
  });

  it("splits multi-page PDFs by custom range groups, exports extracted bibliography BibTeX & computes document stats", async () => {
    const tmpDoc = await PDFDocument.create();
    for (let i = 0; i < 5; i++) tmpDoc.addPage([612, 792]);
    const base = await tmpDoc.save();
    const splitParts = await splitPdfByRanges(base, [
      { label: "intro", pages: [1, 2] },
      { label: "methods", pages: [3, 4, 5] },
    ]);
    expect(splitParts).toHaveLength(2);
    expect(splitParts[0]!.pageCount).toBe(2);
    expect(splitParts[1]!.pageCount).toBe(3);
    expect((await PDFDocument.load(splitParts[1]!.bytes)).getPageCount()).toBe(3);

    const pages = [
      { page: 1, text: "Abstract\nFigure 1 shows speed. Table 1 reports F1.\n1. Introduction\nSee [1] and [2]." },
      {
        page: 2,
        text: "References\n[1] Vaswani, A. et al. (2017). Attention Is All You Need. NeurIPS. doi:10.48550/arXiv.1706.03762 arXiv:1706.03762\n[2] Jumper, J. et al. (2021). Highly accurate protein structure prediction with AlphaFold. Nature. 10.1038/s41586-021-03819-2",
      },
    ];
    const refs = parseBibliographyFromPages(pages);
    expect(refs).toHaveLength(2);
    expect(refs[0]!.titleGuess).toContain("Attention Is All You Need");
    const bib = exportParsedRefsBibTeX(refs);
    expect(bib).toContain("@misc{vaswani2017_1");
    expect(bib).toContain("10.1038/s41586-021-03819-2");

    const pub = parsedRefToPublication(refs[1]!, "smith2026");
    expect(pub.doi).toBe("10.1038/s41586-021-03819-2");
    expect(pub.year).toBe(2021);
    expect(pub.tags).toContain("cited-by:smith2026");

    const stats = computePdfDocumentStats(pages, refs);
    expect(stats.referenceCount).toBe(2);
    expect(stats.figureCount).toBe(1);
    expect(stats.tableCount).toBe(1);
    expect(stats.doiCount).toBe(2);
    expect(stats.headingCount).toBeGreaterThanOrEqual(2);

    // Regression guard: PDFs whose text objects omit hasEOL (single-line References block)
    const inlineRefs = parseBibliographyFromPages([
      {
        page: 3,
        text: "References [1] Vaswani, A. et al. (2017). Attention Is All You Need. NeurIPS. arXiv:1706.03762 [2] Nuijten, M. B. et al. (2016). Statcheck prevalence in psychology. Behav Res Methods. 10.3758/s13428-015-0664-2",
      },
    ]);
    expect(inlineRefs).toHaveLength(2);
    expect(inlineRefs[1]!.doi).toBe("10.3758/s13428-015-0664-2");
  });

  it("exports de-hyphenated Markdown and Word-compatible RTF from extracted PDF pages", () => {
    const md = exportPdfAsCleanMarkdown([{ pageNumber: 1, text: "self-\nattention across multi-\nhead layers." }], "Transformer");
    expect(md).toContain("# Transformer");
    expect(md).toContain("selfattention");
    expect(md).toContain("multihead");

    const rtf = exportPdfAsWordRtf([{ pageNumber: 1, text: "Results (p < 0.001)" }], "Transformer");
    expect(rtf.startsWith("{\\rtf1")).toBe(true);
    expect(rtf).toContain("Transformer");
    expect(rtf).toContain("Page 1");
  });
});
