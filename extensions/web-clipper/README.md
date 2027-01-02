# Scientifica Web Clipper (Manifest V3)

1-click scholarly capture from **arXiv, PubMed, Nature, IEEE Xplore, ScienceDirect, bioRxiv/medRxiv, ACL Anthology, Google Scholar**, and any academic webpage (`citation_*` meta tags + JSON-LD `ScholarlyArticle`).

## Zero-Telemetry Architecture
- Runs strictly on-demand (`activeTab` + `scripting`) only when you click the toolbar icon.
- Saves directly to your local SQLite library via `scientifica serve` (`http://127.0.0.1:23119/api/clip`) with instant `--watch-bib` sync, OR opens directly in `https://app.scientifica.aulenor.com/#import=...`.

## Install Locally (Chrome / Brave / Arc / Edge)
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select `extensions/web-clipper/`.
3. Optional: run `scientifica serve --watch-bib references.bib` for 1-click direct SQLite + `.bib` saves.
