# Scientifica Desktop (Zed GPUI 0.3 + PDFium)

Clean-room, commercially-safe **Apache-2.0** GPU-accelerated desktop workbench for **Linux (Wayland/X11 + Vulkan)**, **Windows (Win32 + DirectX)**, and **macOS (Metal)**, powered by the shared `scientifica-core` Rust engine.

## Why This Architecture
- **macOS & iPadOS:** Native SwiftUI + AppKit + `PDFKit` (`Sources/ScientificaApp/` & `Sources/ScientificaMobile/`).
- **Linux & Windows:** Native GPU-rendered Zed `gpui 0.3.0` (`Apache-2.0`) + `pdfium-render 0.9` (`Apache-2.0 / BSD-3`) — zero Electron bloat, zero GPL/AGPL dependency taint.
- **Shared Brain:** `crates/scientifica-core` provides SQLite WAL + FTS5 persistence, 510+ offline scientific tools (`Ctrl+K` / `⌘K`), 8 citation styles, PRISMA 2020 Cohen's $\kappa$, RFC-6234 SHA-256 ELN witnessing, DerSimonian-Laird Forest Plots, and C-ABI/UniFFI bindings (`include/scientifica_core.h`, `src/scientifica_core.udl`).

## Build & Run

```sh
# Run all workspace unit tests (core, CLI, desktop)
cargo test --workspace

# Launch the GPU desktop workbench
cargo run -p scientifica-desktop
```

### Optional Native PDFium GPU Tiles
`scientifica-desktop` compiles and runs with zero external C++ libraries (falling back cleanly to structural PDF metadata when `libpdfium` is absent). To enable 120 FPS high-DPI PDF page rasterization and full-text in-PDF search, place the Apache-2.0/BSD-3 PDFium shared library next to the binary or set `PDFIUM_PATH`:

- **Linux:** `export PDFIUM_PATH=/usr/local/lib/libpdfium.so`
- **Windows:** `set PDFIUM_PATH=C:\Program Files\Scientifica\pdfium.dll`
- **macOS:** `export PDFIUM_PATH=/opt/homebrew/lib/libpdfium.dylib`

## Keyboard Shortcuts
- `Ctrl+K` / `⌘K` — Open quiet 510+ offline Scientific Omni-Palette
- `Ctrl+Shift+T` / `⌘⇧T` — Toggle Aulenor Archival Reading Room Light / Dark theme
- `Ctrl+Q` / `⌘Q` — Quit
