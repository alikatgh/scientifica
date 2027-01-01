// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Manuscript v1 vs v2 Semantic Text Diff & Pixel-Overlay Diff Engine
// Compares revised scientific drafts page-by-page locally in browser memory.

export interface DiffToken {
  op: "equal" | "insert" | "delete";
  text: string;
}

export interface PageTextDiffResult {
  page: number;
  tokens: DiffToken[];
  insertions: number;
  deletions: number;
  changedNumbers: Array<{ before: string; after: string }>;
}

/**
 * Word-level LCS diff bounded cleanly for fast real-time scientific manuscript comparison.
 */
export function diffPageText(textA: string, textB: string, page: number): PageTextDiffResult {
  const tokA = textA.trim() ? textA.trim().split(/\s+/) : [];
  const tokB = textB.trim() ? textB.trim().split(/\s+/) : [];

  const rawTokens = diffWordArrays(tokA, tokB);

  // Coalesce adjacent tokens of identical operation for compact rendering
  const tokens: DiffToken[] = [];
  let insertions = 0;
  let deletions = 0;
  for (const t of rawTokens) {
    if (t.op === "insert") insertions++;
    else if (t.op === "delete") deletions++;
    const prev = tokens[tokens.length - 1];
    if (prev && prev.op === t.op) {
      prev.text += ` ${t.text}`;
    } else {
      tokens.push({ ...t });
    }
  }

  // Detect changed numeric values (including sign flips like -0.42 -> 0.42 and scientific notation)
  const changedNumbers: Array<{ before: string; after: string }> = [];
  const numRe = /[+-−]?\d+(?:\.\d+)?(?:[eE][+-−]?\d+)?%?/g;
  const normNums = (s: string) => (s.match(numRe) ?? []).map(x => x.replace(/−/g, "-"));
  for (let i = 0; i < tokens.length - 1; i++) {
    const a = tokens[i]!;
    const b = tokens[i + 1]!;
    if (a.op === "delete" && b.op === "insert") {
      const numsA = normNums(a.text);
      const numsB = normNums(b.text);
      if (numsA.length > 0 && numsB.length > 0 && numsA.join(",") !== numsB.join(",")) {
        changedNumbers.push({ before: a.text.slice(0, 60), after: b.text.slice(0, 60) });
      }
    }
  }

  return { page, tokens, insertions, deletions, changedNumbers };
}

function diffWordArrays(a: string[], b: string[], depth = 0): DiffToken[] {
  const MAX_DP = 450;
  let start = 0;
  let endA = a.length;
  let endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  const prefix: DiffToken[] = a.slice(0, start).map(w => ({ op: "equal", text: w }));
  const suffix: DiffToken[] = a.slice(endA).map(w => ({ op: "equal", text: w }));
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);

  if (midA.length === 0) return [...prefix, ...midB.map(w => ({ op: "insert" as const, text: w })), ...suffix];
  if (midB.length === 0) return [...prefix, ...midA.map(w => ({ op: "delete" as const, text: w })), ...suffix];
  if (midA.length <= MAX_DP && midB.length <= MAX_DP) {
    return [...prefix, ...lcsDiffWords(midA, midB), ...suffix];
  }

  // Patience-style unique anchor partitioning avoids false diffs on paragraph insertions >450 words
  if (depth < 8) {
    const posA = new Map<string, number>();
    const posB = new Map<string, number>();
    for (let i = 0; i < midA.length; i++) {
      const w = midA[i]!;
      posA.set(w, posA.has(w) ? -1 : i);
    }
    for (let j = 0; j < midB.length; j++) {
      const w = midB[j]!;
      posB.set(w, posB.has(w) ? -1 : j);
    }
    let bestAnchor: { i: number; j: number; score: number } | null = null;
    for (const [w, i] of posA.entries()) {
      if (i < 0) continue;
      const j = posB.get(w);
      if (j === undefined || j < 0) continue;
      const balance = Math.min(i, midA.length - 1 - i) + Math.min(j, midB.length - 1 - j);
      if (!bestAnchor || balance > bestAnchor.score) {
        bestAnchor = { i, j, score: balance };
      }
    }
    if (bestAnchor) {
      const left = diffWordArrays(midA.slice(0, bestAnchor.i), midB.slice(0, bestAnchor.j), depth + 1);
      const right = diffWordArrays(midA.slice(bestAnchor.i + 1), midB.slice(bestAnchor.j + 1), depth + 1);
      return [...prefix, ...left, { op: "equal", text: midA[bestAnchor.i]! }, ...right, ...suffix];
    }
  }

  // Fallback bounded windowed diff only if no unique anchors exist
  const out: DiffToken[] = [...prefix];
  const step = 300;
  const maxLen = Math.max(midA.length, midB.length);
  for (let i = 0; i < maxLen; i += step) {
    out.push(...lcsDiffWords(midA.slice(i, i + step), midB.slice(i, i + step)));
  }
  out.push(...suffix);
  return out;
}

function lcsDiffWords(a: string[], b: string[]): DiffToken[] {
  const m = a.length;
  const n = b.length;
  if (m === 0) return b.map(w => ({ op: "insert", text: w }));
  if (n === 0) return a.map(w => ({ op: "delete", text: w }));

  const stride = n + 1;
  const dp = new Uint16Array((m + 1) * stride);

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)]! + 1;
      } else {
        const down = dp[(i + 1) * stride + j]!;
        const right = dp[i * stride + (j + 1)]!;
        dp[i * stride + j] = down >= right ? down : right;
      }
    }
  }

  const out: DiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ op: "equal", text: a[i]! });
      i++;
      j++;
    } else if (dp[(i + 1) * stride + j]! >= dp[i * stride + (j + 1)]!) {
      out.push({ op: "delete", text: a[i]! });
      i++;
    } else {
      out.push({ op: "insert", text: b[j]! });
      j++;
    }
  }
  while (i < m) out.push({ op: "delete", text: a[i++]! });
  while (j < n) out.push({ op: "insert", text: b[j++]! });
  return out;
}

/**
 * Computes a pixel-level visual diff between two RGBA ImageData buffers of matching dimensions:
 * - Unchanged pixels render dimmed grayscale
 * - Content present only in v1 renders crimson
 * - Content present only in v2 renders cobalt blue
 */
export function computeVisualPixelDiff(
  imgA: Uint8ClampedArray,
  imgB: Uint8ClampedArray,
  outBuf: Uint8ClampedArray,
  threshold = 28
): { changedPixels: number; totalPixels: number; changePercent: number } {
  const len = Math.min(imgA.length, imgB.length, outBuf.length);
  const totalPixels = Math.floor(len / 4);
  let changedPixels = 0;

  for (let i = 0; i < len; i += 4) {
    const rA = imgA[i]!;
    const gA = imgA[i + 1]!;
    const bA = imgA[i + 2]!;
    const rB = imgB[i]!;
    const gB = imgB[i + 1]!;
    const bB = imgB[i + 2]!;

    const diff = Math.abs(rA - rB) + Math.abs(gA - gB) + Math.abs(bA - bB);
    if (diff > threshold) {
      changedPixels++;
      const lumA = (rA + gA + bA) / 3;
      const lumB = (rB + gB + bB) / 3;
      if (lumB < lumA) {
        // Darker ink added in v2 -> Cobalt Blue
        outBuf[i] = 28;
        outBuf[i + 1] = 68;
        outBuf[i + 2] = 172;
        outBuf[i + 3] = 255;
      } else {
        // Ink removed from v1 -> Crimson Red
        outBuf[i] = 198;
        outBuf[i + 1] = 40;
        outBuf[i + 2] = 40;
        outBuf[i + 3] = 255;
      }
    } else {
      // Soft faded neutral paper background so edits pop unmistakably
      const gray = Math.round(255 - (255 - (rB * 0.299 + gB * 0.587 + bB * 0.114)) * 0.35);
      outBuf[i] = gray;
      outBuf[i + 1] = gray;
      outBuf[i + 2] = gray;
      outBuf[i + 3] = 255;
    }
  }

  return {
    changedPixels,
    totalPixels,
    changePercent: totalPixels > 0 ? (changedPixels / totalPixels) * 100 : 0,
  };
}

export function exportDiffSummaryMarkdown(
  nameA: string,
  nameB: string,
  diffs: PageTextDiffResult[]
): string {
  const changed = diffs.filter(d => d.insertions > 0 || d.deletions > 0);
  const lines = [
    `# Manuscript Revision Diff Summary`,
    ``,
    `- **Baseline (v1):** ${nameA}`,
    `- **Revised (v2):** ${nameB}`,
    `- **Pages with text edits:** ${changed.length} / ${diffs.length}`,
    ``,
  ];

  for (const d of changed) {
    lines.push(`## Page ${d.page} (+${d.insertions} / -${d.deletions} words)`, ``);
    if (d.changedNumbers.length > 0) {
      lines.push(`**Numeric / Statistical Edits:**`);
      for (const n of d.changedNumbers.slice(0, 12)) {
        lines.push(`- \`${n.before}\` → \`${n.after}\``);
      }
      lines.push(``);
    }
    const snippet = d.tokens
      .map(t => (t.op === "equal" ? t.text : t.op === "insert" ? `**{+${t.text}+}**` : `~~[-${t.text}-]~~`))
      .join(" ")
      .slice(0, 1400);
    lines.push(snippet, ``);
  }
  return lines.join("\n");
}
