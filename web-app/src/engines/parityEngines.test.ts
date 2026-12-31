// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import { describe, expect, it } from "vitest";
import {
  CITATION_STYLES,
  detectDuplicateGroups,
  exportCSLJSON,
  exportEvidenceCSV,
  exportEvidenceLaTeX,
  exportEvidenceMarkdown,
  exportHighlightsMarkdown,
  exportSynthesisDigestMarkdown,
  exportJournalClubBrief,
  exportRIS,
  formatCitation,
  formatCitationHTML,
  mergePublications,
  parseBibTeX,
  parseCSLJSON,
  parseRIS,
  scanManuscriptCitations,
} from "./parityEngines";
import type { PDFHighlight, Publication } from "./types";

function makePub(overrides: Partial<Publication> = {}): Publication {
  return {
    id: overrides.id ?? "pub-1",
    title: overrides.title ?? "Highly accurate protein structure prediction with AlphaFold",
    authors: overrides.authors ?? "Jumper, John; Evans, Richard; Pritzel, Alexander",
    year: overrides.year !== undefined ? overrides.year : 2021,
    venue: overrides.venue ?? "Nature",
    doi: "doi" in overrides ? overrides.doi : "10.1038/s41586-021-03819-2",
    arxivID: overrides.arxivID,
    citekey: overrides.citekey ?? "jumper2021alphafold",
    abstractText: overrides.abstractText ?? "Atomic-accuracy protein structure prediction from amino acid sequence.",
    tags: overrides.tags ?? ["structural-biology", "proteins"],
    isFavorite: overrides.isFavorite ?? false,
    inReadingQueue: overrides.inReadingQueue ?? false,
    integrityStatus: overrides.integrityStatus ?? "verified",
    integrityNote: overrides.integrityNote,
    evidence: overrides.evidence ?? {
      researchQuestion: "Can deep learning predict 3D protein structure at 95% & <1 Å accuracy?",
      method: "Evoformer + IPA_module ($O(N^2)$)",
      datasetOrCohort: "CASP14 (n = 87 #targets)",
      keyResult: "0.96 Å median r.m.s.d.",
      limitations: "Static conformation only",
    },
    hasLocalPDF: overrides.hasLocalPDF ?? false,
    localPDFName: overrides.localPDFName,
    notes: overrides.notes ?? "Landmark structural biology paper.",
    createdAt: overrides.createdAt ?? "2026-12-29T00:00:00Z",
  };
}

describe("Scientifica Web Parity Engines", () => {
  it("formats all 8 scholarly citation styles in plain text and rich HTML with italic journals", () => {
    const pub = makePub();
    expect(CITATION_STYLES).toHaveLength(8);
    expect(CITATION_STYLES).toEqual([
      "APA 7th",
      "IEEE",
      "Nature",
      "Chicago",
      "MLA 9th",
      "Vancouver",
      "Harvard",
      "BibTeX",
    ]);

    const apa = formatCitation(pub, "APA 7th");
    expect(apa).toContain("Jumper, J., Evans, R., & Pritzel, A.");
    expect(apa).toContain("(2021)");
    expect(apa).toContain("https://doi.org/10.1038/s41586-021-03819-2");

    const ieee = formatCitation(pub, "IEEE");
    expect(ieee).toContain("[1] J. Jumper, R. Evans, and A. Pritzel");
    expect(ieee).toContain("doi: 10.1038/s41586-021-03819-2.");

    const nature = formatCitation(pub, "Nature");
    expect(nature).toContain("1. Jumper, J., Evans, R. & Pritzel, A.");
    expect(nature).toContain("Nature (2021).");

    const chicago = formatCitation(pub, "Chicago");
    expect(chicago).toContain("Jumper, John, Richard Evans, and Alexander Pritzel. 2021.");

    const mla = formatCitation(pub, "MLA 9th");
    expect(mla).toContain("Jumper, John, et al.");
    expect(mla).toContain("Nature, 2021.");

    const vancouver = formatCitation(pub, "Vancouver");
    expect(vancouver).toContain("1. Jumper J, Evans R, Pritzel A.");
    expect(vancouver).toContain("doi:10.1038/s41586-021-03819-2");

    const harvard = formatCitation(pub, "Harvard");
    expect(harvard).toContain("Jumper, J., Evans, R. and Pritzel, A. (2021)");
    expect(harvard).toContain("'Highly accurate protein structure prediction with AlphaFold'");

    const bibtex = formatCitation(pub, "BibTeX");
    expect(bibtex).toContain("@article{jumper2021alphafold,");
    expect(bibtex).toContain("doi = {10.1038/s41586-021-03819-2},");

    // Verify rich HTML wraps journal names in <em> for every prose style
    for (const style of CITATION_STYLES) {
      const html = formatCitationHTML(pub, style);
      if (style === "BibTeX") {
        expect(html).toContain("<pre><code>");
      } else {
        expect(html).toContain("<em>Nature</em>");
      }
    }
  });

  it("parses BibTeX entries (@article, @inproceedings, @book, @misc) with nested braces and quotes", () => {
    const rawBib = `
      @comment{Ignored commentary block}
      @article{jumper2021,
        title = {Highly accurate {AlphaFold} structure prediction \& modeling},
        author = {Jumper, John and Evans, Richard},
        year = {2021},
        journal = {Nature},
        doi = {https://doi.org/10.1038/s41586-021-03819-2},
        abstract = {Predicts 3D atomic coordinates.},
        keywords = {proteins, deep-learning}
      }
      @inproceedings{vaswani2017,
        title = "Attention Is All You Need",
        author = "Vaswani, Ashish and Shazeer, Noam",
        year = 2017,
        booktitle = "NeurIPS",
        eprint = "1706.03762",
        archivePrefix = "arXiv"
      }
      @book{pearl2009,
        title = {Causality: Models, Reasoning, and Inference},
        author = {Pearl, Judea},
        year = {2009},
        publisher = {Cambridge University Press}
      }
      @misc{preprint2026,
        title = {Scaling Laws for Scientific Discovery},
        author = {Ada Lovelace},
        year = {2026},
        eprint = {2601.12345},
        archivePrefix = {arXiv}
      }
    `;

    const parsed = parseBibTeX(rawBib);
    expect(parsed).toHaveLength(4);

    expect(parsed[0]!.citekey).toBe("jumper2021");
    expect(parsed[0]!.title).toBe("Highly accurate AlphaFold structure prediction & modeling");
    expect(parsed[0]!.doi).toBe("10.1038/s41586-021-03819-2");
    expect(parsed[0]!.venue).toBe("Nature");
    expect(parsed[0]!.abstractText).toBe("Predicts 3D atomic coordinates.");
    expect(parsed[0]!.tags).toEqual(["proteins", "deep-learning"]);

    expect(parsed[1]!.citekey).toBe("vaswani2017");
    expect(parsed[1]!.venue).toBe("NeurIPS");
    expect(parsed[1]!.arxivID).toBe("1706.03762");
    expect(parsed[1]!.year).toBe(2017);

    expect(parsed[2]!.venue).toBe("Cambridge University Press");
    expect(parsed[2]!.year).toBe(2009);

    expect(parsed[3]!.arxivID).toBe("2601.12345");
    expect(parsed[3]!.venue).toBe("arXiv");
  });

  it("parses and exports RIS records cleanly", () => {
    const risRaw = [
      "TY  - JOUR",
      "T1  - The GRIM Test for Reporting Anomalies",
      "A1  - Brown, Nicholas J. L.",
      "AU  - Heathers, James A. J.",
      "Y1  - 2017/05/01",
      "T2  - Social Psychological and Personality Science",
      "DO  - 10.1177/1948550616673876",
      "AB  - Checks whether means of integer data are mathematically possible.",
      "KW  - metascience",
      "ER  - ",
    ].join("\n");

    const parsed = parseRIS(risRaw);
    expect(parsed).toHaveLength(1);
    const p = parsed[0]!;
    expect(p.title).toBe("The GRIM Test for Reporting Anomalies");
    expect(p.authors).toBe("Brown, Nicholas J. L.; Heathers, James A. J.");
    expect(p.year).toBe(2017);
    expect(p.venue).toBe("Social Psychological and Personality Science");
    expect(p.doi).toBe("10.1177/1948550616673876");
    expect(p.abstractText).toContain("mathematically possible");
    expect(p.tags).toEqual(["metascience"]);

    const exported = exportRIS(parsed);
    expect(exported).toContain("TY  - JOUR");
    expect(exported).toContain("TI  - The GRIM Test for Reporting Anomalies");
    expect(exported).toContain("AU  - Brown, Nicholas J. L.");
    expect(exported).toContain("AU  - Heathers, James A. J.");
    expect(exported).toContain("DO  - 10.1177/1948550616673876");
    expect(exported).toContain("ER  - ");

    const roundTrip = parseRIS(exported);
    expect(roundTrip).toHaveLength(1);
    expect(roundTrip[0]!.doi).toBe(p.doi);
    expect(roundTrip[0]!.year).toBe(2017);
  });

  it("parses and exports CSL-JSON cleanly", () => {
    const pubs = [makePub()];
    const json = exportCSLJSON(pubs);
    const parsedObj = JSON.parse(json) as Array<Record<string, unknown>>;
    expect(parsedObj).toHaveLength(1);
    expect(parsedObj[0]!.id).toBe("jumper2021alphafold");
    expect(parsedObj[0]!["container-title"]).toBe("Nature");
    expect(parsedObj[0]!.DOI).toBe("10.1038/s41586-021-03819-2");

    const imported = parseCSLJSON(json);
    expect(imported).toHaveLength(1);
    expect(imported[0]!.title).toBe(pubs[0]!.title);
    expect(imported[0]!.year).toBe(2021);
    expect(imported[0]!.venue).toBe("Nature");
    expect(imported[0]!.citekey).toBe("jumper2021alphafold");
    expect(imported[0]!.doi).toBe("10.1038/s41586-021-03819-2");

    // Invalid JSON returns empty array gracefully
    expect(parseCSLJSON("{broken")).toEqual([]);
  });

  it("exports Evidence Matrix to escaped LaTeX, CSV, Markdown, and generates a Journal Club brief", () => {
    const pub = makePub({
      integrityStatus: "retracted",
      integrityNote: "Retracted due to duplicated western blots.",
      title: 'Protein "Folding" | Study',
    });

    const latex = exportEvidenceLaTeX([pub]);
    expect(latex).toContain("\\begin{tabular}{lllllll}");
    expect(latex).toContain("Research Question & Method & Cohort / Dataset & Key Result & Limitations");
    expect(latex).toContain("95\\% \\&");
    expect(latex).toContain("IPA\\_module");
    expect(latex).toContain("\\#targets");
    expect(latex).toContain("\\$O(N\\textasciicircum{}2)\\$");
    expect(latex).toContain("\\cite{jumper2021alphafold}");

    const csv = exportEvidenceCSV([pub]);
    expect(csv).toContain("Citekey,Title,Authors,Year,Venue,Research Question,Method,Dataset / Cohort,Key Result,Limitations");
    expect(csv).toContain('"Protein ""Folding"" | Study"');

    const md = exportEvidenceMarkdown([pub]);
    expect(md).toContain("| Paper | Year | Research Question | Method | Dataset / Cohort | Key Result | Limitations |");
    expect(md).toContain('Protein "Folding" \\| Study');

    const brief = exportJournalClubBrief(pub);
    expect(brief).toContain("# Journal Club Brief:");
    expect(brief).toContain("INTEGRITY WARNING (RETRACTED)");
    expect(brief).toContain("## Structured Evidence Summary");
    expect(brief).toContain("## Citation (APA 7th)");
    expect(brief).toContain("```bibtex");
  });

  it("scans LaTeX and Pandoc manuscript citations and flags missing, retracted, and preprintUpgrade", () => {
    const verified = makePub({ id: "p1", citekey: "jumper2021", integrityStatus: "verified" });
    const retracted = makePub({ id: "p2", citekey: "badpaper2020", integrityStatus: "retracted" });
    const preprint = makePub({ id: "p3", citekey: "arxiv2025", integrityStatus: "preprintHasPublished" });

    const manuscript = `
      Recent breakthroughs \\cite{jumper2021, badpaper2020} motivated follow-up work
      \\citep[see Fig. 2]{jumper2021} and \\citet{arxiv2025}.
      In Markdown/Pandoc syntax, see [@jumper2021; @ghost2099, p. 12] and [@badpaper2020].
    `;

    const findings = scanManuscriptCitations(manuscript, [verified, retracted, preprint]);
    const byKey = new Map(findings.map(f => [f.citekey, f]));

    expect(byKey.get("jumper2021")).toMatchObject({ count: 3, status: "matched" });
    expect(byKey.get("badpaper2020")).toMatchObject({ count: 2, status: "retracted" });
    expect(byKey.get("arxiv2025")).toMatchObject({ count: 1, status: "preprintUpgrade" });
    expect(byKey.get("ghost2099")).toMatchObject({ count: 1, status: "missing" });
    expect(byKey.get("ghost2099")?.publication).toBeUndefined();
  });

  it("detects duplicate groups by DOI, arXiv ID, and normalized title, and performs lossless merges", () => {
    const doiA = makePub({ id: "d1", doi: "https://doi.org/10.1038/s41586-021-03819-2", title: "AlphaFold Paper A" });
    const doiB = makePub({ id: "d2", doi: "10.1038/s41586-021-03819-2", title: "AlphaFold Paper B" });

    const arxivA = makePub({ id: "a1", doi: undefined, arxivID: "1706.03762v1", title: "Attention Is All You Need" });
    const arxivB = makePub({ id: "a2", doi: undefined, arxivID: "arXiv:1706.03762v7", title: "Attention v7" });

    const titleA = makePub({ id: "t1", doi: undefined, arxivID: undefined, title: "The GRIM Test: Simple Checks!" });
    const titleB = makePub({ id: "t2", doi: undefined, arxivID: undefined, title: "the grim test simple checks" });

    const unique = makePub({ id: "u1", doi: "10.1000/unique", title: "Completely Unrelated Quantum Optics Paper" });

    const groups = detectDuplicateGroups([doiA, doiB, arxivA, arxivB, titleA, titleB, unique]);
    expect(groups).toHaveLength(3);
    expect(groups.some(g => g.key.startsWith("doi:") && g.publications.length === 2)).toBe(true);
    expect(groups.some(g => g.key.startsWith("arxiv:") && g.publications.length === 2)).toBe(true);
    expect(groups.some(g => g.key.startsWith("title:") && g.publications.length === 2)).toBe(true);

    const primary = makePub({
      id: "m1",
      doi: undefined,
      arxivID: "2401.00001",
      tags: ["ml"],
      notes: "Primary note",
      hasLocalPDF: false,
      integrityStatus: "verified",
      evidence: {
        researchQuestion: "Primary RQ",
        method: "",
        datasetOrCohort: "",
        keyResult: "Primary result",
        limitations: "",
      },
    });
    const secondary = makePub({
      id: "m2",
      doi: "10.1000/merged",
      arxivID: undefined,
      tags: ["ml", "biology"],
      notes: "Secondary note",
      hasLocalPDF: true,
      localPDFName: "paper.pdf",
      integrityStatus: "retracted",
      integrityNote: "Retracted notice",
      evidence: {
        researchQuestion: "Ignored secondary RQ",
        method: "Secondary method",
        datasetOrCohort: "n = 500",
        keyResult: "Ignored secondary result",
        limitations: "Small cohort",
      },
    });

    const merged = mergePublications(primary, secondary);
    expect(merged.id).toBe("m1");
    expect(merged.doi).toBe("10.1000/merged");
    expect(merged.arxivID).toBe("2401.00001");
    expect(merged.tags).toEqual(["ml", "biology"]);
    expect(merged.notes).toContain("Primary note");
    expect(merged.notes).toContain("Secondary note");
    expect(merged.hasLocalPDF).toBe(true);
    expect(merged.localPDFName).toBe("paper.pdf");
    expect(merged.integrityStatus).toBe("retracted");
    expect(merged.evidence).toEqual({
      researchQuestion: "Primary RQ",
      method: "Secondary method",
      datasetOrCohort: "n = 500",
      keyResult: "Primary result",
      limitations: "Small cohort",
    });
  });

  it("exports PDF highlights sorted by page number with color badges and notes", () => {
    const pub = makePub();
    const highlights: PDFHighlight[] = [
      {
        id: "h2",
        publicationID: pub.id,
        pageNumber: 7,
        color: "blue",
        quote: "Median backbone accuracy reached 0.96 Å.",
        note: "Key quantitative claim for Table 1.",
        createdAt: "2026-12-29T02:00:00Z",
      },
      {
        id: "h1",
        publicationID: pub.id,
        pageNumber: 2,
        color: "amber",
        quote: "Evoformer exchanges information between MSA and pair representations.",
        note: "",
        createdAt: "2026-12-29T01:00:00Z",
      },
    ];

    const md = exportHighlightsMarkdown(pub, highlights);
    expect(md).toContain("# PDF Highlights — Highly accurate protein structure prediction with AlphaFold");
    expect(md).toContain("- **Total Highlights:** 2");
    const page2Pos = md.indexOf("### Page 2 [Amber]");
    const page7Pos = md.indexOf("### Page 7 [Blue]");
    expect(page2Pos).toBeGreaterThan(-1);
    expect(page7Pos).toBeGreaterThan(page2Pos);
    expect(md).toContain("> Evoformer exchanges information between MSA and pair representations.");
    expect(md).toContain("**Note:** Key quantitative claim for Table 1.");

    const pub2 = makePub({ id: "p2", citekey: "vaswani2017", title: "Attention Is All You Need", year: 2017, hasLocalPDF: true });
    const digest = exportSynthesisDigestMarkdown([pub, pub2], [
      ...highlights,
      {
        id: "h3",
        publicationID: "p2",
        pageNumber: 3,
        color: "red",
        quote: "Self-attention scales quadratically with sequence length.",
        note: "Memory bottleneck",
        createdAt: "2026-12-29T03:00:00Z",
      },
    ]);
    expect(digest).toContain("- **Papers Synthesized:** 2");
    expect(digest).toContain("- **Anchored Highlights:** 3");
    expect(digest).toContain("## Key Findings (Amber) (1)");
    expect(digest).toContain("## Limitations & Critiques (Red) (1)");
    expect(digest).toContain("(vaswani2017, p. 3)");
  });
});
