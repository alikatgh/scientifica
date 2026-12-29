# Changelog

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
