// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Regression test suite for v6.4.0 forensic audit fixes (PDF binary, geometry, scientific math, parsers, ELN crypto).

import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, PDFString } from "pdf-lib";
import {
  applyHeaderFooterAndBates,
  applyWatermarkToPdf,
  fillAcroFormPdf,
  preflightPdfDocument,
  updatePdfMetadata,
} from "../components/pdf/pdfExporter";
import {
  mergeSelectionRects,
  parsePageRange,
  remapAnnotationsAfterOrganize,
} from "../components/pdf/pdfGeometry";
import { diffPageText } from "../components/pdf/pdfDiffEngine";
import { extractTableFromTextBoxes } from "../components/pdf/pdfTableExtractor";
import { resolveFigureOrTableMention, resolveInlineCitations } from "../components/pdf/pdfReferenceResolver";
import { exportAnnotationsXfdf, importAnnotationsXfdf, type PageAnnotation } from "../components/pdf/pdfAnnotations";
import { parseMolOrSdfText, parseTabularText } from "./scientificFiles";
import {
  analyzeInfoTheory,
  canonicalLabEntryHash,
  contingency2x2Exact,
  evaluateInlineConversion,
  exportBibTeX,
  inverseStandardNormal,
  mannWhitneyU,
  pairedTWilcoxonBlandAltman,
} from "./scientificMath";
import { grimmerTest, runStatCheck } from "./manuscriptEngine";
import { parseBibTeX } from "./parityEngines";

async function makeBlankPdf(pages = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([612, 792]);
  return await doc.save();
}

describe("v6.4.0 Forensic Audit Regressions — Binary PDF & Geometry", () => {
  it("BPO-01: deep double-blind sanitization removes XMP stream and trailer Info bytes", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]);
    doc.setAuthor("Dr. Secret Author");
    doc.setTitle("Confidential Manuscript");
    const xmpStream = doc.context.stream(
      '<?xpacket begin=""?><x:xmpmeta><dc:creator>Dr. Secret Author</dc:creator></x:xmpmeta>'
    );
    const xmpRef = doc.context.register(xmpStream);
    doc.catalog.set(PDFName.of("Metadata"), xmpRef);
    const dirty = await doc.save();

    const clean = await updatePdfMetadata(
      dirty,
      { title: "", author: "", subject: "", keywords: "", creator: "", producer: "" },
      true
    );
    const raw = new TextDecoder("latin1").decode(clean);
    expect(raw).not.toContain("Dr. Secret Author");
    expect(raw).not.toContain("dc:creator");
  });

  it("BPO-08: multiline watermarks and headers never throw WinAnsi newline encoding errors", async () => {
    const pdf = await makeBlankPdf(1);
    const wm = await applyWatermarkToPdf(pdf, { text: "DRAFT\nCONFIDENTIAL" });
    expect(wm.byteLength).toBeGreaterThan(200);
    const hf = await applyHeaderFooterAndBates(pdf, { headerCenter: "Line 1\nLine 2", batesPrefix: "EX-" });
    expect(hf.byteLength).toBeGreaterThan(200);
  });

  it("BPO-05/23: fillAcroFormPdf sanitizes non-WinAnsi glyphs and clears empty dropdowns", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([612, 792]);
    const form = doc.getForm();
    const tf = form.createTextField("notes");
    tf.addToPage(page, { x: 40, y: 700, width: 200, height: 24 });
    const dd = form.createDropdown("arm");
    dd.addOptions(["Placebo", "Drug"]);
    dd.select("Drug");
    dd.addToPage(page, { x: 40, y: 650, width: 120, height: 24 });
    const src = await doc.save();

    const filled = await fillAcroFormPdf(src, { notes: "α = 0.05, 50 µM ± 2°", arm: "" }, false);
    const reloaded = await PDFDocument.load(filled);
    expect(reloaded.getForm().getTextField("notes").getText()).toContain("alpha = 0.05");
    expect(reloaded.getForm().getDropdown("arm").getSelected()).toEqual([]);
  });

  it("BPO-09: preflight detects /JavaScript in parsed PDF objects even inside large/compressed structures", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]);
    const action = doc.context.obj({
      S: PDFName.of("JavaScript"),
      JS: PDFString.of("app.alert('hi')"),
    });
    const actionRef = doc.context.register(action);
    doc.catalog.set(PDFName.of("OpenAction"), actionRef);
    const bytes = await doc.save({ useObjectStreams: true });

    const report = await preflightPdfDocument(bytes, [{ page: 1, text: "Hello" }], "ieee");
    const active = report.checks.find(c => c.code === "ACTIVE_CONTENT");
    expect(active?.severity).toBe("fail");
  });

  it("BPO-15 / BPO-20 / WPR-14: parsePageRange, unique duplicate annotation IDs, and transitive rect merge", () => {
    expect(parsePageRange("1 - 3", 5)).toEqual([1, 2, 3]);
    expect(parsePageRange("8-10", 5)).toEqual([]);
    expect(parsePageRange("all", 0)).toEqual([]);

    const ann: PageAnnotation = {
      id: "ann-1",
      kind: "note",
      page: 1,
      color: "amber",
      x: 0.2,
      y: 0.2,
      text: "Hello",
      createdAt: "2026-01-01T00:00:00Z",
    };
    const remapped = remapAnnotationsAfterOrganize(
      [ann],
      [
        { sourcePage: 1, rotateDelta: 0 },
        { sourcePage: 1, rotateDelta: 0 },
      ]
    );
    expect(remapped).toHaveLength(2);
    expect(remapped[0]!.id).not.toBe(remapped[1]!.id);

    const merged = mergeSelectionRects([
      { x: 0.1, y: 0.2, w: 0.1, h: 0.02 },
      { x: 0.205, y: 0.2, w: 0.1, h: 0.02 },
      { x: 0.31, y: 0.2, w: 0.1, h: 0.02 },
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]!.w).toBeCloseTo(0.31, 4);
  });

  it("WPR-04 / BPO-12 / BPO-18 / BPO-19: self-closing XFDF, sign-flip diff, LaTeX single-pass escape, dotted figure match", () => {
    const xml = `<xfdf><annots><square page="0" color="#b91c1c" name="s1" rect="10,10,50,50" /><text page="0" color="#d97706" name="n1" rect="60,60,80,80"><contents>Keep me</contents></text></annots></xfdf>`;
    const parsed = importAnnotationsXfdf(xml);
    expect(parsed).toHaveLength(2);
    expect(parsed[1]!.kind).toBe("note");

    const xfdfOut = exportAnnotationsXfdf(
      [
        {
          id: "e1",
          kind: "ellipse",
          page: 1,
          color: "blue",
          rect: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
          strokeWidth: 2,
          createdAt: "2026-01-01",
        },
      ],
      "paper.pdf"
    );
    expect(xfdfOut).toContain("<circle");

    const diff = diffPageText("Effect = -0.42", "Effect = 0.42", 1);
    expect(diff.changedNumbers.some(c => c.before === "-0.42" && c.after === "0.42")).toBe(true);

    const extracted = extractTableFromTextBoxes(
      [
        { str: "A \\ B", x: 0.1, y: 0.1, w: 0.2, h: 0.03 },
        { str: "x_1 & y%", x: 0.1, y: 0.16, w: 0.2, h: 0.03 },
      ],
      { x: 0, y: 0, w: 1, h: 1 }
    );
    expect(extracted.latex).toContain("\\textbackslash{}");
    expect(extracted.latex).not.toContain("\\textbackslash\\{");

    const fig = resolveFigureOrTableMention("See Figure 1.2 for details", [
      { page: 1, text: "Figure 1.1: Baseline plot." },
      { page: 2, text: "Figure 1.2: Main ablation." },
    ]);
    expect(fig?.page).toBe(2);

    const refs = resolveInlineCitations("In 2020 we found [1−2]", [
      { id: "r1", index: 1, firstAuthorSurname: "in", year: "2020", titleGuess: "A", rawText: "In 2020", page: 4 },
      { id: "r2", index: 2, firstAuthorSurname: "doe", year: "2021", titleGuess: "B", rawText: "Doe 2021", page: 4 },
    ]);
    expect(refs.map(r => r.index)).toEqual([1, 2]);
  });
});

describe("v6.4.0 Forensic Audit Regressions — Scientific Math, Parsers & ELN Crypto", () => {
  it("SCI-01/04/12: multi-molecule SDF, implicit hydrogens, inorganic Hill order, and European semicolon CSV", () => {
    const sdf =
      "Ethanol\n  Sci\n\n  3  2  0  0  0  0  0  0  0  0999 V2000\n" +
      "    0.0000    0.0000    0.0000 C   0  0\n" +
      "    1.5000    0.0000    0.0000 C   0  0\n" +
      "    2.5000    1.0000    0.0000 O   0  0\n" +
      "  1  2  1  0\n  2  3  1  0\nM  END\n$$$$\n" +
      "Water\n  Sci\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n" +
      "    0.0000    0.0000    0.0000 O   0  0\nM  END\n$$$$\n";
    const mols = parseMolOrSdfText(sdf);
    expect(mols).toHaveLength(2);
    expect(mols[0]!.formula).toBe("C2H6O");
    expect(mols[0]!.molarMass).toBeCloseTo(46.068, 2);
    expect(mols[1]!.name).toBe("Water");
    expect(mols[1]!.formula).toBe("H2O");

    const euCsv = "sample;conc;val\nA;1,5;2,5\nB;2,5;3,5\n";
    const tab = parseTabularText(euCsv, "csv");
    expect(tab.numericSummaries).toHaveLength(2);
    expect(tab.numericSummaries[0]!.mean).toBeCloseTo(2.0, 6);
  });

  it("SCI-02: ELN canonical SHA-256 resists delimiter injection across fields", async () => {
    const e1 = {
      id: "e1",
      projectCode: "EXP-1",
      title: "A\n---\nB",
      authorName: "C",
      hypothesis: "H",
      hypothesisStatus: "Proposed" as const,
      protocolSteps: "P",
      observations: "O",
      parameters: [{ id: "1", key: "k", value: "v|u", unit: "" }],
      supportingPubIDs: [],
      contradictingPubIDs: [],
      updatedAt: "2026-01-01",
    };
    const e2 = {
      ...e1,
      title: "A",
      authorName: "B\n---\nC",
      parameters: [{ id: "1", key: "k", value: "v", unit: "u" }],
    };
    expect(await canonicalLabEntryHash(e1)).not.toBe(await canonicalLabEntryHash(e2));
  });

  it("SCI-03/07/08/10/11/14/15: Fisher small-p, exact Mann-Whitney & Wilcoxon, finite RR, units, KL=Infinity", () => {
    // SCI-03: tiny-p table (30, 0, 0, 30) should yield ~1.69e-17, never inflated to ~1e-12
    const extreme = contingency2x2Exact(30, 0, 0, 30)!;
    expect(extreme.fisherExactP).toBeLessThan(1e-15);

    // SCI-10: RR with b=0 but a>0 and c>0 must remain exact (10/10) / (2/10) = 5.0 (no Haldane distortion)
    const rrExact = contingency2x2Exact(10, 0, 2, 8)!;
    expect(rrExact.riskRatio).toBeCloseTo(5.0, 6);

    // SCI-07: exact untied small-sample Mann-Whitney: [1,2,3,4] vs [5,6,7,8] -> 2 / C(8,4) = 2/70 = 0.0285714...
    const mwExact = mannWhitneyU([1, 2, 3, 4], [5, 6, 7, 8])!;
    expect(mwExact.pTwoTailed).toBeCloseTo(2 / 70, 6);

    // SCI-08: exact untied small-sample Wilcoxon (m=8, W=0 -> 2/256 = 0.0078125) & zero-variance nonzero shift -> +Infinity
    const wxExact = pairedTWilcoxonBlandAltman([0, 0, 0, 0, 0, 0, 0, 0], [1, 2, 3, 4, 5, 6, 7, 8])!;
    expect(wxExact.wilcoxonP).toBeCloseTo(2 / 256, 6);
    const constShift = pairedTWilcoxonBlandAltman([10, 20, 30], [15, 25, 35])!;
    expect(constShift.tStat).toBe(Infinity);
    expect(constShift.cohensDz).toBe(Infinity);

    // SCI-11: inverseStandardNormal out-of-domain
    expect(Number.isNaN(inverseStandardNormal(-0.1))).toBe(true);
    expect(inverseStandardNormal(0)).toBe(-Infinity);
    expect(inverseStandardNormal(1)).toBe(Infinity);

    // SCI-14: unit conversion guards
    expect(evaluateInlineConversion("10 in in cm")?.result).toBeCloseTo(25.4, 4);
    expect(evaluateInlineConversion("100 nM to eV")).toBeNull();
    expect(evaluateInlineConversion("-300 C to K")).toBeNull();
    expect(evaluateInlineConversion("180 deg to rad")?.formatted).toContain("rad");
    expect(evaluateInlineConversion("180 deg to rad")?.formatted).not.toContain("rad_ang");

    // SCI-15: KL divergence = Infinity when Q has zero support where P > 0
    const info = analyzeInfoTheory([0.5, 0.5], [1, 0])!;
    expect(info.kl).toBe(Infinity);
  });

  it("SCI-05/06/13/17 & APP-11: statcheck inequalities/leading-dot, GRIMMER n=2 realizability, BibTeX escaping & comments", () => {
    // SCI-05: t(28)=2.01 -> p≈0.0541 reported as p < 0.05 MUST be decisionError!
    const sc = runStatCheck("We found t(28) = 2.01, p < 0.05 and r(48) = .65, p < .001.");
    expect(sc).toHaveLength(2);
    expect(sc[0]!.status).toBe("decisionError");
    expect(sc[1]!.testKind).toBe("r");
    expect(sc[1]!.status).toBe("consistent");

    // SCI-13: n=2, mean=2.00 (S=4), sample SD=1.00 requires Q=5 -> 2Q-S^2 = -6 (not realizable; nearest integer diff is ±1 -> SD=1.414)
    const gr = grimmerTest(2.0, 1.0, 2, 2, 2, true);
    expect(gr.passed).toBe(false);

    // SCI-17 & APP-11: BibTeX comments & preserved DOI `--` + escaped braces
    const parsed = parseBibTeX(`% Commented @article{fake, title={No}}\n@article{k1, title={Test {A} & B}, doi={10.1000/a--b}, year={2025}}`);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]!.doi).toBe("10.1000/a--b");
    const exported = exportBibTeX([{ ...parsed[0]!, title: "Test } Break { Safe" }]);
    expect(exported).toContain("\\}");
    expect(exported).toContain("\\{");
  });
});
