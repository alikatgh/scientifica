// Copyright (c) 2026 Aulenor LLC. All rights reserved.
import { describe, expect, it } from "vitest";
import {
  buildSourceProvenance,
  detectBibliographyRowAtSpan,
  extractQuotedPaperTitles,
  scoreTitleSimilarity,
  verifyPdfIdentity,
  type TextSpanBox,
} from "./legacyParity";
import type { Publication } from "./types";

describe("legacyParity engines", () => {
  it("detects hovered/clicked bibliography rows across wrapped lines and 2-column layouts", () => {
    const spans: TextSpanBox[] = [
      { text: "References", left: 40, top: 40, width: 80, height: 12, right: 120, bottom: 52 },
      { text: "[1] Vaswani, A. et al.", left: 40, top: 70, width: 140, height: 10, right: 180, bottom: 80 },
      { text: "Attention Is All You Need. NeurIPS 2017.", left: 52, top: 84, width: 170, height: 10, right: 222, bottom: 94 },
      { text: "[2] Jumper, J. et al.", left: 40, top: 102, width: 130, height: 10, right: 170, bottom: 112 },
      { text: "Highly accurate protein structure prediction.", left: 52, top: 116, width: 180, height: 10, right: 232, bottom: 126 },
    ];
    // Clicking the wrapped continuation line of [1] must resolve to reference index 1 and include both spans
    const hit = detectBibliographyRowAtSpan(spans, 2, true);
    expect(hit).not.toBeNull();
    expect(hit?.index).toBe(1);
    expect(hit?.spanIndices).toEqual([1, 2]);

    const hit2 = detectBibliographyRowAtSpan(spans, 4, true);
    expect(hit2?.index).toBe(2);
    expect(hit2?.spanIndices).toEqual([3, 4]);
  });

  it("verifies PDF identity and flags wrong-article PDFs", () => {
    expect(
      verifyPdfIdentity(
        "Nature 2021 doi: 10.1038/s41586-021-03819-2 Highly accurate protein structure prediction with AlphaFold",
        "10.1038/s41586-021-03819-2",
        "Highly accurate protein structure prediction with AlphaFold"
      )
    ).toBe("matched");

    expect(
      verifyPdfIdentity(
        "Unrelated manuscript 10.1126/science.1234567",
        "10.1038/s41586-021-03819-2",
        "Highly accurate protein structure prediction with AlphaFold"
      )
    ).toBe("mismatch");

    expect(
      verifyPdfIdentity(
        "Low quality OCR with no DOI",
        "10.1038/s41586-021-03819-2",
        "Highly accurate protein structure prediction with AlphaFold"
      )
    ).toBe("review");
  });

  it("extracts quoted paper titles from AI answers and scores search similarity", () => {
    const md = `This builds directly on "Attention Is All You Need" [p. 2] and “Highly Accurate Protein Structure Prediction with AlphaFold” [p. 5].`;
    const titles = extractQuotedPaperTitles(md);
    expect(titles).toEqual([
      "Attention Is All You Need",
      "Highly Accurate Protein Structure Prediction with AlphaFold",
    ]);
    expect(scoreTitleSimilarity("Attention Is All You Need", "Attention is all you need")).toBe(1);
    expect(scoreTitleSimilarity("Attention Is All You Need", "Quantum Chromodynamics Lattice Review")).toBe(0);
  });

  it("builds verified source provenance links", () => {
    const pub: Publication = {
      id: "p1",
      title: "Attention Is All You Need",
      authors: "Vaswani, A.",
      year: 2017,
      venue: "NeurIPS",
      doi: "10.48550/arXiv.1706.03762",
      arxivID: "1706.03762",
      citekey: "vaswani2017attention",
      abstractText: "",
      tags: ["cited-by:jumper2021"],
      isFavorite: false,
      inReadingQueue: false,
      integrityStatus: "verified",
      integrityNote: "",
      evidence: { researchQuestion: "", method: "", datasetOrCohort: "", keyResult: "", limitations: "" },
      notes: "",
      createdAt: "2026-01-01T00:00:00Z",
      hasLocalPDF: true,
    };
    const prov = buildSourceProvenance(pub);
    expect(prov.origin).toContain("bibliography");
    expect(prov.links.some(l => l.label === "DOI record")).toBe(true);
    expect(prov.links.some(l => l.label === "arXiv PDF")).toBe(true);
  });
});
