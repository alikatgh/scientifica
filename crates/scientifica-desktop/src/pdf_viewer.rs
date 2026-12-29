// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// GPU-accelerated PDFium Page Renderer for GPUI (Apache-2.0 / BSD-3, RGBA->BGRA swizzled RenderImage tiles).

use gpui::RenderImage;
use image::{Frame, RgbaImage};
use scientifica_core::pdf_engine::{PdfDocumentMeta, PdfEngine, RenderedPage};
use smallvec::smallvec;
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

#[derive(Debug, Clone, Hash, PartialEq, Eq)]
struct TileKey {
    path: String,
    page_index: usize,
    width_px: u32,
}

pub struct CachedPdfTile {
    pub image: Arc<RenderImage>,
    pub width_px: u32,
    pub height_px: u32,
    pub extracted_text: String,
}

pub struct PdfTileCache {
    engine: PdfEngine,
    tiles: HashMap<TileKey, Arc<CachedPdfTile>>,
}

impl Default for PdfTileCache {
    fn default() -> Self {
        Self::new()
    }
}

impl PdfTileCache {
    pub fn new() -> Self {
        Self {
            engine: PdfEngine::new(),
            tiles: HashMap::new(),
        }
    }

    pub fn backend_label(&self) -> String {
        self.engine.backend_label()
    }

    pub fn is_pdfium_active(&self) -> bool {
        self.engine.is_pdfium_active()
    }

    pub fn inspect(&self, path: &Path) -> Result<PdfDocumentMeta, String> {
        self.engine.inspect(path).map_err(|e| e.to_string())
    }

    /// Render or fetch a cached GPU RenderImage for a 0-indexed PDF page.
    pub fn get_or_render_page(
        &mut self,
        path: &Path,
        page_index: usize,
        target_width_px: u32,
    ) -> Result<Arc<CachedPdfTile>, String> {
        let key = TileKey {
            path: path.display().to_string(),
            page_index,
            width_px: target_width_px,
        };
        if let Some(hit) = self.tiles.get(&key) {
            return Ok(Arc::clone(hit));
        }

        let rendered = self
            .engine
            .render_page_rgba(path, page_index, target_width_px)
            .map_err(|e| e.to_string())?;

        let tile = Arc::new(rendered_page_to_gpui_tile(rendered)?);
        // Keep tile cache bounded (< 24 pages in GPU RAM)
        if self.tiles.len() >= 24 {
            self.tiles.clear();
        }
        self.tiles.insert(key, Arc::clone(&tile));
        Ok(tile)
    }
}

/// Convert PDFium RGBA8 pixels into a GPUI RenderImage (BGRA8 required by GPUI 0.3 RenderImage).
pub fn rendered_page_to_gpui_tile(page: RenderedPage) -> Result<CachedPdfTile, String> {
    let mut bgra = page.rgba_bytes;
    for px in bgra.chunks_exact_mut(4) {
        px.swap(0, 2); // RGBA -> BGRA
    }
    let img_buf = RgbaImage::from_raw(page.width_px, page.height_px, bgra)
        .ok_or_else(|| "Invalid rendered bitmap dimensions".to_string())?;
    let frame = Frame::new(img_buf);
    let render_image = Arc::new(RenderImage::new(smallvec![frame]));
    Ok(CachedPdfTile {
        image: render_image,
        width_px: page.width_px,
        height_px: page.height_px,
        extracted_text: page.extracted_text,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rgba_to_bgra_gpui_render_image_preserves_dimensions() {
        let dummy = RenderedPage {
            page_index: 0,
            width_px: 2,
            height_px: 2,
            rgba_bytes: vec![
                255, 10, 20, 255, 255, 10, 20, 255, 255, 10, 20, 255, 255, 10, 20, 255,
            ],
            extracted_text: "Figure 1".into(),
        };
        let tile = rendered_page_to_gpui_tile(dummy).unwrap();
        assert_eq!(tile.width_px, 2);
        assert_eq!(tile.height_px, 2);
        assert_eq!(tile.extracted_text, "Figure 1");
    }
}
