// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Chrome / Edge / Brave / Arc MV3 Extension Runtime Bridge for Scientifica.
// Enables:
// 1. Detecting chrome-extension:// runtime vs Web PWA
// 2. Reading intercepted PDF URLs (?pdf=<url> or #pdf=<url>) when Scientifica takes over PDF viewing
// 3. Authenticated direct PDF fetching via the extension's native host permissions (zero CORS proxy, supports file:// & institutional sessions)
// 4. Constructing #scientifica-bypass=1 raw escape links so users can always fall back to Chrome's raw viewer

interface ChromeRuntimeLike {
  id?: string;
  sendMessage?: (msg: unknown) => Promise<unknown>;
}

function getChromeRuntime(): ChromeRuntimeLike | null {
  const g = globalThis as unknown as { chrome?: { runtime?: ChromeRuntimeLike } };
  if (g?.chrome?.runtime?.id) return g.chrome.runtime;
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

/**
 * Extracts an intercepted PDF URL from `?pdf=...` (both URL-encoded from background.js
 * and raw regexSubstitution from Chrome 128+ MV3 declarativeNetRequest, preserving nested query params!)
 * or `#pdf=...`.
 */
export function parseInterceptedPdfUrl(locationHref: string): string | null {
  try {
    const hashIdx = locationHref.indexOf("#");
    const beforeHash = hashIdx >= 0 ? locationHref.slice(0, hashIdx) : locationHref;
    const hashPart = hashIdx >= 0 ? locationHref.slice(hashIdx) : "";

    const qIdx = beforeHash.indexOf("?pdf=");
    if (qIdx >= 0) {
      const rawTail = beforeHash.slice(qIdx + 5).trim();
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
 * Fetches raw PDF bytes directly via Chrome Extension permissions (supports institutional cookies,
 * university portals, any HTTPS host, and file:// URLs with "Allow access to file URLs" enabled).
 * Falls back to direct fetch() when called from an extension page with host_permissions.
 */
export async function fetchPdfBytesInExtension(rawUrl: string): Promise<{ bytes: Uint8Array; finalUrl: string; filename: string }> {
  // Append bypass hash so our own DNR/webRequest interceptor NEVER redirects this programmatic fetch!
  const fetchUrl = rawUrl.startsWith("http") ? buildRawBypassUrl(rawUrl) : rawUrl;
  const res = await fetch(fetchUrl, {
    credentials: rawUrl.startsWith("http") ? "include" : "omit",
    headers: rawUrl.startsWith("http")
      ? {
          Accept: "application/pdf,*/*;q=0.9",
          "X-Scientifica-Fetch": "1",
        }
      : undefined,
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} while loading ${rawUrl}`);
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
    : inferPdfFilenameFromUrl(res.url || rawUrl);
  return {
    bytes,
    finalUrl: res.url || rawUrl,
    filename: filename.toLowerCase().endsWith(".pdf") ? filename : `${filename}.pdf`,
  };
}
