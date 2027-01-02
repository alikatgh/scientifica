// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Ultra-clean Shadow-DOM Scholarly Page Pill for Scientifica Chrome Extension.
// Only appears on academic paper pages (citation_pdf_url / citation_doi / arXiv / IEEE / Nature / OpenReview / PubMed).
// Respects user `showScholarPill` setting and per-domain exclusion list.

(() => {
  if (window !== window.top) return;
  if (document.contentType === "application/pdf") return;
  if (document.getElementById("scientifica-scholar-pill-host")) return;

  const firstMeta = (names) => {
    for (const name of names) {
      const el = document.querySelector(`meta[name="${name}" i], meta[property="${name}" i]`);
      const v = (el?.getAttribute("content") || "").trim();
      if (v) return v;
    }
    return "";
  };

  function detectScholarlyPaper() {
    const url = window.location.href;
    const host = window.location.hostname.toLowerCase();

    let pdfUrl = firstMeta(["citation_pdf_url"]);
    let doi = firstMeta(["citation_doi", "dc.identifier", "prism.doi"])
      .replace(/^doi:\s*/i, "")
      .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
    let title =
      firstMeta(["citation_title", "dc.title", "og:title"]) ||
      document.querySelector("h1")?.textContent?.trim() ||
      document.title;
    title = title.replace(/^Title:\s*/i, "").replace(/\s+/g, " ").trim();

    let arxivID = firstMeta(["citation_arxiv_id"]);
    if (!arxivID) {
      const m = url.match(/arxiv\.org\/(?:abs|html)\/([0-9]{4}\.[0-9]{4,5}(?:v\d+)?|[a-z-]+\/[0-9]{7})/i);
      if (m?.[1]) arxivID = m[1];
    }
    if (!pdfUrl && arxivID) {
      pdfUrl = `https://arxiv.org/pdf/${arxivID}.pdf`;
    }

    // IEEE Xplore stamp.jsp embeds the real PDF inside an <iframe>
    if (!pdfUrl && host.includes("ieeexplore.ieee.org")) {
      const iframeSrc = document.querySelector('iframe[src*="pdf"], iframe[src*="getPDF"]')?.getAttribute("src");
      if (iframeSrc) {
        try {
          pdfUrl = new URL(iframeSrc, url).toString();
        } catch {
          // ignore
        }
      }
      const docMatch = url.match(/ieeexplore\.ieee\.org\/document\/(\d+)/i);
      if (!pdfUrl && docMatch?.[1]) {
        pdfUrl = `https://ieeexplore.ieee.org/stampPDF/getPDF.jsp?tp=&arnumber=${docMatch[1]}`;
      }
    }

    // OpenReview forum pages
    if (!pdfUrl && host.includes("openreview.net") && url.includes("/forum?id=")) {
      const id = new URL(url).searchParams.get("id");
      if (id) pdfUrl = `https://openreview.net/pdf?id=${encodeURIComponent(id)}`;
    }

    // Nature / Springer articles
    if (!pdfUrl && host.includes("nature.com") && /\/articles\/[a-z0-9-]+$/i.test(window.location.pathname)) {
      pdfUrl = `${window.location.origin}${window.location.pathname}.pdf`;
    }

    // Only show pill when we actually have a scholarly paper (PDF URL, arXiv ID, or Highwire citation_doi)
    const isScholarly = Boolean(pdfUrl || arxivID || (doi && doi.startsWith("10.") && firstMeta(["citation_title", "citation_doi"])));
    if (!isScholarly) return null;

    const authors = Array.from(document.querySelectorAll('meta[name="citation_author" i], meta[name="dc.creator" i]'))
      .map((m) => (m.getAttribute("content") || "").trim())
      .filter(Boolean)
      .slice(0, 12);
    const rawDate = firstMeta(["citation_publication_date", "citation_date", "dc.date"]);
    const yearMatch = rawDate.match(/\b(19|20)\d{2}\b/);
    const year = yearMatch ? Number(yearMatch[0]) : new Date().getFullYear();
    const venue = firstMeta(["citation_journal_title", "citation_conference_title"]) || (arxivID ? "arXiv" : host);

    return { url, pdfUrl, doi, arxivID, title, authors, year, venue };
  }

  async function maybeMount() {
    const paper = detectScholarlyPaper();
    if (!paper) return;

    try {
      const cfg = await chrome.runtime.sendMessage({ type: "GET_SETTINGS" });
      if (cfg && cfg.showScholarPill === false) return;
      const host = window.location.hostname.toLowerCase().replace(/^www\./, "");
      if (Array.isArray(cfg?.excludedDomains) && cfg.excludedDomains.some((d) => host === d || host.endsWith(`.${d}`))) {
        return;
      }
    } catch {
      return;
    }

    if (document.getElementById("scientifica-scholar-pill-host")) return;

    const hostEl = document.createElement("div");
    hostEl.id = "scientifica-scholar-pill-host";
    hostEl.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483640;all:initial;";
    const shadow = hostEl.attachShadow({ mode: "closed" });

    shadow.innerHTML = `
      <style>
        .pill {
          position: fixed;
          right: 16px;
          bottom: 16px;
          z-index: 2147483640;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 5px 7px 5px 6px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.96);
          color: #222222;
          border: 1px solid #d5d5d5;
          box-shadow: 0 6px 20px rgba(0, 0, 0, 0.14);
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
          font-size: 12px;
          line-height: 1;
          backdrop-filter: blur(8px);
        }
        @media (prefers-color-scheme: dark) {
          .pill {
            background: rgba(30, 30, 30, 0.95);
            color: #efefef;
            border-color: #464646;
            box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
          }
          .btn-clip {
            background: #2c2c2c;
            color: #efefef;
            border-color: #464646;
          }
          .btn-close { color: #999999; }
        }
        .mark {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 22px;
          height: 22px;
          border-radius: 50%;
          background: #eb1000;
          color: #ffffff;
          font-weight: 800;
          font-size: 11px;
          flex-shrink: 0;
        }
        .btn-main {
          border: none;
          background: transparent;
          color: inherit;
          font-weight: 600;
          font-size: 12px;
          cursor: pointer;
          padding: 4px 5px;
          border-radius: 6px;
        }
        .btn-main:hover { color: #0265dc; }
        .btn-clip {
          border: 1px solid #d5d5d5;
          background: #f3f3f3;
          color: #222222;
          font-weight: 600;
          font-size: 11px;
          cursor: pointer;
          padding: 4px 8px;
          border-radius: 999px;
        }
        .btn-clip:hover {
          border-color: #0265dc;
          color: #0265dc;
        }
        .btn-close {
          border: none;
          background: transparent;
          color: #6e6e6e;
          font-size: 14px;
          line-height: 1;
          cursor: pointer;
          padding: 2px 4px;
          border-radius: 50%;
        }
        .btn-close:hover { color: #eb1000; }
      </style>
      <div class="pill" role="region" aria-label="Scientifica quick actions">
        <span class="mark">S</span>
        <button class="btn-main" id="sciOpenPdf">${paper.pdfUrl ? "Read PDF in Scientifica" : "Open in Scientifica"}</button>
        <button class="btn-clip" id="sciClip" title="Save paper metadata to Scientifica Library">+ Clip</button>
        <button class="btn-close" id="sciDismiss" aria-label="Dismiss">&times;</button>
      </div>
    `;

    shadow.getElementById("sciOpenPdf")?.addEventListener("click", () => {
      if (paper.pdfUrl) {
        chrome.runtime.sendMessage({
          type: "OPEN_PDF_IN_SCIENTIFICA",
          url: paper.pdfUrl,
          title: paper.title,
          doi: paper.doi,
        });
      } else {
        const hash = `#import=${encodeURIComponent(JSON.stringify({ ...paper, authors: paper.authors.join("; ") }))}`;
        chrome.runtime.sendMessage({ type: "OPEN_WORKBENCH", hash });
      }
    });

    shadow.getElementById("sciClip")?.addEventListener("click", () => {
      const hash = `#import=${encodeURIComponent(JSON.stringify({ ...paper, authors: paper.authors.join("; ") }))}`;
      chrome.runtime.sendMessage({ type: "OPEN_WORKBENCH", hash });
    });

    shadow.getElementById("sciDismiss")?.addEventListener("click", () => {
      hostEl.remove();
    });

    document.documentElement.appendChild(hostEl);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => void maybeMount(), { once: true });
  } else {
    void maybeMount();
  }
})();
