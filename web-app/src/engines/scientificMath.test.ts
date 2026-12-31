import { describe, expect, it } from "vitest";
import { ELEMENTS, CODATA_2022, UNITS, TOTAL_INDEXED_CAPABILITIES } from "./scientificData";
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
  correlationAndRegression,
  derSimonianLaird,
  eggerBiasTest,
  estimateTransformerVRAM,
  evaluateInlineConversion,
  exportForestPlotSVG,
  exportFunnelPlotSVG,
  exportKaplanMeierSVG,
  exportRegressionSVG,
  exportRocSVG,
  grimTest,
  kaplanMeierLogRank,
  mannWhitneyU,
  needlemanWunsch,
  oneWayANOVA,
  oneWayANOVATukey,
  parseNumbers,
  searchOmniCatalog,
  welchTTest,
} from "./scientificMath";
import type { LabEntry, ScreeningRecord } from "./types";

describe("Scientifica Web 510+ Scientific Engines", () => {
  it("indexes 510+ real offline capabilities and parses nested/hydrate formulas", () => {
    expect(ELEMENTS).toHaveLength(118);
    expect(CODATA_2022.length).toBeGreaterThanOrEqual(45);
    expect(UNITS.length).toBeGreaterThanOrEqual(100);
    expect(TOTAL_INDEXED_CAPABILITIES).toBeGreaterThanOrEqual(500);

    const hydrate = analyzeFormula("CuSO4·5H2O");
    expect(hydrate?.molarMass).toBeCloseTo(249.68, 1);
    const caoh2 = analyzeFormula("Ca(OH)2");
    expect(caoh2?.molarMass).toBeCloseTo(74.093, 2);
  });

  it("converts dimensional units, photon dispersion, DNA/protein, and pairwise alignment", () => {
    expect(evaluateInlineConversion("37 C to K")?.result).toBeCloseTo(310.15, 5);
    expect(evaluateInlineConversion("532 nm to eV")?.result).toBeCloseTo(2.3305, 3);

    const dna = analyzeDNA("ATGGCCATTGTAATGGGCCGCTGAAAGGGTGCCCGATAG");
    expect(dna?.length).toBe(39);
    expect(dna?.frame1.startsWith("MAIVMGR*")).toBe(true);

    const prot = analyzeProtein("MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQAPILSRVGDGTQDNLSG");
    expect(prot?.mw).toBeGreaterThan(5000);
    expect(prot?.pI).toBeGreaterThan(6);

    const aln = needlemanWunsch("GATTACA", "GCATGCU");
    expect(aln?.alignedA.length).toBe(aln?.alignedB.length);
  });

  it("verifies Welch t, BH-FDR, DerSimonian-Laird, ANOVA, Fisher Exact, Info Theory, VRAM & GRIM", async () => {
    const w = welchTTest([12.4, 13.1, 11.8, 14.0, 12.9], [10.2, 9.8, 11.1, 10.5, 9.9])!;
    expect(w.p).toBeLessThan(0.01);
    expect(w.cohensD).toBeGreaterThan(2.0);

    const adj = adjustPValues([{ label: "A", p: 0.004 }, { label: "B", p: 0.04 }, { label: "C", p: 0.40 }]);
    expect(adj[0]!.bhFDR).toBeCloseTo(0.012, 4);

    const meta = derSimonianLaird([
      { id: "1", label: "A", effect: 0.42, se: 0.14 },
      { id: "2", label: "B", effect: 0.58, se: 0.18 },
      { id: "3", label: "C", effect: 0.25, se: 0.12 },
    ])!;
    expect(meta.randomEffect).toBeGreaterThan(0.3);
    expect(meta.p).toBeLessThan(0.01);

    const anova = oneWayANOVA([[10, 11, 12], [15, 16, 17], [20, 21, 22]])!;
    expect(anova.p).toBeLessThan(0.001);

    const diag = analyze2x2(3, 1, 1, 3)!;
    expect(diag.fisherP).toBeCloseTo(0.4857, 3);

    const info = analyzeInfoTheory([0.5, 0.5], [0.25, 0.75])!;
    expect(info.hP).toBeCloseTo(1.0, 5);
    expect(estimateTransformerVRAM(14, 2, 8192).weightsGB).toBeGreaterThan(25);

    expect(grimTest(3.45, 18)?.isPossible).toBe(false);
    expect(grimTest(3.44, 18)?.isPossible).toBe(true);

    const recs: ScreeningRecord[] = Array.from({ length: 10 }, (_, i) => ({
      publicationID: `p-${i}`,
      stage: "Title & Abstract",
      finalDecision: "Undecided",
      updatedAt: "2026-12-29T00:00:00Z",
      votes: [
        { id: `a-${i}`, reviewerName: "A", decision: i < 6 ? "Include" : "Exclude", rationale: "", votedAt: "" },
        { id: `b-${i}`, reviewerName: "B", decision: i < 5 || i === 6 ? "Include" : "Exclude", rationale: "", votedAt: "" },
      ],
    }));
    expect(cohensKappa(recs, "A", "B")?.kappa).toBeCloseTo(0.5833, 3);

    const entry: LabEntry = {
      id: "e1", projectCode: "EXP-1", title: "Assay", authorName: "Dr. A",
      hypothesis: "H1", hypothesisStatus: "Supported", protocolSteps: "Step 1",
      observations: "Result", parameters: [], supportingPubIDs: [], contradictingPubIDs: [],
      updatedAt: "2026-12-29T00:00:00Z",
    };
    const h1 = await canonicalLabEntryHash(entry);
    const h2 = await canonicalLabEntryHash({ ...entry, observations: "Tampered" });
    expect(h1).toHaveLength(64);
    expect(h1).not.toBe(h2);

    expect(searchOmniCatalog("MW H2SO4").length).toBeGreaterThan(0);
    expect(searchOmniCatalog("grim 3.45 18").length).toBeGreaterThan(0);
  });

  it("prevents parseNumbers zero-injection, inch/rad collisions, bad brackets, and large-N Fisher freezes", () => {
    expect(parseNumbers(" 12.4, 13.1, , 14.0 \n ")).toEqual([12.4, 13.1, 14.0]);
    expect(parseNumbers("   ")).toEqual([]);

    expect(evaluateInlineConversion("10 in to cm")?.result).toBeCloseTo(25.4, 3);
    expect(evaluateInlineConversion("532nm to eV")?.result).toBeCloseTo(2.3305, 3);
    expect(evaluateInlineConversion("3.14159265 rad to deg")?.result).toBeCloseTo(180, 2);

    expect(analyzeFormula("Ca(OH]2")).toBeNull();
    expect(analyzeFormula("H0O")).toBeNull();

    const big2x2 = analyze2x2(250000, 10000, 15000, 225000);
    expect(big2x2).not.toBeNull();
    expect(big2x2!.fisherP).toBeLessThan(0.001);
  });

  it("computes exact tie-aware ROC-AUC (Hanley-McNeil SE) and Kaplan-Meier Log-Rank survival", () => {
    const roc = computeROCAUC([
      { score: 0.95, positive: true },
      { score: 0.88, positive: true },
      { score: 0.72, positive: true },
      { score: 0.61, positive: false },
      { score: 0.55, positive: true },
      { score: 0.42, positive: false },
      { score: 0.30, positive: false },
      { score: 0.12, positive: false },
    ])!;
    expect(roc.auc).toBeCloseTo(0.9375, 5);
    expect(roc.seHanleyMcNeil).toBeGreaterThan(0);
    expect(roc.optimalYoudenJ).toBeGreaterThanOrEqual(0.74);

    const km = kaplanMeierLogRank([
      { time: 2, event: true, group: 0 },
      { time: 3, event: true, group: 0 },
      { time: 5, event: true, group: 0 },
      { time: 6, event: false, group: 0 },
      { time: 7, event: true, group: 0 },
      { time: 12, event: true, group: 1 },
      { time: 15, event: false, group: 1 },
      { time: 18, event: true, group: 1 },
      { time: 22, event: false, group: 1 },
      { time: 25, event: true, group: 1 },
    ])!;
    expect(km.groupA.medianSurvival).toBe(5);
    expect(km.logRankChi2).toBeGreaterThan(5);
    expect(km.logRankP).toBeLessThan(0.025);
    expect(km.hazardRatioApprox).toBeLessThan(0.4);

    // Verify standalone publication-grade SVG plot exporters
    const meta = derSimonianLaird([
      { id: "1", label: "A", effect: 0.42, se: 0.14 },
      { id: "2", label: "B", effect: 0.58, se: 0.18 },
    ])!;
    expect(exportForestPlotSVG(meta)).toContain("<svg");
    expect(exportRocSVG(roc)).toContain("ROC Curve");
    expect(exportKaplanMeierSVG(km)).toContain("Kaplan");
  });

  it("computes Egger bias + Funnel SVG, tie-corrected Mann-Whitney U, OLS regression + SVG, and ANOVA + Tukey-Kramer", () => {
    const studies = [
      { id: "1", label: "S1", effect: 0.42, se: 0.14 },
      { id: "2", label: "S2", effect: 0.58, se: 0.18 },
      { id: "3", label: "S3", effect: 0.25, se: 0.12 },
      { id: "4", label: "S4", effect: 0.61, se: 0.16 },
    ];
    const meta = derSimonianLaird(studies)!;
    const egger = eggerBiasTest(studies)!;
    expect(egger.df).toBe(2);
    expect(egger.se).toBeGreaterThan(0);
    expect(exportFunnelPlotSVG(meta, egger)).toContain("Funnel Plot");

    const mw = mannWhitneyU([12, 14, 14, 18, 21], [7, 9, 10, 14, 11])!;
    expect(mw.uStat).toBeLessThanOrEqual(3);
    expect(mw.pTwoTailed).toBeLessThan(0.05);
    expect(mw.tieCorrection).toBeLessThan(1);
    expect(mw.rankBiserialR).toBeGreaterThan(0.7);

    const pts = [
      { x: 1, y: 2.1 },
      { x: 2, y: 3.9 },
      { x: 3, y: 6.2 },
      { x: 4, y: 8.1 },
      { x: 5, y: 9.8 },
      { x: 6, y: 12.2 },
    ];
    const reg = correlationAndRegression(pts.map(p => p.x), pts.map(p => p.y))!;
    expect(reg.pearsonR).toBeGreaterThan(0.998);
    expect(reg.slope).toBeCloseTo(2.0, 1);
    expect(reg.slopeCI95Low).toBeLessThan(reg.slope);
    expect(reg.slopeCI95High).toBeGreaterThan(reg.slope);
    expect(reg.spearmanRho).toBeCloseTo(1.0, 6);
    expect(exportRegressionSVG(pts, reg)).toContain("OLS Fit");

    const anova = oneWayANOVATukey([
      { label: "Control", values: [10.0, 10.5, 9.8, 10.2] },
      { label: "LowDose", values: [12.1, 12.5, 11.9, 12.3] },
      { label: "HighDose", values: [16.2, 15.8, 16.5, 16.0] },
    ])!;
    expect(anova.f).toBeGreaterThan(200);
    expect(anova.p).toBeLessThan(1e-6);
    expect(anova.pairwise).toHaveLength(3);
    expect(anova.pairwise.every(p => p.holmP < 0.001)).toBe(true);
  });
});
