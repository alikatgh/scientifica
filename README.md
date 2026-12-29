# Scientifica

**Quiet and minimal on the surface. 510+ verified scientific tools one `⌘K` away — across macOS, iOS, Android, Linux, and Windows.**

Scientifica is a clean-room, local-first, open-source scientific research ecosystem by Aulenor LLC:
- **Browser Workbench ([https://app.scientifica.aulenor.com](https://app.scientifica.aulenor.com), `web-app/`):** Zero-install, offline-capable React/Vite/Tailwind PWA with local IndexedDB + PDF viewer, `⌘K` 510+ offline tools, PRISMA 2020, Web Crypto SHA-256 ELN, SVG Forest Plots, Rebuttals, Live Lab Rooms & optional `auth.aulenor.com` SSO/2FA.
- **macOS (`Sources/ScientificaApp/` — The Research Brain):** Native SwiftUI + AppKit + PDFKit + SQLite3 WAL/FTS5 + macOS Keychain, with the calm **`⌘K` Scientific Command Palette** revealing 510+ offline tools, PRISMA 2020, SHA-256 ELN, Biostatistics & Forest Plots, Rebuttals, Evidence Matrix, and BYOK AI.
- **iOS & iPadOS (`Sources/ScientificaMobile/`):** Native SwiftUI field & bench companion sharing 100% of `ScientificaCore` (PDFKit reader, DOI lookup, PRISMA screening, SHA-256 bench notes, 510+ tools, Lab Rooms).
- **Android (`android/`):** Native Kotlin + Jetpack Compose Material 3 companion with matching scientific numerics, SHA-256 bench notes, PRISMA screening, and Lab Rooms.
- **Linux & Windows Native Desktop (`crates/scientifica-desktop/` — Zed GPUI 0.3 + PDFium):** Clean-room, commercially-safe **Apache-2.0** GPU-accelerated native desktop workbench (Wayland/X11 + Vulkan on Linux, Win32 + DirectX on Windows) with Aulenor Archival Reading Room Light/Dark UI, `Ctrl+K` 510+ offline tools, PDFium GPU page tiles, SQLite WAL+FTS5, PRISMA 2020, SHA-256 ELN, and Forest Plots.
- **Shared Rust Scientific Brain (`crates/scientifica-core/`) & CLI (`scientifica-cli/`):** Unified clean-room Apache-2.0 Rust engine powering the GPUI desktop app, the HPC/Slurm CLI (`scientifica eval`, `stats`, `chem`, `dna`, `grim`, `bib`, `pack`, `sha256`), and C-ABI/UniFFI bindings (`include/scientifica_core.h`, `src/scientifica_core.udl`) for Swift & Kotlin.
- **Cloudflare Edge Infrastructure (`collab-worker/` + `gateway-worker/`):** Live per-room SQLite Durable Objects for blind PRISMA Lab Rooms (`https://collab.scientifica.aulenor.com`) plus optional Zero Trust AI DLP Gateway (`GatewayMiddleware`).

See the full 5-platform roadmap at [https://scientifica.aulenor.com/roadmap.html](https://scientifica.aulenor.com/roadmap.html).

## Get Scientifica

- **Mac App Store ($99 one-time):** Signed, sandboxed, Universal (Apple Silicon + Intel), ready to open immediately — directly funds independent scientific software development.
- **Compile from Source (Free on GitHub):** Complete auditable source under AGPL-3.0-or-later. Prebuilt DMGs and binaries are intentionally not distributed on GitHub.

## Complete Research Lifecycle in One Uncluttered App

1. **Literature Library & Automatic Reference PDF Retrieval:**
   - Resolve DOI (including SICI), arXiv ID, PMID, PMCID, and ISBN; trace deposited bibliographies (with PDF reference fallback) and retrieve **legal open-access PDFs** (arXiv, OpenAlex OA, Unpaywall, Europe PMC) into per-paper collections.
   - Live Crossref/OpenAlex **Retraction & Preprint→Published Upgrade** checks, forward **Cited By** lineage, interactive **Citation Graph**, **Evidence Synthesis Matrix** (LaTeX `\begin{tabular}` / Markdown / CSV / Journal Club Brief), and auto-extracted reproducibility artifacts (GitHub, GitLab, Hugging Face, Zenodo, OSF, Dryad, `NCT` trials).
2. **Native PDFKit Reader & Explicit-Ask BYOK AI:**
   - Vertical, horizontal, and two-page flows; side-by-side paper comparison; **Pin Page Peek** for figures/equations; 5-color highlights; annotation-to-note export; figure crops for Vision models; offline macOS Read Aloud; and script-disabled HTML/EPUB reading.
   - Direct streaming for Anthropic Claude, OpenAI, Google Gemini, DeepSeek, OpenRouter, and local Ollama / LM Studio. API keys stay strictly in **macOS Keychain**. Zero auto-send on selection—requests fire only on explicit **Ask (`⌘↩`)** with clickable `[p. N]` citations.
3. **PRISMA 2020 Systematic Review Studio:**
   - Title/Abstract and Full-Text eligibility screening queue, standardized exclusion taxonomy, independent dual-reviewer voting, conflict detection & adjudication, exact **Cohen's κ** (Landis & Koch interpretation), and 1-click **PRISMA 2020 SVG** flow diagram export.
4. **Reproducible Electronic Lab Notebook (ELN):**
   - Structured hypotheses & status tracking, protocols, typed experimental parameters (key/value/unit), observations, linked supporting & contradicting papers from your library, and tamper-evident **SHA-256 content witness seals** that immediately flag post-seal edits.
5. **Pure-Swift Biostatistics & Meta-Analysis Workbench (100% Offline):**
   - Descriptive statistics (Mean, SD, SEM, Median, IQR, 95% CI), **Welch's two-sample *t*-test** (exact regularized incomplete beta *p*-value), **Cohen's *d*** & **Hedges' *g***, **Bonferroni / Holm / Benjamini-Hochberg FDR**, **Sample Size & Power** (Acklam inverse normal), **DerSimonian-Laird Random-Effects Meta-Analysis** ($I^2$, $\tau^2$, Cochran's $Q$, native SwiftUI **Forest Plot**), and bench dilution ($C_1V_1 = C_2V_2$) / molarity helpers.
6. **Peer Review & Point-by-Point Rebuttal Studio:**
   - Track referee comments by reviewer, code (`R1.1`), severity, status, and assignee; link supporting library `\cite{citekey}` references; export formatted **LaTeX** and **Markdown** response-to-reviewers documents.
7. **Dual-Mode Scientific Collaboration:**
   - **Live Lab Rooms ([collab-worker/](collab-worker/)):** Cloudflare Workers + SQLite-backed Durable Objects (`https://collab.scientifica.aulenor.com`, or self-hosted institutional Worker) with invite-code auth, shared bibliographic metadata, PDF-page anchored discussions, and **server-enforced blind PRISMA screening** (other reviewers' votes remain masked until you submit your own vote on that paper).
   - **Git-Native Research Packs (`.scientifica-pack`):** Deterministic, merge-friendly folder of per-paper JSON, `references.bib`, `evidence-matrix.csv`, `prisma-screening.json`, Markdown lab notes, and rebuttals for GitHub, GitLab, and air-gapped/HIPAA labs (zero credentials exported).
8. **Institutional Zero Trust Governance ([gateway-worker/](gateway-worker/README.md)):**
   - Optional Cloudflare One Gateway Forward Worker (`GatewayMiddleware`) for institutional AI DLP redaction (PHI/MRN/SSN/API keys), device posture coaching, and compliance audit logging.

## Brutal Honesty: What Scientifica Does Not Do

| Question | Honest Answer |
| --- | --- |
| Does it replace R, Python, or Stan? | **No.** The Biostatistics Workbench is for fast, verified quantitative checks while reading, reviewing, or synthesizing. Complex mixed models, Bayesian MCMC, and omics pipelines belong in R/Python/Stan. |
| Does it bypass publisher paywalls? | **No.** Reference retrieval fetches strictly legal open-access copies (arXiv, Europe PMC, OpenAlex OA, Unpaywall). Paywalled papers open the publisher DOI or accept your institutional PDF. |
| Are ELN SHA-256 seals FDA 21 CFR Part 11 certified? | **No.** Local SHA-256 witness seals verify content integrity and detect post-seal tampering, but regulated GLP/GMP trials still require validated institutional e-signature infrastructure. |
| Does it trust LLM outputs automatically? | **No.** LLMs hallucinate. Scientifica never sends text silently and attaches clickable `[p. N]` jumps so you verify every claim against the primary PDF. |
| Does it ship a Microsoft Word plugin? | **No.** Instead of brittle Word plugins, Scientifica provides Live Auto-Sync `.bib` for LaTeX/Typst/Quarto, `⌘⌥C` Quick Cite, 8 RTF/HTML citation styles, and a Manuscript Citation Scanner with retraction checks. |
| Is it cross-platform? | **macOS 14+ native only today.** Built in Swift/AppKit/PDFKit instead of Electron for speed and longevity. |

## Build from Source

Requires **macOS 14.0+**, **Xcode 16+ / 26+**, and **[XcodeGen](https://github.com/yonaskolb/XcodeGen)**:

```sh
brew install xcodegen
./scripts/build-local.sh
```

Run SwiftPM core tests:

```sh
cd Packages/ScientificaCore
swift test
```

## License

Dual-licensed by **Aulenor LLC**:
- Open-source self-builds from GitHub: **AGPL-3.0-or-later**
- Official Apple Mac App Store binary ($99): **Aulenor LLC Commercial / Apple Standard EULA**

See [LICENSE](LICENSE) and [PRIVACY.md](PRIVACY.md).
