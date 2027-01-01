// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Scientifica Legacy Feature-Parity Engines (Browser PWA):
// 1. Direct Clickable Bibliography Rows in PDF.js TextLayer (column-aware span targeting)
// 2. PDF Identity Verification (anti-wrong-article PDF guard) & Source Provenance builder
// 3. Publication Search Confidence Scoring (exact title match vs unverified alternatives)
// 4. Quoted Paper Title Extraction inside AI answers (1-click Find Papers verification)
// 5. Persisted Local AI Conversation History (last 20 threads, zero API keys / raw images)
// 6. Drag/Drop & Clipboard File/Image → AI Staged Context conversion

import type { AIChatMessage, Publication } from "./types";
import type { AIStagedContextItem } from "../services/network";

// ---------------------------------------------------------------------------
// 1. Direct Clickable Bibliography Row Detection in PDF.js TextLayer
// ---------------------------------------------------------------------------

export interface TextSpanBox {
  text: string;
  left: number;
  top: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

export interface BibliographySpanHit {
  index: number;
  spanIndices: number[];
}

const BIB_NUMBER_START_RE = /^\s*(?:\[(\d{1,3})\]|(\d{1,3})\.)(?:\s+|$)/;
const BIB_HEADING_LINE_RE = /^\s*(?:\d+\.?\s+)?(?:references|bibliography|works\s+cited|literature\s+cited)\s*$/i;

/**
 * Given visual bounding boxes of all text spans on a PDF page and a hovered/clicked span index,
 * determines whether that span belongs to a numbered bibliography row (including wrapped
 * continuation lines and 2-column bibliographies) and returns `{ index, spanIndices }`.
 */
export function detectBibliographyRowAtSpan(
  spans: TextSpanBox[],
  targetIdx: number,
  pageHasReferencesHeading: boolean
): BibliographySpanHit | null {
  if (targetIdx < 0 || targetIdx >= spans.length || spans.length === 0) return null;

  // Determine whether the page contains a References heading or >= 3 numbered bibliography lines
  let headingTop = -Infinity;
  let hasHeading = false;
  for (const s of spans) {
    if (BIB_HEADING_LINE_RE.test(s.text.trim())) {
      headingTop = Math.max(headingTop, s.top);
      hasHeading = true;
    }
  }

  // Group spans into visual lines (column-aware: split left/right columns if median width < 48% of page span)
  const pageLeft = Math.min(...spans.map(s => s.left));
  const pageRight = Math.max(...spans.map(s => s.right));
  const pageWidth = Math.max(1, pageRight - pageLeft);
  const midX = pageLeft + pageWidth * 0.5;

  // Detect 2-column layout: substantial spans strictly left of midX AND strictly right of midX
  let leftOnly = 0;
  let rightOnly = 0;
  let crossing = 0;
  for (const s of spans) {
    if (!s.text.trim()) continue;
    if (s.right < midX + pageWidth * 0.03) leftOnly++;
    else if (s.left > midX - pageWidth * 0.03) rightOnly++;
    else crossing++;
  }
  const twoColumn = leftOnly >= 8 && rightOnly >= 8 && crossing < Math.min(leftOnly, rightOnly) * 0.45;

  interface VisualLine {
    col: number;
    top: number;
    bottom: number;
    left: number;
    text: string;
    spanIndices: number[];
  }

  const ordered = spans
    .map((box, idx) => ({
      idx,
      box,
      col: twoColumn && box.left >= midX - pageWidth * 0.04 ? 1 : 0,
    }))
    .filter(item => item.box.text.trim().length > 0)
    .sort((a, b) => a.col - b.col || a.box.top - b.box.top || a.box.left - b.box.left);

  const lines: VisualLine[] = [];
  for (const item of ordered) {
    const prev = lines[lines.length - 1];
    const lineTol = Math.max(4, item.box.height * 0.55);
    if (prev && prev.col === item.col && Math.abs(item.box.top - prev.top) <= lineTol) {
      prev.text += (prev.text.endsWith(" ") || item.box.text.startsWith(" ") ? "" : " ") + item.box.text;
      prev.top = Math.min(prev.top, item.box.top);
      prev.bottom = Math.max(prev.bottom, item.box.bottom);
      prev.left = Math.min(prev.left, item.box.left);
      prev.spanIndices.push(item.idx);
    } else {
      lines.push({
        col: item.col,
        top: item.box.top,
        bottom: item.box.bottom,
        left: item.box.left,
        text: item.box.text,
        spanIndices: [item.idx],
      });
    }
  }

  // Identify numbered entry starts per column
  const entryStarts: Array<{ lineIdx: number; refNum: number }> = [];
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i]!;
    if (hasHeading && ln.col === 0 && ln.top <= headingTop + 2) continue;
    const m = ln.text.match(BIB_NUMBER_START_RE);
    if (!m) continue;
    const num = Number(m[1] ?? m[2]);
    if (!Number.isInteger(num) || num < 1 || num > 400) continue;
    // Guard against numbered section headings ("1. Introduction", "2. Related Work") on non-ref pages
    if (!hasHeading && !pageHasReferencesHeading && ln.text.trim().length < 28 && !/\b(?:19|20)\d{2}\b/.test(ln.text)) {
      continue;
    }
    entryStarts.push({ lineIdx: i, refNum: num });
  }

  if (entryStarts.length < 2 && !(hasHeading && entryStarts.length === 1)) {
    return null;
  }

  // Find which line holds targetIdx
  const targetLineIdx = lines.findIndex(ln => ln.spanIndices.includes(targetIdx));
  if (targetLineIdx < 0) return null;
  const targetCol = lines[targetLineIdx]!.col;

  // Walk backwards in the same column to find the nearest entry start within reasonable vertical continuity
  let matchedStart: { lineIdx: number; refNum: number } | null = null;
  let nextStartLineIdx = lines.length;

  for (let k = 0; k < entryStarts.length; k++) {
    const st = entryStarts[k]!;
    if (lines[st.lineIdx]!.col !== targetCol) continue;
    if (st.lineIdx <= targetLineIdx) {
      matchedStart = st;
    } else if (st.lineIdx > targetLineIdx) {
      nextStartLineIdx = st.lineIdx;
      break;
    }
  }

  if (!matchedStart) return null;

  // Ensure the target line isn't far below the entry (e.g., page footer or appendix)
  const rowSpanIndices: number[] = [];
  let prevBottom = lines[matchedStart.lineIdx]!.bottom;
  let endLineIdx = matchedStart.lineIdx;

  for (let i = matchedStart.lineIdx; i < nextStartLineIdx; i++) {
    const ln = lines[i]!;
    if (ln.col !== targetCol) break;
    if (i > matchedStart.lineIdx) {
      const gap = ln.top - prevBottom;
      const lineH = Math.max(8, ln.bottom - ln.top);
      // Stop if there is a huge paragraph break or column jump or another section heading
      if (gap > lineH * 2.6 || /^(?:appendix|table\s+\d|figure\s+\d)/i.test(ln.text.trim())) {
        break;
      }
    }
    rowSpanIndices.push(...ln.spanIndices);
    prevBottom = ln.bottom;
    endLineIdx = i;
    if (endLineIdx - matchedStart.lineIdx >= 9) break;
  }

  if (!rowSpanIndices.includes(targetIdx)) return null;
  return { index: matchedStart.refNum, spanIndices: rowSpanIndices };
}

// ---------------------------------------------------------------------------
// 2. PDF Identity Verification & Source Provenance
// ---------------------------------------------------------------------------

export type PdfIdentityVerdict = "matched" | "mismatch" | "review";

export function normalizeDoiSafe(raw?: string | null): string | null {
  if (!raw) return null;
  let text = raw.trim();
  try {
    text = decodeURIComponent(text);
  } catch {
    // keep raw
  }
  text = text.replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, "");
  const m = text.match(/10\.\d{4,9}\/[^\s<>"?#]+/i);
  if (!m) return null;
  let clean = m[0].replace(/[.,;]+$/, "");
  while (clean.endsWith(")") && (clean.match(/\)/g)?.length ?? 0) > (clean.match(/\(/g)?.length ?? 0)) {
    clean = clean.slice(0, -1);
  }
  return clean.toLowerCase();
}

export function verifyPdfIdentity(
  firstPagesText: string,
  expectedDoi: string | undefined,
  expectedTitle: string
): PdfIdentityVerdict {
  const normExpected = normalizeDoiSafe(expectedDoi);
  const foundDois = Array.from(firstPagesText.matchAll(/10\.\d{4,9}\/[^\s<>"]+/gi))
    .map(m => normalizeDoiSafe(m[0]))
    .filter((d): d is string => Boolean(d));
  const uniqueDois = new Set(foundDois);

  const fold = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const foldedTitle = fold(expectedTitle);
  const titleMatch = foldedTitle.length >= 22 && fold(firstPagesText).includes(foldedTitle);
  const soleDoiMatch = Boolean(normExpected && uniqueDois.size === 1 && uniqueDois.has(normExpected));

  if (titleMatch || soleDoiMatch) return "matched";
  if (normExpected && Array.from(uniqueDois).some(d => d !== normExpected)) return "mismatch";
  return "review";
}

export interface SourceProvenanceLink {
  label: string;
  url: string;
}

export interface SourceProvenanceInfo {
  method: string;
  origin: string;
  links: SourceProvenanceLink[];
}

export function buildSourceProvenance(pub: Publication): SourceProvenanceInfo {
  const links: SourceProvenanceLink[] = [];
  const seen = new Set<string>();
  const addHttps = (label: string, raw?: string) => {
    if (!raw) return;
    try {
      const u = new URL(raw);
      if (u.protocol === "https:" && !seen.has(u.href)) {
        seen.add(u.href);
        links.push({ label, url: u.href });
      }
    } catch {
      // ignore invalid URLs
    }
  };

  const doi = normalizeDoiSafe(pub.doi);
  if (doi) {
    addHttps("DOI record", `https://doi.org/${doi}`);
    addHttps("Crossref metadata", `https://api.crossref.org/works/${encodeURIComponent(doi)}`);
  }
  if (pub.arxivID) {
    const cleanArxiv = pub.arxivID.replace(/^arXiv:/i, "").trim();
    addHttps("arXiv abstract", `https://arxiv.org/abs/${cleanArxiv}`);
    addHttps("arXiv PDF", `https://arxiv.org/pdf/${cleanArxiv}.pdf`);
  }
  // Also scan notes for an OA PDF link
  const noteUrlMatch = pub.notes.match(/https:\/\/[^\s)]+/);
  if (noteUrlMatch) {
    addHttps("Public PDF / Linked source", noteUrlMatch[0]);
  }

  const isTracedRef = pub.tags.some(t => t.startsWith("cited-by:") || t === "traced-reference");
  const isZotero = pub.tags.some(t => t === "zotero-import" || t.startsWith("zotero:"));

  const method = pub.hasLocalPDF
    ? isTracedRef
      ? "Verified public OA PDF saved locally in IndexedDB"
      : isZotero
        ? "Imported from Zotero library"
        : "Local PDF stored in IndexedDB"
    : "Bibliographic metadata record (no local PDF attached)";

  const origin = isTracedRef
    ? "Traced from citing paper bibliography"
    : pub.tags.includes("citation-lineage")
      ? "OpenAlex citation lineage"
      : doi
        ? "Deposited scholarly DOI record"
        : "Local Scientifica library";

  return { method, origin, links };
}

// ---------------------------------------------------------------------------
// 3. Publication Search Confidence Scoring (Disambiguation)
// ---------------------------------------------------------------------------

export function scoreTitleSimilarity(a: string, b: string): number {
  const words = (text: string) =>
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .split(" ")
        .filter(w => w.length > 2)
    );
  const wa = words(a);
  const wb = words(b);
  if (wa.size === 0 || wb.size === 0) return 0;
  let overlap = 0;
  for (const w of wa) {
    if (wb.has(w)) overlap++;
  }
  return overlap / Math.max(wa.size, wb.size);
}

// ---------------------------------------------------------------------------
// 4. Extract Quoted Paper Titles Inside AI Answers (Hallucination Verification)
// ---------------------------------------------------------------------------

const QUOTED_TITLE_RE = /[“"]([^”"\n]{14,160})[”"]/g;

export function extractQuotedPaperTitles(markdown: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of markdown.matchAll(QUOTED_TITLE_RE)) {
    const candidate = (m[1] ?? "").trim().replace(/[.,;:]+$/, "");
    // Require at least 3 words and at least one capitalized word (filters code/JSON snippets)
    const words = candidate.split(/\s+/);
    if (words.length < 3 || words.length > 24) continue;
    if (!/[A-Z]/.test(candidate)) continue;
    if (/[{}[\]=<>]/.test(candidate)) continue;
    const key = candidate.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(candidate);
    }
    if (out.length >= 8) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// 5. Persisted Local AI Conversation History (Last 20 Threads, Zero Keys)
// ---------------------------------------------------------------------------

const AI_HISTORY_STORAGE_KEY = "scientifica_ai_threads_v1";
const MAX_STORED_THREADS = 20;
const MAX_MESSAGES_PER_THREAD = 40;
const MAX_AI_HISTORY_BYTES = 400_000;

export interface PersistedAIThread {
  id: string;
  publicationID: string;
  title: string;
  updatedAt: string;
  messages: AIChatMessage[];
}

export function loadPersistedAIThreads(): PersistedAIThread[] {
  try {
    const raw = localStorage.getItem(AI_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (t): t is PersistedAIThread =>
          Boolean(t && typeof t.id === "string" && typeof t.publicationID === "string" && Array.isArray(t.messages))
      )
      .slice(0, MAX_STORED_THREADS);
  } catch {
    return [];
  }
}

export function savePersistedAIThreads(threads: PersistedAIThread[]): void {
  const trimmed = [...threads]
    .filter(t => t.messages.length > 0)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, MAX_STORED_THREADS)
    .map(t => ({
      ...t,
      messages: t.messages.slice(-MAX_MESSAGES_PER_THREAD).map(m => ({
        ...m,
        content: m.content.length > 16_000 ? `${m.content.slice(0, 16_000)}…` : m.content,
      })),
    }));

  // Enforce byte budget and evict oldest threads cleanly on QuotaExceededError
  while (trimmed.length > 0) {
    const payload = JSON.stringify(trimmed);
    if (payload.length <= MAX_AI_HISTORY_BYTES) {
      try {
        localStorage.setItem(AI_HISTORY_STORAGE_KEY, payload);
        return;
      } catch {
        // Evict oldest thread and retry
      }
    }
    trimmed.pop();
  }
  try {
    localStorage.removeItem(AI_HISTORY_STORAGE_KEY);
  } catch {
    // Private browsing / disabled storage
  }
}

// ---------------------------------------------------------------------------
// 6. Convert Local File / Pasted Screenshot to Staged AI Context
// ---------------------------------------------------------------------------

export async function fileToAIStagedContext(file: File): Promise<AIStagedContextItem> {
  const id = `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  if (file.type.startsWith("image/")) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () => reject(new Error("Could not read pasted/dropped image."));
      reader.readAsDataURL(file);
    });
    return {
      id,
      kind: "image",
      label: `Image: ${file.name || "screenshot.png"}`,
      imageDataUrl: dataUrl,
    };
  }
  const text = (await file.text()).slice(0, 12_000);
  return {
    id,
    kind: "file",
    label: `File: ${file.name}`,
    text,
  };
}

// ---------------------------------------------------------------------------
// 7. Cross-Library Full-Text PDF Search Index & Snippet Extractor (OS-11)
// ---------------------------------------------------------------------------

export interface FulltextSearchHit {
  pubID: string;
  page: number;
  snippet: string;
  matchCount: number;
}

export function searchPdfFulltextIndex(
  index: Array<{ pubID: string; pages: Array<{ page: number; text: string }> }>,
  rawQuery: string,
  maxHits = 24
): FulltextSearchHit[] {
  const q = rawQuery.trim().toLowerCase();
  if (q.length < 3) return [];
  const hits: FulltextSearchHit[] = [];

  for (const entry of index) {
    let totalMatches = 0;
    let firstHitPage = -1;
    let firstSnippet = "";

    for (const pg of entry.pages) {
      const lower = pg.text.toLowerCase();
      let pos = lower.indexOf(q);
      if (pos < 0) continue;
      if (firstHitPage < 0) {
        firstHitPage = pg.page;
        const start = Math.max(0, pos - 55);
        const end = Math.min(pg.text.length, pos + q.length + 95);
        firstSnippet =
          (start > 0 ? "…" : "") +
          pg.text.slice(start, end).replace(/\s+/g, " ").trim() +
          (end < pg.text.length ? "…" : "");
      }
      while (pos >= 0) {
        totalMatches++;
        pos = lower.indexOf(q, pos + q.length);
      }
    }

    if (totalMatches > 0 && firstHitPage > 0) {
      hits.push({
        pubID: entry.pubID,
        page: firstHitPage,
        snippet: firstSnippet,
        matchCount: totalMatches,
      });
    }
  }

  return hits.sort((a, b) => b.matchCount - a.matchCount).slice(0, maxHits);
}

// ---------------------------------------------------------------------------
// 8. Compile Highlights & Sticky Notes → Structured Markdown Research Note (OS-06-10)
// ---------------------------------------------------------------------------

export function compileAnnotationsToMarkdownNote(
  pub: Publication,
  highlights: Array<{ pageNumber: number; color: string; quote: string; note: string }>,
  stickyNotes: Array<{ page: number; text: string }> = []
): string {
  const lines: string[] = [
    `### Reading Synthesis — ${pub.citekey} (${new Date().toISOString().slice(0, 10)})`,
  ];
  const sortedH = [...highlights].sort((a, b) => a.pageNumber - b.pageNumber);
  for (const h of sortedH) {
    lines.push(`- **[p. ${h.pageNumber} · ${h.color}]** “${h.quote.replace(/\s+/g, " ").trim()}”`);
    if (h.note.trim()) {
      lines.push(`  - *Note:* ${h.note.trim()}`);
    }
  }
  const sortedN = [...stickyNotes].sort((a, b) => a.page - b.page);
  for (const n of sortedN) {
    if (!n.text.trim()) continue;
    lines.push(`- **[p. ${n.page} · sticky]** ${n.text.trim()}`);
  }
  return lines.join("\n");
}
