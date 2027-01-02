// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Scientifica MV3 Chrome Extension Service Worker:
// - Automatic full-browser PDF takeover (HTTP/HTTPS Content-Type: application/pdf, .pdf octet-streams, and local file:///*.pdf)
// - Respects Content-Disposition: attachment (never hijacks file downloads) & #scientifica-bypass=1 escape hatch
// - Context menus & popup bridge for the bundled full Scientifica Research Workbench (app/index.html)

const BYPASS_TOKEN = "scientifica-bypass=1";
const STORAGE_KEY_AUTO = "autoInterceptPdfs";
const DNR_RULE_IDS = [100, 101, 102];

let autoInterceptEnabled = true;
const recentRedirects = new Map(); // tabId -> { url, ts } to prevent redirect loops

/**
 * Registers synchronous Chrome 128+ MV3 declarativeNetRequest responseHeaders rules
 * so main-frame HTTP/HTTPS PDF responses redirect straight to Scientifica at 0ms latency
 * BEFORE Chrome's built-in PDF viewer plugin ever activates.
 */
async function syncDeclarativePdfRules(enabled) {
  if (!chrome.declarativeNetRequest?.updateDynamicRules) return;
  try {
    if (!enabled) {
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: DNR_RULE_IDS,
      });
      return;
    }
    const viewerBase = chrome.runtime.getURL("app/index.html");
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: DNR_RULE_IDS,
      addRules: [
        {
          id: 100,
          priority: 10,
          action: { type: "allow" },
          condition: {
            urlFilter: `*${BYPASS_TOKEN}*`,
            resourceTypes: ["main_frame"],
          },
        },
        {
          id: 101,
          priority: 5,
          action: {
            type: "redirect",
            redirect: {
              regexSubstitution: `${viewerBase}?pdf=\\0`,
            },
          },
          condition: {
            regexFilter: "^https?://.*",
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
              regexSubstitution: `${viewerBase}?pdf=\\0`,
            },
          },
          condition: {
            regexFilter: "^https?://[^?#]+\\.[Pp][Dd][Ff]([?#].*)?$",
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
      ],
    });
  } catch {
    // Older Chromium (<128) falls back cleanly to Layer 2 (webRequest.onHeadersReceived) + Layer 3 (content-pdf-detect.js)
  }
}

async function loadSettings() {
  try {
    const res = await chrome.storage.local.get({ [STORAGE_KEY_AUTO]: true });
    autoInterceptEnabled = res[STORAGE_KEY_AUTO] !== false;
  } catch {
    autoInterceptEnabled = true;
  }
  await syncDeclarativePdfRules(autoInterceptEnabled);
  updateBadge();
}

function updateBadge() {
  try {
    chrome.action.setBadgeText({ text: autoInterceptEnabled ? "PDF" : "OFF" });
    chrome.action.setBadgeBackgroundColor({ color: autoInterceptEnabled ? "#eb1000" : "#6e6e6e" });
  } catch {
    // ignore badge errors during worker cold boot
  }
}

function getViewerUrl(pdfUrl) {
  const base = chrome.runtime.getURL("app/index.html");
  return `${base}?pdf=${encodeURIComponent(pdfUrl)}`;
}

function isBypassedUrl(url) {
  if (!url) return true;
  if (url.startsWith("chrome-extension://") || url.startsWith("chrome://") || url.startsWith("edge://")) {
    return true;
  }
  if (url.includes(BYPASS_TOKEN)) return true;
  return false;
}

function isPdfHeaderMatch(url, responseHeaders) {
  if (!Array.isArray(responseHeaders)) return false;
  let contentType = "";
  let contentDisposition = "";
  for (const h of responseHeaders) {
    const name = (h.name || "").toLowerCase();
    const val = (h.value || "").toLowerCase();
    if (name === "content-type") contentType = val;
    else if (name === "content-disposition") contentDisposition = val;
  }
  // Never hijack explicit file downloads ("Save as" attachments)
  if (/^\s*attachment\b/i.test(contentDisposition)) return false;

  if (contentType.includes("application/pdf") || contentType.includes("application/x-pdf")) {
    return true;
  }
  // Some academic repositories serve PDFs as application/octet-stream
  if (contentType.includes("application/octet-stream")) {
    const cleanUrl = url.split(/[?#]/)[0].toLowerCase();
    if (cleanUrl.endsWith(".pdf") || /\.pdf\b/i.test(contentDisposition)) {
      return true;
    }
  }
  return false;
}

function redirectTabToScientifica(tabId, pdfUrl) {
  if (tabId < 0 || !autoInterceptEnabled || isBypassedUrl(pdfUrl)) return;
  const now = Date.now();
  const prev = recentRedirects.get(tabId);
  if (prev && prev.url === pdfUrl && now - prev.ts < 2500) return;
  recentRedirects.set(tabId, { url: pdfUrl, ts: now });
  if (recentRedirects.size > 100) {
    for (const [k, v] of recentRedirects.entries()) {
      if (now - v.ts > 10000) recentRedirects.delete(k);
    }
  }
  const viewerUrl = getViewerUrl(pdfUrl);
  chrome.tabs.update(tabId, { url: viewerUrl }).catch(() => {});
}

// Layer 1: Intercept EVERY HTTP/HTTPS main-frame PDF navigation via response headers
chrome.webRequest.onHeadersReceived.addListener(
  (details) => {
    if (!autoInterceptEnabled) return;
    if (details.type !== "main_frame" || details.tabId < 0) return;
    if (details.method !== "GET") return;
    if (details.statusCode < 200 || details.statusCode >= 300) return;
    if (isBypassedUrl(details.url)) return;
    if (isPdfHeaderMatch(details.url, details.responseHeaders)) {
      redirectTabToScientifica(details.tabId, details.url);
    }
  },
  { urls: ["http://*/*", "https://*/*"], types: ["main_frame"] },
  ["responseHeaders"]
);

// Layer 2: Intercept local file:///*.pdf opened in Chrome (when user grants "Allow access to file URLs")
chrome.webNavigation.onBeforeNavigate.addListener(
  (details) => {
    if (!autoInterceptEnabled) return;
    if (details.frameId !== 0 || details.tabId < 0) return;
    if (isBypassedUrl(details.url)) return;
    const lower = details.url.split(/[?#]/)[0].toLowerCase();
    if (lower.startsWith("file://") && lower.endsWith(".pdf")) {
      redirectTabToScientifica(details.tabId, details.url);
    }
  }
);

// Context Menus: Right-click any link or page to open in Scientifica PDF Studio / Workbench
function setupContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "scientifica-open-pdf-link",
      title: "Open PDF in Scientifica Studio",
      contexts: ["link"],
    });
    chrome.contextMenus.create({
      id: "scientifica-open-workbench",
      title: "Open Scientifica Research Workbench",
      contexts: ["page", "action"],
    });
  });
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "scientifica-open-pdf-link" && info.linkUrl) {
    chrome.tabs.create({ url: getViewerUrl(info.linkUrl) });
  } else if (info.menuItemId === "scientifica-open-workbench") {
    const pageUrl = tab?.url || "";
    if (pageUrl && pageUrl.split(/[?#]/)[0].toLowerCase().endsWith(".pdf") && !isBypassedUrl(pageUrl)) {
      chrome.tabs.create({ url: getViewerUrl(pageUrl) });
    } else {
      chrome.tabs.create({ url: chrome.runtime.getURL("app/index.html") });
    }
  }
});

// Message bridge for popup.js & content-pdf-detect.js
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== "object") return false;

  if (msg.type === "GET_SETTINGS") {
    chrome.storage.local.get({ [STORAGE_KEY_AUTO]: true }).then((res) => {
      autoInterceptEnabled = res[STORAGE_KEY_AUTO] !== false;
      sendResponse({ autoInterceptPdfs: autoInterceptEnabled, extensionId: chrome.runtime.id });
    });
    return true;
  }

  if (msg.type === "SET_SETTINGS") {
    autoInterceptEnabled = Boolean(msg.autoInterceptPdfs);
    chrome.storage.local.set({ [STORAGE_KEY_AUTO]: autoInterceptEnabled }).then(async () => {
      await syncDeclarativePdfRules(autoInterceptEnabled);
      updateBadge();
      sendResponse({ ok: true, autoInterceptPdfs: autoInterceptEnabled });
    });
    return true;
  }

  if (msg.type === "CONTENT_PDF_DETECTED") {
    if (autoInterceptEnabled && sender?.tab?.id >= 0 && typeof msg.url === "string") {
      redirectTabToScientifica(sender.tab.id, msg.url);
    }
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === "OPEN_PDF_IN_SCIENTIFICA" && typeof msg.url === "string") {
    chrome.tabs.create({ url: getViewerUrl(msg.url) });
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === "OPEN_WORKBENCH") {
    const hash = typeof msg.hash === "string" ? msg.hash : "";
    chrome.tabs.create({ url: `${chrome.runtime.getURL("app/index.html")}${hash}` });
    sendResponse({ ok: true });
    return false;
  }

  return false;
});

chrome.runtime.onInstalled.addListener(() => {
  void loadSettings();
  setupContextMenus();
});

chrome.runtime.onStartup.addListener(() => {
  void loadSettings();
});

void loadSettings();
