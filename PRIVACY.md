# Scientifica Privacy Policy

Effective: December 29, 2026  
Publisher: Aulenor LLC (`scientifica@aulenor.com`)

## Summary

Scientifica is designed as a **local-first, zero-telemetry** research tool.

1. **No Analytics or Tracking:** Scientifica collects zero usage telemetry, zero crash analytics, zero advertising identifiers, and zero library statistics.
2. **Local-First Research Library:** Your papers, PDFs, notes, annotations, collections, and SQLite FTS5 full-text index remain on your Mac inside your application sandbox container.
3. **macOS Keychain Credentials:** Optional BYOK AI provider API keys are stored exclusively in your macOS Keychain (`kSecAttrAccessibleWhenUnlockedThisDeviceOnly`). Keys are never written to your SQLite library, UserDefaults, logs, or exported workspace files.
4. **Explicit Network Actions Only:**
   - **Scholarly Metadata & Open-Access PDFs:** Outbound HTTPS requests to Crossref, OpenAlex, arXiv, Europe PMC, Unpaywall, Open Library, or subscribed RSS feeds occur only when you add an identifier, search literature, refresh a feed, or retrieve references.
   - **AI Research Chat:** Selecting text in a PDF, attaching a paper, or opening the Chat panel **never** transmits content. Requests are sent strictly to the provider endpoint you configured (cloud or local loopback) only when you explicitly press **Ask**.
5. **Read-Only External Imports:** When importing external PDFs, BibTeX/RIS/CSL-JSON files, or an external SQLite database via macOS Open Panel, Scientifica never alters your source files.
