// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Pre-Submission Manuscript Flight-Check, Statistical Reporting Consistency Auditor
// (statcheck: Nuijten et al. 2016), CRediT 14-Role Statement Builder (ANSI/NISO Z39.104-2022),
// and Verbatim PDF Acronym/Term Glossary Extractor.

import { standardNormalCDF, twoTailedStudentTPValue } from "./scientificMath";
import type { Publication } from "./types";
import { scanManuscriptCitations } from "./parityEngines";

// MARK: - Exact F, Chi-Square & Pearson-r Tail P-Values (matching Rust scientifica-core)

function lgamma(z: number): number {
  const g = 7;
  const p = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lgamma(1 - z);
  const zm = z - 1;
  let x = p[0]!;
  for (let i = 1; i < p.length; i++) x += p[i]! / (zm + i);
  const t = zm + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm + 0.5) * Math.log(t) - t + Math.log(x);
}

function regularizedBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  const cf = (xv: number, av: number, bv: number) => {
    const eps = 3e-12, fpMin = 1e-30;
    const qab = av + bv, qap = av + 1, qam = av - 1;
    let c = 1, d = 1 - (qab * xv) / qap;
    if (Math.abs(d) < fpMin) d = fpMin;
    d = 1 / d;
    let h = d;
    for (let m = 1; m <= 200; m++) {
      const m2 = 2 * m;
      let aa = (m * (bv - m) * xv) / ((qam + m2) * (av + m2));
      d = 1 + aa * d; if (Math.abs(d) < fpMin) d = fpMin;
      c = 1 + aa / c; if (Math.abs(c) < fpMin) c = fpMin;
      d = 1 / d; h *= d * c;
      aa = (-(av + m) * (qab + m) * xv) / ((av + m2) * (qap + m2));
      d = 1 + aa * d; if (Math.abs(d) < fpMin) d = fpMin;
      c = 1 + aa / c; if (Math.abs(c) < fpMin) c = fpMin;
      d = 1 / d;
      const del = d * c;
      h *= del;
      if (Math.abs(del - 1) < eps) break;
    }
    return h;
  };
  return x < (a + 1) / (a + b + 2) ? (bt * cf(x, a, b)) / a : 1 - (bt * cf(1 - x, b, a)) / b;
}

export function fUpperTailP(f: number, df1: number, df2: number): number {
  if (!Number.isFinite(f) || !Number.isFinite(df1) || !Number.isFinite(df2) || df1 <= 0 || df2 <= 0 || f < 0) return 1;
  if (f === 0) return 1;
  return Math.min(1, Math.max(0, regularizedBeta(df2 / (df2 + df1 * f), df2 / 2, df1 / 2)));
}

export function pearsonRTwoTailedP(r: number, df: number): number {
  if (!Number.isFinite(r) || !Number.isFinite(df) || df <= 0 || Math.abs(r) > 1) return 1;
  if (Math.abs(1 - r * r) < 1e-15) return 0;
  const t = Math.abs(r) * Math.sqrt(df / (1 - r * r));
  return twoTailedStudentTPValue(t, df);
}

export function chiSquareUpperTailP(chi2: number, df: number): number {
  if (!Number.isFinite(chi2) || !Number.isFinite(df) || df <= 0 || chi2 < 0) return 1;
  if (chi2 === 0) return 1;
  const a = df / 2;
  const x = chi2 / 2;
  const gln = lgamma(a);
  if (x < a + 1) {
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let i = 0; i < 200; i++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 3e-12) break;
    }
    const p = sum * Math.exp(-x + a * Math.log(x) - gln);
    return Math.min(1, Math.max(0, 1 - p));
  }
  const fpMin = 1e-30;
  let b = x + 1 - a;
  let c = 1 / fpMin;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 200; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = b + an / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 3e-12) break;
  }
  return Math.min(1, Math.max(0, Math.exp(-x + a * Math.log(x) - gln) * h));
}

// MARK: - 1. Statistical Reporting Consistency Auditor (statcheck)

export type StatTestKind = "t" | "F" | "r" | "chi2" | "z";
export type StatCheckStatus = "consistent" | "inconsistency" | "decisionError";

export interface StatCheckFinding {
  line: number;
  rawExcerpt: string;
  testKind: StatTestKind;
  df1?: number;
  df2?: number;
  statistic: number;
  comparator: string;
  reportedP: number;
  computedP: number;
  status: StatCheckStatus;
}

function classifyStatP(computedP: number, comp: string, reportedP: number, pRaw: string): StatCheckStatus {
  const alpha = 0.05;
  // Compute rounding tolerance honoring scientific notation (e.g. 2.5e-4 -> mantissa decimals + exponent)
  let tol: number;
  const sciMatch = /^([0-9]+)(?:\.([0-9]+))?[eE]([+-]?[0-9]+)$/.exec(pRaw.trim());
  if (sciMatch) {
    const mantDec = sciMatch[2] ? sciMatch[2].length : 0;
    const exp = Number(sciMatch[3]);
    tol = 0.5 * 10 ** (exp - mantDec) + 1e-12;
  } else {
    const dec = pRaw.includes(".") ? Math.min(6, Math.max(1, pRaw.split(".")[1]!.length)) : 2;
    tol = 0.5 * 10 ** -dec + 1e-6;
  }
  // Do NOT allow rounding slack to wave through violated inequalities (e.g. p = 0.054 reported as p < .05!)
  const ineqEps = 1e-6;
  const consistent =
    comp === "="
      ? Math.abs(computedP - reportedP) <= tol
      : comp === "<"
        ? computedP < reportedP + ineqEps
        : comp === "<="
          ? computedP <= reportedP + ineqEps
          : comp === ">"
            ? computedP > reportedP - ineqEps
            : comp === ">="
              ? computedP >= reportedP - ineqEps
              : false;
  if (consistent) return "consistent";
  const repSig = comp === "=" ? reportedP < alpha : comp === "<" || comp === "<=" ? reportedP <= alpha : false;
  const compSig = computedP < alpha;
  return repSig !== compSig ? "decisionError" : "inconsistency";
}

export function runStatCheck(text: string): StatCheckFinding[] {
  const findings: StatCheckFinding[] = [];
  const lines = text.split(/\r?\n/);
  // Bounded, linear regex per test line: supports APA leading-dot stats (r(48) = .65) & general scientific notation (2.5e-4)
  const statRegex =
    /(?<![A-Za-z0-9])(chi2|Chi2|X2|[tTF]|[r]|[zZ])\s*(?:\(\s*([0-9]+(?:\.[0-9]+)?)(?:\s*,\s*(?:[Nn]\s*=\s*[0-9]+|([0-9]+(?:\.[0-9]+)?)))?\s*\))?\s*=\s*([+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))\s*[,;]\s*[pP]\s*(<=|>=|=|<|>)\s*(0?\.[0-9]+|[0-9]+(?:\.[0-9]+)?[eE][+-]?[0-9]+|[01](?:\.[0-9]+)?)/g;

  for (let idx = 0; idx < lines.length; idx++) {
    const norm = lines[idx]!
      .replace(/χ²|χ2|\\chi\^\{?2\}?/g, "chi2")
      .replace(/[−–]/g, "-")
      .replace(/\$/g, " ");
    statRegex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = statRegex.exec(norm)) !== null) {
      const sym = m[1]!;
      const kind: StatTestKind =
        sym === "chi2" || sym === "Chi2" || sym === "X2"
          ? "chi2"
          : sym === "t" || sym === "T"
            ? "t"
            : sym === "F"
              ? "F"
              : sym === "r"
                ? "r"
                : "z";
      const df1 = m[2] !== undefined ? Number(m[2]) : undefined;
      const df2 = m[3] !== undefined ? Number(m[3]) : undefined;
      const statVal = Number(m[4]);
      const comp = m[5]!;
      const pRaw = m[6]!;
      const repP = Number(pRaw);
      if (!Number.isFinite(statVal) || !Number.isFinite(repP) || repP < 0 || repP > 1) continue;
      if (kind !== "z" && (df1 === undefined || !Number.isFinite(df1) || df1 <= 0)) continue;
      if (kind === "F" && (df2 === undefined || !Number.isFinite(df2) || df2 <= 0)) continue;
      // Domain guards: Pearson |r| <= 1, F >= 0, chi2 >= 0
      if (kind === "r" && Math.abs(statVal) > 1) continue;
      if ((kind === "F" || kind === "chi2") && statVal < 0) continue;

      const computedP =
        kind === "t"
          ? twoTailedStudentTPValue(Math.abs(statVal), df1!)
          : kind === "F"
            ? fUpperTailP(statVal, df1!, df2!)
            : kind === "r"
              ? pearsonRTwoTailedP(statVal, df1!)
              : kind === "chi2"
                ? chiSquareUpperTailP(statVal, df1!)
                : 2 * (1 - standardNormalCDF(Math.abs(statVal)));

      findings.push({
        line: idx + 1,
        rawExcerpt: m[0].trim(),
        testKind: kind,
        df1,
        df2,
        statistic: statVal,
        comparator: comp,
        reportedP: repP,
        computedP,
        status: classifyStatP(computedP, comp, repP, pRaw),
      });
    }
  }
  return findings;
}

// MARK: - 2. Pre-Submission Manuscript Flight-Check

export interface JournalSubmissionSpec {
  key: string;
  name: string;
  maxBodyWords: number;
  maxAbstractWords: number;
  maxReferences: number;
}

export const SUBMISSION_JOURNALS: JournalSubmissionSpec[] = [
  { key: "nature", name: "Nature (Article)", maxBodyWords: 3000, maxAbstractWords: 150, maxReferences: 50 },
  { key: "science", name: "Science (Research Article)", maxBodyWords: 4500, maxAbstractWords: 125, maxReferences: 60 },
  { key: "cell", name: "Cell (Article)", maxBodyWords: 7000, maxAbstractWords: 150, maxReferences: 90 },
  { key: "nejm", name: "NEJM (Original Article)", maxBodyWords: 2700, maxAbstractWords: 250, maxReferences: 40 },
  { key: "lancet", name: "The Lancet (Article)", maxBodyWords: 3500, maxAbstractWords: 300, maxReferences: 30 },
  { key: "jama", name: "JAMA (Original Investigation)", maxBodyWords: 3000, maxAbstractWords: 350, maxReferences: 60 },
  { key: "pnas", name: "PNAS (Research Report)", maxBodyWords: 4000, maxAbstractWords: 250, maxReferences: 60 },
  { key: "neurips", name: "NeurIPS (9-page Main)", maxBodyWords: 5500, maxAbstractWords: 250, maxReferences: 100 },
  { key: "icml", name: "ICML (8-page Main)", maxBodyWords: 5000, maxAbstractWords: 250, maxReferences: 100 },
  { key: "elife", name: "eLife (Research Article)", maxBodyWords: 6000, maxAbstractWords: 200, maxReferences: 120 },
];

export interface ManuscriptFlightCheckReport {
  bodyWords: number;
  abstractWords: number;
  uniqueCitations: number;
  undefinedRefs: string[];
  unusedLabels: string[];
  figureGaps: string[];
  tableGaps: string[];
  draftMarkers: Array<{ line: number; marker: string; excerpt: string }>;
  complianceChecks: Array<{ label: string; present: boolean }>;
  statFindings: StatCheckFinding[];
  journalWarnings: string[];
}

function stripLatexWords(text: string): number {
  const cleaned = text
    .split(/\r?\n/)
    .map(l => l.replace(/(?<!\\)%.*$/, ""))
    .join(" ")
    .replace(/\\[A-Za-z]+\*?/g, " ")
    .replace(/[{}\[\]$~]/g, " ");
  return cleaned.trim() ? cleaned.trim().split(/\s+/).length : 0;
}

function findNumberingGaps(text: string, regex: RegExp, label: string): string[] {
  const nums = new Set<number>();
  regex.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const num = Number(m[1]);
    if (Number.isInteger(num) && num >= 1 && num <= 200) nums.add(num);
  }
  if (nums.size === 0) return [];
  const max = Math.max(...nums);
  const gaps: string[] = [];
  for (let i = 1; i <= max; i++) {
    if (!nums.has(i)) gaps.push(`${label} ${i} never referenced (max referenced: ${max})`);
  }
  return gaps;
}

export function runManuscriptFlightCheck(
  text: string,
  publications: Publication[],
  journalKey?: string
): ManuscriptFlightCheckReport {
  const bodyWords = stripLatexWords(text);
  let abstractWords = 0;
  const latexAbs = /\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/i.exec(text);
  if (latexAbs?.[1]) {
    abstractWords = stripLatexWords(latexAbs[1]);
  } else {
    const mdAbs = /^##\s+abstract\s*\r?\n([\s\S]*?)(?:\r?\n#|$)/im.exec(text);
    if (mdAbs?.[1]) abstractWords = stripLatexWords(mdAbs[1]);
  }

  const citationFindings = scanManuscriptCitations(text, publications);

  // \label / \ref integrity
  const labels = new Set<string>();
  const refs = new Set<string>();
  const labelRe = /\\label\{([^}]+)\}/g;
  const refRe = /\\(?:eq|auto|c|C|page)?ref\{([^}]+)\}/g;
  let m: RegExpExecArray | null;
  while ((m = labelRe.exec(text)) !== null) {
    const k = m[1]?.trim();
    if (k) labels.add(k);
  }
  while ((m = refRe.exec(text)) !== null) {
    for (const part of (m[1] ?? "").split(",")) {
      const k = part.trim();
      if (k) refs.add(k);
    }
  }
  const undefinedRefs = [...refs].filter(r => !labels.has(r)).sort();
  const unusedLabels = [...labels].filter(l => !refs.has(l)).sort();

  const figureGaps = findNumberingGaps(text, /\b(?:Figure|Fig\.)[\s~]+(\d{1,3})\b/g, "Figure");
  const tableGaps = findNumberingGaps(text, /\bTable[\s~]+(\d{1,3})\b/g, "Table");

  const draftTokens = ["TODO", "FIXME", "TBD", "XXX", "??", "[citation needed]", "\\cite{?}"];
  const draftMarkers: Array<{ line: number; marker: string; excerpt: string }> = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    for (const tok of draftTokens) {
      if (line.includes(tok)) {
        draftMarkers.push({ line: i + 1, marker: tok, excerpt: line.trim().slice(0, 90) });
        break;
      }
    }
  }

  const lower = text.toLowerCase();
  const complianceChecks = [
    { label: "Data Availability Statement", present: lower.includes("data availability") || lower.includes("data are available") },
    { label: "Code Availability Statement", present: lower.includes("code availability") || lower.includes("source code is available") || lower.includes("github.com/") },
    { label: "Author Contributions (CRediT)", present: lower.includes("author contributions") || lower.includes("credit") || lower.includes("conceptualization") },
    { label: "Competing Interests / COI", present: lower.includes("competing interest") || lower.includes("conflict of interest") || lower.includes("declare no competing") },
    { label: "Ethics / IRB / Animal Protocol", present: lower.includes("ethics") || lower.includes("institutional review board") || lower.includes("irb") || lower.includes("iacuc") || lower.includes("informed consent") },
  ];

  const statFindings = runStatCheck(text);

  const journalWarnings: string[] = [];
  if (journalKey) {
    const spec = SUBMISSION_JOURNALS.find(j => j.key === journalKey);
    if (spec) {
      if (bodyWords > spec.maxBodyWords) {
        journalWarnings.push(`${spec.name}: body (${bodyWords} words) exceeds ${spec.maxBodyWords}-word limit`);
      }
      if (abstractWords > spec.maxAbstractWords) {
        journalWarnings.push(`${spec.name}: abstract (${abstractWords} words) exceeds ${spec.maxAbstractWords}-word limit`);
      }
      if (citationFindings.length > spec.maxReferences) {
        journalWarnings.push(`${spec.name}: ${citationFindings.length} unique references exceed ${spec.maxReferences}-reference limit`);
      }
    }
  }

  return {
    bodyWords,
    abstractWords,
    uniqueCitations: citationFindings.length,
    undefinedRefs,
    unusedLabels,
    figureGaps,
    tableGaps,
    draftMarkers,
    complianceChecks,
    statFindings,
    journalWarnings,
  };
}

// MARK: - 3. CRediT 14-Role Author Contributions (ANSI/NISO Z39.104-2022)

export const CREDIT_ROLES = [
  "Conceptualization",
  "Data curation",
  "Formal analysis",
  "Funding acquisition",
  "Investigation",
  "Methodology",
  "Project administration",
  "Resources",
  "Software",
  "Supervision",
  "Validation",
  "Visualization",
  "Writing – original draft",
  "Writing – review & editing",
] as const;

export type CreditRole = (typeof CREDIT_ROLES)[number];
export type CreditDegree = "Lead" | "Equal" | "Supporting";

export interface CreditAuthorEntry {
  id: string;
  name: string;
  orcid: string;
  roles: Partial<Record<CreditRole, CreditDegree>>;
}

export function formatCreditProse(authors: CreditAuthorEntry[]): string {
  return authors
    .filter(a => a.name.trim().length > 0)
    .map(a => {
      const assigned = CREDIT_ROLES.filter(r => Boolean(a.roles[r])).map(r => `${r} (${a.roles[r]})`);
      if (assigned.length === 0) return "";
      const orcidSuffix = a.orcid.trim() ? ` [${a.orcid.trim()}]` : "";
      return `${a.name.trim()}${orcidSuffix}: ${assigned.join(", ")}.`;
    })
    .filter(Boolean)
    .join(" ");
}

export function formatCreditLaTeX(authors: CreditAuthorEntry[]): string {
  const esc = (s: string) => s.replace(/[&%$#_{}]/g, ch => `\\${ch}`);
  const lines = ["\\section*{Author Contributions (CRediT)}"];
  for (const a of authors) {
    if (!a.name.trim()) continue;
    const assigned = CREDIT_ROLES.filter(r => Boolean(a.roles[r])).map(r => `${r} (${a.roles[r]})`);
    if (assigned.length === 0) continue;
    lines.push(`\\textbf{${esc(a.name.trim())}:} ${esc(assigned.join(", "))}.\\\\`);
  }
  return lines.join("\n");
}

// MARK: - 4. Verbatim PDF Acronym & Term Glossary Extractor (Zero Fabrication)

export interface ExtractedTerm {
  acronym: string;
  expansion: string;
  firstPage: number;
  occurrences: number;
}

/**
 * Extracts verbatim `Full Expansion (ACRONYM)` definitions from real PDF page text
 * using Schwartz-Hearst (2003) right-to-left initial alignment so preceding sentence-start
 * words are cleanly trimmed and readers can jump directly to the definition page.
 */
export function extractAcronymGlossary(pageTexts: string[]): ExtractedTerm[] {
  const found = new Map<string, { expansion: string; firstPage: number }>();
  const defRe = /\b([A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z][A-Za-z0-9-]*){1,9})\s+\(([A-Z][A-Z0-9-]{1,9})\)/g;
  const stopWords = new Set(["of", "and", "for", "in", "the", "to", "with", "on", "by", "from", "at", "as", "or"]);

  const alignExpansion = (candidate: string, acronym: string): string | null => {
    const tokens = candidate.trim().split(/\s+/);
    const letters = acronym.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    if (letters.length < 2 || tokens.length < 2) return null;

    // Match acronym letters right-to-left against token initials (or internal chars for hyphenated/compound tokens)
    let tIdx = tokens.length - 1;
    let firstMatchedToken = -1;
    for (let lIdx = letters.length - 1; lIdx >= 0; lIdx--) {
      const ch = letters[lIdx]!;
      let matched = false;
      while (tIdx >= 0) {
        const tok = tokens[tIdx]!;
        const lowerTok = tok.toLowerCase();
        // Check initial letter (or letter after hyphen)
        const parts = tok.split("-").filter(Boolean);
        const matchesPart = parts.some(p => p[0]?.toUpperCase() === ch);
        if (matchesPart && (lIdx > 0 || !stopWords.has(lowerTok))) {
          firstMatchedToken = tIdx;
          tIdx -= 1;
          matched = true;
          break;
        }
        // Only skip short stop-words / modifiers inside the span, never jump across verbs like "while"
        if (lIdx < letters.length - 1 && (stopWords.has(lowerTok) || tok.length <= 4)) {
          tIdx -= 1;
          continue;
        }
        if (lIdx === letters.length - 1) {
          tIdx -= 1;
          continue;
        }
        break;
      }
      if (!matched) return null;
    }

    if (firstMatchedToken < 0) return null;
    const slice = tokens.slice(firstMatchedToken);
    if (slice.length < 2 || slice.length > letters.length + 3) return null;
    return slice.join(" ");
  };

  for (let pIdx = 0; pIdx < pageTexts.length; pIdx++) {
    const text = pageTexts[pIdx] ?? "";
    defRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = defRe.exec(text)) !== null) {
      const rawCandidate = m[1]!;
      const acronym = m[2]!.trim();
      if (found.has(acronym)) continue;
      const expansion = alignExpansion(rawCandidate, acronym);
      if (!expansion) continue;
      found.set(acronym, { expansion, firstPage: pIdx + 1 });
    }
  }

  const fullCorpus = pageTexts.join("\n");
  return [...found.entries()]
    .map(([acronym, info]) => {
      const countRe = new RegExp(`\\b${acronym.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")}\\b`, "g");
      const occurrences = (fullCorpus.match(countRe) ?? []).length;
      return { acronym, expansion: info.expansion, firstPage: info.firstPage, occurrences };
    })
    .sort((a, b) => a.firstPage - b.firstPage || a.acronym.localeCompare(b.acronym));
}

// MARK: - 5. GRIMMER Variance / SD Granularity Auditor (Anaya 2016; Allard 2018)

export interface GrimmerResult {
  passed: boolean;
  grimPassed: boolean;
  reason: string;
  nearestValidSd: number | null;
}

export function grimmerTest(
  mean: number,
  sd: number,
  n: number,
  meanDecimals = 2,
  sdDecimals = 2,
  sampleSd = true
): GrimmerResult {
  if (!Number.isFinite(mean) || !Number.isFinite(sd) || sd < 0 || !Number.isInteger(n) || n < 2) {
    return {
      passed: false,
      grimPassed: false,
      reason: "Invalid inputs: requires finite mean, sd >= 0, and integer n >= 2",
      nearestValidSd: null,
    };
  }
  const dm = Math.min(6, Math.max(0, Math.floor(meanDecimals)));
  const ds = Math.min(6, Math.max(0, Math.floor(sdDecimals)));
  const epsM = 0.5 * 10 ** -dm + 1e-12;
  const epsS = 0.5 * 10 ** -ds + 1e-12;
  const denom = sampleSd ? n - 1 : n;

  const sMin = Math.ceil((mean - epsM) * n);
  const sMax = Math.floor((mean + epsM) * n);
  if (sMin > sMax) {
    return {
      passed: false,
      grimPassed: false,
      reason: `GRIM failed: no integer sum yields mean ${mean.toFixed(dm)} for n = ${n}`,
      nearestValidSd: null,
    };
  }
  if (sMax - sMin > 500) {
    return {
      passed: true,
      grimPassed: true,
      reason: "Granularity non-constraining for large n/precision ratio",
      nearestValidSd: sd,
    };
  }

  const sdLo = Math.max(0, sd - epsS);
  const sdHi = sd + epsS;
  let bestNearest: number | null = null;
  let bestDist = Infinity;

  const isIntegerRealizable = (nVal: number, sumVal: number, sumSqVal: number): boolean => {
    if (nVal === 2) {
      const disc = 2 * sumSqVal - sumVal * sumVal;
      if (disc < 0) return false;
      const r = Math.round(Math.sqrt(disc));
      return r * r === disc && ((sumVal + r) % 2 === 0);
    }
    if (nVal === 3) {
      const meanInt = Math.round(sumVal / 3);
      const radius = Math.min(5000, Math.ceil(Math.sqrt(Math.max(0, sumSqVal - (sumVal * sumVal) / 3))) + 1);
      for (let x1 = meanInt - radius; x1 <= meanInt + radius; x1++) {
        const sRem = sumVal - x1;
        const qRem = sumSqVal - x1 * x1;
        const disc = 2 * qRem - sRem * sRem;
        if (disc < 0) continue;
        const r = Math.round(Math.sqrt(disc));
        if (r * r === disc && ((sRem + r) % 2 === 0)) return true;
      }
      return false;
    }
    return true;
  };

  for (let s = sMin; s <= sMax; s++) {
    const q = Math.floor(s / n);
    const r = s - n * q;
    const qMin = (n - r) * q * q + r * (q + 1) * (q + 1);
    const base = (s * s) / n;
    const qLo = Math.ceil(denom * sdLo * sdLo + base - 1e-9);
    const qHi = Math.floor(denom * sdHi * sdHi + base + 1e-9);
    const parity = ((s % 2) + 2) % 2;

    const start = Math.max(qLo, qMin);
    if (start <= qHi) {
      const firstValid = (((start % 2) + 2) % 2) === parity ? start : start + 1;
      for (let candQ = firstValid; candQ <= qHi; candQ += 2) {
        if (!isIntegerRealizable(n, s, candQ)) continue;
        const exactSd = Math.sqrt(Math.max(0, candQ - base) / denom);
        return {
          passed: true,
          grimPassed: true,
          reason: `Consistent (S = ${s}, Q = ${candQ}, exact SD = ${exactSd.toFixed(4)})`,
          nearestValidSd: exactSd,
        };
      }
    }

    const targetQ = Math.round(denom * sd * sd + base);
    for (let offset = -6; offset <= 6; offset++) {
      const candQ = Math.max(qMin, targetQ + offset);
      if ((((candQ % 2) + 2) % 2) !== parity) continue;
      if (!isIntegerRealizable(n, s, candQ)) continue;
      const candSd = Math.sqrt(Math.max(0, candQ - base) / denom);
      const dist = Math.abs(candSd - sd);
      if (dist < bestDist) {
        bestDist = dist;
        bestNearest = candSd;
      }
    }
  }

  return {
    passed: false,
    grimPassed: true,
    reason:
      bestNearest !== null
        ? `GRIMMER FAIL: SD ${sd.toFixed(ds)} impossible for integer mean ${mean.toFixed(dm)} (n = ${n}); nearest valid SD = ${bestNearest.toFixed(ds)}`
        : `GRIMMER FAIL: SD ${sd.toFixed(ds)} impossible for integer mean ${mean.toFixed(dm)} (n = ${n})`,
    nearestValidSd: bestNearest,
  };
}

// MARK: - 6. Double-Blind Peer-Review Anonymization Auditor

export interface BlindLeakFinding {
  line: number;
  category: string;
  matched: string;
  excerpt: string;
}

export function auditDoubleBlind(text: string, customDenyTerms: string[] = []): BlindLeakFinding[] {
  const leaks: BlindLeakFinding[] = [];
  const selfPhrases = [
    "in our previous work",
    "our previous paper",
    "our earlier work",
    "we previously showed",
    "we previously introduced",
    "our laboratory",
    "our lab ",
    "our institution",
    "funded by",
    "supported by grant",
    "grant no.",
    "grant #",
  ];
  const ackMarkers = [
    "\\section*{acknowledg",
    "\\section{acknowledg",
    "\\begin{acks}",
    "\\thanks{",
    "## acknowledg",
  ];
  const nonAnonHosts = ["github.com/", "gitlab.com/", "bitbucket.org/", "huggingface.co/"];
  const emailRe = /\b[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;
  const orcidRe = /\b\d{4}-\d{4}-\d{4}-\d{3}[\dX]\b/;
  const denyLower = customDenyTerms.map(t => t.trim().toLowerCase()).filter(t => t.length >= 2);

  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("%")) continue;
    const line = i + 1;
    const lower = raw.toLowerCase();
    const excerpt = trimmed.slice(0, 100);

    for (const phrase of selfPhrases) {
      if (lower.includes(phrase)) {
        leaks.push({ line, category: "Self-Identifying Phrase", matched: phrase, excerpt });
        break;
      }
    }
    for (const marker of ackMarkers) {
      if (lower.includes(marker)) {
        leaks.push({ line, category: "Acknowledgments / Funding", matched: marker, excerpt });
        break;
      }
    }
    if (!lower.includes("anonymous.4open.science")) {
      for (const host of nonAnonHosts) {
        if (lower.includes(host)) {
          leaks.push({ line, category: "Non-Anonymous Repository URL", matched: host, excerpt });
          break;
        }
      }
    }
    const emailHit = emailRe.exec(raw);
    if (emailHit) {
      leaks.push({ line, category: "Author Email Address", matched: emailHit[0], excerpt });
    }
    const orcidHit = orcidRe.exec(raw);
    if (orcidHit) {
      leaks.push({ line, category: "Author ORCID", matched: orcidHit[0], excerpt });
    }
    for (const deny of denyLower) {
      if (lower.includes(deny)) {
        leaks.push({ line, category: "Denied Author / Institution", matched: deny, excerpt });
      }
    }
  }
  return leaks;
}

// MARK: - 7. In-PDF Live Forensic Audit (Per-Page statcheck, Figure/Table Captions & Primary Artifacts)

export interface PdfStatFinding extends StatCheckFinding {
  page: number;
}

export interface PdfCaptionItem {
  kind: "Figure" | "Table";
  number: number;
  label: string;
  caption: string;
  page: number;
}

export interface PdfArtifactItem {
  kind: "DOI" | "arXiv" | "ClinicalTrial" | "Accession" | "Code/Data";
  value: string;
  page: number;
}

export interface PdfAuditReport {
  stats: PdfStatFinding[];
  captions: PdfCaptionItem[];
  artifacts: PdfArtifactItem[];
}

export function auditPdfPages(pages: Array<{ page: number; text: string }>): PdfAuditReport {
  const stats: PdfStatFinding[] = [];
  const captions: PdfCaptionItem[] = [];
  const seenCaptions = new Set<string>();
  const artifacts: PdfArtifactItem[] = [];
  const seenArtifacts = new Set<string>();

  const captionRe = /(?:^|[\r\n.]\s*)(Figure|Fig\.|Table)\s+(\d{1,3})\s*[:.]\s*([^\r\n]{8,140})/gi;
  const doiRe = /\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/g;
  const arxivRe = /\barXiv:\s*(\d{4}\.\d{4,5}(?:v\d+)?)\b/gi;
  const nctRe = /\b(NCT\d{8})\b/g;
  const accRe = /\b((?:GSE|GSM|SRR|SRP|PRJNA|ERR)\d{4,}|PDB\s+[0-9][A-Za-z0-9]{3})\b/g;
  const repoRe = /https?:\/\/(?:github\.com|gitlab\.com|zenodo\.org|osf\.io|huggingface\.co|anonymous\.4open\.science)\/[A-Za-z0-9._/-]{3,80}/gi;

  for (const p of pages) {
    const text = p.text ?? "";
    if (!text.trim()) continue;

    // 1. Per-page statcheck
    for (const f of runStatCheck(text)) {
      stats.push({ ...f, page: p.page });
    }

    // 2. Figure / Table caption jump index
    captionRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = captionRe.exec(text)) !== null) {
      const kind: "Figure" | "Table" = m[1]!.toLowerCase().startsWith("tab") ? "Table" : "Figure";
      const num = Number(m[2]);
      const key = `${kind}:${num}`;
      if (seenCaptions.has(key) || !Number.isInteger(num)) continue;
      seenCaptions.add(key);
      captions.push({
        kind,
        number: num,
        label: `${kind} ${num}`,
        caption: m[3]!.replace(/\s+/g, " ").trim().slice(0, 110),
        page: p.page,
      });
    }

    // 3. Verbatim scholarly identifiers & code/data repositories
    const addArtifact = (kind: PdfArtifactItem["kind"], raw: string) => {
      const cleaned = raw.replace(/[.,;)\]]+$/, "").trim();
      const key = `${kind}:${cleaned.toLowerCase()}`;
      if (!cleaned || seenArtifacts.has(key)) return;
      seenArtifacts.add(key);
      artifacts.push({ kind, value: cleaned, page: p.page });
    };

    for (const [re, kind] of [
      [repoRe, "Code/Data"],
      [nctRe, "ClinicalTrial"],
      [accRe, "Accession"],
      [arxivRe, "arXiv"],
      [doiRe, "DOI"],
    ] as Array<[RegExp, PdfArtifactItem["kind"]]>) {
      re.lastIndex = 0;
      while ((m = re.exec(text)) !== null) {
        addArtifact(kind, kind === "arXiv" ? `arXiv:${m[1]!}` : m[0]!);
      }
    }
  }

  captions.sort((a, b) => (a.kind === b.kind ? a.number - b.number : a.kind === "Figure" ? -1 : 1));
  return { stats, captions, artifacts };
}
