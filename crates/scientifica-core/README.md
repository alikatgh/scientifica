# `scientifica-core` — Clean-Room Shared Scientific Brain (Apache-2.0)

`scientifica-core` is the single shared Rust domain engine for the Scientifica ecosystem:

- **Linux & Windows Desktop (`crates/scientifica-desktop`):** Linked directly into Zed's GPUI 0.3 (`Apache-2.0`) + PDFium (`Apache-2.0 / BSD-3`).
- **HPC & Terminal CLI (`scientifica-cli`):** Linked directly for Slurm/SSH automation and `.scientifica-pack` verification.
- **macOS & iOS (`Sources/ScientificaApp`, `Sources/ScientificaMobile`) & Android (`android/`):** Consumed via C-ABI ([`include/scientifica_core.h`](include/scientifica_core.h)) and UniFFI ([`src/scientifica_core.udl`](src/scientifica_core.udl)).

## Modules
- `storage` — Local-first SQLite WAL + FTS5 library, highlights, PRISMA 2020, SHA-256 ELN, and Rebuttals.
- `chemistry` — 118 IUPAC elements, hydrate/nested molarity parser, 15 wet-lab buffers, Henderson-Hasselbalch, Beer-Lambert, RCF↔RPM, $C_1V_1=C_2V_2$, Gibbs $\Delta G$, exponential decay.
- `physics` — 25 CODATA 2022 constants + dimensional unit conversions (temperature, spectroscopy nm↔eV↔THz↔cm⁻¹, energy, pressure, length, mass).
- `biostats` — Descriptive stats, Welch's *t*-test with exact regularized incomplete beta *p*-value, Cohen's *d*, Hedges' *g*, Benjamini-Hochberg FDR, DerSimonian-Laird random-effects meta-analysis + ASCII Forest Plots, 2×2 Clinical Epidemiology.
- `genomics` — DNA GC%/Salt $T_m$/RevComp, 64-codon translation, 15 restriction enzymes, Needleman-Wunsch alignment, qPCR $2^{-\Delta\Delta C_t}$.
- `citations` — 8 scholarly styles (APA 7, IEEE, Nature, Chicago Author-Date & Notes, MLA 9, Vancouver, Harvard), BibTeX/RIS export & audit, duplicate detection, and reproducibility artifact extraction (GitHub, GitLab, Hugging Face, Zenodo, OSF, Dryad, `NCT` trials).
- `integrity` — RFC-6234 SHA-256 ELN witness sealing & tamper detection, GRIM granularity audit, PRISMA 2020 Cohen's $\kappa$ + SVG export, Peer Review LaTeX Rebuttals, `.scientifica-pack` inspection.
- `omni` — Sub-millisecond `⌘K` / `Ctrl+K` instant scientific query evaluator.
- `pdf_engine` — Cross-platform PDFium dynamic binding (`pdfium-render` 0.9, Apache-2.0/BSD-3) with high-DPI RGBA page rasterization, full-text search, and pure-Rust structural fallback.
- `ffi` — Stable `extern "C"` JSON FFI bridge (`cdylib` + `staticlib`).
