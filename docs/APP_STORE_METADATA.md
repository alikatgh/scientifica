# Scientifica — Mac App Store Release Metadata (v1.1.0)

- **App Name:** Scientifica
- **Subtitle:** Native Scientific Research Suite
- **Bundle ID:** `com.aulenor.scientifica`
- **Development Team:** `9M2B2P4KSA` (Aulenor LLC)
- **Version:** `1.1.0` (Build `2`)
- **Primary Category:** Reference (`public.app-category.reference`)
- **Secondary Category:** Education / Productivity
- **Price Tier:** **$99.00 USD** (One-time purchase — Supporter & Professional Edition; no mandatory subscription)
- **Copyright:** © 2026 Aulenor LLC
- **Privacy Policy URL:** `https://scientifica.aulenor.com/privacy.html`
- **Support URL:** `https://scientifica.aulenor.com`
- **Marketing URL:** `https://scientifica.aulenor.com`

## Promotional Text
One native macOS environment for serious researchers: literature library, open-access reference retrieval, PRISMA 2020 screening, SHA-256 lab notebook, offline biostatistics & forest plots, peer-review rebuttals, and dual-mode lab collaboration.

## Description
Scientifica is a clean-room, local-first native macOS scientific research environment built in Swift—designed to unite the everyday workflows of academic and industry researchers without Electron bloat, vendor lock-in, or subscriptions.

• LITERATURE LIBRARY & AUTOMATIC OPEN-ACCESS REFERENCE RETRIEVAL
Paste any DOI, arXiv ID, PMID, PMCID, or ISBN—or drag in a PDF. Scientifica resolves deposited bibliographies, fetches strictly legal open-access PDFs (arXiv, OpenAlex, Unpaywall, Europe PMC), checks Crossref & OpenAlex for retractions and preprint→published upgrades, and maps backward/forward citations in an interactive Citation Lineage Graph.

• PRISMA 2020 SYSTEMATIC REVIEW STUDIO
Screen Title/Abstract and Full-Text cohorts with standardized exclusion reasons, independent dual-reviewer votes, conflict adjudication, exact Cohen's κ inter-rater reliability, and one-click PRISMA 2020 SVG flow diagram export.

• REPRODUCIBLE ELECTRONIC LAB NOTEBOOK (ELN)
Document hypotheses, protocols, typed experimental parameters, observations, and linked supporting/contradicting papers—then lock entries with tamper-evident local SHA-256 content witness seals.

• OFFLINE BIOSTATISTICS & META-ANALYSIS WORKBENCH
Run verified pure-Swift quantitative checks while reading or refereeing: Welch's t-test, Cohen's d & Hedges' g, Bonferroni/Holm/Benjamini-Hochberg FDR, sample size & power, DerSimonian-Laird random-effects meta-analysis with native Forest Plots (I², τ², Q), and bench dilution/molarity helpers.

• PEER REVIEW & REBUTTAL STUDIO
Organize referee comments by reviewer, severity, status, and assignee; attach supporting library citekeys; and export clean LaTeX or Markdown point-by-point responses.

• DUAL-MODE SCIENTIFIC COLLABORATION
Collaborate via opt-in Live Lab Rooms (with server-enforced blind PRISMA voting and PDF-page anchored discussions) or export zero-cloud, diff-friendly Git-Native Research Packs (.scientifica-pack) for GitHub, GitLab, and air-gapped labs.

• NATIVE PDFKIT READER, EVIDENCE MATRIX & EXPLICIT-ASK BYOK AI
Vertical/Horizontal/Two-Page flows, Pin Page Peek, split comparison, Evidence Synthesis Matrix (LaTeX/Markdown/CSV), Live Auto-Sync .bib, 8 citation styles, and Keychain-secured BYOK/local AI chat (Anthropic, OpenAI, Gemini, DeepSeek, OpenRouter, Ollama/LM Studio) that never auto-sends text on selection.

## Keywords
research,prisma,lab notebook,biostatistics,meta-analysis,pdf reader,bibtex,reference manager,arxiv,doi,science

## App Privacy (App Store Connect Nutrition Label)
- **Data Not Collected:** Yes — Scientifica collects zero analytics, zero telemetry, and zero diagnostics. Optional Live Lab Rooms only transmit user-selected room metadata/comments/votes to `collab.scientifica.aulenor.com` (or the user's self-hosted institutional Worker) when explicitly created or joined by the user.

## App Review Notes & Entitlements
- `com.apple.security.app-sandbox`: Enabled (full Mac App Store sandbox).
- `com.apple.security.network.client`: Used solely for user-initiated scholarly metadata/open-access PDF lookups, opt-in Lab Room sync (`collab.scientifica.aulenor.com` or self-hosted), and user-configured BYOK/local AI API calls.
- `com.apple.security.files.user-selected.read-write` & `bookmarks.app-scope`: Used solely when the user explicitly selects files/folders via `NSOpenPanel` / `NSSavePanel` (PDFs, BibTeX/RIS/SQLite imports, Live `.bib` sync, `.scientifica-pack` export/import).
- **No sign-in required for review:** All core library, starter papers, PDF reading, PRISMA screening, ELN, Biostatistics & Forest Plots, Peer Review Rebuttal, Git Research Pack, and open-access lookups work immediately without any account or API key.
