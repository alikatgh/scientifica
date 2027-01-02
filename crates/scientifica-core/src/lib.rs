// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room shared Rust scientific brain for Scientifica across Linux, Windows, macOS, iOS, Android & Web.

pub mod biostats;
pub mod bridge;
pub mod chemistry;
pub mod citations;
pub mod ffi;
pub mod genomics;
pub mod integrity;
pub mod legacy_parity;
pub mod manuscript;
pub mod ocr;
pub mod omni;
pub mod pdf_engine;
pub mod pdf_pro;
pub mod physics;
pub mod sci_files;
pub mod storage;
pub mod sync;

pub const ENGINE_VERSION: &str = env!("CARGO_PKG_VERSION");
