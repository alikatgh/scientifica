# Scientifica — Browser Extension (`v7.9.0`, MV3)

A complete **drop-in replacement** for Mozilla's `PDF Viewer` (`oemmndcbldboiebfnladdacbdfmadadm`) AND the **full offline Scientifica Research Workbench** running natively inside **Chrome, Edge, Brave, Arc, and Firefox (128+)**.

## What It Replaces & Adds

- **Instant Full-Tab PDF Takeover (Zero-Latency Chrome 128+ DNR + `webRequest` + `file://`):**
  Every `application/pdf` link (arXiv, Nature, IEEE, ACM, OpenReview, Springer, university portals, and local `file:///*.pdf`) opens automatically in **Scientifica PDF Studio** powered by **PDF.js 6.5** with hardware acceleration, full CJK/Arabic/math CMaps, standard fonts, ICC color profiles, WASM codecs, and zero-flicker 3× Retina double-buffered rendering.
- **Tab-Scoped `Raw PDF` Bypass (Zero Signed-URL Breakage):**
  Clicking `Raw PDF ↗` installs a temporary 20-second tab-scoped `declarativeNetRequest` session allow rule so the browser opens the exact unmodified URL (preserving AWS S3 / CloudFront / university signed query strings with zero redirect loops).
- **Chrome Side Panel & Firefox Sidebar (`Alt+Shift+S`):**
  Keep Scientifica's library, PDF Studio, notes, and citation graph docked beside any webpage.
- **Address Bar Omnibox (`sci <query | DOI | arXiv | PDF URL>`):**
  Type `sci ` in the browser address bar to instantly resolve DOIs (`10.1038/...`), open arXiv PDFs (`1706.03762`), open direct `.pdf` URLs, search OpenAlex/arXiv/Europe PMC, or filter your local library.
- **Non-Intrusive Shadow-DOM Scholarly Page Pill:**
  Automatically detects paper pages (`citation_pdf_url`, `citation_doi`, arXiv, IEEE `stamp.jsp`, OpenReview, Nature) and offers 1-click **Read PDF in Scientifica** or **+ Clip** without clobbering page CSS.
- **Per-Domain Exclusions & Options Page (`options.html`):**
  Pause PDF takeover on specific sites (e.g., `bank.com`, `irs.gov`, `docusign.com`) directly from the popup or Settings page — automatically synced to Chrome DNR `excludedRequestDomains`.
- **Authenticated Direct PDF Fetch:**
  Uses extension host permissions with your existing university/library session cookies — zero proxy needed.
- **100% Offline, MV3 CSP-Clean:**
  All PDF.js workers, WASM, CMaps, fonts, and the React workbench are bundled inside `app/` with `isEvalSupported: false` and zero inline scripts.

## Build & Package

```bash
cd web-app
npm run test:extension        # Run extension unit & manifest tests
npm run package:extensions    # Build Chrome/Edge & Firefox MV3 bundles + zips
```

Outputs:
- Unpacked Chrome/Edge/Brave/Arc folder: `extensions/scientifica-chrome/`
- Chrome Web Store / Edge Add-ons ZIP: `extensions/scientifica-chrome-v7.9.0.zip`
- Firefox AMO / Temporary Add-on ZIP: `extensions/scientifica-firefox-v7.9.0.zip`

## Install Unpacked in Chrome / Edge / Brave / Arc

1. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`).
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select `extensions/scientifica-chrome`.
4. *(Optional for local PDFs)* Click **Details** → enable **Allow access to file URLs** (verified live in Scientifica's Settings page).

## Install in Firefox (128+)

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `extensions/scientifica-firefox-v7.9.0.zip`.

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Alt+Shift+S` | Open Scientifica Side Panel / Sidebar |
| `Alt+Shift+W` | Open Scientifica Research Workbench in a new tab |
| `sci <query>` | Omnibox quick DOI / arXiv / PDF / literature search |
