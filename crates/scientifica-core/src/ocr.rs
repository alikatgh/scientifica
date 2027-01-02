// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Local On-Device OCR for Scanned Scientific PDFs (Rust Core + CLI).
// Zero cloud uploads and zero extra Cargo dependencies: detects scanned pages using pure-Rust
// PDF text extraction and bridges to local `pdftoppm` + `tesseract` when installed.

use crate::pdf_pro::extract_pdf_pages_text;
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Command;

pub const MAX_OCR_PAGES_PER_RUN: usize = 50;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScannedPdfReport {
    pub total_pages: usize,
    pub scanned_pages: Vec<usize>,
    pub text_pages: usize,
    pub min_chars_threshold: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalOcrPageResult {
    pub page_number: usize,
    pub text: String,
    pub char_count: usize,
    pub engine: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalOcrRunResult {
    pub total_pages: usize,
    pub processed_pages: Vec<LocalOcrPageResult>,
    pub language: String,
    pub engine: String,
}

/// Validates a Tesseract language spec like `eng`, `eng+rus`, `chi_sim+eng`.
pub fn is_valid_ocr_lang(lang: &str) -> bool {
    let trimmed = lang.trim();
    !trimmed.is_empty()
        && trimmed.len() <= 32
        && trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'+' || b == b'-')
}

/// Inspects raw PDF bytes and returns 1-indexed page numbers whose embedded text layer
/// has fewer than `min_chars` non-whitespace characters (indicating a scanned image page).
pub fn detect_scanned_pages_in_pdf(pdf_bytes: &[u8], min_chars: usize) -> Result<ScannedPdfReport, String> {
    let pages = extract_pdf_pages_text(pdf_bytes)?;
    let total_pages = pages.len();
    let mut scanned_pages = Vec::new();
    for (page_num, text) in &pages {
        let non_ws = text.chars().filter(|c| !c.is_whitespace()).count();
        if non_ws < min_chars {
            scanned_pages.push(*page_num);
        }
    }
    let text_pages = total_pages.saturating_sub(scanned_pages.len());
    Ok(ScannedPdfReport {
        total_pages,
        scanned_pages,
        text_pages,
        min_chars_threshold: min_chars,
    })
}

/// Runs 100% local on-device OCR on scanned PDF pages using system `pdftoppm` + `tesseract`.
/// Enforces bounded page limits and cleans up temporary PNGs immediately.
pub fn run_local_pdf_ocr(
    pdf_path: &Path,
    pages_override: Option<&[usize]>,
    lang: &str,
) -> Result<LocalOcrRunResult, String> {
    if !is_valid_ocr_lang(lang) {
        return Err(format!("Invalid OCR language specification: '{}'", lang));
    }
    let pdf_bytes = std::fs::read(pdf_path)
        .map_err(|e| format!("Failed to read PDF {}: {}", pdf_path.display(), e))?;
    let report = detect_scanned_pages_in_pdf(&pdf_bytes, 20)?;
    let target_pages: Vec<usize> = match pages_override {
        Some(list) if !list.is_empty() => list
            .iter()
            .copied()
            .filter(|&p| p >= 1 && p <= report.total_pages)
            .take(MAX_OCR_PAGES_PER_RUN)
            .collect(),
        _ => report
            .scanned_pages
            .iter()
            .copied()
            .take(MAX_OCR_PAGES_PER_RUN)
            .collect(),
    };

    if target_pages.is_empty() {
        return Ok(LocalOcrRunResult {
            total_pages: report.total_pages,
            processed_pages: Vec::new(),
            language: lang.trim().to_string(),
            engine: "none (all pages already contain searchable text)".to_string(),
        });
    }

    // Verify local tesseract & pdftoppm availability before creating temp staging
    let has_tesseract = Command::new("tesseract")
        .arg("--version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false);
    let has_pdftoppm = Command::new("pdftoppm")
        .arg("-v")
        .output()
        .map(|o| o.status.success() || !o.stderr.is_empty())
        .unwrap_or(false);
    if !has_tesseract || !has_pdftoppm {
        return Err(
            "Local OCR requires 'tesseract' and 'pdftoppm' (poppler) on PATH (e.g., 'brew install tesseract poppler' or 'apt install tesseract-ocr poppler-utils')."
                .to_string(),
        );
    }

    let tmp_dir = std::env::temp_dir().join(format!(
        "scientifica_ocr_{}",
        std::process::id()
    ));
    let _ = std::fs::create_dir_all(&tmp_dir);

    let mut processed = Vec::new();
    for page_num in target_pages {
        let prefix = tmp_dir.join(format!("p{}", page_num));
        let render = Command::new("pdftoppm")
            .args([
                "-png",
                "-r",
                "180",
                "-f",
                &page_num.to_string(),
                "-l",
                &page_num.to_string(),
                "-singlefile",
            ])
            .arg(pdf_path)
            .arg(&prefix)
            .output();

        let png_path = tmp_dir.join(format!("p{}.png", page_num));
        let rendered_ok = render.map(|o| o.status.success()).unwrap_or(false) && png_path.exists();
        if !rendered_ok {
            let _ = std::fs::remove_file(&png_path);
            continue;
        }

        let ocr_out = Command::new("tesseract")
            .arg(&png_path)
            .arg("stdout")
            .args(["-l", lang.trim(), "--oem", "1", "--psm", "3"])
            .output();
        let _ = std::fs::remove_file(&png_path);

        if let Ok(out) = ocr_out {
            if out.status.success() {
                let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
                let char_count = text.chars().count();
                processed.push(LocalOcrPageResult {
                    page_number: page_num,
                    text,
                    char_count,
                    engine: "tesseract-local".to_string(),
                });
            }
        }
    }

    let _ = std::fs::remove_dir_all(&tmp_dir);

    Ok(LocalOcrRunResult {
        total_pages: report.total_pages,
        processed_pages: processed,
        language: lang.trim().to_string(),
        engine: "tesseract-local".to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pdf_pro::render_formatted_report_pdf;

    #[test]
    fn validates_ocr_lang_and_detects_text_vs_scanned_pages() {
        assert!(is_valid_ocr_lang("eng"));
        assert!(is_valid_ocr_lang("eng+rus+chi_sim"));
        assert!(!is_valid_ocr_lang(""));
        assert!(!is_valid_ocr_lang("eng; rm -rf /"));
        assert!(!is_valid_ocr_lang("../etc"));

        let text_pdf = render_formatted_report_pdf(
            "OCR Smoke Test",
            "Verification Subtitle",
            "Scientifica",
            &[(
                "Summary".to_string(),
                "This page contains plenty of searchable scientific text for verification.".to_string(),
            )],
        );
        let report = detect_scanned_pages_in_pdf(&text_pdf, 20).expect("parse pdf");
        assert_eq!(report.total_pages, 1);
        assert!(report.scanned_pages.is_empty());
        assert_eq!(report.text_pages, 1);

        let blank_pdf = b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R>>endobj\n4 0 obj<</Length 0>>stream\n\nendstream\nendobj\nxref\n0 5\n0000000000 65535 f \n0000000009 00000 n \n0000000054 00000 n \n0000000105 00000 n \n0000000180 00000 n \ntrailer<</Size 5/Root 1 0 R>>\nstartxref\n225\n%%EOF\n";
        let blank_report = detect_scanned_pages_in_pdf(blank_pdf, 20).expect("parse blank pdf");
        assert_eq!(blank_report.total_pages, 1);
        assert_eq!(blank_report.scanned_pages, vec![1]);
    }
}
