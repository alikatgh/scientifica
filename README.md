# Scientifica 5.0

**Quiet and minimal on the surface. A complete local-first PDF studio, reference library, biostatistics workbench, and pre-submission manuscript verifier — across Browser PWA, macOS, iOS/iPadOS, Android, Linux/Windows GPUI Desktop, CLI, and Python.**

Scientifica is a clean-room, local-first, open-source scientific research ecosystem by Aulenor LLC:
- **Browser Workbench ([https://app.scientifica.aulenor.com](https://app.scientifica.aulenor.com), `web-app/`):** Zero-install, offline-capable React/Vite/Tailwind PWA with local IndexedDB PDF storage, continuous virtualized PDF.js 6.5 Studio, 13 rotation-invariant markup tools, 200-DPI forensic redaction, Organize/Split/Merge/Preflight/Optimizer/Diff/Table Extractor, faceted Library + keyboard triage (`j`/`k`), `⌘K` 510+ offline tools, live PRISMA 2020 SVG, SHA-256 ELN, full Biostatistics & SVG plots, Rebuttals, Schema v2 Full Workspace Backup/Restore & Live Lab Rooms.
- **macOS (`Sources/ScientificaApp/`):** Native SwiftUI + AppKit + PDFKit + SQLite3 WAL/FTS5 + macOS Keychain — full native PDF Pro Studio, interactive Canvas Biostatistics (Forest, Funnel + Egger, Paired/Bland–Altman, 2×2 Fisher, Regression, ANOVA, ROC-AUC, Kaplan–Meier), LaTeX/Quarto/Typst quick-cite, SHA-256 Witnessed ELN & Rebuttal PDF export, and explicit-ask BYOK AI.
- **iOS & iPadOS (`Sources/ScientificaMobile/`):** Native SwiftUI field & bench companion sharing 100% of `ScientificaCore` (PDF Pro, In-PDF Ref Extraction, DOI lookup, PRISMA screening, SHA-256 Witnessed ELN PDF export, 510+ tools, Lab Rooms).
- **Android (`android/`):** Native Kotlin + Jetpack Compose Material 3 companion with pure-Kotlin PDF 1.4–1.7 text/preflight/optimizer/form/ref extraction, on-page markup canvas, Witnessed ELN PDF export, Compose Biostatistics plots, PRISMA screening, and Lab Rooms.
- **Linux & Windows Native Desktop (`crates/scientifica-desktop/`):** Clean-room Apache-2.0 GPU-accelerated native desktop workbench (Zed GPUI 0.3 + PDFium) with Aulenor Archival Reading Room Light/Dark UI, `Ctrl+K` 510+ offline tools, PDFium GPU page tiles, SQLite WAL+FTS5, PRISMA 2020, SHA-256 ELN, and full Biostatistics.
- **Shared Rust Scientific Core (`crates/scientifica-core/`), HPC CLI (`scientifica-cli/`), Local Citation Bridge (`scientifica serve`) & Native Python `ctypes` SDK (`bindings/python/scientifica.py`):** Unified Apache-2.0 Rust engine powering air-gapped CLI workflows (`eval`, `search`, `lib`, `bib`, `serve`, `pack`, `pdf`, `stats`, `statcheck`, `manuscript`, `eln`, `rebuttal`, `chem`, `units`, `dna`, `grim`, `grimmer`, `sha256`), C-ABI/UniFFI bindings (`include/scientifica_core.h`, `src/scientifica_core.udl`), and direct in-process Python calls.
- **Cloudflare Edge Infrastructure (`collab-worker/` + `gateway-worker/`):** Live per-room SQLite Durable Objects for blind PRISMA Lab Rooms & legal OA PDF relay (`https://collab.scientifica.aulenor.com`) plus optional Zero Trust AI DLP Gateway (`GatewayMiddleware`).

Portal, docs, changelog, and roadmap: [https://scientifica.aulenor.com](https://scientifica.aulenor.com)

## Complete Research Lifecycle in One Uncluttered Ecosystem

1. **Acrobat-Class Local PDF Studio & In-PDF Intelligence (Zero Cloud Uploads):**
   - Full PDF 1.4–1.7 support (`/ObjStm`, PNG Predictors 10–15, `/ASCII85Decode`, `/ToUnicode` CMap, Form XObjects) across every platform.
   - Virtualized continuous/spread/horizontal/wrapped reading, 13 rotation-invariant markup tools, calibrated micrograph scale-bar ruler, bidirectional Adobe `.xfdf`, **Marks Search**, **Reading Progress `%`**, and **300-DPI Figure Snip**.
   - **In-PDF Bibliography Reference Extractor & Telemetry:** Parse a paper's References section offline → 1-click **+ Library**, **Import All**, or **Export `.bib`**, plus offline word/read-time/heading/figure/table/DOI counts.
   - **Document Engineering:** Journal Submission **PDF Preflight** (IEEE PDF eXpress, NIH eRA, Nature, Double-Blind), **PDF Stream Optimizer**, **Bulk Search & 200-DPI Forensic Redaction**, **Double-Blind Metadata Sanitizer**, **AcroForm Fill & Flatten**, **1-Click Auto-Detect Headings → `/Outlines` TOC**, **Batch Split by Ranges or Headings**, **Bookmarked Multi-Paper Reading Packets**, **Fill & Sign**, **Manuscript v1 vs v2 Visual & Semantic Diff**, and **Table Extractor** (CSV/Markdown/LaTeX `booktabs`).
2. **Smart Library, Live Local Citation Bridge & Multi-Format Export:**
   - OpenAlex (250M+ works), arXiv, and PubMed / Europe PMC search + legal open-access PDF fetch; Crossref/OpenAlex retraction & preprint-to-published checks; side-by-side **Lossless Duplicate Resolver**; faceted filters (`Has PDF`, `No PDF`, `Annotated`, `Flagged`), 5-way sorting, keyboard triage (`j`/`k`/`Enter`/`f`/`q`/`c`), and **Multi-Paper Synthesis Digest (`.md`)**.
   - **Localhost Citation & Computation Bridge (`scientifica serve --port 23119 --watch-bib references.bib`):** Bound strictly to `127.0.0.1` for Quarto, JupyterLab, RStudio, Pandoc, Typst, and Neovim (`/api/search`, `/api/library.bib`, `/api/library.ris`, `/api/library.json`, `/api/cite/<key>`, `POST /api/eval`, `POST /api/audit`), paired with `scripts/scientifica_bridge.py` and 1-click `\cite{key}`, Quarto `[@key]`, and Typst `@key` quick-copy across all UIs.
3. **Pre-Submission Audit, PRISMA 2020 & Witnessed ELN:**
   - Offline `statcheck` ($t, F, r, \chi^2, z$), `GRIM` / `GRIMMER`, Double-Blind anonymization leak scanner, `\label`/`\ref` & 10-journal budget audit, ANSI/NISO CRediT 14-role export.
   - Live updating **PRISMA 2020** SVG flow diagram, dual-reviewer Cohen's $\kappa$, conflict queue filter, CSV/SVG export, and blind Durable Object Lab Rooms.
   - **SHA-256 Witnessed Electronic Lab Notebook** & **Point-by-Point Referee Rebuttal Studio** with camera-ready offline PDF & LaTeX export across all 6 runtimes.
4. **Verified Offline Biostatistics Workbench (Identical Cross-Runtime Numerics):**
   - Descriptive stats (exact Student-$t$ 95% CI), Welch's $t$-test & Tie-Corrected Mann–Whitney U (rank-biserial $r$), **Paired $t$-Test + Tie-Corrected Wilcoxon Signed-Rank + Bland–Altman Method Agreement (95% LoA & proportional bias)**, **Exact 2×2 Fisher's Exact + Pearson/Yates $\chi^2$ (Woolf 95% OR CI with Haldane +0.5, Katz 95% RR CI, ARR/NNT, Sens/Spec/PPV/NPV/MCC)**, **OLS Linear Regression (exact Student-$t$ 95% slope CI, Pearson $r$, Spearman $\rho$)**, **One-Way ANOVA + Tukey–Kramer $q$ & Holm post-hoc**, **DerSimonian–Laird Random-Effects Meta-Analysis + Forest & Funnel Plots + Egger's Test**, **Tie-Aware ROC-AUC (Hanley–McNeil SE & Youden $J$)**, **Kaplan–Meier Survival + Mantel–Cox Log-Rank**, Benjamini–Hochberg FDR, and Sample-Size Power — all with 1-click publication-grade SVG downloads.
5. **Local Ownership & Zero-Credential Portability:**
   - Plain SQLite WAL/FTS5 (or browser IndexedDB), plain BibTeX / RIS / CSL-JSON, Git-native `.scientifica-pack`, and Schema v2 **Full Workspace Backup & Restore** (preserving collections, highlights, on-page PDF annotations & bookmarks with zero credentials).

## Quick Start

### Browser PWA (Zero Install)
Open [https://app.scientifica.aulenor.com](https://app.scientifica.aulenor.com) — works 100% offline via Service Worker `v5` and local IndexedDB.

### Rust CLI, Local Citation Bridge & Linux/Windows GPUI Desktop
```sh
cargo test --workspace
cargo build --release -p scientifica-cli -p scientifica-core
./target/release/scientifica eval "532 nm to eV"
./target/release/scientifica stats fisher 18 7 6 19
./target/release/scientifica serve --port 23119 --watch-bib references.bib

# Linux / Windows GPUI Desktop
cargo build --release -p scientifica-desktop
```

### Native Python `ctypes` SDK (In-Process Rust C-ABI)
```python
from bindings.python.scientifica import ScientificaCore

core = ScientificaCore()
print(core.contingency_2x2(18, 7, 6, 19))
print(core.paired_bland_altman([100, 110, 120, 130], [104, 115, 126, 134]))
print(core.pdf_stats("paper.pdf"))
```

### macOS / iOS / Android
```sh
# Apple SwiftPM core + macOS/iOS Xcode project
cd Packages/ScientificaCore && swift test
xcodegen generate

# Android Kotlin unit tests & APK
cd android && gradle testDebugUnitTest
```

## Explicit Non-Goals (Brutal Honesty)

| Question | Honest Answer |
| --- | --- |
| Does it replace R, Python, or Stan? | **No.** Scientifica handles fast, cross-verified statistical checks while reading, reviewing, or synthesizing, and bridges directly into Jupyter, Quarto, RStudio, and Python via `scientifica serve` and `bindings/python/scientifica.py`. |
| Does it bypass publisher paywalls? | **No.** Retrieval fetches strictly legal open-access copies (arXiv, Europe PMC, OpenAlex OA, Unpaywall). |
| Are ELN SHA-256 seals FDA 21 CFR Part 11 certified? | **No.** Local SHA-256 witness seals detect post-seal tampering, while regulated GLP/GMP trials require validated institutional e-signature infrastructure. |
| Does it trust LLM outputs automatically? | **No.** BYOK AI fires only on explicit Ask with clickable `[p. N]` verification links. |
| Does it ship a Microsoft Word plugin? | **No.** Scientifica integrates cleanly with LaTeX, Quarto, Typst, Pandoc, Jupyter, RStudio, and Neovim via `scientifica serve`, Live `.bib`, CSL-JSON, RIS, and 8 formatted citation styles. |

## License

Dual-licensed by **Aulenor LLC** (see [LICENSE](LICENSE) and [PRIVACY.md](PRIVACY.md)):
- Shared Rust core (`crates/scientifica-core`) & GPUI desktop (`crates/scientifica-desktop`): clean-room **Apache-2.0**.
- Full repository source distribution: **AGPL-3.0-or-later**; official signed Apple App Store builds distributed under Aulenor LLC's commercial / Apple Standard EULA.
