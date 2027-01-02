// ==UserScript==
// @name         Scientifica Cite-While-You-Write (Overleaf & Google Docs)
// @namespace    https://scientifica.aulenor.com/
// @version      7.2.0
// @description  Press Alt+Shift+C in Overleaf or Google Docs to search your local Scientifica library (127.0.0.1:23119) and insert/copy formatted citations.
// @match        https://www.overleaf.com/project/*
// @match        https://docs.google.com/document/*
// @grant        none
// ==/UserScript==

(() => {
  const BRIDGE = "http://127.0.0.1:23119";
  let overlay = null;

  function closeModal() {
    if (overlay) {
      overlay.remove();
      overlay = null;
    }
  }

  async function openPicker() {
    if (overlay) { closeModal(); return; }
    const isOverleaf = location.hostname.includes("overleaf");
    overlay = document.createElement("div");
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:2147483647;background:rgba(15,20,28,0.45);display:flex;align-items:flex-start;justify-content:center;padding-top:12vh;font:13px/1.45 -apple-system,BlinkMacSystemFont,sans-serif;";
    overlay.innerHTML = `
      <div style="width:520px;max-width:92vw;background:#fff;color:#12161d;border:1px solid #d4d0c5;border-radius:8px;box-shadow:0 20px 50px rgba(0,0,0,0.28);overflow:hidden;">
        <div style="padding:10px 12px;border-bottom:1px solid #e5e2d8;display:flex;gap:8px;align-items:center;background:#f6f5f0;">
          <strong style="font-size:12px;">Scientifica CWYW</strong>
          <input id="sci-cwyw-q" type="text" placeholder="Search title, author, citekey, DOI…" style="flex:1;padding:6px 8px;border:1px solid #d4d0c5;border-radius:4px;font:13px inherit;">
          <select id="sci-cwyw-fmt" style="padding:5px;border:1px solid #d4d0c5;border-radius:4px;font:12px monospace;">
            <option value="latex" ${isOverleaf ? "selected" : ""}>\\cite{}</option>
            <option value="apa7" ${!isOverleaf ? "selected" : ""}>APA 7</option>
            <option value="ieee">IEEE</option>
            <option value="quarto">[@key]</option>
            <option value="typst">@key</option>
          </select>
        </div>
        <div id="sci-cwyw-list" style="max-height:320px;overflow:auto;"></div>
      </div>`;
    overlay.addEventListener("click", (e) => { if (e.target === overlay) closeModal(); });
    document.body.appendChild(overlay);

    const qInput = overlay.querySelector("#sci-cwyw-q");
    const fmtSel = overlay.querySelector("#sci-cwyw-fmt");
    const listEl = overlay.querySelector("#sci-cwyw-list");
    qInput.focus();

    async function renderResults() {
      listEl.innerHTML = `<div style="padding:14px;color:#5a6270;">Searching local bridge…</div>`;
      try {
        const res = await fetch(`${BRIDGE}/api/search?q=${encodeURIComponent(qInput.value.trim())}&limit=25`);
        const data = await res.json();
        const items = data.items || [];
        if (items.length === 0) {
          listEl.innerHTML = `<div style="padding:14px;color:#5a6270;">No matching papers.</div>`;
          return;
        }
        listEl.innerHTML = "";
        for (const item of items) {
          const row = document.createElement("button");
          row.type = "button";
          row.style.cssText =
            "display:block;width:100%;text-align:left;padding:9px 12px;border:0;border-bottom:1px solid #eee;background:#fff;cursor:pointer;";
          row.innerHTML = `<div style="font-weight:600;color:#12161d;">${item.title}</div>
            <div style="font:11px monospace;color:#5a6270;">@${item.citekey} · ${item.year} · ${item.venue || ""}</div>`;
          row.addEventListener("click", async () => {
            const fmt = fmtSel.value;
            const cRes = await fetch(
              `${BRIDGE}/api/cwyw/cite?keys=${encodeURIComponent(item.citekey)}&format=${encodeURIComponent(fmt)}`
            );
            const cData = await cRes.json();
            const text = cData.inline || item.latex;
            await navigator.clipboard.writeText(text).catch(() => {});
            try { document.execCommand("insertText", false, text); } catch {}
            closeModal();
          });
          listEl.appendChild(row);
        }
      } catch {
        listEl.innerHTML = `<div style="padding:14px;color:#b42318;">Scientifica local bridge offline. Run <code>scientifica serve</code> on 127.0.0.1:23119.</div>`;
      }
    }

    qInput.addEventListener("input", renderResults);
    qInput.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });
    renderResults();
  }

  window.addEventListener("keydown", (e) => {
    if (e.altKey && e.shiftKey && e.key.toLowerCase() === "c") {
      e.preventDefault();
      openPicker();
    }
  });
})();
