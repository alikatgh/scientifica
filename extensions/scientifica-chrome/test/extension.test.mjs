// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Automated unit & MV3 manifest verification tests for the Scientifica Browser Extension.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_SETTINGS,
  DNR_STATIC_RULE_IDS,
  buildDnrPdfRules,
  buildTabBypassSessionRule,
  classifyOmniboxInput,
  isBypassedUrl,
  isPdfHeaderMatch,
  isUrlExcludedByDomain,
  normalizeDomainEntry,
  normalizeExcludedDomains,
} from "../pdfRules.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const extDir = path.resolve(__dirname, "..");

test("manifest.json is valid MV3 with Side Panel, Omnibox, Commands, Options, CSP & existing assets", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(extDir, "manifest.json"), "utf8"));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, "7.9.0");
  assert.ok(manifest.permissions.includes("declarativeNetRequest"));
  assert.ok(manifest.permissions.includes("sidePanel"));
  assert.equal(manifest.side_panel?.default_path, "app/index.html");
  assert.equal(manifest.omnibox?.keyword, "sci");
  assert.equal(manifest.options_ui?.page, "options.html");
  assert.ok(manifest.commands["open-side-panel"]);
  assert.ok(manifest.commands["open-workbench"]);
  assert.equal(manifest.background?.type, "module");
  assert.ok(!manifest.content_security_policy.extension_pages.includes("'unsafe-eval'"));
  assert.ok(!manifest.content_security_policy.extension_pages.includes("'unsafe-inline'"));

  // Every referenced icon, popup, options, background, and content script must exist on disk
  const filesToCheck = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    manifest.options_ui.page,
    ...Object.values(manifest.icons),
    ...manifest.content_scripts.flatMap((cs) => cs.js),
  ];
  for (const rel of filesToCheck) {
    assert.ok(fs.existsSync(path.join(extDir, rel)), `Missing file referenced in manifest: ${rel}`);
  }

  // Verify zero inline <script> blocks in extension HTML pages (strict MV3 CSP)
  for (const htmlFile of ["popup.html", "options.html"]) {
    const html = fs.readFileSync(path.join(extDir, htmlFile), "utf8");
    const inlineScripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>/gi)];
    assert.equal(inlineScripts.length, 0, `Inline <script> forbidden by MV3 CSP in ${htmlFile}`);
  }
});

test("domain normalization & exclusion matching", () => {
  assert.equal(normalizeDomainEntry("https://WWW.DocuSign.com/sign/123"), "docusign.com");
  assert.equal(normalizeDomainEntry("*.irs.gov "), "irs.gov");
  assert.equal(normalizeDomainEntry("not a domain"), "");

  const list = normalizeExcludedDomains(["https://www.bank.com/login", "BANK.COM", "irs.gov"]);
  assert.deepEqual(list, ["bank.com", "irs.gov"]);

  assert.equal(isUrlExcludedByDomain("https://portal.bank.com/statement.pdf", list), true);
  assert.equal(isUrlExcludedByDomain("https://irs.gov/pub/f1040.pdf", list), true);
  assert.equal(isUrlExcludedByDomain("https://arxiv.org/pdf/1706.03762.pdf", list), false);
});

test("isBypassedUrl skips extension pages, scientfica host, bypass hash, and excluded domains", () => {
  assert.equal(isBypassedUrl("chrome-extension://abc/app/index.html"), true);
  assert.equal(isBypassedUrl("moz-extension://abc/app/index.html"), true);
  assert.equal(isBypassedUrl("https://app.scientifica.aulenor.com/?pdf=foo"), true);
  assert.equal(isBypassedUrl("https://arxiv.org/pdf/1706.03762.pdf#scientifica-bypass=1"), true);
  assert.equal(isBypassedUrl("https://irs.gov/form.pdf", ["irs.gov"]), true);
  assert.equal(isBypassedUrl("https://arxiv.org/pdf/1706.03762.pdf", ["irs.gov"]), false);
});

test("isPdfHeaderMatch identifies inline PDFs and rejects downloads & HTML", () => {
  assert.equal(
    isPdfHeaderMatch("https://arxiv.org/pdf/1706.03762", [
      { name: "Content-Type", value: "application/pdf; charset=binary" },
    ]),
    true
  );
  assert.equal(
    isPdfHeaderMatch("https://example.org/paper.pdf?token=abc", [
      { name: "Content-Type", value: "application/octet-stream" },
    ]),
    true
  );
  assert.equal(
    isPdfHeaderMatch("https://example.org/paper.pdf", [
      { name: "Content-Type", value: "application/pdf" },
      { name: "Content-Disposition", value: 'attachment; filename="paper.pdf"' },
    ]),
    false
  );
  assert.equal(
    isPdfHeaderMatch("https://arxiv.org/abs/1706.03762", [
      { name: "Content-Type", value: "text/html; charset=utf-8" },
    ]),
    false
  );
});

test("buildDnrPdfRules attaches excludedRequestDomains to redirect rules and uses expected static IDs", () => {
  const rules = buildDnrPdfRules("chrome-extension://testid/app/index.html", ["irs.gov", "docusign.com"]);
  assert.deepEqual(
    rules.map((r) => r.id),
    DNR_STATIC_RULE_IDS
  );
  assert.equal(rules[0].action.type, "allow");
  for (const r of rules.slice(1)) {
    assert.deepEqual(r.condition.excludedRequestDomains, ["docusign.com", "irs.gov"]);
    assert.equal(r.action.type, "redirect");
    assert.equal(r.action.redirect.regexSubstitution, "chrome-extension://testid/app/index.html?pdf=\\0");
  }
});

test("buildTabBypassSessionRule generates high-priority tab-scoped allow rule preserving signed URLs", () => {
  const signedUrl = "https://s3.amazonaws.com/bucket/paper.pdf?X-Amz-Signature=deadbeef&X-Amz-Expires=300";
  const { ruleId, rule } = buildTabBypassSessionRule(42, signedUrl);
  assert.ok(ruleId >= 5000);
  assert.ok(rule.priority > 10);
  assert.equal(rule.action.type, "allow");
  assert.deepEqual(rule.condition.tabIds, [42]);
  assert.equal(rule.condition.urlFilter, signedUrl);
});

test("classifyOmniboxInput routes DOI, arXiv, direct PDF URLs, and literature queries", () => {
  assert.deepEqual(classifyOmniboxInput("10.1038/s41586-021-03819-2"), {
    kind: "doi",
    value: "10.1038/s41586-021-03819-2",
  });
  assert.deepEqual(classifyOmniboxInput("https://doi.org/10.1145/3292500.3330701"), {
    kind: "doi",
    value: "10.1145/3292500.3330701",
  });
  assert.deepEqual(classifyOmniboxInput("arXiv:1706.03762v7"), {
    kind: "arxiv",
    value: "1706.03762v7",
  });
  assert.deepEqual(classifyOmniboxInput("https://openreview.net/pdf?id=abc123"), {
    kind: "pdf_url",
    value: "https://openreview.net/pdf?id=abc123",
  });
  assert.deepEqual(classifyOmniboxInput("attention mechanism protein folding"), {
    kind: "search",
    value: "attention mechanism protein folding",
  });
  assert.equal(DEFAULT_SETTINGS.autoInterceptPdfs, true);
});
