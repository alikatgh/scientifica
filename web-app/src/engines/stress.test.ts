// Copyright (c) 2026 Aulenor LLC. All rights reserved.
import { describe, expect, it } from "vitest";
import {
  adjustPValues,
  analyze2x2,
  analyzeDNA,
  analyzeFormula,
  analyzeInfoTheory,
  analyzeProtein,
  canonicalLabEntryHash,
  cohensKappa,
  computeROCAUC,
  contingency2x2Exact,
  correlationAndRegression,
  derSimonianLaird,
  eggerBiasTest,
  estimateTransformerVRAM,
  evaluateInlineConversion,
  exportBlandAltmanSVG,
  exportRebuttalLaTeX,
  grimTest,
  kaplanMeierLogRank,
  mannWhitneyU,
  needlemanWunsch,
  oneWayANOVA,
  oneWayANOVATukey,
  pairedTWilcoxonBlandAltman,
  parseNumbers,
  searchOmniCatalog,
  welchTTest,
} from "./scientificMath";
import {
  detectDuplicateGroups,
  exportCSLJSON,
  exportEvidenceCSV,
  exportEvidenceLaTeX,
  exportHighlightsMarkdown,
  exportRIS,
  formatCitation,
  formatCitationHTML,
  mergePublications,
  parseBibTeX,
  parseCSLJSON,
  parseRIS,
  scanManuscriptCitations,
} from "./parityEngines";
import type { LabEntry, Publication, ScreeningRecord } from "./types";

function makePub(i: number, overrides: Partial<Publication> = {}): Publication {
  return {
    id: `pub-${i}`,
    title: `Study ${i}: Extreme Scale Benchmarking & Verification`,
    authors: `Doe, J.; Smith, A. B.`,
    year: 2020 + (i % 7),
    venue: "Nature Methods",
    doi: `10.1000/stress.${i}`,
    citekey: `doe${2020 + (i % 7)}study${i}`,
    abstractText: "Abstract body.",
    tags: ["stress", "benchmark"],
    isFavorite: false,
    inReadingQueue: false,
    integrityStatus: "verified",
    evidence: {
      researchQuestion: "RQ",
      method: "RCT",
      datasetOrCohort: "n=1000",
      keyResult: "p < 0.001",
      limitations: "None",
    },
    notes: "",
    createdAt: "2026-12-29T00:00:00Z",
    ...overrides,
  };
}

describe("Web PWA EXTREME stress, fuzzing & ReDoS suite", () => {
  it("survives adversarial chemical formulas (deep nesting, huge multipliers, overflow, garbage)", () => {
    const hostile = [
      "",
      "   ",
      "((((((((((H2O)999)999)999)999)999))))))))))",
      "H999999999999999999999999999999",
      "(".repeat(100) + "H2O" + ")".repeat(100),
      "H2O".repeat(1000),
      "NaCl0",
      "0H2O",
      "Fe(CN]6",
      "((H2O)",
      "H2O))",
      "__proto__",
      "constructor",
      "Xx2O3",
    ];
    const t0 = performance.now();
    for (const f of hostile) {
      const res = analyzeFormula(f);
      if (res) {
        expect(Number.isFinite(res.molarMass)).toBe(true);
        expect(res.molarMass).toBeGreaterThan(0);
      }
    }
    expect(performance.now() - t0).toBeLessThan(100);
    // Valid nested hydrate still works
    const hydrate = analyzeFormula("CuSO4·5H2O");
    expect(hydrate).not.toBeNull();
    expect(hydrate!.molarMass).toBeCloseTo(249.68, 1);
  });

  it("handles NaN/Infinity/zero-variance/massive arrays across all biostatistics engines without NaN leakage", () => {
    expect(welchTTest([NaN, Infinity, 1], [2, 3])).toBeNull();
    expect(welchTTest([5, 5, 5], [5, 5, 5])).toBeNull();
    expect(welchTTest([], [])).toBeNull();

    // 20,000-sample Welch t-test performance & finite result
    const bigA = Array.from({ length: 10_000 }, (_, i) => 10 + (i % 7) * 0.1);
    const bigB = Array.from({ length: 10_000 }, (_, i) => 12 + (i % 5) * 0.1);
    const t0 = performance.now();
    const bigRes = welchTTest(bigA, bigB);
    expect(bigRes).not.toBeNull();
    expect(Number.isFinite(bigRes!.t)).toBe(true);
    expect(Number.isFinite(bigRes!.p)).toBe(true);
    expect(performance.now() - t0).toBeLessThan(150);

    expect(derSimonianLaird([{ id: "1", label: "a", effect: NaN, se: 0.1 }, { id: "2", label: "b", effect: 1, se: Infinity }])).toBeNull();
    expect(oneWayANOVA([[NaN, 1], [2, Infinity]])).toBeNull();
    expect(oneWayANOVA([[5, 5, 5], [5, 5, 5]])).toBeNull();

    const adj = adjustPValues([
      { label: "nan", p: NaN },
      { label: "inf", p: Infinity },
      { label: "neg", p: -5 },
      { label: "ok", p: 0.01 },
      { label: "big", p: 5 },
    ]);
    expect(adj).toHaveLength(3);
    for (const r of adj) {
      expect(r.bhFDR).toBeGreaterThanOrEqual(0);
      expect(r.bhFDR).toBeLessThanOrEqual(1);
    }

    expect(analyze2x2(NaN, 1, 1, 1)).toBeNull();
    expect(analyze2x2(-1, 2, 3, 4)).toBeNull();
    expect(analyze2x2(0, 0, 0, 0)).toBeNull();
    // Huge N 2x2 table must finish instantly via chi-square fallback (never hang!)
    const t2 = performance.now();
    const huge2x2 = analyze2x2(500_000, 10_000, 12_000, 478_000);
    expect(huge2x2).not.toBeNull();
    expect(Number.isFinite(huge2x2!.fisherP)).toBe(true);
    expect(performance.now() - t2).toBeLessThan(50);

    expect(grimTest(NaN, 10)).toBeNull();
    expect(grimTest(3.45, 0)).toBeNull();
    expect(grimTest(3.45, -5)).toBeNull();
    expect(grimTest(3.45, 10.5)).toBeNull();
    expect(grimTest(3.45, 10, 99)).toBeNull();

    expect(analyzeInfoTheory([NaN, -1], [1, 1])).toBeNull();
    const vram = estimateTransformerVRAM(NaN, -2, Infinity);
    expect(Number.isFinite(vram.infGB)).toBe(true);
    expect(parseNumbers("1, 2, , NaN, Infinity, -3.5, foo")).toEqual([1, 2, -3.5]);
  });

  it("handles huge DNA/protein sequences, short oligos (Wallace Tm), and degenerate alignments safely", () => {
    const shortDna = analyzeDNA("ATGCGTAC", NaN);
    expect(shortDna).not.toBeNull();
    expect(shortDna!.saltTmC).toBe(24); // 2*(4) + 4*(4)

    // 50,000-nt sequence should not blow up analyzeDNA or needlemanWunsch
    const giantDna = "ATGC".repeat(12_500);
    const t0 = performance.now();
    const d = analyzeDNA(giantDna);
    const nw = needlemanWunsch(giantDna, "GCTA".repeat(12_500));
    const prot = analyzeProtein("MKWVTFISLLFLFSSAYS".repeat(200));
    expect(d!.length).toBe(50_000);
    expect(nw!.alignedA.length).toBeGreaterThan(0);
    expect(Number.isFinite(prot!.pI)).toBe(true);
    expect(performance.now() - t0).toBeLessThan(300);
  });

  it("resists ReDoS on 50,000-char pathological manuscripts & malformed BibTeX/RIS/CSL-JSON", () => {
    const pubs = Array.from({ length: 100 }, (_, i) => makePub(i));

    // Classic ReDoS attack on unclosed Pandoc bracket with thousands of @a tokens
    const evilManuscript = "[" + "@a ".repeat(20_000) + "\\cite{doe2020study0}";
    const t0 = performance.now();
    const findings = scanManuscriptCitations(evilManuscript, pubs);
    expect(performance.now() - t0).toBeLessThan(150);
    expect(findings.some(f => f.citekey === "doe2020study0" && f.status === "matched")).toBe(true);

    // Malformed CSL-JSON with nulls, numeric IDs, string authors, wrong types
    const hostileCSL = JSON.stringify([
      null,
      42,
      "string-item",
      { id: 12345, title: "Numeric ID Paper", author: "NotAnArray", issued: { "date-parts": "2025" } },
      { id: "ok1", title: "Valid Paper", author: [null, { family: "Curie", given: "Marie" }], issued: { "date-parts": [[1903]] } },
    ]);
    const parsedCSL = parseCSLJSON(hostileCSL);
    expect(parsedCSL).toHaveLength(2);
    expect(parsedCSL[0]!.citekey).toBe("12345");
    expect(parsedCSL[1]!.year).toBe(1903);

    // Unclosed BibTeX braces + prototype pollution keys + 1,000 entries stress
    const bibChunks = [
      "@article{proto, __proto__ = {bad}, constructor = {bad}, title = {Safe Paper}, author = {Alice and Bob}, year = {2026}}",
      "@article{unclosed, title = {Missing closing brace",
    ];
    for (let i = 0; i < 1000; i++) {
      bibChunks.push(`@article{k${i}, title={Paper ${i}}, author={Author ${i}}, year={2024}, doi={10.1000/b.${i}}}`);
    }
    const t1 = performance.now();
    const parsedBib = parseBibTeX(bibChunks.join("\n"));
    expect(parsedBib.length).toBeGreaterThanOrEqual(1001);
    expect(performance.now() - t1).toBeLessThan(500);
    expect(({} as Record<string, unknown>).bad).toBeUndefined();

    // Roundtrip RIS & CSL-JSON & duplicate detection on 2,000 papers
    const twoThousand = Array.from({ length: 2000 }, (_, i) =>
      makePub(i, { doi: i % 100 === 0 ? "10.1000/shared-dup" : `10.1000/uniq.${i}` }),
    );
    const t2 = performance.now();
    const dups = detectDuplicateGroups(twoThousand);
    expect(dups.length).toBe(1);
    expect(dups[0]!.publications.length).toBe(20);
    expect(performance.now() - t2).toBeLessThan(200);

    const risText = exportRIS(pubs.slice(0, 50));
    expect(parseRIS(risText)).toHaveLength(50);
    const cslText = exportCSLJSON(pubs.slice(0, 50));
    expect(parseCSLJSON(cslText)).toHaveLength(50);
  });

  it("handles XSS/LaTeX-injection payloads in exporters, 2,000-paper Omni-Search, and 5,000-record Cohen's Kappa", async () => {
    const xssPub = makePub(1, {
      title: 'Title with <script>alert(1)</script> & 100% $x^2_0$ #1 {braces} \\cmd ~tilde',
      authors: 'O\'Connor, "Bob" <img onerror=1>',
    });
    const html = formatCitationHTML(xssPub, "APA 7th");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img ");
    expect(formatCitation(xssPub, "IEEE")).toContain("Title with");

    const latex = exportEvidenceLaTeX([xssPub]);
    expect(latex).toContain("\\textbackslash{}cmd");
    expect(latex).toContain("\\&");
    expect(latex).toContain("\\%");
    expect(latex).toContain("\\$");
    expect(latex).toContain("\\#");
    expect(latex).toContain("\\textasciicircum{}");
    expect(latex).toContain("\\textasciitilde{}");

    const csv = exportEvidenceCSV([xssPub]);
    expect(csv).toContain('""Bob""');

    const md = exportHighlightsMarkdown(xssPub, [
      { id: "h1", publicationID: xssPub.id, pageNumber: 2, quote: "Line 1\nLine 2", note: "Note", color: "amber", createdAt: "2026-01-01" },
    ]);
    expect(md).toContain("> Line 1\n> Line 2");

    const merged = mergePublications(
      makePub(1, { integrityStatus: "verified", notes: "A" }),
      makePub(2, { integrityStatus: "retracted", notes: "B", hasLocalPDF: true, localPDFName: "paper.pdf" }),
    );
    expect(merged.integrityStatus).toBe("retracted");
    expect(merged.hasLocalPDF).toBe(true);
    expect(merged.notes).toContain("A");
    expect(merged.notes).toContain("B");

    const rebuttalTex = exportRebuttalLaTeX({
      id: "r1",
      manuscriptTitle: "100% Safe & #1 $x^2$ ~ \\raw",
      targetJournal: "Nature",
      roundLabel: "R1",
      coverLetterOpening: "Dear Editor,",
      updatedAt: "2026-01-01",
      comments: [
        {
          id: "c1",
          reviewerLabel: "R1",
          commentCode: "R1.1",
          severity: "Major",
          status: "Resolved",
          assignee: "Alice",
          reviewerComment: "Check _subscript_ & {braces}",
          authorResponse: "Fixed 50% of cases.",
          manuscriptChange: "Page 4",
          evidenceCitekeys: ["doe2020study1"],
        },
      ],
    });
    expect(rebuttalTex).toContain("\\textbackslash{}raw");
    expect(rebuttalTex).toContain("\\_subscript\\_");

    // 5,000-record PRISMA Cohen's Kappa
    const records: ScreeningRecord[] = Array.from({ length: 5000 }, (_, i) => ({
      publicationID: `pub-${i}`,
      stage: "Full-Text Eligibility",
      finalDecision: i % 3 === 0 ? "Exclude" : "Include",
      updatedAt: "2026-01-01",
      votes: [
        { id: `va-${i}`, reviewerName: "Dr. Alice", decision: i % 3 === 0 ? "Exclude" : "Include", rationale: "", votedAt: "2026-01-01" },
        { id: `vb-${i}`, reviewerName: "dr. bob", decision: i % 3 === 0 ? "Exclude" : "Include", rationale: "", votedAt: "2026-01-01" },
      ],
    }));
    const t0 = performance.now();
    const k = cohensKappa(records, "dr. alice", "DR. BOB");
    expect(k?.kappa).toBeCloseTo(1.0, 5);
    expect(performance.now() - t0).toBeLessThan(100);

    // 2,000-paper Omni-Search + unit conversions
    const library = Array.from({ length: 2000 }, (_, i) => makePub(i));
    const t1 = performance.now();
    const hits = searchOmniCatalog("study 1999", library);
    expect(hits.some(h => h.id === "paper:pub-1999")).toBe(true);
    expect(performance.now() - t1).toBeLessThan(100);

    expect(evaluateInlineConversion("532nm to eV")?.result).toBeCloseTo(2.3305, 3);
    expect(evaluateInlineConversion("10 in to cm")?.result).toBeCloseTo(25.4, 5);
    expect(evaluateInlineConversion("0 C to F")?.result).toBeCloseTo(32, 5);
    expect(evaluateInlineConversion("nonsense to bogus")).toBeNull();

    // Deterministic SHA-256 ELN seal regardless of parameter order
    const baseEntry: LabEntry = {
      id: "eln-1",
      projectCode: "EXP-01",
      title: "Assay",
      authorName: "Alice",
      hypothesis: "H1",
      hypothesisStatus: "Supported",
      protocolSteps: "Step 1",
      observations: "Obs 1",
      parameters: [
        { id: "p1", key: "temp", value: "37", unit: "C" },
        { id: "p2", key: "pH", value: "7.4", unit: "" },
      ],
      supportingPubIDs: ["b", "a"],
      contradictingPubIDs: [],
      updatedAt: "2026-01-01",
    };
    const h1 = await canonicalLabEntryHash(baseEntry);
    const h2 = await canonicalLabEntryHash({
      ...baseEntry,
      parameters: [...baseEntry.parameters].reverse(),
      supportingPubIDs: ["a", "b"],
    });
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
  });

  it("matches golden cross-runtime biostats parity benchmarks (Rust/Swift/Kotlin/TS) and guards degenerate edge cases", () => {
    const studies = [
      { id: "1", label: "Chen", effect: 0.42, se: 0.14 },
      { id: "2", label: "Patel", effect: 0.58, se: 0.18 },
      { id: "3", label: "Lindqvist", effect: 0.25, se: 0.12 },
      { id: "4", label: "Okonkwo", effect: 0.61, se: 0.16 },
    ];
    const eg = eggerBiasTest(studies)!;
    expect(eg.intercept).toBeCloseTo(6.39634, 3);
    expect(eg.se).toBeCloseTo(1.65054, 3);
    expect(eg.tStat).toBeCloseTo(3.8753, 3);
    expect(eg.pTwoTailed).toBeCloseTo(0.0606, 3);

    const mw = mannWhitneyU([12, 14, 14, 18, 21], [7, 9, 10, 14, 11])!;
    expect(mw.uStat).toBeCloseTo(2.0, 6);
    expect(mw.zScore).toBeCloseTo(2.22026, 3);
    expect(mw.pTwoTailed).toBeCloseTo(0.0264, 3);
    expect(mw.rankBiserialR).toBeCloseTo(0.84, 5);
    expect(mw.tieCorrection).toBeCloseTo(0.97576, 4);

    const reg = correlationAndRegression([1, 2, 3, 4, 5, 6], [2.1, 3.9, 6.2, 8.1, 9.8, 12.2])!;
    expect(reg.slope).toBeCloseTo(2.00286, 4);
    expect(reg.intercept).toBeCloseTo(0.04, 4);
    expect(reg.slopeCI95Low).toBeCloseTo(1.88103, 3);
    expect(reg.slopeCI95High).toBeCloseTo(2.12468, 3);
    expect(reg.pearsonR).toBeCloseTo(0.99904, 4);

    const anova = oneWayANOVATukey([
      { label: "Control", values: [10.0, 10.5, 9.8, 10.2] },
      { label: "Low", values: [12.1, 12.5, 11.9, 12.3] },
      { label: "High", values: [16.2, 15.8, 16.5, 16.0] },
    ])!;
    expect(anova.f).toBeCloseTo(454.7857, 2);
    expect(anova.eta2).toBeCloseTo(0.9902, 3);
    expect(anova.pairwise[0]!.tukeyQ).toBeCloseTo(14.522, 2);

    // Exact 2x2 Fisher + Chi2 + Woolf OR / Katz RR 95% CIs
    const c2 = contingency2x2Exact(18, 7, 6, 19)!;
    expect(c2.fisherExactP).toBeCloseTo(0.0015672, 5);
    expect(c2.chi2Pearson).toBeCloseTo(11.5385, 3);
    expect(c2.oddsRatio).toBeCloseTo(8.14286, 3);
    expect(c2.orCI95Low).toBeCloseTo(2.294, 2);
    expect(c2.riskRatio).toBeCloseTo(3.0, 6);
    expect(c2.haldaneCorrected).toBe(false);
    const cz = contingency2x2Exact(10, 0, 2, 8)!;
    expect(cz.haldaneCorrected).toBe(true);
    expect(Number.isFinite(cz.orCI95High)).toBe(true);

    // Paired t-test, Wilcoxon Signed-Rank & Bland-Altman (+ SVG export)
    const pre = [100, 110, 120, 130, 140, 150, 160, 170];
    const post = [104, 115, 126, 134, 146, 155, 166, 174];
    const pa = pairedTWilcoxonBlandAltman(pre, post)!;
    expect(pa.meanDiff).toBeCloseTo(5.0, 9);
    expect(pa.tStat).toBeCloseTo(15.27525, 3);
    expect(pa.wilcoxonWPlus).toBeCloseTo(36.0, 9);
    expect(pa.wilcoxonP).toBeCloseTo(0.013213, 4);
    expect(pa.baLoaLow).toBeCloseTo(3.1854, 3);
    expect(pa.baLoaHigh).toBeCloseTo(6.8146, 3);
    const baSvg = exportBlandAltmanSVG(pre.map((v, i) => ({ pre: v, post: post[i]! })), pa);
    expect(baSvg).toContain("Bland–Altman Agreement");

    // Degenerate edge cases return null cleanly
    expect(contingency2x2Exact(0, 0, 0, 0)).toBeNull();
    expect(pairedTWilcoxonBlandAltman([1], [2])).toBeNull();
    expect(eggerBiasTest(studies.slice(0, 2))).toBeNull();
    expect(mannWhitneyU([5, 5], [5, 5])).toBeNull();
    expect(correlationAndRegression([1, 1, 1], [2, 3, 4])).toBeNull();
    expect(computeROCAUC([{ score: 0.9, positive: true }, { score: 0.8, positive: true }])).toBeNull();
    expect(kaplanMeierLogRank([{ time: -1, event: true, group: 0 }])).toBeNull();
  });
});
