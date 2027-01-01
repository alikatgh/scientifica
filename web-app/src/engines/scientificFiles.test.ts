// Copyright (c) 2026 Aulenor LLC. All rights reserved.
import { describe, expect, it } from "vitest";
import { parseScientificFileContent } from "./scientificFiles";

describe("Native Scientific File Engine (Web PWA)", () => {
  it("parses CSV/TSV with descriptive column statistics", () => {
    const csv = "sample,conc,response\nA,10,0.2\nB,20,0.4\nC,30,0.6\n";
    const parsed = parseScientificFileContent("assay.csv", csv);
    expect(parsed.kind).toBe("tabular");
    expect(parsed.tabular?.rowCount).toBe(3);
    expect(parsed.tabular?.numericSummaries.length).toBe(2);
    expect(parsed.tabular?.numericSummaries[0].mean).toBeCloseTo(20, 4);
  });

  it("parses Jupyter .ipynb notebooks including code, markdown, and outputs", () => {
    const nb = JSON.stringify({
      nbformat: 4,
      metadata: { kernelspec: { display_name: "Python 3" }, language_info: { name: "python" } },
      cells: [
        { cell_type: "markdown", source: ["# Cohort Analysis"] },
        {
          cell_type: "code",
          execution_count: 1,
          source: ["print(42)"],
          outputs: [{ output_type: "stream", text: ["42\n"] }],
        },
      ],
    });
    const parsed = parseScientificFileContent("cohort.ipynb", nb);
    expect(parsed.kind).toBe("notebook");
    expect(parsed.notebook?.cells.length).toBe(2);
    expect(parsed.notebook?.cells[1].outputs[0].content.trim()).toBe("42");
  });

  it("parses FASTA, FASTQ, PDB, SDF, and LaTeX manuscripts accurately", () => {
    const fasta = ">TP53 Homo sapiens\nATGGAGGAGCCGCAGTCAGATCCTAGCGTCGAGCCCCCTCTGAGTCAGGAAACATTTTCAGACCTATGG\n";
    const f = parseScientificFileContent("tp53.fasta", fasta);
    expect(f.kind).toBe("fasta");
    expect(f.sequences?.[0].alphabet).toBe("DNA");
    expect((f.sequences?.[0].gcPercent ?? 0) > 40).toBe(true);

    const fastq = "@r1\nACGTACGT\n+\nIIIIIIII\n";
    const fq = parseScientificFileContent("reads.fastq", fastq);
    expect(fq.kind).toBe("fastq");
    expect(fq.sequences?.[0].meanPhred).toBe(40);

    const pdb =
      "TITLE     INSULIN\nEXPDTA    X-RAY DIFFRACTION\nREMARK   2 RESOLUTION.    1.50 ANGSTROMS.\n" +
      "HELIX    1   1 GLY A    1  CYS A   11\n" +
      "ATOM      1  CA  GLY A   1      10.000  11.000  12.000  1.00 10.00           C\n" +
      "HETATM    2  ZN  ZN  A  99      12.000  10.000  10.000  1.00 10.00          ZN\n";
    const p = parseScientificFileContent("1ins.pdb", pdb);
    expect(p.kind).toBe("pdb");
    expect(p.structure?.resolutionAngstrom).toBe(1.5);
    expect(p.structure?.backbonePoints.length).toBe(1);
    expect(p.structure?.ligands).toEqual(["ZN"]);

    const sdf =
      "Ethanol\n  Sci\n\n  3  2  0  0  0  0  0  0  0  0999 V2000\n" +
      "    0.0000    0.0000    0.0000 C   0  0\n" +
      "    1.5000    0.0000    0.0000 C   0  0\n" +
      "    2.5000    1.0000    0.0000 O   0  0\n" +
      "  1  2  1  0\n  2  3  1  0\nM  END\n$$$$\n";
    const s = parseScientificFileContent("ethanol.sdf", sdf);
    expect(s.kind).toBe("chemistry");
    expect(s.molecules?.[0].formula).toBe("C2H6O");
    expect(s.molecules?.[0].bonds.length).toBe(2);

    const tex = "\\section{Results}\nWe cite \\cite{vaswani2017} and observe t(28) = 2.45, p = 0.021.\n";
    const t = parseScientificFileContent("draft.tex", tex);
    expect(t.kind).toBe("manuscript");
    expect(t.manuscript?.headings).toEqual(["Results"]);
    expect(t.manuscript?.citekeys).toEqual(["vaswani2017"]);
    expect(t.manuscript?.statcheckCount).toBe(1);
  });
});
