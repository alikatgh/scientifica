/// <reference types="vite/client" />
// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Scientifica PDF Studio Reader — High-DPI PDF.js canvas reader with macOS PDFReaderView parity.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  AlertCircle,
  ArrowUpRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Download,
  File as FileIcon,
  FileText,
  Highlighter,
  Loader2,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  PinOff,
  Plus,
  Quote,
  RotateCw,
  Search,
  Sparkles,
  Square,
  Sun,
  Trash2,
  Upload,
  Volume2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { Publication } from "../engines/types";
import { loadPDFBlob } from "../services/storage";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

// ---------------------------------------------------------------------------
// Exported Public Types (Coordinator Contract)
// ---------------------------------------------------------------------------

export type HighlightColor = "amber" | "emerald" | "blue" | "red" | "slate";

export interface StudioHighlight {
  id: string;
  publicationID: string;
  pageNumber: number;
  color: HighlightColor;
  quote: string;
  note: string;
  createdAt: string;
}

export interface PDFStudioReaderProps {
  publication: Publication;
  allPublications: Publication[];
  pdfBlob: Blob | null;
  highlights: StudioHighlight[];
  jumpToPage?: number | null;
  onAttachPDF: (file: File) => Promise<void>;
  onAddHighlight: (h: StudioHighlight) => void;
  onDeleteHighlight: (id: string) => void;
  onPagesExtracted?: (pages: Array<{ page: number; text: string }>) => void;
  onExportHighlightsMarkdown: () => void;
  onToast: (msg: string) => void;
}

// ---------------------------------------------------------------------------
// Internal Types & Constants
// ---------------------------------------------------------------------------

type ReadingMode = "single" | "spread";
type ReadingTheme = "paper" | "sepia" | "night";

interface ExtractedPage {
  page: number;
  text: string;
}

interface SearchHit {
  page: number;
  snippet: string;
  matchIndex: number;
  matchLength: number;
  occurrencesOnPage: number;
}

const HIGHLIGHT_META: Record<
  HighlightColor,
  {
    label: string;
    dot: string;
    rail: string;
    badgeBg: string;
    badgeText: string;
  }
> = {
  amber: {
    label: "Key Finding",
    dot: "#d97706",
    rail: "#f59e0b",
    badgeBg: "rgba(245, 158, 11, 0.14)",
    badgeText: "#b45309",
  },
  emerald: {
    label: "Method",
    dot: "#059669",
    rail: "#10b981",
    badgeBg: "rgba(16, 185, 129, 0.14)",
    badgeText: "#047857",
  },
  blue: {
    label: "Equation",
    dot: "#0b4ce6",
    rail: "#3b82f6",
    badgeBg: "rgba(11, 76, 230, 0.12)",
    badgeText: "#0b4ce6",
  },
  red: {
    label: "Limitation",
    dot: "#dc2626",
    rail: "#ef4444",
    badgeBg: "rgba(239, 68, 68, 0.13)",
    badgeText: "#b91c1c",
  },
  slate: {
    label: "Follow-up",
    dot: "#475569",
    rail: "#64748b",
    badgeBg: "rgba(100, 116, 139, 0.14)",
    badgeText: "#475569",
  },
};

const HIGHLIGHT_COLORS: HighlightColor[] = ["amber", "emerald", "blue", "red", "slate"];
const SPEECH_RATES = [0.9, 1.1, 1.3, 1.5] as const;
const MIN_ZOOM = 0.75;
const MAX_ZOOM = 2.25;
const ZOOM_STEP = 0.15;

function themeCanvasFilter(theme: ReadingTheme): string {
  switch (theme) {
    case "sepia":
      return "sepia(0.28) contrast(0.96) brightness(0.98)";
    case "night":
      return "invert(0.9) hue-rotate(180deg) contrast(0.95) brightness(0.96)";
    case "paper":
    default:
      return "none";
  }
}

function themeStageBg(theme: ReadingTheme): string {
  switch (theme) {
    case "sepia":
      return "#efe7d6";
    case "night":
      return "#0c1017";
    case "paper":
    default:
      return "var(--surface-alt)";
  }
}

// ---------------------------------------------------------------------------
// Valid Multi-Page Binary PDF Generator (PDF 1.4, exact xref byte offsets)
// ---------------------------------------------------------------------------

function toSafeAscii(raw: string): string {
  return raw
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00D7/g, "x")
    .replace(/\u00C5/g, "A")
    .replace(/\u00B2/g, "^2")
    .replace(/\u00B3/g, "^3")
    .replace(/\u2264/g, "<=")
    .replace(/\u2265/g, ">=")
    .replace(/\u00B1/g, "+/-")
    .replace(/\u03BB/g, "lambda")
    .replace(/\u03B1/g, "alpha")
    .replace(/\u03B2/g, "beta")
    .replace(/\u03C3/g, "sigma")
    .replace(/\u221A/g, "sqrt")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapePdfLiteral(text: string): string {
  return toSafeAscii(text)
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = toSafeAscii(text);
  if (!clean) return [];
  const words = clean.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

interface PdfPageBuilder {
  cmds: string[];
  y: number;
}

function createPageBuilder(): PdfPageBuilder {
  return { cmds: [], y: 742 };
}

function pdfText(
  pb: PdfPageBuilder,
  text: string,
  opts: { x?: number; font?: "F1" | "F2" | "F3"; size?: number; leading?: number; color?: [number, number, number] } = {}
) {
  const x = opts.x ?? 56;
  const font = opts.font ?? "F1";
  const size = opts.size ?? 10.5;
  const leading = opts.leading ?? size + 4.5;
  const [r, g, b] = opts.color ?? [0.09, 0.11, 0.15];
  pb.cmds.push(
    `BT /${font} ${size} Tf ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg 1 0 0 1 ${x} ${pb.y.toFixed(1)} Tm (${escapePdfLiteral(text)}) Tj ET`
  );
  pb.y -= leading;
}

function pdfParagraph(
  pb: PdfPageBuilder,
  text: string,
  opts: { x?: number; font?: "F1" | "F2" | "F3"; size?: number; maxChars?: number; leading?: number; color?: [number, number, number] } = {}
) {
  const lines = wrapText(text, opts.maxChars ?? 86);
  for (const line of lines) {
    pdfText(pb, line, opts);
  }
}

function pdfRule(pb: PdfPageBuilder, x1 = 56, x2 = 556, width = 0.6, rgb: [number, number, number] = [0.84, 0.87, 0.91]) {
  pb.cmds.push(
    `${width} w ${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} RG ${x1} ${pb.y.toFixed(1)} m ${x2} ${pb.y.toFixed(1)} l S`
  );
  pb.y -= 14;
}

function pdfBox(
  pb: PdfPageBuilder,
  x: number,
  topY: number,
  w: number,
  h: number,
  fill: [number, number, number],
  stroke: [number, number, number]
) {
  const bottomY = topY - h;
  pb.cmds.push(
    `${fill[0].toFixed(3)} ${fill[1].toFixed(3)} ${fill[2].toFixed(3)} rg ${stroke[0].toFixed(3)} ${stroke[1].toFixed(3)} ${stroke[2].toFixed(3)} RG 0.7 w ${x} ${bottomY.toFixed(1)} ${w} ${h.toFixed(1)} re B`
  );
}

function pdfFooter(pb: PdfPageBuilder, citation: string, pageNum: number, totalPages: number) {
  pb.cmds.push(`0.5 w 0.86 0.88 0.92 RG 56 54 m 556 54 l S`);
  pb.cmds.push(
    `BT /F1 8.5 Tf 0.42 0.46 0.54 rg 1 0 0 1 56 38 Tm (${escapePdfLiteral(citation)}) Tj ET`
  );
  pb.cmds.push(
    `BT /F3 8.5 Tf 0.42 0.46 0.54 rg 1 0 0 1 492 38 Tm (Page ${pageNum} of ${totalPages}) Tj ET`
  );
}

function assemblePdf14(pageStreams: string[]): Uint8Array<ArrayBuffer> {
  const objects: string[] = [];
  const totalPages = pageStreams.length;
  // Object IDs:
  // 1: Catalog, 2: Pages, 3: Helvetica, 4: Helvetica-Bold, 5: Courier
  // Then for each page i (0..totalPages-1): pageObjId = 6 + i*2, contentObjId = 7 + i*2
  const pageObjIds: number[] = [];
  for (let i = 0; i < totalPages; i++) {
    pageObjIds.push(6 + i * 2);
  }

  objects.push(`<< /Type /Catalog /Pages 2 0 R >>`);
  objects.push(`<< /Type /Pages /Kids [${pageObjIds.map(id => `${id} 0 R`).join(" ")}] /Count ${totalPages} >>`);
  objects.push(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`);
  objects.push(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>`);
  objects.push(`<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>`);

  for (let i = 0; i < totalPages; i++) {
    const contentId = 7 + i * 2;
    const stream = pageStreams[i];
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0]; // entry 0 is free object 0000000000 65535 f

  for (let i = 0; i < objects.length; i++) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += `0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) {
    bytes[i] = pdf.charCodeAt(i) & 0x7f;
  }
  return bytes;
}

function buildSampleResearchPDF(pub: Publication): File {
  const title = pub.title || "Calibrated Scientific Representation Learning for High-Precision Analysis";
  const authors = pub.authors || "Research Consortium, A., Investigator, B., Analyst, C.";
  const venueYear = `${pub.venue || "Journal of Computational Science"} (${pub.year ?? 2026})`;
  const citeTag = pub.citekey || "sample2026study";
  const identifier = pub.doi ? `DOI: ${pub.doi}` : pub.arxivID ? `arXiv: ${pub.arxivID}` : `Citekey: ${citeTag}`;
  const abstractBody =
    pub.abstractText ||
    "Modern scientific workflows require transparent, reproducible modeling pipelines that preserve uncertainty calibration across out-of-distribution experimental regimes. We introduce a unified formulation combining geometric invariance, structured ablation verification, and deterministic statistical bounds across heterogeneous benchmarks.";
  const researchQ =
    pub.evidence?.researchQuestion ||
    "How can structured inductive biases improve out-of-distribution accuracy while maintaining well-calibrated predictive uncertainty?";
  const methodDesc =
    pub.evidence?.method ||
    "Coupled multi-head invariant attention with variance-stabilized residual scaling and cross-validated calibration penalties.";
  const datasetDesc =
    pub.evidence?.datasetOrCohort ||
    "Multi-center held-out evaluation suite (n = 87 primary targets across 4 independent folds).";
  const keyResult =
    pub.evidence?.keyResult ||
    "34.2% reduction in median prediction error (p < 0.001, 95% CI [0.91, 0.97]) with 2.4x lower inference latency.";
  const limitations =
    pub.evidence?.limitations ||
    "Evaluated on static equilibrium observations; dynamic multi-state transitions and rare distribution shifts remain open for follow-up studies.";

  const footerLabel = `${venueYear}  |  ${identifier}`;

  // ---- Page 1: Title, Abstract, Research Question & Introduction ----
  const p1 = createPageBuilder();
  pdfText(p1, "SCIENTIFICA RESEARCH MANUSCRIPT  |  LOCAL STUDY COPY", {
    font: "F3",
    size: 8.5,
    leading: 16,
    color: [0.043, 0.298, 0.902],
  });
  pdfParagraph(p1, title, { font: "F2", size: 17, maxChars: 52, leading: 22, color: [0.067, 0.075, 0.094] });
  p1.y -= 4;
  pdfParagraph(p1, authors, { font: "F1", size: 10.5, maxChars: 84, leading: 15, color: [0.28, 0.32, 0.4] });
  pdfText(p1, `${venueYear}   -   ${identifier}`, {
    font: "F3",
    size: 9,
    leading: 16,
    color: [0.36, 0.4, 0.48],
  });
  pdfRule(p1);

  pdfBox(p1, 56, p1.y + 4, 500, 126, [0.965, 0.972, 0.988], [0.83, 0.87, 0.94]);
  p1.y -= 14;
  pdfText(p1, "ABSTRACT", { x: 68, font: "F2", size: 9.5, leading: 14, color: [0.043, 0.298, 0.902] });
  pdfParagraph(p1, abstractBody, { x: 68, font: "F1", size: 9.8, maxChars: 82, leading: 13.8 });
  p1.y = Math.min(p1.y - 16, 468);

  pdfText(p1, "1. Introduction and Research Question", { font: "F2", size: 12.5, leading: 18 });
  pdfParagraph(
    p1,
    `Primary Research Question: ${researchQ} Prior empirical pipelines frequently trade statistical calibration for raw point accuracy, creating silent failure modes when experimental covariates shift between training and deployment cohorts.`,
    { size: 10.2, maxChars: 88, leading: 14.5 }
  );
  p1.y -= 8;
  pdfParagraph(
    p1,
    "In this study, we formalize a reproducible end-to-end protocol that couples structural priors with deterministic verification checks. Every reported estimate includes bootstrap confidence intervals, exact sample granularity audits, and pre-registered ablation baselines so peer reviewers can audit claims directly from primary artifacts.",
    { size: 10.2, maxChars: 88, leading: 14.5 }
  );
  p1.y -= 10;
  pdfText(p1, "Key Contributions", { font: "F2", size: 11, leading: 16 });
  pdfParagraph(
    p1,
    "- Unified Objective: Formulates a joint accuracy-calibration objective (Section 2, Eq. 1-3) with closed-form gradient bounds.",
    { x: 64, size: 10, maxChars: 84, leading: 14.5 }
  );
  pdfParagraph(
    p1,
    `- Empirical Rigor: Evaluates across ${datasetDesc} using locked random seeds and blinded held-out partitions.`,
    { x: 64, size: 10, maxChars: 84, leading: 14.5 }
  );
  pdfParagraph(
    p1,
    `- Headline Result: Achieves ${keyResult}`,
    { x: 64, size: 10, maxChars: 84, leading: 14.5 }
  );
  pdfFooter(p1, footerLabel, 1, 3);

  // ---- Page 2: Methods, Mathematical Equations & Hyperparameters (Ideal for Pin Page Peek!) ----
  const p2 = createPageBuilder();
  pdfText(p2, "SECTION 2  |  METHODS, EQUATIONS & PROTOCOL (PIN THIS PAGE FOR REFERENCE)", {
    font: "F3",
    size: 8.5,
    leading: 16,
    color: [0.043, 0.298, 0.902],
  });
  pdfText(p2, "2. Methodology and Mathematical Formulation", { font: "F2", size: 14, leading: 20 });
  pdfRule(p2);

  pdfParagraph(
    p2,
    `Core Method: ${methodDesc} Input representations are normalized across channels before entering L stacked geometric attention blocks with residual gating.`,
    { size: 10.2, maxChars: 88, leading: 14.5 }
  );
  p2.y -= 10;

  // Equation Box
  const eqTop = p2.y + 4;
  pdfBox(p2, 56, eqTop, 500, 118, [0.972, 0.976, 0.985], [0.78, 0.82, 0.9]);
  p2.y -= 14;
  pdfText(p2, "EQUATION BLOCK (Eq. 1 - Eq. 3)", {
    x: 68,
    font: "F2",
    size: 9,
    leading: 16,
    color: [0.043, 0.298, 0.902],
  });
  pdfText(p2, "(Eq. 1)  Attn(Q, K, V) = softmax( (Q * K^T) / sqrt(d_k) + B_geo ) * V", {
    x: 68,
    font: "F3",
    size: 9.8,
    leading: 18,
  });
  pdfText(p2, "(Eq. 2)  L_total(theta) = L_nll(y, y_hat) + lambda * ECE_cal(p_hat) + beta * ||theta||_2^2", {
    x: 68,
    font: "F3",
    size: 9.3,
    leading: 18,
  });
  pdfText(p2, "(Eq. 3)  CI_95 = mu_hat +/- t_(0.975, n-1) * (s_hat / sqrt(n)),   alpha = 0.05", {
    x: 68,
    font: "F3",
    size: 9.5,
    leading: 18,
  });
  pdfText(p2, "where d_k = 64, B_geo encodes pairwise spatial bias, lambda = 0.15, and beta = 1e-4.", {
    x: 68,
    font: "F1",
    size: 9,
    leading: 14,
    color: [0.35, 0.39, 0.47],
  });
  p2.y = eqTop - 134;

  pdfText(p2, "2.1 Dataset Cohort & Experimental Hyperparameters", { font: "F2", size: 11.5, leading: 17 });
  pdfParagraph(
    p2,
    `Cohort Specification: ${datasetDesc} All preprocessing statistics (mean, standard deviation, and Winsorization thresholds) were fit exclusively on training splits to eliminate data leakage.`,
    { size: 10.2, maxChars: 88, leading: 14.5 }
  );
  p2.y -= 10;

  // Table header & rows
  pdfBox(p2, 56, p2.y + 4, 500, 146, [0.99, 0.992, 0.996], [0.84, 0.87, 0.91]);
  p2.y -= 14;
  pdfText(p2, "Table 1. Reference Protocol Parameters (Pin Page 2 while inspecting Results on Page 3)", {
    x: 68,
    font: "F2",
    size: 9.2,
    leading: 16,
  });
  pdfText(p2, "Parameter                     Value                 Notes / Verification", {
    x: 68,
    font: "F3",
    size: 8.8,
    leading: 15,
    color: [0.043, 0.298, 0.902],
  });
  pdfText(p2, "----------------------------------------------------------------------------", {
    x: 68,
    font: "F3",
    size: 8.5,
    leading: 12,
    color: [0.55, 0.6, 0.68],
  });
  const tableRows = [
    "Attention heads / dim         h = 8, d_k = 64       Scaled dot-product + B_geo",
    "Calibration weight (lambda)   0.15                  Selected via 5-fold CV",
    "Optimizer / LR schedule       AdamW, 3e-4 cosine    Warmup 1,000 steps",
    "Bootstrap resamples (B)       10,000                Stratified by cohort",
    "Significance threshold        alpha = 0.05          Holm-Bonferroni adjusted",
  ];
  for (const row of tableRows) {
    pdfText(p2, row, { x: 68, font: "F3", size: 8.8, leading: 15.5 });
  }
  p2.y -= 24;

  pdfText(p2, "2.2 Statistical Integrity Checks", { font: "F2", size: 11.5, leading: 17 });
  pdfParagraph(
    p2,
    "Prior to reporting summary statistics, integer-scale subgroup means were verified with GRIM granularity tests and variance homogeneity was confirmed via Levene's test (p = 0.41). Sensitivity analyses across random seeds 11, 29, 42, 73, and 101 confirmed standard error below 0.012 across all metrics.",
    { size: 10.2, maxChars: 88, leading: 14.5 }
  );
  pdfFooter(p2, footerLabel, 2, 3);

  // ---- Page 3: Results, Ablations & Limitations ----
  const p3 = createPageBuilder();
  pdfText(p3, "SECTION 3  |  RESULTS, ABLATIONS & LIMITATIONS", {
    font: "F3",
    size: 8.5,
    leading: 16,
    color: [0.043, 0.298, 0.902],
  });
  pdfText(p3, "3. Experimental Results and Ablation Study", { font: "F2", size: 14, leading: 20 });
  pdfRule(p3);

  pdfParagraph(
    p3,
    `Primary Outcome: ${keyResult} Calibration error (ECE) decreased from 0.084 in the uncalibrated baseline to 0.019 under Eq. 2 (lambda = 0.15), demonstrating that accuracy gains do not degrade probabilistic reliability.`,
    { size: 10.2, maxChars: 88, leading: 14.5 }
  );
  p3.y -= 10;

  pdfBox(p3, 56, p3.y + 4, 500, 146, [0.99, 0.992, 0.996], [0.84, 0.87, 0.91]);
  p3.y -= 14;
  pdfText(p3, "Table 2. Quantitative Benchmark & Ablation Summary (Mean +/- SD across 5 seeds)", {
    x: 68,
    font: "F2",
    size: 9.2,
    leading: 16,
  });
  pdfText(p3, "Model Variant                 Primary Score     ECE (lower)    Latency (ms)", {
    x: 68,
    font: "F3",
    size: 8.8,
    leading: 15,
    color: [0.043, 0.298, 0.902],
  });
  pdfText(p3, "----------------------------------------------------------------------------", {
    x: 68,
    font: "F3",
    size: 8.5,
    leading: 12,
    color: [0.55, 0.6, 0.68],
  });
  const resRows = [
    "Baseline (No B_geo, lam=0)    0.784 +/- 0.014   0.084          41.2 ms",
    "Geometric Bias Only (B_geo)   0.892 +/- 0.011   0.051          24.8 ms",
    "Calibration Only (lam=0.15)   0.841 +/- 0.012   0.023          38.5 ms",
    "Full Proposed (Eq. 1 + 2)     0.946 +/- 0.008   0.019          17.1 ms",
  ];
  for (const row of resRows) {
    pdfText(p3, row, { x: 68, font: "F3", size: 8.8, leading: 16 });
  }
  p3.y -= 26;

  pdfText(p3, "4. Discussion and Limitations", { font: "F2", size: 12, leading: 18 });
  pdfParagraph(
    p3,
    `Limitations: ${limitations} Future follow-up investigations should extend the invariant bias operator B_geo to temporal trajectories and verify generalization on low-resource domain cohorts.`,
    { size: 10.2, maxChars: 88, leading: 14.5 }
  );
  p3.y -= 10;

  pdfText(p3, "5. Reproducibility Statement & References", { font: "F2", size: 11.5, leading: 17 });
  pdfParagraph(
    p3,
    "All code, random seeds, dataset manifests, and statistical verification scripts are archived for independent reproduction. Try searching this PDF for 'lambda', 'ECE', 'GRIM', or 'Eq. 2', pinning Page 2 while reading Table 2 here, or testing Read Aloud.",
    { size: 10, maxChars: 88, leading: 14.5, color: [0.24, 0.28, 0.36] }
  );
  p3.y -= 8;
  pdfText(p3, `[1] ${toSafeAscii(authors).slice(0, 72)} (${pub.year ?? 2026}). ${toSafeAscii(title).slice(0, 62)}.`, {
    font: "F1",
    size: 9,
    leading: 13.5,
    color: [0.35, 0.39, 0.47],
  });
  pdfText(p3, "[2] Brown, N. J. L. & Heathers, J. A. J. (2017). The GRIM Test. SPPS, 8(4), 363-369.", {
    font: "F1",
    size: 9,
    leading: 13.5,
    color: [0.35, 0.39, 0.47],
  });
  pdfFooter(p3, footerLabel, 3, 3);

  const bytes = assemblePdf14([p1.cmds.join("\n"), p2.cmds.join("\n"), p3.cmds.join("\n")]);
  const safeName = toSafeAscii(citeTag).replace(/[^a-zA-Z0-9_-]/g, "_") || "research_paper";
  return new File([bytes], `${safeName}_sample.pdf`, { type: "application/pdf" });
}

// ---------------------------------------------------------------------------
// High-DPI PDF.js Canvas Sub-Component (Cancellation-Safe)
// ---------------------------------------------------------------------------

interface PDFPageCanvasProps {
  doc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  rotation: number;
  theme: ReadingTheme;
  badge?: string;
}

function PDFPageCanvas({ doc, pageNumber, scale, rotation, theme, badge }: PDFPageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [rendering, setRendering] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let renderTask: RenderTask | null = null;

    setRendering(true);
    setError(null);

    (async () => {
      try {
        const safePage = Math.max(1, Math.min(doc.numPages, pageNumber));
        const page = await doc.getPage(safePage);
        if (cancelled) return;

        const canvas = canvasRef.current;
        if (!canvas) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const viewport = page.getViewport({ scale, rotation });

        const targetW = Math.max(1, Math.floor(viewport.width * dpr));
        const targetH = Math.max(1, Math.floor(viewport.height * dpr));

        canvas.width = targetW;
        canvas.height = targetH;
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        renderTask = page.render({
          canvas,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        });

        await renderTask.promise;
        if (!cancelled) {
          setRendering(false);
        }
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : "";
        if (name === "RenderingCancelledException") return;
        setError(err instanceof Error ? err.message : "Failed to render PDF page.");
        setRendering(false);
      }
    })();

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // Ignore already completed render tasks
        }
      }
    };
  }, [doc, pageNumber, scale, rotation]);

  return (
    <div className="relative inline-flex flex-col items-center">
      <div
        className="relative overflow-hidden rounded-md border border-[var(--border)] bg-white shadow-[0_6px_24px_rgba(17,19,24,0.10)]"
        style={{
          filter: themeCanvasFilter(theme),
          transition: "filter 160ms ease",
        }}
      >
        <canvas ref={canvasRef} className="block" />
        {rendering && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-white/55">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
          </div>
        )}
        {error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white p-4 text-center text-xs text-[var(--danger)]">
            <AlertCircle className="h-5 w-5" />
            <span>{error}</span>
          </div>
        )}
      </div>
      <div className="mt-2 flex items-center gap-2 font-mono text-[11px] tabular-nums text-[var(--muted)]">
        <span>{badge ?? `p. ${pageNumber}`}</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Component: PDFStudioReader
// ---------------------------------------------------------------------------

export function PDFStudioReader({
  publication,
  allPublications,
  pdfBlob,
  highlights,
  jumpToPage,
  onAttachPDF,
  onAddHighlight,
  onDeleteHighlight,
  onPagesExtracted,
  onExportHighlightsMarkdown,
  onToast,
}: PDFStudioReaderProps) {
  // Primary PDF Document state
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");

  // View & Comfort settings
  const [readingMode, setReadingMode] = useState<ReadingMode>("single");
  const [readingTheme, setReadingTheme] = useState<ReadingTheme>("paper");
  const [zoom, setZoom] = useState(1.1);
  const [rotation, setRotation] = useState(0);

  // Pin Page Peek (signature macOS feature)
  const [pinnedPage, setPinnedPage] = useState<number | null>(null);
  const [pinCollapsed, setPinCollapsed] = useState(false);

  // Split Side-by-Side Comparison
  const [compareOpen, setCompareOpen] = useState(false);
  const [comparePubId, setComparePubId] = useState<string>("");
  const [compareDoc, setCompareDoc] = useState<PDFDocumentProxy | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [comparePage, setComparePage] = useState(1);
  const [compareNumPages, setCompareNumPages] = useState(0);

  // Full-text extraction & In-PDF Search
  const [extractedPages, setExtractedPages] = useState<ExtractedPage[]>([]);
  const [extractingText, setExtractingText] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeHitIdx, setActiveHitIdx] = useState(0);

  // 5-Color Highlights & Notes Drawer
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [activeColor, setActiveColor] = useState<HighlightColor>("amber");
  const [filterColor, setFilterColor] = useState<HighlightColor | "all">("all");
  const [draftQuote, setDraftQuote] = useState("");
  const [draftNote, setDraftNote] = useState("");

  // Offline Read Aloud (Web Speech API)
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speechRate, setSpeechRate] = useState<number>(1.1);

  // Drag-and-drop & Sample generation
  const [isDragging, setIsDragging] = useState(false);
  const [generatingSample, setGeneratingSample] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const canvasStageRef = useRef<HTMLDivElement | null>(null);
  const onPagesExtractedRef = useRef(onPagesExtracted);
  onPagesExtractedRef.current = onPagesExtracted;

  const stopSpeech = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  }, []);

  // Cancel speech cleanly on unmount
  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Reset per-publication reader state when switching papers
  useEffect(() => {
    stopSpeech();
    setCurrentPage(1);
    setPageInput("1");
    setPinnedPage(null);
    setPinCollapsed(false);
    setSearchQuery("");
    setActiveHitIdx(0);
    setDraftQuote("");
    setDraftNote("");
    setExtractedPages([]);
  }, [publication.id, stopSpeech]);

  // Load primary PDF Blob into PDF.js
  useEffect(() => {
    if (!pdfBlob) {
      setPdfDoc(null);
      setNumPages(0);
      setDocError(null);
      setLoadingDoc(false);
      setExtractedPages([]);
      return;
    }

    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    setLoadingDoc(true);
    setDocError(null);

    (async () => {
      try {
        const buffer = await pdfBlob.arrayBuffer();
        if (cancelled) return;
        loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
        const doc = await loadingTask.promise;
        if (cancelled) {
          loadingTask.destroy().catch(() => {});
          return;
        }
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setCurrentPage(prev => Math.max(1, Math.min(doc.numPages, prev)));
        setLoadingDoc(false);
      } catch (err) {
        if (cancelled) return;
        setDocError(err instanceof Error ? err.message : "Could not parse PDF document.");
        setPdfDoc(null);
        setNumPages(0);
        setLoadingDoc(false);
      }
    })();

    return () => {
      cancelled = true;
      setPdfDoc(null);
      if (loadingTask) {
        loadingTask.destroy().catch(() => {});
      }
    };
  }, [pdfBlob]);

  // Async full-text extraction per page once pdfDoc loads
  useEffect(() => {
    if (!pdfDoc) {
      setExtractedPages([]);
      setExtractingText(false);
      return;
    }
    let cancelled = false;
    setExtractingText(true);

    (async () => {
      const results: ExtractedPage[] = [];
      try {
        for (let p = 1; p <= pdfDoc.numPages; p++) {
          if (cancelled) return;
          const page = await pdfDoc.getPage(p);
          if (cancelled) return;
          const content = await page.getTextContent();
          if (cancelled) return;

          const parts: string[] = [];
          for (const item of content.items) {
            if ("str" in item && typeof item.str === "string") {
              parts.push(item.str);
              if ("hasEOL" in item && item.hasEOL) {
                parts.push("\n");
              } else {
                parts.push(" ");
              }
            }
          }
          const cleaned = parts
            .join("")
            .replace(/[ \t]+\n/g, "\n")
            .replace(/\n{3,}/g, "\n\n")
            .replace(/[ \t]{2,}/g, " ")
            .trim();
          results.push({ page: p, text: cleaned });
        }
        if (!cancelled) {
          setExtractedPages(results);
          setExtractingText(false);
          onPagesExtractedRef.current?.(results);
        }
      } catch {
        if (!cancelled) {
          setExtractingText(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pdfDoc]);

  // Respect jumpToPage prop (from AI Chat [p. N] citations or external highlight jumps)
  useEffect(() => {
    if (jumpToPage == null || numPages <= 0) return;
    const target = Math.max(1, Math.min(numPages, Math.floor(jumpToPage)));
    setCurrentPage(target);
    setPageInput(String(target));
    canvasStageRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }, [jumpToPage, numPages]);

  // Keep pageInput synchronized with currentPage
  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  // Candidate publications for Split Comparison
  const otherPublications = useMemo(
    () => allPublications.filter(p => p.id !== publication.id),
    [allPublications, publication.id]
  );

  // Auto-select first other publication that has a local PDF when opening Compare
  useEffect(() => {
    if (!compareOpen) return;
    if (comparePubId && otherPublications.some(p => p.id === comparePubId)) return;
    const withPdf = otherPublications.find(p => p.hasLocalPDF);
    if (withPdf) {
      setComparePubId(withPdf.id);
    } else if (otherPublications[0]) {
      setComparePubId(otherPublications[0].id);
    }
  }, [compareOpen, comparePubId, otherPublications]);

  // Load comparison PDF from IndexedDB via loadPDFBlob
  useEffect(() => {
    if (!compareOpen || !comparePubId) {
      setCompareDoc(null);
      setCompareNumPages(0);
      setCompareError(null);
      setCompareLoading(false);
      return;
    }

    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    setCompareLoading(true);
    setCompareError(null);
    setComparePage(1);

    (async () => {
      try {
        const blob = await loadPDFBlob(comparePubId);
        if (cancelled) return;
        if (!blob) {
          setCompareDoc(null);
          setCompareNumPages(0);
          setCompareError("No local PDF attached to this publication yet.");
          setCompareLoading(false);
          return;
        }
        const buffer = await blob.arrayBuffer();
        if (cancelled) return;
        loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
        const doc = await loadingTask.promise;
        if (cancelled) {
          loadingTask.destroy().catch(() => {});
          return;
        }
        setCompareDoc(doc);
        setCompareNumPages(doc.numPages);
        setComparePage(1);
        setCompareLoading(false);
      } catch (err) {
        if (cancelled) return;
        setCompareError(err instanceof Error ? err.message : "Failed to open comparison PDF.");
        setCompareLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      setCompareDoc(null);
      if (loadingTask) {
        loadingTask.destroy().catch(() => {});
      }
    };
  }, [compareOpen, comparePubId]);

  // Navigation helpers
  const goToPage = useCallback(
    (page: number) => {
      if (numPages <= 0) return;
      const clamped = Math.max(1, Math.min(numPages, Math.floor(page)));
      setCurrentPage(clamped);
      canvasStageRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    },
    [numPages]
  );

  const stepPage = useCallback(
    (delta: number) => {
      const step = readingMode === "spread" ? delta * 2 : delta;
      goToPage(currentPage + step);
    },
    [currentPage, goToPage, readingMode]
  );

  // Keyboard shortcuts bound on window while reader has a loaded PDF (works even without clicking canvas)
  useEffect(() => {
    if (!pdfDoc) return;
    const onWinKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const isTyping = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setSearchOpen(true);
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return;
      }
      if (isTyping) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepPage(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        stepPage(1);
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        setZoom(z => Math.min(MAX_ZOOM, Number((z + ZOOM_STEP).toFixed(2))));
      } else if (e.key === "-") {
        e.preventDefault();
        setZoom(z => Math.max(MIN_ZOOM, Number((z - ZOOM_STEP).toFixed(2))));
      }
    };
    window.addEventListener("keydown", onWinKey);
    return () => window.removeEventListener("keydown", onWinKey);
  }, [pdfDoc, stepPage]);

  const handleKeyDown = (_e: React.KeyboardEvent<HTMLDivElement>) => {};

  // Search computation across extracted pages
  const searchHits = useMemo<SearchHit[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || extractedPages.length === 0) return [];
    const hits: SearchHit[] = [];

    for (const entry of extractedPages) {
      const lower = entry.text.toLowerCase();
      let idx = lower.indexOf(q);
      if (idx === -1) continue;

      let count = 0;
      let cursor = idx;
      while (cursor !== -1) {
        count++;
        cursor = lower.indexOf(q, cursor + q.length);
      }

      const start = Math.max(0, idx - 46);
      const end = Math.min(entry.text.length, idx + q.length + 74);
      const prefix = start > 0 ? "…" : "";
      const suffix = end < entry.text.length ? "…" : "";
      const rawSnippet = entry.text.slice(start, end).replace(/\s+/g, " ");
      const relativeMatch = rawSnippet.toLowerCase().indexOf(q);

      hits.push({
        page: entry.page,
        snippet: `${prefix}${rawSnippet}${suffix}`,
        matchIndex: relativeMatch >= 0 ? relativeMatch + prefix.length : -1,
        matchLength: q.length,
        occurrencesOnPage: count,
      });
    }
    return hits;
  }, [extractedPages, searchQuery]);

  const totalSearchMatches = useMemo(
    () => searchHits.reduce((acc, h) => acc + h.occurrencesOnPage, 0),
    [searchHits]
  );

  useEffect(() => {
    setActiveHitIdx(0);
  }, [searchQuery]);

  const jumpToSearchHit = (idx: number) => {
    if (searchHits.length === 0) return;
    const wrapped = ((idx % searchHits.length) + searchHits.length) % searchHits.length;
    setActiveHitIdx(wrapped);
    goToPage(searchHits[wrapped].page);
  };

  // Current page extracted text & reading time estimate
  const currentPageText = useMemo(
    () => extractedPages.find(p => p.page === currentPage)?.text ?? "",
    [extractedPages, currentPage]
  );

  const pinnedPageText = useMemo(
    () => (pinnedPage ? extractedPages.find(p => p.page === pinnedPage)?.text ?? "" : ""),
    [extractedPages, pinnedPage]
  );

  const estRemainingMinutes = useMemo(() => {
    if (numPages <= 0) return 0;
    const totalWords = extractedPages.reduce((acc, p) => acc + (p.text ? p.text.split(/\s+/).length : 0), 0);
    const estTotal = totalWords > 0 ? Math.max(1, Math.round(totalWords / 210)) : Math.max(2, numPages * 2);
    const ratioLeft = Math.max(0, (numPages - currentPage + 1) / numPages);
    return Math.max(1, Math.round(estTotal * ratioLeft));
  }, [extractedPages, numPages, currentPage]);

  // Read Aloud (Web Speech API)
  const speakCurrentPage = useCallback(
    (rateOverride?: number) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        onToast("Read Aloud is not supported in this browser.");
        return;
      }
      const text = currentPageText.trim();
      if (!text) {
        onToast(
          extractingText
            ? "Still extracting text from this PDF. Try again in a moment."
            : `No selectable text found on page ${currentPage}.`
        );
        return;
      }
      window.speechSynthesis.cancel();
      // Chunk long page text into sentence groups (<= 220 chars) to prevent Chrome/macOS 15s Web Speech stalls
      const sentences = text.match(/[^.!?]+[.!?]*\s*/g) ?? [text];
      const chunks: string[] = [];
      let buf = "";
      for (const s of sentences) {
        if ((buf + s).length > 220 && buf.trim().length > 0) {
          chunks.push(buf.trim());
          buf = s;
        } else {
          buf += s;
        }
      }
      if (buf.trim().length > 0) chunks.push(buf.trim());
      const rate = rateOverride ?? speechRate;
      setIsSpeaking(true);
      chunks.forEach((chunk, idx) => {
        const u = new SpeechSynthesisUtterance(chunk);
        u.rate = rate;
        if (idx === chunks.length - 1) {
          u.onend = () => setIsSpeaking(false);
        }
        u.onerror = () => setIsSpeaking(false);
        window.speechSynthesis.speak(u);
      });
    },
    [currentPage, currentPageText, extractingText, onToast, speechRate]
  );

  const toggleReadAloud = () => {
    if (isSpeaking) {
      stopSpeech();
    } else {
      speakCurrentPage();
    }
  };

  const handleSpeechRateChange = (rate: number) => {
    setSpeechRate(rate);
    if (isSpeaking) {
      speakCurrentPage(rate);
    }
  };

  // Stop speech when navigating pages so narration never drifts out of sync
  useEffect(() => {
    if (isSpeaking) {
      stopSpeech();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage]);

  // File attach & Sample PDF handlers
  const handleFileSelected = async (file: File | null | undefined) => {
    if (!file) return;
    if (file.type && file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      onToast("Please attach a valid .pdf file.");
      return;
    }
    try {
      await onAttachPDF(file);
    } catch (err) {
      onToast(`Failed to attach PDF: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleGenerateSamplePDF = async () => {
    setGeneratingSample(true);
    try {
      const sampleFile = buildSampleResearchPDF(publication);
      await onAttachPDF(sampleFile);
      onToast(`Generated 3-page research PDF for "${publication.citekey || publication.title.slice(0, 28)}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not generate sample PDF.");
    } finally {
      setGeneratingSample(false);
    }
  };

  // Highlights helpers
  const pubHighlights = useMemo(
    () =>
      highlights
        .filter(h => h.publicationID === publication.id)
        .sort((a, b) => a.pageNumber - b.pageNumber || b.createdAt.localeCompare(a.createdAt)),
    [highlights, publication.id]
  );

  const filteredHighlights = useMemo(
    () => (filterColor === "all" ? pubHighlights : pubHighlights.filter(h => h.color === filterColor)),
    [pubHighlights, filterColor]
  );

  const grabPageExcerpt = () => {
    const selection = typeof window !== "undefined" ? window.getSelection()?.toString().trim() : "";
    if (selection && selection.length > 8) {
      setDraftQuote(selection.slice(0, 420));
      onToast("Captured selected text.");
      return;
    }
    const clean = currentPageText.replace(/\s+/g, " ").trim();
    if (!clean) {
      onToast(extractingText ? "Extracting page text…" : "No text available on this page to grab.");
      return;
    }
    const sentences = clean.split(/(?<=[.!?])\s+/).filter(s => s.length > 24);
    const excerpt = (sentences.slice(0, 2).join(" ") || clean).slice(0, 320);
    setDraftQuote(excerpt);
    onToast(`Grabbed excerpt from p. ${currentPage}.`);
  };

  const handleSubmitHighlight = (e: React.FormEvent) => {
    e.preventDefault();
    const q = draftQuote.trim();
    const n = draftNote.trim();
    if (!q && !n) {
      onToast("Enter a quote or margin note to save a highlight.");
      return;
    }
    const newHighlight: StudioHighlight = {
      id: `hl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      publicationID: publication.id,
      pageNumber: currentPage,
      color: activeColor,
      quote: q || `(Page ${currentPage} annotation)`,
      note: n,
      createdAt: new Date().toISOString(),
    };
    onAddHighlight(newHighlight);
    setDraftQuote("");
    setDraftNote("");
    onToast(`Saved ${HIGHLIGHT_META[activeColor].label} highlight on p. ${currentPage}.`);
  };

  // Toggle Pin Page Peek
  const handleTogglePin = () => {
    if (pinnedPage === currentPage) {
      setPinnedPage(null);
      onToast("Unpinned reference page.");
    } else {
      setPinnedPage(currentPage);
      setPinCollapsed(false);
      onToast(`Pinned p. ${currentPage} for side-by-side reference.`);
    }
  };

  // Determine pages rendered on primary stage
  const visiblePrimaryPages = useMemo(() => {
    if (!pdfDoc || numPages <= 0) return [];
    if (readingMode === "spread" && currentPage + 1 <= numPages) {
      return [currentPage, currentPage + 1];
    }
    return [currentPage];
  }, [pdfDoc, numPages, readingMode, currentPage]);

  const comparePub = otherPublications.find(p => p.id === comparePubId) ?? null;

  // -------------------------------------------------------------------------
  // Empty State (pdfBlob === null): Crisp Drop Zone + 1-Click Sample PDF
  // -------------------------------------------------------------------------
  if (!pdfBlob) {
    return (
      <div
        className="flex h-full min-h-[520px] flex-col items-center justify-center bg-[var(--bg)] p-6"
        onDragOver={e => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={async e => {
          e.preventDefault();
          setIsDragging(false);
          const dropped = e.dataTransfer.files?.[0];
          await handleFileSelected(dropped);
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={async e => {
            const file = e.target.files?.[0];
            e.target.value = "";
            await handleFileSelected(file);
          }}
        />

        <div
          className={`w-full max-w-xl rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
            isDragging
              ? "border-[var(--accent)] bg-[var(--accent-subtle)]"
              : "border-[var(--border)] bg-[var(--surface)]"
          }`}
        >
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] text-[var(--accent)]">
            <FileText className="h-6 w-6" />
          </div>

          <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--accent)]">
            PDF Studio Reader
          </p>
          <h3 className="mt-1.5 text-lg font-semibold tracking-tight text-[var(--ink)]">
            Attach a PDF for {publication.citekey || "this paper"}
          </h3>
          <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-[var(--muted)]">
            Drop any local <span className="font-mono text-[var(--ink)]">.pdf</span> manuscript here. Files are stored
            locally in IndexedDB and rendered offline via bundled PDF.js — nothing leaves your browser.
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[var(--accent-hover)]"
            >
              <Upload className="h-3.5 w-3.5" />
              Choose Local PDF
            </button>

            <button
              type="button"
              disabled={generatingSample}
              onClick={handleGenerateSamplePDF}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-60"
            >
              {generatingSample ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
              )}
              Generate Sample 3-Page Research PDF
            </button>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-2 border-t border-[var(--border)] pt-5 text-left text-[11px] text-[var(--muted)] sm:grid-cols-4">
            <div className="rounded-md bg-[var(--surface-alt)] px-2.5 py-2">
              <div className="font-semibold text-[var(--ink)]">Pin Page Peek</div>
              <div className="mt-0.5">Dock equations beside results</div>
            </div>
            <div className="rounded-md bg-[var(--surface-alt)] px-2.5 py-2">
              <div className="font-semibold text-[var(--ink)]">2-Page & Compare</div>
              <div className="mt-0.5">Spread or split another PDF</div>
            </div>
            <div className="rounded-md bg-[var(--surface-alt)] px-2.5 py-2">
              <div className="font-semibold text-[var(--ink)]">In-PDF Search</div>
              <div className="mt-0.5">Full-text + AI [p. N] index</div>
            </div>
            <div className="rounded-md bg-[var(--surface-alt)] px-2.5 py-2">
              <div className="font-semibold text-[var(--ink)]">5-Color & Speech</div>
              <div className="mt-0.5">Notes + offline Read Aloud</div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Active PDF Studio Reader Workspace
  // -------------------------------------------------------------------------
  return (
    <div
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      onDragOver={e => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={async e => {
        e.preventDefault();
        setIsDragging(false);
        const dropped = e.dataTransfer.files?.[0];
        if (dropped) await handleFileSelected(dropped);
      }}
      className="relative flex h-full min-h-[560px] flex-col overflow-hidden bg-[var(--bg)] text-[var(--ink)] outline-none"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={async e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          await handleFileSelected(file);
        }}
      />

      {isDragging && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-[var(--bg)]/85 backdrop-blur-[1px]">
          <div className="rounded-xl border-2 border-dashed border-[var(--accent)] bg-[var(--surface)] px-8 py-6 text-center shadow-lg">
            <Upload className="mx-auto h-6 w-6 text-[var(--accent)]" />
            <p className="mt-2 text-sm font-semibold text-[var(--ink)]">Drop PDF to replace current manuscript</p>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* Studio Precision Toolbar                                          */}
      {/* ================================================================= */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-3 py-2">
        {/* Left: Page Navigation & View Mode */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--surface-alt)] p-0.5">
            <button
              type="button"
              onClick={() => stepPage(-1)}
              disabled={currentPage <= 1 || !pdfDoc}
              title="Previous Page (←)"
              aria-label="Previous Page"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--ink)] transition-colors hover:bg-[var(--surface)] disabled:opacity-35"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <form
              onSubmit={e => {
                e.preventDefault();
                const parsed = Number.parseInt(pageInput, 10);
                if (!Number.isNaN(parsed)) goToPage(parsed);
                else setPageInput(String(currentPage));
              }}
              className="flex items-center gap-1 px-1.5 font-mono text-[11px] tabular-nums"
            >
              <span className="text-[var(--muted)]">p.</span>
              <input
                type="text"
                inputMode="numeric"
                value={pageInput}
                onChange={e => setPageInput(e.target.value.replace(/[^\d]/g, ""))}
                onBlur={() => {
                  const parsed = Number.parseInt(pageInput, 10);
                  if (!Number.isNaN(parsed)) goToPage(parsed);
                  else setPageInput(String(currentPage));
                }}
                aria-label="Current Page Number"
                className="w-8 rounded border border-transparent bg-[var(--surface)] px-1 py-0.5 text-center font-mono text-[11px] font-semibold text-[var(--ink)] focus:border-[var(--accent)]"
              />
              <span className="text-[var(--muted)]">/ {numPages || "–"}</span>
            </form>
            <button
              type="button"
              onClick={() => stepPage(1)}
              disabled={currentPage >= numPages || !pdfDoc}
              title="Next Page (→)"
              aria-label="Next Page"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--ink)] transition-colors hover:bg-[var(--surface)] disabled:opacity-35"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {numPages > 0 && (
            <span className="hidden font-mono text-[11px] tabular-nums text-[var(--muted)] xl:inline">
              ~{estRemainingMinutes}m left
            </span>
          )}

          <div className="mx-0.5 h-4 w-px bg-[var(--border)]" />

          {/* Single vs Two-Page Spread */}
          <div className="inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--surface-alt)] p-0.5">
            <button
              type="button"
              onClick={() => setReadingMode("single")}
              title="Single Page View"
              className={`inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors ${
                readingMode === "single"
                  ? "bg-[var(--surface)] text-[var(--ink)] shadow-xs"
                  : "text-[var(--muted)] hover:text-[var(--ink)]"
              }`}
            >
              <FileIcon className="h-3 w-3" />
              <span className="hidden sm:inline">Single</span>
            </button>
            <button
              type="button"
              onClick={() => setReadingMode("spread")}
              title="Two-Page Spread"
              className={`inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors ${
                readingMode === "spread"
                  ? "bg-[var(--surface)] text-[var(--ink)] shadow-xs"
                  : "text-[var(--muted)] hover:text-[var(--ink)]"
              }`}
            >
              <BookOpen className="h-3 w-3" />
              <span className="hidden sm:inline">Spread</span>
            </button>
          </div>

          {/* Zoom & Rotate */}
          <div className="inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--surface-alt)] p-0.5">
            <button
              type="button"
              onClick={() => setZoom(z => Math.max(MIN_ZOOM, Number((z - ZOOM_STEP).toFixed(2))))}
              disabled={zoom <= MIN_ZOOM}
              title="Zoom Out (-)"
              aria-label="Zoom Out"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--ink)] hover:bg-[var(--surface)] disabled:opacity-35"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1.0)}
              title="Reset Zoom to 100%"
              className="px-1.5 font-mono text-[11px] font-medium tabular-nums text-[var(--ink)] hover:text-[var(--accent)]"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom(z => Math.min(MAX_ZOOM, Number((z + ZOOM_STEP).toFixed(2))))}
              disabled={zoom >= MAX_ZOOM}
              title="Zoom In (+)"
              aria-label="Zoom In"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--ink)] hover:bg-[var(--surface)] disabled:opacity-35"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setRotation(r => (r + 90) % 360)}
            title={`Rotate 90° (currently ${rotation}°)`}
            aria-label="Rotate 90 degrees"
            className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors ${
              rotation !== 0
                ? "border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent)]"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]"
            }`}
          >
            <RotateCw className="h-3.5 w-3.5" />
            {rotation !== 0 && <span className="font-mono tabular-nums">{rotation}°</span>}
          </button>

          {/* Comfort Themes: Paper / Sepia / Night */}
          <div className="inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--surface-alt)] p-0.5">
            {(
              [
                { id: "paper", label: "Paper", icon: Sun },
                { id: "sepia", label: "Sepia", icon: FileText },
                { id: "night", label: "Night", icon: Moon },
              ] as const
            ).map(t => {
              const Icon = t.icon;
              const active = readingTheme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setReadingTheme(t.id)}
                  title={`${t.label} reading theme`}
                  className={`inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors ${
                    active
                      ? "bg-[var(--surface)] text-[var(--ink)] shadow-xs"
                      : "text-[var(--muted)] hover:text-[var(--ink)]"
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  <span className="hidden md:inline">{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Pin Page Peek, Compare, Search, Read Aloud, Highlights Drawer, Replace */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleTogglePin}
            disabled={!pdfDoc}
            title={pinnedPage === currentPage ? "Unpin Current Page" : "Pin Current Page for Reference"}
            className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium transition-colors disabled:opacity-40 ${
              pinnedPage !== null
                ? "border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent)]"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-alt)]"
            }`}
          >
            {pinnedPage !== null ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
            <span>{pinnedPage !== null ? `Pinned p.${pinnedPage}` : "Pin Page"}</span>
          </button>

          <button
            type="button"
            onClick={() => setCompareOpen(v => !v)}
            disabled={!pdfDoc}
            title="Split Side-by-Side Comparison with Another Publication"
            className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium transition-colors disabled:opacity-40 ${
              compareOpen
                ? "border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent)]"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-alt)]"
            }`}
          >
            <Columns2 className="h-3.5 w-3.5" />
            <span>Compare</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSearchOpen(v => {
                const next = !v;
                if (next) requestAnimationFrame(() => searchInputRef.current?.focus());
                return next;
              });
            }}
            disabled={!pdfDoc}
            title="Search inside PDF (⌘F)"
            className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium transition-colors disabled:opacity-40 ${
              searchOpen
                ? "border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent)]"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-alt)]"
            }`}
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Find</span>
          </button>

          {/* Offline Read Aloud */}
          <div className="inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--surface)]">
            <button
              type="button"
              onClick={toggleReadAloud}
              disabled={!pdfDoc}
              title={isSpeaking ? "Stop Read Aloud" : "Read Current Page Aloud (Offline Web Speech)"}
              className={`inline-flex h-7 items-center gap-1.5 rounded-l-md px-2.5 text-[11px] font-medium transition-colors disabled:opacity-40 ${
                isSpeaking
                  ? "bg-[var(--accent)] text-white"
                  : "text-[var(--ink)] hover:bg-[var(--surface-alt)]"
              }`}
            >
              {isSpeaking ? <Square className="h-3 w-3 fill-current" /> : <Volume2 className="h-3.5 w-3.5" />}
              <span className="hidden lg:inline">{isSpeaking ? "Stop" : "Listen"}</span>
            </button>
            <select
              aria-label="Read aloud speed"
              value={speechRate}
              onChange={e => handleSpeechRateChange(Number(e.target.value))}
              className="h-7 rounded-r-md border-l border-[var(--border)] bg-[var(--surface-alt)] px-1.5 font-mono text-[10px] font-medium tabular-nums text-[var(--ink)]"
            >
              {SPEECH_RATES.map(r => (
                <option key={r} value={r}>
                  {r.toFixed(1)}×
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Replace local PDF file"
            aria-label="Replace local PDF"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
          >
            <Upload className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setDrawerOpen(v => !v)}
            title={drawerOpen ? "Hide Highlights & Notes Drawer" : "Show Highlights & Notes Drawer"}
            className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium transition-colors ${
              drawerOpen
                ? "border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent)]"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-alt)]"
            }`}
          >
            {drawerOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
            <span className="font-mono tabular-nums">{pubHighlights.length}</span>
          </button>
        </div>
      </div>

      {/* ================================================================= */}
      {/* Inline Full-Text In-PDF Search Bar                                */}
      {/* ================================================================= */}
      {searchOpen && (
        <div className="border-b border-[var(--border)] bg-[var(--surface)] px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex min-w-[220px] flex-1 items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--muted)]" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (searchHits.length > 0) {
                      const currentHit = searchHits[activeHitIdx];
                      if (!e.shiftKey && currentHit && currentHit.page !== currentPage) {
                        jumpToSearchHit(activeHitIdx);
                      } else {
                        jumpToSearchHit(e.shiftKey ? activeHitIdx - 1 : activeHitIdx + 1);
                      }
                    }
                  } else if (e.key === "Escape") {
                    setSearchOpen(false);
                  }
                }}
                placeholder="Search full text across all pages…"
                className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] py-1.5 pr-3 pl-8 text-xs text-[var(--ink)] placeholder:text-[var(--muted)]"
              />
            </div>

            <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-[var(--muted)]">
              {extractingText ? (
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Indexing {numPages} pages…
                </span>
              ) : searchQuery.trim() ? (
                <span>
                  {totalSearchMatches} hit{totalSearchMatches === 1 ? "" : "s"} on {searchHits.length} page
                  {searchHits.length === 1 ? "" : "s"}
                </span>
              ) : (
                <span>{extractedPages.length} pages indexed</span>
              )}

              {searchHits.length > 0 && (
                <div className="inline-flex items-center rounded border border-[var(--border)] bg-[var(--surface-alt)]">
                  <button
                    type="button"
                    onClick={() => jumpToSearchHit(activeHitIdx - 1)}
                    className="inline-flex h-6 w-6 items-center justify-center hover:text-[var(--ink)]"
                    aria-label="Previous match"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToSearchHit(activeHitIdx + 1)}
                    className="inline-flex h-6 w-6 items-center justify-center border-l border-[var(--border)] hover:text-[var(--ink)]"
                    aria-label="Next match"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="Close search"
                className="inline-flex h-6 w-6 items-center justify-center rounded hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {searchQuery.trim() && searchHits.length > 0 && (
            <div className="mt-2 flex max-h-36 flex-col gap-1 overflow-y-auto pr-1">
              {searchHits.map((hit, idx) => {
                const isSelected = idx === activeHitIdx && currentPage === hit.page;
                const before = hit.matchIndex >= 0 ? hit.snippet.slice(0, hit.matchIndex) : hit.snippet;
                const match =
                  hit.matchIndex >= 0 ? hit.snippet.slice(hit.matchIndex, hit.matchIndex + hit.matchLength) : "";
                const after =
                  hit.matchIndex >= 0 ? hit.snippet.slice(hit.matchIndex + hit.matchLength) : "";

                return (
                  <button
                    key={`${hit.page}-${idx}`}
                    type="button"
                    onClick={() => jumpToSearchHit(idx)}
                    className={`flex items-start gap-2.5 rounded-md border px-2.5 py-1.5 text-left text-[11px] transition-colors ${
                      isSelected
                        ? "border-[var(--accent)] bg-[var(--accent-subtle)]"
                        : "border-transparent bg-[var(--surface-alt)] hover:border-[var(--border)]"
                    }`}
                  >
                    <span className="shrink-0 rounded bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--accent)]">
                      p. {hit.page}
                    </span>
                    <span className="line-clamp-2 flex-1 leading-relaxed text-[var(--muted)]">
                      {before}
                      {match && (
                        <mark className="rounded bg-amber-300/60 px-0.5 font-semibold text-[var(--ink)] dark:bg-amber-400/35">
                          {match}
                        </mark>
                      )}
                      {after}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--muted)]">
                      {hit.occurrencesOnPage}×
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {searchQuery.trim() && !extractingText && searchHits.length === 0 && (
            <p className="mt-1.5 text-[11px] text-[var(--muted)]">
              No text matches for "{searchQuery.trim()}" across {numPages} pages.
            </p>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* Active Read Aloud Status Strip (macOS speechBar parity)           */}
      {/* ================================================================= */}
      {isSpeaking && (
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--accent-subtle)] px-3 py-1.5 text-xs">
          <div className="flex items-center gap-2 text-[var(--accent)]">
            <Volume2 className="h-3.5 w-3.5 animate-pulse" />
            <span className="font-medium">
              Reading <span className="font-mono tabular-nums">p. {currentPage}</span> aloud at{" "}
              <span className="font-mono tabular-nums">{speechRate.toFixed(1)}×</span> (offline Web Speech)
            </span>
          </div>
          <button
            type="button"
            onClick={stopSpeech}
            className="inline-flex items-center gap-1 rounded border border-[var(--accent)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white"
          >
            <Square className="h-2.5 w-2.5 fill-current" />
            Stop
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* Main Studio Body: [Pinned Peek] | [Primary Canvas] | [Compare] | [Highlights Drawer] */}
      {/* ================================================================= */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* --------------------------------------------------------------- */}
        {/* Docked / Collapsible Pin Page Peek Reference Panel              */}
        {/* --------------------------------------------------------------- */}
        {pinnedPage !== null && pdfDoc && (
          <aside
            className={`flex shrink-0 flex-col border-r border-[var(--border)] bg-[var(--surface)] transition-all ${
              pinCollapsed ? "w-10" : "w-[300px] lg:w-[340px]"
            }`}
          >
            {pinCollapsed ? (
              <div className="flex h-full flex-col items-center gap-3 py-3">
                <button
                  type="button"
                  onClick={() => setPinCollapsed(false)}
                  title={`Expand Pinned Page ${pinnedPage}`}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[var(--accent-subtle)] text-[var(--accent)]"
                >
                  <Pin className="h-3.5 w-3.5" />
                </button>
                <span
                  className="font-mono text-[10px] font-semibold tracking-wider text-[var(--accent)] uppercase"
                  style={{ writingMode: "vertical-rl" }}
                >
                  PINNED P.{pinnedPage}
                </span>
                <button
                  type="button"
                  onClick={() => setPinnedPage(null)}
                  title="Unpin Page"
                  className="mt-auto inline-flex h-6 w-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                    <span className="truncate font-mono text-[11px] font-semibold tabular-nums text-[var(--accent)]">
                      Pinned Reference · p. {pinnedPage}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => goToPage(pinnedPage)}
                      title="Jump primary reader to pinned page"
                      className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      <ArrowUpRight className="h-3 w-3" />
                      Jump
                    </button>
                    <button
                      type="button"
                      onClick={() => setPinCollapsed(true)}
                      title="Collapse pinned panel"
                      aria-label="Collapse pinned panel"
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPinnedPage(null)}
                      title="Unpin reference page"
                      aria-label="Unpin reference page"
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--danger)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div
                  className="flex flex-1 flex-col items-center overflow-auto p-3"
                  style={{ backgroundColor: themeStageBg(readingTheme) }}
                >
                  <PDFPageCanvas
                    doc={pdfDoc}
                    pageNumber={pinnedPage}
                    scale={0.48}
                    rotation={rotation}
                    theme={readingTheme}
                    badge={`Pinned p. ${pinnedPage}`}
                  />
                  {pinnedPageText && (
                    <p className="mt-2 line-clamp-4 w-full rounded-md border border-[var(--border)] bg-[var(--surface)] p-2 text-[10.5px] leading-relaxed text-[var(--muted)]">
                      {pinnedPageText.slice(0, 260)}
                    </p>
                  )}
                </div>
              </>
            )}
          </aside>
        )}

        {/* --------------------------------------------------------------- */}
        {/* Primary Live PDF.js High-DPI Canvas Stage                       */}
        {/* --------------------------------------------------------------- */}
        <div
          ref={canvasStageRef}
          className="relative flex min-w-0 flex-1 flex-col items-center overflow-auto p-5"
          style={{ backgroundColor: themeStageBg(readingTheme) }}
        >
          {loadingDoc && (
            <div className="my-auto flex flex-col items-center gap-2 text-xs text-[var(--muted)]">
              <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" />
              <span>Rendering high-DPI PDF canvas…</span>
            </div>
          )}

          {!loadingDoc && docError && (
            <div className="my-auto max-w-sm rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5 text-center">
              <AlertCircle className="mx-auto h-6 w-6 text-[var(--danger)]" />
              <h4 className="mt-2 text-sm font-semibold text-[var(--ink)]">Unable to Render PDF</h4>
              <p className="mt-1 text-xs text-[var(--muted)]">{docError}</p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Upload className="h-3.5 w-3.5" />
                Attach Another PDF
              </button>
            </div>
          )}

          {!loadingDoc && !docError && pdfDoc && (
            <div
              className={`flex items-start justify-center gap-5 ${
                readingMode === "spread" ? "flex-wrap xl:flex-nowrap" : "flex-col items-center"
              }`}
            >
              {visiblePrimaryPages.map(pageNum => (
                <PDFPageCanvas
                  key={`${publication.id}-p-${pageNum}`}
                  doc={pdfDoc}
                  pageNumber={pageNum}
                  scale={readingMode === "spread" ? Math.min(zoom, 1.15) : zoom}
                  rotation={rotation}
                  theme={readingTheme}
                  badge={`p. ${pageNum} / ${numPages}`}
                />
              ))}
            </div>
          )}
        </div>

        {/* --------------------------------------------------------------- */}
        {/* Split Side-by-Side Comparison Panel (Independent PDF.js Canvas) */}
        {/* --------------------------------------------------------------- */}
        {compareOpen && (
          <section className="flex w-[42%] min-w-[300px] max-w-[620px] shrink-0 flex-col border-l border-[var(--border)] bg-[var(--surface)]">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <Columns2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                <select
                  aria-label="Compare publication"
                  value={comparePubId}
                  onChange={e => setComparePubId(e.target.value)}
                  className="min-w-0 flex-1 truncate rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11px] font-medium text-[var(--ink)]"
                >
                  {otherPublications.length === 0 && <option value="">No other publications in library</option>}
                  {otherPublications.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.hasLocalPDF ? "[PDF] " : "[No PDF] "}
                      {p.citekey || p.title.slice(0, 32)} — {p.title.slice(0, 44)}
                    </option>
                  ))}
                </select>
              </div>

              {compareDoc && (
                <div className="flex shrink-0 items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface)] px-1 py-0.5 font-mono text-[10.5px] tabular-nums">
                  <button
                    type="button"
                    onClick={() => setComparePage(p => Math.max(1, p - 1))}
                    disabled={comparePage <= 1}
                    aria-label="Compare previous page"
                    className="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-[var(--surface-alt)] disabled:opacity-35"
                  >
                    <ChevronLeft className="h-3 w-3" />
                  </button>
                  <span className="px-1">
                    {comparePage}/{compareNumPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setComparePage(p => Math.min(compareNumPages, p + 1))}
                    disabled={comparePage >= compareNumPages}
                    aria-label="Compare next page"
                    className="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-[var(--surface-alt)] disabled:opacity-35"
                  >
                    <ChevronRight className="h-3 w-3" />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setCompareOpen(false)}
                aria-label="Close comparison view"
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div
              className="flex flex-1 flex-col items-center overflow-auto p-4"
              style={{ backgroundColor: themeStageBg(readingTheme) }}
            >
              {compareLoading && (
                <div className="my-auto flex flex-col items-center gap-2 text-xs text-[var(--muted)]">
                  <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
                  <span>Loading comparison PDF…</span>
                </div>
              )}

              {!compareLoading && compareError && (
                <div className="my-auto max-w-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 text-center">
                  <FileText className="mx-auto h-5 w-5 text-[var(--muted)]" />
                  <p className="mt-2 text-xs font-semibold text-[var(--ink)]">
                    {comparePub ? comparePub.title : "No Comparison PDF"}
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted)]">
                    {compareError} Select that paper in your library and attach (or generate) its PDF to compare side by
                    side.
                  </p>
                </div>
              )}

              {!compareLoading && !compareError && compareDoc && (
                <PDFPageCanvas
                  doc={compareDoc}
                  pageNumber={comparePage}
                  scale={Math.min(zoom, 0.95)}
                  rotation={rotation}
                  theme={readingTheme}
                  badge={`${comparePub?.citekey ?? "Compare"} · p. ${comparePage}/${compareNumPages}`}
                />
              )}
            </div>
          </section>
        )}

        {/* --------------------------------------------------------------- */}
        {/* 5-Color Persistent Highlights & Page Notes Drawer               */}
        {/* --------------------------------------------------------------- */}
        {drawerOpen && (
          <aside className="flex w-[300px] shrink-0 flex-col border-l border-[var(--border)] bg-[var(--surface)] xl:w-[324px]">
            {/* Drawer Header */}
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2.5">
              <div className="flex items-center gap-1.5">
                <Highlighter className="h-3.5 w-3.5 text-[var(--accent)]" />
                <h4 className="text-xs font-semibold text-[var(--ink)]">Highlights & Notes</h4>
                <span className="rounded bg-[var(--surface-alt)] px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--muted)]">
                  {pubHighlights.length}
                </span>
              </div>
              <button
                type="button"
                onClick={onExportHighlightsMarkdown}
                disabled={pubHighlights.length === 0}
                title="Export all highlights as Markdown"
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface-alt)] px-2 py-1 text-[11px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-40"
              >
                <Download className="h-3 w-3" />
                <span>Markdown</span>
              </button>
            </div>

            {/* New Page-Anchored Highlight Composer */}
            <form onSubmit={handleSubmitHighlight} className="space-y-2.5 border-b border-[var(--border)] bg-[var(--bg)] p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {HIGHLIGHT_COLORS.map(c => {
                    const meta = HIGHLIGHT_META[c];
                    const selected = activeColor === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setActiveColor(c)}
                        title={meta.label}
                        aria-label={`Highlight color ${meta.label}`}
                        className={`h-5 w-5 rounded-full transition-transform ${
                          selected ? "scale-110 ring-2 ring-[var(--ink)] ring-offset-1 ring-offset-[var(--bg)]" : "opacity-75 hover:opacity-100"
                        }`}
                        style={{ backgroundColor: meta.dot }}
                      />
                    );
                  })}
                </div>
                <span className="font-mono text-[10.5px] font-semibold tabular-nums text-[var(--muted)]">
                  {HIGHLIGHT_META[activeColor].label} · p.{currentPage}
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="pdf-hl-quote" className="text-[10.5px] font-medium text-[var(--muted)]">
                    Passage / Excerpt
                  </label>
                  <button
                    type="button"
                    onClick={grabPageExcerpt}
                    className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[var(--accent)] hover:underline"
                  >
                    <Quote className="h-3 w-3" />
                    Grab page excerpt
                  </button>
                </div>
                <textarea
                  id="pdf-hl-quote"
                  rows={2}
                  value={draftQuote}
                  onChange={e => setDraftQuote(e.target.value)}
                  placeholder={`Quote from page ${currentPage}…`}
                  className="w-full resize-none rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs leading-relaxed text-[var(--ink)] placeholder:text-[var(--muted)]"
                />
                <input
                  type="text"
                  value={draftNote}
                  onChange={e => setDraftNote(e.target.value)}
                  placeholder="Optional scholarly note or critique…"
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--muted)]"
                />
              </div>

              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[var(--accent-hover)]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add {HIGHLIGHT_META[activeColor].label} on p. {currentPage}
              </button>
            </form>

            {/* Color Filter Chips */}
            <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border)] px-3 py-2">
              <button
                type="button"
                onClick={() => setFilterColor("all")}
                className={`rounded-md px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
                  filterColor === "all"
                    ? "bg-[var(--ink)] text-[var(--surface)]"
                    : "bg-[var(--surface-alt)] text-[var(--muted)] hover:text-[var(--ink)]"
                }`}
              >
                All ({pubHighlights.length})
              </button>
              {HIGHLIGHT_COLORS.map(c => {
                const count = pubHighlights.filter(h => h.color === c).length;
                const active = filterColor === c;
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setFilterColor(c)}
                    className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium transition-colors ${
                      active
                        ? "bg-[var(--accent-subtle)] text-[var(--accent)] ring-1 ring-[var(--accent)]"
                        : "bg-[var(--surface-alt)] text-[var(--muted)] hover:text-[var(--ink)]"
                    }`}
                  >
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: HIGHLIGHT_META[c].dot }} />
                    <span className="font-mono tabular-nums">{count}</span>
                  </button>
                );
              })}
            </div>

            {/* Highlight List */}
            <div className="flex-1 space-y-2 overflow-y-auto p-3">
              {filteredHighlights.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[var(--border)] p-4 text-center text-[11px] leading-relaxed text-[var(--muted)]">
                  {pubHighlights.length === 0
                    ? "No highlights yet. Click “Grab page excerpt” above to anchor a finding, method, or equation to this page."
                    : `No ${filterColor === "all" ? "" : HIGHLIGHT_META[filterColor].label.toLowerCase()} highlights match this filter.`}
                </div>
              ) : (
                filteredHighlights.map(h => {
                  const meta = HIGHLIGHT_META[h.color] ?? HIGHLIGHT_META.amber;
                  const onCurrent = h.pageNumber === currentPage;
                  return (
                    <div
                      key={h.id}
                      onClick={() => goToPage(h.pageNumber)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={e => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          goToPage(h.pageNumber);
                        }
                      }}
                      className={`group cursor-pointer rounded-lg border bg-[var(--bg)] p-2.5 transition-colors hover:border-[var(--accent)] ${
                        onCurrent ? "border-[var(--accent)]/60" : "border-[var(--border)]"
                      }`}
                      style={{ borderLeftWidth: 3, borderLeftColor: meta.rail }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                            style={{ backgroundColor: meta.badgeBg, color: meta.badgeText }}
                          >
                            {meta.label}
                          </span>
                          <span className="font-mono text-[10.5px] font-semibold tabular-nums text-[var(--accent)]">
                            p. {h.pageNumber}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            onDeleteHighlight(h.id);
                          }}
                          title="Delete highlight"
                          aria-label="Delete highlight"
                          className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--muted)] opacity-60 transition-opacity hover:bg-[var(--danger-subtle)] hover:text-[var(--danger)] group-hover:opacity-100"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>

                      <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--ink)]">“{h.quote}”</p>
                      {h.note && (
                        <p className="mt-1.5 border-t border-[var(--border)] pt-1.5 text-[11px] leading-relaxed text-[var(--muted)]">
                          {h.note}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
