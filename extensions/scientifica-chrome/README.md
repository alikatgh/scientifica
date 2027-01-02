# Scientifica — PDF Reader & Research Workbench (Chrome / Edge / Brave / Arc MV3 Extension)

Replaces Chrome's default PDF viewer (and standalone `PDF Viewer` extensions) with the **full offline Scientifica v7.8 Research Workbench**:

- **Full Browser PDF Takeover:** Automatically opens every `http://`, `https://`, and local `file:///*.pdf` (when "Allow access to file URLs" is enabled) directly inside Scientifica PDF Studio — including authenticated institutional/university journal PDFs with zero CORS proxy needed.
- **Upgraded Mozilla PDF.js 6.5 Engine:** Ships bundled CMaps (CJK, Arabic, Cyrillic, Greek & Math CID fonts), Standard 14 fonts, ICC color profiles, JPEG2000/JBIG2/QCMS WASM decoders, GPU hardware acceleration (`enableHWA`), zero-flicker double-buffered 3× Retina zoom, Automatic Zoom, and smooth trackpad pinch-zoom.
- **Complete Scientifica Workbench Inside Chrome:** Acrobat Pro 13-tool PDF markup + burned-in PDF export, Organize Pages (rotate/merge/extract), interactive 60fps Obsidian Citation Knowledge Graph, 5-source OA PDF waterfall + Built-in Article Browser, modern sortable A–Z library data grid, keyboard-first shortcuts (`?`), E2EE Cross-Device Sync, PRISMA 2020, SHA-256 Lab Notebook, Biostatistics, Scientific Toolkit, and 1-click Scholarly Web Clipper.

## Build & Install (Unpacked in 20 Seconds)

1. Build the bundled workbench into `app/`:
   ```bash
   cd web-app
   npm run build:extension
   ```
2. Open **`chrome://extensions`** in Chrome / Edge / Brave / Arc:
   - Toggle **Developer mode** ON (top right).
   - Click **Load unpacked** → select `extensions/scientifica-chrome`.
   - *(Optional)* Click **Details** → toggle **Allow access to file URLs** ON so local `file:///*.pdf` files also open in Scientifica automatically.
   - *(Optional)* Disable or remove any older `PDF Viewer` extension so Scientifica owns every PDF tab cleanly.

## Escape Hatch & Toggle

- Toggle **Take over all PDFs in Chrome** ON/OFF anytime from the Scientifica toolbar popup.
- Click **Raw PDF ↗** in the top tab strip to open any PDF in Chrome's raw default viewer (`#scientifica-bypass=1`).
