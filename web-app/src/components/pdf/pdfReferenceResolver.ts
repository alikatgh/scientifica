// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-Room Deterministic In-PDF Bibliography & Figure/Table Cross-Reference Resolver:
// Parses a paper's References section offline (numbered [1]/1. and Author-Year formats)
// so selecting "[12]" or "(Vaswani et al., 2017)" or "Figure 2" previews the target in place.

import type { Publication } from "../../engines/types";

export interface ParsedPdfReference {
  id: string;
  index?: number;
  firstAuthorSurname?: string;
  year?: string;
  titleGuess: string;
  rawText: string;
  doi?: string;
  arxiv?: string;
  page: number;
}

export interface PdfDocumentStats {
  pageCount: number;
  wordCount: number;
  estimatedReadMinutes: number;
  headingCount: number;
  figureCount: number;
  tableCount: number;
  referenceCount: number;
  doiCount: number;
}

function guessRefTitle(raw: string): string {
  const quoted = raw.match(/["“]([^"”]{10,180})["”]/);
  if (quoted?.[1]) return quoted[1].replace(/\.$/, "").trim();
  const afterYear = raw.match(/\(\s*(?:19|20)\d{2}[a-z]?\s*\)\.?\s+([^.]{10,180})/);
  if (afterYear?.[1]) return afterYear[1].trim();
  const cleaned = raw.replace(/\b(?:doi:\s*\S+|arXiv:\s*\S+|https?:\/\/\S+|10\.\d{4,9}\/\S+)/gi, "").trim();
  const segs = cleaned
    .split(/\.\s+/)
    .map(s => s.trim())
    .filter(s => s.length >= 12 && !/^(?:doi|arxiv|http)/i.test(s));
  const best = segs.find(s => !/^[A-Z][A-Za-z'-]+,\s+[A-Z]\./.test(s)) ?? segs[0];
  return (best ?? raw).replace(/\.$/, "").slice(0, 160);
}

export interface FigureTableMatch {
  label: string;
  page: number;
  caption: string;
}

const REF_HEADING_RE = /^(?:\d+\.?\s+)?(?:references|bibliography|works\s+cited|literature\s+cited)\s*$/im;
const DOI_RE = /\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/;
const ARXIV_RE = /\barXiv:\s*(\d{4}\.\d{4,5}(?:v\d+)?)\b/i;

/**
 * Extracts structured bibliography entries from extracted PDF pages (100% deterministic, offline).
 */
export function parseBibliographyFromPages(
  pages: Array<{ page: number; text: string }>
): ParsedPdfReference[] {
  if (pages.length === 0) return [];
  // Find the first genuine References section heading after front matter / TOC
  // (avoids breaking on the last page's running "REFERENCES" header which would drop pages 1..N-1).
  const isRefHeading = (t: string) =>
    REF_HEADING_RE.test(t) ||
    /(?:^|\n)\s*(?:\d+\.?\s+)?(?:references|bibliography|works\s+cited|literature\s+cited)(?:\s*(?:\n|$)|\s+\[\d+\])/i.test(t) ||
    /\bREFERENCES\b/.test(t);
  let refStartIdx = -1;
  const minScan = pages.length > 3 ? 1 : 0;
  for (let i = minScan; i < pages.length; i++) {
    const t = pages[i]!.text;
    // Skip Table of Contents pages (dotted leaders + multiple section numbers)
    if (/(?:table of contents|contents)\b/i.test(t) && /\.{4,}\s*\d+/.test(t)) continue;
    if (isRefHeading(t)) {
      refStartIdx = i;
      break;
    }
  }
  if (refStartIdx < 0 && pages.length > 0 && isRefHeading(pages[0]!.text)) {
    refStartIdx = 0;
  }
  if (refStartIdx < 0) return [];

  const refs: ParsedPdfReference[] = [];
  const seen = new Set<string>();

  for (let pi = refStartIdx; pi < pages.length; pi++) {
    const pg = pages[pi]!;
    let body = pg.text;
    if (pi === refStartIdx) {
      const m = body.match(/(?:^|\n)\s*(?:\d+\.?\s+)?(?:references|bibliography|works\s+cited|literature\s+cited)\b[:\s]*/i);
      if (m && m.index !== undefined) {
        body = body.slice(m.index + m[0].length);
      }
    }

    // Mode A: Numbered bracketed `[1] ... [2] ...`
    const bracketMatches = Array.from(body.matchAll(/(?:^|\s)\[(\d{1,3})\]\s+/g));
    if (bracketMatches.length >= 2) {
      for (let k = 0; k < bracketMatches.length; k++) {
        const cur = bracketMatches[k]!;
        const idxNum = Number(cur[1]);
        const start = (cur.index ?? 0) + cur[0].length;
        const end = k + 1 < bracketMatches.length ? (bracketMatches[k + 1]!.index ?? body.length) : body.length;
        const raw = body.slice(start, end).replace(/\s+/g, " ").trim().slice(0, 420);
        if (raw.length < 12) continue;
        const key = `num-${idxNum}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const yearM = raw.match(/\b(19\d{2}|20\d{2})\b/);
        const surnameM = raw.match(/^([A-Z][A-Za-z'-]{1,24})/);
        refs.push({
          id: key,
          index: idxNum,
          firstAuthorSurname: surnameM?.[1]?.toLowerCase(),
          year: yearM?.[1],
          titleGuess: guessRefTitle(raw),
          rawText: raw,
          doi: raw.match(DOI_RE)?.[1]?.replace(/[.,;)]+$/, ""),
          arxiv: raw.match(ARXIV_RE)?.[1],
          page: pg.page,
        });
      }
      continue;
    }

    // Mode B: Line-anchored numbered `1. Author ...` or Author-Year entries
    const lines = body.split(/\n+/).map(l => l.trim()).filter(Boolean);
    let curNum: number | undefined;
    let buf: string[] = [];

    const flush = () => {
      const raw = buf.join(" ").replace(/\s+/g, " ").trim().slice(0, 420);
      buf = [];
      if (raw.length < 20) return;
      const yearM = raw.match(/\b((?:19|20)\d{2}[a-z]?)\b/);
      const yearPure = yearM?.[1]?.slice(0, 4);
      const surnameM = raw.match(/^([A-Z][A-Za-z'-]{1,24})(?:,|\s)/);
      const key = curNum !== undefined ? `num-${curNum}` : `ay-${surnameM?.[1]?.toLowerCase() ?? "ref"}-${yearM?.[1] ?? refs.length}`;
      if (seen.has(key)) return;
      seen.add(key);
      refs.push({
        id: key,
        index: curNum,
        firstAuthorSurname: surnameM?.[1]?.toLowerCase(),
        year: yearPure,
        titleGuess: guessRefTitle(raw),
        rawText: raw,
        doi: raw.match(DOI_RE)?.[1]?.replace(/[.,;)]+$/, ""),
        arxiv: raw.match(ARXIV_RE)?.[1],
        page: pg.page,
      });
    };

    for (const line of lines) {
      const numStart = line.match(/^(\d{1,3})\.\s+(.+)/);
      const ayStart = !numStart && /^[A-Z][A-Za-z'-]+,\s+[A-Z]\./.test(line) && buf.length > 0;
      if (numStart) {
        flush();
        curNum = Number(numStart[1]);
        buf.push(numStart[2]!);
      } else if (ayStart) {
        flush();
        curNum = undefined;
        buf.push(line);
      } else {
        buf.push(line);
      }
    }
    flush();
  }

  return refs;
}

/**
 * Resolves inline citations inside selected text (e.g. `[12]`, `[3, 5-7]`, `(Vaswani et al., 2017)`, `Smith (2021)`).
 */
export function resolveInlineCitations(
  selectionText: string,
  refs: ParsedPdfReference[]
): ParsedPdfReference[] {
  if (!selectionText.trim() || refs.length === 0) return [];
  const found: ParsedPdfReference[] = [];
  const seen = new Set<string>();
  const addRef = (r: ParsedPdfReference | undefined) => {
    if (r && !seen.has(r.id)) {
      seen.add(r.id);
      found.push(r);
    }
  };

  // 1. Numeric bracket citations: [12], [1, 4, 7], [2-4], [2–4], [2−4]
  const byIndex = new Map<number, ParsedPdfReference>();
  for (const r of refs) {
    if (r.index !== undefined) byIndex.set(r.index, r);
  }
  for (const m of selectionText.matchAll(/\[([\d,\s\-–−]+)\]/g)) {
    for (const part of m[1]!.split(",")) {
      const trimmed = part.trim();
      const range = trimmed.match(/^(\d+)\s*[-–−]\s*(\d+)$/);
      if (range) {
        const a = Number(range[1]);
        const b = Math.min(a + 8, Number(range[2]));
        for (let n = a; n <= b; n++) addRef(byIndex.get(n));
      } else if (/^\d+$/.test(trimmed)) {
        addRef(byIndex.get(Number(trimmed)));
      }
    }
  }

  // 2. Author-Year citations: (Vaswani et al., 2017) or Smith & Doe (2021a)
  const STOP_WORDS = new Set([
    "in", "from", "since", "during", "after", "before", "between", "until", "by", "on",
    "at", "to", "for", "the", "a", "an", "table", "figure", "section", "chapter", "year",
  ]);
  for (const m of selectionText.matchAll(/\b([A-Z][A-Za-z'-]{1,24})(?:[ \t]+(?:et[ \t]+al\.?|&|and)(?:[ \t]+[A-Z][A-Za-z'-]{1,24})?)?[,\t (]{1,4}((?:19|20)\d{2})[a-z]?\b/g)) {
    const surname = m[1]!.toLowerCase();
    if (STOP_WORDS.has(surname)) continue;
    const year = m[2]!;
    const surnameBoundaryRe = new RegExp(`\\b${surname.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    const match = refs.find(
      r =>
        r.year === year &&
        (r.firstAuthorSurname === surname || surnameBoundaryRe.test(r.rawText))
    );
    addRef(match);
  }

  return found.slice(0, 5);
}

/**
 * Resolves a selected figure/table mention (`Figure 2`, `Fig. 1.2`, `Table 1`) to its caption page.
 */
export function resolveFigureOrTableMention(
  selectionText: string,
  pages: Array<{ page: number; text: string }>
): FigureTableMatch | null {
  const m = selectionText.match(/\b(Fig(?:ure|\.)?|Table|Tbl\.?)\s+([S]?\d+(?:\.\d+)?)[A-Za-z]?\b/i);
  if (!m) return null;
  const isTable = /^t/i.test(m[1]!);
  const num = m[2]!;
  const escapedNum = num.replace(/\./g, "\\.");
  const kindWord = isTable ? "Table" : "Figure";
  const captionRe = isTable
    ? new RegExp(`(?:^|\\n)\\s*(?:Table|Tbl\\.?)\\s+${escapedNum}(?![\\d.])\\s*[:.\\-—]`, "i")
    : new RegExp(`(?:^|\\n)\\s*(?:Figure|Fig\\.?)\\s+${escapedNum}(?![\\d.])\\s*[:.\\-—]`, "i");

  for (const pg of pages) {
    const hit = pg.text.match(captionRe);
    if (hit && hit.index !== undefined) {
      const snippet = pg.text
        .slice(hit.index, hit.index + 180)
        .replace(/\s+/g, " ")
        .trim();
      return { label: `${kindWord} ${num}`, page: pg.page, caption: snippet };
    }
  }
  return null;
}

/**
 * Normalizes copied/extracted PDF text by expanding Unicode ligatures (ﬁ, ﬂ, ﬀ, ﬃ, ﬄ),
 * removing soft hyphens, and rejoining line-break hyphenated words (`algo-\nrithm` -> `algorithm`).
 */
export function normalizePdfText(raw: string): string {
  return raw
    .replace(/\uFB00/g, "ff")
    .replace(/\uFB01/g, "fi")
    .replace(/\uFB02/g, "fl")
    .replace(/\uFB03/g, "ffi")
    .replace(/\uFB04/g, "ffl")
    .replace(/\uFB05/g, "ft")
    .replace(/\uFB06/g, "st")
    .replace(/\u00AD/g, "")
    .replace(/\u00A0/g, " ")
    .replace(/\r\n?/g, "\n")
    .replace(/([A-Za-z]{2,})-\n[ \t]*([a-z]{2,})/g, "$1$2");
}

const CANONICAL_SECTION_HEADINGS = new Set([
  "abstract",
  "introduction",
  "background",
  "related work",
  "literature review",
  "methods",
  "methodology",
  "materials and methods",
  "experimental setup",
  "experiments",
  "results",
  "results and discussion",
  "discussion",
  "limitations",
  "conclusion",
  "conclusions",
  "ethics statement",
  "broader impact",
  "acknowledgments",
  "acknowledgements",
  "funding",
  "data availability",
  "code availability",
  "references",
  "bibliography",
  "appendix",
  "supplementary material",
]);

const NUMBERED_HEADING_RE = /^(?:\d{1,2}(?:\.\d{1,2}){0,2}|[IVX]{1,4}|[A-Z]\.\d)\.?\s+[A-Z][A-Za-z0-9 ,:&/\-()]{2,70}$/;

/**
 * Automatically detects scholarly section headings across extracted PDF pages so
 * papers without an embedded TOC can generate clickable PDF `/Outlines` in one click.
 */
export function autoDetectPdfHeadings(
  pages: Array<{ page: number; text: string }>
): Array<{ title: string; page: number }> {
  const out: Array<{ title: string; page: number }> = [];
  const seen = new Set<string>();
  for (const pg of pages) {
    const norm = normalizePdfText(pg.text);
    for (const rawLine of norm.split("\n")) {
      const line = rawLine.trim();
      if (line.length < 4 || line.length > 78) continue;
      if (/[.,;]$/.test(line)) continue;
      const lower = line.toLowerCase();
      if (/^(?:fig\.|figure |table |tbl\.|eq\.|equation )/.test(lower)) continue;
      const stripped = lower.replace(/:$/, "").trim();
      const isCanonical = CANONICAL_SECTION_HEADINGS.has(stripped);
      const isNumbered = !isCanonical && NUMBERED_HEADING_RE.test(line) && line.split(/\s+/).length <= 11;
      if ((isCanonical || isNumbered) && !seen.has(stripped)) {
        seen.add(stripped);
        out.push({ title: line.replace(/:$/, ""), page: pg.page });
        if (out.length >= 48) return out;
      }
    }
  }
  return out;
}

/**
 * Exports extracted PDF bibliography entries into clean importable BibTeX.
 */
export function exportParsedRefsBibTeX(refs: ParsedPdfReference[]): string {
  return refs
    .map((r, i) => {
      const auth = (r.firstAuthorSurname || "ref").replace(/[^a-z0-9]/gi, "").toLowerCase() || "ref";
      const yr = r.year || "nd";
      const key = `${auth}${yr}_${r.index ?? i + 1}`;
      const clean = (s: string) => s.replace(/[{}]/g, "");
      const lines = [`@misc{${key},`];
      if (r.firstAuthorSurname) {
        const cap = r.firstAuthorSurname.charAt(0).toUpperCase() + r.firstAuthorSurname.slice(1);
        lines.push(`  author = {${clean(cap)}},`);
      }
      lines.push(`  title = {${clean(r.titleGuess)}},`);
      if (r.year) lines.push(`  year = {${r.year}},`);
      if (r.doi) lines.push(`  doi = {${r.doi}},`);
      if (r.arxiv) lines.push(`  eprint = {${r.arxiv}},\n  archivePrefix = {arXiv},`);
      lines.push(`  note = {${clean(r.rawText)}}`);
      lines.push("}");
      return lines.join("\n");
    })
    .join("\n\n");
}

/**
 * Converts an extracted PDF bibliography entry into a first-class library Publication record.
 */
export function parsedRefToPublication(ref: ParsedPdfReference, sourceCitekey?: string): Publication {
  const surname = ref.firstAuthorSurname
    ? ref.firstAuthorSurname.charAt(0).toUpperCase() + ref.firstAuthorSurname.slice(1)
    : "Unknown";
  const yrNum = ref.year ? Number.parseInt(ref.year, 10) : null;
  const citekey = `${(ref.firstAuthorSurname || "ref").replace(/[^a-z0-9]/gi, "").toLowerCase() || "ref"}${ref.year || "nd"}`;
  return {
    id: crypto.randomUUID(),
    title: ref.titleGuess || ref.rawText.slice(0, 110),
    authors: `${surname} et al.`,
    year: Number.isFinite(yrNum) ? yrNum : null,
    venue: "",
    doi: ref.doi,
    arxivID: ref.arxiv,
    citekey,
    abstractText: "",
    tags: ["extracted-ref", ...(sourceCitekey ? [`cited-by:${sourceCitekey}`] : [])],
    isFavorite: false,
    inReadingQueue: true,
    integrityStatus: "unchecked",
    evidence: {
      researchQuestion: "",
      method: "",
      datasetOrCohort: "",
      keyResult: "",
      limitations: "",
    },
    hasLocalPDF: false,
    notes: `Extracted from ${sourceCitekey ? `${sourceCitekey} ` : ""}p. ${ref.page}:\n${ref.rawText}`,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Computes offline document statistics (words, read time, headings, figures, tables, refs, DOIs).
 */
export function computePdfDocumentStats(
  pages: Array<{ page: number; text: string }>,
  refs?: ParsedPdfReference[],
  headings?: Array<{ title: string; page: number }>
): PdfDocumentStats {
  const refList = refs ?? parseBibliographyFromPages(pages);
  const headingList = headings ?? autoDetectPdfHeadings(pages);
  let words = 0;
  const figs = new Set<string>();
  const tables = new Set<string>();
  const dois = new Set<string>();
  for (const pg of pages) {
    const norm = normalizePdfText(pg.text);
    words += norm.split(/\s+/).filter(Boolean).length;
    for (const m of norm.matchAll(/\b(?:Figure|Fig\.?)\s+([S]?\d+)/gi)) figs.add(m[1]!.toUpperCase());
    for (const m of norm.matchAll(/\b(?:Table|Tbl\.?)\s+([S]?\d+)/gi)) tables.add(m[1]!.toUpperCase());
    for (const m of norm.matchAll(new RegExp(DOI_RE.source, "g"))) {
      dois.add(m[1]!.replace(/[.,;)]+$/, ""));
    }
  }
  return {
    pageCount: pages.length,
    wordCount: words,
    estimatedReadMinutes: Math.max(1, Math.ceil(words / 220)),
    headingCount: headingList.length,
    figureCount: figs.size,
    tableCount: tables.size,
    referenceCount: refList.length,
    doiCount: dois.size,
  };
}
