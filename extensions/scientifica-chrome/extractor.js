// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-Room Scholarly Metadata Extractor for Scientifica Web Clipper (MV3).
// Runs strictly on-demand inside the active tab when the user clicks the extension icon.

(() => {
  const getMetas = (names) => {
    const out = [];
    for (const name of names) {
      document.querySelectorAll(`meta[name="${name}" i], meta[property="${name}" i]`).forEach((el) => {
        const c = (el.getAttribute("content") || "").trim();
        if (c) out.push(c);
      });
    }
    return out;
  };

  const firstMeta = (names) => getMetas(names)[0] || "";

  let jsonLd = null;
  document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
    if (jsonLd) return;
    try {
      const parsed = JSON.parse(s.textContent || "");
      const arr = Array.isArray(parsed) ? parsed : parsed["@graph"] ? parsed["@graph"] : [parsed];
      const match = arr.find((item) => {
        const t = String(item?.["@type"] || "").toLowerCase();
        return t.includes("article") || t.includes("scholarly") || t.includes("preprint");
      });
      if (match) jsonLd = match;
    } catch {
      // ignore malformed json-ld
    }
  });

  const url = window.location.href;
  const host = window.location.hostname.toLowerCase();

  let title =
    firstMeta(["citation_title", "dc.title", "og:title", "twitter:title"]) ||
    (jsonLd && typeof jsonLd.headline === "string" ? jsonLd.headline : "") ||
    document.querySelector("h1")?.textContent?.trim() ||
    document.title.trim();
  title = title.replace(/^Title:\s*/i, "").replace(/\s+/g, " ").trim();

  let authors = getMetas(["citation_author", "dc.creator", "author"]);
  if (authors.length === 0 && jsonLd && Array.isArray(jsonLd.author)) {
    authors = jsonLd.author
      .map((a) => (typeof a === "string" ? a : a?.name || ""))
      .filter(Boolean);
  }
  if (authors.length === 0 && host.includes("arxiv.org")) {
    document.querySelectorAll(".authors a").forEach((a) => {
      const t = a.textContent?.trim();
      if (t) authors.push(t);
    });
  }

  const rawDate =
    firstMeta(["citation_publication_date", "citation_date", "citation_online_date", "dc.date", "article:published_time"]) ||
    (jsonLd && typeof jsonLd.datePublished === "string" ? jsonLd.datePublished : "");
  const yearMatch = rawDate.match(/\b(19|20)\d{2}\b/);
  const year = yearMatch ? Number(yearMatch[0]) : new Date().getFullYear();

  let doi = firstMeta(["citation_doi", "dc.identifier", "prism.doi"]).replace(/^doi:\s*/i, "").replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
  if (!doi || !doi.startsWith("10.")) {
    const bodyDoi = document.body?.innerText?.slice(0, 12000).match(/\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/);
    doi = bodyDoi ? bodyDoi[1].replace(/[.,;)\]]+$/, "") : "";
  }

  let arxivID = firstMeta(["citation_arxiv_id"]);
  if (!arxivID) {
    const m = url.match(/arxiv\.org\/(?:abs|pdf|html)\/([0-9]{4}\.[0-9]{4,5}(?:v\d+)?|[a-z-]+\/[0-9]{7})/i);
    if (m) arxivID = m[1];
  }

  const venue =
    firstMeta(["citation_journal_title", "citation_conference_title", "prism.publicationName", "og:site_name"]) ||
    (host.includes("arxiv.org") ? "arXiv" : host.includes("pubmed") ? "PubMed" : host);

  let pdfUrl = firstMeta(["citation_pdf_url"]);
  if (!pdfUrl && arxivID) {
    pdfUrl = `https://arxiv.org/pdf/${arxivID}.pdf`;
  }

  let abstractText =
    firstMeta(["citation_abstract", "dc.description", "description", "og:description"]) ||
    document.querySelector("blockquote.abstract, .abstract-content, #abstract")?.textContent?.trim() ||
    "";
  abstractText = abstractText.replace(/^Abstract:\s*/i, "").replace(/\s+/g, " ").trim().slice(0, 2400);

  return {
    title,
    authors: authors.slice(0, 25),
    year,
    venue,
    doi,
    arxivID,
    url,
    pdfUrl,
    abstractText,
  };
})();
