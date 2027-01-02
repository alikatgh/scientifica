// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Multi-browser MV3 Extension Packager for Scientifica.
// Builds:
//   1. extensions/scientifica-chrome-v<version>.zip  (Chrome, Edge, Brave, Arc, Opera, Vivaldi)
//   2. extensions/scientifica-firefox-v<version>.zip (Firefox 128+ MV3 with sidebar_action & gecko id)

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");
const extSrcDir = path.join(repoRoot, "extensions/scientifica-chrome");
const extOutDir = path.join(repoRoot, "extensions");

const manifestPath = path.join(extSrcDir, "manifest.json");
const chromeManifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const version = chromeManifest.version || "7.9.0";

const appIndexPath = path.join(extSrcDir, "app/index.html");
if (!fs.existsSync(appIndexPath)) {
  console.error("ERROR: extensions/scientifica-chrome/app/index.html missing. Run `npm run build:extension` first.");
  process.exit(1);
}

const EXCLUDE_NAMES = new Set(["test", ".DS_Store", "Thumbs.db"]);

function copyFiltered(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (EXCLUDE_NAMES.has(entry.name)) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyFiltered(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function createFirefoxManifest(base) {
  const ff = structuredClone(base);
  ff.permissions = (ff.permissions || []).filter((p) => p !== "sidePanel");
  delete ff.side_panel;
  ff.background = {
    scripts: ["background.js"],
    type: "module",
  };
  ff.sidebar_action = {
    default_title: "Scientifica Research Workbench",
    default_panel: "app/index.html",
    default_icon: base.icons,
  };
  ff.browser_specific_settings = {
    gecko: {
      id: "scientifica@aulenor.com",
      strict_min_version: "128.0",
    },
  };
  return ff;
}

function zipDir(sourceDir, outZipPath) {
  if (fs.existsSync(outZipPath)) fs.unlinkSync(outZipPath);
  execFileSync("zip", ["-rq", outZipPath, "."], { cwd: sourceDir, stdio: "inherit" });
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "scientifica-ext-pkg-"));
try {
  // 1. Chrome / Edge / Brave / Arc package
  const chromeStage = path.join(tmpRoot, "chrome");
  copyFiltered(extSrcDir, chromeStage);
  const chromeZip = path.join(extOutDir, `scientifica-chrome-v${version}.zip`);
  zipDir(chromeStage, chromeZip);

  // 2. Firefox MV3 package
  const firefoxStage = path.join(tmpRoot, "firefox");
  copyFiltered(extSrcDir, firefoxStage);
  const ffManifest = createFirefoxManifest(chromeManifest);
  fs.writeFileSync(path.join(firefoxStage, "manifest.json"), JSON.stringify(ffManifest, null, 2) + "\n", "utf8");
  const firefoxZip = path.join(extOutDir, `scientifica-firefox-v${version}.zip`);
  zipDir(firefoxStage, firefoxZip);

  const chromeMB = (fs.statSync(chromeZip).size / (1024 * 1024)).toFixed(2);
  const firefoxMB = (fs.statSync(firefoxZip).size / (1024 * 1024)).toFixed(2);
  console.log(`Packaged Scientifica Extension v${version}:`);
  console.log(`  Chrome / Edge / Brave / Arc : ${chromeZip} (${chromeMB} MB)`);
  console.log(`  Firefox 128+ MV3            : ${firefoxZip} (${firefoxMB} MB)`);
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
