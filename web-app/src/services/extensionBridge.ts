// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Chrome / Edge / Brave / Arc / Firefox MV3 Extension Runtime Bridge for Scientifica.
// Enables:
// 1. Detecting chrome-extension:// / moz-extension:// runtime vs Web PWA
// 2. Reading intercepted PDF URLs (?pdf=<url>, &pdf=<url>, #pdf=<url>) & Omnibox/Context-Menu launch params
// 3. Authenticated direct PDF fetching via the extension's native host permissions (zero CORS proxy, supports file:// & institutional sessions)
// 4. Tab-scoped DNR session bypass via OPEN_RAW_PDF_IN_TAB so "Raw PDF" never redirect-loops or mutates signed S3/CloudFront URLs

interface ChromeRuntimeLike {
  id?: string;
  sendMessage?: (msg: unknown) => Promise<unknown>;
}

function getChromeRuntime(): ChromeRuntimeLike | null {
  const g = globalThis as unknown as {
    chrome?: { runtime?: ChromeRuntimeLike };
    browser?: { runtime?: ChromeRuntimeLike };
  };
  if (g?.chrome?.runtime?.id) return g.chrome.runtime;
  if (g?.browser?.runtime?.id) return g.browser.runtime;
  return null;
}

export function isExtensionRuntime(): boolean {
  return Boolean(getChromeRuntime());
}

export const SCIENTIFICA_BYPASS_HASH = "scientifica-bypass=1";

export function buildRawBypassUrl(rawPdfUrl: string): string {
  try {
    const u = new URL(rawPdfUrl);
    u.hash = SCIENTIFICA_BYPASS_HASH;
    return u.toString();
  } catch {
    return `${rawPdfUrl}#${SCIENTIFICA_BYPASS_HASH}`;
  }
}

export interface ExtensionSettingsSnapshot {
  autoInterceptPdfs: boolean;
  interceptFileUrls: boolean;
  showScholarPill: boolean;
  autoSaveInterceptedPdfs: boolean;
  defaultTheme: string;
  defaultZoom: string;
  desktopBridgeUrl: string;
  excludedDomains: string[];
  extensionId?: string;
  fileAccessAllowed?: boolean;
}

export async function getExtensionSettings(): Promise<ExtensionSettingsSnapshot | null> {
  const rt = getChromeRuntime();
  if (!rt?.sendMessage) return null;
  try {
    const res = await rt.sendMessage({ type: "GET_SETTINGS" });
    if (res && typeof res === "object") {
      return res as ExtensionSettingsSnapshot;
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Opens the original raw PDF URL without triggering Scientifica's PDF interceptor.
 * Inside the browser extension, installs a 20-second tab-scoped DNR session allow rule
 * and navigates the current tab to the exact unmodified URL (preserving signed query strings!).
 * On the Web PWA, opens the raw PDF directly in a new tab.
 */
export async function openRawPdfInTab(rawPdfUrl: string): Promise<void> {
  const cleanUrl = rawPdfUrl.replace(/#scientifica-bypass=1$/i, "");
  const rt = getChromeRuntime();
  if (rt?.sendMessage) {
    try {
      await rt.sendMessage({ type: "OPEN_RAW_PDF_IN_TAB", url: cleanUrl });
      return;
    } catch {
      // fall through
    }
  }
  if (typeof window !== "undefined") {
    window.open(cleanUrl, "_blank", "noopener,noreferrer");
  }
}

export interface WorkbenchLaunchParams {
  pdfUrl: string | null;
  title?: string;
  doi?: string;
  autosave: boolean;
  action?: string;
  q?: string;
  resolve?: string;
}

/**
 * Extracts an intercepted PDF URL from `?pdf=...`, `&pdf=...`, or `#pdf=...`.
 * Supports BOTH URL-encoded links from background.js AND raw regexSubstitution URLs
 * from Chrome 128+ MV3 declarativeNetRequest, preserving nested `?id=...&v=2` query params.
 */
export function parseInterceptedPdfUrl(locationHref: string): string | null {
  try {
    const hashIdx = locationHref.indexOf("#");
    const beforeHash = hashIdx >= 0 ? locationHref.slice(0, hashIdx) : locationHref;
    const hashPart = hashIdx >= 0 ? locationHref.slice(hashIdx) : "";

    const pdfMatch = beforeHash.match(/[?&]pdf=/);
    if (pdfMatch && typeof pdfMatch.index === "number") {
      const rawTail = beforeHash.slice(pdfMatch.index + 5).trim();
      const candidate = /^(?:https?|file|blob)%3A/i.test(rawTail) ? decodeURIComponent(rawTail) : rawTail;
      if (/^(?:https?:|file:|blob:)/i.test(candidate)) {
        return candidate;
      }
    }

    if (hashPart.startsWith("#pdf=")) {
      const rawHash = hashPart.slice("#pdf=".length).trim();
      const decoded = /^(?:https?|file|blob)%3A/i.test(rawHash) ? decodeURIComponent(rawHash) : rawHash;
      if (/^(?:https?:|file:|blob:)/i.test(decoded)) {
        return decoded;
      }
    }
  } catch {
    // ignore malformed URL
  }
  return null;
}

/**
 * Parses all Scientifica launch query parameters (extension PDF takeover, Omnibox `sci`,
 * Context Menu search, and Scholarly Pill title/DOI hints) safely without breaking raw DNR `pdf=` URLs.
 */
export function parseWorkbenchLaunchParams(locationHref: string): WorkbenchLaunchParams {
  const pdfUrl = parseInterceptedPdfUrl(locationHref);
  let title: string | undefined;
  let doi: string | undefined;
  let autosave = true;
  let action: string | undefined;
  let q: string | undefined;
  let resolve: string | undefined;

  try {
    const hashIdx = locationHref.indexOf("#");
    const beforeHash = hashIdx >= 0 ? locationHref.slice(0, hashIdx) : locationHref;
    const qMark = beforeHash.indexOf("?");
    if (qMark >= 0) {
      let queryStr = beforeHash.slice(qMark + 1);
      // Strip trailing `pdf=...` before URLSearchParams so unencoded `&` inside raw DNR PDF URLs never pollute params
      const pdfMarker = queryStr.search(/(?:^|&)pdf=/);
      if (pdfMarker >= 0) {
        queryStr = queryStr.slice(0, pdfMarker);
      }
      const sp = new URLSearchParams(queryStr);
      title = sp.get("title")?.trim() || undefined;
      doi = sp.get("doi")?.trim() || undefined;
      if (sp.get("autosave") === "0") autosave = false;
      action = sp.get("action")?.trim() || undefined;
      q = sp.get("q")?.trim() || undefined;
      resolve = sp.get("resolve")?.trim() || undefined;
    }
  } catch {
    // ignore malformed query
  }

  return { pdfUrl, title, doi, autosave, action, q, resolve };
}

export function inferPdfFilenameFromUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const seg = decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() || "document.pdf");
    const clean = seg.replace(/[^a-zA-Z0-9._\- ]+/g, "_").trim();
    if (!clean) return "document.pdf";
    return clean.toLowerCase().endsWith(".pdf") ? clean : `${clean}.pdf`;
  } catch {
    return "document.pdf";
  }
}

export function inferArxivIdFromPdfUrl(rawUrl: string): string | undefined {
  const m = rawUrl.match(/arxiv\.org\/(?:pdf|abs)\/([0-9]{4}\.[0-9]{4,5}(?:v\d+)?|[a-z-]+\/[0-9]{7})(?:\.pdf)?/i);
  return m?.[1]?.replace(/v\d+$/i, "");
}

export function inferDoiFromPdfUrl(rawUrl: string): string | undefined {
  const nature = rawUrl.match(/nature\.com\/articles\/(s\d+-\d+-\d+-[a-z0-9]+)/i);
  if (nature?.[1]) return `10.1038/${nature[1]}`;
  const m = rawUrl.match(/\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+?)(?:\.pdf)?(?:[?#]|$)/i);
  return m?.[1]?.replace(/\.pdf$/i, "");
}

/**
 * Fetches raw PDF bytes directly via Extension host_permissions (supports institutional cookies,
 * university portals, signed S3/CloudFront URLs, any HTTPS host, and file:// URLs with file access enabled).
 * Uses unmodified rawUrl because programmatic fetch() is xmlhttprequest (never intercepted by main_frame DNR).
 */
export async function fetchPdfBytesInExtension(rawUrl: string): Promise<{ bytes: Uint8Array; finalUrl: string; filename: string }> {
  const cleanUrl = rawUrl.replace(/#scientifica-bypass=1$/i, "");
  const res = await fetch(cleanUrl, {
    credentials: cleanUrl.startsWith("http") ? "include" : "omit",
    headers: cleanUrl.startsWith("http")
      ? {
          Accept: "application/pdf,*/*;q=0.9",
        }
      : undefined,
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} while loading ${cleanUrl}`);
  }
  const buf = await res.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, Math.min(1024, bytes.byteLength)));
  if (!head.includes("%PDF-")) {
    throw new Error("Target URL did not return a valid PDF document.");
  }
  const cd = res.headers.get("content-disposition") || "";
  const cdMatch = cd.match(/filename\*?=(?:UTF-8''|")?([^";\r\n"]+)/i);
  const filename = cdMatch?.[1]
    ? decodeURIComponent(cdMatch[1].trim()).replace(/["']/g, "")
    : inferPdfFilenameFromUrl(res.url || cleanUrl);
  return {
    bytes,
    finalUrl: res.url || cleanUrl,
    filename: filename.toLowerCase().endsWith(".pdf") ? filename : `${filename}.pdf`,
  };
}
