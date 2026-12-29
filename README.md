# Scientifica

**Your paper. Its references. One native macOS research workspace.**

Scientifica is a clean-room, local-first scholarly library, native PDF reader, reference PDF retriever, and explicit-Ask scientific AI workspace built in Swift for macOS (SwiftUI + AppKit + PDFKit + SQLite FTS5 + macOS Keychain).

## Get Scientifica

- **Mac App Store ($99 one-time):** Signed, sandboxed, ready to run with automatic updates — directly supports independent development.
- **Compile from Source (Free on GitHub):** The complete source code is open and auditable here. Prebuilt binaries and DMGs are intentionally not published on GitHub.

## Core Capabilities

- **Native macOS Research Library:** Hierarchical nested collections, color-coded tags, saved Boolean searches, arXiv & journal RSS/Atom feeds, duplicate detection with lossless merge, soft-delete Trash/Restore, and SQLite WAL + FTS5 full-text search across titles, notes, and extracted PDF pages.
- **Automatic Reference PDF Retrieval:** Add any paper by DOI, arXiv ID, PMID, PMCID, ISBN, or PDF drag-and-drop. Scientifica resolves deposited bibliographies (or PDF references fallback), fetches legal open-access PDFs (arXiv, OpenAlex OA, Unpaywall, Europe PMC), verifies PDF bytes, and organizes them into a dedicated per-paper collection.
- **Native PDFKit Reader & Sandboxed Snapshot Reader:** Vertical continuous, Horizontal continuous, and Two-Page spread flows; 5-color highlights, underlines, strikethroughs, annotation export to Markdown notes, figure snapshots for Vision AI, In-PDF Find, Table of Contents outline, side-by-side paper comparison, offline macOS Read Aloud speech, and script-disabled local HTML/EPUB reading.
- **Cursor-Style Research Inspector & Explicit-Ask AI Chat:** Connect Anthropic (Claude), OpenAI, Google Gemini, DeepSeek, OpenRouter, or a local Ollama / LM Studio server. API keys stay strictly in **macOS Keychain**. Selecting PDF text or staging papers never sends anything automatically—requests fire only when you explicitly press **Ask (`⌘↩`)**, with clickable `[p. N]` page citations.
- **Citations, Manuscripts & Interoperability:** Built-in citation and bibliography engine for **APA 7th, IEEE, Nature, Chicago (Author-Date & Notes), MLA 9th, Vancouver, and Harvard** (Plain Text, Rich HTML, RTF), plus **BibTeX, RIS, CSL-JSON**, **Live Auto-Sync `.bib`** for LaTeX/Overleaf/Typst/Quarto, `⌘⌥C` Quick Cite (`\cite{key}`, `@key`, `[@key]`), a **Markdown/RTF/LaTeX Manuscript Citation Scanner** with automatic retraction checks, and a **read-only external SQLite library migrator** that never modifies your original database.
- **Built for the Scientific Community (Zero Bloat):**
  - **Citation Integrity & Preprint→Published Tracker:** Live Crossref & OpenAlex retraction/concern checks plus 1-click arXiv→Published record upgrade (preserving notes & highlights).
  - **Interactive Citation Lineage (`References` | `Cited By` | `Graph`):** Explore backward bibliography, OpenAlex forward high-impact citing papers, and a native interactive 2D citation graph.
  - **Evidence Synthesis Matrix:** Switch any collection between `List` and `Evidence Matrix` to compare *Research Question, Method, Dataset/Cohort, Key Result, Limitations, and Code/Data Artifacts* — with 1-click **LaTeX `\begin{tabular}`**, **Markdown**, **CSV**, and **Journal Club Brief** exports.
  - **Reproducibility Artifacts & Focused Reading:** Auto-extracts GitHub, GitLab, Hugging Face, Zenodo, OSF, Dryad, and ClinicalTrials (`NCT...`) links from PDFs & abstracts; includes `Reading Queue`, estimated reading time remaining, and **Pin Page Peek** for figures/equations.
  - **Institutional Zero Trust Governance ([gateway-worker/](gateway-worker/README.md)):** Optional Cloudflare One Gateway Forward Worker (`GatewayMiddleware` RPC entrypoint with `@cloudflare/zt-types`) for institutional identity/posture coaching, pre-upstream JSON PHI/API-key DLP redaction, streaming passthrough, and structured R2/Workers Logs compliance trails.
- **Configurable Research Workspaces:** Save, switch, rename, and export/import named layout presets (Standard Library, Deep Reading + Copilot, Literature Review, Side-by-Side Comparison) without embedding library content or credentials.

## Build from Source

Requires **macOS 14.0+**, **Xcode 16+ / 26+**, and **[XcodeGen](https://github.com/yonaskolb/XcodeGen)**:

```sh
brew install xcodegen
./scripts/build-local.sh
```

Run core unit tests directly via SwiftPM:

```sh
cd Packages/ScientificaCore
swift test
```

## License

Dual-licensed by **Aulenor LLC**:
- Open-source self-builds from GitHub: **AGPL-3.0-or-later**
- Official Apple Mac App Store binary ($99): **Aulenor LLC Commercial / Apple Standard EULA**

See [LICENSE](LICENSE) and [PRIVACY.md](PRIVACY.md).
