// Copyright (c) 2026 Aulenor LLC. All rights reserved.
const BRIDGE_BASE = "http://127.0.0.1:23119";
const WEB_APP_BASE = "https://app.scientifica.aulenor.com";

let extracted = { url: "", pdfUrl: "", abstractText: "", arxivID: "" };

const $ = (id) => document.getElementById(id);
const setStatus = (msg) => { $("status").textContent = msg; };

async function checkBridge() {
  const badge = $("bridgeBadge");
  try {
    const res = await fetch(`${BRIDGE_BASE}/health`);
    if (res.ok) {
      const data = await res.json();
      badge.textContent = `Local Bridge (${data.publications ?? 0} papers)`;
      badge.classList.remove("off");
      return true;
    }
  } catch {
    // bridge offline
  }
  badge.textContent = "Bridge offline (Web PWA ready)";
  badge.classList.add("off");
  return false;
}

async function extractFromActiveTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["extractor.js"],
    });
    const meta = results?.[0]?.result;
    if (!meta) return;
    extracted = meta;
    $("title").value = meta.title || "";
    $("authors").value = Array.isArray(meta.authors) ? meta.authors.join("; ") : "";
    $("venue").value = meta.venue || "";
    $("year").value = meta.year || new Date().getFullYear();
    $("doi").value = meta.doi || meta.arxivID || "";
  } catch (err) {
    setStatus(`Could not inspect tab: ${err?.message || err}`);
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
    pdfUrl: extracted.pdfUrl || "",
    abstractText: extracted.abstractText || "",
    tags: $("tags").value.split(",").map((s) => s.trim()).filter(Boolean),
  };
}

$("saveLocal").addEventListener("click", async () => {
  const payload = buildPayload();
  if (!payload.title) { setStatus("Enter a paper title first."); return; }
  $("saveLocal").disabled = true;
  setStatus("Saving to local Scientifica library…");
  try {
    const res = await fetch(`${BRIDGE_BASE}/api/clip`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    setStatus(`Saved as @${data.citekey} into local SQLite library.`);
  } catch (err) {
    setStatus(`Local bridge unreachable (start 'scientifica serve') — use Web PWA button instead.`);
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

checkBridge();
extractFromActiveTab();
