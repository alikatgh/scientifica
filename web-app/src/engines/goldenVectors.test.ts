// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Shared Cross-Runtime Golden Vectors + v6.5.0 Wave A-B Regression Suite

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  analyze2x2,
  analyzeDNA,
  chiSquareUpperTailP,
  estimateTransformerVRAM,
  generateCitationCFF,
  grimTest,
  oneWayANOVATukey,
  standardNormalCDF,
  studentizedRangeUpperTailP,
  twoTailedStudentTPValue,
  welchTTest,
} from "./scientificMath";
import { grimmerTest, runStatCheck } from "./manuscriptEngine";
import { parseFastqText, parsePdbOrCifText, parseTabularText } from "./scientificFiles";
import { exportRIS, scanManuscriptCitations } from "./parityEngines";
import { diffPageText } from "../components/pdf/pdfDiffEngine";

const goldenPath = path.resolve(__dirname, "../../../Tests/golden_vectors.json");
const golden = JSON.parse(fs.readFileSync(goldenPath, "utf8"));

describe("Shared Cross-Runtime Golden Vectors (tests/golden_vectors.json)", () => {
  it("matches golden Welch t, Fisher 2x2 small-p, DNA short/long Tm, GRIM/GRIMMER, statcheck, and VRAM", () => {
    const w = welchTTest(golden.welch_t.a, golden.welch_t.b)!;
    expect(Math.abs(w.t - golden.welch_t.expected_t)).toBeLessThan(golden.welch_t.tol);
    expect(Math.abs(w.df - golden.welch_t.expected_df)).toBeLessThan(golden.welch_t.tol);
    expect(w.p).toBeLessThan(golden.welch_t.expected_p_max);

    const f2 = analyze2x2(
      golden.fisher_2x2_small_p.a,
      golden.fisher_2x2_small_p.b,
      golden.fisher_2x2_small_p.c,
      golden.fisher_2x2_small_p.d
    )!;
    expect(f2.or).toBeCloseTo(golden.fisher_2x2_small_p.expected_or, 4);
    expect(f2.fisherP).toBeLessThan(golden.fisher_2x2_small_p.expected_p_max);

    const dnaShort = analyzeDNA(golden.dna_short_oligo.sequence)!;
    expect(dnaShort.length).toBe(golden.dna_short_oligo.expected_length);
    expect(dnaShort.gcPercent).toBeCloseTo(golden.dna_short_oligo.expected_gc_percent, 2);
    expect(Math.abs(dnaShort.saltTmC - golden.dna_short_oligo.expected_salt_tm_c)).toBeLessThan(golden.dna_short_oligo.tol);

    const dnaLong = analyzeDNA(golden.dna_long_oligo.sequence)!;
    expect(dnaLong.length).toBe(golden.dna_long_oligo.expected_length);
    expect(Math.abs(dnaLong.saltTmC - golden.dna_long_oligo.expected_salt_tm_c)).toBeLessThan(golden.dna_long_oligo.tol);

    for (const c of golden.grim_cases) {
      expect(grimTest(c.mean, c.n, c.decimals)!.isPossible).toBe(c.expected_possible);
    }
    for (const c of golden.grimmer_cases) {
      expect(grimmerTest(c.mean, c.sd, c.n, c.mean_decimals, c.sd_decimals).passed).toBe(c.expected_passed);
    }
    for (const c of golden.statcheck_cases) {
      const res = runStatCheck(c.text);
      expect(res.length).toBeGreaterThanOrEqual(1);
      expect(res[0]!.status === "consistent").toBe(c.expected_consistent);
      expect(res[0]!.status === "decisionError").toBe(c.expected_decision_error);
    }

    const vr = estimateTransformerVRAM(
      golden.vram_14b_8k.params_b,
      golden.vram_14b_8k.bytes_per_weight,
      golden.vram_14b_8k.ctx
    );
    expect(Math.abs(vr.weightsGB - golden.vram_14b_8k.expected_weights_gb)).toBeLessThan(golden.vram_14b_8k.tol);
    expect(Math.abs(vr.kvGB - golden.vram_14b_8k.expected_kv_gb)).toBeLessThan(golden.vram_14b_8k.tol);
    expect(Math.abs(vr.infGB - golden.vram_14b_8k.expected_inf_gb)).toBeLessThan(golden.vram_14b_8k.tol);
  });

  it("verifies v6.5.0 Wave A-B math, parser, citation & diff hardening regressions", () => {
    // SCI-09: Studentized Range Tukey HSD p-value
    const pTukey5 = studentizedRangeUpperTailP(4.384, 5, 45);
    expect(pTukey5).toBeGreaterThan(0.02);
    expect(pTukey5).toBeLessThan(0.06);
    const anova = oneWayANOVATukey([
      { label: "A", values: [1, 2, 1.5, 2.2] },
      { label: "B", values: [5, 5.5, 4.8, 5.2] },
      { label: "C", values: [1.2, 1.8, 1.4, 2.0] },
    ])!;
    expect(anova.pairwise[0]!.tukeyP).toBeGreaterThanOrEqual(0);
    expect(anova.pairwise[0]!.tukeyP).toBeLessThanOrEqual(1);

    // SCI-16: erfc lower tail at z=-9 doesn't cancel to 0; high-df chi2 accurate; NaN guard
    expect(standardNormalCDF(-9)).toBeGreaterThan(1e-20);
    expect(chiSquareUpperTailP(49990, 50000)).toBeGreaterThan(0.45);
    expect(chiSquareUpperTailP(49990, 50000)).toBeLessThan(0.58);
    expect(twoTailedStudentTPValue(Number.NaN, 10)).toBe(1);

    // SCI-18: RFC-4180 multiline quoted CSV + quoted semicolon header
    const csv = '"Name;ID","Notes","Val"\n"A","Line1\nLine2",10\n"B","Single",20\n';
    const tbl = parseTabularText(csv, "csv");
    expect(tbl.delimiter).toBe(",");
    expect(tbl.rowCount).toBe(2);
    expect(tbl.rows[0]![1]).toContain("Line1");

    // SCI-19: PDB ENDMDL & altLoc filtering
    const pdb = [
      "MODEL        1",
      "ATOM      1  CA  ALA A   1       1.000   2.000   3.000  0.50 10.00           C",
      "ATOM      2  CA AALA A   2       4.000   5.000   6.000  0.50 10.00           C",
      "ATOM      3  CA BALA A   2       4.100   5.100   6.100  0.50 10.00           C",
      "ENDMDL",
      "MODEL        2",
      "ATOM      4  CA  ALA A   1       9.000   9.000   9.000  1.00 10.00           C",
      "ENDMDL",
    ].join("\n");
    const st = parsePdbOrCifText(pdb, false);
    expect(st.atomCount).toBe(2);
    expect(st.backbonePoints.length).toBe(2);

    // SCI-21: Wrapped multi-line FASTQ
    const fq = "@read1 desc\nATGC\nGATC\n+\nIIII\nIIII\n";
    const reads = parseFastqText(fq);
    expect(reads.length).toBe(1);
    expect(reads[0]!.length).toBe(8);
    expect(reads[0]!.meanPhred).toBe(40);

    // SCI-20: Ignore email in brackets & catch bare Typst @citekey
    const cites = scanManuscriptCitations("Contact [see user@university.edu] and cite @vaswani2017 in Typst.", []);
    expect(cites.some(c => c.citekey === "university.edu")).toBe(false);
    expect(cites.some(c => c.citekey === "vaswani2017")).toBe(true);

    // SCI-23: YAML-safe CITATION.cff quoting & APP-24 RIS single-line fields
    const cff = generateCitationCFF('Title: "Quoted"\nInjected: true', "6.5.0", "Ada Lovelace", "https://example.org");
    expect(cff).not.toContain("\nInjected: true");
    const ris = exportRIS([
      {
        id: "1",
        citekey: "k1",
        title: "Line1\nLine2",
        authors: "Doe, Jane",
        year: 2026,
        venue: "Nature\nMedicine",
        abstractText: "Abs\nLine",
        tags: ["tag\n1"],
        isFavorite: false,
        inReadingQueue: false,
        integrityStatus: "unchecked",
        hasLocalPDF: false,
        evidence: { researchQuestion: "", method: "", datasetOrCohort: "", keyResult: "", limitations: "" },
        notes: "",
        createdAt: "2026-01-01T00:00:00Z",
      },
    ]);
    expect(ris).toContain("JO  - Nature Medicine");
    expect(ris).toContain("KW  - tag 1");

    // BPO-11: Patience anchor diff keeps alignment after inserting paragraph in >500-word page
    const body = Array.from({ length: 520 }, (_, i) => `word${i}`).join(" ");
    const revised = `inserted intro paragraph here ${body}`;
    const diff = diffPageText(body, revised, 1);
    expect(diff.insertions).toBe(4);
    expect(diff.deletions).toBe(0);
  });
});
