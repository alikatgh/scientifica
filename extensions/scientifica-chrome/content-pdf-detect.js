// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Safety-net PDF detector for cached/service-worker/file:// PDFs that slip past header observation.

(() => {
  if (window !== window.top) return;
  if (window.location.hash.includes("scientifica-bypass=1")) return;
  if (document.contentType === "application/pdf" || document.contentType === "application/x-pdf") {
    try {
      chrome.runtime.sendMessage({ type: "CONTENT_PDF_DETECTED", url: window.location.href });
    } catch {
      // ignore if extension context invalidated
    }
  }
})();
