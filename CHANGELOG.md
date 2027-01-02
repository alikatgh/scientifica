# Changelog

## 7.9.0 — 2027-01-02

Browser Extension Power-User Upgrade & Multi-Browser MV3 Packaging (Chrome, Edge, Brave, Arc & Firefox 128+) — adding Side Panel / Firefox Sidebar, `sci` Address Bar Omnibox, Non-Intrusive Shadow-DOM Scholarly Page Pill, Per-Domain Exclusions & Options Page, and Zero-Loop Tab-Scoped `Raw PDF` Bypass.

### Highlights
- **Tab-Scoped `Raw PDF` DNR Session Bypass (`extensions/scientifica-chrome/pdfRules.js`, `background.js`, `web-app/src/services/extensionBridge.ts`, `App.tsx`):**
  - Fixed the browser `#fragment` stripping hazard on `Raw PDF ↗` escape links by installing a 20-second tab-scoped high-priority `declarativeNetRequest.updateSessionRules` allow rule (`OPEN_RAW_PDF_IN_TAB`), navigating directly to the exact unmodified URL so AWS S3 / CloudFront / university signed query strings stay 100% intact with zero redirect loops.
  - Upgraded `parseInterceptedPdfUrl` & `parseWorkbenchLaunchParams` to handle `?pdf=`, `&pdf=` (with `title`, `doi`, and `autosave=0` hints), `?action=search&q=...`, `?resolve=<doi>`, and `?q=<filter>`.
- **Side Panel, Omnibox (`sci`), Keyboard Shortcuts & Per-Domain Exclusions (`manifest.json`, `background.js`, `options.html`, `options.js`, `popup.html`, `popup.js`):**
  - Added **Chrome Side Panel** (`chrome.sidePanel`) and **Firefox Native Sidebar** (`sidebar_action`), bound to `Alt+Shift+S` alongside `Alt+Shift+W` (full Workbench tab).
  - Added the **`sci` Address Bar Omnibox**: type `sci <DOI | arXiv ID | PDF URL | literature query>` directly in the URL bar to resolve DOIs, open arXiv/OpenReview/IEEE PDFs, search OpenAlex/arXiv/Europe PMC, or filter your local library.
  - Added a dedicated Adobe Spectrum Light/Dark **Settings & Exclusions Page** (`options.html`) with live `file://` permission verification, pill toggles, per-domain pause/resume chips synced straight to DNR `excludedRequestDomains`, default zoom, and Desktop SQLite Bridge URL.
- **Shadow-DOM Scholarly Page Pill (`extensions/scientifica-chrome/scholar-pill.js`):**
  - Automatically detects paper landing pages (`citation_pdf_url`, `citation_doi`, arXiv, IEEE Xplore `stamp.jsp`, OpenReview, Nature/Springer, PubMed, ACM, bioRxiv) and mounts a closed Shadow-DOM floating pill for 1-click **Read PDF in Scientifica** or **+ Clip** (honoring user toggle & excluded domains).
- **Multi-Browser MV3 Packager & Extension Unit Tests (`web-app/scripts/package-extensions.mjs`, `extensions/scientifica-chrome/test/extension.test.mjs`, `web-app/src/services/extensionBridge.test.ts`):**
  - One command (`npm run package:extensions`) builds and verifies BOTH `extensions/scientifica-chrome-v7.9.0.zip` (Chrome/Edge/Brave/Arc) and `extensions/scientifica-firefox-v7.9.0.zip` (Firefox 128+ MV3 with `background.scripts`, `sidebar_action`, and `gecko` ID), backed by `7/7` extension tests and `83/83` web tests.

## 7.8.0 — 2027-01-02

Scientifica Chrome MV3 PDF Takeover Extension (`Scientifica — PDF Reader & Research Workbench`) & Upgraded Mozilla PDF.js 6.5 Engine — replacing standalone PDF Viewer extensions across Chrome/Edge/Brave/Arc with the entire offline Scientifica workbench, full CMap/StandardFont/ICC/WASM glyph fidelity, and zero-flicker 3× Retina double-buffered zooming.

### Highlights
- **Full-Browser MV3 Chrome PDF Extension (`extensions/scientifica-chrome/`):**
  - Triple-layer PDF takeover: synchronous Chrome 128+ `declarativeNetRequest` `responseHeaders` rules (`Content-Type: application/pdf` & `.pdf` octet-streams while skipping `attachment` downloads), `webRequest.onHeadersReceived` observer, `webNavigation` `file:///*.pdf` handler, and `content-pdf-detect.js` safety net.
  - Bundles the **entire offline Scientifica v7.8 Research Workbench** directly inside `extensions/scientifica-chrome/app/` (`npm run build:extension` + `scientifica-chrome-v7.8.0.zip`) with zero inline scripts (`MV3 CSP`-clean), native authenticated PDF fetching (supports institutional/university session cookies & `file://` PDFs with zero CORS proxy), a 1-click **Take Over All PDFs** master switch, **`Raw PDF ↗`** escape hatch (`#scientifica-bypass=1`), right-click context menu actions, and the upgraded Scholarly Web Clipper popup.
- **Upgraded Mozilla PDF.js 6.5 Engine (`pdfjsRuntime.ts`, `PDFPageTile.tsx`, `PDFStudioReader.tsx`):**
  - Syncs and wires official PDF.js 6.5 `cmaps/` (CJK, Arabic, Cyrillic, Greek & Math CID fonts), `standard_fonts/`, `iccs/`, and `wasm/` (JPEG2000/JBIG2/QCMS decoders) with `enableHWA: true` and MV3-safe `isEvalSupported: false`.
  - Replaced single-canvas blanking with **double-buffered offscreen 3× Retina rendering** so zooming and resizing smoothly stretch the prior frame and blit atomically in one frame with **zero white flicker**.
  - Added Mozilla's **`Automatic Zoom`** (`auto`, fitting narrow viewports and capping cleanly at 125% on wide monitors) and smooth proportional trackpad pinch-zoom.

## 7.7.0 — 2027-01-02

Seamless Chrome/Acrobat Document Tabs, Built-in Article Browser & 5-Source Legal OA PDF Waterfall, Modern Sortable/Filterable Library Data Table & Keyboard-First Scientific Workflows — turning every missing-PDF tab into an automatic OA fetcher or in-app scholarly browser, putting every field into a sortable A–Z table, and letting researchers navigate the entire workbench without lifting hands off the keyboard.

### Highlights
- **True Seamless Browser/Acrobat Document Tabs (`web-app/src/index.css`, `App.tsx`):**
  - Eliminated the clipped bottom seam under active tabs with concave Chrome-style corner fillets (`::before`/`::after`) merging flush into the toolbar surface, crisp inactive tab hover pills, and `⌘1`–`⌘9` / `Alt+W` keyboard tab control.
- **Built-in Article Browser, 5-Source Legal OA Waterfall & Batch Missing-PDF Fetcher (`ArticleBrowserModal.tsx`, `network.ts`, `collab-worker/src/oaProxy.ts`, `PDFStudioReader.tsx`, `CitationKnowledgeGraph.tsx`):**
  - Expanded legal OA PDF discovery across **Unpaywall + OpenAlex (all editions/locations) + Semantic Scholar + Europe PMC + arXiv** plus institutional academic repository suffixes (`.edu`, `.ac.uk`, `.ethz.ch`, `.epfl.ch`, `.mpg.de`, `.inria.fr`, `.gov`) while preserving strict HTTPS, redirect validation, 25 MiB cap, and `%PDF-` magic-byte verification.
  - Opening any no-PDF paper automatically attempts legal OA retrieval and falls back cleanly to the inline **Built-in Article Browser** (discovered mirrors, in-app embeddable OA preview, 1-click Google Scholar `[PDF]` / Semantic Scholar / Publisher DOI launchers, direct `.pdf` URL fetcher, and drag-and-drop local PDF saver).
  - Eliminated stale `"Fetch Public PDF & Save"` buttons in the Citation Graph inspector after a failed attempt, added **`Fetch Missing PDFs (N)`** batch recovery in the Library, fixed `Cited in PDF` filtering so downloaded green nodes stay visible, and wired background PDF.js full-text indexing so all downloaded articles auto-cross-link in the Knowledge Graph.
- **Modern Sortable & Composable Filterable Library Data Table (`LibraryWorkspace.tsx`):**
  - Put everything into the table with clickable A→Z / Z→A sortable headers (`Title`, `Authors`, `Year`, `Venue`, `PDF`, `Marks`, `Status`), inline Favorite/Queue stars, clickable `#tag` chips, citekey copy pills, per-row `PDF` / `Get PDF` / `Browse` actions, an **A–Z Alphabetical Filter Bar**, Year/Venue/Tag dropdowns, `Cozy`/`Dense` density toggle, and a `Cols` visibility picker.
- **Keyboard-First Research Workflow (`App.tsx`, `LibraryWorkspace.tsx`, `PDFStudioReader.tsx`, `KeyboardShortcutsModal.tsx`):**
  - Added full Vim/Linear/Zotero keyboard navigation: `⌘1`–`⌘9` tabs, `Alt+W` close tab, `⌘\` / `[` sidebar, `g`-chords (`gl`, `gf`, `gq`, `gg`, `gd`, `gp`, `ge`, `gs`, `gt`), `/` search focus, `j/k` auto-scrolling row triage, `Enter`/`o` open PDF, `f` fetch/browse PDF, `s` star, `q` queue, `x`/`Space` select, `c`/`C`/`A` cite copy, `1`–`4` inspector tabs, `m` matrix, `e` edit, plus PDF `g` graph, `]` inspector, `w`/`0` fit zoom, and updated `?` cheatsheet.

## 7.6.0 — 2027-01-02

Full-Height Left-Sidebar Shell, True Elevated Desktop Tabs, Redesigned Right Inspector & Universal ICML/NeurIPS/APA Bibliography Parser — reclaiming +44px of vertical PDF reading height, eliminating author-in-title import bugs across Web and Rust Core, and decluttering the right inspector.

### Highlights
- **Left-Sidebar Chrome & +44px More PDF Reading Height (`web-app/src/App.tsx`):**
  - Moved the entire 44px top header bar (`Scientifica`, `⌘K Search`, `Find Papers`, `Graph`, `Open`, `+ Add DOI`, `Sync`, `Theme`, `Docs`, `Account/2FA`) into a collapsible Left Sidebar paired with an ultra-slim **44px collapsed icon rail** on desktop, giving PDFs full vertical viewport height.
- **True Elevated Desktop Document Tabs (`web-app/src/App.tsx`, `LibraryWorkspace.tsx`):**
  - Replaced the flat bottom-lined strip with tactile browser/Zotero/Acrobat elevated rounded-top tabs (`rounded-t-[7px]` merging seamlessly into the toolbar below with a crisp 2px Acrobat Red cap on active PDF tabs, a pinned `Library` home tab, hover-reveal close buttons, and a circular `+` new-tab trigger).
- **Redesigned Right Inspector Sidebar (`web-app/src/components/LibraryWorkspace.tsx`):**
  - Replaced duplicate `\cite` chips, the 4-box button bar, and overflowing bottom textareas with crisp underline tabs (`Info | Lineage | AI Chat | Cite`), a clean metadata eyebrow + editorial hero + 2-button primary bar, and collapsible Zotero 7-style accordion sections (`Abstract`, `Tags`, `Evidence Matrix`, `Notes & Links`, `Identifiers & Export`).
- **Universal ICML/ACL/NeurIPS/APA Bibliography Parser & Auto-Repair (`pdfReferenceResolver.ts`, `PDFStudioReader.tsx`, `crates/scientifica-core/src/pdf_pro.rs`):**
  - Fixed unnumbered ICML/ACL Author-Year splitting (empirically jumping from `8` to `49 / 49` references on Gehring et al. 2017), stripped repeating page headers, stopped cleanly at Appendices, fixed NeurIPS first-name-first author lists appearing in the `Title` column (and `"al. 2017"` focal labels), added authoritative `resolveDOIorArxiv` metadata enrichment on traced references, and wired automatic offline repair (`repairAuthorTitledPublications`) on workspace boot.

## 7.5.0 — 2027-01-02

Interactive Obsidian-Style Citation Knowledge Graph, 1-Click "Get All Mentioned Articles" (Full Day-1 Zotero Parity) & Color-Coded Calm PDF Toolbar — putting reference discovery and graph synthesis front and center while removing visual toolbar clutter.

### Highlights
- **Interactive Obsidian-Style Citation Knowledge Graph (`web-app/src/components/CitationKnowledgeGraph.tsx`, `PDFStudioReader.tsx`, `App.tsx`):**
  - Added a 60fps HTML5 HiDPI Canvas force-directed Citation & Knowledge Graph (zero heavy dependencies) featuring velocity-Verlet physics, drag-to-pin nodes, canvas pan/zoom, hover neighborhood spotlighting, live search filtering, physics controls, and 1-click **Obsidian `[[wikilink]]` Markdown export**.
  - Accessible in **one click** directly from any open PDF via the prominent **`Refs & Graph (N)`** toolbar button AND from the top header / sidebar (`Graph` / `Knowledge Graph`) across the entire library.
- **Full Day-1 Zotero Parity for "Get All Mentioned Articles & PDFs" (`PDFStudioReader.tsx`):**
  - Upgraded the PDF reference tracer so it resolves **all** articles mentioned in the bibliography — including title/author/year citations without printed DOIs or arXiv IDs — via paced OpenAlex matching (≤3 concurrent requests, title-overlap safety verification), links every retrieved paper to the citing source via `relatedIDs` and `cited-by:<citekey>`, saves legal Open Access PDFs locally, and turns graph nodes from Spectrum Blue to Spectrum Green live in real time.
- **Color-Coded Calm PDF Studio Toolbar (`PDFStudioReader.tsx`):**
  - Eliminated monochrome tool fatigue by giving every primary landmark a distinct Adobe Spectrum 2 semantic accent (`Refs & Graph` in Spectrum Purple + Acrobat Red count pill, `Annotate` in Spectrum Blue, direct 1-click `AI` toggle in Spectrum Orange, and color-coded `Pages` / `Sign & Protect` / `Inspect` / `Export` clusters inside the collapsible Acrobat Tools Ribbon).
- **Cross-Platform Parity (`CitationGraphView.swift`, `NativePdfReaderScreen.kt`, `crates/scientifica-desktop/src/app.rs`):**
  - Upgraded macOS `CitationGraphView` with Acrobat Red / Spectrum Green / Spectrum Blue / Spectrum Purple semantic node colors, zoom/pan gestures, and a direct `Get All Ref PDFs` button; upgraded Android PDF Pro tools to export Obsidian `[[wikilink]]` Markdown + BibTeX graphs; promoted `Refs & Graph` in GPUI Desktop.

## 7.4.0 — 2027-01-02

Unified Adobe Spectrum 2 + Acrobat Pro Color System Across All 6 Platforms — replacing fragmented cream, navy, and teal palettes with one WCAG AA/AAA-verified neutral gray, Adobe Spectrum Blue, and Acrobat Red design token system across Web PWA, Portal, Web Clipper, macOS, iOS/iPadOS, Android, Windows, and Linux.

### Highlights
- **Web PWA & Browser Web Clipper (`web-app/src/index.css`, `App.tsx`, `LibraryWorkspace.tsx`, `PDFPageTile.tsx`, `pdfAnnotations.ts`, `PDFSignatureModal.tsx`, `ScientificFileStudio.tsx`, `scientificMath.ts`, `manifest.webmanifest`, `favicon.svg`, `sw.js`, `extensions/web-clipper/popup.html`):**
  - Migrated to true-neutral Spectrum Light (`#FFFFFF`, `#F8F8F8`, `#F3F3F3`, `#E1E1E1` PDF desk) and Spectrum Dark Gray (`#1B1B1B`, `#222222`, `#2C2C2C`, `#111111` PDF stage).
  - Unified primary controls, selection layers, focus rings, checkboxes, and search highlights on Adobe Spectrum Blue (`#0265DC` Light / `#4B9CF5` text & `#1473E6` solid button Dark) with Acrobat Red (`#EB1000` / `#D31510` Light, `#FF4B42` Dark) brand mark, favicon, and PDF attachment/tab icons; bumped Service Worker to `scientifica-web-v9`.
- **Apple Native (`Sources/ScientificaApp/Theme/Theme.swift`, `SnapshotWebReaderView.swift`, `Sources/ScientificaMobile/ScientificaMobileApp.swift`, `project.yml`):**
  - Replaced legacy teal tints on macOS and iOS/iPadOS with adaptive Adobe Spectrum Blue (`#0265DC` / `#4B9CF5`), Acrobat Red (`#EB1000` / `#FF4B42`), and neutral Spectrum surfaces + annotation swatches; bumped bundle versions to `7.4.0` (`11`).
- **Android Native (`MainActivity.kt`, `NativePdfReaderScreen.kt`, `PdfAnnotationLedger.kt`, `ic_launcher_background.xml`, `ic_launcher_foreground.xml`):**
  - Migrated Material 3 light/dark `ColorScheme`, `PdfRenderer` paper/night backdrops (`#E1E1E1` / `#111111`), reader accent, annotation ledger swatches, and adaptive launcher icon to Adobe Spectrum 2 + Acrobat Red while preserving Android 12+ Material You Dynamic Color opt-in.
- **Windows & Linux GPUI Desktop, Rust Core & Portal (`crates/scientifica-desktop/src/theme.rs`, `crates/scientifica-core/src/integrity.rs`, `pdf_pro.rs`, `site/manual.css`, `site/styles.css`, `site/favicon.svg`):**
  - Unified GPUI Light/Dark theme tokens, Rust PRISMA 2020 SVG & PDF markup color palettes, and the documentation/marketing portal stylesheets to identical Spectrum 2 tokens.

## 7.3.0 — 2027-01-02

Deep Platform-Native OS Superpowers Across All 6 Platforms — tapping first-class system capabilities unique to macOS, iOS/iPadOS, Android, Windows, Linux, and the modern Web Platform (`74/74` Web tests, `41/41` Apple SwiftPM tests, `12/12` Collab, `12/12` Gateway, `44/44` Rust Core/CLI tests).

### Highlights
- **macOS Native Superpowers (`ScientificaApp.swift`, `ApplePlatformServices.swift`, `project.yml`):**
  - Added a persistent **macOS Menu Bar Companion** (`MenuBarExtra`) for instant DOI/arXiv capture, 500+ offline Omni scientific evaluations, and 1-click clipboard `statcheck` without leaving Safari/Word/Overleaf.
  - Wired **CoreSpotlight (`CSSearchableIndex`)** system-wide `⌘Space` paper search, **Apple Continuity Handoff (`NSUserActivity`)** between Mac and iPad/iPhone, and native **AppIntents** (`EvaluateScientificQueryIntent`, `AuditManuscriptStatisticsIntent`) for macOS Shortcuts & Siri.
- **iOS & iPadOS Native Superpowers (`MobileScreens.swift`, `ScientificaMobileApp.swift`, `project.yml`):**
  - Added adaptive **iPadOS 2-column `NavigationSplitView`** workstation layout (`horizontalSizeClass == .regular`) alongside reachable iPhone `TabView`.
  - Added native **Apple Pencil / `PencilKit` (`PKCanvasView` + `PKToolPicker`)** pressure- and tilt-sensitive scratchpad notes, 1-tap **Apple Vision OCR** inside paper detail, CoreSpotlight & Handoff continuation, and 4 **Home Screen Quick Actions** (`UIApplicationShortcutItems`: Scan Sync QR, Omni Calculator, PRISMA Screening, New Lab Note).
- **Android Native Superpowers (`MainActivity.kt`, `AndroidManifest.xml`, `res/xml/shortcuts.xml`):**
  - Registered Android system-wide **`ACTION_PROCESS_TEXT`** so highlighting any formula, unit conversion, or statistical result in Chrome, Gmail, Slack, or another PDF reader shows **"Scientifica"** directly in Android's floating text-selection toolbar.
  - Added **`ACTION_SEND` `text/plain`** URL/DOI sharing from Chrome, **adaptive Tablet/Foldable `NavigationRail`** (`screenWidthDp >= 600`), **Material You Dynamic Color** toggle (`Android 12+`), 4 **Launcher App Shortcuts** (`shortcuts.xml`), `resizeableActivity="true"`, and tactile `LocalHapticFeedback`.
- **Web PWA Platform APIs (`manifest.webmanifest`, `platformApis.ts`, `App.tsx`, `PDFStudioReader.tsx`, `sw.js`):**
  - Added **Web Share Target** (`share_target`), **PWA App Shortcuts** (`shortcuts`), **`web+scientifica://` protocol handler**, **Screen Wake Lock API** (keeps screen awake in PDF Zen Focus Mode), **Persistent IndexedDB Storage** (`navigator.storage.persist()`), and **OS App Badging API** (`navigator.setAppBadge`) for Reading Queue counts; upgraded Service Worker to `v8`.
- **Windows & Linux Native Desktop (`packaging/windows/`, `packaging/linux/`):**
  - Added zero-admin per-user **`install-windows.ps1`** installer + Explorer **"Inspect & Audit in Scientifica CLI"** context menu; added Linux XDG `[Desktop Action]` right-click launcher entries (`StartBridge`, `SyncNow`) + **`systemd --user` `scientifica-bridge.service`** unit for automatic local bridge startup.

## 7.2.0 — 2027-01-02

Zero-Knowledge E2EE Sync v2, iOS Camera QR Pairing, Local On-Device OCR, Browser Web Clipper (MV3), Cite-While-You-Write (VS Code, Neovim, Overleaf/Google Docs) & Automated GitHub Releases (`181 / 181` verified unit & torture tests across Web, Cloudflare Workers, Apple SwiftPM, and Rust Core/CLI + `4 / 4` extension JS checks).

### Highlights
- **Zero-Knowledge End-to-End Encrypted Sync (`AES-256-GCM` + `HKDF-SHA256`) Across All Platforms (`collab-worker`, `web-app/src/services/sync.ts`, `SyncVaultModal.tsx`, `WorkspaceSyncService.swift`, `WorkspaceSyncClient.kt`):**
  - Derived per-vault 256-bit keys client-side via `HKDF-SHA256(ikm=syncSecret, salt=vaultId, info="scientifica-e2ee-v1")` and authenticated every push with `AES-256-GCM` (`AAD = vaultId`, fresh 96-bit random IV per revision).
  - Upgraded `collab-worker` Durable Objects with opaque `encryptedEnvelope` storage, fail-closed rejection of plaintext pushes on E2EE vaults (`HTTP 409`), and optimistic-concurrency `HTTP 409 Conflict` responses enabling automatic bounded client-side decrypt → CRDT/LWW merge → re-encrypt → retry loops without the server ever seeing plaintext.
  - Defaulted new Web, Apple, and Android Sync Vaults to Zero-Knowledge E2EE with `e2ee=1` QR/URI flag negotiation and live `E2EE · AES-256-GCM` status badges.
- **Native iOS/iPadOS QR Camera Pairing (`Sources/ScientificaMobile/MobileScreens.swift`, `project.yml`):**
  - Added an `AVFoundation` live QR camera scanner sheet (`MobileQRPairingScannerSheet`) directly inside iOS/iPadOS Sync settings to pair with the Web PWA's offline vector QR code in one scan, with `NSCameraUsageDescription` declared in `project.yml`.
- **Local On-Device OCR for Scanned Scientific PDFs (`NativeOcrEngine.swift`, `pdfOcrEngine.ts`, `PDFStudioReader.tsx`, `crates/scientifica-core/src/ocr.rs`, `scientifica-cli`, `PdfOcrDetector.kt`):**
  - Built 100% local on-device OCR with zero cloud uploads: Apple `Vision.framework` (`VNRecognizeTextRequest` with top-left normalized boxes and 12 MP safety cap) in `ScientificaCore`, scanned-page detection + lazy `Local OCR` (`TextDetector` + IndexedDB full-text re-indexing) in Web PDF Studio, pure-Rust scanned-page detection + local `tesseract`/`pdftoppm` CLI (`scientifica pdf ocr <FILE.pdf>`), and Kotlin scanned-page detection in Android.
- **Browser Web Clipper (MV3) & Cite-While-You-Write (CWYW) Plugins (`extensions/web-clipper/`, `integrations/`, `crates/scientifica-core/src/bridge.rs`):**
  - Added `POST /api/clip`, `GET /api/cwyw/cite`, and strict allowlisted CORS (extensions, Overleaf, Google Docs, localhost only — never `*`) to `scientifica serve` (`127.0.0.1:23119`) plus `#import=...` URL clip handling in the Web PWA.
  - Shipped a zero-telemetry Manifest V3 **Scientifica Web Clipper** (`extensions/web-clipper/`) extracting `citation_*` meta tags and JSON-LD from arXiv, PubMed, Nature, IEEE, ScienceDirect, and Google Scholar, alongside ready-to-use CWYW integrations for **VS Code / Cursor** (`integrations/vscode-scientifica/`), **Neovim** (`integrations/nvim-scientifica/`), and **Overleaf / Google Docs** (`integrations/overleaf-cwyw/`).
- **Automated Multi-Platform GitHub Releases & Xcode Cloud Hook (`.github/workflows/release-all-platforms.yml`, `ci_scripts/ci_post_clone.sh`):**
  - Upgraded the all-platform release workflow to publish official GitHub Releases on `v*` tags with Windows, Linux, macOS CLI, Web Clipper, CWYW plugins, and `SHA256SUMS.txt`, and added the canonical Xcode Cloud `ci_scripts/ci_post_clone.sh` XcodeGen hook.

## 7.1.0 — 2027-01-02

Browser PWA Daily-Driver Workbench Upgrade — zero-CDN offline QR sync pairing, debounced background auto-sync, IndexedDB quota telemetry, 3-mode Add Paper modal, inline metadata & tag editing, bulk library tagging/collections, PDF Zen Focus Mode, `?` Keyboard Shortcuts modal, and native PWA desktop install prompt (`203 / 203` passing tests).

### Highlights
- **Offline ISO/IEC 18004 QR Code Pairing, Background Auto-Sync & Storage Telemetry (`qrSvg.ts`, `SyncVaultModal.tsx`, `storage.ts`, `App.tsx`, `sw.js`):**
  - Implemented a clean-room, zero-CDN TypeScript QR Code SVG generator (Versions 1–14, Reed-Solomon ECC-L) inside `SyncVaultModal` for 1-second iOS/Android camera pairing (`scientifica://sync` or `#sync=`).
  - Added opt-in debounced background auto-sync (~3.5s after workspace mutations + automatic `online` reconnect & 60s-throttled tab-refocus sync), live **Offline** topbar indicator, **IndexedDB Storage & Quota Gauge** (`estimateLocalStorageStats()`), `beforeinstallprompt` **Install Desktop App** trigger, and Service Worker `v6`.
- **3-Mode Add Paper Modal (`AddPaperModal.tsx`):**
  - Upgraded `Add DOI` into a unified modal supporting single DOI/arXiv/title lookup, **Batch Paste** (auto-detecting BibTeX, RIS, CSL-JSON, or up to 30 DOIs/arXiv IDs resolved at `<= 3` concurrent requests with live progress), and **Manual Entry**.
- **Inline Metadata & Tag Editing + Bulk Triage (`LibraryWorkspace.tsx`):**
  - Added inline **Edit Metadata** on `Paper → Info` (title, authors, venue, year, citekey, DOI, arXiv ID, abstract), interactive clickable/removable tag pills with library-wide `<datalist>` autocomplete, and bulk **+ Tag Selected** & **+ Collection** actions in the List multi-select bar.
- **PDF Zen Focus Mode & `?` Keyboard Shortcuts Modal (`PDFStudioReader.tsx`, `KeyboardShortcutsModal.tsx`):**
  - Added `Shift+F` **Zen Focus Reading Mode** (hides chrome and sidebars with a minimal floating `p. N/M · Exit (Esc)` pill) and a global `?` Keyboard Shortcuts reference modal.

## 7.0.0 — 2027-01-02

Native Six-Platform Targeting & Unified Cross-Device Personal Workspace Sync — connecting **Android, Windows, Linux, macOS, iOS/iPadOS, and Web** natively over **Scientifica Sync Protocol v1** (`https://collab.scientifica.aulenor.com/api/sync/*`) with 1-click `scientifica://sync` OS deep-link pairing, deterministic CRDT/LWW conflict-free merge, tombstone deletion propagation, and non-destructive local PDF preservation.

### Highlights
- **Cloudflare Durable Objects Cross-Device Sync API (`collab-worker/src/syncEngine.ts`, `engine.ts`, `index.ts`):**
  - Added `/api/sync/vaults` and `/api/sync/vaults/:id/{status,pull,push}` backed by isolated SQLite tables inside `LabRoomDO` (`vault:<id>`), storing only SHA-256 hashed secrets, enforcing header-only `X-Scientifica-Sync-Secret` authentication (rejecting query-string secrets with `HTTP 400`, missing auth `401`, wrong secret `403`), hard `2 MiB` payload & item ceilings, per-IP rate limiting, and deterministic conflict-free merging (DOI/arXiv/ID dedup, tag/vote unions, LWW timestamps, tombstone enforcement).
- **Web PWA Sync Studio (`web-app/src/services/sync.ts`, `SyncVaultModal.tsx`, `App.tsx`):**
  - Added a topbar **Sync** button with live revision badge, 1-click Vault creation, `#sync=` web pairing links, native `scientifica://sync` URI copy, compact `<vaultId>:<secret>` pairing, Connected Devices roster, tombstone tracking on delete, and direct link to `https://auth.aulenor.com/security` for opt-in 2FA — preserving local IndexedDB PDF blobs untouched during sync.
- **Linux & Windows Native GPUI Desktop + CLI + OS Protocol Handlers (`crates/scientifica-core/src/sync.rs`, `scientifica-cli`, `crates/scientifica-desktop`, `packaging/linux/`, `packaging/windows/`):**
  - Added zero-extra-crate HTTPS sync engine (`curl --proto =https`, header-only secret, stdin JSON), CLI commands (`scientifica sync init | connect | now | status | disconnect`), GPUI Desktop sidebar 1-click sync + startup `scientifica://sync` deep-link handling, and OS URI scheme registration in `com.aulenor.scientifica.desktop`, Windows `AppxManifest.xml` (`windows.protocol`), and `scientifica-file-associations.reg`.
- **Apple Native macOS & iOS/iPadOS (`WorkspaceSyncService.swift`, `KeychainService.swift`, `AppState.swift`, `CollaborationView.swift`, `ScientificaMobileApp.swift`, `MobileScreens.swift`, `project.yml`):**
  - Built native Swift `WorkspaceSyncService` with Keychain secret storage, `.onOpenURL` `scientifica://sync` handling on both macOS and iOS/iPadOS, `CFBundleURLTypes` registration in `project.yml` + regenerated `Scientifica.xcodeproj`, in-app Sync UI, and non-destructive preservation of local `Attachment` PDFs.
- **Android Native (`WorkspaceSyncClient.kt`, `AndroidManifest.xml`, `MainActivity.kt`):**
  - Built pure-Kotlin RFC-8259 JSON + `HttpURLConnection` `WorkspaceSyncClient` with atomic app-private config persistence, `scientifica://sync` `<intent-filter>` deep linking, and a live Cross-Device Personal Sync card in the Android Compose UI.
- **Unified Multi-Platform CI & Release Workflows (`.github/workflows/ci-all-runtimes.yml`, `release-all-platforms.yml`):**
  - Expanded continuous CI to cover Web, Cloudflare Workers, Python C-ABI, Android Kotlin, macOS/iOS SwiftPM, and Linux/Windows Rust, and added a tag/manual all-platform release packager covering Windows, Linux, macOS, Android, and Web PWA.

## 6.5.0 — 2027-01-02

Cross-Runtime Golden Vector Parity Suite & Remaining P1/P2 Hardening — unifying numerical & scientific verification across Web, Rust, Apple Swift, and Android Kotlin via a single shared `Tests/golden_vectors.json` contract while closing the remaining P1/P2 PDF, parser, CLI, and native Apple/Android defects (`192 / 192` passing tests across all 6 runtimes).

### Highlights
- **Shared Cross-Runtime Golden Vectors (`Tests/golden_vectors.json`, `goldenVectors.test.ts`, `stress_torture.rs`, `StressTortureTests.swift`, `SharedGoldenVectorsTest.kt`):**
  - Established a single canonical JSON golden-vector suite loaded and asserted identically by Vitest (TypeScript), Cargo (Rust), SwiftPM (Swift), and JUnit (Kotlin) covering Welch's *t*, small-$p$ log-space Fisher's Exact 2×2 (`(42, 8, 6, 94)` — eliminating additive `+1e-15` drift across Rust, Swift, and Kotlin simultaneously), short-oligo (`<14 bp`) & long-oligo DNA $T_m$, GRIM/GRIMMER, `statcheck`, and Transformer VRAM.
- **PDF Studio & Binary PDF P1/P2 Polish (`PDFPageTile.tsx`, `PDFStudioReader.tsx`, `pdfExporter.ts`, `pdfDiffEngine.ts`, `PDFDocumentToolsModal.tsx`, `PDFDiffModal.tsx`, `PDFOrganizeModal.tsx`, `PDFSignatureModal.tsx`):**
  - Replaced `PDFPageTile` `exactSize` state with synchronous `(pageDimsPt, scale, rotation)` sizing, canonical rotated table extraction, Unicode whole-word search lookarounds (`(?<![\p{L}\p{N}_])`), exact multi-line search `<mark>` slicing, StrictMode-safe Undo/Redo with highlight sidebar sync, and gated Layer-7 `pointer-events` so placed notes/stamps never block drawing tools.
  - Added `/Rotate 90/180/270` support across `applyWatermarkToPdf`, `applyHeaderFooterAndBates`, and `cropPdfPages`, Patience-style unique-anchor partitioning in `diffPageText` for >450-word pages, visual-line multi-word matching + descender padding in `handleBulkSearchAndRedact`, in-place `/Outlines` & `/AcroForm` preservation in `optimizePdfDocument`, canvas cleanup across Organize/Diff modals, and `PDFSignatureModal` `hasStroke` reset + `maxWidth` text fitting.
- **Scientific Math, Parsers, App Shell & Network Polish (`scientificMath.ts`, `scientificFiles.ts`, `parityEngines.ts`, `legacyParity.ts`, `network.ts`, `App.tsx`):**
  - Added exact Studentized Range Tukey HSD p-values (`studentizedRangeUpperTailP` / `tukeyP`), direct `erfc` normal tails (eliminating lower-tail cancellation at $|z| \ge 8.3$), high-`df` Wilson–Hilferty $\chi^2$, RFC-4180 multiline quoted CSV parsing, PDB `ENDMDL`/`altLoc` + dynamic mmCIF `_atom_site` column mapping, wrapped multi-line FASTQ parsing, Typst `@citekey` scanning with email exclusion, YAML-safe `CITATION.cff` quoting, Unicode `parseAuthors`, single-line RIS export, OS `.csljson`/`.xfdf` routing + unique citekeys, bounded AI chat history with quota eviction, 5s SSO fetch timeout, Anthropic image MIME filtering, and truncated JSON error formatting.
- **Rust CLI/Bridge, Python SDK & Native Apple Polish (`integrity.rs`, `genomics.rs`, `bridge.rs`, `scientifica-cli`, `bindings/python/scientifica.py`, `MobileScreens.swift`, `PDFProSheets.swift`, `ScientificaSettingsView.swift`, `MLAndInformationTheoryEngine.swift`):**
  - Added atomic temp+`sync_all`+rename `write_file_atomic` across CLI PDF writes and `--watch-bib`, FASTA header stripping in `dna_summary`, CLI `--out` validation & `CARGO_PKG_VERSION` UA, removed stale `scientifica-cli/Cargo.lock`, added Python `ctypes` negative-integer guards for `grim`/`grimmer`, rendered iOS `statusMessage` banners in `MobileRootTabView`, cached macOS `MacPDFOrganizeSheet` thumbnails, read macOS Settings version from `CFBundleShortVersionString`, and aligned Swift `estimateTransformerVRAM`.

## 6.4.0 — 2027-01-01

Multi-Platform Forensic Security, Correctness & Reliability Hardening — fixing 41 P0 and high-impact P1 defects uncovered in our comprehensive adversarial audit across Browser PWA, PDF Studio, Binary PDF Engines, Scientific Math/Parsers, Rust Core/CLI/Desktop/FFI, Apple macOS/iOS/iPadOS, Android Native, and Cloudflare Workers.

### Highlights
- **PDF Studio & Binary PDF Hardening (`PDFStudioReader.tsx`, `PDFPageTile.tsx`, `pdfExporter.ts`, `pdfGeometry.ts`, `pdf_pro.rs`, `PDFProEngine.swift`, `PdfProEngine.kt`):**
  - Fixed web text-selection highlight mapping (removed duplicate `data-pdf-page` attribute on `.textLayer`, un-rotated selections before merging rects, restored rotated underline/strikethrough alignment), guaranteed virtualized canvas eviction & visible-page tracking, paper-switch state resets, and keyboard shortcut guards.
  - Enforced fail-closed 16 MP rasterization caps for forensic redactions, blocked exporting PDFs containing unapplied redaction boxes, rejected encrypted PDFs cleanly, upgraded Double-Blind metadata sanitizers across Web, Rust, Apple, and Android to full non-incremental rewrites stripping `/Info`, `/Metadata` XMP streams, `/OpenAction`, and `/AA` with zero leaked author bytes, and fixed PDF `/Kids` merge ordering, inherited `/MediaBox`/`/Resources`, AcroForm WinAnsi encoding & field clearing, and nested-array content-stream tokenizer termination.
- **Cloudflare Workers & Client Security (`gateway-worker`, `collab-worker`, `network.ts`, `CollaborationService.swift`, `CollabClient.kt`):**
  - **Gateway DLP:** Full multiline PEM private-key redaction, linear non-ReDoS patterns, JSON key + query-string DLP scanning (`HTTP 400`), `gzip`/`deflate` stream decompression (`HTTP 415` on unknown encodings), and bounded non-JSON payload checks.
  - **Lab Rooms & OA Proxy:** Streaming O(1)-RAM `/api/oa-pdf` proxy, pre-2007 arXiv path encoding, per-member cryptographic `memberToken` (`X-Scientifica-Member-Token`), header-only `X-Scientifica-Invite` (rejecting query-string secrets with `HTTP 400`), role & membership enforcement blocking `Observer` writes and blind-screening PRISMA spoofing, and per-IP sliding-window rate limiting. Moved BYOK Gemini API keys from URL `?key=` to the `x-goog-api-key` header.
- **Scientific Math, File Parsers & ELN Integrity (`scientificMath.ts`, `scientificFiles.ts`, `manuscriptEngine.ts`, `parityEngines.ts`, `manuscript.rs`, `sci_files.rs`, `biostats.rs`, `BioinformaticsAndGenomicsEngine.swift`, `PhysicsConstantsAndUnitEngine.swift`):**
  - Switched ELN SHA-256 witnessing to recursive canonical JSON key sorting; moved Fisher's exact test to log-gamma space (eliminating overflow for large cohorts); added exact small-`n` untied Mann–Whitney/Wilcoxon distributions and finite RR/ROC bounds; fixed `statcheck` scientific-notation/inequality/domain checks, GRIMMER `n=2,3` realizability, multi-molecule SDF implicit hydrogens & IUPAC inorganic Hill formulas, European semicolon-CSV decimal commas, case-sensitive SI unit prefixes, BibTeX `%` comments & escaped braces, and short-oligo `saltAdjustedTmC`.
- **Workspace Persistence, Rust Core & Native Apple/Android Reliability (`App.tsx`, `storage.ts`, `LibraryWorkspace.tsx`, `legacy_parity.rs`, `bridge.rs`, `ffi.rs`, `PDFReaderView.swift`, `MobileScreens.swift`, `NativePdfReaderScreen.kt`, `MainActivity.kt`):**
  - Prevented silent IndexedDB read failures from overwriting user libraries, awaited PDF deletion/copy and full cascade cleanup (including AI threads) on paper merge/delete, fixed Rust UTF-8 char-boundary slicing across `statcheck`/RIS/BibTeX/outlines, wrapped all C-ABI `extern "C"` entrypoints in `catch_unwind`, removed wildcard CORS on `scientifica serve`, enforced HTTPS-only CLI downloads, fixed macOS/iPad/Android PDF canvas coordinate transforms & bounded URI memory reads, and fixed Android `savedInstanceState` intent & Cohen's κ screening logic.

## 6.3.0 — 2027-01-01

Cross-Library Full-Text PDF Search, Saved Smart Searches, Reciprocal Related Papers, 1-Click Notes-from-Annotations Compiler & True Zero-Warning Lazy `pdf-lib` Code Splitting — closing the final daily-workflow and bundle-efficiency gaps before v7.0 native store distribution.

### Highlights
- **IndexedDB Cross-Library Full-Text PDF Search (`storage.ts`, `legacyParity.ts`, `LibraryWorkspace.tsx`, `CommandPalette.tsx`, `App.tsx`):**
  - Upgraded browser IndexedDB schema (`v2`, `pdf_fulltext` store) to persist extracted per-page text locally whenever any PDF is opened. Searching in the Library bar OR `⌘K` Command Palette now matches phrases across every indexed PDF, shows highlighted **`p. N · K×`** snippet previews, and jumps straight to the exact matching PDF page on click.
- **Saved Smart Searches, Reciprocal Related Papers & 1-Click `→ Notes` Compiler (`LibraryWorkspace.tsx`, `PDFStudioReader.tsx`, `legacyParity.ts`):**
  - Save any query + facet combination as a persistent 1-click **Smart Search** chip; link/unlink **Related Papers** reciprocally (`A ↔ B`) inside `Paper → Info` with 1-click jump; and compile all PDF highlights & sticky notes into structured Markdown Research Notes with 1 click (`→ Notes` in the `Notes` drawer).
- **True Lazy `pdf-lib` Code Splitting & Release Readiness (`PDFStudioReader.tsx`, `LibraryWorkspace.tsx`, `ResearchStudios.tsx`, `docs/APP_STORE_METADATA.md`, `site/roadmap.html`):**
  - Replaced all static `pdfExporter.ts` imports in the initial bundle path with on-demand `await import("./pdf/pdfExporter")`, keeping `pdf-lib` (`437 KB`) lazily loaded only when exporting/editing binary PDFs and eliminating Vite's static/dynamic chunk warning. Updated `APP_STORE_METADATA.md` and `site/roadmap.html` to `v6.3.0`.
- **Archival Reading Room & Workbench UI Polish (`index.css`, `PDFStudioReader.tsx`, `PDFPageTile.tsx`, `App.tsx`, `LibraryWorkspace.tsx`, `LiteratureSearchStudio.tsx`, `ScholarlyParityPanels.tsx`, `ResearchStudios.tsx`):**
  - Added recessed dual-mode desk (`--stage-bg`), distinct inspector panel surface (`--panel-bg`), hairline trim + contact paper shadow (`.pdf-page-sheet`), and scoped 10px vector `<select>` chevrons with zero label collision.
  - Refined PDF Studio into a 3-tier toolbar (`Annotate` | `Tools` | `Find` & `Panel`) with stable citation jump-history controls, flattened zoom readout, 3-cluster Document Tools ribbon, and zero-overlap 7-tab right drawer.
  - Streamlined `Find Papers` with a single inset segmented source tablist and tactile `OA PDF only` switch, compacted the Scientific AI drawer header (`36px` + `30px` context scope rail), unified Library export/citation rows, upgraded Biostatistics/PRISMA/ELN studio headers and scrollable tab rails, and verified `0px` horizontal overflow across `390×844` mobile views.

## 6.2.0 — 2027-01-01

Complete Day-1 Legacy Feature Parity Across All 6 Platforms — onboarding every foundational workflow built since Scientifica's original Zotero & early-Rust editions across Browser PWA, Rust Core/CLI/Python SDK, macOS, iOS/iPadOS, Android, and Linux/Windows GPUI Desktop.

### Highlights
- **Direct Clickable Bibliography Rows in PDF TextLayer (`PDFPageTile.tsx`, `legacyParity.ts`, `PDFStudioReader.tsx`):**
  - Column-aware bibliography span detection highlights entire numbered reference entries (including wrapped continuation lines and two-column bibliographies) on hover and opens a pinned **Selected Reference Card** in the `Refs` drawer on click (`Open Saved PDF`, `Fetch Public PDF`, `Search copies`, `Copy`).
- **Batch Reference PDF Tracing, PDF Identity Verification & Source Provenance (`PDFStudioReader.tsx`, `LibraryWorkspace.tsx`, `legacy_parity.rs`, `LegacyParityEngine.swift`, `LegacyParityEngine.kt`):**
  - Added 1-click **`Trace Public PDFs`** in `Refs` with paced concurrency (`<= 3` concurrent lookups), live progress bar, anti-wrong-article PDF identity checks (`verifyPdfIdentity`), reference search & status filters, and a **Source Provenance** card on `Paper → Info` across Web, macOS, iOS, Android, GPUI Desktop, and CLI (`scientifica provenance <PUB_ID>`).
- **Full-Parity Scientific AI Workbench + Top-Level 1-Click `AI` Tab (`ScholarlyParityPanels.tsx`, `PDFStudioReader.tsx`, `AIChatAndConnectionsView.swift`):**
  - Promoted **`AI`** to a top-level right-drawer tab (and 1-click `AI Chat` on no-PDF headers), added rich Markdown rendering (headings, GFM tables, lists, inline math, fenced code blocks with **Copy**), clickable **quoted paper title chips** (`Verify quoted works` → `Find Papers`), **`+ Add Context`** multi-paper comparison + drag/drop/paste local files & screenshots, **"Paper vs General chat"** toggle, **`Stop` (`AbortController`)**, **Copy Answer**, **Retry**, **Jump to latest ↓**, and **20-thread local history persistence** (zero API keys stored).
- **Safe Read-Only Zotero SQLite Importer & Multi-Source AI Context Packager (`legacy_parity.rs`, `ffi.rs`, `bindings/python/scientifica.py`, `scientifica-cli`, `scientifica-desktop`):**
  - Added snapshot-copy read-only `import_zotero_sqlite` (`scientifica import-zotero <zotero.sqlite>`, GPUI Desktop `.sqlite` open/drop, C-ABI `scientifica_import_zotero_sqlite_json`, Python SDK `sci.import_zotero_sqlite(...)`) importing papers, authors, collections, tags, and Zotero PDF highlights without locking live Zotero, alongside `scientifica context <PUB_ID> [--compare ID2] [--passage TEXT] [--file PATH]`.
- **Search Confidence Disambiguation & `+ Chat` (`LiteratureSearchStudio.tsx`, `App.tsx`):**
  - Title verification searches separate confident matches at top with `Exact title match` badges, collapse lower-similarity records under `"Other unverified records"`, prioritize `"Open Local PDF"`, and let users click **`+ Chat`** to attach any indexed record straight into Scientific AI.

## 6.1.0 — 2027-01-01

Talk to Selection, Talk to Figure (Multimodal Vision) & Ask-About-Answer Follow-Up — restoring and expanding the signature Zotero-Scientifica passage-dialogue workflow directly inside PDF Studio (`Ask AI` & `Find Papers` right in the floating PDF text-selection popover, `Ask AI` directly from 300-DPI Figure Snips with OpenAI/Anthropic/Gemini/OpenRouter vision support, multi-turn conversation history, and highlight-to-quote `Ask about this` inside AI answers).

### Highlights
- **Floating PDF Selection Popover → `Ask AI` & `Find Papers` (`PDFStudioReader.tsx`, `LibraryWorkspace.tsx`, `App.tsx`, `LiteratureSearchStudio.tsx`):**
  - Highlighting any text on a PDF page now offers 1-click **`Ask AI`** (opens `Paper → AI Chat` immediately with the exact de-hyphenated `Selected text · p. N` attached locally as a removable context chip and contextual `Explain`, `Critique`, `Verify math/stats` starters — nothing transmitted until you press `Ask`) and **`Find Papers`** (jumps straight to OpenAlex/arXiv/PubMed search pre-filled with the selection).
- **Talk to 300-DPI Captured Figures (`PDFStudioReader.tsx`, `network.ts`, `ScholarlyParityPanels.tsx`):**
  - Added **`Ask AI`** directly inside the 300-DPI Figure Snip modal, attaching the captured PNG thumbnail to `BYOKScientificAIPanel` and sending native multimodal image blocks across Anthropic (`image/base64`), Google Gemini (`inline_data`), and OpenAI/OpenRouter/Custom (`image_url`) alongside multi-turn conversation history.
- **Select Answer Text → `Ask about this` Follow-Up (`ScholarlyParityPanels.tsx`):**
  - Highlighting any sentence inside an assistant response pops up a floating **`Ask about this`** button that quotes the passage into your next follow-up turn.

## 6.0.0 — 2027-01-01

Super-Native Cross-Platform Scientific File Handling + Adobe Acrobat Pro Studio Milestone — OS-level file associations & direct openers for PDFs and 20+ scientific file extensions (`.pdf`, `.xfdf`, `.bib`, `.ris`, `.enw`, `.nbib`, `.tex`, `.qmd`, `.rmd`, `.typ`, `.ipynb`, `.csv`, `.tsv`, `.fasta`/`.fa`, `.fastq`, `.pdb`, `.cif`/`.mmcif`, `.sdf`/`.mol`, `.scientifica-pack`, `.png`/`.jpg` → PDF) across **all 6 platforms** (Browser PWA `file_handlers`/`launchQueue`, macOS `CFBundleDocumentTypes` + UTIs + `.onOpenURL`, iOS/iPadOS Files/Share `.onOpenURL`, Android `ACTION_VIEW`/`ACTION_SEND` intents, Linux XDG `.desktop` + `shared-mime-info`, Windows MSIX + HKCU registry + GPUI CLI args), paired with a dedicated **Adobe Acrobat Pro Tools Ribbon**, **Multi-Document Tab Strip**, **PDF → Clean Markdown / Word RTF Converters**, and native offline **Scientific File Studio** viewers (`163+` automated tests verified across Rust, Apple SwiftPM, Web Vitest, Android Kotlin, Workers & Python C-ABI SDK).

### Highlights
- **Adobe Acrobat Pro Tools Ribbon & Multi-Document Tab Strip (`PDFStudioReader.tsx`, `App.tsx`, `pdfExporter.ts`):**
  - Surfaced every Adobe Acrobat Pro workflow into a 1-click collapsible **Acrobat Tools** ribbon (`Organize`, `Watermark`, `Bates`, `Crop`, `Fill & Sign`, `Forms`, `Redact`, `Blind Clean`, `Preflight`, `Images→PDF`, `Compare`, `Burn .pdf`, `→ .md`, `→ .rtf`) alongside a persistent **Multi-Document Tab Strip** holding multiple open PDFs and scientific files simultaneously (`⌘O` / global drag-and-drop / OS double-click).
  - Added `exportPdfAsCleanMarkdown` (de-hyphenated `.md`) and `exportPdfAsWordRtf` (Word/Pages/LibreOffice `.rtf`) plus automatic local `.png`/`.jpg` → multi-page PDF conversion.
- **Native Scientific File Engine & Viewers Across All 6 Runtimes (`sci_files.rs`, `scientificFiles.ts`, `ScientificFileStudio.tsx`, `ScientificFileInspector.swift`, `ScientificFileInspector.kt`):**
  - Built clean-room parsers across Rust Core (exposed via C-ABI `scientifica_inspect_file_path_json`, CLI `scientifica inspect <FILE> [--json]`, and Python SDK `sci.inspect_file(path)`), TypeScript/React, Swift, and Kotlin covering `.csv`/`.tsv` (sortable grid + automatic Mean/SD/Median/IQR stats), `.ipynb` (Jupyter markdown/code/stdout/inline plots), `.fasta`/`.fastq` (color-coded bases, GC%, Tm, Phred Q30, reverse complement), `.pdb`/`.cif` (interactive drag-to-rotate 3D Cα backbone SVG + resolution/helices/sheets/ligands), `.sdf`/`.mol` (2D vector chemical structure SVG + Hill formula + IUPAC MW), and `.tex`/`.qmd`/`.typ`/`.md` (outline + live `statcheck` + double-blind audit).
- **OS-Level Native File Associations on Every Operating System (`manifest.webmanifest`, `project.yml`, `ScientificaApp.swift`, `ScientificaMobileApp.swift`, `AndroidManifest.xml`, `MainActivity.kt`, `crates/scientifica-desktop/`, `packaging/linux/`, `packaging/windows/`):**
  - **Web PWA**: Full Web App Manifest `file_handlers` + `window.launchQueue.setConsumer` + global drag-and-drop + `⌘O`.
  - **macOS & iOS/iPadOS**: Complete `CFBundleDocumentTypes`, `UTExportedTypeDeclarations` (`com.aulenor.scientifica.pack`), `UTImportedTypeDeclarations`, `LSSupportsOpeningDocumentsInPlace`, `UISupportsDocumentBrowser`, `.onOpenURL` routing, and native SwiftUI Scientific File Inspector sheet.
  - **Android**: Full `ACTION_VIEW` & `ACTION_SEND` `<intent-filter>`s with `singleTop` `onCreate`/`onNewIntent` routing PDFs directly into `NativePdfReaderScreen` and scientific extensions into a Material 3 inspector dialog.
  - **Linux & Windows Desktop**: GPUI `new_with_files` startup argument handler + production XDG `.desktop`/`scientifica-mime.xml`/`install-mime.sh` and Windows MSIX `AppxManifest.xml` + HKCU `.reg` file associations.

## 5.1.0 — 2027-01-01

Archival Reading Room UI & UX Refinement — calm, borderless two-row top chrome & PDF Studio toolbar, zero-clipping right inspector tabs & single-active TOC navigation, zoomed PDF left-edge scroll fix, cohesive 4-way citation strip, multi-line wrapping Evidence Matrix fields, WCAG AAA dark-mode primary button contrast, and clean responsive mobile (`390×844`) PDF Studio chrome.

### Highlights
- **Calm Top Chrome & Quiet PDF Studio Toolbar (`App.tsx`, `PDFStudioReader.tsx`, `index.css`):**
  - Removed internal `IndexedDB` badge noise and excessive box borders from the header and PDF toolbar, replacing ~14 competing bordered boxes with grouped borderless ghost controls separated by `1px` hairlines while keeping recessed pills only on numeric page/zoom controls and active toggles.
  - Removed the literal `[PDF] ` prefix from the paper title switcher and replaced the cramped `20%` badge (and stray `Reading progress:` tooltip) with a razor-thin `2px` reading progress hairline along the bottom edge of the toolbar.
  - Layered base `<select>` styles inside `@layer base` so Tailwind utility classes (`border-0`, `border-transparent`) eliminate double borders around zoom presets and the center manuscript title.
- **Zero-Clipping Right Drawer, Subordinate Paper Sub-Tabs & Action Hierarchy (`PDFStudioReader.tsx`, `LibraryWorkspace.tsx`):**
  - Widened the right inspector drawer (`348px`/`364px`, responsive overlay on mobile) and upgraded the 6-tab strip (`Notes`, `Marks`, `Refs`, `Terms`, `Audit`, `Paper`) to crisp underline tabs with zero-noise count badges (only shown when `> 0`), permanently eliminating `"Pape"` clipping.
  - Subordinated `Info | Lineage | AI Chat | Cite` into a quiet recessed sub-bar, hid the redundant `Open PDF` CTA when already reading inside PDF Studio, turned `\cite{citekey}` into a 1-click copy chip, consolidated `\cite | [@key] | @typst | Bib` into one cohesive segmented control bar (plus a matching Library `.bib | .ris | CSL | Digest` segmented export group), and upgraded all 5 Evidence Matrix inputs to multi-line wrapping `<textarea>` fields.
- **Single-Active TOC Tree & Zoomed PDF Left-Edge Scroll Fix (`PDFThumbnailsAndOutline.tsx`, `PDFStudioReader.tsx`):**
  - Added single-node `findActiveOutlineId` resolution (plus explicit click pinning) so only one TOC heading highlights at a time with a crisp `2px` left accent bar, eliminating stacked double-highlighted rows when multiple sections share a page.
  - Fixed the CSS flex-centering overflow bug (`items-center` on horizontally scrollable `flex-col` stage) by centering via `mx-auto w-fit`, guaranteeing zero left-edge PDF clipping at `150%`–`300%` zoom with sidebars open.
- **Dark Mode WCAG AAA Contrast & Mobile `390×844` Polish (`index.css`, `App.tsx`, `PDFStudioReader.tsx`):**
  - Added deep archival navy (`#245190` + `#f8fafc` text, `7.8:1` AAA contrast) for solid primary accent buttons in Dark Mode, and refined `< 640px` mobile header/PDF toolbar density so all essential controls fit cleanly with `0px` horizontal overflow (`44/44` web unit tests passing + 5-view isolated Headless Chrome visual audit verified).

## 5.0.0 — 2026-12-31

Scientifica 5.0 Milestone — Native Python `ctypes` C-ABI SDK, Multi-Runtime CI Pipeline, Reproducible Release Packager, Modernized Ecosystem Docs & Complete 6-Runtime + 12-Gate Real Chromium Verification (`157/157` automated tests passing across Rust, Apple, Web, Android, Cloudflare Workers & Python `ctypes` SDK).

### Highlights
- **Zero-Dependency Native Python `ctypes` SDK (`bindings/python/scientifica.py`, `test_scientifica_sdk.py`):**
  - Loads the compiled `libscientifica_core.{dylib,so,dll}` shared library directly in-process with leak-free `scientifica_free_string` memory management, exposing `eval_omni`, `molar_mass`, `dna`, `grim`, `grimmer`, `welch`, `meta_analysis`, `egger_bias`, `mann_whitney`, `regression`, `anova_tukey`, `contingency_2x2`, `paired_bland_altman`, `roc_auc`, `kaplan_meier`, `fdr`, `statcheck`, `blind_audit`, `audit_bibtex`, `pdf_extract_text`, `pdf_preflight`, `pdf_refs`, and `pdf_stats` (`3/3` live `dylib` unit tests passing in `0.02s`).
- **Unified Multi-Runtime CI & Reproducible Release Packaging (`.github/workflows/ci-all-runtimes.yml`, `scripts/build-release-cli.sh`):**
  - Added GitHub Actions CI covering Browser PWA (`tsc` + `vitest` + `vite build`), Cloudflare Workers (`collab-worker` + `gateway-worker`), Android Kotlin unit tests, compiled native C-ABI Python `ctypes` SDK tests, and Portal HTML link integrity.
  - Added `scripts/build-release-cli.sh` producing stripped release `scientifica` CLI + `libscientifica_core` + `scientifica_core.h` + `SHA256SUMS.txt`.
- **Modernized `README.md`, `site/docs.html` Bridge/SDK Guide & 12-Gate Real-Browser E2E QA:**
  - Updated `README.md` across all 6 runtimes (removing legacy macOS-only statements), added Local Citation Bridge & Python SDK documentation in `site/docs.html`, and passed all 12 real isolated Headless Chrome E2E gates (`0` console/page/network errors, `0px` overflow across desktop `1440×900` & mobile `390×844`).

## 4.8.0 — 2026-12-31

Smart Library Power Workflows, Keyboard Triage, Full Workspace Backup/Restore Archive, Multi-Paper Synthesis Digest & Live PRISMA 2020 Flow Diagram — faceted Library filtering (`All`, `Has PDF`, `No PDF`, `Annotated`, `Flagged`) + 5-way sorting + `j`/`k`/`Enter`/`f`/`q`/`c` keyboard triage, **Multi-Paper Synthesis Digest Export (`.md`)** grouped by semantic highlight theme across Browser PWA & Rust CLI (`scientifica lib digest`), **Schema v2 Full Workspace Backup & Restore** (preserving collections, highlights, on-page PDF annotations & bookmarks alongside publications, PRISMA, ELN & rebuttals with zero credentials), and a **Live Interactive PRISMA 2020 Flow Diagram Preview + Conflicts Queue Filter + PRISMA CSV Export** (`154/154` automated tests passing).

### Highlights
- **Faceted Library Filter Strip, Sorting & Keyboard Triage (`LibraryWorkspace.tsx`):**
  - Added instant facet pills (`All`, `Has PDF`, `No PDF`, `Annotated`, `Flagged`), live PDF coverage `%` & highlight count metrics, 5-way sorting (`Added`, `Year ↓`, `Year ↑`, `Title A–Z`, `Highlights`), and keyboard-first paper triage (`j`/`k` navigate, `Enter` open PDF Studio, `f` favorite, `q` reading queue, `c` copy `\cite{key}`).
- **Multi-Paper Synthesis Digest Export (`parityEngines.ts`, `integrity.rs`, `scientifica lib digest`):**
  - Added semantic multi-paper Markdown synthesis digests grouping anchored highlights across papers by theme (`Key Findings`, `Methodology`, `Equations`, `Limitations`, `Background`) with exact `(citekey, p. N)` citations in both Browser PWA (toolbar & batch action bar) and Rust CLI (`scientifica lib digest [--out FILE.md]`).
- **Full Zero-Credential Workspace Backup & Restore (`CollaborationAndToolkit.tsx`, `App.tsx`):**
  - Upgraded Research Packs to schema `v2` **Full Backup / Restore**, capturing and restoring `publications`, `collections`, `highlights`, `screeningRecords`, `labEntries`, `rebuttalProjects`, plus every paper's on-page PDF annotations and bookmarks with zero credentials exported.
- **Live Interactive PRISMA 2020 Flow Diagram, Conflict Filter & CSV Export (`ResearchStudios.tsx`):**
  - Rendered an updating PRISMA 2020 SVG flow diagram live inside `PrismaStudio`, added `All / Undecided / Conflicts` screening filters, and added 1-click **PRISMA CSV** export right next to **Export PRISMA SVG**.

## 4.7.0 — 2026-12-31

Localhost Live Citation & Computation Bridge (`scientifica serve`) for Jupyter, Quarto, RStudio, Pandoc, Typst & Neovim + Multi-Format Cross-Platform Quick-Cite & CSL-JSON/RIS Export — pure-Rust, zero-dependency `127.0.0.1` HTTP bridge directly over SQLite WAL (`GET /health`, `/api/search`, `/api/library.bib`, `/api/library.ris`, `/api/library.json`, `/api/cite/<key>`, `POST /api/eval`, `POST /api/audit`, plus `--watch-bib`), zero-dependency Python client (`scripts/scientifica_bridge.py`), and 1-click **Quarto `[@key]`**, **Typst `@key`**, **RIS (`.ris`)**, and **CSL-JSON (`.csl.json`)** copy/export across Browser PWA, macOS, GPUI Desktop, Android & CLI (`154/154` automated tests passing + live localhost TCP integration test verified).

### Highlights
- **Zero-Dependency Localhost Citation Bridge (`crates/scientifica-core/src/bridge.rs`, `scientifica serve`):**
  - Added `scientifica serve [--port 23119] [--watch-bib OUT.bib]` bound strictly to `127.0.0.1` so Quarto (`bibliography: http://127.0.0.1:23119/api/library.bib`), JupyterLab, RStudio, Neovim, and VS Code can search the local SQLite WAL library via FTS5, fetch live BibTeX/RIS/CSL-JSON, run any of the 510+ offline scientific evaluators (`POST /api/eval`), and audit live manuscript buffers (`POST /api/audit` running `statcheck` + double-blind leak detection).
  - Shipped a stdlib-only Python client (`scripts/scientifica_bridge.py`) verified end-to-end against a live `scientifica serve` daemon.
- **Cross-Platform Quarto, Typst, RIS & CSL-JSON Export Parity:**
  - Added `scientifica bib export csl` CLI export and 1-click **Quarto `[@key]`** and **Typst `@key`** quick-copy snippets across Browser PWA (`LibraryWorkspace.tsx`), macOS (`InfoInspectorView.swift`), Linux/Windows GPUI Desktop (`app.rs`), and Android (`MainActivity.kt`), plus 1-click `.ris` and `.csl.json` exports right in the Browser PWA Library toolbar and batch action bar.

## 4.6.0 — 2026-12-31

Clinical & Method-Agreement Biostatistics Parity + Full C-ABI Header Sync — exact two-tailed **2×2 Fisher's Exact Test & Pearson/Yates $\chi^2$ (with Woolf 95% OR CI, Haldane–Anscombe +0.5 zero-cell correction, Katz 95% RR CI, ARR/NNT, Sensitivity/Specificity/PPV/NPV/MCC)** and **Paired Student's $t$-Test + Tie-Corrected Wilcoxon Signed-Rank + Bland–Altman Method Agreement (Bias, 95% Limits of Agreement, Proportional Bias, Native Canvas & Publication SVG Plots)** across all 6 runtimes, plus 100% synchronized C-ABI header (`scientifica_core.h`) & UniFFI UDL (`153/153` automated tests passing).

### Highlights
- **Exact 2×2 Clinical Contingency Engine Across All 6 Runtimes:**
  - Implemented log-gamma exact two-tailed **Fisher's Exact Test**, Pearson & Yates continuity-corrected $\chi^2$, Woolf 95% Odds Ratio CI (automatic Haldane–Anscombe `+0.5` on zero cells), Katz 95% Relative Risk CI, ARR, NNT, Sensitivity, Specificity, PPV, NPV, and Matthews MCC across Rust (`contingency_2x2_exact`, C-ABI `scientifica_biostats_contingency_json`, CLI `scientifica stats fisher <a> <b> <c> <d>`, GPUI Desktop), Apple (`AdvancedBiostatisticsEngine.contingency2x2Exact`, macOS **2×2 Fisher** tab), Android (`ScientificaEngine.contingency2x2Exact`), and Browser PWA (`contingency2x2Exact`, interactive **2×2 Fisher** tab in `BiostatisticsStudio`).
- **Paired $t$-Test, Tie-Corrected Wilcoxon Signed-Rank & Bland–Altman Agreement Across All 6 Runtimes:**
  - Implemented paired Student's $t$-test (exact 95% mean difference CI, Cohen's $d_z$), tie-corrected Wilcoxon signed-rank test ($W^+$, $W^-$, continuity-corrected $Z$, exact normal $p$, matched-pairs rank-biserial $r$), and Bland–Altman method agreement (bias, SD, 95% LoA $\bar{d} \pm 1.96 s_d$, proportional bias slope & $p$) across Rust (`paired_t_wilcoxon_bland_altman`, C-ABI `scientifica_biostats_paired_json`, CLI `scientifica stats paired <PRE> <POST>`, GPUI Desktop), Apple (native SwiftUI `BlandAltmanCanvasView`), Android, and Browser PWA (`exportBlandAltmanSVG` + interactive **Paired / B–A** tab with 1-click **Download Bland–Altman SVG**).
- **Complete C-ABI Header Sync & Cross-Runtime Golden Parity:**
  - Synchronized all 8 `v4.3`–`v4.6` C-ABI symbols into `crates/scientifica-core/include/scientifica_core.h` and `scientifica_core.udl`, and locked golden numerical parity benchmarks for both new engines across Rust, Swift, Kotlin, and TypeScript (`153/153` tests).

## 4.5.0 — 2026-12-31

Golden Cross-Runtime Numerical Parity Suite, Offline PWA Hardening & Real-Browser E2E Bug-Hunt — synchronized cross-language golden numerical parity and degenerate edge-case torture tests across **Rust, Swift, Kotlin & TypeScript** (`152/152` automated tests passing), **Service Worker `v5` + `vite:preloadError` Lazy-Chunk Self-Heal + Enhanced PWA Manifest**, **C-ABI Null-Pointer Hardening** for all 8 new FFI entrypoints, and **3 Real-World PDF Studio P0 Fixes** caught & verified by a 9-gate isolated Headless Chrome E2E QA suite (`0` console/page/network errors, `0px` desktop & mobile overflow).

### Highlights
- **Golden Cross-Runtime Numerical Parity & Degenerate Edge-Case Torture Suite (Rust, Swift, Kotlin, TypeScript):**
  - Added identical canonical datasets asserting bit-consistent agreement across `crates/scientifica-core/tests/stress_torture.rs`, `Packages/ScientificaCore/Tests/ScientificaCoreTests/StressTortureTests.swift`, `android/app/src/test/java/com/aulenor/scientifica/core/StressTortureTest.kt`, and `web-app/src/engines/stress.test.ts` for Egger's regression intercept (`6.39634`, `SE=1.65054`, `t=3.87530`, `p=0.06060`), Tie-Corrected Mann–Whitney U (`U=2.0`, `Z=2.22026`, `p=0.02640`, `r_rb=0.84`), OLS Regression + exact Student-$t$ 95% Slope CI (`slope=2.00286`, `CI=[1.88103, 2.12468]`, `r=0.99904`, `rho=1.0`), One-Way ANOVA + Tukey–Kramer $q$ (`F(2,9)=454.7857`, `eta2=0.9902`, `q=14.522`), ROC-AUC, and Kaplan–Meier Survival — plus finite/zero-NaN/zero-panic guards on degenerate inputs and null-pointer C-ABI checks for all 8 new FFI functions.
- **3 Real-World PDF Studio Fixes Caught via Isolated Headless Chrome E2E QA:**
  - **PDF.js Y-Coordinate Line-Break Recovery (`PDFStudioReader.tsx`, `pdfReferenceResolver.ts`):** Reconstructed geometric line breaks from PDF.js `item.transform[5]` baseline deltas whenever a PDF omits `hasEOL` (common in LaTeX, IEEE, and `pdf-lib` PDFs) and hardened `parseBibliographyFromPages` against inline `References [1] ...` blocks, ensuring reliable heading detection, bibliography extraction, and caption lookups.
  - **In-Place Cited Reference Library Import (`App.tsx`, `LibraryWorkspace.tsx`):** Clicking `+ Library` or `Import All` inside the PDF `Refs` drawer or Citation Lineage panel now adds cited papers in the background without closing or switching away from the active PDF.
  - **Unblock Navigation Rail in PDF Reading Mode (`App.tsx`, `LibraryWorkspace.tsx`):** Memoized `handleReadingPdfChange` and stored the callback in a ref so opening the left navigation rail while reading a PDF never re-triggers the auto-collapse effect.
- **Offline PWA & Lazy-Chunk Reliability (`web-app/public/sw.js`, `manifest.webmanifest`, `src/main.tsx`):**
  - Bumped Service Worker cache namespace to `scientifica-web-v5`, added `vite:preloadError` automatic reload recovery for stale lazy chunks across deploys, and enriched `manifest.webmanifest` (`id`, `scope`, `categories`, `maskable` icon purpose).

## 4.4.0 — 2026-12-31

In-PDF Bibliography Extraction & 1-Click Library Import, PDF Document Telemetry, Batch Range & Heading Split, Annotation Search, Reading Progress & Interactive Duplicate Merge — deterministic offline **PDF Reference Extraction (DOIs, arXiv IDs, years, titles → `.bib` & 1-Click Library Import)** and **Document Telemetry (words, reading time, headings, figures, tables, DOIs)** across all 6 runtimes, **Batch PDF Split by Custom Ranges (`1-2; 3-5`) or Detected Headings** in `PDFOrganizeModal`, **On-Page Marks Text Search & `%` Reading Progress** in `PDFStudioReader`, and an **Interactive Side-by-Side Lossless Duplicate Merge Modal** in `LibraryWorkspace` (`148/148` automated tests passing).

### Highlights
- **In-PDF Reference Extractor & Document Telemetry Across All 6 Runtimes:**
  - Implemented deterministic offline bibliography parsing (`extract_pdf_references`, `export_pdf_references_bibtex`, `compute_pdf_stats`) across Rust (`pdf_pro.rs`, C-ABI `scientifica_pdf_refs_json` / `scientifica_pdf_stats_json`, UDL, CLI `scientifica pdf refs [--bibtex]` & `scientifica pdf stats`, GPUI Desktop `Refs & Stats`), Apple (`PDFProEngine.swift`, macOS `PDFReaderView.swift`, iOS `MobileScreens.swift`), Android (`PdfProEngine.kt`, `NativePdfReaderScreen.kt`), and Browser PWA (`pdfReferenceResolver.ts` + new **Refs** drawer tab in `PDFStudioReader.tsx` with 1-click **+ Library**, **Import All**, and **Export .bib**).
- **Batch PDF Split by Custom Ranges & Detected Headings (`PDFOrganizeModal.tsx`, `pdfExporter.ts`):**
  - Added `splitPdfByRanges` and inline UI controls in `PDFOrganizeModal` to split compiled theses, proceedings, or multi-paper packets by semicolon-separated custom page range groups (`1-2; 3-5`) or automatically at every detected section heading page.
- **Marks Search, Reading Progress & Interactive Side-by-Side Duplicate Merge (`PDFStudioReader.tsx`, `LibraryWorkspace.tsx`, `App.tsx`):**
  - Added real-time annotation text/author/kind filtering in the `Marks` drawer and a live `%` reading progress badge next to the page navigator.
  - Added an interactive **Resolve Duplicates Modal** directly beside the Library `N dups` pill supporting per-group **Merge Losslessly** and **Merge All**, migrating local PDF blobs, on-page annotations, highlights, collections, and PRISMA records automatically.

## 4.3.0 — 2026-12-31

Full Biostatistics & Publication-Bias Parity + 53% Browser PWA Bundle Reduction — **Egger's Regression Test for Funnel Plot Asymmetry & Publication-Grade Funnel Plots**, **Tie-Corrected Mann–Whitney U Test (with Rank-Biserial $r$)**, **OLS Linear Regression (with Exact Student-$t$ 95% Slope CI, Residual SE, Pearson $r$, Spearman $\rho$ & Scatter SVG/Canvas Plots)**, and **One-Way ANOVA with Tukey–Kramer $q$ & Holm Post-Hoc Pairwise Comparisons** across all 6 runtimes, plus **Lazy Code-Splitting** slashing the Browser PWA entry chunk by 53% (`853.6 kB` → `403.2 kB`, zero Vite warnings) (`146/146` automated tests passing).

### Highlights
- **Publication Bias Funnel Plot & Egger's Test Across All 6 Runtimes:**
  - Implemented Egger's (1997) weighted regression test for funnel plot asymmetry (`SND = effect / SE` on precision `1 / SE`, exact Student-$t$ two-tailed $p$ with $df = k - 2$) across Rust (`egger_bias_test`, C-ABI `scientifica_biostats_egger_json`, CLI `scientifica stats meta`, GPUI Desktop `Biostats`), Swift (`AdvancedBiostatisticsEngine.eggerBiasTest`, native SwiftUI `FunnelPlotCanvasView` in `StatsWorkbenchView.swift`), Kotlin (`ScientificaEngine.eggerBiasTest`, Android Toolkit), and Browser PWA (`eggerBiasTest`, interactive 95% pseudo-CI SVG Funnel Plot + 1-click **Download Funnel SVG** in `BiostatisticsStudio`).
- **Tie-Corrected Mann–Whitney U, OLS Regression (95% Slope CI) & One-Way ANOVA + Tukey–Kramer Post-Hoc:**
  - Upgraded `mannWhitneyU` / added `mann_whitney_u` with exact tie-corrected variance ($\sigma_U^2 = \frac{n_1 n_2}{12}[(N+1) - \frac{\sum(t^3-t)}{N(N-1)}]$), two-tailed $p$, and rank-biserial $r$ side-by-side with Welch's $t$-test across all 6 runtimes (`scientifica stats mann-whitney`, C-ABI `scientifica_biostats_mann_whitney_json`).
  - Added OLS Linear Regression + Pearson $r$ + Spearman $\rho$ with exact Student-$t$ 95% slope CI and residual SE (`scientifica stats regress`, C-ABI `scientifica_biostats_regression_json`), native SwiftUI `RegressionScatterCanvasView`, and Browser PWA interactive SVG scatter plot + **Download SVG** (`exportRegressionSVG`).
  - Added One-Way ANOVA with $\eta^2$, $\omega^2$, and all-pairs **Tukey–Kramer Studentized range $q$ + Holm-Bonferroni adjusted post-hoc $p$-values** (`scientifica stats anova`, C-ABI `scientifica_biostats_anova_json`, macOS `ANOVA` tab, Browser PWA `ANOVA` tab, GPUI & Android Toolkit).
- **53% Smaller Browser PWA Entry Bundle via React Lazy Code-Splitting (`App.tsx`, `LibraryWorkspace.tsx`, `PDFStudioReader.tsx`, `vite.config.ts`):**
  - Split secondary workspaces (`ResearchStudios`, `ScholarlyParityPanels`, `CollaborationAndToolkit`, `LiteratureSearchStudio`), heavy PDF modals (`PDFOrganizeModal`, `PDFDocumentToolsModal`, `PDFDiffModal`, `PDFSignatureModal`), and `react-vendor` into on-demand / long-term cached chunks, dropping `index-*.js` from `853.61 kB` (`230 kB` gzip) to `403.22 kB` (`114.72 kB` gzip) with zero Vite bundle warnings.

## 4.2.0 — 2026-12-31

Complete Native Studio Parity across macOS, iOS/iPadOS, Android, Linux/Windows GPUI Desktop, Rust CLI & Browser PWA — interactive native **ROC-AUC & Kaplan–Meier Survival Canvas plots**, **1-Click Witnessed ELN & Referee Rebuttal PDF Exports** across every platform, **Standalone Publication-Grade SVG Exports** for Forest, ROC, and Kaplan–Meier charts, **Drag-and-Drop `.bib`/`.ris`/`.json`/`.pdf` Library Import**, and **CLI Sample-Size Power + SQLite ELN/Rebuttal PDF Commands** (`142/142` unit & stress tests passing + full real-Chromium E2E QA).

### Highlights
- **Apple Native macOS & iOS/iPadOS Studio Parity (`StatsWorkbenchView.swift`, `LabNotebookView.swift`, `PeerReviewStudioView.swift`, `MobileScreens.swift`):**
  - Added native **ROC-AUC** (`ROCCurveCanvasView`, Hanley–McNeil 95% CI, Youden's $J$ threshold) and **Survival (KM)** (`KaplanMeierCanvasView`, censor ticks, Mantel–Cox Log-Rank $\chi^2 / p$, approx HR) tabs directly into macOS `StatsWorkbenchView`.
  - Wired 1-click **Export PDF…** (`NSSavePanel`) for SHA-256 Witnessed ELN entries in `LabNotebookView` and Point-by-Point Referee Rebuttal Letters in `PeerReviewStudioView`, plus 1-tap `ShareLink` **Export PDF** on iOS/iPadOS `MobileNotebookTab` (`30/30` SwiftPM + 0-error macOS & iOS Simulator `swiftc -typecheck`).
- **Android Native Studio Parity (`MainActivity.kt`):**
  - Added **Export Witnessed PDF** (SAF `CreateDocument`) on every Android Lab Notebook card using `PdfBinaryProEngine.renderFormattedReportPdf`, and live Jetpack Compose `Canvas` **ROC-AUC** and **Kaplan–Meier Survival + Log-Rank** cards in the Toolkit tab (`19/19` Kotlin JUnit tests, 0 warnings).
- **Linux/Windows GPUI Desktop & Rust CLI (`biostats.rs`, `scientifica-cli`, `studios.rs`, `app.rs`):**
  - Added `required_sample_size_two_sample` (`inverse_standard_normal` Acklam CDF), CLI commands `scientifica stats power <D>`, `scientifica eln export-pdf <ID|latest> <OUT.pdf>`, and `scientifica rebuttal export-pdf <OUT.pdf>`.
  - Added live **ROC-AUC & Kaplan–Meier Survival** readouts inside GPUI `Biostats` studio and **Export PDF** buttons on GPUI ELN cards and Rebuttal Studio (`32/32` Rust tests, 0 warnings).
- **Browser PWA Publication SVG Downloads & Drag-and-Drop Library Import (`scientificMath.ts`, `ResearchStudios.tsx`, `LibraryWorkspace.tsx`):**
  - Added standalone SVG exporters (`exportForestPlotSVG`, `exportRocSVG`, `exportKaplanMeierSVG`) and 1-click **Download SVG** buttons across all three Biostatistics plots.
  - Added full **Drag-and-Drop `.bib`, `.ris`, `.json` (CSL-JSON), and `.pdf` Library Import** directly onto the Library List & Evidence Matrix panes (`41/41` Web tests + 100% green real Headless Chrome E2E across desktop `1440×900` & mobile `390×844`, 0 console/page/network/overflow errors).

## 4.1.0 — 2026-12-31

Intelligent Academic PDF Workflows, Camera-Ready Witnessed & Rebuttal PDFs, Bookmarked Reading Packets & Clinical Survival / ROC Biostatistics — **Ligature/De-Hyphenation Normalizer + 1-Click Auto-Detect Headings → Native PDF `/Outlines` TOC** across all 6 runtimes, **Camera-Ready Witnessed SHA-256 ELN & Point-by-Point Referee Rebuttal PDF Generators**, **Multi-Select Reading Packet PDF Merger** (combining selected papers with clickable `/Outlines` bookmarks per paper) + **Live Header/Footer/Bates Page Preview**, **Exact Tie-Aware ROC-AUC (Hanley–McNeil SE + SVG Curve)** & **Kaplan–Meier Survival + Mantel–Cox Log-Rank Test (SVG Step Plot)** across Rust, Swift, Kotlin & TypeScript, **Hardened JWT/HF/Slack Edge DLP**, and **Full Real-Chromium Headless E2E Verification** (`142/142` unit & stress tests passing).

### Highlights
- **PDF Ligature & De-Hyphenation Normalizer + Auto-Detect Headings → `/Outlines` TOC (All 6 Runtimes):**
  - Implemented clean-room `normalize_pdf_text` (expands Unicode ligatures `ﬁ/ﬂ/ﬀ/ﬃ/ﬄ/ﬅ/ﬆ`, removes soft hyphens, rejoins line-break hyphenated words `algo-\nrithm` → `algorithm`) and `auto_detect_pdf_headings` (detects canonical and numbered scholarly sections like `Abstract`, `1. Introduction`, `2.1 Methods`, `References`) → 1-click native ISO 32000 `/Outlines` TOC injection across Rust (`pdf_pro.rs`, C-ABI `scientifica_pdf_auto_toc_file`, CLI `scientifica pdf auto-toc`, GPUI Desktop `Auto-TOC`), Apple (`PDFProEngine.swift`, macOS `PDFReaderView.swift`, iOS `MobileScreens.swift`), Android (`PdfProEngine.kt`, `NativePdfReaderScreen.kt`), and Browser PWA (`pdfReferenceResolver.ts`, clean de-hyphenated selection Copy in `PDFStudioReader.tsx`, `Auto-Detect TOC → PDF` in `PDFThumbnailsAndOutline.tsx`).
- **Camera-Ready Witnessed ELN PDF, Referee Rebuttal PDF & Bookmarked Reading Packets:**
  - Built clean-room multi-page US Letter PDF report generators (`render_formatted_report_pdf` in Rust/Swift/Kotlin, CLI `scientifica pdf report-pdf`, and `renderLabEntryPdf` / `renderRebuttalPdf` in Browser PWA) so researchers can export tamper-evident SHA-256 Witnessed ELN protocols and formatted Point-by-Point Referee Rebuttal Letters in one click.
  - Added **Multi-Select Library Checkboxes + Batch Action Bar** (`LibraryWorkspace.tsx`) with **Merge Reading Packet PDF** (merges selected local PDFs into a single PDF with clickable `/Outlines` bookmarks pointing to every paper's start page), selected `.bib` export, and a 1-click **Duplicates** filter pill, plus a **Live Miniature Margin Preview** inside `PDFDocumentToolsModal.tsx`'s Header/Footer/Bates tab.
- **Clinical & ML Biostatistics Parity (ROC-AUC + Kaplan–Meier Survival & Mantel–Cox Log-Rank):**
  - Implemented exact tie-aware trapezoidal **ROC-AUC** (Hanley–McNeil SE, 95% CI, optimal Youden's $J$ threshold) and **Kaplan–Meier Survival Curves** (Greenwood SE, median survival, exact two-arm Mantel–Cox Log-Rank $\chi^2$ & $p$-value, approximate Hazard Ratio) identically across Rust (`biostats.rs`, C-ABI `scientifica_biostats_roc_json`/`km_json`, CLI `scientifica stats roc|survival`), Swift (`AdvancedBiostatisticsEngine`), Kotlin (`ScientificaEngine`), and Browser PWA (`scientificMath.ts` + interactive publication-grade SVG ROC & Kaplan–Meier step plots in `BiostatisticsStudio`).
- **Edge Worker Hardening, Zero-Warning Production Build & Real-Chromium E2E QA:**
  - Expanded `gateway-worker` DLP to redact compact JWTs (`eyJ...`), HuggingFace (`hf_...`), and Slack (`xox...`) tokens; expanded `collab-worker` OA allowlist (`royalsocietypublishing.org`, `iopscience.iop.org`); eliminated the Vite mixed dynamic/static chunk warning on `manuscriptEngine.ts`.
  - Verified **142 / 142 automated tests** (`32` Rust, `30` SwiftPM + macOS/iOS `swiftc -typecheck`, `41` Web, `19` Android, `11` Gateway DLP, `9` Collab Worker), **3-engine binary interop** (`pdf-lib`, `PDF.js`, Apple `PDFKit`), and **real Headless Chrome E2E QA** across desktop (`1440×900`) and mobile (`390×844`) viewports with 0 console/page/network/overflow errors.

## 4.0.0 — 2026-12-31

Flagship Scientific PDF Intelligence & Acrobat Pro Milestone — **Journal Submission PDF Preflight** (IEEE PDF eXpress / NIH eRA / Nature / Double-Blind), **PDF Stream Optimizer & Compressor**, **ISO 32000 `/Outlines` Bookmark TOC Embedding**, **Pure-Rust & Pure-Kotlin AcroForm Fill/Flatten**, **PNG Predictor (10–15) + `/ASCII85Decode` + Form XObject (`Do`) Decoding**, **In-PDF Inline Citation & Figure/Table Popover**, synchronized `v4.0.0` manifests across all 6 runtimes, and **15-gate Cross-Engine PDF 1.5 Interop Verification** (`pdf-lib` ↔ Rust CLI ↔ `PDF.js` ↔ Apple `PDFKit`).

### Highlights
- **Hardened Real-World ISO 32000 Engine in Pure Rust & Pure Kotlin (`crates/scientifica-core/src/pdf_pro.rs`, `pdf_engine.rs`, `android/.../core/PdfProEngine.kt`):**
  - Added full filter-chain decoding (`FlateDecode` with TIFF Predictor 2 & PNG Predictors 10–15 None/Sub/Up/Average/Paeth, `/ASCII85Decode`, `/ASCIIHexDecode`), recursive Form XObject (`/Subtype /Form` via `/Name Do`) text extraction, `/ObjStm`-aware accurate page counting in `PdfEngine::inspect`, and delimiter-safe PDF dictionary key lookup.
  - Added **Pure-Rust & Pure-Kotlin AcroForm Engine** (`inspect_acroform_fields` / `fill_acroform_pdf`), **PDF `/Outlines` TOC Writer & Reader** (`embed_pdf_outlines` / `read_pdf_outlines`), **PDF Optimizer & Stream Compressor** (BFS orphan garbage collection + best-level Flate stream compression), and **Journal Submission PDF Preflight** (`ieee`, `nih`, `nature`, `blind`, `general`: encryption, active `/JS`/`/OpenAction`, non-Standard-14 font embedding, unflattened AcroForms, page geometry, file-size budgets, double-blind metadata/text hygiene, and in-PDF `statcheck`).
  - Exported 4 new C-ABI symbols (`scientifica_pdf_preflight_file_json`, `scientifica_pdf_optimize_file_json`, `scientifica_pdf_forms_and_outlines_json`, `scientifica_pdf_embed_outlines_file`), refreshed `scientifica_core.udl`, added CLI commands `scientifica pdf preflight|optimize|forms|outlines`, and wired `Optimize PDF`, `Preflight`, and `Save TOC` into Linux/Windows GPUI Desktop (`29/29` Rust tests passing, 0 warnings).
- **Browser PWA Inline Citation Intelligence, `/Outlines` TOC, Preflight & Optimizer (`web-app/src/components/pdf/`):**
  - Built deterministic offline `pdfReferenceResolver.ts` parsing numbered (`[1]`, `1.`) and Author-Year bibliographies so selecting `[12]`, `(Vaswani et al., 2017)`, `Figure 2`, or `Table 1` inside `PDFStudioReader` surfaces an inline **Reference / Figure Preview Card** with DOI link, 1-click **Jump**, and 1-click **Pin Figure** directly inside the selection popover.
  - Added `embedOutlinesIntoPdf` (1-click **Embed TOC into PDF (`/Outlines`)** in the Bookmarks rail), `optimizePdfDocument` (PDF 1.5 compressed object streams), and `preflightPdfDocument` in a dedicated **Preflight & Opt** tab inside `PDFDocumentToolsModal.tsx` (`39/39` web tests passing).
- **Apple Native (macOS & iOS/iPadOS) & Android Native Parity (`PDFProEngine.swift`, `PDFProSheets.swift`, `PDFReaderView.swift`, `MobileScreens.swift`, `NativePdfReaderScreen.kt`):**
  - Added `embedOutlines`, `readOutlines`, `optimizePDF`, and `preflightPDF` to `ScientificaCore` (`30/30` SwiftPM tests + 0-error `swiftc -typecheck` on both `MacOSX.sdk` and `iPhoneSimulator.sdk`), wired **Preflight & Opt** tab + **Save Bookmarks into PDF TOC** on macOS and **Journal Preflight + Optimize** on iOS/iPadOS.
  - Wired **Journal PDF Preflight Dialog**, **1-Tap Optimize & Compress PDF**, **Fill AcroForms Dialog**, and **Save Notes/Pages as PDF `/Outlines` TOC** into Android `NativePdfReaderScreen.kt` (`17/17` Kotlin JUnit tests, 0 warnings).
- **Cross-Engine Binary Torture Verification & Complete Portal Sync:**
  - Verified **135 / 135 automated tests passing** across all 6 runtimes plus **15 / 15 real PDF 1.5 (`/ObjStm` + `/XRef`) cross-engine binary interop gates** (`pdf-lib` → Rust CLI → `pdf-lib` + `PDF.js` + Apple `PDFKit`), and refreshed all `scientifica.aulenor.com` pages (`index`, `docs`, `changelog`, `roadmap`, `privacy`, `404`, and `v4.0` release notes).

## 3.4.0 — 2026-12-31

Complete Acrobat Pro & Scientific PDF Intelligence Parity — clean-room ISO 32000 PDF 1.4–1.7 content-stream text extraction (`FlateDecode` + `/ObjStm` + `/ToUnicode` CMap) in pure Rust and pure Kotlin, direct compiled-PDF forensic auditing & diffing across CLI/Desktop/Android, Acrobat Pro **Bulk Search & Redact** across Browser/macOS/iOS, universal object drag/resize & right-click menus in Browser PWA, password-protected PDF unlock & on-page drawing overlays on Apple native, and full iOS Simulator + macOS compiler verification.

### Highlights
- **Pure-Rust PDF Text Extractor, Direct `.pdf` Forensic Audit, Split, Metadata & GPUI Upgrades (`crates/scientifica-core/src/pdf_pro.rs`, `ffi.rs`, `scientifica_core.h`, `scientifica-cli`, `crates/scientifica-desktop`):**
  - Implemented clean-room ISO 32000 `extract_pdf_pages_text` (decompresses `/FlateDecode` streams, unpacks `/ObjStm`, resolves `/Contents` arrays & `/ToUnicode` CMaps, decodes `BT..ET` `Tj`/`TJ` kerning & UTF-16BE), `read_pdf_metadata`, `update_pdf_metadata`, `split_pdf_pages`, `diff_pdf_files`, and `audit_pdf_bytes` (runs `statcheck` + Double-Blind text & binary `/Author` metadata leak checks directly on a compiled `.pdf`).
  - Exported 3 new C-ABI symbols (`scientifica_pdf_extract_text_json`, `scientifica_pdf_audit_file_json`, `scientifica_pdf_diff_files_json`) and added CLI commands `scientifica pdf text`, `scientifica pdf audit` (CI gate exiting `2` on decision errors or blind leaks), `scientifica pdf metadata`, `scientifica pdf split`, and `.pdf`-aware `scientifica pdf diff` (`28/28` Rust tests passing, 0 warnings on `scientifica-desktop`).
  - Upgraded Linux/Windows GPUI Desktop `InspectorTab::PdfStudio` with real binary PDF-text `Audit PDF`, `Split PDF`, and native `Compare PDF…` revision diffing.
- **Browser PWA Acrobat Pro Polish (`web-app/src/components/pdf/`):**
  - Added universal **Drag-to-Move & Corner Resize** handles for all placed objects (`rect`, `ellipse`, `areaHighlight`, `redaction`, `stamp`, `signature`, plus drag-to-move for Sticky Notes and Direct Text Callouts) and a **Right-Click Context Menu** (`Cycle Color`, `Mark Resolved`, `Duplicate`, `Delete`, `+Sticky Note`, `+Text Callout`, `+Stamp`) in `PDFPageTile.tsx`.
  - Added **Acrobat Pro Bulk Search & Redact (All Pages)** with 1-click **"Auto-Redact Detected Blind Leaks"** in `PDFDocumentToolsModal.tsx`, HTML5 **Drag-and-Drop thumbnail reordering** in `PDFOrganizeModal.tsx`, and a `?` **Keyboard Shortcuts Cheat-Sheet Modal** in `PDFStudioReader.tsx` (`37/37` web tests passing).
- **Apple Native macOS & iOS/iPadOS Upgrades (`PDFProEngine.swift`, `PDFProSheets.swift`, `PDFReaderView.swift`, `MobileScreens.swift`):**
  - Added `PDFProEngine.findMatchRedactionRects` (Acrobat Pro Bulk Search & 200-DPI Forensic Redact), `splitPages`, and `extractTableFromPage` (LaTeX `booktabs` / CSV) in `ScientificaCore` (`30/30` SwiftPM tests passing).
  - Added **Password-Protected PDF Unlock**, Back/Forward jump history, interactive on-page SwiftUI `Canvas` drawing/redaction overlay, fixed top-down `CropBox` annotation coordinates, Split All Pages, and Page Table Copy on macOS; added Password Unlock & Bulk Search & Redact on iOS/iPadOS (both macOS `MacOSX.sdk` and iOS `iPhoneSimulator.sdk` verified with `swiftc -typecheck`, 0 errors).
- **Android Native Full Scientific PDF Studio (`PdfProEngine.kt`, `NativePdfReaderScreen.kt`):**
  - Implemented clean-room pure-Kotlin `extractPagesText` (`FlateDecode` + `/ObjStm` + `/ToUnicode` CMap), `readMetadata`, `splitPages`, `diffPdfBytes`, and `auditPdfBytes` (`16/16` Android JUnit tests passing, 0 warnings).
  - Added **In-PDF Full-Text Search Bar** with 1-tap page match chips, **In-PDF Forensic Audit Dialog** (`statcheck` + double-blind text & metadata leaks with page jump), **Interactive Organize Pages Dialog** (rotate/reorder/duplicate/delete/blank cover), **Compare v2 PDF Diff Dialog**, and **300-DPI PNG Page Snip** export via SAF.
- **Verification Ledger:** **131 / 131 PASS** across all 6 runtimes (`28` Rust, `30` SwiftPM + macOS & iOS `swiftc -typecheck`, `37` Web, `16` Android, `11` Gateway DLP, `9` Collab Worker).

## 3.3.0 — 2026-12-31

Full Interactive Native PDF Pro Studio & Real-World PDF 1.5+ Binary Engine — closing the remaining binary and UI gaps across **macOS**, **iOS/iPadOS**, **Android**, **Linux/Windows GPUI Desktop**, **Rust Core / C-ABI / CLI**, and **Browser PWA**, with bidirectional Adobe `.xfdf` round-trip interchange across every runtime.

### Highlights
- **Real-World PDF 1.5+ Binary Engine in Rust & Kotlin (`crates/scientifica-core/src/pdf_pro.rs`, `android/.../core/PdfProEngine.kt`):**
  - Added full FlateDecode compressed `/ObjStm` object-stream unpacking (`flate2` in Rust, `java.util.zip.Inflater` in Kotlin), XRef-stream detection with clean standalone `%PDF-1.4` rewrite, recursive document-order `/Pages` → `/Kids` tree traversal, indirect `/Resources N 0 R` & `/Font N 0 R` resolution, full `organize_pdf_pages` / `organizePages` (blank page insertion, reorder, rotate, duplicate), and bidirectional `import_annotations_xfdf` / `importXfdf`.
  - Added C-ABI symbol `scientifica_import_xfdf_json` (`ffi.rs`, `scientifica_core.h`) and CLI subcommands `scientifica pdf organize` and `scientifica pdf xfdf-inspect` (`27/27` Rust tests passing, 0 warnings on `scientifica-desktop`).
- **Full Interactive Apple Native PDF Pro Studio (`Sources/ScientificaApp/Reader/PDFProSheets.swift`, `PDFReaderView.swift`, `Sources/ScientificaMobile/MobileScreens.swift`, `PDFProEngine.swift`):**
  - **macOS**: Built interactive **Organize Pages** thumbnail grid sheet (rotate CW, move left/right, duplicate, insert blank page, custom range `1-3, 5`, extract subset, append/merge PDF), 5-tab **Document Tools** sheet (Watermark, Headers/Footers/Bates, Crop Margins, Metadata & live Double-Blind Leak Scanner, AcroForm inspect/fill/flatten), **Fill & Sign** Draw/Type signature canvas sheet, Adobe `.xfdf` import, and upgraded inspector drawer (`Marks | Outline | Pages | Saved | Audit` with live in-PDF `statcheck` + double-blind scan). Verified with `swift test` (`30/30`) and `swiftc -typecheck` (0 errors).
  - **iOS / iPadOS**: Upgraded `MobilePDFStudioView` with touch/Apple Pencil **Fill & Sign** drawing sheet, **In-PDF Audit** (`statcheck` + double-blind leaks), configurable Watermark/Bates/Crop controls, and Insert Blank Cover Page.
- **Full Interactive Android Native PDF Pro Studio (`android/.../ui/NativePdfReaderScreen.kt`, `PdfProEngine.kt`):**
  - Added collapsible **On-Page Markup Bar** (`Pan`, `Ink`, `Box`, `Redact`, `Stamp`, `Sign`, `Undo`, `Burn PDF`) with a live Jetpack Compose `Canvas` overlay directly over `PdfRenderer`, interactive touch **Fill & Sign** dialog, and irreversible pixel-level burned-in/redacted PDF export via `android.graphics.pdf.PdfDocument` + SAF `CreateDocument`.
  - Upgraded the Material 3 **PDF Pro** bottom sheet with configurable Watermark text, Bates prefix, Crop % slider, Insert Blank Cover, Merge PDF (SAF), and Import `.xfdf` (SAF) (`15/15` Android Kotlin tests passing).
- **Linux / Windows GPUI Desktop & Browser PWA Upgrades (`crates/scientifica-desktop/src/app.rs`, `web-app/src/components/pdf/`):**
  - **GPUI Desktop**: Added `+Blank Cover`, native `Merge PDF…` file picker, live `Audit p.` (`statcheck` + double-blind), and page `Bookmark` toggle inside `InspectorTab::PdfStudio`.
  - **Browser PWA**: Added **Drag-to-Move** for placed Stamps & Signatures (`PDFPageTile.tsx`), **Split Selected into Separate 1-Page PDFs** (`PDFOrganizeModal.tsx`), and bidirectional **`+XFDF` Import** (`pdfAnnotations.ts`, `PDFStudioReader.tsx`; `37/37` web tests passing).
- **Verification Ledger:** **129 / 129 PASS** across all 6 runtimes (`27` Rust, `30` SwiftPM + macOS `swiftc -typecheck`, `37` Web, `15` Android, `11` Gateway DLP, `9` Collab Worker).

## 3.2.0 — 2026-12-30

Full cross-platform native PDF Pro parity — bringing the Scientifica 3.1 Acrobat Pro & Scientific PDF Pro suite natively to **macOS**, **iOS/iPadOS**, **Linux/Windows GPUI Desktop**, **Rust Core / C-ABI / CLI**, and **Android (Kotlin + Jetpack Compose)** with zero GPL/AGPL dependencies and 100% local execution.

### Highlights
- **Rust Shared Core, C-ABI & CLI (`crates/scientifica-core/src/pdf_pro.rs`, `ffi.rs`, `scientifica_core.h`, `scientifica-cli`):**
  - Clean-room pure-Rust ISO 32000 binary PDF engine (`strip_pdf_metadata_double_blind`, `apply_watermark_pdf`, `apply_bates_and_footer_pdf`, `crop_pdf_margins`, `rotate_pdf_pages`, `burn_annotations_pdf`, `merge_pdfs`), canonical rotation-invariant geometry, all 13 annotation kinds + Adobe `.xfdf` & Referee `.md` export, Scientific Table Extractor (CSV/Markdown/LaTeX `booktabs`), and Manuscript v1 vs v2 Word LCS + RGBA Pixel Diff engine.
  - Exported 4 new C-ABI symbols (`scientifica_diff_text_json`, `scientifica_extract_table_json`, `scientifica_export_xfdf`, `scientifica_pdf_blind_sanitize_file`).
  - Added 8 native CLI subcommands: `scientifica pdf inspect|blind-sanitize|watermark|bates|crop|rotate|merge|diff` (`26/26` Rust tests passing, 0 warnings).
- **Linux / Windows Native GPUI Desktop (`crates/scientifica-desktop/src/app.rs`):** Added native **PDF Pro** action bar inside `InspectorTab::PdfStudio` (`Rotate p.90°`, `Watermark`, `Bates`, `Crop 6%`, `Blind Sanitize`, `Copy .xfdf`, `Copy Review .md`) powered directly by `scientifica_core::pdf_pro` (`cargo check -p scientifica-desktop` passing with 0 warnings).
- **Apple Native — macOS & iOS/iPadOS (`Packages/ScientificaCore/Sources/ScientificaCore/Services/PDFProEngine.swift`, `PDFReaderView.swift`, `MobileScreens.swift`):**
  - Built native `PDFKit` + `CoreGraphics` + `CoreText` + `ImageIO` `PDFProEngine` & `PDFDiffEngine` & `PDFTableExtractor` supporting all 13 annotation kinds, 200-DPI irreversible forensic rasterized redaction (verified zero surviving text on redacted pages), diagonal/tiled Watermarks, Headers/Footers/Bates, `/CropBox` trimming, AcroForm inspect/fill/flatten, Double-Blind Metadata Sanitizer, Organize Pages (rotate/reorder/duplicate/blank), PDF Merge, 300-DPI PNG figure snip, and XFDF/Referee export (`30/30` SwiftPM tests passing).
  - Wired **PDF Pro** menu & Manuscript v1 vs v2 Diff sheet into macOS `PDFReaderView` and upgraded iOS/iPadOS into `MobilePDFStudioView` with native ShareLink export.
- **Android Native (`android/.../core/PdfProEngine.kt`, `ui/NativePdfReaderScreen.kt`):**
  - Built clean-room pure-Kotlin `PdfGeometry`, `PdfProExporters` (`.xfdf` + Referee `.md`), `PdfTableExtractor`, `PdfDiffEngine`, and `PdfBinaryProEngine` (Double-Blind Sanitizer, Watermark, Bates, CropBox, Rotate, Merge), wired into a Material 3 **PDF Pro** bottom sheet in `NativePdfReaderScreen` with SAF `CreateDocument` local export (`14/14` Android Kotlin tests passing).
- **Verification Ledger:** **127 / 127 PASS** across all 6 runtimes (`26` Rust, `30` SwiftPM, `37` Web, `14` Android, `11` Gateway DLP, `9` Collab Worker).

## 3.1.0 — 2026-12-30

Full Adobe Acrobat Pro + Scientific PDF Pro suite — rotation-invariant canonical markup geometry across all 13 annotation kinds, true irreversible forensic redaction, Fill & Sign signatures, AcroForm filling/flattening, Watermarks/Headers/Footers/Bates/CropBox/Double-Blind Sanitizer, Manuscript v1 vs v2 Visual & Semantic Diff, 300-DPI Figure Snip, Scientific Table Extractor (CSV/Markdown/LaTeX), calibrated Micrograph Scale-Bar Ruler, XFDF/Referee exports, and P0/P1 coordinate, memory & sync hardening — 100% local in the browser (`0 KB` initial bundle impact via lazy `pdf-lib`).

### Highlights
- **Canonical Rotation-Invariant Geometry & ISO 32000 Binary PDF Engine (`pdfGeometry.ts`, `pdfExporter.ts`, `PDFPageTile.tsx`):** Unified `0..1` canonical coordinate transforms (`screenToCanonical*` / `canonicalToScreen*` / `canonicalToPdfUser*`) honoring intrinsic `/Rotate` (0°/90°/180°/270°) and non-zero `/CropBox` origins; merges overlapping same-line `Range.getClientRects()`; burns all **13 annotation kinds** (Highlight, Area Highlight, Underline, Squiggly, Strikethrough, Ink, Line, Arrow, Box, Ellipse, Sticky Note with native ISO 32000 `/Annot /Subtype /Text` comment popups, Direct Text Callouts, Stamps, Redactions, Signatures, and Calibrated Measurements); remaps annotations & bookmarks automatically after Organize Pages; and releases off-screen GPU canvas memory cleanly.
- **Forensic Redaction & Double-Blind PDF Sanitizer (`PDFDocumentToolsModal.tsx`, `PDFStudioReader.tsx`):** Mark redaction regions directly on the page or from selected text, then click **Apply Redactions** to rasterize affected pages at 200 DPI (destroying underlying text operators) and strip PDF Info, XMP XML, and `/OpenAction` metadata. Includes a dedicated **Metadata & Blind** tab pairing editable PDF Info fields with live double-blind identity-leak scanning.
- **Acrobat Pro Document Engineering (`PDFDocumentToolsModal.tsx`, `PDFOrganizeModal.tsx`, `PDFSignatureModal.tsx`):**
  - **Fill & Sign:** Draw (Hi-DPI canvas), Type, or Upload PNG signatures stored offline locally and place on any page.
  - **AcroForm Inspection, Filling & Flattening:** Detect embedded PDF text/checkbox/dropdown/radio fields, edit values, and optionally flatten into permanent static PDFs.
  - **Watermarks, Headers/Footers & Bates Numbering:** Diagonal or tiled watermarks, dynamic tokens (`{page}`, `{total}`, `{date}`, `{title}`), sequential Bates stamps (`STUDY-0001`), and cover-page skipping.
  - **Crop Margins & Export Tools:** `/CropBox` margin presets for dense 2-column journal proofs, 150/300-DPI PNG page exports, `.txt`/`.md` text exports, and local **Images → PDF** compiler.
  - **Upgraded Organize Pages:** Adds blank page insertion, page duplication, reverse order, batch selection (`All` / `None` / `Odd` / `Even` / `Invert` / custom `1-3, 5` range), batch rotation, and automatic annotation/bookmark remapping.
- **Scientific PDF Pro Workflows (`PDFDiffModal.tsx`, `pdfDiffEngine.ts`, `pdfTableExtractor.ts`):**
  - **Manuscript Visual & Word Diff (v1 vs v2):** Pixel-overlay comparison (crimson = removed, cobalt = added) + word-level LCS diff highlighting modified numbers and *p*-values + Markdown diff export.
  - **300-DPI Publication Figure Snip:** Marquee any figure to render a crisp 300-DPI PNG for copy or download.
  - **Scientific Table Extractor:** Drag over any table to cluster rows/columns into escaped **CSV**, **Markdown**, and **LaTeX `booktabs`**.
  - **Calibrated Micrograph Scale-Bar Ruler (`M`):** Draw over a figure's scale bar (`µm`, `nm`, `mm`, `cm`, `Å`, `px`), calibrate once, and measure structures directly on the page.
- **Reader Ergonomics, Navigation & P0/P1 Reliability:** Password-protected PDF unlock prompt, PDF page labels (`iv`, `S3`), Back/Forward jump history (`Alt+←`/`Alt+→`, `⌘[`/`⌘]`), persisted per-paper reading view state, Case-Sensitive (`Aa`) and Whole-Word (`Word`) multi-span search highlighting, **Marks** review panel with Resolve/Open filters plus Adobe **`.xfdf`** and **Referee `.md`** exports, two-way Notes↔On-Page highlight deletion sync, hidden-iframe annotated Print, stall-resetting OA PDF downloads, and `pagehide`/`beforeunload` workspace persistence flush.
- **Verification Ledger:** `37/37` web tests passing (including 13 real binary `pdf-lib`, geometry, table extraction & diff tests in `pdfExporter.test.ts`; `120/120` total across all 6 runtimes).

## 3.0.0 — 2026-12-30

Adobe Acrobat Pro-level local scientific PDF studio — persistent on-page visual annotations, real binary annotated PDF export, full visual Organize Pages (rotate, reorder, delete, extract, merge), and persistent Bookmarks — running 100% locally in the browser with zero document uploads (`0 KB` initial bundle cost via lazy-loaded `pdf-lib`).

### Highlights
- **Persistent On-Page Visual PDF Markup (`PDFPageTile.tsx`, `pdfAnnotations.ts`, `PDFStudioReader.tsx`):** Highlight (5 semantic colors), **Underline**, and **Strikethrough** captured from exact `Range.getClientRects()` directly on the PDF canvas; **Freehand Ink Pen (`P`)** and **Rectangle Callout Box (`B`)** with configurable stroke width (`1.5px` / `2.5px` / `4px`); clickable inline-editable **Sticky Note Pins (`N`)**; **Direct Text Callouts (`T`)**; **Click-to-Erase (`E`)**; and full **Undo / Redo (`⌘Z` / `⌘⇧Z`)**. Every annotation persists per paper in normalized `0..1` coordinates so zoom and rotation stay pixel-aligned.
- **Standalone Annotated PDF Export (`pdfExporter.ts`):** Burns all visual highlights, underlines, strikethroughs, freehand ink paths, callout boxes, text callouts, and sticky-note badges permanently into a valid `%PDF-` binary (`<citekey>-annotated.pdf`) locally via dynamically imported `pdf-lib`.
- **Visual Organize Pages Studio (`PDFOrganizeModal.tsx`):** Thumbnail grid of every page in the document supporting individual **90° CW page rotation**, **drag/button reordering (`←`/`→`)**, **page deletion**, **multi-select subset extraction** into a new `.pdf`, **appending & merging additional PDFs**, **Download Modified `.pdf`**, or **Save & Replace Active PDF** directly in browser IndexedDB.
- **Persistent PDF Bookmarks (`PDFThumbnailsAndOutline.tsx`):** Upgraded the collapsible left navigation sidebar to **`Pages | TOC | Bookmarks`** with 1-click bookmarking of any page (`Bookmark p. N`) and instant jump.
- **Verification Ledger:** `26/26` web tests passing (including real binary `pdf-lib` export, page reorganization, and merge tests in `pdfExporter.test.ts`; `109/109` total across all 6 runtimes).

## 2.9.0 — 2026-12-30

Full-featured continuous scientific PDF engine (Acrobat-beating reader with real selectable text layer, clickable internal/external links, virtualized all-pages scrolling, Thumbnails & PDF Outline sidebar, 6 scroll/spread modes, Hand Pan tool, Fit Width/Page, Presentation Mode, Document Properties, and on-page highlight popover).

### Highlights
- **Virtualized Continuous All-Pages PDF Engine (`PDFPageTile.tsx`, `PDFStudioReader.tsx`):** Defaults to seamless continuous **Vertical Scrolling** of all `1..N` pages with `IntersectionObserver` lazy high-DPI rendering and automatic active-page tracking as you scroll.
- **Complete Layout & Tool Suite (`View` Menu + Shortcuts):** Supports **Vertical Scrolling**, **Page Scrolling**, **Horizontal Scrolling**, **Wrapped Grid Scrolling**, **No / Odd / Even Spreads**, **Text Selection Tool (`V`)**, **Hand Pan Tool (`H`)**, **Fit Width / Fit Page / `Ctrl+Wheel` Zoom**, **Rotate CW (`R`) / CCW (`Shift+R`)**, **First (`Home`) / Last (`End`) Page**, **Presentation Mode (Fullscreen)**, **Download Local Copy**, **Print PDF**, and **Document Properties** modal (exact PDF metadata, version, file size, mm/in paper dimensions).
- **Real PDF.js 6.5 Selectable TextLayer + Clickable Links + On-Page Highlight Popover:** Select any text directly on the PDF to highlight in 5 scientific colors (`Key Finding`, `Method`, `Equation`, `Critique`, `Follow-up`) or copy with `[p. N]` citation; click internal PDF references (`[12]`, `Figure 2`, TOC links) to jump straight to the target page; live `⌘F` matches highlight directly on the page.
- **Collapsible Left `Pages / TOC` Sidebar (`PDFThumbnailsAndOutline.tsx`):** Lazy visual thumbnails of all pages + recursive embedded PDF Table of Contents (`doc.getOutline()`) with instant jump.
- **Live Streaming OA PDF Download Progress:** Real-time byte counter (`MB / MB · %`), progress bar, `From: <URL>` mirror readout, and `To: Browser IndexedDB` destination across the PDF Reader and Find Papers (`24/24` web tests; `107/107` total across all 6 runtimes).

## 2.8.0 — 2026-12-30

Built-in global scientific literature search (OpenAlex 250M+ works, arXiv, PubMed / Europe PMC) and 1-click legal Open-Access PDF download directly into Scientifica's local library & PDF reader—no leaving the workbench to find or fetch papers.

### Highlights
- **Built-in Find & Download Papers Studio (`app.scientifica.aulenor.com`):** Search across OpenAlex, arXiv, and PubMed / Europe PMC simultaneously with deduplication by DOI/arXiv/title, reconstructed abstracts, citation counts, retraction alerts, year/OA/sort filters, and **1-click `Download & Read PDF`** straight into browser IndexedDB and `PDFStudioReader`.
- **1-Click `Download Open-Access PDF` inside `PDFStudioReader`:** Any library paper without an attached PDF (by arXiv ID, DOI, or title) now resolves and downloads its legal Open-Access PDF directly inside the reader without leaving Scientifica.
- **Hardened Edge Legal OA PDF Relay & arXiv Search Proxy (`collab.scientifica.aulenor.com`):** Added `GET /api/oa-pdf` (strict HTTPS-only 45-domain legal OA repository allowlist, IP/SSRF block, per-hop redirect re-validation, `25 MiB` cap, `%PDF-` magic-byte check rejecting HTML paywalls cleanly) and `GET /api/search/arxiv` (Atom XML → structured JSON with CORS; `9/9` tests passed).
- **Terminal / HPC Literature Search (`scientifica-cli`):** Added `scientifica search <QUERY...> [--download] [--limit N]` to query OpenAlex from the terminal and optionally download verified legal OA PDFs straight into `~/.scientifica/pdfs/` and attach them to the local SQLite library (`23/23` Rust tests passed).

## 2.7.0 — 2026-12-29

In-PDF live forensic audit, GRIMMER variance/SD granularity checking, double-blind submission leak auditing, and full 6-runtime native parity across Rust, Apple SwiftPM, Android Kotlin, and Browser TypeScript.

### Highlights
- **In-PDF Live Forensic Audit & Figure/Table Jump Index (`PDFStudioReader.tsx`):** Added an **Audit** drawer tab running `statcheck` per page over the attached PDF's real text layer (with 1-click `[p. N]` jump straight to inconsistent or decision-error statistics), plus a verbatim `Figure N` / `Table N` caption jump index and verbatim scholarly artifact index (`DOI`, `arXiv`, `NCT` clinical trial registrations, `GEO`/`SRA`/`PDB` accessions, and GitHub/Zenodo/OSF/Hugging Face URLs).
- **GRIMMER Variance / SD Granularity Auditor (`scientifica-core`, `scientifica-cli`, `ScientificaCore`, `ScientificaEngine`, `web-app`):** Implements Anaya (2016) / Allard (2018) integer sum-of-squares parity ($\sum x_i^2 \equiv \sum x_i \pmod 2$) and $Q_{\min}(n, S)$ bounds checking for reported mean + SD on integer scales, wired into `scientifica grimmer <MEAN> <SD> <N>` (exits `2` on FAIL), C-ABI `scientifica_grimmer_json`, and `⌘K` / `Ctrl+K` (`grimmer 5.00 1.00 10`).
- **Double-Blind Peer-Review Anonymization Auditor (`scientifica-core`, `scientifica-cli`, `ScientificaCore`, `ScientificaEngine`, `web-app`):** Flags self-identifying phrases, active Acknowledgments/`\thanks`, non-anonymous repository URLs (permitting `anonymous.4open.science`), author emails, ORCIDs, and custom author/institution deny terms (`scientifica manuscript blind-check <FILE> [--deny "Name,Lab"]`, exits `2` on leaks; toggleable inside Browser Flight-Check).
- **Full 6-Runtime Native Parity & Verification Ledger (`104 / 104 PASS`):** Ported `statcheck`, `GRIMMER`, and `auditDoubleBlind` natively into Apple `ScientificaCore` (SwiftPM `28/28`) and Android `ScientificaEngine` (Kotlin `12/12`), alongside Rust (`23/23`), Browser PWA (`22/22`), Gateway DLP (`11/11`), and Lab Rooms (`8/8`).

## 2.6.0 — 2026-12-29

Scientist-first manuscript submission & reading workflows across Rust core, C-ABI, CLI, and Browser PWA — zero marketing slop, zero synthetic outputs.

### Highlights
- **`statcheck` Statistical Reporting Consistency Auditor (`scientifica-core`, `scientifica-cli`, `web-app`):** Recomputes exact *p*-values for inline APA/journal statistical tests (`t(df)`, `F(df1, df2)`, `r(df)`, `χ²(df)`, `z`) via regularized incomplete beta and Lentz incomplete gamma CDFs (matching R), classifying `Consistent`, `Inconsistency`, and gross `DecisionError` ($\alpha = 0.05$, Nuijten et al. 2016). Exported over C-ABI (`scientifica_statcheck_json`) and runnable in CI (`scientifica statcheck paper.tex`, exit `2` on decision errors).
- **Pre-Submission Manuscript Flight-Check (`scientifica-core`, `scientifica-cli`, `web-app`):** Catches desk-reject blockers before submission: body/abstract/reference counts against 10 journal budgets (*Nature*, *Science*, *Cell*, *NEJM*, *Lancet*, *JAMA*, *PNAS*, *NeurIPS*, *ICML*, *eLife*), retracted/missing citations, undefined `\ref{...}` and unused `\label{...}`, `Figure N` / `Table N` numbering gaps, draft leaks (`TODO`, `FIXME`, `TBD`, `XXX`, `??`, `\cite{?}`), mandatory compliance statements (Data/Code Availability, CRediT, Competing Interests, Ethics/IRB), and embedded `statcheck` (`scientifica manuscript check paper.tex --journal nature`).
- **CRediT 14-Role Author Contributions Matrix (`scientifica-core`, `web-app`):** Interactive ANSI/NISO Z39.104-2022 contribution grid (`Lead` / `Equal` / `Supporting`) per co-author with optional ORCID, exporting camera-ready journal Prose and `\section*{Author Contributions (CRediT)}` LaTeX.
- **Verbatim PDF Acronym & Term Glossary (`PDFStudioReader.tsx`):** Schwartz-Hearst (2003) right-to-left initial alignment extracts verbatim `Full Expansion (ACRONYM)` definitions from attached PDFs with occurrence counts and 1-click `[p. N]` jump to the definition page.
- **Verification Ledger:** `99/99` automated tests passing across all 6 runtimes (`21` Rust, `27` SwiftPM, `21` Web, `11` Gateway DLP, `11` Android, `8` Lab Rooms).

## 2.5.2 — 2026-12-29

Extreme cross-platform stress-test & adversarial hardening pass across all 6 subsystems (`collab-worker`, `gateway-worker`, Web PWA, Rust Core/FFI/CLI, Apple SwiftPM `ScientificaCore`, and Android).

### Highlights
- **Cloudflare Gateway DLP Middleware (`gateway-worker`):** Closed deep-JSON nesting (`>32` levels) DLP bypass by failing closed (`HTTP 400`), added raw regex PHI/API-key/PEM redaction on malformed JSON and `+json`/`text/json` media types, switched to null-prototype objects against `__proto__` pollution, eliminated double-scan regex overhead, blocked `javascript:` URL injection in coaching pages, and sanitized `..` out of R2 audit keys (`11/11` tests passed).
- **Cloudflare Lab Rooms (`collab-worker`):** Blocked `"PI / Admin"` self-escalation on `/api/rooms/join`, enforced case-insensitive member protection, added bounded storage ceilings (`200` members, `1,000` comments, `5,000` PRISMA votes), collision-retrying invite registration, and `150`-op concurrency verification (`8/8` tests passed).
- **Browser PWA (`app.scientifica.aulenor.com`):** Removed fabricated 3-page sample PDF generator from `PDFStudioReader` (replaced with local dropzone + direct arXiv/DOI links), fixed LaTeX `\textbackslash{}` double-escaping corruption in Evidence & Rebuttal exporters, fixed BibTeX unclosed-brace recovery so one malformed entry never swallows subsequent references, hardened `parseCSLJSON` against null/numeric/non-array fields, eliminated quadratic ReDoS in Pandoc manuscript scanning, added deep-nesting/overflow/NaN guards across all math engines, and schema-normalized `.scientifica-pack` imports (`17/17` tests passed).
- **Technical Manual & Project Portal (`scientifica.aulenor.com`):** Replaced agency brochure, hero video, spotlight carousel, and toy inline web widgets with a static, zero-fluff technical index & manual (`manual.css`, unified across `index.html`, `changelog.html`, `roadmap.html`, `privacy.html`, `404.html`, and `blog/*.html`) documenting platform build commands, implemented methods with primary literature citations, CLI reference, SQLite WAL/FTS5 & `.scientifica-pack` schemas, C-ABI header, explicit non-goals, and the 93-test verification ledger.
- **Rust Shared Core, C-ABI FFI & CLI (`scientifica-core`, `scientifica-cli`):** Fixed SQLite FTS5 tokenization for hyphenated scientific terms (`Cryo-EM`, `RNA-seq`, `COVID-19`), replaced 4-pass PDF structural counter with a zero-allocation single-pass byte scanner (`>100×` faster on 10 MiB files), rejected empty `0,0,0,0` clinical 2×2 tables, added `catch_unwind` FFI guards & safe `i32::try_from` PDFium page indexing, and verified 8-thread SQLite WAL contention (`19/19` tests passed, `0` warnings).
- **Apple Native (`ScientificaCore`):** Eliminated Swift integer-overflow crash traps in nested chemical formulas and extreme power-calculation inputs, and fixed `StatsWorkbench` `NaN` filtering that previously yielded bogus `p = 0.0` on missing values (`27/27` tests passed).
- **Android Native (`android/`):** Replaced Android-only `org.json` vault serialization with a thread-safe (`@Synchronized`) pure-Kotlin RFC-8259 JSON codec verified under 8-thread concurrent write torture, and fixed nested formula `Int` overflow + `NaN`/negative guards in `ScientificaEngine` (`11/11` tests passed).

## 2.5.1 — 2026-12-29

Cross-platform core hardening & QA-readiness pass across Web PWA, Cloudflare Lab Rooms, Rust Core / GPUI Desktop / CLI, macOS/iOS (`ScientificaCore`), and Android.

### Highlights
- **Web App & PDF Studio (`app.scientifica.aulenor.com`):** Fixed `parseNumbers` silent `0` injection in Welch *t* / ANOVA; added React `ErrorBoundary`; fixed duplicate merge to copy IndexedDB PDF blobs & reparent highlights/collections/PRISMA; fixed delete to purge PDF blobs & prune linked records; added debounced singleton IndexedDB writes with quota warning; kept `LibraryWorkspace` mounted across studio switches so PDF position & AI chat survive navigation; upgraded BYOK AI to multi-turn conversation history + `AbortSignal`; fixed `"10 in to cm"` & `"rad"` angle unit collisions, Fisher's Exact large-$N$ chi-square guard, `window`-bound PDF shortcuts, hit-0 search jump, sentence-chunked Read Aloud, and `pdfjs-dist` code splitting.
- **Cloudflare Lab Rooms (`collab.scientifica.aulenor.com`):** Hardened UUID/invite validation before Durable Object instantiation, added `X-Scientifica-Invite` header auth (stopping URL query token leakage), enforced comment author ownership & PI role protection, case-normalized PRISMA votes, and bounded transactional room sync.
- **Rust Core, GPUI Desktop & CLI (`crates/scientifica-core`, `crates/scientifica-desktop`, `scientifica-cli`):** Added real SQLite FTS5 `MATCH` search, full CRUD delete APIs, BibTeX/RIS/CSL-JSON parsers, full `.scientifica-pack` export/import/verify, case-sensitive SI prefixes (`meV`/`MeV`, `mPa`/`MPa`), Student-$t$ 95% CI, cached PDFium instance, LaTeX-escaped rebuttals, scrollable GPUI panes, native PDF file picker, working zoom + side-by-side Pin Page Peek, 5-color highlights, clipboard/URL actions, keyboard navigation, signed Forest Plots, and expanded CLI (`lib`, `cite`, `bib import/export/dedup`, `pack export/import`).
- **Apple Native (`ScientificaCore`, macOS & iOS):** Eliminated startup `try!` crashes and integer overflow traps, fixed O(1) FTS5 rebuild excluding trashed papers, fixed offline retraction false-verified stamp, thread-safe chunked `CollaborationService` + sanitized pack filenames, fixed Live `.bib` first-save bookmark error, stable-ID Peer Review Studio rows, `⌘K` arrow-key navigation, scroll-preserving `SnapshotWebReaderView`, and iOS dual-reviewer PRISMA conflict preservation.
- **Android (`android/`):** Added atomic `ScientificaVault` local persistence across rotation/process death, fixed `PdfRenderer` cancellation leak & OOM guards, added Aulenor Archival Reading Room Light/Dark theme + `enableEdgeToEdge()` + `.imePadding()`, expanded `ScientificaEngine` to all 118 IUPAC elements + Wallace short-DNA $T_m$ + `Locale.US`, and upgraded `CollabClient` with Create/Join/Snapshot/PRISMA vote endpoints.

## 2.5.0 — 2026-12-29

Clean-room Shared Rust Core (`scientifica-core`) + Native GPU-Accelerated Linux/Windows Desktop Workbench (`scientifica-desktop`, Zed GPUI 0.3 Apache-2.0 + PDFium).

### Highlights
- **Shared Clean-Room Rust Engine (`crates/scientifica-core`, Apache-2.0):** Local-first SQLite WAL + FTS5 library store, 118 IUPAC elements & hydrate/parentheses molarity, 15 wet-lab buffers, 25 CODATA 2022 constants & dimensional conversions, Welch's *t*-test with exact incomplete-beta *p*-values, Benjamini-Hochberg FDR, DerSimonian-Laird random-effects meta-analysis + ASCII Forest Plots, 64-codon genomics + Needleman-Wunsch alignment + qPCR $2^{-\Delta\Delta C_t}$, RFC-6234 SHA-256 ELN sealing, GRIM audits, PRISMA 2020 Cohen's $\kappa$ + SVG diagrams, 8 scholarly citation styles + BibTeX/RIS/duplicate/artifact extractors, `⌘K`/`Ctrl+K` instant evaluator, PDFium dynamic RGBA rendering engine (`pdfium-render` 0.9, Apache-2.0/BSD-3), and stable C-ABI + UniFFI (`scientifica_core.h` / `scientifica_core.udl`) bindings for Swift & Kotlin.
- **Zed GPUI 0.3 + PDFium Native Desktop Workbench (`crates/scientifica-desktop`, Apache-2.0):** Native Wayland/X11 + Vulkan (Linux) and Win32 + DirectX (Windows) desktop app styled in Aulenor's Archival Reading Room Light/Dark theme — 3-pane library, GPU-accelerated PDFium page tile viewer with Pin Page Peek & persistent SQLite highlights, live `Ctrl+K` / `⌘K` Scientific Omni-Palette, interactive PRISMA 2020 dual-reviewer voting, live SHA-256 ELN sealing, DerSimonian-Laird Forest Plot studio, and Peer Review LaTeX Rebuttals.
- **Upgraded `scientifica-cli` 2.5:** Re-architected as a thin CLI over `scientifica-core`, adding `scientifica eval <QUERY>` and `scientifica stats fdr <P_CSV>`.
- **Self-Healing Browser PWA (`app.scientifica.aulenor.com`):** Upgraded to `sw.js` `v4` with automatic stale-client reload on deploy, strict `no-store` HTML/SW headers, and true `404` on missing hashed chunks.
- **Cross-Platform CI (`.github/workflows/desktop-rust.yml`):** Automated Linux, Windows, and macOS compilation and test verification for `scientifica-core`, `scientifica-cli`, and `scientifica-desktop`.

## 2.1.0 — 2026-12-29

Full local-first Browser Workbench (`https://app.scientifica.aulenor.com`) + CORS-enabled Live Lab Rooms.

### Highlights
- **Zero-Install Offline-Capable Browser PWA (`web-app/`):** Quiet 3-pane Scientifica workbench + `⌘K` / `Ctrl+K` 510+ offline scientific palette, local IndexedDB library & PDF viewer, Evidence Matrix, PRISMA 2020 (Cohen's $\kappa$ + SVG export), Web Crypto SHA-256 ELN, Biostatistics & inline SVG Forest Plots, Peer Review LaTeX Rebuttals, Live Lab Rooms, `.scientifica-pack` JSON interchange, and optional `auth.aulenor.com` SSO + opt-in TOTP 2FA.
- **Browser CORS Support on `collab-worker`:** Strict `*.aulenor.com` / `localhost` CORS + `OPTIONS` preflight headers deployed to `https://collab.scientifica.aulenor.com`.

## 2.0.0 — 2026-12-29

Multi-platform scientific ecosystem release — quiet, minimalist default UX with 510+ verified offline scientific capabilities one `⌘K` away across macOS, iOS/iPadOS, Android, Linux, and Windows.

### Highlights
- **⌘K Scientific Command Palette & Progressive-Disclosure Toolkit:** Keeps the main screen serene while providing instant inline evaluation (`532 nm to eV`, `37 C to K`, `MW CuSO4·5H2O`, `grim 3.45 18`, `dna ATGC`, `codon AUG`, `EcoRI`, `hbar`) and 6 deep offline discipline workbenches.
- **510+ Verified Offline Capabilities in `ScientificaCore`:** 118 IUPAC elements & hydrate/parentheses formula parser, 15 classic wet-lab buffers, Henderson-Hasselbalch/Beer-Lambert/RCF↔RPM/Gibbs/Nernst/decay; 45 CODATA 2022 constants & 112 dimensional units; 64 codons, 20 amino acids, 20 restriction enzymes, DNA/protein analytics, Needleman-Wunsch alignment, qPCR $\Delta\Delta C_t$, NGS coverage; One-Way ANOVA, Pearson/Spearman/OLS, Mann-Whitney $U$, Fisher's Exact 2×2, clinical epidemiology (Sensitivity/Specificity/OR/RR/NNT/MCC/Bayes) & Schoenfeld survival; Shannon/KL/JS divergence & Transformer VRAM/Chinchilla FLOPs estimator; GRIM test, 7 EQUATOR checklists (CONSORT, PRISMA, STROBE, ARRIVE, TRIPOD+AI, STARD, CARE), CRediT 14-role statements, `CITATION.cff` v1.2.0 & BibTeX auditor.
- **Native iOS & iPadOS Target (`ScientificaMobile`):** Native SwiftUI companion sharing `ScientificaCore` directly (PDFKit reader, PRISMA screening, bench ELN SHA-256 seals, 510+ offline tools, Cloudflare Lab Rooms).
- **Native Android Project (`android/`):** Clean-room Kotlin + Jetpack Compose Material 3 companion with matching scientific numerics, SHA-256 bench notes, PRISMA screening, and Cloudflare Lab Room sync.
- **Linux & Windows Zero-Dependency Rust CLI (`scientifica-cli/`):** Pure-Rust HPC/terminal workbench compiling offline in ~1s on Linux clusters, Windows, and macOS (`.scientifica-pack` inspection, BibTeX audit, RFC-6234 SHA-256, formula molar mass, GRIM, Welch $t$, ASCII Forest Plots).

## 1.1.0 — 2026-12-29

Major scientific environment expansion — turning Scientifica from a literature workspace into a complete, brutally honest native macOS research & collaboration environment.

### New Research Studios & Collaboration
- **PRISMA 2020 Systematic Review Studio:** Dual-reviewer Title/Abstract & Full-Text screening queue, standardized exclusion taxonomy, automatic conflict detection & adjudication, exact **Cohen's κ** inter-rater reliability (Landis & Koch scale), and 1-click **PRISMA 2020 SVG** flow diagram export.
- **Reproducible Electronic Lab Notebook (ELN):** Structured experiment records with hypotheses, protocols, key/value/unit parameters, observations, linked supporting & contradicting library papers, and tamper-evident **SHA-256 witness seals** that flag any post-seal modification.
- **Pure-Swift Biostatistics & Meta-Analysis Workbench (Offline):** Descriptive stats, Welch's two-sample *t*-test (exact regularized incomplete beta *p*-value), Cohen's *d* & Hedges' *g*, Bonferroni/Holm/Benjamini-Hochberg FDR adjustment, two-sample power & sample size calculator, DerSimonian-Laird random-effects meta-analysis ($I^2$, $\tau^2$, Cochran's $Q$) with a native SwiftUI **Forest Plot**, plus bench $C_1V_1 = C_2V_2$ dilution and molarity helpers.
- **Peer Review & Point-by-Point Reviewer Rebuttal Studio:** Track referee comments by reviewer, code, severity, status, and assignee; attach supporting `\cite{citekey}` references from your library; copy clean **LaTeX** rebuttals or export **Markdown**.
- **Dual-Mode Scientific Collaboration:**
  - **Live Lab Rooms (`collab.scientifica.aulenor.com`):** Deployed Cloudflare Workers + SQLite-backed Durable Objects backend (`collab-worker/`, also self-hostable) supporting invite-code rooms, bibliographic metadata sync, PDF-page anchored discussions, and **server-enforced blind PRISMA screening** (other reviewers' votes stay hidden until you cast your own vote).
  - **Git-Native Research Packs (`.scientifica-pack`):** Deterministic folder export/import (per-paper JSON, `references.bib`, `evidence-matrix.csv`, `prisma-screening.json`, Markdown lab notes, and rebuttals; zero credentials) for GitHub, GitLab, and air-gapped/HIPAA labs.
- **Brutally Honest Documentation & Privacy Clarity:** Published explicit capability boundaries across docs, App Store metadata, and website.

## 1.0.0 — 2026-12-29

Initial clean-room native macOS release of **Scientifica** by Aulenor LLC.

### Highlights
- **Native macOS 14+ Architecture:** Clean-room SwiftUI + AppKit + PDFKit + SQLite WAL/FTS5 + macOS Keychain application with App Sandbox and Hardened Runtime.
- **Library & Organization:** Nested collections, Reading Queue, tags, saved Boolean searches, arXiv & journal RSS/Atom feeds, duplicate detection with lossless merge, Trash/Restore, and drag-and-drop PDF import with automatic DOI/arXiv extraction.
- **Automatic Reference PDF Retrieval & Citation Lineage:** Resolves deposited DOI bibliographies (plus PDF references fallback), fetches legal open-access PDFs via arXiv, OpenAlex, Unpaywall, and Europe PMC, explores OpenAlex forward "Cited By" papers, and renders an interactive Citation Lineage Graph.
- **Citation Integrity & Preprint→Published Tracker:** Verifies papers against Crossref & OpenAlex for retractions, expressions of concern, and peer-reviewed published versions superseding arXiv preprints — with automatic retraction warnings inside the Manuscript Citation Scanner.
- **Evidence Synthesis Matrix & Journal Club Briefs:** Inline-editable scholarly comparison matrix (`Research Question`, `Method`, `Dataset / Cohort`, `Key Result`, `Limitations`, `Code & Data Artifacts`) with 1-click **LaTeX `\begin{tabular}`**, **Markdown**, **CSV**, and self-contained **Journal Club Brief** exports.
- **Native PDFKit Reader & Snapshot Reader:** Vertical, Horizontal, and Two-Page spread flows; 5-color highlights & underlines; **Pin Page Peek** for figures/equations; automatic reading time remaining; annotation-to-note export; figure snapshot capture for Vision AI; In-PDF Find; outline & pages sidebar; offline Read Aloud speech; side-by-side paper comparison; and script-disabled local HTML/EPUB snapshot viewer.
- **Explicit-Ask Scientific AI Chat & BYOK Connections:** Direct streaming support for Anthropic (Claude), OpenAI, Google Gemini, DeepSeek, OpenRouter, and local Ollama / LM Studio servers, with Keychain key storage, explicit staged context chips, token meter, usage ledger, and clickable `[p. N]` PDF citations.
- **Citations, Live `.bib` Sync & Migration:** 8 built-in scholarly styles (APA 7th, IEEE, Nature, Chicago Author-Date & Notes, MLA 9th, Vancouver, Harvard) in Plain Text, Rich HTML, and RTF; BibTeX, RIS, and CSL-JSON import/export; **Live Auto-Sync `.bib`** for LaTeX/Overleaf/Typst/Quarto; `⌘⌥C` Quick Cite (`\cite{key}`, `@key`, `[@key]`); automatic Reproducibility Artifact extraction (GitHub, GitLab, Hugging Face, Zenodo, OSF, Dryad, ClinicalTrials `NCT...`); and read-only external SQLite library migration.
- **Configurable Research Workspaces:** Built-in and custom saved workspace presets with portable JSON export/import (zero library or credential leakage).
