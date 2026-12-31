// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Cross-Platform PDFium Dynamic Rendering Engine (Apache-2.0 / BSD-3) + Streaming Pure-Rust Fallback.
// Zero GPL (Poppler) or AGPL (MuPDF) dependencies — 100% commercially safe on Linux, Windows & macOS.

use serde::{Deserialize, Serialize};
use std::io::Read;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PdfSearchHit {
    pub page_index: usize,
    pub snippet: String,
    pub match_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PdfDocumentMeta {
    pub path: String,
    pub page_count: usize,
    pub title: Option<String>,
    pub backend: String,
    pub file_bytes: u64,
}

#[derive(Debug, Clone)]
pub struct RenderedPage {
    pub page_index: usize,
    pub width_px: u32,
    pub height_px: u32,
    /// Straight RGBA8 pixel buffer from PDFium (GPUI RenderImage converts RGBA -> BGRA before GPU upload).
    pub rgba_bytes: Vec<u8>,
    pub extracted_text: String,
}

#[derive(Debug, thiserror::Error)]
pub enum PdfEngineError {
    #[error("PDF file not found: {0}")]
    NotFound(String),
    #[error("PDFium runtime library not found (set PDFIUM_PATH or place libpdfium beside the binary)")]
    RuntimeUnavailable,
    #[error("PDF render error: {0}")]
    RenderFailed(String),
}

pub struct PdfEngine {
    #[cfg(feature = "pdfium")]
    pdfium: Option<pdfium_render::prelude::Pdfium>,
    library_path: Option<PathBuf>,
}

impl Default for PdfEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl PdfEngine {
    /// Initializes PDFium ONCE and holds the bound library instance across all subsequent inspect/render/search calls.
    pub fn new() -> Self {
        let library_path = discover_pdfium_library();
        #[cfg(feature = "pdfium")]
        let pdfium = try_bind_pdfium(library_path.as_deref()).ok();
        Self {
            #[cfg(feature = "pdfium")]
            pdfium,
            library_path,
        }
    }

    pub fn is_pdfium_active(&self) -> bool {
        #[cfg(feature = "pdfium")]
        {
            self.pdfium.is_some()
        }
        #[cfg(not(feature = "pdfium"))]
        {
            false
        }
    }

    pub fn backend_label(&self) -> String {
        if self.is_pdfium_active() {
            match &self.library_path {
                Some(p) => format!("PDFium ({})", p.display()),
                None => "PDFium (System)".into(),
            }
        } else {
            "Structural PDF Fallback (drop libpdfium beside binary for GPU page tiles)".into()
        }
    }

    pub fn inspect(&self, path: &Path) -> Result<PdfDocumentMeta, PdfEngineError> {
        if !path.exists() {
            return Err(PdfEngineError::NotFound(path.display().to_string()));
        }
        let meta = std::fs::metadata(path).map_err(|e| PdfEngineError::RenderFailed(e.to_string()))?;

        #[cfg(feature = "pdfium")]
        if let Some(pdfium) = &self.pdfium {
            if let Ok(doc) = pdfium.load_pdf_from_file(path, None) {
                let count = doc.pages().len() as usize;
                let title = doc
                    .metadata()
                    .get(pdfium_render::prelude::PdfDocumentMetadataTagType::Title)
                    .map(|t| t.value().to_string());
                return Ok(PdfDocumentMeta {
                    path: path.display().to_string(),
                    page_count: count,
                    title,
                    backend: self.backend_label(),
                    file_bytes: meta.len(),
                });
            }
        }

        // PDF 1.4–1.7 /ObjStm-aware metadata & page count for normal PDFs (<= 32 MiB),
        // with bounded streaming structural fallback for giant multi-hundred-MB books.
        if meta.len() <= 32 * 1024 * 1024 {
            if let Ok(bytes) = std::fs::read(path) {
                if let Ok(info) = crate::pdf_pro::read_pdf_metadata(&bytes) {
                    if info.page_count > 0 {
                        let title = if !info.title.trim().is_empty() {
                            Some(info.title)
                        } else {
                            path.file_stem().and_then(|s| s.to_str()).map(|s| s.to_string())
                        };
                        return Ok(PdfDocumentMeta {
                            path: path.display().to_string(),
                            page_count: info.page_count,
                            title,
                            backend: self.backend_label(),
                            file_bytes: meta.len(),
                        });
                    }
                }
            }
        }

        // Bounded streaming structural PDF page counter (reads max 8 MiB to prevent OOM on huge books)
        let page_count = count_pdf_pages_file_bounded(path).max(1);
        Ok(PdfDocumentMeta {
            path: path.display().to_string(),
            page_count,
            title: path.file_stem().and_then(|s| s.to_str()).map(|s| s.to_string()),
            backend: self.backend_label(),
            file_bytes: meta.len(),
        })
    }

    /// Render a 0-indexed PDF page to RGBA8 pixels with clamped target width (240..=2400 px).
    pub fn render_page_rgba(
        &self,
        path: &Path,
        page_index: usize,
        target_width_px: u32,
    ) -> Result<RenderedPage, PdfEngineError> {
        if !path.exists() {
            return Err(PdfEngineError::NotFound(path.display().to_string()));
        }
        let clamped_width = target_width_px.clamp(240, 2400);
        let _ = (page_index, clamped_width);

        #[cfg(feature = "pdfium")]
        if let Some(pdfium) = &self.pdfium {
            let idx_i32 = i32::try_from(page_index)
                .map_err(|_| PdfEngineError::RenderFailed("Page index out of bounds".into()))?;
            let doc = pdfium
                .load_pdf_from_file(path, None)
                .map_err(|e| PdfEngineError::RenderFailed(format!("{:?}", e)))?;
            let page = doc
                .pages()
                .get(idx_i32)
                .map_err(|e| PdfEngineError::RenderFailed(format!("{:?}", e)))?;

            let render_config = pdfium_render::prelude::PdfRenderConfig::new()
                .set_target_width(clamped_width as i32)
                .render_form_data(true)
                .render_annotations(true);

            let bitmap = page
                .render_with_config(&render_config)
                .map_err(|e| PdfEngineError::RenderFailed(format!("{:?}", e)))?;

            let width_px = bitmap.width() as u32;
            let height_px = bitmap.height() as u32;
            let rgba_bytes = bitmap.as_rgba_bytes();
            let extracted_text = page.text().map(|t| t.all()).unwrap_or_default();

            return Ok(RenderedPage {
                page_index,
                width_px,
                height_px,
                rgba_bytes,
                extracted_text,
            });
        }

        Err(PdfEngineError::RuntimeUnavailable)
    }

    /// Full-text search across all pages using cached PDFium instance (Unicode-safe snippet extraction).
    pub fn search_text(&self, path: &Path, query: &str) -> Result<Vec<PdfSearchHit>, PdfEngineError> {
        let needle = query.trim().to_lowercase();
        if needle.is_empty() {
            return Ok(vec![]);
        }
        if !path.exists() {
            return Err(PdfEngineError::NotFound(path.display().to_string()));
        }

        #[cfg(feature = "pdfium")]
        if let Some(pdfium) = &self.pdfium {
            let doc = pdfium
                .load_pdf_from_file(path, None)
                .map_err(|e| PdfEngineError::RenderFailed(format!("{:?}", e)))?;
            let mut hits = Vec::new();
            for (idx, page) in doc.pages().iter().enumerate() {
                if let Ok(text_obj) = page.text() {
                    let full = text_obj.all();
                    let lower = full.to_lowercase();
                    let count = lower.matches(&needle).count();
                    if count > 0 {
                        let snippet = extract_unicode_snippet(&lower, &needle);
                        hits.push(PdfSearchHit {
                            page_index: idx,
                            snippet,
                            match_count: count,
                        });
                    }
                }
            }
            return Ok(hits);
        }

        Err(PdfEngineError::RuntimeUnavailable)
    }
}

#[cfg(feature = "pdfium")]
fn extract_unicode_snippet(lower_text: &str, needle: &str) -> String {
    let pos = lower_text.find(needle).unwrap_or(0);
    let mut start = pos.saturating_sub(48);
    while start > 0 && !lower_text.is_char_boundary(start) {
        start -= 1;
    }
    let mut end = (pos + needle.len() + 72).min(lower_text.len());
    while end < lower_text.len() && !lower_text.is_char_boundary(end) {
        end += 1;
    }
    lower_text[start..end].replace('\n', " ")
}

fn discover_pdfium_library() -> Option<PathBuf> {
    if let Ok(custom) = std::env::var("PDFIUM_PATH") {
        let p = PathBuf::from(custom);
        if p.exists() {
            return Some(p);
        }
    }
    let lib_name = if cfg!(target_os = "macos") {
        "libpdfium.dylib"
    } else if cfg!(target_os = "windows") {
        "pdfium.dll"
    } else {
        "libpdfium.so"
    };
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let beside = dir.join(lib_name);
            if beside.exists() {
                return Some(beside);
            }
            let frameworks = dir.join("../Frameworks").join(lib_name);
            if frameworks.exists() {
                return Some(frameworks);
            }
        }
    }
    let candidates: &[&str] = if cfg!(target_os = "macos") {
        &[
            "./libpdfium.dylib",
            "/opt/homebrew/lib/libpdfium.dylib",
            "/usr/local/lib/libpdfium.dylib",
        ]
    } else if cfg!(target_os = "windows") {
        &["./pdfium.dll", "C:\\Program Files\\Scientifica\\pdfium.dll"]
    } else {
        &[
            "./libpdfium.so",
            "/usr/local/lib/libpdfium.so",
            "/usr/lib/libpdfium.so",
            "/usr/lib64/libpdfium.so",
            "/usr/lib/x86_64-linux-gnu/libpdfium.so",
            "/usr/lib/aarch64-linux-gnu/libpdfium.so",
        ]
    };
    candidates.iter().map(PathBuf::from).find(|p| p.exists())
}

#[cfg(feature = "pdfium")]
fn try_bind_pdfium(custom_path: Option<&Path>) -> Result<pdfium_render::prelude::Pdfium, ()> {
    use pdfium_render::prelude::Pdfium;
    if let Some(p) = custom_path {
        if let Ok(bindings) = Pdfium::bind_to_library(p) {
            return Ok(Pdfium::new(bindings));
        }
    }
    Pdfium::bind_to_system_library()
        .map(Pdfium::new)
        .map_err(|_| ())
}

fn count_pdf_pages_file_bounded(path: &Path) -> usize {
    const MAX_SCAN: usize = 8 * 1024 * 1024;
    let Ok(f) = std::fs::File::open(path) else {
        return 1;
    };
    let mut buf = Vec::new();
    let _ = f.take(MAX_SCAN as u64).read_to_end(&mut buf);
    count_pdf_pages_structural(&buf)
}

fn count_pdf_pages_structural(bytes: &[u8]) -> usize {
    // Single-pass zero-allocation byte scanner (fast even on 8 MiB files in debug builds)
    let mut pages = 0usize;
    let n = bytes.len();
    let mut i = 0usize;
    while i + 10 <= n {
        if bytes[i] == b'/' && bytes[i..].starts_with(b"/Type") {
            let mut j = i + 5;
            while j < n && matches!(bytes[j], b' ' | b'\t' | b'\r' | b'\n') {
                j += 1;
            }
            if j + 5 <= n && &bytes[j..j + 5] == b"/Page" {
                let next = bytes.get(j + 5).copied();
                // Exclude "/Pages" (catalog node) and any other identifier suffix like "/PageMode"
                if !matches!(next, Some(b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9')) {
                    pages += 1;
                }
                i = j + 5;
                continue;
            }
        }
        i += 1;
    }
    pages
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn structural_pdf_page_counter_handles_spaced_and_compact_tokens() {
        let sample = b"%PDF-1.5\n1 0 obj << /Type/Pages /Count 2 >> endobj\n2 0 obj << /Type/Page >> endobj\n3 0 obj << /Type /Page >> endobj\n";
        assert_eq!(count_pdf_pages_structural(sample), 2);
        let engine = PdfEngine::new();
        assert!(!engine.backend_label().is_empty());
    }
}
