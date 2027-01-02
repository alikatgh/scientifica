// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Zero-dependency VS Code / Cursor Cite-While-You-Write extension for Scientifica (127.0.0.1:23119).

const vscode = require("vscode");
const http = require("http");
const fs = require("fs");
const path = require("path");

const BRIDGE_PORT = 23119;

function bridgeRequest(method, urlPath, bodyObj) {
  return new Promise((resolve, reject) => {
    const body = bodyObj ? JSON.stringify(bodyObj) : null;
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: BRIDGE_PORT,
        path: urlPath,
        method,
        headers: body
          ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) }
          : {},
        timeout: 4000,
      },
      (res) => {
        let chunks = "";
        res.on("data", (d) => (chunks += d));
        res.on("end", () => resolve({ status: res.statusCode || 0, body: chunks }));
      }
    );
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy(new Error("Timed out connecting to Scientifica bridge (127.0.0.1:23119)."));
    });
    if (body) req.write(body);
    req.end();
  });
}

function formatForLanguage(item, langId, fileName) {
  const ext = path.extname(fileName || "").toLowerCase();
  if (langId === "typst" || ext === ".typ") return item.typst || `@${item.citekey}`;
  if (langId === "markdown" || ext === ".qmd" || ext === ".rmd" || ext === ".md") {
    return item.quarto || `[@${item.citekey}]`;
  }
  return item.latex || `\\cite{${item.citekey}}`;
}

function activate(context) {
  context.subscriptions.push(
    vscode.commands.registerCommand("scientifica.insertCitation", async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return;
      try {
        const res = await bridgeRequest("GET", "/api/search?q=&limit=100");
        if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
        const data = JSON.parse(res.body);
        const picks = (data.items || []).map((item) => ({
          label: `@${item.citekey}`,
          description: `${item.year} · ${item.venue || ""}`,
          detail: item.title,
          item,
        }));
        const chosen = await vscode.window.showQuickPick(picks, {
          canPickMany: true,
          matchOnDescription: true,
          matchOnDetail: true,
          placeHolder: "Search Scientifica library (select 1 or more papers)",
        });
        if (!chosen || chosen.length === 0) return;
        const langId = editor.document.languageId;
        const fileName = editor.document.fileName;
        let snippet = "";
        if (chosen.length === 1) {
          snippet = formatForLanguage(chosen[0].item, langId, fileName);
        } else {
          const keys = chosen.map((c) => c.item.citekey);
          const ext = path.extname(fileName).toLowerCase();
          if (langId === "typst" || ext === ".typ") {
            snippet = keys.map((k) => `@${k}`).join(" ");
          } else if (langId === "markdown" || ext === ".qmd" || ext === ".rmd" || ext === ".md") {
            snippet = `[${keys.map((k) => `@${k}`).join("; ")}]`;
          } else {
            snippet = `\\cite{${keys.join(", ")}}`;
          }
        }
        await editor.edit((eb) => eb.insert(editor.selection.active, snippet));
      } catch (err) {
        vscode.window.showErrorMessage(
          `Scientifica bridge unavailable (${err.message}). Start it with: scientifica serve`
        );
      }
    }),

    vscode.commands.registerCommand("scientifica.exportBib", async () => {
      const ws = vscode.workspace.workspaceFolders?.[0];
      if (!ws) {
        vscode.window.showWarningMessage("Open a workspace folder first.");
        return;
      }
      try {
        const res = await bridgeRequest("GET", "/api/library.bib");
        if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
        const outPath = path.join(ws.uri.fsPath, "references.bib");
        fs.writeFileSync(outPath, res.body, "utf8");
        vscode.window.showInformationMessage(`Wrote ${outPath} from Scientifica library.`);
      } catch (err) {
        vscode.window.showErrorMessage(`Failed to export references.bib: ${err.message}`);
      }
    }),

    vscode.commands.registerCommand("scientifica.auditManuscript", async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return;
      try {
        const res = await bridgeRequest("POST", "/api/audit", {
          text: editor.document.getText(),
          deny: [],
        });
        if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
        const audit = JSON.parse(res.body);
        const statCount = Array.isArray(audit.statcheck) ? audit.statcheck.length : 0;
        const leakCount = Array.isArray(audit.double_blind_leaks) ? audit.double_blind_leaks.length : 0;
        vscode.window.showInformationMessage(
          `Scientifica Audit: ${statCount} statcheck finding(s), ${leakCount} double-blind leak(s).`
        );
      } catch (err) {
        vscode.window.showErrorMessage(`Scientifica audit failed: ${err.message}`);
      }
    })
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
