// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Canonical Aulenor "Archival Reading Room" Design Tokens for GPUI (Light & Dark).

use gpui::{rgb, Rgba};

#[derive(Debug, Clone, Copy)]
pub struct ArchivalTheme {
    pub void: Rgba,       // Primary archival paper canvas
    pub onyx: Rgba,       // Elevated reading surface / cards
    pub soot: Rgba,       // Tonal linen sidebar / band
    pub smoke: Rgba,      // 1px structural hairlines
    pub snow: Rgba,       // Primary ink & solid action fills
    pub snow_inv: Rgba,   // Text on solid primary buttons
    pub fog: Rgba,        // Secondary reading copy
    pub stone: Rgba,      // Muted metadata & tabular labels
    pub accent: Rgba,     // Archival slate-blue
    pub sage: Rgba,       // Cloth-green (verified / included / intact seal)
    pub terracotta: Rgba, // Cloth-terracotta (excluded / tampered / retracted)
    pub amber: Rgba,      // Highlight / maybe / attention
}

impl ArchivalTheme {
    pub fn light() -> Self {
        Self {
            void: rgb(0xf6f5f0),
            onyx: rgb(0xffffff),
            soot: rgb(0xeeece5),
            smoke: rgb(0xd4d0c5),
            snow: rgb(0x12161d),
            snow_inv: rgb(0xf6f5f0),
            fog: rgb(0x383f49),
            stone: rgb(0x5c636e),
            accent: rgb(0x284b7a),
            sage: rgb(0x44594d),
            terracotta: rgb(0x735147),
            amber: rgb(0x8a6d3b),
        }
    }

    pub fn dark() -> Self {
        Self {
            void: rgb(0x12151b),
            onyx: rgb(0x181c24),
            soot: rgb(0x1d222b),
            smoke: rgb(0x333b49),
            snow: rgb(0xf2f5f8),
            snow_inv: rgb(0x12151b),
            fog: rgb(0xc9d0da),
            stone: rgb(0x8e98a8),
            accent: rgb(0x7ea8e0),
            sage: rgb(0x78a68e),
            terracotta: rgb(0xd48b7e),
            amber: rgb(0xd6b06b),
        }
    }

    pub fn for_mode(dark: bool) -> Self {
        if dark {
            Self::dark()
        } else {
            Self::light()
        }
    }
}
