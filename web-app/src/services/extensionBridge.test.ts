// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import { describe, expect, it } from "vitest";
import {
  inferArxivIdFromPdfUrl,
  inferDoiFromPdfUrl,
  inferPdfFilenameFromUrl,
  parseInterceptedPdfUrl,
  parseWorkbenchLaunchParams,
} from "./extensionBridge";

describe("extensionBridge", () => {
  it("parses raw DNR ?pdf= URLs with nested query strings intact", () => {
    const href =
      "chrome-extension://abc123/app/index.html?pdf=https://openreview.net/pdf?id=H1e5GJBtDr&v=2";
    expect(parseInterceptedPdfUrl(href)).toBe("https://openreview.net/pdf?id=H1e5GJBtDr&v=2");
  });

  it("parses &pdf= URLs preceded by autosave, title, and doi hints", () => {
    const href =
      "chrome-extension://abc123/app/index.html?autosave=0&title=Attention%20Is%20All%20You%20Need&doi=10.48550%2FarXiv.1706.03762&pdf=https%3A%2F%2Farxiv.org%2Fpdf%2F1706.03762.pdf";
    const parsed = parseWorkbenchLaunchParams(href);
    expect(parsed.pdfUrl).toBe("https://arxiv.org/pdf/1706.03762.pdf");
    expect(parsed.autosave).toBe(false);
    expect(parsed.title).toBe("Attention Is All You Need");
    expect(parsed.doi).toBe("10.48550/arXiv.1706.03762");
  });

  it("parses Omnibox & context-menu launch params cleanly", () => {
    expect(
      parseWorkbenchLaunchParams("chrome-extension://abc/app/index.html?action=search&q=AlphaFold%203")
    ).toMatchObject({ pdfUrl: null, action: "search", q: "AlphaFold 3", autosave: true });

    expect(
      parseWorkbenchLaunchParams("chrome-extension://abc/app/index.html?resolve=10.1038%2Fs41586-021-03819-2")
    ).toMatchObject({ pdfUrl: null, resolve: "10.1038/s41586-021-03819-2" });

    expect(
      parseWorkbenchLaunchParams("chrome-extension://abc/app/index.html?q=vaswani")
    ).toMatchObject({ pdfUrl: null, q: "vaswani" });
  });

  it("infers arXiv ID, Nature DOI, and sanitized PDF filenames", () => {
    expect(inferArxivIdFromPdfUrl("https://arxiv.org/pdf/1706.03762v7.pdf")).toBe("1706.03762");
    expect(inferDoiFromPdfUrl("https://www.nature.com/articles/s41586-021-03819-2.pdf")).toBe(
      "10.1038/s41586-021-03819-2"
    );
    expect(inferPdfFilenameFromUrl("https://arxiv.org/pdf/1706.03762")).toBe("1706.03762.pdf");
  });
});
