// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Scientifica Chrome Extension Popup Controller v7.9.

const WEB_APP_BASE = "https://app.scientifica.aulenor.com";

let bridgeBase = "http://127.0.0.1:23119";
let extracted = { url: "", pdfUrl: "", abstractText: "", arxivID: "" };
let detectedPdfUrl = "";
let extensionId = "";
let activeHost = "";
let excludedDomains = [];
let activeWindowId;

const $ = (id) => document.getElementById(id);
const setStatus = (msg) => { $("status").textContent = msg; };

function updateSiteExclusionUi() {
  if (!activeHost) return;
  const bar = $("siteExclusionBar");
  bar.classList.remove("hidden");
  $("siteHostLabel").textContent = activeHost;
  const isExcluded = excludedDomains.some((d) => activeHost === d || activeHost.endsWith(`.${d}`));
  const btn = $("toggleSiteExclude");
  btn.textContent = isExcluded ? "Resume on site" : "Pause on site";
}

async function initSettings() {
  try {
    const res = await chrome.runtime.sendMessage({ type: "GET_SETTINGS" });
    $("autoIntercept").checked = res?.autoInterceptPdfs !== false;
    extensionId = res?.extensionId || chrome.runtime.id || "";
    excludedDomains = Array.isArray(res?.excludedDomains) ? res.excludedDomains : [];
    if (res?.desktopBridgeUrl) bridgeBase = res.desktopBridgeUrl;
    updateSiteExclusionUi();
  } catch {
    $("autoIntercept").checked = true;
  }
}

$("autoIntercept").addEventListener("change", async (e) => {
  const checked = Boolean(e.target.checked);
  await chrome.runtime.sendMessage({ type: "SET_SETTINGS", autoInterceptPdfs: checked });
  setStatus(checked ? "Scientifica now takes over all PDFs in Chrome." : "PDF takeover paused (Chrome default viewer active).");
});

$("toggleSiteExclude").addEventListener("click", async () => {
  if (!activeHost) return;
  const res = await chrome.runtime.sendMessage({ type: "TOGGLE_DOMAIN_EXCLUSION", domain: activeHost });
  if (res?.ok) {
    excludedDomains = res.excludedDomains || [];
    updateSiteExclusionUi();
    setStatus(res.excluded ? `Paused PDF takeover on ${activeHost}.` : `Resumed PDF takeover on ${activeHost}.`);
  }
});

$("openWorkbench").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "OPEN_WORKBENCH" });
  window.close();
});

$("openSidePanel").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "OPEN_SIDE_PANEL", windowId: activeWindowId });
  window.close();
});

$("openCurrentPdf").addEventListener("click", () => {
  if (!detectedPdfUrl) return;
  chrome.runtime.sendMessage({
    type: "OPEN_PDF_IN_SCIENTIFICA",
    url: detectedPdfUrl,
    title: $("title").value.trim(),
    doi: $("doi").value.trim(),
  });
  window.close();
});

$("openOptions").addEventListener("click", (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
  window.close();
});

$("enableFileUrls").addEventListener("click", (e) => {
  e.preventDefault();
  const id = extensionId || chrome.runtime.id;
  chrome.tabs.create({ url: `chrome://extensions/?id=${id}` });
  window.close();
});

async function checkBridge() {
  const badge = $("bridgeBadge");
  try {
    const res = await fetch(`${bridgeBase}/health`);
    if (res.ok) {
      const data = await res.json();
      badge.textContent = `Desktop Bridge (${data.publications ?? 0})`;
      return true;
    }
  } catch {
    // bridge offline — extension offline vault is always available!
  }
  badge.textContent = "Extension Offline Vault";
  return false;
}

async function inspectActiveTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url) return;
    activeWindowId = tab.windowId;
    const url = tab.url;
    extracted.url = url;

    if (url.startsWith("http://") || url.startsWith("https://")) {
      activeHost = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
      updateSiteExclusionUi();
    }

    if (url.split(/[?#]/)[0].toLowerCase().endsWith(".pdf") && !url.startsWith("chrome-extension://")) {
      detectedPdfUrl = url;
      $("openCurrentPdf").textContent = "Open This PDF in Scientifica Studio";
      $("openCurrentPdf").classList.remove("hidden");
    }

    if (url.startsWith("http://") || url.startsWith("https://")) {
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["extractor.js"],
      });
      const meta = results?.[0]?.result;
      if (meta) {
        extracted = meta;
        $("title").value = meta.title || "";
        $("authors").value = Array.isArray(meta.authors) ? meta.authors.join("; ") : "";
        $("venue").value = meta.venue || "";
        $("year").value = meta.year || new Date().getFullYear();
        $("doi").value = meta.doi || meta.arxivID || "";
        if (meta.pdfUrl) {
          detectedPdfUrl = meta.pdfUrl;
          $("openCurrentPdf").textContent = "Open Paper PDF in Scientifica Studio";
          $("openCurrentPdf").classList.remove("hidden");
        }
      }
    }
  } catch {
    // Non-scriptable tab
  }
}

function buildPayload() {
  const doiOrArxiv = $("doi").value.trim();
  const isDoi = doiOrArxiv.startsWith("10.");
  return {
    title: $("title").value.trim(),
    authors: $("authors").value.split(";").map((s) => s.trim()).filter(Boolean),
    year: Number($("year").value) || new Date().getFullYear(),
    venue: $("venue").value.trim() || "Web Clip",
    doi: isDoi ? doiOrArxiv : "",
    arxivID: !isDoi && doiOrArxiv ? doiOrArxiv : extracted.arxivID || "",
    url: extracted.url || "",
    pdfUrl: extracted.pdfUrl || detectedPdfUrl || "",
    abstractText: extracted.abstractText || "",
    tags: $("tags").value.split(",").map((s) => s.trim()).filter(Boolean),
  };
}

$("saveExtension").addEventListener("click", () => {
  const payload = buildPayload();
  if (!payload.title) { setStatus("Enter a paper title first."); return; }
  const compact = { ...payload, authors: payload.authors.join("; ") };
  const hash = `#import=${encodeURIComponent(JSON.stringify(compact))}`;
  chrome.runtime.sendMessage({ type: "OPEN_WORKBENCH", hash });
  window.close();
});

$("saveLocal").addEventListener("click", async () => {
  const payload = buildPayload();
  if (!payload.title) { setStatus("Enter a paper title first."); return; }
  $("saveLocal").disabled = true;
  setStatus("Saving to local SQLite library…");
  try {
    const res = await fetch(`${bridgeBase}/api/clip`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    setStatus(`Saved as @${data.citekey} in local SQLite library.`);
  } catch {
    setStatus("Desktop bridge offline — click 'Save to Scientifica' to save inside Chrome!");
  } finally {
    $("saveLocal").disabled = false;
  }
});

$("saveWeb").addEventListener("click", () => {
  const payload = buildPayload();
  if (!payload.title) { setStatus("Enter a paper title first."); return; }
  const compact = { ...payload, authors: payload.authors.join("; ") };
  const target = `${WEB_APP_BASE}/#import=${encodeURIComponent(JSON.stringify(compact))}`;
  chrome.tabs.create({ url: target });
  window.close();
});

void initSettings().then(() => checkBridge());
void inspectActiveTab();
