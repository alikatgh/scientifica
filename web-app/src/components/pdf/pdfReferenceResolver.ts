// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-Room Deterministic In-PDF Bibliography & Figure/Table Cross-Reference Resolver:
// Parses a paper's References section offline (numbered [1]/1. and Author-Year formats)
// so selecting "[12]" or "(Vaswani et al., 2017)" or "Figure 2" previews the target in place.

export interface ParsedPdfReference {
  id: string;
  index?: number;
  firstAuthorSurname?: string;
  year?: string;
  rawText: string;
  doi?: string;
  arxiv?: string;
  page: number;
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
  // Find the last occurrence of a References heading (avoids Table of Contents hits on page 1)
  let refStartIdx = -1;
  for (let i = pages.length - 1; i >= 0; i--) {
    const t = pages[i]!.text;
    if (REF_HEADING_RE.test(t) || /\bREFERENCES\b/.test(t)) {
      refStartIdx = i;
      break;
    }
  }
  if (refStartIdx < 0) return [];

  const refs: ParsedPdfReference[] = [];
  const seen = new Set<string>();

  for (let pi = refStartIdx; pi < pages.length; pi++) {
    const pg = pages[pi]!;
    let body = pg.text;
    if (pi === refStartIdx) {
      const m = body.match(/(?:^|\n)\s*(?:\d+\.?\s+)?(?:references|bibliography|works\s+cited|literature\s+cited)\b[^\n]*/i);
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
      const yearM = raw.match(/\b(19\d{2}|20\d{2})[a-z]?\b/);
      const surnameM = raw.match(/^([A-Z][A-Za-z'-]{1,24})(?:,|\s)/);
      const key = curNum !== undefined ? `num-${curNum}` : `ay-${surnameM?.[1]?.toLowerCase() ?? "ref"}-${yearM?.[1] ?? refs.length}`;
      if (seen.has(key)) return;
      seen.add(key);
      refs.push({
        id: key,
        index: curNum,
        firstAuthorSurname: surnameM?.[1]?.toLowerCase(),
        year: yearM?.[1],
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

  // 1. Numeric bracket citations: [12], [1, 4, 7], [2-4], [2–4]
  const byIndex = new Map<number, ParsedPdfReference>();
  for (const r of refs) {
    if (r.index !== undefined) byIndex.set(r.index, r);
  }
  for (const m of selectionText.matchAll(/\[([\d,\s\-–]+)\]/g)) {
    for (const part of m[1]!.split(",")) {
      const trimmed = part.trim();
      const range = trimmed.match(/^(\d+)\s*[-–]\s*(\d+)$/);
      if (range) {
        const a = Number(range[1]);
        const b = Math.min(a + 8, Number(range[2]));
        for (let n = a; n <= b; n++) addRef(byIndex.get(n));
      } else if (/^\d+$/.test(trimmed)) {
        addRef(byIndex.get(Number(trimmed)));
      }
    }
  }

  // 2. Author-Year citations: (Vaswani et al., 2017) or Smith & Doe (2021)
  for (const m of selectionText.matchAll(/\b([A-Z][A-Za-z'-]{1,24})(?:\s+(?:et\s+al\.?|&|and)\s*[A-Za-z'-]*)?[,\s(]+(19\d{2}|20\d{2})\b/g)) {
    const surname = m[1]!.toLowerCase();
    const year = m[2]!;
    const match = refs.find(
      r =>
        r.year === year &&
        (r.firstAuthorSurname === surname || r.rawText.toLowerCase().includes(surname))
    );
    addRef(match);
  }

  return found.slice(0, 5);
}

/**
 * Resolves a selected figure/table mention (`Figure 2`, `Fig. 2`, `Table 1`) to its caption page.
 */
export function resolveFigureOrTableMention(
  selectionText: string,
  pages: Array<{ page: number; text: string }>
): FigureTableMatch | null {
  const m = selectionText.match(/\b(Fig(?:ure|\.)?|Table|Tbl\.?)\s+([S]?\d+[A-Za-z]?)\b/i);
  if (!m) return null;
  const isTable = /^t/i.test(m[1]!);
  const num = m[2]!.replace(/[A-Za-z]$/, "");
  const kindWord = isTable ? "Table" : "Figure";
  const captionRe = isTable
    ? new RegExp(`(?:^|\\n)\\s*(?:Table|Tbl\\.?)\\s+${num}\\s*[:.\\-—]`, "i")
    : new RegExp(`(?:^|\\n)\\s*(?:Figure|Fig\\.?)\\s+${num}\\s*[:.\\-—]`, "i");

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
