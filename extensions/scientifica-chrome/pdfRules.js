// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Pure, testable PDF detection & Chrome 128+ MV3 Declarative Net Request rule builders
// for Scientifica — PDF Reader & Research Workbench.

export const BYPASS_QUERY_PARAM = "scientifica_raw";
export const BYPASS_HASH_TOKEN = "scientifica-bypass=1";
export const DNR_STATIC_RULE_IDS = [100, 101, 102];

export const DEFAULT_SETTINGS = {
  autoInterceptPdfs: true,
  interceptFileUrls: true,
  showScholarPill: true,
  autoSaveInterceptedPdfs: true,
  defaultTheme: "system", // "system" | "paper" | "sepia" | "night"
  defaultZoom: "auto",    // "auto" | "fit-width" | "fit-page" | "1.25"
  excludedDomains: [],
  desktopBridgeUrl: "http://127.0.0.1:23119",
};

export function normalizeDomainEntry(raw) {
  if (typeof raw !== "string") return "";
  let s = raw.trim().toLowerCase();
  if (!s) return "";
  s = s.replace(/^https?:\/\//, "").replace(/^\*\./, "").replace(/^www\./, "").split(/[/?#]/)[0] || "";
  s = s.replace(/^\.+|\.+$/g, "");
  if (!s || !/^[a-z0-9.-]+$/.test(s)) return "";
  return s;
}

export function normalizeExcludedDomains(list) {
  if (!Array.isArray(list)) return [];
  const out = new Set();
  for (const item of list) {
    const clean = normalizeDomainEntry(item);
    if (clean) out.add(clean);
  }
  return Array.from(out).sort();
}

export function isUrlExcludedByDomain(url, excludedDomains) {
  if (!url || !Array.isArray(excludedDomains) || excludedDomains.length === 0) return false;
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return excludedDomains.some((dom) => host === dom || host.endsWith(`.${dom}`));
  } catch {
    return false;
  }
}

export function isBypassedUrl(url, excludedDomains = []) {
  if (!url || typeof url !== "string") return true;
  const lower = url.toLowerCase();
  if (
    lower.startsWith("chrome-extension://") ||
    lower.startsWith("moz-extension://") ||
    lower.startsWith("chrome://") ||
    lower.startsWith("edge://") ||
    lower.startsWith("about:") ||
    lower.startsWith("https://app.scientifica.aulenor.com")
  ) {
    return true;
  }
  if (lower.includes(BYPASS_HASH_TOKEN) || lower.includes(`${BYPASS_QUERY_PARAM}=1`)) {
    return true;
  }
  if (isUrlExcludedByDomain(url, excludedDomains)) {
    return true;
  }
  return false;
}

/**
 * Determines whether an HTTP response represents an inline-viewable PDF document
 * (matching application/pdf, application/x-pdf, and .pdf octet-streams while
 * strictly ignoring explicit Content-Disposition: attachment file downloads).
 */
export function isPdfHeaderMatch(url, responseHeaders) {
  if (!Array.isArray(responseHeaders)) return false;
  let contentType = "";
  let contentDisposition = "";
  for (const h of responseHeaders) {
    const name = String(h?.name || "").toLowerCase();
    const val = String(h?.value || "").toLowerCase();
    if (name === "content-type") contentType = val;
    else if (name === "content-disposition") contentDisposition = val;
  }

  // Never hijack explicit "Save As" attachment downloads
  if (/^\s*attachment\b/i.test(contentDisposition)) return false;

  if (contentType.includes("application/pdf") || contentType.includes("application/x-pdf")) {
    return true;
  }

  // Academic repositories occasionally serve PDFs as application/octet-stream
  if (contentType.includes("application/octet-stream")) {
    const cleanUrl = String(url || "").split(/[?#]/)[0].toLowerCase();
    if (cleanUrl.endsWith(".pdf") || /\.pdf(?:["';\s]|$)/i.test(contentDisposition)) {
      return true;
    }
  }

  return false;
}

/**
 * Builds Chrome 128+ MV3 Declarative Net Request dynamic rules for 0ms synchronous PDF interception.
 */
export function buildDnrPdfRules(viewerBaseUrl, excludedDomains = []) {
  const cleanExcluded = normalizeExcludedDomains(excludedDomains);
  const excludedDomainsCondition = cleanExcluded.length > 0 ? { excludedRequestDomains: cleanExcluded } : {};

  return [
    {
      id: 100,
      priority: 10,
      action: { type: "allow" },
      condition: {
        urlFilter: `*${BYPASS_QUERY_PARAM}=1*`,
        resourceTypes: ["main_frame"],
      },
    },
    {
      id: 101,
      priority: 5,
      action: {
        type: "redirect",
        redirect: {
          regexSubstitution: `${viewerBaseUrl}?pdf=\\0`,
        },
      },
      condition: {
        regexFilter: "^https?://.*",
        ...excludedDomainsCondition,
        responseHeaders: [
          {
            header: "content-type",
            values: ["application/pdf", "application/pdf;*", "application/x-pdf", "application/x-pdf;*"],
          },
        ],
        excludedResponseHeaders: [
          {
            header: "content-disposition",
            values: ["*attachment*"],
          },
        ],
        resourceTypes: ["main_frame"],
      },
    },
    {
      id: 102,
      priority: 4,
      action: {
        type: "redirect",
        redirect: {
          regexSubstitution: `${viewerBaseUrl}?pdf=\\0`,
        },
      },
      condition: {
        regexFilter: "^https?://[^?#]+\\.[Pp][Dd][Ff]([?#].*)?$",
        ...excludedDomainsCondition,
        responseHeaders: [
          {
            header: "content-type",
            values: ["application/octet-stream", "application/octet-stream;*"],
          },
        ],
        excludedResponseHeaders: [
          {
            header: "content-disposition",
            values: ["*attachment*"],
          },
        ],
        resourceTypes: ["main_frame"],
      },
    },
  ];
}

/**
 * Builds a tab-scoped high-priority session DNR allow rule so clicking "Raw PDF"
 * loads the exact unmodified URL (preserving signed S3/CloudFront query params) without redirect loops.
 */
export function buildTabBypassSessionRule(tabId, rawUrl) {
  const safeId = 5000 + (Math.abs(Number(tabId) || 1) % 4000);
  return {
    ruleId: safeId,
    rule: {
      id: safeId,
      priority: 25,
      action: { type: "allow" },
      condition: {
        urlFilter: rawUrl.split("#")[0],
        tabIds: [tabId],
        resourceTypes: ["main_frame"],
      },
    },
  };
}

export function classifyOmniboxInput(rawInput) {
  const q = String(rawInput || "").trim();
  if (!q) return { kind: "workbench", value: "" };
  const doiMatch = q.match(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?(10\.\d{4,9}\/\S+)$/i);
  if (doiMatch?.[1]) return { kind: "doi", value: doiMatch[1] };
  const arxivMatch = q.match(/^(?:https?:\/\/arxiv\.org\/(?:abs|pdf)\/|arXiv:\s*)?(\d{4}\.\d{4,5}(?:v\d+)?)(?:\.pdf)?$/i);
  if (arxivMatch?.[1]) return { kind: "arxiv", value: arxivMatch[1] };
  if (
    /^https?:\/\/\S+\.pdf(?:[?#]\S*)?$/i.test(q) ||
    /^https?:\/\/(?:openreview\.net\/pdf\?|ieeexplore\.ieee\.org\/stampPDF\/getPDF\.jsp)/i.test(q)
  ) {
    return { kind: "pdf_url", value: q };
  }
  return { kind: "search", value: q };
}
