#!/usr/bin/env bash
# Register Scientifica as a native desktop handler for PDFs and scientific file extensions on Linux (XDG).
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
MIME_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/mime/packages"

mkdir -p "$APP_DIR" "$MIME_DIR"
cp "$SCRIPT_DIR/com.aulenor.scientifica.desktop" "$APP_DIR/"
cp "$SCRIPT_DIR/scientifica-mime.xml" "$MIME_DIR/"

update-mime-database "${XDG_DATA_HOME:-$HOME/.local/share}/mime" 2>/dev/null || true
update-desktop-database "$APP_DIR" 2>/dev/null || true

echo "Registered Scientifica native handlers for .pdf, .xfdf, .bib, .ris, .tex, .ipynb, .csv, .tsv, .fasta, .fastq, .pdb, .cif, .sdf, .mol, .scientifica-pack."
echo "Optional: set as default PDF reader with: xdg-mime default com.aulenor.scientifica.desktop application/pdf"
