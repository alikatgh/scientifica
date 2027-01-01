// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Acrobat Pro + Scientific PDF Pro normalized (0..1) canonical on-page annotations,
// stamps, redactions, signatures, scale-bar measurements, bookmarks & reader state persistence.

export type MarkupColor = "amber" | "emerald" | "blue" | "red" | "slate";

export type MarkupTool =
  | "select"
  | "hand"
  | "areaHighlight"
  | "ink"
  | "line"
  | "arrow"
  | "rect"
  | "ellipse"
  | "note"
  | "text"
  | "stamp"
  | "redact"
  | "sign"
  | "measure"
  | "snip"
  | "tableExtract"
  | "eraser";

export type StampPreset =
  | "DRAFT"
  | "CONFIDENTIAL"
  | "APPROVED"
  | "REVISED"
  | "PREPRINT"
  | "PEER REVIEW"
  | "ACCEPTED"
  | "MAJOR REVISION";

export interface NormRect {
  x: number; // 0..1 canonical unrotated from left
  y: number; // 0..1 canonical unrotated from top
  w: number; // 0..1 width
  h: number; // 0..1 height
}

export interface NormPoint {
  x: number; // 0..1 canonical unrotated from left
  y: number; // 0..1 canonical unrotated from top
}

export type AnnotationStatus = "open" | "resolved" | "accepted" | "rejected";

interface BaseAnnotation {
  id: string;
  page: number;
  color: MarkupColor;
  author?: string;
  status?: AnnotationStatus;
  severity?: "major" | "minor" | "typo" | "question";
  createdAt: string;
}

export type PageAnnotation =
  | (BaseAnnotation & {
      kind: "highlight" | "underline" | "squiggly" | "strikethrough";
      rects: NormRect[];
      quote: string;
      note?: string;
    })
  | (BaseAnnotation & {
      kind: "areaHighlight";
      rect: NormRect;
      note?: string;
    })
  | (BaseAnnotation & {
      kind: "ink";
      points: NormPoint[];
      strokeWidth: number;
    })
  | (BaseAnnotation & {
      kind: "line" | "arrow";
      start: NormPoint;
      end: NormPoint;
      strokeWidth: number;
    })
  | (BaseAnnotation & {
      kind: "rect" | "ellipse";
      rect: NormRect;
      strokeWidth: number;
    })
  | (BaseAnnotation & {
      kind: "note";
      x: number;
      y: number;
      text: string;
    })
  | (BaseAnnotation & {
      kind: "text";
      x: number;
      y: number;
      text: string;
      fontSize: number;
    })
  | (BaseAnnotation & {
      kind: "stamp";
      rect: NormRect;
      label: string;
      sublabel?: string;
    })
  | (BaseAnnotation & {
      kind: "redaction";
      rect: NormRect;
      overlayText?: string;
    })
  | (BaseAnnotation & {
      kind: "signature";
      rect: NormRect;
      dataUrl: string;
      signerName?: string;
    })
  | (BaseAnnotation & {
      kind: "measure";
      start: NormPoint;
      end: NormPoint;
      label: string;
      value: number;
      unit: string;
      isCalibration?: boolean;
    });

export interface PdfBookmark {
  id: string;
  page: number;
  label: string;
  createdAt: string;
}

export interface SavedSignature {
  id: string;
  name: string;
  dataUrl: string;
  createdAt: string;
}

export interface ScaleCalibration {
  /** Physical units per PDF point (72 pt = 1 in) */
  unitsPerPt: number;
  unit: string;
  referenceLabel: string;
}

export interface ReaderViewState {
  page: number;
  zoom: number;
  scrollMode: "vertical" | "page" | "horizontal" | "wrapped";
  spreadMode: "none" | "odd" | "even";
  readingTheme: "paper" | "sepia" | "night";
}

export const STAMP_PRESETS: StampPreset[] = [
  "DRAFT",
  "CONFIDENTIAL",
  "APPROVED",
  "REVISED",
  "PREPRINT",
  "PEER REVIEW",
  "ACCEPTED",
  "MAJOR REVISION",
];

export const MARKUP_COLORS: Record<
  MarkupColor,
  { label: string; hex: string; fillRgba: string; rgb: [number, number, number] }
> = {
  amber: {
    label: "Key Finding",
    hex: "#d97706",
    fillRgba: "rgba(245, 158, 11, 0.34)",
    rgb: [0.96, 0.62, 0.04],
  },
  emerald: {
    label: "Method",
    hex: "#059669",
    fillRgba: "rgba(16, 185, 129, 0.30)",
    rgb: [0.06, 0.72, 0.51],
  },
  blue: {
    label: "Equation",
    hex: "#1c447c",
    fillRgba: "rgba(28, 68, 124, 0.26)",
    rgb: [0.11, 0.27, 0.49],
  },
  red: {
    label: "Critique",
    hex: "#b91c1c",
    fillRgba: "rgba(220, 38, 38, 0.26)",
    rgb: [0.86, 0.15, 0.15],
  },
  slate: {
    label: "Follow-up",
    hex: "#475569",
    fillRgba: "rgba(100, 116, 139, 0.28)",
    rgb: [0.39, 0.45, 0.55],
  },
};

export const MARKUP_COLOR_LIST: MarkupColor[] = ["amber", "emerald", "blue", "red", "slate"];

const ANNOT_STORAGE_PREFIX = "scientifica_pdf_annots_v1:";
const BOOKMARK_STORAGE_PREFIX = "scientifica_pdf_bookmarks_v1:";
const VIEW_STATE_STORAGE_PREFIX = "scientifica_pdf_view_v1:";
const SIGNATURES_STORAGE_KEY = "scientifica_pdf_signatures_v1";

export function loadPageAnnotations(publicationID: string): PageAnnotation[] {
  try {
    const raw = localStorage.getItem(`${ANNOT_STORAGE_PREFIX}${publicationID}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PageAnnotation[]) : [];
  } catch {
    return [];
  }
}

export function savePageAnnotations(publicationID: string, annotations: PageAnnotation[]): void {
  try {
    localStorage.setItem(`${ANNOT_STORAGE_PREFIX}${publicationID}`, JSON.stringify(annotations));
  } catch {
    // ignore storage quota errors
  }
}

export function loadPdfBookmarks(publicationID: string): PdfBookmark[] {
  try {
    const raw = localStorage.getItem(`${BOOKMARK_STORAGE_PREFIX}${publicationID}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PdfBookmark[]) : [];
  } catch {
    return [];
  }
}

export function savePdfBookmarks(publicationID: string, bookmarks: PdfBookmark[]): void {
  try {
    localStorage.setItem(`${BOOKMARK_STORAGE_PREFIX}${publicationID}`, JSON.stringify(bookmarks));
  } catch {
    // ignore storage quota errors
  }
}

export function loadReaderViewState(publicationID: string): Partial<ReaderViewState> | null {
  try {
    const raw = localStorage.getItem(`${VIEW_STATE_STORAGE_PREFIX}${publicationID}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Partial<ReaderViewState>) : null;
  } catch {
    return null;
  }
}

export function saveReaderViewState(publicationID: string, state: ReaderViewState): void {
  try {
    localStorage.setItem(`${VIEW_STATE_STORAGE_PREFIX}${publicationID}`, JSON.stringify(state));
  } catch {
    // ignore
  }
}

export function loadSavedSignatures(): SavedSignature[] {
  try {
    const raw = localStorage.getItem(SIGNATURES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedSignature[]) : [];
  } catch {
    return [];
  }
}

export function saveSavedSignatures(sigs: SavedSignature[]): void {
  try {
    localStorage.setItem(SIGNATURES_STORAGE_KEY, JSON.stringify(sigs));
  } catch {
    // ignore
  }
}

/**
 * Cleans up all per-publication localStorage keys when a publication is deleted.
 */
export function purgePublicationReaderStorage(publicationID: string): void {
  try {
    localStorage.removeItem(`${ANNOT_STORAGE_PREFIX}${publicationID}`);
    localStorage.removeItem(`${BOOKMARK_STORAGE_PREFIX}${publicationID}`);
    localStorage.removeItem(`${VIEW_STATE_STORAGE_PREFIX}${publicationID}`);
  } catch {
    // ignore
  }
}

/**
 * Migrates per-publication annotations & bookmarks when two duplicate papers are merged.
 */
export function mergePublicationReaderStorage(keepID: string, dropID: string): void {
  const keepAnnots = loadPageAnnotations(keepID);
  const dropAnnots = loadPageAnnotations(dropID);
  if (dropAnnots.length > 0) {
    const existingIds = new Set(keepAnnots.map(a => a.id));
    savePageAnnotations(keepID, [...keepAnnots, ...dropAnnots.filter(a => !existingIds.has(a.id))]);
  }
  const keepBms = loadPdfBookmarks(keepID);
  const dropBms = loadPdfBookmarks(dropID);
  if (dropBms.length > 0) {
    const existingIds = new Set(keepBms.map(b => b.id));
    savePdfBookmarks(keepID, [...keepBms, ...dropBms.filter(b => !existingIds.has(b.id))].sort((a, b) => a.page - b.page));
  }
  purgePublicationReaderStorage(dropID);
}

/**
 * Exports all annotations to standard Adobe Acrobat XFDF XML (round-trippable with Acrobat/Zotero).
 */
export function exportAnnotationsXfdf(annotations: PageAnnotation[], fileName: string): string {
  const esc = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const rows: string[] = [];
  for (const ann of annotations) {
    const page0 = Math.max(0, ann.page - 1);
    const colorHex = MARKUP_COLORS[ann.color].hex;
    const authorAttr = ann.author ? ` title="${esc(ann.author)}"` : "";
    const dateAttr = ` creationdate="${esc(ann.createdAt)}"`;

    if (ann.kind === "highlight" || ann.kind === "underline" || ann.kind === "squiggly" || ann.kind === "strikethrough") {
      const tag =
        ann.kind === "highlight"
          ? "highlight"
          : ann.kind === "underline"
            ? "underline"
            : ann.kind === "squiggly"
              ? "squiggly"
              : "strikeout";
      const first = ann.rects[0] ?? { x: 0, y: 0, w: 0.1, h: 0.02 };
      const allRects = ann.rects.length > 0 ? ann.rects : [first];
      const minX = Math.min(...allRects.map(r => r.x));
      const minY = Math.min(...allRects.map(r => r.y));
      const maxX = Math.max(...allRects.map(r => r.x + r.w));
      const maxY = Math.max(...allRects.map(r => r.y + r.h));
      const rectAttr = `${(minX * 612).toFixed(1)},${((1 - maxY) * 792).toFixed(1)},${(maxX * 612).toFixed(1)},${((1 - minY) * 792).toFixed(1)}`;
      const coordsAttr = allRects
        .map(r => {
          const x1 = (r.x * 612).toFixed(1);
          const x2 = ((r.x + r.w) * 612).toFixed(1);
          const yTop = ((1 - r.y) * 792).toFixed(1);
          const yBot = ((1 - r.y - r.h) * 792).toFixed(1);
          return `${x1},${yTop},${x2},${yTop},${x1},${yBot},${x2},${yBot}`;
        })
        .join(",");
      const body = [ann.quote, ann.note].filter(Boolean).join(" — ");
      rows.push(
        `    <${tag} page="${page0}" color="${colorHex}" name="${esc(ann.id)}" rect="${rectAttr}" coords="${coordsAttr}"${authorAttr}${dateAttr}><contents>${esc(body)}</contents></${tag}>`
      );
    } else if (ann.kind === "note") {
      const rx = (ann.x * 612).toFixed(1);
      const ry = ((1 - ann.y) * 792).toFixed(1);
      rows.push(
        `    <text page="${page0}" color="${colorHex}" name="${esc(ann.id)}" rect="${rx},${ry},${(ann.x * 612 + 20).toFixed(1)},${((1 - ann.y) * 792 + 20).toFixed(1)}"${authorAttr}${dateAttr}><contents>${esc(ann.text)}</contents></text>`
      );
    } else if (ann.kind === "text") {
      const rx = (ann.x * 612).toFixed(1);
      const ry = ((1 - ann.y) * 792).toFixed(1);
      rows.push(
        `    <freetext page="${page0}" color="${colorHex}" name="${esc(ann.id)}" rect="${rx},${ry},${(ann.x * 612 + 160).toFixed(1)},${((1 - ann.y) * 792 + 24).toFixed(1)}"${authorAttr}${dateAttr}><contents>${esc(ann.text)}</contents></freetext>`
      );
    } else if (ann.kind === "rect" || ann.kind === "areaHighlight" || ann.kind === "redaction") {
      const r = ann.rect;
      const rectAttr = `${(r.x * 612).toFixed(1)},${((1 - r.y - r.h) * 792).toFixed(1)},${((r.x + r.w) * 612).toFixed(1)},${((1 - r.y) * 792).toFixed(1)}`;
      const content = ann.kind === "redaction" ? ann.overlayText ?? "[REDACTED]" : ann.kind === "areaHighlight" ? ann.note ?? "" : "";
      rows.push(
        `    <square page="${page0}" color="${colorHex}" name="${esc(ann.id)}" rect="${rectAttr}"${authorAttr}${dateAttr}>${content ? `<contents>${esc(content)}</contents>` : ""}</square>`
      );
    } else if (ann.kind === "stamp") {
      const r = ann.rect;
      const rectAttr = `${(r.x * 612).toFixed(1)},${((1 - r.y - r.h) * 792).toFixed(1)},${((r.x + r.w) * 612).toFixed(1)},${((1 - r.y) * 792).toFixed(1)}`;
      rows.push(
        `    <stamp page="${page0}" color="${colorHex}" name="${esc(ann.id)}" rect="${rectAttr}" icon="${esc(ann.label)}"${authorAttr}${dateAttr}><contents>${esc(ann.label + (ann.sublabel ? " · " + ann.sublabel : ""))}</contents></stamp>`
      );
    } else if (ann.kind === "ellipse") {
      const r = ann.rect;
      const rectAttr = `${(r.x * 612).toFixed(1)},${((1 - r.y - r.h) * 792).toFixed(1)},${((r.x + r.w) * 612).toFixed(1)},${((1 - r.y) * 792).toFixed(1)}`;
      rows.push(
        `    <circle page="${page0}" color="${colorHex}" name="${esc(ann.id)}" rect="${rectAttr}"${authorAttr}${dateAttr}></circle>`
      );
    } else if (ann.kind === "line" || ann.kind === "arrow") {
      const rx1 = (ann.start.x * 612).toFixed(1);
      const ry1 = ((1 - ann.start.y) * 792).toFixed(1);
      const rx2 = (ann.end.x * 612).toFixed(1);
      const ry2 = ((1 - ann.end.y) * 792).toFixed(1);
      rows.push(
        `    <line page="${page0}" color="${colorHex}" name="${esc(ann.id)}" rect="${rx1},${ry1},${rx2},${ry2}" start="${rx1},${ry1}" end="${rx2},${ry2}"${ann.kind === "arrow" ? ' tail="OpenArrow"' : ""}${authorAttr}${dateAttr}></line>`
      );
    } else if (ann.kind === "ink" && ann.points.length >= 2) {
      const xs = ann.points.map(p => p.x * 612);
      const ys = ann.points.map(p => (1 - p.y) * 792);
      const rectAttr = `${Math.min(...xs).toFixed(1)},${Math.min(...ys).toFixed(1)},${Math.max(...xs).toFixed(1)},${Math.max(...ys).toFixed(1)}`;
      const gesture = ann.points.map(p => `${(p.x * 612).toFixed(1)},${((1 - p.y) * 792).toFixed(1)}`).join(";");
      rows.push(
        `    <ink page="${page0}" color="${colorHex}" name="${esc(ann.id)}" rect="${rectAttr}"${authorAttr}${dateAttr}><inklist><gesture>${gesture}</gesture></inklist></ink>`
      );
    } else if (ann.kind === "measure") {
      const rx = (ann.start.x * 612).toFixed(1);
      const ry = ((1 - ann.start.y) * 792).toFixed(1);
      rows.push(
        `    <line page="${page0}" color="${colorHex}" name="${esc(ann.id)}" rect="${rx},${ry},${(ann.end.x * 612).toFixed(1)},${((1 - ann.end.y) * 792).toFixed(1)}"${authorAttr}${dateAttr}><contents>${esc(ann.label)}</contents></line>`
      );
    }
  }

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve">`,
    `  <f href="${esc(fileName)}" />`,
    `  <annots>`,
    ...rows,
    `  </annots>`,
    `</xfdf>`,
  ].join("\n");
}

function unescapeXml(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");
}

function colorFromHex(hex: string): MarkupColor {
  const h = hex.trim().toLowerCase();
  if (h.includes("059669") || h.includes("10b981") || h.includes("14b8a6")) return "emerald";
  if (h.includes("1c447c") || h.includes("3b82f6") || h.includes("6366f1")) return "blue";
  if (h.includes("b91c1c") || h.includes("ef4444") || h.includes("f43f5e") || h.includes("dc2626")) return "red";
  if (h.includes("475569") || h.includes("64748b") || h.includes("8b5cf6")) return "slate";
  return "amber";
}

/**
 * Imports standard Adobe Acrobat / Zotero / Scientifica XFDF XML back into canonical
 * on-page annotations for full bidirectional cross-platform interchange.
 */
export function importAnnotationsXfdf(xml: string): PageAnnotation[] {
  const out: PageAnnotation[] = [];
  // Matches BOTH paired <tag ...>...</tag> AND self-closing <tag ... /> without swallowing intervening annotations
  const tagRe =
    /<(highlight|underline|squiggly|strikeout|text|freetext|square|circle|stamp|line|ink)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/gi;
  const attrVal = (attrs: string, name: string): string | undefined => {
    const m = new RegExp(`\\b${name}="([^"]*)"`, "i").exec(attrs);
    return m ? unescapeXml(m[1]!) : undefined;
  };

  let seq = 0;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(xml)) !== null) {
    const tag = match[1]!.toLowerCase();
    const attrs = match[2] ?? "";
    const inner = match[3] ?? "";
    const contentsMatch = /<contents>([\s\S]*?)<\/contents>/i.exec(inner);
    const contents = contentsMatch ? unescapeXml(contentsMatch[1]!.trim()) : "";
    const page0 = Number.parseInt(attrVal(attrs, "page") ?? "0", 10);
    const page = Number.isFinite(page0) && page0 >= 0 ? page0 + 1 : 1;
    const id = attrVal(attrs, "name") || `xfdf-${Date.now()}-${seq++}`;
    const color = colorFromHex(attrVal(attrs, "color") ?? "");
    const author = attrVal(attrs, "title") || undefined;
    const createdAt = attrVal(attrs, "creationdate") || new Date().toISOString();

    let normRect: NormRect = { x: 0.1, y: 0.1, w: 0.18, h: 0.03 };
    const rectStr = attrVal(attrs, "rect");
    if (rectStr) {
      const nums = rectStr.split(",").map(s => Number.parseFloat(s.trim()));
      if (nums.length === 4 && nums.every(Number.isFinite)) {
        const x1 = Math.max(0, Math.min(1, Math.min(nums[0]!, nums[2]!) / 612));
        const x2 = Math.max(0, Math.min(1, Math.max(nums[0]!, nums[2]!) / 612));
        const yTop = Math.max(0, Math.min(1, 1 - Math.max(nums[1]!, nums[3]!) / 792));
        const yBot = Math.max(0, Math.min(1, 1 - Math.min(nums[1]!, nums[3]!) / 792));
        normRect = { x: x1, y: yTop, w: Math.max(0.01, x2 - x1), h: Math.max(0.01, yBot - yTop) };
      }
    }

    if (tag === "highlight" || tag === "underline" || tag === "squiggly" || tag === "strikeout") {
      out.push({
        id,
        kind: tag === "strikeout" ? "strikethrough" : tag,
        page,
        color,
        rects: [normRect],
        quote: contents || `Imported ${tag}`,
        author,
        createdAt,
      });
    } else if (tag === "text") {
      out.push({
        id,
        kind: "note",
        page,
        color,
        x: normRect.x,
        y: normRect.y,
        text: contents || "Imported note",
        author,
        createdAt,
      });
    } else if (tag === "freetext") {
      out.push({
        id,
        kind: "text",
        page,
        color,
        x: normRect.x,
        y: normRect.y,
        text: contents || "Imported callout",
        fontSize: 12,
        author,
        createdAt,
      });
    } else if (tag === "stamp") {
      out.push({
        id,
        kind: "stamp",
        page,
        color,
        rect: normRect,
        label: attrVal(attrs, "icon") || contents || "STAMP",
        author,
        createdAt,
      });
    } else if (tag === "circle") {
      out.push({
        id,
        kind: "ellipse",
        page,
        color,
        rect: normRect,
        strokeWidth: 2,
        author,
        createdAt,
      });
    } else if (tag === "line") {
      out.push({
        id,
        kind: "line",
        page,
        color,
        start: { x: normRect.x, y: normRect.y },
        end: { x: normRect.x + normRect.w, y: normRect.y + normRect.h },
        strokeWidth: 2,
        author,
        createdAt,
      });
    } else if (tag === "square") {
      if (contents.includes("[REDACTED]")) {
        out.push({
          id,
          kind: "redaction",
          page,
          color: "red",
          rect: normRect,
          overlayText: contents,
          author,
          createdAt,
        });
      } else {
        out.push({
          id,
          kind: "rect",
          page,
          color,
          rect: normRect,
          strokeWidth: 2,
          author,
          createdAt,
        });
      }
    }
  }
  return out;
}

/**
 * Generates a structured Referee / Peer-Review Markdown summary grouped by page & annotation kind.
 */
export function exportRefereeSummaryMarkdown(
  title: string,
  citekey: string,
  annotations: PageAnnotation[]
): string {
  const sorted = [...annotations].sort((a, b) => a.page - b.page || a.createdAt.localeCompare(b.createdAt));
  const lines = [
    `# Peer-Review & PDF Markup Summary`,
    ``,
    `- **Manuscript:** ${title}`,
    `- **Citekey:** \`${citekey}\``,
    `- **Total Marks:** ${sorted.length}`,
    `- **Generated:** ${new Date().toISOString().slice(0, 10)}`,
    ``,
  ];

  let currentPage = -1;
  for (const ann of sorted) {
    if (ann.page !== currentPage) {
      currentPage = ann.page;
      lines.push(`## Page ${currentPage}`, ``);
    }
    const statusTag = ann.status && ann.status !== "open" ? ` [${ann.status.toUpperCase()}]` : "";
    const sevTag = ann.severity ? ` **(${ann.severity.toUpperCase()})**` : "";
    const cat = MARKUP_COLORS[ann.color].label;
    if (ann.kind === "highlight" || ann.kind === "underline" || ann.kind === "squiggly" || ann.kind === "strikethrough") {
      lines.push(`- **${ann.kind.toUpperCase()} (${cat})**${sevTag}${statusTag}: “${ann.quote}”${ann.note ? `\n  - *Comment:* ${ann.note}` : ""}`);
    } else if (ann.kind === "note") {
      lines.push(`- **STICKY NOTE (${cat})**${sevTag}${statusTag}: ${ann.text}`);
    } else if (ann.kind === "text") {
      lines.push(`- **TEXT CALLOUT (${cat})**${sevTag}${statusTag}: ${ann.text}`);
    } else if (ann.kind === "stamp") {
      lines.push(`- **STAMP**: \`${ann.label}\`${ann.sublabel ? ` (${ann.sublabel})` : ""}`);
    } else if (ann.kind === "redaction") {
      lines.push(`- **REDACTION**: ${ann.overlayText || "[REDACTED]"}`);
    } else if (ann.kind === "measure") {
      lines.push(`- **MEASUREMENT**: ${ann.label}`);
    } else if (ann.kind === "signature") {
      lines.push(`- **SIGNATURE**: ${ann.signerName || "Signed"}`);
    } else {
      lines.push(`- **${ann.kind.toUpperCase()} (${cat})**${sevTag}${statusTag}`);
    }
  }
  return lines.join("\n");
}
