// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Scientific PDF Table Extractor: reconstructs tabular rows & columns from PDF.js text-layer
// coordinates within a marquee region and exports clean CSV, Markdown, and LaTeX booktabs.

export interface RawTextGlyphBox {
  str: string;
  /** Normalized 0..1 coordinates on the page (top-left origin) */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ExtractedTable {
  rows: string[][];
  csv: string;
  markdown: string;
  latex: string;
}

function escapeCsvCell(cell: string): string {
  if (/[",\n\r]/.test(cell)) {
    return `"${cell.replace(/"/g, '""')}"`;
  }
  return cell;
}

function escapeLatexCell(cell: string): string {
  const map: Record<string, string> = {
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
  return cell
    .replace(/\uFB01/g, "fi")
    .replace(/\uFB02/g, "fl")
    .replace(/[\\&%$#_{}~^]/g, ch => map[ch] ?? ch);
}

/**
 * Clusters text items inside a selected region into rows (by vertical midpoint) and columns
 * (by horizontal gap heuristics / global column centers), returning CSV, Markdown, and LaTeX.
 */
export function extractTableFromTextBoxes(
  boxes: RawTextGlyphBox[],
  region: { x: number; y: number; w: number; h: number }
): ExtractedTable {
  const rx2 = region.x + region.w;
  const ry2 = region.y + region.h;

  const inside = boxes.filter(b => {
    const t = b.str.trim();
    if (!t) return false;
    const cx = b.x + b.w * 0.5;
    const cy = b.y + b.h * 0.5;
    return cx >= region.x && cx <= rx2 && cy >= region.y && cy <= ry2;
  });

  if (inside.length === 0) {
    return { rows: [], csv: "", markdown: "", latex: "" };
  }

  // 1. Group into rows by vertical midpoint tolerance (compute true median of heights)
  const sortedY = [...inside].sort((a, b) => a.y - b.y || a.x - b.x);
  const sortedHeights = inside.map(b => b.h).filter(h => h > 0).sort((a, b) => a - b);
  const medianH = sortedHeights[Math.floor(sortedHeights.length / 2)] || 0.014;
  const rowTol = Math.max(0.006, medianH * 0.65);

  const rowGroups: RawTextGlyphBox[][] = [];
  for (const item of sortedY) {
    const itemMid = item.y + item.h * 0.5;
    const lastRow = rowGroups[rowGroups.length - 1];
    if (lastRow) {
      const lastMid = lastRow.reduce((s, x) => s + x.y + x.h * 0.5, 0) / lastRow.length;
      if (Math.abs(itemMid - lastMid) <= rowTol) {
        lastRow.push(item);
        continue;
      }
    }
    rowGroups.push([item]);
  }

  // 2. Within each row, merge tightly spaced words into cell spans
  interface CellSpan {
    text: string;
    x1: number;
    x2: number;
  }
  const wordGapTol = Math.max(0.012, medianH * 1.15);
  const rowSpans: CellSpan[][] = rowGroups.map(row => {
    const ordered = [...row].sort((a, b) => a.x - b.x);
    const spans: CellSpan[] = [];
    for (const item of ordered) {
      const prev = spans[spans.length - 1];
      if (prev && item.x - prev.x2 <= wordGapTol) {
        prev.text = `${prev.text} ${item.str.trim()}`.replace(/\s+/g, " ").trim();
        prev.x2 = Math.max(prev.x2, item.x + item.w);
      } else {
        spans.push({ text: item.str.trim(), x1: item.x, x2: item.x + item.w });
      }
    }
    return spans;
  });

  // 3. Discover global column x-anchors across all rows
  const allLefts = rowSpans.flatMap(r => r.map(s => s.x1)).sort((a, b) => a - b);
  const colTol = Math.max(0.025, region.w * 0.045);
  const colAnchors: number[] = [];
  for (const lx of allLefts) {
    const existing = colAnchors.find(c => Math.abs(c - lx) <= colTol);
    if (existing === undefined) {
      colAnchors.push(lx);
    }
  }
  colAnchors.sort((a, b) => a - b);

  // 4. Snap each row's spans into the nearest column index
  const numCols = Math.max(1, colAnchors.length);
  const grid: string[][] = rowSpans.map(spans => {
    const row = Array.from({ length: numCols }, () => "");
    for (const sp of spans) {
      let bestCol = 0;
      let bestDist = Infinity;
      for (let c = 0; c < colAnchors.length; c++) {
        const d = Math.abs(sp.x1 - colAnchors[c]!);
        if (d < bestDist) {
          bestDist = d;
          bestCol = c;
        }
      }
      row[bestCol] = row[bestCol] ? `${row[bestCol]} ${sp.text}` : sp.text;
    }
    return row;
  });

  // Trim completely empty trailing columns
  const nonEmptyCols = Array.from({ length: numCols }, (_, c) => c).filter(c =>
    grid.some(r => (r[c] ?? "").trim().length > 0)
  );
  const rows = grid.map(r => nonEmptyCols.map(c => r[c] ?? ""));

  // Format outputs
  const csv = rows.map(r => r.map(escapeCsvCell).join(",")).join("\n");

  const header = rows[0] ?? [];
  const mdLines = [
    `| ${header.map(c => c.replace(/\|/g, "\\|")).join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
    ...rows.slice(1).map(r => `| ${r.map(c => c.replace(/\|/g, "\\|")).join(" | ")} |`),
  ];
  const markdown = rows.length > 0 ? mdLines.join("\n") : "";

  const colSpec = header.map((_, i) => (i === 0 ? "l" : "r")).join("");
  const latexLines = [
    `\\begin{tabular}{${colSpec}}`,
    `\\toprule`,
    `${header.map(escapeLatexCell).join(" & ")} \\\\`,
    `\\midrule`,
    ...rows.slice(1).map(r => `${r.map(escapeLatexCell).join(" & ")} \\\\`),
    `\\bottomrule`,
    `\\end{tabular}`,
  ];
  const latex = rows.length > 0 ? latexLines.join("\n") : "";

  return { rows, csv, markdown, latex };
}
