// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Native Web Platform API Integrations (Persistent Storage, App Badging, Screen Wake Lock, Web Share Target).
// Every API degrades cleanly with zero errors on browsers that don't expose it.

export interface SharedWebPayload {
  title: string;
  url: string;
  doi?: string;
  arxivID?: string;
  notes: string;
}

/** Requests durable browser storage so IndexedDB PDFs are protected from automatic cache eviction. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    const storage = navigator?.storage;
    if (!storage || typeof storage.persist !== "function") return false;
    if (typeof storage.persisted === "function" && (await storage.persisted())) return true;
    return await storage.persist();
  } catch {
    return false;
  }
}

/** Updates the installed PWA icon badge (macOS Dock, Windows Taskbar, Android Home Screen) with Reading Queue count. */
export async function updateAppBadge(count: number): Promise<void> {
  try {
    const nav = navigator as Navigator & {
      setAppBadge?: (contents?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    if (count > 0 && typeof nav.setAppBadge === "function") {
      await nav.setAppBadge(count);
    } else if (count <= 0 && typeof nav.clearAppBadge === "function") {
      await nav.clearAppBadge();
    }
  } catch {
    // ignore unsupported badge APIs
  }
}

/** Acquires a Screen Wake Lock while reading in PDF Zen Focus Mode and returns a safe release callback. */
export async function acquireScreenWakeLock(): Promise<() => void> {
  try {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    if (!nav.wakeLock || typeof nav.wakeLock.request !== "function") return () => {};
    const sentinel = await nav.wakeLock.request("screen");
    return () => {
      sentinel.release().catch(() => {});
    };
  } catch {
    return () => {};
  }
}

/** Parses Web Share Target query params (`/?share_title=...&share_text=...&share_url=...`) into a clipped paper payload. */
export function parseWebShareTargetParams(search: string): SharedWebPayload | null {
  if (!search || (!search.includes("share_title=") && !search.includes("share_text=") && !search.includes("share_url="))) {
    return null;
  }
  const params = new URLSearchParams(search);
  const rawTitle = (params.get("share_title") || "").trim();
  const rawText = (params.get("share_text") || "").trim();
  const rawUrl = (params.get("share_url") || "").trim();
  const combined = `${rawTitle} ${rawText} ${rawUrl}`.trim();
  if (!combined) return null;

  const doiMatch = combined.match(/\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/);
  const arxivMatch = combined.match(/arxiv\.org\/(?:abs|pdf|html)\/([0-9]{4}\.[0-9]{4,5}(?:v\d+)?)/i)
    || combined.match(/\barxiv:\s*([0-9]{4}\.[0-9]{4,5}(?:v\d+)?)/i);
  const urlMatch = rawUrl || (rawText.match(/https?:\/\/\S+/)?.[0] ?? "");
  const title = rawTitle || rawText.replace(/https?:\/\/\S+/g, "").trim() || urlMatch || "Shared Research Item";

  return {
    title: title.slice(0, 240),
    url: urlMatch,
    doi: doiMatch ? doiMatch[1]!.replace(/[.,;)\]]+$/, "") : undefined,
    arxivID: arxivMatch ? arxivMatch[1]! : undefined,
    notes: [urlMatch ? `Shared URL: ${urlMatch}` : "", rawText && rawText !== title ? rawText : ""].filter(Boolean).join("\n"),
  };
}
