# Scientifica — Mac App Store Release Metadata (v1.0.0)

- **App Name:** Scientifica
- **Subtitle:** Native Research Library & Reader
- **Bundle ID:** `com.aulenor.scientifica`
- **Development Team:** `9M2B2P4KSA` (Aulenor LLC)
- **Primary Category:** Reference (`public.app-category.reference`)
- **Secondary Category:** Education / Productivity
- **Price Tier:** **$99.00 USD** (One-time purchase — Supporter & Professional Edition; no mandatory subscription)
- **Copyright:** © 2026 Aulenor LLC
- **Privacy Policy URL:** `https://scientifica.aulenor.com/privacy.html`
- **Support URL:** `https://scientifica.aulenor.com`
- **Marketing URL:** `https://scientifica.aulenor.com`

## Promotional Text
Your paper. Its references. One native macOS research workspace. Built in Swift with PDFKit, SQLite FTS5 full-text search, automatic open-access reference PDF retrieval, and Keychain-secured BYOK AI chat.

## Description
Scientifica is a fast, native macOS research library, PDF reader, and scientific assistant built cleanly in Swift from the ground up.

• AUTOMATIC REFERENCE PDF RETRIEVAL
Paste any DOI, arXiv ID, PMID, PMCID, or ISBN—or drag in a PDF. Scientifica retrieves the paper's bibliography, finds legal open-access PDFs across arXiv, OpenAlex, Unpaywall, and Europe PMC, and organizes them into a dedicated per-paper collection.

• NATIVE PDFKIT READER & ANNOTATIONS
Read at full macOS native speed with Vertical, Horizontal, or Two-Page spread layouts, side-by-side paper comparison, 5-color highlights and underlines, In-PDF Find, outline navigation, offline macOS Read Aloud speech, and one-click export of all annotations to structured Markdown research notes.

• EXPLICIT-ASK SCIENTIFIC AI CHAT (BYOK & LOCAL)
Bring your own API key (Anthropic Claude, OpenAI, Google Gemini, DeepSeek, OpenRouter) or connect a local Ollama / LM Studio server. API keys stay strictly inside macOS Keychain. Selecting PDF text or staging papers never sends anything automatically—requests are sent only when you press Ask, with clickable page citations that jump directly to the cited page.

• CITATIONS, BIBTEX, RIS & MANUSCRIPT SCANNER
Format citations and bibliographies in APA 7th, IEEE, Nature, Chicago, MLA 9th, Vancouver, and Harvard (Plain Text, Rich HTML, RTF). Import/export BibTeX, RIS, CSL-JSON, scan manuscripts for `[@citekey]` citations, merge duplicates losslessly, and migrate existing external SQLite libraries strictly read-only.

• CONFIGURABLE RESEARCH WORKSPACES & ZERO TELEMETRY
Switch instantly between Standard Library, Deep Reading + Copilot, Literature Review, and Side-by-Side Comparison layouts—or save your own. Local SQLite FTS5 database, zero tracking, zero vendor lock-in.

## Keywords
research,pdf reader,citations,bibtex,reference manager,academic,arxiv,doi,science,bibliography,notes

## App Privacy (App Store Connect Nutrition Label)
- **Data Not Collected:** Yes — Scientifica collects zero user data, zero analytics, and zero diagnostics.

## App Review Notes & Entitlements
- `com.apple.security.app-sandbox`: Enabled (full Mac App Store sandbox).
- `com.apple.security.network.client`: Used solely for user-initiated scholarly metadata/open-access PDF lookups (Crossref, OpenAlex, arXiv, Europe PMC, Unpaywall, Open Library, RSS feeds) and user-configured BYOK/local AI API calls.
- `com.apple.security.files.user-selected.read-write` & `bookmarks.app-scope`: Used solely when the user explicitly selects PDFs, BibTeX/RIS/CSL-JSON/SQLite files to import, or chooses an export destination via `NSOpenPanel` / `NSSavePanel`.
- **No sign-in required for review:** All core library, starter papers, PDF reading, annotations, citations, manuscript scanning, and open-access metadata lookups work immediately without any account or API key.
