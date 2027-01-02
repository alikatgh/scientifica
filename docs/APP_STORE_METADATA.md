# Scientifica — Mac App Store & iOS App Store Release Metadata (v7.2.0)

- **App Name:** Scientifica
- **Subtitle:** Native Scientific PDF & Research Suite
- **Bundle ID:** `com.aulenor.scientifica` (macOS) / `com.aulenor.scientifica.ios` (iOS & iPadOS)
- **Development Team:** `9M2B2P4KSA` (Aulenor LLC)
- **Version:** `7.2.0` (macOS/iOS, build `9`) · Android Closed Beta (`alpha`) `7.1.0` (`versionCode = 21`, API `36`) · Linux/Windows GPUI Desktop & CLI `7.2.0` · Web PWA `7.2.0`
- **Primary Category:** Reference (`public.app-category.reference`)
- **Secondary Category:** Education / Productivity
- **Copyright:** © 2026–2027 Aulenor LLC
- **Privacy Policy URL:** `https://scientifica.aulenor.com/privacy`
- **Support URL:** `https://scientifica.aulenor.com`
- **Marketing URL:** `https://scientifica.aulenor.com`

## Promotional Text
One local-first scientific environment for reading, auditing, and writing: Acrobat-grade PDF Studio, 20+ native scientific file formats, clickable bibliography tracing, full-text PDF search, PRISMA 2020, SHA-256 ELN, offline biostatistics, and explicit-ask BYOK AI.

## Description
Scientifica is a clean-room, local-first native scientific workbench built in Swift (macOS, iOS, iPadOS) and shared across Rust, Android, and Web — uniting everyday reading, reference management, quantitative verification, and manuscript preparation with zero telemetry and zero mandatory cloud lock-in.

• ACROBAT-GRADE SCIENTIFIC PDF STUDIO & 20+ NATIVE FILE FORMATS
Read continuously across vertical, horizontal, and spread layouts with 13 rotation-invariant markup tools, Fill & Sign, AcroForm fill/flatten, Organize Pages, 200-DPI forensic redaction, journal submission PDF Preflight (IEEE, NIH, Nature, Double-Blind), Manuscript v1/v2 Diff, 300-DPI Figure Snip, and Table Extractor. Open `.pdf`, `.bib`, `.ris`, `.xfdf`, `.tex`, `.qmd`, `.typ`, `.ipynb`, `.csv`, `.tsv`, `.fasta`, `.fastq`, `.pdb`, `.cif`, `.sdf`, and `.mol` natively.

• CLICKABLE BIBLIOGRAPHIES, OA REFERENCE TRACING & SOURCE PROVENANCE
Paste any DOI, arXiv ID, PMID, PMCID, or ISBN, import Zotero SQLite databases safely read-only, click numbered bibliography entries directly inside PDFs, trace legal Open-Access reference PDFs with anti-wrong-article identity checks, and audit exact Source Provenance links.

• FULL-TEXT PDF SEARCH, RELATED PAPERS & EXPLICIT-ASK BYOK AI
Search across every indexed PDF page with instant `[p. N]` snippet jumps, link reciprocal Related Papers, compile highlights & sticky notes into Markdown Research Notes, and talk directly to selected passages or 300-DPI captured figures using your own Keychain-secured API key (Anthropic, OpenAI, Gemini, DeepSeek, OpenRouter, Ollama/LM Studio) — nothing is ever sent until you press Ask.

• CROSS-DEVICE ZERO-KNOWLEDGE E2EE SYNC & ON-DEVICE VISION OCR
Pair macOS, iOS/iPadOS, Android, Windows, Linux, and Web in one second via offline QR codes (`AVFoundation` camera scanner on iOS) or `scientifica://sync` deep links with client-side HKDF-SHA256 + AES-256-GCM encryption (server sees ciphertext only), conflict-free CRDT/LWW & DOI/arXiv deduplication, tombstone propagation, and zero-clobber local PDF preservation. Run 100% local Apple `Vision.framework` OCR on scanned PDFs with zero cloud uploads.

• PRISMA 2020, SHA-256 LAB NOTEBOOK & OFFLINE BIOSTATISTICS
Screen systematic reviews with exact Cohen's κ and live PRISMA 2020 SVG diagrams; seal Electronic Lab Notebook entries with tamper-evident SHA-256 hashes; run `statcheck`, GRIM, GRIMMER, Double-Blind audits, Welch's t-test, Mann–Whitney U, ANOVA + Tukey, OLS regression, Exact 2×2 Fisher/Chi-Square, Paired/Bland–Altman, ROC-AUC, Kaplan–Meier, and DerSimonian–Laird meta-analysis with Forest & Funnel plots offline.

## Keywords
research,pdf editor,prisma,lab notebook,biostatistics,meta-analysis,bibtex,reference manager,arxiv,doi,science

## App Privacy (App Store Connect Nutrition Label)
- **Data Not Collected:** Yes — Scientifica collects zero analytics, zero telemetry, and zero diagnostics. Optional Live Lab Rooms only transmit user-selected room metadata/comments/votes when explicitly created or joined.

## App Review Notes & Entitlements
- `com.apple.security.app-sandbox`: Enabled (full Mac App Store sandbox).
- `com.apple.security.network.client`: Used solely for user-initiated scholarly metadata/open-access PDF lookups, opt-in Lab Room sync (`collab.scientifica.aulenor.com` or self-hosted), and user-configured BYOK/local AI API calls.
- `com.apple.security.files.user-selected.read-write` & `bookmarks.app-scope`: Used solely when the user explicitly selects or opens files/folders via system file dialogs or Finder Open With.
- **No sign-in required for review:** All core library, starter papers, PDF Studio, PRISMA screening, ELN, Biostatistics, Peer Review Rebuttal, Git Research Pack, and open-access lookups work immediately without any account or API key.
