// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// macOS ScientificaCore 1:1 parity engines: 8-style Citation Formatter, BibTeX/RIS/CSL-JSON Codecs,
// Evidence Matrix Exporters (LaTeX/CSV/Markdown), Journal Club Brief, Manuscript Citation Scanner,
// Duplicate Detector & Lossless Merger, and PDF Highlights Markdown Exporter.

import type {
  CitationStyle,
  DuplicateGroup,
  EvidenceMatrixRow,
  IntegrityStatus,
  ManuscriptCitationFinding,
  PDFHighlight,
  Publication,
} from "./types";

export const CITATION_STYLES: CitationStyle[] = [
  "APA 7th",
  "IEEE",
  "Nature",
  "Chicago",
  "MLA 9th",
  "Vancouver",
  "Harvard",
  "BibTeX",
];

// MARK: - Internal Author & Identifier Helpers

interface ParsedAuthor {
  family: string;
  given: string;
  initials: string;
  isInstitution: boolean;
}

function computeInitials(given: string): string {
  const parts = given
    .replace(/\./g, " ")
    .split(/\s+/)
    .map(p => p.trim())
    .filter(Boolean);
  return parts
    .map(p => {
      if (p.includes("-")) {
        return p
          .split("-")
          .filter(Boolean)
          .map(seg => `${seg[0]!.toUpperCase()}.`)
          .join("-");
      }
      return `${p[0]!.toUpperCase()}.`;
    })
    .join(" ");
}

function parseSingleAuthor(raw: string): ParsedAuthor | null {
  const cleaned = raw.trim().replace(/\s+/g, " ");
  if (!cleaned || /^et\.?\s*al\.?$/i.test(cleaned)) return null;

  if (cleaned.includes(",")) {
    const idx = cleaned.indexOf(",");
    const family = cleaned.slice(0, idx).trim();
    const given = cleaned.slice(idx + 1).trim();
    if (!family && !given) return null;
    if (!given) return { family, given: "", initials: "", isInstitution: true };
    return { family, given, initials: computeInitials(given), isInstitution: false };
  }

  const tokens = cleaned.split(/\s+/);
  if (tokens.length === 1) {
    return { family: tokens[0]!, given: "", initials: "", isInstitution: true };
  }
  const family = tokens[tokens.length - 1]!;
  const given = tokens.slice(0, -1).join(" ");
  return { family, given, initials: computeInitials(given), isInstitution: false };
}

function parseAuthors(raw: string): { authors: ParsedAuthor[]; hasEtAl: boolean } {
  const trimmed = raw.trim();
  if (!trimmed) return { authors: [], hasEtAl: false };

  const hasEtAl = /\bet\.?\s*al\.?\s*$/i.test(trimmed);
  const withoutEtAl = trimmed.replace(/[,;\s]*\bet\.?\s*al\.?\s*$/i, "").trim();
  if (!withoutEtAl) return { authors: [], hasEtAl };

  let chunks: string[] = [];
  if (withoutEtAl.includes(";")) {
    chunks = withoutEtAl.split(";");
  } else if (/\s+and\s+/i.test(withoutEtAl)) {
    chunks = withoutEtAl.split(/\s+and\s+/i);
  } else if (withoutEtAl.includes(",")) {
    // Distinguish "Last, F., Last2, F. M." (pairs) vs "First Last, First2 Last2"
    const parts = withoutEtAl.split(",").map(s => s.trim()).filter(Boolean);
    if (parts.length === 2 && !parts[0]!.includes(" ")) {
      // Single author in "Family, Given" format
      chunks = [withoutEtAl];
    } else if (
      parts.length >= 2 &&
      parts.length % 2 === 0 &&
      parts.every((p, idx) =>
        idx % 2 === 1
          ? /^[\p{Lu}]\.?(\s*[\p{Lu}]\.?)*$|^[\p{L}\-]+(\s+[\p{Lu}]\.?)*$/u.test(p)
          : !p.includes(".")
      )
    ) {
      for (let i = 0; i < parts.length; i += 2) {
        chunks.push(`${parts[i]}, ${parts[i + 1]}`);
      }
    } else {
      chunks = parts;
    }
  } else {
    chunks = [withoutEtAl];
  }

  const authors = chunks.map(parseSingleAuthor).filter((a): a is ParsedAuthor => a !== null);
  return { authors, hasEtAl };
}

function normalizeDOI(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
    .replace(/^doi:\s*/i, "")
    .trim();
  return cleaned || undefined;
}

function normalizeArxivID(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw
    .trim()
    .replace(/^https?:\/\/arxiv\.org\/(abs|pdf)\//i, "")
    .replace(/\.pdf$/i, "")
    .replace(/^arxiv:\s*/i, "")
    .trim();
  return trimmed || undefined;
}

function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function generateCitekey(authors: string, year: number | null, title: string): string {
  const { authors: parsed } = parseAuthors(authors);
  const firstFamily = (parsed[0]?.family ?? "work").toLowerCase().replace(/[^a-z0-9]/g, "") || "work";
  const stopWords = new Set(["a", "an", "the", "of", "in", "on", "for", "to", "with", "and"]);
  const titleWord =
    title
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .find(w => w.length > 2 && !stopWords.has(w)) ??
    title.split(/\s+/)[0]?.toLowerCase().replace(/[^a-z0-9]/g, "") ??
    "paper";
  return `${firstFamily}${year ?? ""}${titleWord}`;
}

function escapeHTML(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function emptyEvidence(): EvidenceMatrixRow {
  return {
    researchQuestion: "",
    method: "",
    datasetOrCohort: "",
    keyResult: "",
    limitations: "",
  };
}

// MARK: - 1. 8-Style Scholarly Citation Formatter (Plain Text & Rich HTML)

function formatAuthorsAPA(raw: string): string {
  const { authors, hasEtAl } = parseAuthors(raw);
  if (authors.length === 0) return "Anonymous";
  const formatted = authors.map(a => (a.isInstitution || !a.initials ? a.family : `${a.family}, ${a.initials}`));
  if (hasEtAl) return `${formatted.join(", ")}, et al.`;
  if (formatted.length === 1) return formatted[0]!;
  if (formatted.length <= 20) {
    return `${formatted.slice(0, -1).join(", ")}, & ${formatted[formatted.length - 1]}`;
  }
  return `${formatted.slice(0, 19).join(", ")}, ... ${formatted[formatted.length - 1]}`;
}

function formatAuthorsIEEE(raw: string): string {
  const { authors, hasEtAl } = parseAuthors(raw);
  if (authors.length === 0) return "Anonymous";
  const formatted = authors.map(a => (a.isInstitution || !a.initials ? a.family : `${a.initials} ${a.family}`));
  if (hasEtAl || formatted.length > 6) return `${formatted[0]} et al.`;
  if (formatted.length === 1) return formatted[0]!;
  if (formatted.length === 2) return `${formatted[0]} and ${formatted[1]}`;
  return `${formatted.slice(0, -1).join(", ")}, and ${formatted[formatted.length - 1]}`;
}

function formatAuthorsNature(raw: string): string {
  const { authors, hasEtAl } = parseAuthors(raw);
  if (authors.length === 0) return "Anonymous.";
  const formatted = authors.map(a => (a.isInstitution || !a.initials ? a.family : `${a.family}, ${a.initials}`));
  if (hasEtAl || formatted.length > 5) return `${formatted[0]} et al.`;
  if (formatted.length === 1) return formatted[0]!;
  return `${formatted.slice(0, -1).join(", ")} & ${formatted[formatted.length - 1]}`;
}

function formatAuthorsChicago(raw: string): string {
  const { authors, hasEtAl } = parseAuthors(raw);
  if (authors.length === 0) return "Anonymous";
  const familyGiven = (a: ParsedAuthor) => (a.isInstitution || !a.given ? a.family : `${a.family}, ${a.given}`);
  const fullName = (a: ParsedAuthor) => (a.isInstitution || !a.given ? a.family : `${a.given} ${a.family}`);
  if (hasEtAl) return `${familyGiven(authors[0]!)}, et al.`;
  if (authors.length === 1) return familyGiven(authors[0]!);
  const first = familyGiven(authors[0]!);
  const rest = authors.slice(1).map(fullName);
  if (rest.length === 1) return `${first}, and ${rest[0]}`;
  return `${first}, ${rest.slice(0, -1).join(", ")}, and ${rest[rest.length - 1]}`;
}

function formatAuthorsMLA(raw: string): string {
  const { authors, hasEtAl } = parseAuthors(raw);
  if (authors.length === 0) return "Anonymous";
  const familyGiven = (a: ParsedAuthor) => (a.isInstitution || !a.given ? a.family : `${a.family}, ${a.given}`);
  const fullName = (a: ParsedAuthor) => (a.isInstitution || !a.given ? a.family : `${a.given} ${a.family}`);
  if (hasEtAl || authors.length >= 3) return `${familyGiven(authors[0]!)}, et al.`;
  if (authors.length === 1) return familyGiven(authors[0]!);
  return `${familyGiven(authors[0]!)}, and ${fullName(authors[1]!)}`;
}

function formatAuthorsVancouver(raw: string): string {
  const { authors, hasEtAl } = parseAuthors(raw);
  if (authors.length === 0) return "Anonymous";
  const formatted = authors.map(a => {
    const compact = a.initials.replace(/[.\s]/g, "");
    return compact ? `${a.family} ${compact}` : a.family;
  });
  if (hasEtAl) return `${formatted.slice(0, 6).join(", ")}, et al`;
  if (formatted.length > 6) return `${formatted.slice(0, 6).join(", ")}, et al`;
  return formatted.join(", ");
}

function formatAuthorsHarvard(raw: string): string {
  const { authors, hasEtAl } = parseAuthors(raw);
  if (authors.length === 0) return "Anonymous";
  const formatted = authors.map(a => (a.isInstitution || !a.initials ? a.family : `${a.family}, ${a.initials}`));
  if (hasEtAl) return `${formatted[0]} et al.`;
  if (formatted.length === 1) return formatted[0]!;
  if (formatted.length === 2) return `${formatted[0]} and ${formatted[1]}`;
  return `${formatted.slice(0, -1).join(", ")} and ${formatted[formatted.length - 1]}`;
}

function escapeBibTeXField(value: string): string {
  return value
    .replace(/\r?\n/g, " ")
    .replace(/\{/g, "\\{")
    .replace(/\}/g, "\\}")
    .replace(/\s+/g, " ")
    .trim();
}

function formatBibTeXSingle(pub: Publication): string {
  const key = (pub.citekey.trim() || generateCitekey(pub.authors, pub.year, pub.title)).replace(/[^A-Za-z0-9_.:-]/g, "");
  const { authors } = parseAuthors(pub.authors);
  const authorField =
    authors.length > 0
      ? authors.map(a => (a.isInstitution || !a.given ? a.family : `${a.family}, ${a.given}`)).join(" and ")
      : pub.authors;
  const isPreprint = !pub.venue.trim() && Boolean(pub.arxivID);
  const entryType = isPreprint ? "misc" : "article";
  const lines: string[] = [`@${entryType}{${key},`];
  lines.push(`  title = {${escapeBibTeXField(pub.title)}},`);
  if (authorField.trim()) lines.push(`  author = {${escapeBibTeXField(authorField)}},`);
  if (pub.year !== null) lines.push(`  year = {${pub.year}},`);
  if (pub.venue.trim()) lines.push(`  journal = {${escapeBibTeXField(pub.venue)}},`);
  if (pub.doi?.trim()) lines.push(`  doi = {${escapeBibTeXField(normalizeDOI(pub.doi) ?? "")}},`);
  if (pub.arxivID?.trim()) {
    lines.push(`  eprint = {${escapeBibTeXField(normalizeArxivID(pub.arxivID) ?? "")}},`);
    lines.push(`  archivePrefix = {arXiv},`);
  }
  if (pub.abstractText.trim()) {
    lines.push(`  abstract = {${escapeBibTeXField(pub.abstractText)}},`);
  }
  if (pub.tags.length > 0) {
    lines.push(`  keywords = {${escapeBibTeXField(pub.tags.join(", "))}},`);
  }
  lines.push("}");
  return lines.join("\n");
}

function buildCitationParts(pub: Publication, style: CitationStyle): { plain: string; html: string } {
  const yr = pub.year !== null ? String(pub.year) : "n.d.";
  const title = pub.title.trim().replace(/\.$/, "");
  const venue = pub.venue.trim();
  const doi = normalizeDOI(pub.doi);
  const doiURL = doi ? `https://doi.org/${doi}` : undefined;
  const arxiv = normalizeArxivID(pub.arxivID);

  switch (style) {
    case "APA 7th": {
      const auth = formatAuthorsAPA(pub.authors);
      let plain = `${auth} (${yr}). ${title}.`;
      let html = `${escapeHTML(auth)} (${escapeHTML(yr)}). ${escapeHTML(title)}.`;
      if (venue) {
        plain += ` ${venue}.`;
        html += ` <em>${escapeHTML(venue)}</em>.`;
      }
      if (doiURL) {
        plain += ` ${doiURL}`;
        html += ` <a href="${escapeHTML(doiURL)}">${escapeHTML(doiURL)}</a>`;
      } else if (arxiv) {
        const arxivUrl = `https://arxiv.org/abs/${arxiv}`;
        plain += ` ${arxivUrl}`;
        html += ` <a href="${escapeHTML(arxivUrl)}">${escapeHTML(arxivUrl)}</a>`;
      }
      return { plain, html };
    }

    case "IEEE": {
      const auth = formatAuthorsIEEE(pub.authors);
      let plain = `[1] ${auth}, "${title},"`;
      let html = `[1] ${escapeHTML(auth)}, &ldquo;${escapeHTML(title)},&rdquo;`;
      if (venue) {
        plain += ` ${venue},`;
        html += ` <em>${escapeHTML(venue)}</em>,`;
      }
      plain += ` ${yr}.`;
      html += ` ${escapeHTML(yr)}.`;
      if (doi) {
        plain += ` doi: ${doi}.`;
        html += ` doi: ${escapeHTML(doi)}.`;
      } else if (arxiv) {
        plain += ` arXiv:${arxiv}.`;
        html += ` arXiv:${escapeHTML(arxiv)}.`;
      }
      return { plain, html };
    }

    case "Nature": {
      const auth = formatAuthorsNature(pub.authors);
      const authSep = auth.endsWith(".") ? auth : `${auth}`;
      let plain = `1. ${authSep} ${title}.`;
      let html = `1. ${escapeHTML(authSep)} ${escapeHTML(title)}.`;
      if (venue) {
        plain += ` ${venue}`;
        html += ` <em>${escapeHTML(venue)}</em>`;
      }
      plain += ` (${yr}).`;
      html += ` (${escapeHTML(yr)}).`;
      if (doiURL) {
        plain += ` ${doiURL}`;
        html += ` ${escapeHTML(doiURL)}`;
      }
      return { plain, html };
    }

    case "Chicago": {
      const auth = formatAuthorsChicago(pub.authors);
      const authTrimmed = auth.replace(/\.$/, "");
      let plain = `${authTrimmed}. ${yr}. "${title}."`;
      let html = `${escapeHTML(authTrimmed)}. ${escapeHTML(yr)}. &ldquo;${escapeHTML(title)}.&rdquo;`;
      if (venue) {
        plain += ` ${venue}.`;
        html += ` <em>${escapeHTML(venue)}</em>.`;
      }
      if (doiURL) {
        plain += ` ${doiURL}.`;
        html += ` ${escapeHTML(doiURL)}.`;
      }
      return { plain, html };
    }

    case "MLA 9th": {
      const auth = formatAuthorsMLA(pub.authors);
      const authTrimmed = auth.replace(/\.$/, "");
      let plain = `${authTrimmed}. "${title}."`;
      let html = `${escapeHTML(authTrimmed)}. &ldquo;${escapeHTML(title)}.&rdquo;`;
      if (venue) {
        plain += ` ${venue},`;
        html += ` <em>${escapeHTML(venue)}</em>,`;
      }
      plain += ` ${yr}.`;
      html += ` ${escapeHTML(yr)}.`;
      if (doiURL) {
        plain += ` ${doiURL}.`;
        html += ` ${escapeHTML(doiURL)}.`;
      }
      return { plain, html };
    }

    case "Vancouver": {
      const auth = formatAuthorsVancouver(pub.authors);
      let plain = `1. ${auth}. ${title}.`;
      let html = `1. ${escapeHTML(auth)}. ${escapeHTML(title)}.`;
      if (venue) {
        plain += ` ${venue}. ${yr}.`;
        html += ` <em>${escapeHTML(venue)}</em>. ${escapeHTML(yr)}.`;
      } else {
        plain += ` ${yr}.`;
        html += ` ${escapeHTML(yr)}.`;
      }
      if (doi) {
        plain += ` doi:${doi}`;
        html += ` doi:${escapeHTML(doi)}`;
      }
      return { plain, html };
    }

    case "Harvard": {
      const auth = formatAuthorsHarvard(pub.authors);
      let plain = `${auth} (${yr}) '${title}',`;
      let html = `${escapeHTML(auth)} (${escapeHTML(yr)}) &lsquo;${escapeHTML(title)}&rsquo;,`;
      if (venue) {
        plain += ` ${venue}.`;
        html += ` <em>${escapeHTML(venue)}</em>.`;
      } else {
        plain = plain.replace(/,$/, ".");
        html = html.replace(/,$/, ".");
      }
      if (doi) {
        plain += ` doi:${doi}.`;
        html += ` doi:${escapeHTML(doi)}.`;
      }
      return { plain, html };
    }

    case "BibTeX": {
      const bib = formatBibTeXSingle(pub);
      return { plain: bib, html: `<pre><code>${escapeHTML(bib)}</code></pre>` };
    }
  }
}

export function formatCitation(pub: Publication, style: CitationStyle): string {
  return buildCitationParts(pub, style).plain;
}

export function formatCitationHTML(pub: Publication, style: CitationStyle): string {
  return buildCitationParts(pub, style).html;
}

// MARK: - 2. BibTeX Parser

function unescapeBibTeX(value: string, fieldName = ""): string {
  const preserveHyphens = fieldName === "doi" || fieldName === "url" || fieldName === "eprint" || fieldName === "isbn";
  let out = value
    .replace(/\\&/g, "&")
    .replace(/\\%/g, "%")
    .replace(/\\_/g, "_")
    .replace(/\\\{/g, "\uE000")
    .replace(/\\\}/g, "\uE001");
  if (!preserveHyphens) {
    out = out.replace(/--/g, "–");
  }
  return out
    .replace(/[{}]/g, "")
    .replace(/\uE000/g, "{")
    .replace(/\uE001/g, "}")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseBibTeX(raw: string): Publication[] {
  const results: Publication[] = [];
  const n = raw.length;
  let i = 0;

  const skipWS = () => {
    while (i < n) {
      if (/\s/.test(raw[i]!)) {
        i++;
      } else if (raw[i] === "%") {
        while (i < n && raw[i] !== "\n") i++;
      } else {
        break;
      }
    }
  };

  const skipBalanced = (open: string, close: string) => {
    let depth = 1;
    while (i < n && depth > 0) {
      if (raw[i] === open) depth++;
      else if (raw[i] === close) depth--;
      i++;
    }
  };

  const readValue = (): string => {
    if (i >= n) return "";
    if (raw[i] === "{") {
      i++;
      const start = i;
      let depth = 1;
      while (i < n && depth > 0) {
        // Recover cleanly from an unclosed brace if a new top-level @entry{ starts on a new line
        if (depth === 1 && raw[i] === "\n" && /^@[A-Za-z]+\s*[{(]/.test(raw.slice(i + 1, i + 32))) {
          return raw.slice(start, i);
        }
        if (raw[i] === "{") depth++;
        else if (raw[i] === "}") depth--;
        if (depth > 0) i++;
      }
      const val = raw.slice(start, i);
      if (i < n) i++;
      return val;
    }
    if (raw[i] === '"') {
      i++;
      const start = i;
      let escaped = false;
      while (i < n) {
        if (escaped) {
          escaped = false;
        } else if (raw[i] === "\\") {
          escaped = true;
        } else if (raw[i] === '"') {
          break;
        }
        i++;
      }
      const val = raw.slice(start, i);
      if (i < n) i++;
      return val;
    }
    const start = i;
    while (i < n && raw[i] !== "," && raw[i] !== "}" && raw[i] !== ")") i++;
    return raw.slice(start, i).trim();
  };

  while (i < n) {
    if (raw[i] === "%") {
      while (i < n && raw[i] !== "\n") i++;
      continue;
    }
    if (raw[i] !== "@") {
      i++;
      continue;
    }
    i++;
    const typeStart = i;
    while (i < n && /[A-Za-z0-9]/.test(raw[i]!)) i++;
    const entryType = raw.slice(typeStart, i).toLowerCase();
    skipWS();
    if (i >= n || (raw[i] !== "{" && raw[i] !== "(")) continue;
    const openChar = raw[i]!;
    const closeChar = openChar === "{" ? "}" : ")";
    i++;

    if (entryType === "comment" || entryType === "preamble" || entryType === "string") {
      skipBalanced(openChar, closeChar);
      continue;
    }

    skipWS();
    const keyStart = i;
    while (i < n && raw[i] !== "," && raw[i] !== closeChar) i++;
    const rawKey = raw.slice(keyStart, i).trim();
    if (i < n && raw[i] === ",") i++;

    const fields: Record<string, string> = Object.create(null);
    while (i < n) {
      skipWS();
      if (i >= n || raw[i] === closeChar) {
        if (i < n) i++;
        break;
      }
      // Recover if previous entry missed its closing brace and a new @entry{ starts
      if (raw[i] === "@" && /^@[A-Za-z]+\s*[{(]/.test(raw.slice(i, i + 32))) {
        break;
      }
      const nameStart = i;
      while (i < n && /[A-Za-z0-9_-]/.test(raw[i]!)) i++;
      const fieldName = raw.slice(nameStart, i).toLowerCase();
      skipWS();
      if (i >= n || raw[i] !== "=") {
        while (i < n && raw[i] !== "," && raw[i] !== closeChar) i++;
        if (i < n && raw[i] === ",") i++;
        continue;
      }
      i++;
      skipWS();
      let val = readValue();
      // Handle BibTeX string concatenation with `#`
      skipWS();
      while (i < n && raw[i] === "#") {
        i++;
        skipWS();
        val += readValue();
        skipWS();
      }
      if (fieldName) {
        fields[fieldName] = unescapeBibTeX(val, fieldName);
      }
      if (i < n && raw[i] === ",") i++;
    }

    const title = fields.title ?? "";
    if (!title) continue;

    const rawAuthors = fields.author ?? fields.editor ?? "";
    const authors = rawAuthors
      ? rawAuthors
          .split(/\s+and\s+/i)
          .map(s => s.trim())
          .filter(Boolean)
          .join("; ")
      : "Unknown Author";

    const yearMatch = fields.year?.match(/\d{4}/);
    const year = yearMatch ? Number.parseInt(yearMatch[0], 10) : null;
    const venue = fields.journal ?? fields.booktitle ?? fields.publisher ?? (fields.archiveprefix?.toLowerCase() === "arxiv" ? "arXiv" : "");
    const doi = normalizeDOI(fields.doi);
    const arxivID =
      fields.archiveprefix?.toLowerCase() === "arxiv" || fields.eprint
        ? normalizeArxivID(fields.eprint)
        : undefined;
    const tags = (fields.keywords ?? "")
      .split(/[,;]/)
      .map(t => t.trim())
      .filter(Boolean);
    const citekey = rawKey || generateCitekey(authors, year, title);

    results.push({
      id: crypto.randomUUID(),
      title,
      authors,
      year,
      venue,
      doi,
      arxivID,
      citekey,
      abstractText: fields.abstract ?? "",
      tags,
      isFavorite: false,
      inReadingQueue: false,
      integrityStatus: "unchecked",
      evidence: emptyEvidence(),
      notes: "",
      createdAt: new Date().toISOString(),
    });
  }

  return results;
}

// MARK: - 3. RIS Parser & Exporter

export function parseRIS(raw: string): Publication[] {
  const results: Publication[] = [];
  let inRecord = false;
  let title = "";
  let authorsList: string[] = [];
  let year: number | null = null;
  let venue = "";
  let doi: string | undefined;
  let arxivID: string | undefined;
  let abstractText = "";
  let tags: string[] = [];

  const reset = () => {
    inRecord = false;
    title = "";
    authorsList = [];
    year = null;
    venue = "";
    doi = undefined;
    arxivID = undefined;
    abstractText = "";
    tags = [];
  };

  const flush = () => {
    if (!inRecord || !title) {
      reset();
      return;
    }
    const authors = authorsList.length > 0 ? authorsList.join("; ") : "Unknown Author";
    results.push({
      id: crypto.randomUUID(),
      title,
      authors,
      year,
      venue,
      doi: normalizeDOI(doi),
      arxivID: normalizeArxivID(arxivID),
      citekey: generateCitekey(authors, year, title),
      abstractText,
      tags,
      isFavorite: false,
      inReadingQueue: false,
      integrityStatus: "unchecked",
      evidence: emptyEvidence(),
      notes: "",
      createdAt: new Date().toISOString(),
    });
    reset();
  };

  for (const rawLine of raw.split(/\r?\n/)) {
    const match = rawLine.match(/^\s*([A-Z0-9]{2})\s{1,2}-\s?(.*)$/);
    if (!match) continue;
    const tag = match[1]!.toUpperCase();
    const val = match[2]!.trim();

    switch (tag) {
      case "TY":
        if (inRecord && title) flush();
        inRecord = true;
        break;
      case "TI":
      case "T1":
        if (!title) title = val;
        break;
      case "AU":
      case "A1":
        if (val) authorsList.push(val);
        break;
      case "PY":
      case "Y1":
        if (year === null) {
          const ym = val.match(/\d{4}/);
          if (ym) year = Number.parseInt(ym[0], 10);
        }
        break;
      case "JO":
      case "JF":
      case "T2":
        if (!venue) venue = val;
        break;
      case "DO":
        if (val) doi = val;
        break;
      case "UR":
        if (/arxiv\.org/i.test(val) && !arxivID) {
          arxivID = val;
        }
        break;
      case "AB":
      case "N2":
        if (val) abstractText = abstractText ? `${abstractText}\n${val}` : val;
        break;
      case "KW":
        if (val) tags.push(val);
        break;
      case "ER":
        flush();
        break;
      default:
        break;
    }
  }
  flush();
  return results;
}

export function exportRIS(pubs: Publication[]): string {
  return pubs
    .map(pub => {
      const lines: string[] = [];
      const isPreprint = Boolean(pub.arxivID && !pub.venue.trim());
      const cleanLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim();
      lines.push(`TY  - ${isPreprint ? "UNPB" : "JOUR"}`);
      lines.push(`TI  - ${cleanLine(pub.title)}`);
      const { authors } = parseAuthors(pub.authors);
      if (authors.length > 0) {
        for (const a of authors) {
          const formatted = a.isInstitution || !a.given ? a.family : `${a.family}, ${a.given}`;
          lines.push(`AU  - ${cleanLine(formatted)}`);
        }
      } else if (pub.authors.trim()) {
        lines.push(`AU  - ${cleanLine(pub.authors)}`);
      }
      if (pub.year !== null) lines.push(`PY  - ${pub.year}`);
      if (pub.venue.trim()) lines.push(`JO  - ${cleanLine(pub.venue)}`);
      if (pub.doi?.trim()) lines.push(`DO  - ${cleanLine(normalizeDOI(pub.doi) ?? pub.doi)}`);
      if (pub.arxivID?.trim()) lines.push(`UR  - https://arxiv.org/abs/${cleanLine(normalizeArxivID(pub.arxivID) ?? pub.arxivID)}`);
      if (pub.abstractText.trim()) lines.push(`AB  - ${cleanLine(pub.abstractText)}`);
      for (const tag of pub.tags) {
        if (tag.trim()) lines.push(`KW  - ${cleanLine(tag)}`);
      }
      lines.push("ER  - ");
      return lines.join("\n");
    })
    .join("\n\n");
}

// MARK: - 4. CSL-JSON Parser & Exporter

interface CSLAuthorItem {
  family?: string;
  given?: string;
  literal?: string;
}

interface CSLDateItem {
  "date-parts"?: number[][];
}

interface CSLRecord {
  id?: string;
  type?: string;
  title?: string;
  author?: CSLAuthorItem[];
  issued?: CSLDateItem;
  "container-title"?: string;
  DOI?: string;
  URL?: string;
  abstract?: string;
  keyword?: string;
}

export function parseCSLJSON(raw: string): Publication[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  const items: CSLRecord[] = Array.isArray(parsed) ? parsed : parsed && typeof parsed === "object" ? [parsed as CSLRecord] : [];

  const results: Publication[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (!title) continue;

    const rawAuthors = Array.isArray(item.author) ? item.author : [];
    const authorList = rawAuthors
      .filter((a): a is CSLAuthorItem => Boolean(a && typeof a === "object"))
      .map(a => {
        if (typeof a.literal === "string" && a.literal.trim()) return a.literal.trim();
        const fam = typeof a.family === "string" ? a.family.trim() : "";
        const giv = typeof a.given === "string" ? a.given.trim() : "";
        return [fam, giv].filter(Boolean).join(", ");
      })
      .filter(Boolean);
    const authors = authorList.length > 0 ? authorList.join("; ") : "Unknown Author";
    const dateParts = Array.isArray(item.issued?.["date-parts"]) ? item.issued?.["date-parts"] : undefined;
    const yearVal = Array.isArray(dateParts?.[0]) ? dateParts[0][0] : undefined;
    const year = typeof yearVal === "number" && Number.isFinite(yearVal) ? yearVal : null;
    const venue = typeof item["container-title"] === "string" ? item["container-title"].trim() : "";
    const doi = typeof item.DOI === "string" ? normalizeDOI(item.DOI) : undefined;
    const arxivID = typeof item.URL === "string" && /arxiv\.org/i.test(item.URL) ? normalizeArxivID(item.URL) : undefined;
    const tags = typeof item.keyword === "string"
      ? item.keyword.split(/[,;]/).map(s => s.trim()).filter(Boolean)
      : [];
    const rawId = typeof item.id === "string" ? item.id.trim() : typeof item.id === "number" ? String(item.id) : "";
    const citekey = rawId || generateCitekey(authors, year, title);

    results.push({
      id: crypto.randomUUID(),
      title,
      authors,
      year,
      venue,
      doi,
      arxivID,
      citekey,
      abstractText: typeof item.abstract === "string" ? item.abstract.trim() : "",
      tags,
      isFavorite: false,
      inReadingQueue: false,
      integrityStatus: "unchecked",
      evidence: emptyEvidence(),
      notes: "",
      createdAt: new Date().toISOString(),
    });
  }
  return results;
}

export function exportCSLJSON(pubs: Publication[]): string {
  const items: CSLRecord[] = pubs.map(pub => {
    const { authors } = parseAuthors(pub.authors);
    const cslAuthors: CSLAuthorItem[] = authors.map(a =>
      a.isInstitution
        ? { literal: a.family }
        : { family: a.family, ...(a.given ? { given: a.given } : {}) }
    );
    const record: CSLRecord = {
      id: pub.citekey.trim() || pub.id,
      type: pub.venue.trim() ? "article-journal" : "article",
      title: pub.title,
    };
    if (cslAuthors.length > 0) record.author = cslAuthors;
    if (pub.year !== null) record.issued = { "date-parts": [[pub.year]] };
    if (pub.venue.trim()) record["container-title"] = pub.venue.trim();
    if (pub.doi?.trim()) record.DOI = normalizeDOI(pub.doi);
    if (pub.arxivID?.trim()) record.URL = `https://arxiv.org/abs/${normalizeArxivID(pub.arxivID)}`;
    if (pub.abstractText.trim()) record.abstract = pub.abstractText.trim();
    if (pub.tags.length > 0) record.keyword = pub.tags.join(", ");
    return record;
  });
  return JSON.stringify(items, null, 2);
}

// MARK: - 5. Evidence Matrix Exporters (LaTeX, CSV, Markdown) & Journal Club Brief

const LATEX_ESCAPE_MAP: Record<string, string> = {
  "\\": "\\textbackslash{}",
  "&": "\\&",
  "%": "\\%",
  "$": "\\$",
  "#": "\\#",
  "_": "\\_",
  "{": "\\{",
  "}": "\\}",
  "~": "\\textasciitilde{}",
  "^": "\\textasciicircum{}",
};

function escapeLaTeX(s: string): string {
  return s.replace(/[\\&%$#_{}~^]/g, ch => LATEX_ESCAPE_MAP[ch] ?? ch).replace(/\r?\n/g, " ");
}

function escapeCSVCell(s: string): string {
  return `"${s.replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;
}

function escapeMarkdownCell(s: string): string {
  return s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
}

export function exportEvidenceLaTeX(pubs: Publication[]): string {
  const lines: string[] = [
    "\\begin{table*}[t]",
    "\\centering",
    "\\caption{Literature Evidence Synthesis Matrix}",
    "\\begin{tabular}{lllllll}",
    "\\toprule",
    "Paper & Year & Research Question & Method & Cohort / Dataset & Key Result & Limitations \\\\",
    "\\midrule",
  ];

  for (const pub of pubs) {
    const key = pub.citekey.trim() || generateCitekey(pub.authors, pub.year, pub.title);
    const cols = [
      `${escapeLaTeX(pub.title)} \\cite{${key}}`,
      escapeLaTeX(pub.year !== null ? String(pub.year) : "n.d."),
      escapeLaTeX(pub.evidence.researchQuestion || "—"),
      escapeLaTeX(pub.evidence.method || "—"),
      escapeLaTeX(pub.evidence.datasetOrCohort || "—"),
      escapeLaTeX(pub.evidence.keyResult || "—"),
      escapeLaTeX(pub.evidence.limitations || "—"),
    ];
    lines.push(`${cols.join(" & ")} \\\\`);
  }

  lines.push("\\bottomrule");
  lines.push("\\end{tabular}");
  lines.push("\\end{table*}");
  return lines.join("\n");
}

export function exportEvidenceCSV(pubs: Publication[]): string {
  const header = "Citekey,Title,Authors,Year,Venue,Research Question,Method,Dataset / Cohort,Key Result,Limitations";
  const rows = pubs.map(pub =>
    [
      pub.citekey,
      pub.title,
      pub.authors,
      pub.year !== null ? String(pub.year) : "",
      pub.venue,
      pub.evidence.researchQuestion,
      pub.evidence.method,
      pub.evidence.datasetOrCohort,
      pub.evidence.keyResult,
      pub.evidence.limitations,
    ]
      .map(escapeCSVCell)
      .join(",")
  );
  return [header, ...rows].join("\n");
}

export function exportEvidenceMarkdown(pubs: Publication[]): string {
  const lines: string[] = [
    "| Paper | Year | Research Question | Method | Dataset / Cohort | Key Result | Limitations |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const pub of pubs) {
    const cols = [
      `${pub.title} (\`${pub.citekey}\`)`,
      pub.year !== null ? String(pub.year) : "n.d.",
      pub.evidence.researchQuestion || "—",
      pub.evidence.method || "—",
      pub.evidence.datasetOrCohort || "—",
      pub.evidence.keyResult || "—",
      pub.evidence.limitations || "—",
    ].map(escapeMarkdownCell);
    lines.push(`| ${cols.join(" | ")} |`);
  }
  return lines.join("\n");
}

export function exportJournalClubBrief(pub: Publication): string {
  const lines: string[] = [
    `# Journal Club Brief: ${pub.title}`,
    "",
    `- **Authors:** ${pub.authors}`,
    `- **Year:** ${pub.year !== null ? pub.year : "n.d."}`,
  ];
  if (pub.venue.trim()) lines.push(`- **Venue:** ${pub.venue.trim()}`);
  lines.push(`- **Citekey:** \`${pub.citekey}\``);
  if (pub.doi?.trim()) lines.push(`- **DOI:** https://doi.org/${normalizeDOI(pub.doi)}`);
  if (pub.arxivID?.trim()) lines.push(`- **arXiv:** https://arxiv.org/abs/${normalizeArxivID(pub.arxivID)}`);
  if (pub.tags.length > 0) lines.push(`- **Tags:** ${pub.tags.join(", ")}`);

  if (pub.integrityStatus === "retracted") {
    lines.push("", `> **INTEGRITY WARNING (RETRACTED):** ${pub.integrityNote || "This paper is flagged as retracted."}`);
  } else if (pub.integrityStatus === "concern") {
    lines.push("", `> **INTEGRITY NOTICE (CONCERN):** ${pub.integrityNote || "Expression of concern recorded."}`);
  } else if (pub.integrityStatus === "preprintHasPublished") {
    lines.push("", `> **PREPRINT UPGRADE AVAILABLE:** ${pub.integrityNote || "A peer-reviewed published version exists."}`);
  }

  if (pub.abstractText.trim()) {
    lines.push("", "## Abstract", "", pub.abstractText.trim());
  }

  lines.push(
    "",
    "## Structured Evidence Summary",
    "",
    `- **Research Question:** ${pub.evidence.researchQuestion || "—"}`,
    `- **Method:** ${pub.evidence.method || "—"}`,
    `- **Dataset / Cohort:** ${pub.evidence.datasetOrCohort || "—"}`,
    `- **Key Result:** ${pub.evidence.keyResult || "—"}`,
    `- **Limitations:** ${pub.evidence.limitations || "—"}`
  );

  if (pub.notes.trim()) {
    lines.push("", "## Discussion & Lab Notes", "", pub.notes.trim());
  }

  lines.push(
    "",
    "## Citation (APA 7th)",
    "",
    formatCitation(pub, "APA 7th"),
    "",
    "## BibTeX",
    "",
    "```bibtex",
    formatCitation(pub, "BibTeX"),
    "```"
  );

  return lines.join("\n");
}

// MARK: - 6. Manuscript Citation Scanner (LaTeX \cite/\citep/\citet & Pandoc [@key])

export function scanManuscriptCitations(text: string, pubs: Publication[]): ManuscriptCitationFinding[] {
  const byCitekey = new Map<string, Publication>();
  for (const pub of pubs) {
    const key = pub.citekey.trim().toLowerCase();
    if (key) byCitekey.set(key, pub);
  }

  const order: string[] = [];
  const counts = new Map<string, { displayKey: string; count: number }>();

  const recordKey = (rawKey: string) => {
    const trimmed = rawKey.trim();
    if (!trimmed) return;
    const norm = trimmed.toLowerCase();
    const existing = counts.get(norm);
    if (existing) {
      existing.count += 1;
    } else {
      order.push(norm);
      counts.set(norm, { displayKey: trimmed, count: 1 });
    }
  };

  // Match LaTeX citation commands: \cite{a, b}, \citep[...]{a}, \citet{a}, \parencite{a}, \textcite{a}, \autocite{a}
  const latexRegex = /\\(?:cite[pt]?|parencite|textcite|autocite|footcite|citeauthor|citeyear)\*?(?:\[[^\]]*\])*\{([^}]+)\}/g;
  let m: RegExpExecArray | null;
  while ((m = latexRegex.exec(text)) !== null) {
    const inner = m[1] ?? "";
    for (const part of inner.split(",")) {
      recordKey(part);
    }
  }

  // Match Pandoc / Quarto bracketed citations linearly (O(n), ReDoS-safe): [@key], [@a; @b, p. 42]
  // Require non-email lookbehind before '@' so [see user@university.edu] isn't misread as a citekey
  const pandocBracketRegex = /\[([^\]\r\n]{1,2000})\]/g;
  while ((m = pandocBracketRegex.exec(text)) !== null) {
    const bracketBody = m[1] ?? "";
    if (!bracketBody.includes("@")) continue;
    const keyRegex = /(?<![A-Za-z0-9._%+-])@([A-Za-z0-9_.:-]+)/g;
    let km: RegExpExecArray | null;
    while ((km = keyRegex.exec(bracketBody)) !== null) {
      const candidate = (km[1] ?? "").replace(/[.,;]+$/, "");
      recordKey(candidate);
    }
  }

  // Match Typst inline citations (@citekey) outside Pandoc brackets & emails (must contain a digit)
  const textWithoutBrackets = text.replace(/\[[^\]\r\n]{1,2000}\]/g, " ");
  const typstCiteRegex = /(?<![A-Za-z0-9._%+-])@([A-Za-z][A-Za-z0-9_:-]*\d[A-Za-z0-9_:-]*)/g;
  while ((m = typstCiteRegex.exec(textWithoutBrackets)) !== null) {
    const candidate = (m[1] ?? "").replace(/[.,;]+$/, "");
    recordKey(candidate);
  }

  return order.map(norm => {
    const entry = counts.get(norm)!;
    const pub = byCitekey.get(norm);
    if (!pub) {
      return {
        citekey: entry.displayKey,
        count: entry.count,
        status: "missing" as const,
      };
    }
    let status: ManuscriptCitationFinding["status"] = "matched";
    if (pub.integrityStatus === "retracted") {
      status = "retracted";
    } else if (pub.integrityStatus === "preprintHasPublished") {
      status = "preprintUpgrade";
    }
    return {
      citekey: pub.citekey || entry.displayKey,
      count: entry.count,
      status,
      publication: pub,
    };
  });
}

// MARK: - 7. Duplicate Detector & Lossless Merger

export function detectDuplicateGroups(pubs: Publication[]): DuplicateGroup[] {
  const byDOI = new Map<string, Publication[]>();
  const byArxiv = new Map<string, Publication[]>();
  const byTitle = new Map<string, Publication[]>();

  for (const pub of pubs) {
    const doi = normalizeDOI(pub.doi)?.toLowerCase();
    if (doi) {
      const list = byDOI.get(doi) ?? [];
      list.push(pub);
      byDOI.set(doi, list);
    }

    const arxiv = normalizeArxivID(pub.arxivID)?.toLowerCase().replace(/v\d+$/, "");
    if (arxiv) {
      const list = byArxiv.get(arxiv) ?? [];
      list.push(pub);
      byArxiv.set(arxiv, list);
    }

    const normTitle = normalizeTitle(pub.title);
    if (normTitle.length >= 6) {
      const list = byTitle.get(normTitle) ?? [];
      list.push(pub);
      byTitle.set(normTitle, list);
    }
  }

  const groups: DuplicateGroup[] = [];
  const coveredIDs = new Set<string>();

  for (const [doi, list] of byDOI.entries()) {
    if (list.length > 1) {
      groups.push({ key: `doi:${doi}`, reason: `Matching DOI (${doi})`, publications: list });
      for (const p of list) coveredIDs.add(p.id);
    }
  }

  for (const [arxiv, list] of byArxiv.entries()) {
    const remaining = list.filter(p => !coveredIDs.has(p.id));
    if (remaining.length > 1) {
      groups.push({ key: `arxiv:${arxiv}`, reason: `Matching arXiv ID (${arxiv})`, publications: remaining });
      for (const p of remaining) coveredIDs.add(p.id);
    }
  }

  for (const [normTitle, list] of byTitle.entries()) {
    const remaining = list.filter(p => !coveredIDs.has(p.id));
    if (remaining.length > 1) {
      groups.push({ key: `title:${normTitle}`, reason: "Matching normalized title", publications: remaining });
      for (const p of remaining) coveredIDs.add(p.id);
    }
  }

  return groups.sort((a, b) => a.key.localeCompare(b.key));
}

const INTEGRITY_RANK: Record<IntegrityStatus, number> = {
  unchecked: 0,
  verified: 1,
  preprintHasPublished: 2,
  concern: 3,
  retracted: 4,
};

export function mergePublications(primary: Publication, secondary: Publication): Publication {
  const mergedTags = Array.from(new Set([...primary.tags, ...secondary.tags].map(t => t.trim()).filter(Boolean)));

  const primaryNotes = primary.notes.trim();
  const secondaryNotes = secondary.notes.trim();
  let mergedNotes = primaryNotes;
  if (secondaryNotes && secondaryNotes !== primaryNotes) {
    mergedNotes = primaryNotes ? `${primaryNotes}\n\n---\n\n${secondaryNotes}` : secondaryNotes;
  }

  const primaryEvidence = primary.evidence;
  const secondaryEvidence = secondary.evidence;
  const mergedEvidence: EvidenceMatrixRow = {
    researchQuestion: primaryEvidence.researchQuestion.trim() || secondaryEvidence.researchQuestion.trim(),
    method: primaryEvidence.method.trim() || secondaryEvidence.method.trim(),
    datasetOrCohort: primaryEvidence.datasetOrCohort.trim() || secondaryEvidence.datasetOrCohort.trim(),
    keyResult: primaryEvidence.keyResult.trim() || secondaryEvidence.keyResult.trim(),
    limitations: primaryEvidence.limitations.trim() || secondaryEvidence.limitations.trim(),
  };

  const useSecondaryIntegrity = INTEGRITY_RANK[secondary.integrityStatus] > INTEGRITY_RANK[primary.integrityStatus];

  return {
    ...primary,
    title: primary.title.trim() || secondary.title.trim(),
    authors: primary.authors.trim() || secondary.authors.trim(),
    year: primary.year ?? secondary.year,
    venue: primary.venue.trim() || secondary.venue.trim(),
    doi: normalizeDOI(primary.doi) ?? normalizeDOI(secondary.doi),
    arxivID: normalizeArxivID(primary.arxivID) ?? normalizeArxivID(secondary.arxivID),
    citekey: primary.citekey.trim() || secondary.citekey.trim(),
    abstractText: primary.abstractText.trim() || secondary.abstractText.trim(),
    tags: mergedTags,
    isFavorite: primary.isFavorite || secondary.isFavorite,
    inReadingQueue: primary.inReadingQueue || secondary.inReadingQueue,
    integrityStatus: useSecondaryIntegrity ? secondary.integrityStatus : primary.integrityStatus,
    integrityNote: useSecondaryIntegrity
      ? (secondary.integrityNote ?? primary.integrityNote)
      : (primary.integrityNote ?? secondary.integrityNote),
    evidence: mergedEvidence,
    hasLocalPDF: Boolean(primary.hasLocalPDF || secondary.hasLocalPDF),
    localPDFName: primary.localPDFName || secondary.localPDFName,
    notes: mergedNotes,
  };
}

// MARK: - 8. PDF Highlights Markdown Exporter

const HIGHLIGHT_COLOR_LABELS: Record<PDFHighlight["color"], string> = {
  amber: "Amber",
  emerald: "Emerald",
  blue: "Blue",
  red: "Red",
  slate: "Slate",
};

export function exportHighlightsMarkdown(pub: Publication, highlights: PDFHighlight[]): string {
  const sorted = [...highlights].sort((a, b) => {
    if (a.pageNumber !== b.pageNumber) return a.pageNumber - b.pageNumber;
    return a.createdAt.localeCompare(b.createdAt);
  });

  const lines: string[] = [
    `# PDF Highlights — ${pub.title}`,
    "",
    `- **Authors:** ${pub.authors}`,
    `- **Year:** ${pub.year !== null ? pub.year : "n.d."}`,
    `- **Citekey:** \`${pub.citekey}\``,
  ];
  if (pub.doi?.trim()) {
    lines.push(`- **DOI:** https://doi.org/${normalizeDOI(pub.doi)}`);
  }
  lines.push(`- **Total Highlights:** ${sorted.length}`, "");

  if (sorted.length === 0) {
    lines.push("_No highlights recorded for this publication._");
    return lines.join("\n");
  }

  for (const h of sorted) {
    const colorLabel = HIGHLIGHT_COLOR_LABELS[h.color] ?? h.color;
    lines.push(`### Page ${h.pageNumber} [${colorLabel}]`);
    lines.push(`> ${h.quote.trim().replace(/\r?\n/g, "\n> ")}`);
    if (h.note.trim()) {
      lines.push("", `**Note:** ${h.note.trim()}`);
    }
    lines.push("");
  }

  return lines.join("\n").trimEnd();
}

const SEMANTIC_BUCKET_ORDER: Array<{ color: PDFHighlight["color"]; heading: string }> = [
  { color: "amber", heading: "Key Findings (Amber)" },
  { color: "emerald", heading: "Methodology & Data (Emerald)" },
  { color: "blue", heading: "Equations & Quantitative Results (Blue)" },
  { color: "red", heading: "Limitations & Critiques (Red)" },
  { color: "slate", heading: "Background & Definitions (Slate)" },
];

/**
 * Generates a multi-paper Synthesis Digest in Markdown grouped by semantic highlight theme
 * with exact (citekey, p. N) provenance for literature reviews and journal clubs.
 */
export function exportSynthesisDigestMarkdown(
  pubs: Publication[],
  highlights: PDFHighlight[],
  title = "Scientifica Multi-Paper Synthesis Digest"
): string {
  const pubMap = new Map(pubs.map(p => [p.id, p]));
  const scopedHighlights = highlights
    .filter(h => pubMap.has(h.publicationID))
    .sort((a, b) => a.publicationID.localeCompare(b.publicationID) || a.pageNumber - b.pageNumber);

  const lines: string[] = [
    `# ${title}`,
    "",
    `- **Papers Synthesized:** ${pubs.length}`,
    `- **Anchored Highlights:** ${scopedHighlights.length}`,
    `- **Local PDFs Attached:** ${pubs.filter(p => p.hasLocalPDF).length}/${pubs.length}`,
    "",
    "## Included Papers",
  ];
  for (const p of pubs) {
    const yr = p.year !== null ? String(p.year) : "n.d.";
    const doiPart = p.doi ? ` · doi:${normalizeDOI(p.doi)}` : "";
    lines.push(`- **[\`${p.citekey}\`]** ${p.title} — ${p.authors} (${yr})${doiPart}`);
  }
  lines.push("");

  if (scopedHighlights.length === 0) {
    lines.push("_No highlights recorded yet across these papers._");
    return lines.join("\n").trimEnd();
  }

  for (const bucket of SEMANTIC_BUCKET_ORDER) {
    const items = scopedHighlights.filter(h => h.color === bucket.color);
    if (items.length === 0) continue;
    lines.push(`## ${bucket.heading} (${items.length})`, "");
    for (const h of items) {
      const pub = pubMap.get(h.publicationID)!;
      lines.push(`- **(${pub.citekey}, p. ${h.pageNumber})** "${h.quote.trim().replace(/\s+/g, " ")}"`);
      if (h.note.trim()) {
        lines.push(`  - _Note:_ ${h.note.trim()}`);
      }
    }
    lines.push("");
  }

  return lines.join("\n").trimEnd();
}
