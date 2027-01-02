// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Scientifica MV3 Chrome Extension Service Worker:
// - Synchronous Chrome 128+ declarativeNetRequest responseHeaders PDF interception + webRequest & file:// fallbacks
// - Tab-scoped session bypass rules for "Open Raw PDF" (zero URL mutation, preserves signed S3/CloudFront URLs!)
// - Per-domain exclusion list, Chrome Side Panel, Omnibox (`sci <query>`), keyboard commands & context menus

import {
  DEFAULT_SETTINGS,
  DNR_STATIC_RULE_IDS,
  buildDnrPdfRules,
  buildTabBypassSessionRule,
  classifyOmniboxInput,
  isBypassedUrl,
  isPdfHeaderMatch,
  normalizeDomainEntry,
  normalizeExcludedDomains,
} from "./pdfRules.js";

let settings = { ...DEFAULT_SETTINGS };
const recentRedirects = new Map(); // tabId -> { url, ts }
const bypassedTabs = new Map();    // tabId -> { url, ruleId, expiresAt }

async function loadSettings() {
  try {
    const stored = await chrome.storage.local.get(DEFAULT_SETTINGS);
    settings = {
      ...DEFAULT_SETTINGS,
      ...stored,
      excludedDomains: normalizeExcludedDomains(stored.excludedDomains),
    };
  } catch {
    settings = { ...DEFAULT_SETTINGS };
  }
  await syncDeclarativePdfRules();
  updateBadge();
}

function updateBadge() {
  try {
    chrome.action.setBadgeText({ text: settings.autoInterceptPdfs ? "PDF" : "OFF" });
    chrome.action.setBadgeBackgroundColor({
      color: settings.autoInterceptPdfs ? "#eb1000" : "#6e6e6e",
    });
  } catch {
    // ignore during worker cold start
  }
}

async function syncDeclarativePdfRules() {
  if (!chrome.declarativeNetRequest?.updateDynamicRules) return;
  try {
    if (!settings.autoInterceptPdfs) {
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: DNR_STATIC_RULE_IDS,
      });
      return;
    }
    const viewerBase = chrome.runtime.getURL("app/index.html");
    const addRules = buildDnrPdfRules(viewerBase, settings.excludedDomains);
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: DNR_STATIC_RULE_IDS,
      addRules,
    });
  } catch {
    // Chromium <128 falls back smoothly to webRequest.onHeadersReceived + content-pdf-detect.js
  }
}

function getViewerUrl(pdfUrl, extraParams = {}) {
  const base = chrome.runtime.getURL("app/index.html");
  const extras = Object.entries(extraParams)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
  return extras
    ? `${base}?${extras}&pdf=${encodeURIComponent(pdfUrl)}`
    : `${base}?pdf=${encodeURIComponent(pdfUrl)}`;
}

function isTabTemporarilyBypassed(tabId, url) {
  const entry = bypassedTabs.get(tabId);
  if (!entry) return false;
  if (Date.now() > entry.expiresAt) {
    bypassedTabs.delete(tabId);
    if (entry.ruleId && chrome.declarativeNetRequest?.updateSessionRules) {
      chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [entry.ruleId] }).catch(() => {});
    }
    return false;
  }
  return entry.url.split("#")[0] === String(url || "").split("#")[0];
}

async function openRawPdfBypassedInTab(tabId, rawUrl) {
  const cleanUrl = String(rawUrl || "").replace(/#scientifica-bypass=1$/i, "");
  if (!cleanUrl) return;
  const { ruleId, rule } = buildTabBypassSessionRule(tabId, cleanUrl);
  bypassedTabs.set(tabId, { url: cleanUrl, ruleId, expiresAt: Date.now() + 20_000 });
  if (chrome.declarativeNetRequest?.updateSessionRules) {
    try {
      await chrome.declarativeNetRequest.updateSessionRules({
        removeRuleIds: [ruleId],
        addRules: [rule],
      });
    } catch {
      // non-fatal
    }
  }
  await chrome.tabs.update(tabId, { url: cleanUrl }).catch(() => {});
}

function redirectTabToScientifica(tabId, pdfUrl) {
  if (tabId < 0 || !settings.autoInterceptPdfs) return;
  if (isTabTemporarilyBypassed(tabId, pdfUrl)) return;
  if (isBypassedUrl(pdfUrl, settings.excludedDomains)) return;

  const now = Date.now();
  const prev = recentRedirects.get(tabId);
  if (prev && prev.url === pdfUrl && now - prev.ts < 2500) return;
  recentRedirects.set(tabId, { url: pdfUrl, ts: now });
  if (recentRedirects.size > 100) {
    for (const [k, v] of recentRedirects.entries()) {
      if (now - v.ts > 10_000) recentRedirects.delete(k);
    }
  }

  const viewerUrl = getViewerUrl(pdfUrl, {
    autosave: settings.autoSaveInterceptedPdfs ? "1" : "0",
  });
  chrome.tabs.update(tabId, { url: viewerUrl }).catch(() => {});
}

// Layer 2: HTTP/HTTPS response header observer (catches streams on Chromium <128 or dynamic redirects)
chrome.webRequest.onHeadersReceived.addListener(
  (details) => {
    if (!settings.autoInterceptPdfs) return;
    if (details.type !== "main_frame" || details.tabId < 0) return;
    if (details.method !== "GET") return;
    if (details.statusCode < 200 || details.statusCode >= 300) return;
    if (isTabTemporarilyBypassed(details.tabId, details.url)) return;
    if (isBypassedUrl(details.url, settings.excludedDomains)) return;
    if (isPdfHeaderMatch(details.url, details.responseHeaders)) {
      redirectTabToScientifica(details.tabId, details.url);
    }
  },
  { urls: ["http://*/*", "https://*/*"], types: ["main_frame"] },
  ["responseHeaders"]
);

// Layer 3: Local file:///*.pdf interception (requires "Allow access to file URLs")
chrome.webNavigation.onBeforeNavigate.addListener((details) => {
  if (!settings.autoInterceptPdfs || !settings.interceptFileUrls) return;
  if (details.frameId !== 0 || details.tabId < 0) return;
  if (isTabTemporarilyBypassed(details.tabId, details.url)) return;
  if (isBypassedUrl(details.url, settings.excludedDomains)) return;
  const lower = details.url.split(/[?#]/)[0].toLowerCase();
  if (lower.startsWith("file://") && lower.endsWith(".pdf")) {
    redirectTabToScientifica(details.tabId, details.url);
  }
});

// Clean up tab-scoped session bypass rules when a tab closes
chrome.tabs.onRemoved.addListener((tabId) => {
  const entry = bypassedTabs.get(tabId);
  if (entry) {
    bypassedTabs.delete(tabId);
    if (entry.ruleId && chrome.declarativeNetRequest?.updateSessionRules) {
      chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [entry.ruleId] }).catch(() => {});
    }
  }
  recentRedirects.delete(tabId);
});

// Context Menus: Right-click any link, selection, or page
function setupContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "scientifica-open-pdf-link",
      title: "Open PDF in Scientifica Studio",
      contexts: ["link"],
    });
    chrome.contextMenus.create({
      id: "scientifica-search-selection",
      title: "Search \"%s\" in Scientifica Literature",
      contexts: ["selection"],
    });
    chrome.contextMenus.create({
      id: "scientifica-open-sidepanel",
      title: "Open Scientifica Side Panel",
      contexts: ["page", "action"],
    });
    chrome.contextMenus.create({
      id: "scientifica-open-workbench",
      title: "Open Scientifica Research Workbench",
      contexts: ["page", "action"],
    });
  });
}

function openSidePanelOrTab(windowId) {
  if (windowId !== undefined && chrome.sidePanel?.open) {
    return chrome.sidePanel.open({ windowId }).then(
      () => true,
      () => {
        chrome.tabs.create({ url: chrome.runtime.getURL("app/index.html") });
        return false;
      }
    );
  }
  const mozSidebar = globalThis.browser?.sidebarAction;
  if (mozSidebar?.open) {
    return Promise.resolve(mozSidebar.open()).then(
      () => true,
      () => {
        chrome.tabs.create({ url: chrome.runtime.getURL("app/index.html") });
        return false;
      }
    );
  }
  chrome.tabs.create({ url: chrome.runtime.getURL("app/index.html") });
  return Promise.resolve(false);
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "scientifica-open-pdf-link" && info.linkUrl) {
    chrome.tabs.create({ url: getViewerUrl(info.linkUrl) });
  } else if (info.menuItemId === "scientifica-search-selection" && info.selectionText) {
    const q = encodeURIComponent(info.selectionText.trim().slice(0, 180));
    chrome.tabs.create({ url: `${chrome.runtime.getURL("app/index.html")}?action=search&q=${q}` });
  } else if (info.menuItemId === "scientifica-open-sidepanel") {
    void openSidePanelOrTab(tab?.windowId);
  } else if (info.menuItemId === "scientifica-open-workbench") {
    const pageUrl = tab?.url || "";
    if (pageUrl && pageUrl.split(/[?#]/)[0].toLowerCase().endsWith(".pdf") && !isBypassedUrl(pageUrl)) {
      chrome.tabs.create({ url: getViewerUrl(pageUrl) });
    } else {
      chrome.tabs.create({ url: chrome.runtime.getURL("app/index.html") });
    }
  }
});

// Keyboard commands (Alt+Shift+S = Side Panel / Sidebar, Alt+Shift+W = Open Workbench)
chrome.commands?.onCommand?.addListener(async (command) => {
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (command === "open-side-panel") {
    void openSidePanelOrTab(activeTab?.windowId);
  } else if (command === "open-workbench") {
    chrome.tabs.create({ url: chrome.runtime.getURL("app/index.html") });
  }
});

// Chrome Omnibox (`sci <DOI | arXiv | PDF URL | search query>`)
chrome.omnibox?.setDefaultSuggestion?.({
  description: "Scientifica: Search papers, resolve DOI / arXiv ID, or open PDF URL",
});

chrome.omnibox?.onInputChanged?.((text, suggest) => {
  const parsed = classifyOmniboxInput(text);
  const items = [];
  if (parsed.kind === "doi") {
    items.push({ content: `doi:${parsed.value}`, description: `Resolve DOI ${parsed.value} in Scientifica` });
  } else if (parsed.kind === "arxiv") {
    items.push({ content: `arxiv:${parsed.value}`, description: `Open arXiv:${parsed.value} PDF in Scientifica Studio` });
  } else if (parsed.kind === "pdf_url") {
    items.push({ content: parsed.value, description: `Open PDF directly in Scientifica Studio` });
  } else if (parsed.value) {
    items.push({ content: `search:${parsed.value}`, description: `Search OpenAlex, arXiv & Europe PMC for "${parsed.value}"` });
    items.push({ content: `library:${parsed.value}`, description: `Open Scientifica Library filtered by "${parsed.value}"` });
  }
  suggest(items);
});

chrome.omnibox?.onInputEntered?.((text, disposition) => {
  const base = chrome.runtime.getURL("app/index.html");
  let targetUrl = base;
  if (text.startsWith("doi:")) {
    targetUrl = `${base}?resolve=${encodeURIComponent(text.slice(4))}`;
  } else if (text.startsWith("arxiv:")) {
    targetUrl = getViewerUrl(`https://arxiv.org/pdf/${encodeURIComponent(text.slice(6))}.pdf`);
  } else if (text.startsWith("search:")) {
    targetUrl = `${base}?action=search&q=${encodeURIComponent(text.slice(7))}`;
  } else if (text.startsWith("library:")) {
    targetUrl = `${base}?q=${encodeURIComponent(text.slice(8))}`;
  } else {
    const parsed = classifyOmniboxInput(text);
    if (parsed.kind === "doi") targetUrl = `${base}?resolve=${encodeURIComponent(parsed.value)}`;
    else if (parsed.kind === "arxiv") targetUrl = getViewerUrl(`https://arxiv.org/pdf/${encodeURIComponent(parsed.value)}.pdf`);
    else if (parsed.kind === "pdf_url") targetUrl = getViewerUrl(parsed.value);
    else if (parsed.value) targetUrl = `${base}?action=search&q=${encodeURIComponent(parsed.value)}`;
  }
  if (disposition === "currentTab") {
    chrome.tabs.update({ url: targetUrl });
  } else {
    chrome.tabs.create({ url: targetUrl });
  }
});

// Unified Message Bridge for popup.js, options.js, scholar-pill.js, content-pdf-detect.js & app/index.html
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== "object") return false;

  if (msg.type === "GET_SETTINGS") {
    Promise.all([
      chrome.storage.local.get(DEFAULT_SETTINGS),
      new Promise((resolve) => {
        if (chrome.extension?.isAllowedFileSchemeAccess) {
          chrome.extension.isAllowedFileSchemeAccess((allowed) => resolve(Boolean(allowed)));
        } else {
          resolve(false);
        }
      }),
    ]).then(([stored, fileAccessAllowed]) => {
      settings = {
        ...DEFAULT_SETTINGS,
        ...stored,
        excludedDomains: normalizeExcludedDomains(stored.excludedDomains),
      };
      sendResponse({
        ...settings,
        extensionId: chrome.runtime.id,
        fileAccessAllowed,
      });
    });
    return true;
  }

  if (msg.type === "SET_SETTINGS") {
    const patch = {};
    if ("autoInterceptPdfs" in msg) patch.autoInterceptPdfs = Boolean(msg.autoInterceptPdfs);
    if ("interceptFileUrls" in msg) patch.interceptFileUrls = Boolean(msg.interceptFileUrls);
    if ("showScholarPill" in msg) patch.showScholarPill = Boolean(msg.showScholarPill);
    if ("autoSaveInterceptedPdfs" in msg) patch.autoSaveInterceptedPdfs = Boolean(msg.autoSaveInterceptedPdfs);
    if (typeof msg.defaultTheme === "string") patch.defaultTheme = msg.defaultTheme;
    if (typeof msg.defaultZoom === "string") patch.defaultZoom = msg.defaultZoom;
    if (typeof msg.desktopBridgeUrl === "string") patch.desktopBridgeUrl = msg.desktopBridgeUrl.trim() || DEFAULT_SETTINGS.desktopBridgeUrl;
    if (Array.isArray(msg.excludedDomains)) patch.excludedDomains = normalizeExcludedDomains(msg.excludedDomains);

    settings = { ...settings, ...patch };
    chrome.storage.local.set(patch).then(async () => {
      await syncDeclarativePdfRules();
      updateBadge();
      sendResponse({ ok: true, settings });
    });
    return true;
  }

  if (msg.type === "TOGGLE_DOMAIN_EXCLUSION" && typeof msg.domain === "string") {
    const dom = normalizeDomainEntry(msg.domain);
    if (!dom) {
      sendResponse({ ok: false });
      return false;
    }
    const exists = settings.excludedDomains.includes(dom);
    const nextList = exists
      ? settings.excludedDomains.filter((d) => d !== dom)
      : normalizeExcludedDomains([...settings.excludedDomains, dom]);
    settings = { ...settings, excludedDomains: nextList };
    chrome.storage.local.set({ excludedDomains: nextList }).then(async () => {
      await syncDeclarativePdfRules();
      sendResponse({ ok: true, excluded: !exists, excludedDomains: nextList });
    });
    return true;
  }

  if (msg.type === "OPEN_RAW_PDF_IN_TAB" && typeof msg.url === "string") {
    const targetTabId = sender?.tab?.id;
    if (typeof targetTabId === "number" && targetTabId >= 0) {
      openRawPdfBypassedInTab(targetTabId, msg.url).then(() => sendResponse({ ok: true }));
      return true;
    }
    chrome.tabs.create({ url: msg.url }).then(() => sendResponse({ ok: true }));
    return true;
  }

  if (msg.type === "CONTENT_PDF_DETECTED") {
    if (settings.autoInterceptPdfs && sender?.tab?.id >= 0 && typeof msg.url === "string") {
      redirectTabToScientifica(sender.tab.id, msg.url);
    }
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === "OPEN_PDF_IN_SCIENTIFICA" && typeof msg.url === "string") {
    const extra = {};
    if (typeof msg.title === "string" && msg.title) extra.title = msg.title;
    if (typeof msg.doi === "string" && msg.doi) extra.doi = msg.doi;
    chrome.tabs.create({ url: getViewerUrl(msg.url, extra) });
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === "OPEN_WORKBENCH") {
    const hash = typeof msg.hash === "string" ? msg.hash : "";
    const query = typeof msg.query === "string" ? msg.query : "";
    chrome.tabs.create({ url: `${chrome.runtime.getURL("app/index.html")}${query}${hash}` });
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === "OPEN_SIDE_PANEL") {
    const winId = msg.windowId ?? sender?.tab?.windowId;
    openSidePanelOrTab(winId).then((ok) => sendResponse({ ok }));
    return true;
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
