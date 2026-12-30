// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Acrobat-level normalized (0..1) on-page PDF annotations, bookmarks & local persistence.

export type MarkupColor = "amber" | "emerald" | "blue" | "red" | "slate";

export type MarkupTool =
  | "select"
  | "hand"
  | "ink"
  | "rect"
  | "note"
  | "text"
  | "eraser";

export interface NormRect {
  x: number; // 0..1 from left
  y: number; // 0..1 from top
  w: number; // 0..1 width
  h: number; // 0..1 height
}

export interface NormPoint {
  x: number; // 0..1 from left
  y: number; // 0..1 from top
}

export type PageAnnotation =
  | {
      id: string;
      kind: "highlight" | "underline" | "strikethrough";
      page: number;
      color: MarkupColor;
      rects: NormRect[];
      quote: string;
      note?: string;
      createdAt: string;
    }
  | {
      id: string;
      kind: "ink";
      page: number;
      color: MarkupColor;
      points: NormPoint[];
      strokeWidth: number; // px at 100% scale
      createdAt: string;
    }
  | {
      id: string;
      kind: "rect";
      page: number;
      color: MarkupColor;
      rect: NormRect;
      strokeWidth: number;
      createdAt: string;
    }
  | {
      id: string;
      kind: "note";
      page: number;
      color: MarkupColor;
      x: number;
      y: number;
      text: string;
      createdAt: string;
    }
  | {
      id: string;
      kind: "text";
      page: number;
      color: MarkupColor;
      x: number;
      y: number;
      text: string;
      fontSize: number; // pt
      createdAt: string;
    };

export interface PdfBookmark {
  id: string;
  page: number;
  label: string;
  createdAt: string;
}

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
