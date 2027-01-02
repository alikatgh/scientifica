// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Scientifica Extension Options Controller.

const $ = (id) => document.getElementById(id);
let currentDomains = [];
let extId = "";

function showStatus(msg) {
  $("status").textContent = msg;
  window.setTimeout(() => {
    if ($("status").textContent === msg) $("status").textContent = "";
  }, 2600);
}

function renderDomains() {
  const container = $("domainList");
  container.innerHTML = "";
  if (currentDomains.length === 0) {
    const empty = document.createElement("span");
    empty.className = "row-desc";
    empty.textContent = "No excluded domains yet — all web PDFs open in Scientifica.";
    container.appendChild(empty);
    return;
  }
  for (const dom of currentDomains) {
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.textContent = dom;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("aria-label", `Remove ${dom}`);
    btn.textContent = "×";
    btn.addEventListener("click", async () => {
      currentDomains = currentDomains.filter((d) => d !== dom);
      await savePatch({ excludedDomains: currentDomains }, `Removed ${dom} from exclusions.`);
      renderDomains();
    });
    chip.appendChild(btn);
    container.appendChild(chip);
  }
}

async function savePatch(patch, message) {
  const res = await chrome.runtime.sendMessage({ type: "SET_SETTINGS", ...patch });
  if (res?.settings?.excludedDomains) {
    currentDomains = res.settings.excludedDomains;
  }
  showStatus(message || "Settings saved.");
}

async function init() {
  const cfg = await chrome.runtime.sendMessage({ type: "GET_SETTINGS" });
  extId = cfg?.extensionId || chrome.runtime.id || "";
  $("autoInterceptPdfs").checked = cfg?.autoInterceptPdfs !== false;
  $("interceptFileUrls").checked = cfg?.interceptFileUrls !== false;
  $("showScholarPill").checked = cfg?.showScholarPill !== false;
  $("autoSaveInterceptedPdfs").checked = cfg?.autoSaveInterceptedPdfs !== false;
  $("defaultZoom").value = cfg?.defaultZoom || "auto";
  $("desktopBridgeUrl").value = cfg?.desktopBridgeUrl || "http://127.0.0.1:23119";
  currentDomains = Array.isArray(cfg?.excludedDomains) ? cfg.excludedDomains : [];
  renderDomains();

  const badge = $("fileAccessBadge");
  if (cfg?.fileAccessAllowed) {
    badge.textContent = "Enabled";
    badge.className = "pill ok";
  } else {
    badge.textContent = "Needs toggle in Chrome";
    badge.className = "pill warn";
  }
}

$("autoInterceptPdfs").addEventListener("change", (e) =>
  void savePatch({ autoInterceptPdfs: e.target.checked }, e.target.checked ? "PDF takeover enabled." : "PDF takeover paused.")
);
$("interceptFileUrls").addEventListener("change", (e) =>
  void savePatch({ interceptFileUrls: e.target.checked }, "Updated local file:// preference.")
);
$("showScholarPill").addEventListener("change", (e) =>
  void savePatch({ showScholarPill: e.target.checked }, "Updated scholarly page pill preference.")
);
$("autoSaveInterceptedPdfs").addEventListener("change", (e) =>
  void savePatch({ autoSaveInterceptedPdfs: e.target.checked }, "Updated auto-save preference.")
);
$("defaultZoom").addEventListener("change", (e) =>
  void savePatch({ defaultZoom: e.target.value }, `Default zoom set to ${e.target.value}.`)
);
$("desktopBridgeUrl").addEventListener("change", (e) =>
  void savePatch({ desktopBridgeUrl: e.target.value }, "Saved Desktop SQLite Bridge URL.")
);

$("domainForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const raw = $("domainInput").value.trim();
  if (!raw) return;
  const parts = raw.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
  currentDomains = Array.from(new Set([...currentDomains, ...parts]));
  $("domainInput").value = "";
  await savePatch({ excludedDomains: currentDomains }, "Updated excluded domains & synced DNR rules.");
  renderDomains();
});

$("openWorkbenchBtn").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "OPEN_WORKBENCH" });
});

$("openChromeExtBtn").addEventListener("click", () => {
  chrome.tabs.create({ url: `chrome://extensions/?id=${extId || chrome.runtime.id}` });
});

void init();
