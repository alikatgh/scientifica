// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Native Scientific File Extension Parser & Inspector for Browser PWA
// Parity with Rust crates/scientifica-core/src/sci_files.rs + interactive 2D/3D visual geometry.

import { analyzeDNA, analyzeFormula } from "./scientificMath";
import { auditDoubleBlind, runStatCheck } from "./manuscriptEngine";

function calcDescriptiveStats(values: number[]) {
  if (values.length < 2) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const mean = sorted.reduce((a, b) => a + b, 0) / n;
  const variance = sorted.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (n - 1);
  const sd = Math.sqrt(Math.max(0, variance));
  const quantile = (p: number) => {
    const idx = p * (n - 1);
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  };
  return {
    n,
    mean,
    sd,
    median: quantile(0.5),
    iqr: quantile(0.75) - quantile(0.25),
    min: sorted[0],
    max: sorted[n - 1],
  };
}

export type ScientificFileKind =
  | "pdf"
  | "tabular"
  | "notebook"
  | "fasta"
  | "fastq"
  | "pdb"
  | "cif"
  | "chemistry"
  | "manuscript"
  | "bibliography"
  | "xfdf"
  | "pack"
  | "image"
  | "unknown";

export interface NumericColumnSummary {
  column: string;
  n: number;
  mean: number;
  sd: number;
  median: number;
  iqr: number;
  min: number;
  max: number;
  values: number[];
}

export interface TabularData {
  delimiter: string;
  headers: string[];
  rows: string[][];
  rowCount: number;
  colCount: number;
  numericSummaries: NumericColumnSummary[];
}

export interface NotebookCell {
  index: number;
  cellType: "code" | "markdown" | "raw";
  executionCount: number | null;
  source: string;
  outputs: Array<{ kind: "text" | "error" | "image" | "svg"; content: string }>;
}

export interface NotebookData {
  kernelName: string;
  language: string;
  nbformat: number;
  codeCells: number;
  markdownCells: number;
  cells: NotebookCell[];
}

export interface SequenceRecord {
  id: string;
  description: string;
  alphabet: "DNA" | "RNA" | "Protein" | "Unknown";
  sequence: string;
  length: number;
  gcPercent?: number;
  tmCelsius?: number;
  reverseComplement?: string;
  meanPhred?: number;
  q30Percent?: number;
}

export interface StructureAtomPoint {
  x: number;
  y: number;
  z: number;
  chain: string;
  resName: string;
}

export interface StructureData {
  title: string;
  method: string;
  resolutionAngstrom: number | null;
  atomCount: number;
  residueCount: number;
  chains: string[];
  ligands: string[];
  helixCount: number;
  sheetCount: number;
  backbonePoints: StructureAtomPoint[];
}

export interface ChemistryMolecule {
  name: string;
  atoms: Array<{ x: number; y: number; element: string }>;
  bonds: Array<{ from: number; to: number; order: number }>;
  formula: string;
  molarMass: number | null;
}

export interface ManuscriptData {
  wordCount: number;
  lineCount: number;
  headings: string[];
  citekeys: string[];
  statcheckCount: number;
  statcheckErrors: number;
  blindLeakCount: number;
  rawText: string;
}

export interface ParsedScientificFile {
  id: string;
  filename: string;
  extension: string;
  kind: ScientificFileKind;
  byteSize: number;
  summary: string;
  rawText?: string;
  tabular?: TabularData;
  notebook?: NotebookData;
  sequences?: SequenceRecord[];
  structure?: StructureData;
  molecules?: ChemistryMolecule[];
  manuscript?: ManuscriptData;
}

export const ALL_SCIENTIFIC_ACCEPT =
  ".pdf,.xfdf,.bib,.bibtex,.ris,.enw,.nbib,.tex,.ltx,.qmd,.rmd,.typ,.md,.markdown,.ipynb,.csv,.tsv,.fasta,.fa,.fna,.faa,.fastq,.fq,.pdb,.ent,.cif,.mmcif,.sdf,.mol,.scientifica-pack,.png,.jpg,.jpeg";

export function detectScientificFileKind(filename: string): { extension: string; kind: ScientificFileKind } {
  const parts = filename.toLowerCase().split(".");
  const ext = parts.length > 1 ? parts[parts.length - 1] : "";
  switch (ext) {
    case "pdf":
      return { extension: ext, kind: "pdf" };
    case "csv":
    case "tsv":
      return { extension: ext, kind: "tabular" };
    case "ipynb":
      return { extension: ext, kind: "notebook" };
    case "fasta":
    case "fa":
    case "fna":
    case "faa":
    case "ffn":
      return { extension: ext, kind: "fasta" };
    case "fastq":
    case "fq":
      return { extension: ext, kind: "fastq" };
    case "pdb":
    case "ent":
      return { extension: ext, kind: "pdb" };
    case "cif":
    case "mmcif":
      return { extension: ext, kind: "cif" };
    case "sdf":
    case "mol":
      return { extension: ext, kind: "chemistry" };
    case "tex":
    case "ltx":
    case "qmd":
    case "rmd":
    case "typ":
    case "md":
    case "markdown":
      return { extension: ext, kind: "manuscript" };
    case "bib":
    case "bibtex":
    case "ris":
    case "enw":
    case "nbib":
      return { extension: ext, kind: "bibliography" };
    case "xfdf":
      return { extension: ext, kind: "xfdf" };
    case "scientifica-pack":
      return { extension: ext, kind: "pack" };
    case "png":
    case "jpg":
    case "jpeg":
      return { extension: ext, kind: "image" };
    default:
      return { extension: ext, kind: "unknown" };
  }
}

function parseDelimitedLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delim && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseRfc4180Rows(text: string, delim: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delim && !inQuotes) {
      row.push(cur.trim());
      cur = "";
    } else if ((ch === "\n" || ch === "\r") && !inQuotes) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cur.trim());
      if (row.some(cell => cell.length > 0)) rows.push(row);
      row = [];
      cur = "";
    } else {
      cur += ch;
    }
  }
  row.push(cur.trim());
  if (row.some(cell => cell.length > 0)) rows.push(row);
  return rows;
}

export function parseTabularText(text: string, ext: string): TabularData {
  const cleaned = text.replace(/^\uFEFF/, "").trim();
  if (!cleaned) {
    return { delimiter: ",", headers: [], rows: [], rowCount: 0, colCount: 0, numericSummaries: [] };
  }
  let delim = ext === "tsv" ? "\t" : ",";
  if (ext !== "tsv") {
    let tabs = 0, commas = 0, semis = 0, inQ = false;
    for (let i = 0; i < cleaned.length; i++) {
      const ch = cleaned[i]!;
      if (ch === '"') inQ = !inQ;
      else if ((ch === "\n" || ch === "\r") && !inQ) break;
      else if (!inQ) {
        if (ch === "\t") tabs++;
        else if (ch === ",") commas++;
        else if (ch === ";") semis++;
      }
    }
    if (tabs > commas && tabs > semis) delim = "\t";
    else if (semis > commas) delim = ";";
  }
  const allRows = parseRfc4180Rows(cleaned, delim);
  if (allRows.length === 0) {
    return { delimiter: delim, headers: [], rows: [], rowCount: 0, colCount: 0, numericSummaries: [] };
  }
  const headers = allRows[0]!;
  const rows: string[][] = [];
  const numericCols: number[][] = headers.map(() => []);
  for (let i = 1; i < allRows.length; i++) {
    const cols = allRows[i]!;
    if (rows.length < 500) rows.push(cols);
    for (let c = 0; c < headers.length; c++) {
      let raw = (cols[c] ?? "").trim();
      if (delim === ";") {
        // European semicolon CSV: "1.234,56" or "3,14" -> decimal dot
        if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(raw)) {
          raw = raw.replace(/\./g, "").replace(",", ".");
        } else if (/^-?\d+,\d+([eE][+-]?\d+)?$/.test(raw)) {
          raw = raw.replace(",", ".");
        }
      } else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(raw)) {
        raw = raw.replace(/,/g, "");
      }
      if (raw !== "" && /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(raw)) {
        const v = Number(raw);
        if (Number.isFinite(v)) numericCols[c].push(v);
      }
    }
  }
  const numericSummaries: NumericColumnSummary[] = [];
  numericCols.forEach((vals, c) => {
    if (vals.length >= 2) {
      const st = calcDescriptiveStats(vals);
      if (st) {
        numericSummaries.push({
          column: headers[c] || `col_${c + 1}`,
          n: st.n,
          mean: st.mean,
          sd: st.sd,
          median: st.median,
          iqr: st.iqr,
          min: st.min,
          max: st.max,
          values: vals,
        });
      }
    }
  });
  return {
    delimiter: delim === "\t" ? "TAB" : delim,
    headers,
    rows,
    rowCount: Math.max(0, allRows.length - 1),
    colCount: headers.length,
    numericSummaries,
  };
}

export function parseNotebookText(text: string): NotebookData | null {
  try {
    const obj = JSON.parse(text) as {
      nbformat?: number;
      metadata?: { kernelspec?: { display_name?: string; name?: string }; language_info?: { name?: string } };
      cells?: Array<{
        cell_type?: string;
        execution_count?: number | null;
        source?: string | string[];
        outputs?: Array<{
          output_type?: string;
          text?: string | string[];
          ename?: string;
          evalue?: string;
          data?: Record<string, string | string[]>;
        }>;
      }>;
    };
    if (!Array.isArray(obj.cells)) return null;
    const joinSrc = (s?: string | string[]) => (Array.isArray(s) ? s.join("") : typeof s === "string" ? s : "");
    let codeCells = 0;
    let markdownCells = 0;
    const cells: NotebookCell[] = obj.cells.map((c, index) => {
      const cellType = c.cell_type === "markdown" ? "markdown" : c.cell_type === "raw" ? "raw" : "code";
      if (cellType === "code") codeCells++;
      if (cellType === "markdown") markdownCells++;
      const outputs: NotebookCell["outputs"] = [];
      for (const o of c.outputs ?? []) {
        if (o.text) {
          outputs.push({ kind: "text", content: joinSrc(o.text) });
        }
        if (o.data) {
          if (o.data["image/png"]) {
            const b64 = joinSrc(o.data["image/png"]).replace(/\s+/g, "");
            outputs.push({ kind: "image", content: `data:image/png;base64,${b64}` });
          } else if (o.data["image/svg+xml"]) {
            outputs.push({ kind: "svg", content: joinSrc(o.data["image/svg+xml"]) });
          } else if (o.data["text/plain"]) {
            outputs.push({ kind: "text", content: joinSrc(o.data["text/plain"]) });
          }
        }
        if (o.ename) {
          outputs.push({ kind: "error", content: `${o.ename}: ${o.evalue ?? ""}` });
        }
      }
      return {
        index,
        cellType,
        executionCount: typeof c.execution_count === "number" ? c.execution_count : null,
        source: joinSrc(c.source),
        outputs,
      };
    });
    return {
      kernelName: obj.metadata?.kernelspec?.display_name || obj.metadata?.kernelspec?.name || "Python 3",
      language: obj.metadata?.language_info?.name || "python",
      nbformat: obj.nbformat ?? 4,
      codeCells,
      markdownCells,
      cells,
    };
  } catch {
    return null;
  }
}

function classifySeq(seq: string): {
  alphabet: SequenceRecord["alphabet"];
  gcPercent?: number;
  tmCelsius?: number;
  reverseComplement?: string;
} {
  const clean = seq.replace(/[^A-Za-z]/g, "").toUpperCase();
  if (!clean) return { alphabet: "Unknown" };
  const dnaCount = (clean.match(/[ACGTN]/g) || []).length;
  const rnaCount = (clean.match(/[ACGUN]/g) || []).length;
  if (dnaCount / clean.length >= 0.92) {
    const s = analyzeDNA(clean);
    return {
      alphabet: "DNA",
      gcPercent: s?.gcPercent,
      tmCelsius: s?.saltTmC,
      reverseComplement: s?.reverseComplement,
    };
  }
  if (rnaCount / clean.length >= 0.92) {
    const gc = ((clean.match(/[GC]/g) || []).length / clean.length) * 100;
    return { alphabet: "RNA", gcPercent: Math.round(gc * 100) / 100 };
  }
  return { alphabet: "Protein" };
}

export function parseFastaText(text: string): SequenceRecord[] {
  const records: SequenceRecord[] = [];
  let curId = "";
  let curDesc = "";
  let curSeq = "";
  const flush = () => {
    if (!curId && !curSeq) return;
    const clean = curSeq.replace(/\s+/g, "").toUpperCase();
    const meta = classifySeq(clean);
    records.push({
      id: curId || `seq_${records.length + 1}`,
      description: curDesc,
      sequence: clean,
      length: clean.length,
      ...meta,
    });
  };
  for (const raw of text.split(/\r?\n/)) {
    const t = raw.trim();
    if (!t || t.startsWith(";")) continue;
    if (t.startsWith(">")) {
      flush();
      const rest = t.slice(1).trim();
      const spaceIdx = rest.search(/\s/);
      curId = spaceIdx >= 0 ? rest.slice(0, spaceIdx) : rest;
      curDesc = spaceIdx >= 0 ? rest.slice(spaceIdx + 1).trim() : "";
      curSeq = "";
    } else {
      curSeq += t;
    }
  }
  flush();
  return records;
}

export function parseFastqText(text: string): SequenceRecord[] {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const records: SequenceRecord[] = [];
  let i = 0;
  while (i < lines.length) {
    if (!lines[i]!.startsWith("@")) {
      i++;
      continue;
    }
    const rest = lines[i]!.slice(1).trim();
    const spaceIdx = rest.search(/\s/);
    const id = spaceIdx >= 0 ? rest.slice(0, spaceIdx) : rest;
    const description = spaceIdx >= 0 ? rest.slice(spaceIdx + 1).trim() : "";
    i++;
    let seq = "";
    while (i < lines.length && !lines[i]!.startsWith("+")) {
      seq += lines[i]!.toUpperCase();
      i++;
    }
    if (i >= lines.length || !lines[i]!.startsWith("+")) break;
    i++;
    let qual = "";
    while (i < lines.length && qual.length < seq.length) {
      qual += lines[i]!;
      i++;
    }
    if (!seq) continue;
    const phreds = Array.from(qual.slice(0, seq.length)).map(c => Math.max(0, c.charCodeAt(0) - 33));
    const meanPhred = phreds.length
      ? Math.round((phreds.reduce((a, b) => a + b, 0) / phreds.length) * 100) / 100
      : undefined;
    const q30Percent = phreds.length
      ? Math.round((phreds.filter(q => q >= 30).length / phreds.length) * 10000) / 100
      : undefined;
    records.push({
      id,
      description,
      sequence: seq,
      length: seq.length,
      meanPhred,
      q30Percent,
      ...classifySeq(seq),
    });
  }
  return records;
}

export function parsePdbOrCifText(text: string, isCif: boolean): StructureData {
  const titleParts: string[] = [];
  let method = "";
  let resolution: number | null = null;
  let atomCount = 0;
  let helixCount = 0;
  let sheetCount = 0;
  const chains = new Set<string>();
  const residues = new Set<string>();
  const ligands = new Set<string>();
  const backbonePoints: StructureAtomPoint[] = [];
  let seenEndModel = false;
  const cifCols: string[] = [];
  let inAtomSiteLoop = false;

  for (const line of text.split(/\r?\n/)) {
    if (!isCif) {
      if (line.startsWith("ENDMDL")) {
        seenEndModel = true;
        continue;
      }
      if (line.startsWith("TITLE")) {
        const part = line.slice(10).trim();
        if (part) titleParts.push(part);
      } else if (line.startsWith("EXPDTA")) {
        method = line.slice(10).trim() || method;
      } else if (line.startsWith("REMARK   2 RESOLUTION.")) {
        const after = line.split("RESOLUTION.")[1] || "";
        const m = after.match(/(\d+(?:\.\d+)?)/);
        if (m) resolution = Number(m[1]);
      } else if (line.startsWith("ATOM  ") && !seenEndModel) {
        const altLoc = line.slice(16, 17);
        if (altLoc && altLoc !== " " && altLoc !== "A") continue;
        atomCount++;
        const atomName = line.slice(12, 16).trim();
        const resName = line.slice(17, 20).trim();
        const chain = line.slice(21, 22).trim() || "A";
        const resSeq = line.slice(22, 26).trim();
        const iCode = line.slice(26, 27).trim();
        chains.add(chain);
        residues.add(`${chain}:${resSeq}${iCode}`);
        if (atomName === "CA" && backbonePoints.length < 1200) {
          const x = Number(line.slice(30, 38).trim());
          const y = Number(line.slice(38, 46).trim());
          const z = Number(line.slice(46, 54).trim());
          if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
            backbonePoints.push({ x, y, z, chain, resName });
          }
        }
      } else if (line.startsWith("HETATM") && !seenEndModel) {
        atomCount++;
        const res = line.slice(17, 20).trim();
        if (res && res !== "HOH" && res !== "WAT") ligands.add(res);
      } else if (line.startsWith("HELIX ")) {
        helixCount++;
      } else if (line.startsWith("SHEET ")) {
        sheetCount++;
      }
    } else {
      const t = line.trim();
      if (t === "loop_") {
        cifCols.length = 0;
        inAtomSiteLoop = false;
      } else if (t.startsWith("_atom_site.")) {
        inAtomSiteLoop = true;
        cifCols.push(t.split(/\s+/)[0]!);
      } else if (t.startsWith("_struct.title")) {
        titleParts.push(t.replace("_struct.title", "").trim().replace(/^['"]|['"]$/g, ""));
      } else if (t.startsWith("_exptl.method")) {
        method = t.replace("_exptl.method", "").trim().replace(/^['"]|['"]$/g, "");
      } else if (t.startsWith("_refine.ls_d_res_high")) {
        const v = Number(t.split(/\s+/)[1]);
        if (Number.isFinite(v)) resolution = v;
      } else if (t.startsWith("ATOM ") || t.startsWith("HETATM ")) {
        const cols = t.split(/\s+/);
        const colIdx = (name: string, fallback: number) => {
          if (!inAtomSiteLoop || cifCols.length === 0) return fallback;
          const idx = cifCols.indexOf(name);
          return idx >= 0 ? idx : fallback;
        };
        const modelIdx = inAtomSiteLoop ? cifCols.indexOf("_atom_site.pdbx_PDB_model_num") : -1;
        if (modelIdx >= 0 && cols[modelIdx] && cols[modelIdx] !== "1") continue;
        const altIdx = inAtomSiteLoop ? cifCols.indexOf("_atom_site.label_alt_id") : -1;
        if (altIdx >= 0 && cols[altIdx] && cols[altIdx] !== "." && cols[altIdx] !== "?" && cols[altIdx] !== "A") continue;

        const iAtom = colIdx("_atom_site.label_atom_id", 3);
        const iRes = colIdx("_atom_site.label_comp_id", 5);
        const iChain = colIdx("_atom_site.auth_asym_id", colIdx("_atom_site.label_asym_id", 6));
        const iSeq = colIdx("_atom_site.auth_seq_id", colIdx("_atom_site.label_seq_id", 8));
        const iX = colIdx("_atom_site.Cartn_x", 10);
        const iY = colIdx("_atom_site.Cartn_y", 11);
        const iZ = colIdx("_atom_site.Cartn_z", 12);
        const maxNeeded = Math.max(iAtom, iRes, iChain, iSeq, iX, iY, iZ);
        if (cols.length > maxNeeded) {
          atomCount++;
          const atomName = cols[iAtom]!;
          const resName = cols[iRes]!;
          const chain = cols[iChain]!;
          const resSeq = cols[iSeq]!;
          if (t.startsWith("ATOM ")) {
            chains.add(chain);
            residues.add(`${chain}:${resSeq}`);
            if (atomName === "CA" && backbonePoints.length < 1200) {
              const x = Number(cols[iX]);
              const y = Number(cols[iY]);
              const z = Number(cols[iZ]);
              if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
                backbonePoints.push({ x, y, z, chain, resName });
              }
            }
          } else if (resName !== "HOH" && resName !== "WAT") {
            ligands.add(resName);
          }
        }
      }
    }
  }

  return {
    title: titleParts.join(" ") || (isCif ? "mmCIF Structure" : "PDB Structure"),
    method: method || "Unknown",
    resolutionAngstrom: resolution,
    atomCount,
    residueCount: residues.size,
    chains: Array.from(chains).sort(),
    ligands: Array.from(ligands).sort(),
    helixCount,
    sheetCount,
    backbonePoints,
  };
}

const STANDARD_VALENCE: Record<string, number> = {
  B: 3,
  C: 4,
  N: 3,
  O: 2,
  F: 1,
  Si: 4,
  P: 3,
  S: 2,
  Cl: 1,
  Br: 1,
  I: 1,
};

export function parseMolOrSdfText(text: string): ChemistryMolecule[] {
  const molecules: ChemistryMolecule[] = [];
  for (const rawBlock of text.split("$$$$")) {
    // Strip leading newline left right after a preceding `$$$$` record separator
    const block = rawBlock.replace(/^(?:\r?\n)+/, "");
    const lines = block.split(/\r?\n/);
    if (!lines.some(l => l.trim().length > 0) || lines.length < 4) continue;
    const name = lines[0].trim() || `Molecule ${molecules.length + 1}`;
    const countsLine = lines[3] || "";
    const atomCount = Number.parseInt(countsLine.slice(0, 3).trim(), 10) || 0;
    const bondCount = Number.parseInt(countsLine.slice(3, 6).trim(), 10) || 0;
    const atoms: ChemistryMolecule["atoms"] = [];
    const counts: Record<string, number> = {};
    for (let i = 0; i < atomCount && 4 + i < lines.length; i++) {
      const l = lines[4 + i];
      const x = Number(l.slice(0, 10).trim()) || 0;
      const y = Number(l.slice(10, 20).trim()) || 0;
      const el = (l.slice(31, 34).trim() || l.trim().split(/\s+/)[3] || "C").trim();
      atoms.push({ x, y, element: el });
      if (/^[A-Za-z]{1,2}$/.test(el)) {
        counts[el] = (counts[el] ?? 0) + 1;
      }
    }
    const bonds: ChemistryMolecule["bonds"] = [];
    const bondOrderSum = new Array<number>(atoms.length).fill(0);
    for (let i = 0; i < bondCount && 4 + atomCount + i < lines.length; i++) {
      const l = lines[4 + atomCount + i];
      const a1 = Number.parseInt(l.slice(0, 3).trim(), 10) - 1;
      const a2 = Number.parseInt(l.slice(3, 6).trim(), 10) - 1;
      const order = Number.parseInt(l.slice(6, 9).trim(), 10) || 1;
      if (a1 >= 0 && a2 >= 0 && a1 < atoms.length && a2 < atoms.length) {
        bonds.push({ from: a1, to: a2, order });
        const contrib = order === 4 ? 1.5 : Math.min(3, Math.max(1, order));
        bondOrderSum[a1] += contrib;
        bondOrderSum[a2] += contrib;
      }
    }
    // Add implicit hydrogens from standard neutral valences for hydrogen-suppressed V2000 graphs
    let implicitH = 0;
    for (let i = 0; i < atoms.length; i++) {
      const v = STANDARD_VALENCE[atoms[i]!.element];
      if (v !== undefined) {
        const deficit = Math.floor(v - bondOrderSum[i]! + 1e-6);
        if (deficit > 0) implicitH += deficit;
      }
    }
    if (implicitH > 0) {
      counts.H = (counts.H ?? 0) + implicitH;
    }
    // True IUPAC Hill formula order: C then H first ONLY for carbon-containing compounds; strict alphabetical otherwise
    const hasCarbon = "C" in counts;
    const els = Object.keys(counts).sort((a, b) => {
      if (hasCarbon) {
        if (a === "C") return -1;
        if (b === "C") return 1;
        if (a === "H") return -1;
        if (b === "H") return 1;
      }
      return a.localeCompare(b);
    });
    const formula = els.map(e => (counts[e] > 1 ? `${e}${counts[e]}` : e)).join("");
    const mw = formula ? analyzeFormula(formula)?.molarMass ?? null : null;
    molecules.push({ name, atoms, bonds, formula, molarMass: mw });
  }
  return molecules;
}

export function parseManuscriptText(text: string): ManuscriptData {
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const lines = text.split(/\r?\n/);
  const headings: string[] = [];
  const citekeys = new Set<string>();
  for (const line of lines) {
    const t = line.trim();
    if (/^#{1,6}\s+/.test(t)) headings.push(t.replace(/^#{1,6}\s+/, ""));
    else if (/^={1,4}\s+/.test(t)) headings.push(t.replace(/^={1,4}\s+/, ""));
    else {
      const m = t.match(/\\(?:sub)*section\*?\{([^}]+)\}/);
      if (m) headings.push(m[1].trim());
    }
  }
  for (const m of text.matchAll(/\\cite[a-zA-Z*]*\{([^}]+)\}/g)) {
    for (const k of m[1].split(",")) {
      const key = k.trim();
      if (key) citekeys.add(key);
    }
  }
  for (const m of text.matchAll(/\[@([A-Za-z0-9_:-]+)\]/g)) {
    citekeys.add(m[1]);
  }
  const stats = runStatCheck(text);
  const statcheckErrors = stats.filter(s => s.status !== "consistent").length;
  const leaks = auditDoubleBlind(text);
  return {
    wordCount: words,
    lineCount: lines.length,
    headings,
    citekeys: Array.from(citekeys).sort(),
    statcheckCount: stats.length,
    statcheckErrors,
    blindLeakCount: leaks.length,
    rawText: text,
  };
}

export function parseScientificFileContent(filename: string, text: string, byteSize = text.length): ParsedScientificFile {
  const { extension, kind } = detectScientificFileKind(filename);
  const base: ParsedScientificFile = {
    id: `${filename}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    filename,
    extension,
    kind,
    byteSize,
    summary: `${filename} (${byteSize} bytes)`,
    rawText: text,
  };

  if (kind === "tabular") {
    const tabular = parseTabularText(text, extension);
    return {
      ...base,
      tabular,
      summary: `${extension.toUpperCase()} · ${tabular.rowCount} rows × ${tabular.colCount} cols · ${tabular.numericSummaries.length} numeric columns`,
    };
  }
  if (kind === "notebook") {
    const notebook = parseNotebookText(text);
    return {
      ...base,
      notebook: notebook ?? undefined,
      summary: notebook
        ? `Jupyter (${notebook.kernelName}) · ${notebook.cells.length} cells (${notebook.codeCells} code, ${notebook.markdownCells} md)`
        : "Invalid .ipynb JSON",
    };
  }
  if (kind === "fasta") {
    const sequences = parseFastaText(text);
    const total = sequences.reduce((a, s) => a + s.length, 0);
    return {
      ...base,
      sequences,
      summary: `FASTA · ${sequences.length} sequence(s) · ${total.toLocaleString()} bp/aa`,
    };
  }
  if (kind === "fastq") {
    const sequences = parseFastqText(text);
    const total = sequences.reduce((a, s) => a + s.length, 0);
    return {
      ...base,
      sequences,
      summary: `FASTQ · ${sequences.length} read(s) · ${total.toLocaleString()} bp`,
    };
  }
  if (kind === "pdb" || kind === "cif") {
    const structure = parsePdbOrCifText(text, kind === "cif");
    return {
      ...base,
      structure,
      summary: `${kind.toUpperCase()} · ${structure.method} · ${structure.atomCount.toLocaleString()} atoms · ${structure.residueCount} residues`,
    };
  }
  if (kind === "chemistry") {
    const molecules = parseMolOrSdfText(text);
    return {
      ...base,
      molecules,
      summary: `${extension.toUpperCase()} · ${molecules.length} molecule(s)`,
    };
  }
  if (kind === "manuscript") {
    const manuscript = parseManuscriptText(text);
    return {
      ...base,
      manuscript,
      summary: `${extension.toUpperCase()} · ${manuscript.wordCount.toLocaleString()} words · ${manuscript.citekeys.length} citations · ${manuscript.statcheckCount} statcheck`,
    };
  }
  return base;
}
