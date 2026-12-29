# Changelog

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
- **Configurable Research Workspaces:** Built-in and custom saved workspace presets with portable JSON import/export (zero library or credential leakage).
