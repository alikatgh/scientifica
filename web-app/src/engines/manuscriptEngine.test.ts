// Copyright (c) 2026 Aulenor LLC. All rights reserved.
import { describe, expect, it } from "vitest";
import {
  chiSquareUpperTailP,
  extractAcronymGlossary,
  fUpperTailP,
  formatCreditLaTeX,
  formatCreditProse,
  pearsonRTwoTailedP,
  runManuscriptFlightCheck,
  runStatCheck,
} from "./manuscriptEngine";
import type { Publication } from "./types";

const samplePub: Publication = {
  id: "p1",
  title: "AlphaFold",
  authors: "Jumper, J.",
  year: 2021,
  venue: "Nature",
  doi: "10.1038/s41586-021-03819-2",
  citekey: "jumper2021alphafold",
  abstractText: "",
  tags: [],
  isFavorite: false,
  inReadingQueue: false,
  integrityStatus: "verified",
  evidence: { researchQuestion: "", method: "", datasetOrCohort: "", keyResult: "", limitations: "" },
  notes: "",
  createdAt: "2026-12-29T00:00:00Z",
};

describe("manuscriptEngine: statcheck, flight-check, CRediT & PDF glossary", () => {
  it("computes exact F, chi2, and Pearson r p-values matching R", () => {
    expect(fUpperTailP(4.1, 2, 45)).toBeCloseTo(0.02312, 4);
    expect(chiSquareUpperTailP(6.6349, 1)).toBeCloseTo(0.01, 3);
    expect(chiSquareUpperTailP(25.0, 4)).toBeCloseTo(0.0000503, 5);
    expect(pearsonRTwoTailedP(0.65, 30)).toBeLessThan(0.0001);
  });

  it("runs statcheck accurately across t, F, r, chi2, and z and resists 100k-char ReDoS", () => {
    const prose = [
      "Survival improved, t(28) = 2.41, p = 0.023.",
      "ANOVA showed effect, F(2, 45) = 4.10, p = 0.023.",
      "Gross decision error, t(20) = 1.10, p = 0.012.",
      "Strong correlation, r(30) = 0.65, p < 0.001.",
      "Association test, χ²(1, N = 100) = 6.63, p = 0.010.",
      "Normal approximation, z = 1.96, p = 0.050.",
    ].join("\n");

    const hits = runStatCheck(prose);
    expect(hits).toHaveLength(6);
    expect(hits[0]!.status).toBe("consistent");
    expect(hits[1]!.status).toBe("consistent");
    expect(hits[2]!.status).toBe("decisionError");
    expect(hits[3]!.status).toBe("consistent");
    expect(hits[4]!.status).toBe("consistent");
    expect(hits[5]!.status).toBe("consistent");

    // 100k-char pathological string must complete in < 100ms
    const evil = "t(28) = ".repeat(12_000) + "\n";
    const t0 = performance.now();
    const res = runStatCheck(evil);
    expect(res).toHaveLength(0);
    expect(performance.now() - t0).toBeLessThan(100);
  });

  it("runs complete pre-submission manuscript flight-check (refs, gaps, TODOs, compliance, journal budget)", () => {
    const tex = [
      "\\begin{abstract}" + "word ".repeat(160) + "\\end{abstract}",
      "As shown in Figure 1 and Figure 3 (\\ref{fig:missing}), we cite \\cite{jumper2021alphafold}.",
      "\\label{fig:unused}",
      "TODO: verify cohort baseline.",
      "Data Availability: Zenodo. Competing Interests: None.",
      "Result: t(18) = 0.50, p = 0.01.",
    ].join("\n");

    const report = runManuscriptFlightCheck(tex, [samplePub], "nature");
    expect(report.abstractWords).toBeGreaterThan(150);
    expect(report.journalWarnings.some(w => w.includes("abstract"))).toBe(true);
    expect(report.undefinedRefs).toEqual(["fig:missing"]);
    expect(report.unusedLabels).toEqual(["fig:unused"]);
    expect(report.figureGaps).toHaveLength(1);
    expect(report.draftMarkers).toHaveLength(1);
    expect(report.statFindings).toHaveLength(1);
    expect(report.statFindings[0]!.status).toBe("decisionError");
    expect(report.complianceChecks.find(c => c.label.includes("Data"))?.present).toBe(true);
    expect(report.complianceChecks.find(c => c.label.includes("Code"))?.present).toBe(false);
  });

  it("formats ANSI/NISO CRediT statements in prose and LaTeX and extracts verbatim PDF acronym glossaries", () => {
    const authors = [
      {
        id: "a1",
        name: "A. Lovelace",
        orcid: "0000-0002-1825-0097",
        roles: { Conceptualization: "Lead" as const, Methodology: "Equal" as const },
      },
      {
        id: "a2",
        name: "M. Curie",
        orcid: "",
        roles: { Investigation: "Lead" as const, Supervision: "Supporting" as const },
      },
    ];
    const prose = formatCreditProse(authors);
    expect(prose).toContain("A. Lovelace [0000-0002-1825-0097]: Conceptualization (Lead), Methodology (Equal).");
    const tex = formatCreditLaTeX(authors);
    expect(tex).toContain("\\section*{Author Contributions (CRediT)}");
    expect(tex).toContain("\\textbf{M. Curie:}");

    const pages = [
      "We evaluate Expected Calibration Error (ECE) using Inverse Probability Weighting (IPW).",
      "Across cohorts, ECE improved while Principal Component Analysis (PCA) reduced dimensionality. ECE remained low.",
    ];
    const terms = extractAcronymGlossary(pages);
    const ece = terms.find(t => t.acronym === "ECE");
    const pca = terms.find(t => t.acronym === "PCA");
    expect(ece?.firstPage).toBe(1);
    expect(ece?.occurrences).toBe(3);
    expect(pca?.firstPage).toBe(2);
    expect(pca?.expansion).toBe("Principal Component Analysis");
  });
});
