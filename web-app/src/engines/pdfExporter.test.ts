import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { exportAnnotatedPdf, mergePdfDocuments, organizePdfPages } from "../components/pdf/pdfExporter";
import type { PageAnnotation } from "../components/pdf/pdfAnnotations";

async function makeBlankPdf(pageCount: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    doc.addPage([612, 792]);
  }
  return await doc.save();
}

describe("Acrobat-level binary PDF exporter & organizer", () => {
  it("burns highlights, underline, strikethrough, ink, rect, sticky note & text callouts into a valid PDF", async () => {
    const base = await makeBlankPdf(2);
    const annots: PageAnnotation[] = [
      {
        id: "a1",
        kind: "highlight",
        page: 1,
        color: "amber",
        rects: [{ x: 0.1, y: 0.15, w: 0.4, h: 0.03 }],
        quote: "Primary finding",
        createdAt: "2026-12-30T00:00:00Z",
      },
      {
        id: "a2",
        kind: "underline",
        page: 1,
        color: "emerald",
        rects: [{ x: 0.1, y: 0.25, w: 0.3, h: 0.02 }],
        quote: "Method note",
        createdAt: "2026-12-30T00:00:00Z",
      },
      {
        id: "a3",
        kind: "strikethrough",
        page: 1,
        color: "red",
        rects: [{ x: 0.1, y: 0.35, w: 0.25, h: 0.02 }],
        quote: "Remove claim",
        createdAt: "2026-12-30T00:00:00Z",
      },
      {
        id: "a4",
        kind: "ink",
        page: 1,
        color: "blue",
        points: [
          { x: 0.2, y: 0.5 },
          { x: 0.3, y: 0.55 },
          { x: 0.4, y: 0.52 },
        ],
        strokeWidth: 2,
        createdAt: "2026-12-30T00:00:00Z",
      },
      {
        id: "a5",
        kind: "rect",
        page: 2,
        color: "blue",
        rect: { x: 0.15, y: 0.2, w: 0.5, h: 0.3 },
        strokeWidth: 2,
        createdAt: "2026-12-30T00:00:00Z",
      },
      {
        id: "a6",
        kind: "note",
        page: 2,
        color: "amber",
        x: 0.7,
        y: 0.25,
        text: "Verify p-value in Table 2 — check df",
        createdAt: "2026-12-30T00:00:00Z",
      },
      {
        id: "a7",
        kind: "text",
        page: 2,
        color: "red",
        x: 0.2,
        y: 0.7,
        text: "Referee comment R2.1",
        fontSize: 12,
        createdAt: "2026-12-30T00:00:00Z",
      },
    ];

    const burned = await exportAnnotatedPdf(base, annots);
    const header = new TextDecoder("latin1").decode(burned.subarray(0, 8));
    expect(header.startsWith("%PDF-")).toBe(true);
    expect(burned.byteLength).toBeGreaterThan(base.byteLength);

    const reloaded = await PDFDocument.load(burned);
    expect(reloaded.getPageCount()).toBe(2);
  });

  it("reorders, rotates individually, deletes, extracts, and merges PDF documents accurately", async () => {
    const doc3 = await makeBlankPdf(3);
    const organized = await organizePdfPages(doc3, [
      { sourcePage: 3, rotateDelta: 90 },
      { sourcePage: 1, rotateDelta: 0 },
    ]);
    const loadedOrg = await PDFDocument.load(organized);
    expect(loadedOrg.getPageCount()).toBe(2);
    expect(loadedOrg.getPage(0).getRotation().angle).toBe(90);
    expect(loadedOrg.getPage(1).getRotation().angle).toBe(0);

    const doc2 = await makeBlankPdf(2);
    const merged = await mergePdfDocuments([organized, doc2]);
    const loadedMerged = await PDFDocument.load(merged);
    expect(loadedMerged.getPageCount()).toBe(4);
  });
});
