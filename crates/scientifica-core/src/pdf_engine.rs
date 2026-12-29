// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Cross-Platform PDFium Dynamic Rendering Engine (Apache-2.0 / BSD-3) + Pure-Rust Structural Fallback.
// Zero GPL (Poppler) or AGPL (MuPDF) dependencies — 100% commercially safe on Linux, Windows & macOS.

use serde::{Deserialize, Serialize};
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
    pub backend: String, // "PDFium (Native RGBA)" or "Structural Fallback (install libpdfium for GPU page tiles)"
    pub file_bytes: u64,
}

#[derive(Debug, Clone)]
pub struct RenderedPage {
    pub page_index: usize,
    pub width_px: u32,
    pub height_px: u32,
    /// BGRA8 premultiplied/straight pixel buffer ready for GPU upload (GPUI RenderImage / texture)
    pub rgba_bytes: Vec<u8>,
    pub extracted_text: String,
}

#[derive(Debug, thiserror::Error)]
pub enum PdfEngineError {
    #[error("PDF file not found: {0}")]
    NotFound(String),
    #[error("PDFium runtime library not found (set PDFIUM_PATH or bundle libpdfium.so / pdfium.dll / libpdfium.dylib)")]
    RuntimeUnavailable,
    #[error("PDF render error: {0}")]
    RenderFailed(String),
}

pub struct PdfEngine {
    #[cfg(feature = "pdfium")]
    pdfium_available: bool,
    library_path: Option<PathBuf>,
}

impl Default for PdfEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl PdfEngine {
    pub fn new() -> Self {
        let library_path = discover_pdfium_library();
        #[cfg(feature = "pdfium")]
        let pdfium_available = try_bind_pdfium(library_path.as_deref()).is_ok();
        Self {
            #[cfg(feature = "pdfium")]
            pdfium_available,
            library_path,
        }
    }

    pub fn is_pdfium_active(&self) -> bool {
        #[cfg(feature = "pdfium")]
        {
            self.pdfium_available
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
            "Structural PDF Fallback (drop libpdfium to enable GPU page rasterization)".into()
        }
    }

    pub fn inspect(&self, path: &Path) -> Result<PdfDocumentMeta, PdfEngineError> {
        if !path.exists() {
            return Err(PdfEngineError::NotFound(path.display().to_string()));
        }
        let meta = std::fs::metadata(path).map_err(|e| PdfEngineError::RenderFailed(e.to_string()))?;

        #[cfg(feature = "pdfium")]
        if self.pdfium_available {
            if let Ok(pdfium) = try_bind_pdfium(self.library_path.as_deref()) {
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
        }

        // Pure-Rust structural PDF page counter fallback
        let bytes = std::fs::read(path).map_err(|e| PdfEngineError::RenderFailed(e.to_string()))?;
        let page_count = count_pdf_pages_structural(&bytes).max(1);
        Ok(PdfDocumentMeta {
            path: path.display().to_string(),
            page_count,
            title: path.file_stem().and_then(|s| s.to_str()).map(|s| s.to_string()),
            backend: self.backend_label(),
            file_bytes: meta.len(),
        })
    }

    /// Render a 0-indexed PDF page to RGBA pixels at the requested target pixel width.
    pub fn render_page_rgba(
        &self,
        path: &Path,
        page_index: usize,
        target_width_px: u32,
    ) -> Result<RenderedPage, PdfEngineError> {
        if !path.exists() {
            return Err(PdfEngineError::NotFound(path.display().to_string()));
        }

        #[cfg(feature = "pdfium")]
        if self.pdfium_available {
            let pdfium = try_bind_pdfium(self.library_path.as_deref())
                .map_err(|_| PdfEngineError::RuntimeUnavailable)?;
            let doc = pdfium
                .load_pdf_from_file(path, None)
                .map_err(|e| PdfEngineError::RenderFailed(format!("{:?}", e)))?;
            let page = doc
                .pages()
                .get(page_index as i32)
                .map_err(|e| PdfEngineError::RenderFailed(format!("{:?}", e)))?;

            let render_config = pdfium_render::prelude::PdfRenderConfig::new()
                .set_target_width(target_width_px as i32)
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

    /// Full-text search across all pages using PDFium when available.
    pub fn search_text(&self, path: &Path, query: &str) -> Result<Vec<PdfSearchHit>, PdfEngineError> {
        let needle = query.trim().to_lowercase();
        if needle.is_empty() {
            return Ok(vec![]);
        }
        if !path.exists() {
            return Err(PdfEngineError::NotFound(path.display().to_string()));
        }

        #[cfg(feature = "pdfium")]
        if self.pdfium_available {
            let pdfium = try_bind_pdfium(self.library_path.as_deref())
                .map_err(|_| PdfEngineError::RuntimeUnavailable)?;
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
                        let pos = lower.find(&needle).unwrap_or(0);
                        let start = full.floor_char_boundary(pos.saturating_sub(48));
                        let end = full.ceil_char_boundary((pos + needle.len() + 72).min(full.len()));
                        let snippet = full[start..end].replace('\n', " ");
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

        Ok(vec![])
    }
}

fn discover_pdfium_library() -> Option<PathBuf> {
    if let Ok(custom) = std::env::var("PDFIUM_PATH") {
        let p = PathBuf::from(custom);
        if p.exists() {
            return Some(p);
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
            "/usr/lib/x86_64-linux-gnu/libpdfium.so",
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

fn count_pdf_pages_structural(bytes: &[u8]) -> usize {
    let text = String::from_utf8_lossy(bytes);
    text.matches("/Type /Page").count().saturating_sub(text.matches("/Type /Pages").count())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn structural_pdf_page_counter_works_offline() {
        let sample = b"%PDF-1.4\n1 0 obj << /Type /Pages /Count 2 >> endobj\n2 0 obj << /Type /Page >> endobj\n3 0 obj << /Type /Page >> endobj\n";
        assert_eq!(count_pdf_pages_structural(sample), 2);
        let engine = PdfEngine::new();
        assert!(!engine.backend_label().is_empty());
    }
}
