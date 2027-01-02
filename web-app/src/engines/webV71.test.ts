// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Verification tests for Scientifica Web v7.1.0: Offline ISO/IEC 18004 QR Encoder & Batch Identifier Extractor.

import { describe, expect, it } from "vitest";
import { generateQrMatrix, renderQrSvg } from "./qrSvg";
import { extractBatchIdentifiers } from "../components/AddPaperModal";

describe("Scientifica Web v7.1.0 — Offline QR Code & Batch Identifier Engine", () => {
  it("generates spec-valid ISO/IEC 18004 QR matrices with finder patterns, timing tracks, dark module & crisp SVG", () => {
    const short = generateQrMatrix("HELLO");
    expect(short.version).toBe(1);
    expect(short.size).toBe(21);
    // Top-left 7x7 finder pattern outer ring & 3x3 center must be dark, inner ring white
    expect(short.modules[0][0]).toBe(true);
    expect(short.modules[3][3]).toBe(true);
    expect(short.modules[1][1]).toBe(false);
    // Separator around top-left finder
    expect(short.modules[7][0]).toBe(false);
    expect(short.modules[0][7]).toBe(false);
    // Mandatory dark module at (4*version + 9, 8)
    expect(short.modules[4 * short.version + 9][8]).toBe(true);

    // Real Scientifica pairing URI (~148 bytes -> Version 7+)
    const uri =
      "scientifica://sync?vault=62bcf226-5b02-47fc-a8ab-76bb993b1a8b&secret=SCISYNC-0123456789ABCDEF0123456789ABCDEF&server=https%3A%2F%2Fcollab.scientifica.aulenor.com";
    const rendered = renderQrSvg(uri, 3);
    expect(rendered.version).toBeGreaterThanOrEqual(7);
    expect(rendered.size).toBe(17 + rendered.version * 4);
    expect(rendered.svg).toContain("<svg ");
    expect(rendered.svg).toContain('shape-rendering="crispEdges"');
    expect(rendered.svg).toContain("<path d=\"M");
    expect(rendered.svg).toContain("</svg>");
  });

  it("extracts deduplicated DOIs, arXiv IDs, and titles from messy multi-line batch pastes", () => {
    const raw = `
      # My reading list
      https://doi.org/10.1038/s41586-021-03819-2.
      See also 10.1038/s41586-021-03819-2 (duplicate) and 10.1126/science.abj8754;
      arXiv:1706.03762v7
      2303.08774
      Attention Is All You Need
    `;
    const ids = extractBatchIdentifiers(raw);
    expect(ids).toEqual([
      "10.1038/s41586-021-03819-2",
      "10.1126/science.abj8754",
      "1706.03762v7",
      "2303.08774",
      "Attention Is All You Need",
    ]);
  });
});
