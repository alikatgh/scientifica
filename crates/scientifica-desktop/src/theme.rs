// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Canonical Adobe Spectrum 2 + Acrobat Pro Color System for GPUI Desktop (Light & Dark).

use gpui::{rgb, Rgba};

#[derive(Debug, Clone, Copy)]
pub struct ArchivalTheme {
    pub void: Rgba,       // Spectrum neutral canvas (#FFFFFF Light / #1B1B1B Dark)
    pub onyx: Rgba,       // Elevated reading surface / cards (#F8F8F8 Light / #222222 Dark)
    pub soot: Rgba,       // Toolbar / sidebar band (#F3F3F3 Light / #2C2C2C Dark)
    pub smoke: Rgba,      // 1px neutral structural hairlines (#D5D5D5 Light / #3E3E3E Dark)
    pub snow: Rgba,       // Primary ink (#222222 Light / #EFEFEF Dark)
    pub snow_inv: Rgba,   // Text on solid accent / primary buttons (#FFFFFF)
    pub fog: Rgba,        // Secondary reading copy (#464646 Light / #C8C8C8 Dark)
    pub stone: Rgba,      // Muted metadata & tabular labels (#6E6E6E Light / #999999 Dark)
    pub accent: Rgba,     // Adobe Spectrum Blue (#0265DC Light / #4B9CF5 Dark)
    pub sage: Rgba,       // Spectrum Green — verified / included / intact seal (#007A4D / #33AB84)
    pub terracotta: Rgba, // Acrobat / Spectrum Red — excluded / tampered / PDF alert (#D31510 / #FF4B42)
    pub amber: Rgba,      // Spectrum Orange — highlight / maybe / attention (#AE5900 / #F29423)
}

impl ArchivalTheme {
    pub fn light() -> Self {
        Self {
            void: rgb(0xffffff),
            onyx: rgb(0xf8f8f8),
            soot: rgb(0xf3f3f3),
            smoke: rgb(0xd5d5d5),
            snow: rgb(0x222222),
            snow_inv: rgb(0xffffff),
            fog: rgb(0x464646),
            stone: rgb(0x6e6e6e),
            accent: rgb(0x0265dc),
            sage: rgb(0x007a4d),
            terracotta: rgb(0xd31510),
            amber: rgb(0xae5900),
        }
    }

    pub fn dark() -> Self {
        Self {
            void: rgb(0x1b1b1b),
            onyx: rgb(0x222222),
            soot: rgb(0x2c2c2c),
            smoke: rgb(0x3e3e3e),
            snow: rgb(0xefefef),
            snow_inv: rgb(0xffffff),
            fog: rgb(0xc8c8c8),
            stone: rgb(0x999999),
            accent: rgb(0x4b9cf5),
            sage: rgb(0x33ab84),
            terracotta: rgb(0xff4b42),
            amber: rgb(0xf29423),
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
