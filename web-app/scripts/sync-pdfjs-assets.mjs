// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Copies PDF.js 6.5 runtime assets (CMaps, Standard 14 fonts, ICC profiles, WASM JPEG2000/JBIG2/QCMS decoders)
// into web-app/public/pdfjs/ so both the Web PWA and the MV3 Chrome Extension render every PDF offline at 100% fidelity.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webAppRoot = path.resolve(__dirname, "..");
const srcBase = path.join(webAppRoot, "node_modules", "pdfjs-dist");
const dstBase = path.join(webAppRoot, "public", "pdfjs");

const DIRS = ["cmaps", "standard_fonts", "iccs", "wasm"];

if (!fs.existsSync(srcBase)) {
  console.warn("[sync-pdfjs-assets] pdfjs-dist not installed yet; skipping.");
  process.exit(0);
}

fs.mkdirSync(dstBase, { recursive: true });
for (const dir of DIRS) {
  const from = path.join(srcBase, dir);
  const to = path.join(dstBase, dir);
  if (!fs.existsSync(from)) continue;
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true });
}
console.log(`[sync-pdfjs-assets] Synced ${DIRS.join(", ")} -> ${path.relative(webAppRoot, dstBase)}`);
