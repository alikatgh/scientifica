// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-Room Deterministic In-PDF Bibliography & Figure/Table Cross-Reference Resolver:
// Parses a paper's References section offline (numbered [1]/1. and Author-Year formats)
// so selecting "[12]" or "(Vaswani et al., 2017)" or "Figure 2" previews the target in place.

import type { Publication } from "../../engines/types";

export interface ParsedPdfReference {
  id: string;
  index?: number;
  firstAuthorSurname?: string;
  authorsGuess?: string;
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

const TITLE_NON_AUTHOR_WORDS = new Set([
  "neural", "machine", "translation", "attention", "sequence", "deep", "learning",
  "networks", "network", "model", "models", "modeling", "modelling", "language",
  "representations", "representation", "training", "using", "with", "for", "from",
  "towards", "toward", "generating", "generation", "structured", "effective",
  "approaches", "simple", "fast", "factorization", "tricks", "layer", "batch",
  "normalization", "convolutional", "recurrent", "memory", "speech", "recognition",
  "image", "images", "classification", "parsing", "corpus", "english", "statistical",
  "proceedings", "conference", "journal", "workshop", "transactions", "arxiv", "preprint",
  "finding", "structure", "time", "linear", "long", "short", "term", "reinforcement",
]);

export function cleanPdfCitationText(raw: string): string {
  return raw
    .replace(/([\p{L}])-\s+(?=[\p{Ll}])/gu, "$1")
    // Rejoin TeX / PDF.js split diaeresis & accent pairs ("Gr¨ unwald" -> "Grünwald", "M¨ uller" -> "Müller")
    .replace(/¨\s*a/g, "ä")
    .replace(/¨\s*o/g, "ö")
    .replace(/¨\s*u/g, "ü")
    .replace(/¨\s*A/g, "Ä")
    .replace(/¨\s*O/g, "Ö")
    .replace(/¨\s*U/g, "Ü")
    .replace(/´\s*e/g, "é")
    .replace(/´\s*a/g, "á")
    .replace(/´\s*i/g, "í")
    .replace(/´\s*o/g, "ó")
    .replace(/´\s*u/g, "ú")
    .replace(/´\s*c/g, "ć")
    .replace(/`\s*e/g, "è")
    .replace(/`\s*a/g, "à")
    .replace(/ˆ\s*e/g, "ê")
    .replace(/ˆ\s*o/g, "ô")
    .replace(/ˆ\s*a/g, "â")
    .replace(/˜\s*n/g, "ñ")
    .replace(/¸\s*c/g, "ç")
    .replace(/ˇ\s*s/g, "š")
    .replace(/ˇ\s*c/g, "č")
    .replace(/ˇ\s*z/g, "ž")
    .replace(/\uFB00/g, "ff")
    .replace(/\uFB01/g, "fi")
    .replace(/\uFB02/g, "fl")
    .replace(/\uFB03/g, "ffi")
    .replace(/\uFB04/g, "ffl")
    .replace(/\s+/g, " ")
    .trim();
}

export function isLikelyAuthorSegment(seg: string): boolean {
  const s = cleanPdfCitationText(seg).replace(/[¨´`ˆ˜¸]/g, "").trim();
  if (!s || s.length < 4 || s.length > 320) return false;
  if (/[:?!\d()[\]/]/.test(s)) return false;
  // APA / Harvard initials: "Vaswani, A., Shazeer, N." or "M. Schuster and K. K. Paliwal"
  if (/^[\p{Lu}][\p{L}'’\-]+,\s+[\p{Lu}]\./u.test(s)) return true;
  if (/^[\p{Lu}]\.\s+(?:[\p{Lu}]\.\s+)?[\p{Lu}][\p{L}'’\-]+/u.test(s)) return true;

  const words = s.split(/\s+/).filter(Boolean);
  if (words.length < 2) return false;
  if (words.some(w => TITLE_NON_AUTHOR_WORDS.has(w.replace(/[.,;]+$/, "").toLowerCase()))) {
    return false;
  }

  const isConnector = (w: string) =>
    /^(?:and|&|et|al\.?|van|von|den|der|de|del|dos|das|da|di|la|le|du|des|st\.?)$/i.test(w);

  const nonNameWords = words.filter(
    w =>
      !isConnector(w) &&
      !/^[\p{Lu}][\p{L}'’\-.,]*$/u.test(w) &&
      !/^[a-z]{1,8},$/i.test(w) // LaTeX split accent tail like "enboer,"
  );
  if (nonNameWords.length > 0) return false;

  // Reject single-clause title-case phrases without commas/and when > 4 words
  const hasAuthorSeparator = /,|\band\b|&|\bet\s+al\b/i.test(s);
  if (hasAuthorSeparator) return true;
  // Single author "Francois Chollet" or "Jeffrey L. Elman" (2-3 capitalized name words)
  return words.length <= 3;
}

function splitCitationSegments(raw: string): string[] {
  const cleaned = cleanPdfCitationText(raw)
    .replace(/\b(?:URL\s+https?:\/\/\S+|doi:\s*\S+|arXiv:\s*\S+|https?:\/\/\S+|10\.\d{4,9}\/\S+)/gi, "")
    .trim();
  // Protect venue abbreviations & ALL single-letter author initials ("M. Schuster", "K. K. Paliwal", "Quoc V. Le")
  const protectedText = cleaned
    .replace(/\b(In\s+Proc|Proc|Conf|Trans|Int|Symp|Workshop|Adv|Comput|Sci|Rev|Res|J|Vol|No|pp|ed|eds|et\s+al)\./gi, "$1§")
    .replace(/\b([\p{Lu}])\.(?=,|\s+(?:and|&)\b|\s+[\p{Lu}])/gu, "$1§");
  return protectedText
    .split(/\.\s+/)
    .map(s => s.replace(/§/g, ".").trim())
    .filter(s => s.length >= 4 && !/^(?:doi|arxiv|http|url)/i.test(s));
}

function extractAuthorsGuess(raw: string): string | undefined {
  const segs = splitCitationSegments(raw);
  if (segs.length >= 2 && isLikelyAuthorSegment(segs[0]!)) {
    return segs[0]!.replace(/[.,\s]+$/, "").trim();
  }
  return undefined;
}

export function guessRefTitle(raw: string): string {
  const quoted = raw.match(/["“]([^"”]{10,180})["”]/);
  if (quoted?.[1]) return quoted[1].replace(/\.$/, "").trim();
  const afterYear = raw.match(/\(\s*(?:18|19|20)\d{2}[a-z]?\s*\)\.?\s+([^.]{10,180})/);
  if (afterYear?.[1]) return afterYear[1].trim();
  const segs = splitCitationSegments(raw).filter(s => s.length >= 8);
  const nonAuthor = segs.find(s => !isLikelyAuthorSegment(s));
  const best = nonAuthor ?? (segs.length > 1 ? segs[1] : segs[0]);
  return (best ?? raw).replace(/\.$/, "").slice(0, 160);
}

export interface FigureTableMatch {
  label: string;
  page: number;
  caption: string;
}

const REF_HEADING_RE = /^(?:\d+\.?\s+|[IVXLCDM]+\.?\s+)?(?:references|bibliography|works\s+cited|literature\s+cited)\s*:?\s*$/im;
const POST_REF_HEADING_RE =
  /^(?:(?:\d+\.?\s+|[A-Z]\.?\s+|[IVXLCDM]+\.?\s+)?(?:appendix(?:\s+[A-Z\d]+)?|appendices|supplementary\s+(?:material|information|materials)|supporting\s+information|author\s+contributions|neurips\s+paper\s+checklist|checklist)\b.*|[A-Z]\.\s+[\p{Lu}][\p{L}\s\-:]{4,60})$/iu;
const DOI_RE = /\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/;
const ARXIV_RE = /\barXiv:\s*(\d{4}\.\d{4,5}(?:v\d+)?)\b/i;

// Matches end of an ICML / ACL / BibTeX plainnat / APA citation ending with a year (or year + URL/DOI)
const YEAR_END_RE =
  /(?:,\s*(?:18|19|20)\d{2}[a-z]?\.|\(\s*(?:18|19|20)\d{2}[a-z]?\s*\)\.?|\b(?:18|19|20)\d{2}[a-z]?\.\s*(?:URL\s+\S+|https?:\/\/\S+|doi:\s*\S+)?)\s*$/i;

// Matches start of an unnumbered author-year reference line:
//   "Bradbury, James, ..."  |  "Cho, Kyunghyun, ..."  |  "Vaswani, A., ..."  |  "L'Hostis, Gurvan, ..."
//   "Oord, Aaron van den, ..."  |  "van den Oord, Aaron, ..."  |  "LeCun, Yann and ..."
const AUTHOR_LINE_START_RE =
  /^(?:(?:van|von|de|del|da|di|la|le)\s+(?:den\s+|der\s+)?)?[\p{Lu}][\p{L}'’\-]{1,28}(?:\s+[\p{Lu}][\p{L}'’\-]{1,20})?,\s+[\p{Lu}](?:\.|[\p{L}'’\-]{1,24})/u;

export function extractFirstAuthorSurname(raw: string): string | undefined {
  const normalized = cleanPdfCitationText(raw);
  // Protect single-letter initials ("M. Schuster", "A. Graves", "K. K. Paliwal") before splitting on "."
  const protectedText = normalized.replace(/\b([\p{Lu}])\.(?=\s+[\p{Lu}])/gu, "$1§");
  const firstClause = (protectedText.split(/\.|\band\b|&/i)[0] ?? protectedText).replace(/§/g, ".").trim();
  const beforeComma = firstClause.split(",")[0]?.replace(/\bet\s+al\.?/gi, "").trim() ?? "";
  const wordsBeforeComma = beforeComma.split(/\s+/).filter(Boolean);

  // Distinguish "Bradbury, James" (1 surname token before comma, or particle + surname like "van den Oord")
  // vs "Romain Paulus, Caiming Xiong" (2+ given+surname tokens before comma -> take LAST token as surname!)
  if (firstClause.includes(",") && wordsBeforeComma.length === 1) {
    return wordsBeforeComma[0]!.replace(/[^A-Za-z\u00C0-\u024F'’-]/g, "").toLowerCase() || undefined;
  }
  if (
    firstClause.includes(",") &&
    wordsBeforeComma.length >= 2 &&
    /^(?:van|von|de|del|da|di|la|le)$/i.test(wordsBeforeComma[0]!)
  ) {
    return wordsBeforeComma[wordsBeforeComma.length - 1]!.replace(/[^A-Za-z\u00C0-\u024F'’-]/g, "").toLowerCase() || undefined;
  }
  // First-name-first ("Romain Paulus", "M. Schuster", "Minh-Thang Luong", "Jimmy Lei Ba", "Francois Chollet"): take last non-initial token
  const tokens = (beforeComma || firstClause)
    .split(/\s+/)
    .map(w => w.replace(/[.,;:]+$/, ""))
    .filter(w => w.length >= 2 && !/^(?:et|al|jr|sr|ii|iii)$/i.test(w));
  if (tokens.length > 0) {
    return tokens[tokens.length - 1]!.toLowerCase();
  }
  return undefined;
}

/**
 * Extracts structured bibliography entries from extracted PDF pages (100% deterministic, offline).
 * Supports numbered (`[1]`, `1.`) and unnumbered Author-Year (ICML, ACL, NeurIPS, APA, Chicago) formats,
 * automatically strips repeating page headers/footers, merges cross-column/cross-page wraps, and stops at Appendices.
 */
export function parseBibliographyFromPages(
  pages: Array<{ page: number; text: string }>
): ParsedPdfReference[] {
  if (pages.length === 0) return [];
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

  // Detect repeating page running headers / footers across document pages (e.g. paper title repeated at top of every page)
  const edgeLineCounts = new Map<string, number>();
  for (const pg of pages) {
    const rawLines = pg.text.split(/\n+/).map(l => l.trim()).filter(Boolean);
    const edgeCandidates = new Set<string>();
    for (const l of [...rawLines.slice(0, 2), ...rawLines.slice(-2)]) {
      const norm = l.replace(/\s+/g, " ").trim();
      if (norm.length >= 4 && norm.length <= 120) edgeCandidates.add(norm.toLowerCase());
    }
    for (const c of edgeCandidates) {
      edgeLineCounts.set(c, (edgeLineCounts.get(c) ?? 0) + 1);
    }
  }
  const repeatedRunningLines = new Set<string>();
  for (const [line, count] of edgeLineCounts.entries()) {
    if (count >= 2 && !REF_HEADING_RE.test(line)) {
      repeatedRunningLines.add(line);
    }
  }

  // Build unified clean bibliography line stream across pages, stopping cleanly at Appendices
  const bibLines: Array<{ text: string; page: number }> = [];
  let stoppedAtAppendix = false;
  for (let pi = refStartIdx; pi < pages.length && !stoppedAtAppendix; pi++) {
    const pg = pages[pi]!;
    let body = pg.text;
    if (pi === refStartIdx) {
      const m = body.match(
        /(?:^|\n)\s*(?:\d+\.?\s+|[IVXLCDM]+\.?\s+)?(?:references|bibliography|works\s+cited|literature\s+cited)\b[:\s]*/i
      );
      if (m && m.index !== undefined) {
        body = body.slice(m.index + m[0].length);
      }
    }
    const lines = body.split(/\n+/).map(l => l.trim()).filter(Boolean);
    for (const line of lines) {
      // Skip bare page numbers (e.g., "10", "11") and detected running headers/footers
      if (/^\d{1,3}$/.test(line)) continue;
      if (repeatedRunningLines.has(line.replace(/\s+/g, " ").toLowerCase())) continue;
      // Stop cleanly when hitting an Appendix / Supplementary section after collecting bibliography lines
      if (bibLines.length >= 3 && POST_REF_HEADING_RE.test(line) && !AUTHOR_LINE_START_RE.test(line)) {
        stoppedAtAppendix = true;
        break;
      }
      bibLines.push({ text: line, page: pg.page });
    }
  }

  if (bibLines.length === 0) return [];

  const refs: ParsedPdfReference[] = [];
  const seen = new Set<string>();

  const pushRef = (rawJoined: string, page: number, index?: number) => {
    const raw = cleanPdfCitationText(rawJoined).slice(0, 520);
    if (raw.length < 22) return;
    // Reject obvious non-reference prose headers
    if (repeatedRunningLines.has(raw.toLowerCase())) return;
    const yearM = raw.match(/\b((?:18|19|20)\d{2}[a-z]?)\b/);
    const yearPure = yearM?.[1]?.slice(0, 4);
    const surname = extractFirstAuthorSurname(raw);
    const titleGuess = guessRefTitle(raw);
    const dedupTitle = titleGuess.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 36);
    const key =
      index !== undefined
        ? `num-${index}`
        : `ay-${surname ?? "ref"}-${yearM?.[1] ?? "nd"}-${dedupTitle || refs.length}`;
    if (seen.has(key)) return;
    seen.add(key);
    refs.push({
      id: key,
      index,
      firstAuthorSurname: surname,
      authorsGuess: extractAuthorsGuess(raw),
      year: yearPure,
      titleGuess,
      rawText: raw,
      doi: raw.match(DOI_RE)?.[1]?.replace(/[.,;)]+$/, ""),
      arxiv: raw.match(ARXIV_RE)?.[1],
      page,
    });
  };

  // Mode A: Bracketed numbered `[1] ... [2] ...` (across entire unified bibliography)
  const fullBody = bibLines.map(l => l.text).join("\n");
  const bracketMatches = Array.from(fullBody.matchAll(/(?:^|\s)\[(\d{1,3})\]\s+/g));
  if (bracketMatches.length >= 2) {
    // Map character offsets back to page numbers
    const lineOffsets: Array<{ offset: number; page: number }> = [];
    let pos = 0;
    for (const bl of bibLines) {
      lineOffsets.push({ offset: pos, page: bl.page });
      pos += bl.text.length + 1;
    }
    const pageForOffset = (off: number): number => {
      let pg = bibLines[0]!.page;
      for (const lo of lineOffsets) {
        if (lo.offset <= off) pg = lo.page;
        else break;
      }
      return pg;
    };

    for (let k = 0; k < bracketMatches.length; k++) {
      const cur = bracketMatches[k]!;
      const idxNum = Number(cur[1]);
      const start = (cur.index ?? 0) + cur[0].length;
      const end = k + 1 < bracketMatches.length ? (bracketMatches[k + 1]!.index ?? fullBody.length) : fullBody.length;
      pushRef(fullBody.slice(start, end), pageForOffset(cur.index ?? 0), idxNum);
    }
    return refs;
  }

  // Mode B: Line-anchored numbered (`1. Author ...`) OR Unnumbered Author-Year (ICML / ACL / APA / BibTeX plainnat)
  let curNum: number | undefined;
  let buf: string[] = [];
  let bufPage = bibLines[0]!.page;
  let lastLineEndedCitation = false;

  const flush = () => {
    if (buf.length === 0) return;
    pushRef(buf.join(" "), bufPage, curNum);
    buf = [];
    lastLineEndedCitation = false;
  };

  for (const item of bibLines) {
    const line = item.text;
    const numStart = line.match(/^(\d{1,3})[.)]\s+(.+)/);
    const isAuthorStart = !numStart && AUTHOR_LINE_START_RE.test(line);
    const bufJoined = buf.join(" ");
    const bufHasYear = /\b(?:18|19|20)\d{2}[a-z]?\b/.test(bufJoined);

    if (numStart) {
      flush();
      curNum = Number(numStart[1]);
      bufPage = item.page;
      buf.push(numStart[2]!);
    } else if (
      buf.length > 0 &&
      (lastLineEndedCitation || (isAuthorStart && bufJoined.length >= 25 && bufHasYear))
    ) {
      // Flush previous entry when the previous line ended on a citation year (ICML/ACL/plainnat)
      // OR the new line clearly starts a new Author-Year entry after a complete citation!
      // Guard: if line starts with "URL http..." it belongs to the previous entry (e.g. Collobert et al. 2011. URL http://torch.ch.)
      if (/^URL\s+https?:\/\//i.test(line)) {
        buf.push(line);
        lastLineEndedCitation = true;
        continue;
      }
      flush();
      curNum = undefined;
      bufPage = item.page;
      buf.push(line);
    } else {
      if (buf.length === 0) bufPage = item.page;
      buf.push(line);
    }

    lastLineEndedCitation = YEAR_END_RE.test(line);
  }
  flush();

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
    authors: ref.authorsGuess || `${surname} et al.`,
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

const MATCH_STOPWORDS = new Set([
  "the", "and", "for", "with", "from", "that", "this", "using", "based", "into", "over",
  "via", "under", "toward", "towards", "about", "through", "between", "within", "study",
  "paper", "approach", "method", "model", "models", "analysis",
]);

export function normalizeMatchTitle(raw: string): string {
  return cleanPdfCitationText(raw)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function significantTitleTokens(raw: string): string[] {
  return normalizeMatchTitle(raw)
    .split(" ")
    .filter(t => t.length >= 3 && !MATCH_STOPWORDS.has(t));
}

function normalizeArxivIdMatch(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\/arxiv\.org\/(?:abs|pdf)\//i, "")
    .replace(/^arXiv:\s*/i, "")
    .replace(/\.pdf$/i, "")
    .replace(/v\d+$/i, "")
    .toLowerCase();
  return cleaned || undefined;
}

function extractArxivFromDoi(doi?: string | null): string | undefined {
  if (!doi) return undefined;
  const m = /10\.48550\/arxiv\.(\d{4}\.\d{4,5})/i.exec(doi);
  return m?.[1]?.toLowerCase();
}

/**
 * Matches a parsed PDF bibliography reference against ALL publications in the user's library
 * using DOI, arXiv ID, normalized title, prefix/containment, and fuzzy title-token + author/year matching.
 * Prefers matching records that already have a local PDF downloaded (`hasLocalPDF: true`).
 */
export function matchReferenceToPublication(
  ref: ParsedPdfReference,
  publications: Publication[],
  preferredPubId?: string
): Publication | undefined {
  if (publications.length === 0) return undefined;
  if (preferredPubId) {
    const direct = publications.find(p => p.id === preferredPubId);
    if (direct) return direct;
  }

  const refDoi = ref.doi?.trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "");
  const refArxiv = normalizeArxivIdMatch(ref.arxiv) ?? extractArxivFromDoi(ref.doi);
  const refTitleNorm = normalizeMatchTitle(ref.titleGuess);
  const refTokens = significantTitleTokens(ref.titleGuess);
  const refTokenSet = new Set(refTokens);
  const refYear = ref.year ? Number.parseInt(ref.year, 10) : null;
  const refSurname = ref.firstAuthorSurname
    ?.normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  let bestPub: Publication | undefined;
  let bestScore = 0;

  for (const p of publications) {
    let score = 0;
    const pDoi = p.doi?.trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "");
    const pArxiv = normalizeArxivIdMatch(p.arxivID) ?? extractArxivFromDoi(p.doi);

    if (refDoi && pDoi && refDoi === pDoi) {
      score = 100;
    } else if (refArxiv && pArxiv && refArxiv === pArxiv) {
      score = 98;
    } else {
      const pTitleNorm = normalizeMatchTitle(p.title);
      if (refTitleNorm.length >= 8 && pTitleNorm === refTitleNorm) {
        score = 92;
      } else if (
        refTitleNorm.length >= 20 &&
        pTitleNorm.length >= 20 &&
        (pTitleNorm.startsWith(refTitleNorm) || refTitleNorm.startsWith(pTitleNorm))
      ) {
        score = 86;
      } else if (refTokens.length >= 2) {
        const pTokens = significantTitleTokens(p.title);
        if (pTokens.length >= 2) {
          const pTokenSet = new Set(pTokens);
          let shared = 0;
          for (const t of refTokenSet) {
            if (pTokenSet.has(t)) shared++;
          }
          const minLen = Math.min(refTokenSet.size, pTokenSet.size);
          const unionLen = refTokenSet.size + pTokenSet.size - shared;
          const containment = minLen > 0 ? shared / minLen : 0;
          const jaccard = unionLen > 0 ? shared / unionLen : 0;
          const yearClose = !refYear || !p.year || Math.abs(p.year - refYear) <= 2;
          const pAuthorsNorm = p.authors
            .normalize("NFKD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase();
          const authorHit = Boolean(refSurname && refSurname.length >= 3 && pAuthorsNorm.includes(refSurname));

          if (shared >= 3 && jaccard >= 0.65 && yearClose) {
            score = 78 + Math.round(jaccard * 10);
          } else if (shared >= 3 && containment >= 0.8 && yearClose && (authorHit || shared >= 4)) {
            score = 75 + Math.round(containment * 8);
          } else if (authorHit && refYear && p.year && p.year === refYear && shared >= 2 && containment >= 0.6) {
            score = 74;
          }
        }
      }
    }

    if (score > 0) {
      // Prefer a duplicate that actually has the downloaded local PDF attached
      const effective = score + (p.hasLocalPDF ? 1.5 : 0);
      if (effective > bestScore) {
        bestScore = effective;
        bestPub = p;
      }
    }
  }

  return bestPub;
}

/**
 * Repairs any legacy imported publications whose title was accidentally parsed as an author list
 * (e.g., "Romain Paulus, Caiming Xiong, and Richard Socher") OR whose authors field was truncated
 * to a first-name stub (e.g., "Alex et al." for "Alex Graves") using the preserved citation in `notes`.
 */
export function repairAuthorTitledPublications(pubs: Publication[]): { updated: Publication[]; repairedCount: number } {
  let repairedCount = 0;
  const updated = pubs.map(p => {
    const noteMatch = p.notes.match(/Extracted from [^\n]+:\n(.+)/s);
    const rawNote = noteMatch?.[1]?.trim();

    if (isLikelyAuthorSegment(p.title) && rawNote) {
      const fixedTitle = guessRefTitle(rawNote);
      if (fixedTitle && !isLikelyAuthorSegment(fixedTitle) && fixedTitle !== p.title) {
        const fixedAuthors = extractAuthorsGuess(rawNote) || p.title;
        const surname = extractFirstAuthorSurname(rawNote);
        const fixedCitekey =
          surname && p.year
            ? `${surname.replace(/[^a-z0-9]/gi, "")}${p.year}`
            : p.citekey;
        repairedCount++;
        return {
          ...p,
          title: fixedTitle,
          authors: fixedAuthors,
          citekey: fixedCitekey,
        };
      }
    }

    // Repair legacy short stub titles (e.g. "Tieleman", "Schuster", "G.E 2007", "R.R 2006") from preserved raw citation
    if (rawNote && (p.title.trim().split(/\s+/).length <= 2 || /^[A-Z]\.?[A-Z]\.?\s+\d{4}$/.test(p.title.trim()))) {
      const fixedTitle = guessRefTitle(rawNote);
      if (fixedTitle && fixedTitle.length >= 12 && !isLikelyAuthorSegment(fixedTitle) && fixedTitle !== p.title) {
        const fixedAuthors = extractAuthorsGuess(rawNote) || p.authors;
        const surname = extractFirstAuthorSurname(rawNote);
        const fixedCitekey =
          surname && p.year
            ? `${surname.replace(/[^a-z0-9]/gi, "")}${p.year}`
            : p.citekey;
        repairedCount++;
        return {
          ...p,
          title: fixedTitle,
          authors: fixedAuthors,
          citekey: fixedCitekey,
        };
      }
    }

    // Repair legacy first-name-only author stub (e.g., "Alex et al." when raw note starts with "Alex Graves.")
    if (rawNote && /^[A-Z][a-z\-]+\s+et\s+al\.?$/i.test(p.authors.trim())) {
      const fixedAuthors = extractAuthorsGuess(rawNote);
      const surname = extractFirstAuthorSurname(rawNote);
      if (fixedAuthors && fixedAuthors !== p.authors) {
        const fixedCitekey =
          surname && p.year
            ? `${surname.replace(/[^a-z0-9]/gi, "")}${p.year}`
            : p.citekey;
        repairedCount++;
        return {
          ...p,
          authors: fixedAuthors,
          citekey: fixedCitekey,
        };
      }
    }

    return p;
  });
  return { updated, repairedCount };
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
