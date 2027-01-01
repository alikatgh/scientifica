// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Stable C-ABI JSON FFI Bridge for Swift (macOS/iOS XCFramework) & Kotlin (Android JNI).

use crate::biostats::{
    benjamini_hochberg_fdr, compute_roc_auc, contingency_2x2_exact, correlation_and_regression,
    dersimonian_laird, egger_bias_test, kaplan_meier_log_rank, mann_whitney_u,
    one_way_anova_tukey, paired_t_wilcoxon_bland_altman, welch_t_test, MetaStudy, SurvivalObs,
};
use crate::chemistry::formula_molar_mass;
use crate::citations::audit_bibtex;
use crate::genomics::dna_summary;
use crate::integrity::grim_test;
use crate::manuscript::{audit_double_blind, grimmer_test, statcheck_text};
use crate::omni::evaluate_omni_query;
use crate::pdf_pro::{
    audit_pdf_bytes, auto_toc_pdf, compute_pdf_stats, diff_page_text, diff_pdf_files,
    embed_pdf_outlines, export_annotations_xfdf, extract_pdf_pages_text, extract_pdf_references,
    extract_table_from_text_boxes, import_annotations_xfdf, inspect_acroform_fields, optimize_pdf,
    preflight_pdf, read_pdf_outlines, strip_pdf_metadata_double_blind, NormRect, PdfOutlineEntry,
    PdfProAnnotation, RawTextGlyphBox,
};
use crate::sci_files::inspect_scientific_bytes;
use std::ffi::{CStr, CString};
use std::os::raw::c_char;

fn to_c_string(s: String) -> *mut c_char {
    CString::new(s)
        .unwrap_or_else(|_| CString::new("{}").expect("static valid C string"))
        .into_raw()
}

/// Free any string returned by `scientifica_*` C-ABI functions.
///
/// # Safety
/// `ptr` must be null or a pointer returned by a `scientifica_*` function in this crate.
#[no_mangle]
pub unsafe extern "C" fn scientifica_free_string(ptr: *mut c_char) {
    if !ptr.is_null() {
        drop(CString::from_raw(ptr));
    }
}

/// Return the clean-room core version string. Caller must free with `scientifica_free_string`.
#[no_mangle]
pub extern "C" fn scientifica_core_version() -> *mut c_char {
    to_c_string(env!("CARGO_PKG_VERSION").to_string())
}

/// Evaluate a ⌘K / Ctrl+K scientific omni query and return JSON (`OmniAnswer` or `null`).
///
/// # Safety
/// `query_utf8` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_eval_omni_json(query_utf8: *const c_char) -> *mut c_char {
    if query_utf8.is_null() {
        return to_c_string("null".into());
    }
    let raw = CStr::from_ptr(query_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| {
        let ans = evaluate_omni_query(&raw);
        serde_json::to_string(&ans).unwrap_or_else(|_| "null".into())
    })
    .unwrap_or_else(|_| "null".into());
    to_c_string(json)
}

/// Compute Welch's two-sample t-test (with exact incomplete-beta p-value, Cohen's d, Hedges' g)
/// from JSON `{"a":[...],"b":[...]}`.
///
/// # Safety
/// `payload_utf8` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_welch_json(payload_utf8: *const c_char) -> *mut c_char {
    if payload_utf8.is_null() {
        return to_c_string("null".into());
    }
    #[derive(serde::Deserialize)]
    struct Req {
        a: Vec<f64>,
        b: Vec<f64>,
    }
    let raw = CStr::from_ptr(payload_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| {
        let parsed: Option<Req> = serde_json::from_str(&raw).ok();
        let res = parsed.and_then(|r| welch_t_test(&r.a, &r.b));
        serde_json::to_string(&res).unwrap_or_else(|_| "null".into())
    })
    .unwrap_or_else(|_| "null".into());
    to_c_string(json)
}

/// Compute DerSimonian-Laird random-effects meta-analysis from JSON array of `MetaStudy`.
///
/// # Safety
/// `studies_json` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_meta_json(studies_json: *const c_char) -> *mut c_char {
    if studies_json.is_null() {
        return to_c_string("null".into());
    }
    let raw = CStr::from_ptr(studies_json).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| {
        let Ok(studies) = serde_json::from_str::<Vec<MetaStudy>>(&raw) else {
            return r#"{"error":"invalid JSON array of MetaStudy"}"#.into();
        };
        let res = dersimonian_laird(&studies);
        serde_json::to_string(&res).unwrap_or_else(|_| "null".into())
    })
    .unwrap_or_else(|_| "null".into());
    to_c_string(json)
}

/// Compute molar mass & elemental composition JSON for a chemical formula.
///
/// # Safety
/// `formula_utf8` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_molar_mass_json(formula_utf8: *const c_char) -> *mut c_char {
    if formula_utf8.is_null() {
        return to_c_string("null".into());
    }
    let raw = CStr::from_ptr(formula_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| {
        let res = formula_molar_mass(&raw);
        serde_json::to_string(&res).unwrap_or_else(|_| "null".into())
    })
    .unwrap_or_else(|_| "null".into());
    to_c_string(json)
}

/// Compute DNA summary JSON (length, GC%, Wallace/Salt Tm, reverse complement, Frame 1 protein).
///
/// # Safety
/// `seq_utf8` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_dna_json(seq_utf8: *const c_char) -> *mut c_char {
    if seq_utf8.is_null() {
        return to_c_string("null".into());
    }
    let raw = CStr::from_ptr(seq_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| {
        let res = dna_summary(&raw);
        serde_json::to_string(&res).unwrap_or_else(|_| "null".into())
    })
    .unwrap_or_else(|_| "null".into());
    to_c_string(json)
}

/// Run GRIM mean granularity test and return JSON `{"pass":bool,"nearest":f64}`.
#[no_mangle]
pub extern "C" fn scientifica_grim_json(mean: f64, n: usize, decimals: u32) -> *mut c_char {
    let json = std::panic::catch_unwind(|| {
        let (pass, nearest) = grim_test(mean, n, decimals);
        serde_json::json!({ "pass": pass, "nearest": nearest }).to_string()
    })
    .unwrap_or_else(|_| r#"{"pass":false,"nearest":0.0}"#.into());
    to_c_string(json)
}

/// Compute Benjamini-Hochberg FDR adjusted q-values from a JSON array of p-values.
///
/// # Safety
/// `pvals_json` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_fdr_json(pvals_json: *const c_char) -> *mut c_char {
    if pvals_json.is_null() {
        return to_c_string("[]".into());
    }
    let raw = CStr::from_ptr(pvals_json).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| {
        let Ok(ps) = serde_json::from_str::<Vec<f64>>(&raw) else {
            return r#"{"error":"invalid JSON array of p-values"}"#.into();
        };
        serde_json::to_string(&benjamini_hochberg_fdr(&ps)).unwrap_or_else(|_| "[]".into())
    })
    .unwrap_or_else(|_| "[]".into());
    to_c_string(json)
}

/// Audit BibTeX content and return JSON array of issue strings.
///
/// # Safety
/// `bibtex_utf8` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_audit_bibtex_json(bibtex_utf8: *const c_char) -> *mut c_char {
    if bibtex_utf8.is_null() {
        return to_c_string("[]".into());
    }
    let raw = CStr::from_ptr(bibtex_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| {
        serde_json::to_string(&audit_bibtex(&raw)).unwrap_or_else(|_| "[]".into())
    })
    .unwrap_or_else(|_| "[]".into());
    to_c_string(json)
}

/// Run Nuijten-style statcheck statistical reporting consistency audit on manuscript text.
///
/// # Safety
/// `text_utf8` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_statcheck_json(text_utf8: *const c_char) -> *mut c_char {
    if text_utf8.is_null() {
        return to_c_string("[]".into());
    }
    let raw = CStr::from_ptr(text_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| {
        let findings = statcheck_text(&raw);
        serde_json::to_string(&findings).unwrap_or_else(|_| "[]".into())
    })
    .unwrap_or_else(|_| "[]".into());
    to_c_string(json)
}

/// Run GRIMMER variance/SD granularity test (Anaya 2016) and return JSON.
#[no_mangle]
pub extern "C" fn scientifica_grimmer_json(
    mean: f64,
    sd: f64,
    n: usize,
    mean_decimals: u32,
    sd_decimals: u32,
) -> *mut c_char {
    let json = std::panic::catch_unwind(|| {
        let res = grimmer_test(mean, sd, n, mean_decimals, sd_decimals, true);
        serde_json::to_string(&res).unwrap_or_else(|_| r#"{"passed":false}"#.into())
    })
    .unwrap_or_else(|_| r#"{"passed":false}"#.into());
    to_c_string(json)
}

/// Audit a manuscript for double-blind peer-review anonymization leaks and return JSON array.
///
/// # Safety
/// `text_utf8` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_blind_audit_json(text_utf8: *const c_char) -> *mut c_char {
    if text_utf8.is_null() {
        return to_c_string("[]".into());
    }
    let raw = CStr::from_ptr(text_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| {
        let leaks = audit_double_blind(&raw, &[]);
        serde_json::to_string(&leaks).unwrap_or_else(|_| "[]".into())
    })
    .unwrap_or_else(|_| "[]".into());
    to_c_string(json)
}

/// Diff two manuscript page text strings and return JSON (`PageTextDiffResult` with numeric edits).
///
/// # Safety
/// `payload_utf8` must be a valid NUL-terminated JSON string `{"v1":"...","v2":"...","page":1}`.
#[no_mangle]
pub unsafe extern "C" fn scientifica_diff_text_json(payload_utf8: *const c_char) -> *mut c_char {
    if payload_utf8.is_null() {
        return to_c_string("null".into());
    }
    #[derive(serde::Deserialize)]
    struct Req {
        v1: String,
        v2: String,
        #[serde(default = "default_page")]
        page: usize,
    }
    fn default_page() -> usize { 1 }
    let raw = CStr::from_ptr(payload_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| {
        let Ok(req) = serde_json::from_str::<Req>(&raw) else {
            return "null".into();
        };
        let res = diff_page_text(&req.v1, &req.v2, req.page);
        serde_json::to_string(&res).unwrap_or_else(|_| "null".into())
    })
    .unwrap_or_else(|_| "null".into());
    to_c_string(json)
}

/// Extract a scientific table (CSV/Markdown/LaTeX) from JSON `{"boxes":[...],"region":{x,y,w,h}}`.
///
/// # Safety
/// `payload_utf8` must be a valid NUL-terminated UTF-8 JSON C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_extract_table_json(payload_utf8: *const c_char) -> *mut c_char {
    if payload_utf8.is_null() {
        return to_c_string("null".into());
    }
    #[derive(serde::Deserialize)]
    struct Req {
        boxes: Vec<RawTextGlyphBox>,
        region: NormRect,
    }
    let raw = CStr::from_ptr(payload_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| {
        let Ok(req) = serde_json::from_str::<Req>(&raw) else {
            return "null".into();
        };
        let res = extract_table_from_text_boxes(&req.boxes, req.region);
        serde_json::to_string(&res).unwrap_or_else(|_| "null".into())
    })
    .unwrap_or_else(|_| "null".into());
    to_c_string(json)
}

/// Export a JSON array of `PdfProAnnotation` into Adobe Acrobat XFDF XML.
///
/// # Safety
/// `annots_json` and `file_name_utf8` must be valid NUL-terminated UTF-8 C strings.
#[no_mangle]
pub unsafe extern "C" fn scientifica_export_xfdf(
    annots_json: *const c_char,
    file_name_utf8: *const c_char,
) -> *mut c_char {
    if annots_json.is_null() {
        return to_c_string(String::new());
    }
    let raw = CStr::from_ptr(annots_json).to_string_lossy().into_owned();
    let fname = if file_name_utf8.is_null() {
        "document.pdf".to_string()
    } else {
        CStr::from_ptr(file_name_utf8).to_string_lossy().into_owned()
    };
    let xml = std::panic::catch_unwind(|| {
        let annots = serde_json::from_str::<Vec<PdfProAnnotation>>(&raw).unwrap_or_default();
        export_annotations_xfdf(&annots, &fname)
    })
    .unwrap_or_default();
    to_c_string(xml)
}

/// Import Adobe Acrobat / Zotero XFDF XML into JSON array of `PdfProAnnotation`.
///
/// # Safety
/// `xfdf_utf8` must be a valid NUL-terminated UTF-8 XML C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_import_xfdf_json(xfdf_utf8: *const c_char) -> *mut c_char {
    if xfdf_utf8.is_null() {
        return to_c_string("[]".into());
    }
    let raw = CStr::from_ptr(xfdf_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| {
        let annots = import_annotations_xfdf(&raw);
        serde_json::to_string(&annots).unwrap_or_else(|_| "[]".into())
    })
    .unwrap_or_else(|_| "[]".into());
    to_c_string(json)
}

/// Strip Info & XMP metadata from an input PDF file and write a double-blind sanitized PDF to `out_path_utf8`.
/// Returns JSON `{"ok":true,"bytes":N}` or `{"ok":false,"error":"..."}`.
///
/// # Safety
/// Both paths must be valid NUL-terminated UTF-8 C strings.
#[no_mangle]
pub unsafe extern "C" fn scientifica_pdf_blind_sanitize_file(
    in_path_utf8: *const c_char,
    out_path_utf8: *const c_char,
) -> *mut c_char {
    if in_path_utf8.is_null() || out_path_utf8.is_null() {
        return to_c_string(r#"{"ok":false,"error":"null path"}"#.into());
    }
    let in_p = CStr::from_ptr(in_path_utf8).to_string_lossy().into_owned();
    let out_p = CStr::from_ptr(out_path_utf8).to_string_lossy().into_owned();
    let res = std::panic::catch_unwind(|| match std::fs::read(&in_p) {
        Ok(bytes) => match strip_pdf_metadata_double_blind(&bytes) {
            Ok(out) => match std::fs::write(&out_p, &out) {
                Ok(()) => serde_json::json!({"ok": true, "bytes": out.len()}).to_string(),
                Err(e) => serde_json::json!({"ok": false, "error": e.to_string()}).to_string(),
            },
            Err(e) => serde_json::json!({"ok": false, "error": e}).to_string(),
        },
        Err(e) => serde_json::json!({"ok": false, "error": e.to_string()}).to_string(),
    })
    .unwrap_or_else(|_| r#"{"ok":false,"error":"panic"}"#.into());
    to_c_string(res)
}

/// Extract UTF-8 page-by-page text from a local PDF file and return JSON array `[{"page":1,"text":"..."}]`.
///
/// # Safety
/// `path_utf8` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_pdf_extract_text_json(path_utf8: *const c_char) -> *mut c_char {
    if path_utf8.is_null() {
        return to_c_string("[]".into());
    }
    let p = CStr::from_ptr(path_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| match std::fs::read(&p) {
        Ok(bytes) => match extract_pdf_pages_text(&bytes) {
            Ok(pages) => {
                let items: Vec<serde_json::Value> = pages
                    .into_iter()
                    .map(|(page, text)| serde_json::json!({ "page": page, "text": text }))
                    .collect();
                serde_json::to_string(&items).unwrap_or_else(|_| "[]".into())
            }
            Err(_) => "[]".into(),
        },
        Err(_) => "[]".into(),
    })
    .unwrap_or_else(|_| "[]".into());
    to_c_string(json)
}

/// Audit a compiled local PDF file directly (statcheck + double-blind text & metadata leaks) and return JSON `PdfAuditReport`.
///
/// # Safety
/// `path_utf8` must be a valid NUL-terminated UTF-8 C string; `deny_csv_utf8` may be null.
#[no_mangle]
pub unsafe extern "C" fn scientifica_pdf_audit_file_json(
    path_utf8: *const c_char,
    deny_csv_utf8: *const c_char,
) -> *mut c_char {
    if path_utf8.is_null() {
        return to_c_string("null".into());
    }
    let p = CStr::from_ptr(path_utf8).to_string_lossy().into_owned();
    let deny: Vec<String> = if deny_csv_utf8.is_null() {
        Vec::new()
    } else {
        CStr::from_ptr(deny_csv_utf8)
            .to_string_lossy()
            .split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect()
    };
    let json = std::panic::catch_unwind(|| match std::fs::read(&p) {
        Ok(bytes) => match audit_pdf_bytes(&bytes, &deny) {
            Ok(rep) => serde_json::to_string(&rep).unwrap_or_else(|_| "null".into()),
            Err(_) => "null".into(),
        },
        Err(_) => "null".into(),
    })
    .unwrap_or_else(|_| "null".into());
    to_c_string(json)
}

/// Diff two local PDF files directly page-by-page and return JSON array of `PageTextDiffResult`.
///
/// # Safety
/// Both paths must be valid NUL-terminated UTF-8 C strings.
#[no_mangle]
pub unsafe extern "C" fn scientifica_pdf_diff_files_json(
    v1_path_utf8: *const c_char,
    v2_path_utf8: *const c_char,
) -> *mut c_char {
    if v1_path_utf8.is_null() || v2_path_utf8.is_null() {
        return to_c_string("[]".into());
    }
    let p1 = CStr::from_ptr(v1_path_utf8).to_string_lossy().into_owned();
    let p2 = CStr::from_ptr(v2_path_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| match (std::fs::read(&p1), std::fs::read(&p2)) {
        (Ok(b1), Ok(b2)) => match diff_pdf_files(&b1, &b2) {
            Ok(diffs) => serde_json::to_string(&diffs).unwrap_or_else(|_| "[]".into()),
            Err(_) => "[]".into(),
        },
        _ => "[]".into(),
    })
    .unwrap_or_else(|_| "[]".into());
    to_c_string(json)
}

/// Run Journal Submission PDF Preflight (`ieee`, `nih`, `nature`, `blind`, `general`) on a local PDF file.
///
/// # Safety
/// Both pointers must be valid NUL-terminated UTF-8 C strings (`profile_utf8` may be null -> `"general"`).
#[no_mangle]
pub unsafe extern "C" fn scientifica_pdf_preflight_file_json(
    path_utf8: *const c_char,
    profile_utf8: *const c_char,
) -> *mut c_char {
    if path_utf8.is_null() {
        return to_c_string("null".into());
    }
    let p = CStr::from_ptr(path_utf8).to_string_lossy().into_owned();
    let prof = if profile_utf8.is_null() {
        "general".to_string()
    } else {
        CStr::from_ptr(profile_utf8).to_string_lossy().into_owned()
    };
    let json = std::panic::catch_unwind(|| match std::fs::read(&p) {
        Ok(bytes) => match preflight_pdf(&bytes, &prof) {
            Ok(rep) => serde_json::to_string(&rep).unwrap_or_else(|_| "null".into()),
            Err(_) => "null".into(),
        },
        Err(_) => "null".into(),
    })
    .unwrap_or_else(|_| "null".into());
    to_c_string(json)
}

/// Optimize & Flate-compress a local PDF file, writing output to `out_path_utf8` and returning JSON `PdfOptimizeSummary`.
///
/// # Safety
/// Both paths must be valid NUL-terminated UTF-8 C strings.
#[no_mangle]
pub unsafe extern "C" fn scientifica_pdf_optimize_file_json(
    in_path_utf8: *const c_char,
    out_path_utf8: *const c_char,
    strip_metadata: bool,
) -> *mut c_char {
    if in_path_utf8.is_null() || out_path_utf8.is_null() {
        return to_c_string("null".into());
    }
    let in_p = CStr::from_ptr(in_path_utf8).to_string_lossy().into_owned();
    let out_p = CStr::from_ptr(out_path_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| match std::fs::read(&in_p) {
        Ok(bytes) => match optimize_pdf(&bytes, strip_metadata) {
            Ok((out, summary)) => match std::fs::write(&out_p, &out) {
                Ok(()) => serde_json::to_string(&summary).unwrap_or_else(|_| "null".into()),
                Err(_) => "null".into(),
            },
            Err(_) => "null".into(),
        },
        Err(_) => "null".into(),
    })
    .unwrap_or_else(|_| "null".into());
    to_c_string(json)
}

/// Inspect embedded AcroForm fields or PDF `/Outlines` bookmarks on a local PDF file.
///
/// # Safety
/// `path_utf8` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_pdf_forms_and_outlines_json(
    path_utf8: *const c_char,
) -> *mut c_char {
    if path_utf8.is_null() {
        return to_c_string(r#"{"forms":[],"outlines":[]}"#.into());
    }
    let p = CStr::from_ptr(path_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| match std::fs::read(&p) {
        Ok(bytes) => {
            let forms = inspect_acroform_fields(&bytes).unwrap_or_default();
            let outlines = read_pdf_outlines(&bytes).unwrap_or_default();
            serde_json::json!({ "forms": forms, "outlines": outlines }).to_string()
        }
        Err(_) => r#"{"forms":[],"outlines":[]}"#.into(),
    })
    .unwrap_or_else(|_| r#"{"forms":[],"outlines":[]}"#.into());
    to_c_string(json)
}

/// Embed JSON array of `PdfOutlineEntry` (`[{"title":"...","page":1}]`) into a PDF's `/Outlines` TOC.
///
/// # Safety
/// All pointers must be valid NUL-terminated UTF-8 C strings.
#[no_mangle]
pub unsafe extern "C" fn scientifica_pdf_embed_outlines_file(
    in_path_utf8: *const c_char,
    out_path_utf8: *const c_char,
    outlines_json: *const c_char,
) -> *mut c_char {
    if in_path_utf8.is_null() || out_path_utf8.is_null() || outlines_json.is_null() {
        return to_c_string(r#"{"ok":false,"error":"null argument"}"#.into());
    }
    let in_p = CStr::from_ptr(in_path_utf8).to_string_lossy().into_owned();
    let out_p = CStr::from_ptr(out_path_utf8).to_string_lossy().into_owned();
    let raw = CStr::from_ptr(outlines_json).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| {
        let entries: Vec<PdfOutlineEntry> = serde_json::from_str(&raw).unwrap_or_default();
        match std::fs::read(&in_p) {
            Ok(bytes) => match embed_pdf_outlines(&bytes, &entries) {
                Ok(out) => match std::fs::write(&out_p, &out) {
                    Ok(()) => serde_json::json!({"ok": true, "count": entries.len(), "bytes": out.len()}).to_string(),
                    Err(e) => serde_json::json!({"ok": false, "error": e.to_string()}).to_string(),
                },
                Err(e) => serde_json::json!({"ok": false, "error": e}).to_string(),
            },
            Err(e) => serde_json::json!({"ok": false, "error": e.to_string()}).to_string(),
        }
    })
    .unwrap_or_else(|_| r#"{"ok":false,"error":"panic"}"#.into());
    to_c_string(json)
}

/// Auto-detect scholarly section headings and embed clickable `/Outlines` into a PDF file.
///
/// # Safety
/// Both paths must be valid NUL-terminated UTF-8 C strings.
#[no_mangle]
pub unsafe extern "C" fn scientifica_pdf_auto_toc_file(
    in_path_utf8: *const c_char,
    out_path_utf8: *const c_char,
) -> *mut c_char {
    if in_path_utf8.is_null() || out_path_utf8.is_null() {
        return to_c_string(r#"{"ok":false,"error":"null argument"}"#.into());
    }
    let in_p = CStr::from_ptr(in_path_utf8).to_string_lossy().into_owned();
    let out_p = CStr::from_ptr(out_path_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| match std::fs::read(&in_p) {
        Ok(bytes) => match auto_toc_pdf(&bytes) {
            Ok((out, headings)) => match std::fs::write(&out_p, &out) {
                Ok(()) => serde_json::json!({ "ok": true, "headings": headings, "bytes": out.len() }).to_string(),
                Err(e) => serde_json::json!({ "ok": false, "error": e.to_string() }).to_string(),
            },
            Err(e) => serde_json::json!({ "ok": false, "error": e }).to_string(),
        },
        Err(e) => serde_json::json!({ "ok": false, "error": e.to_string() }).to_string(),
    })
    .unwrap_or_else(|_| r#"{"ok":false,"error":"panic"}"#.into());
    to_c_string(json)
}

/// Compute ROC-AUC + Hanley-McNeil 95% CI + optimal Youden's J threshold from JSON `[[score, true], ...]`.
///
/// # Safety
/// `pairs_json` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_biostats_roc_json(pairs_json: *const c_char) -> *mut c_char {
    if pairs_json.is_null() {
        return to_c_string("null".into());
    }
    let raw = CStr::from_ptr(pairs_json).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| {
        let pairs: Vec<(f64, bool)> = serde_json::from_str(&raw).unwrap_or_default();
        match compute_roc_auc(&pairs) {
            Some(r) => serde_json::to_string(&r).unwrap_or_else(|_| "null".into()),
            None => "null".into(),
        }
    })
    .unwrap_or_else(|_| "null".into());
    to_c_string(json)
}

/// Compute Kaplan-Meier survival curves + Mantel-Cox Log-Rank test from JSON array of `SurvivalObs`.
///
/// # Safety
/// `obs_json` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_biostats_km_json(obs_json: *const c_char) -> *mut c_char {
    if obs_json.is_null() {
        return to_c_string("null".into());
    }
    let raw = CStr::from_ptr(obs_json).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| {
        let obs: Vec<SurvivalObs> = serde_json::from_str(&raw).unwrap_or_default();
        match kaplan_meier_log_rank(&obs) {
            Some(r) => serde_json::to_string(&r).unwrap_or_else(|_| "null".into()),
            None => "null".into(),
        }
    })
    .unwrap_or_else(|_| "null".into());
    to_c_string(json)
}

/// Compute Egger's regression test for funnel plot asymmetry from JSON array of `MetaStudy`.
///
/// # Safety
/// `studies_json` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_biostats_egger_json(studies_json: *const c_char) -> *mut c_char {
    if studies_json.is_null() {
        return to_c_string("null".into());
    }
    let raw = CStr::from_ptr(studies_json).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| {
        let studies: Vec<MetaStudy> = serde_json::from_str(&raw).unwrap_or_default();
        serde_json::to_string(&egger_bias_test(&studies)).unwrap_or_else(|_| "null".into())
    })
    .unwrap_or_else(|_| "null".into());
    to_c_string(json)
}

/// Compute tie-corrected Mann-Whitney U test from JSON `{"a":[...],"b":[...]}`.
///
/// # Safety
/// `payload_utf8` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_biostats_mann_whitney_json(
    payload_utf8: *const c_char,
) -> *mut c_char {
    if payload_utf8.is_null() {
        return to_c_string("null".into());
    }
    #[derive(serde::Deserialize)]
    struct Req {
        a: Vec<f64>,
        b: Vec<f64>,
    }
    let raw = CStr::from_ptr(payload_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| {
        let parsed: Option<Req> = serde_json::from_str(&raw).ok();
        let res = parsed.and_then(|r| mann_whitney_u(&r.a, &r.b));
        serde_json::to_string(&res).unwrap_or_else(|_| "null".into())
    })
    .unwrap_or_else(|_| "null".into());
    to_c_string(json)
}

/// Compute Pearson r, Spearman rho, and OLS Linear Regression (with 95% slope CI) from JSON `{"x":[...],"y":[...]}`.
///
/// # Safety
/// `payload_utf8` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_biostats_regression_json(
    payload_utf8: *const c_char,
) -> *mut c_char {
    if payload_utf8.is_null() {
        return to_c_string("null".into());
    }
    #[derive(serde::Deserialize)]
    struct Req {
        x: Vec<f64>,
        y: Vec<f64>,
    }
    let raw = CStr::from_ptr(payload_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| {
        let parsed: Option<Req> = serde_json::from_str(&raw).ok();
        let res = parsed.and_then(|r| correlation_and_regression(&r.x, &r.y));
        serde_json::to_string(&res).unwrap_or_else(|_| "null".into())
    })
    .unwrap_or_else(|_| "null".into());
    to_c_string(json)
}

/// Compute One-Way ANOVA with Tukey-Kramer pairwise q & Holm post-hoc p from JSON `[["GroupA",[...]], ...]`.
///
/// # Safety
/// `groups_json` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_biostats_anova_json(groups_json: *const c_char) -> *mut c_char {
    if groups_json.is_null() {
        return to_c_string("null".into());
    }
    let raw = CStr::from_ptr(groups_json).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| {
        let groups: Vec<(String, Vec<f64>)> = serde_json::from_str(&raw).unwrap_or_default();
        serde_json::to_string(&one_way_anova_tukey(&groups)).unwrap_or_else(|_| "null".into())
    })
    .unwrap_or_else(|_| "null".into());
    to_c_string(json)
}

/// Extract structured bibliography references (DOIs, arXiv IDs, years, titles) from a local PDF file.
///
/// # Safety
/// `path_utf8` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_pdf_refs_json(path_utf8: *const c_char) -> *mut c_char {
    if path_utf8.is_null() {
        return to_c_string("[]".into());
    }
    let p = CStr::from_ptr(path_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| match std::fs::read(&p) {
        Ok(bytes) => match extract_pdf_references(&bytes) {
            Ok(refs) => serde_json::to_string(&refs).unwrap_or_else(|_| "[]".into()),
            Err(_) => "[]".into(),
        },
        Err(_) => "[]".into(),
    })
    .unwrap_or_else(|_| "[]".into());
    to_c_string(json)
}

/// Compute offline PDF document stats (pages, words, reading minutes, headings, figures, tables, refs).
///
/// # Safety
/// `path_utf8` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_pdf_stats_json(path_utf8: *const c_char) -> *mut c_char {
    if path_utf8.is_null() {
        return to_c_string("null".into());
    }
    let p = CStr::from_ptr(path_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| match std::fs::read(&p) {
        Ok(bytes) => match compute_pdf_stats(&bytes) {
            Ok(st) => serde_json::to_string(&st).unwrap_or_else(|_| "null".into()),
            Err(_) => "null".into(),
        },
        Err(_) => "null".into(),
    })
    .unwrap_or_else(|_| "null".into());
    to_c_string(json)
}

/// Compute exact 2x2 Fisher's Exact test, Pearson/Yates Chi2, Woolf OR 95% CI, and Katz RR 95% CI.
#[no_mangle]
pub extern "C" fn scientifica_biostats_contingency_json(
    a: u64,
    b: u64,
    c: u64,
    d: u64,
) -> *mut c_char {
    let json = std::panic::catch_unwind(|| {
        serde_json::to_string(&contingency_2x2_exact(a, b, c, d)).unwrap_or_else(|_| "null".into())
    })
    .unwrap_or_else(|_| "null".into());
    to_c_string(json)
}

/// Compute Paired Student's t-test, tie-corrected Wilcoxon signed-rank & Bland-Altman LoA from JSON `{"pre":[...],"post":[...]}`.
///
/// # Safety
/// `payload_utf8` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_biostats_paired_json(
    payload_utf8: *const c_char,
) -> *mut c_char {
    if payload_utf8.is_null() {
        return to_c_string("null".into());
    }
    #[derive(serde::Deserialize)]
    struct Req {
        pre: Vec<f64>,
        post: Vec<f64>,
    }
    let raw = CStr::from_ptr(payload_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| {
        let parsed: Option<Req> = serde_json::from_str(&raw).ok();
        let res = parsed.and_then(|r| paired_t_wilcoxon_bland_altman(&r.pre, &r.post));
        serde_json::to_string(&res).unwrap_or_else(|_| "null".into())
    })
    .unwrap_or_else(|_| "null".into());
    to_c_string(json)
}

/// Inspect any scientific file on disk (.pdf, .csv, .tsv, .ipynb, .fasta, .fastq, .pdb, .cif,
/// .sdf, .mol, .tex, .qmd, .typ, .bib, .ris, .xfdf) and return `ScientificFileReport` JSON.
///
/// # Safety
/// `path_utf8` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_inspect_file_path_json(path_utf8: *const c_char) -> *mut c_char {
    if path_utf8.is_null() {
        return to_c_string(r#"{"error":"null path"}"#.into());
    }
    let path_str = CStr::from_ptr(path_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| match std::fs::read(&path_str) {
        Ok(bytes) => {
            let fname = std::path::Path::new(&path_str)
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or(&path_str);
            let report = inspect_scientific_bytes(fname, &bytes);
            serde_json::to_string(&report).unwrap_or_else(|_| "null".into())
        }
        Err(e) => serde_json::json!({ "error": e.to_string() }).to_string(),
    })
    .unwrap_or_else(|_| r#"{"error":"panic during file inspection"}"#.into());
    to_c_string(json)
}

/// Safely import a Zotero `zotero.sqlite` database (read-only snapshot) and return `ZoteroImportReport` JSON.
///
/// # Safety
/// `zotero_sqlite_path_utf8` must be a valid NUL-terminated UTF-8 C string.
#[no_mangle]
pub unsafe extern "C" fn scientifica_import_zotero_sqlite_json(
    zotero_sqlite_path_utf8: *const c_char,
) -> *mut c_char {
    if zotero_sqlite_path_utf8.is_null() {
        return to_c_string(r#"{"error":"null path"}"#.into());
    }
    let path_str = CStr::from_ptr(zotero_sqlite_path_utf8)
        .to_string_lossy()
        .into_owned();
    let json = std::panic::catch_unwind(|| {
        match crate::legacy_parity::import_zotero_sqlite(std::path::Path::new(&path_str)) {
            Ok(report) => serde_json::to_string(&report).unwrap_or_else(|_| "null".into()),
            Err(e) => serde_json::json!({ "error": e }).to_string(),
        }
    })
    .unwrap_or_else(|_| r#"{"error":"panic during Zotero SQLite import"}"#.into());
    to_c_string(json)
}

/// Verify whether extracted first-page PDF text matches an expected DOI/title (`matched` | `mismatch` | `needs_review`).
///
/// # Safety
/// `payload_utf8` must be a valid JSON C string `{"text":"...","doi":"...","title":"..."}`.
#[no_mangle]
pub unsafe extern "C" fn scientifica_verify_pdf_identity_json(
    payload_utf8: *const c_char,
) -> *mut c_char {
    if payload_utf8.is_null() {
        return to_c_string(r#"{"verdict":"needs_review"}"#.into());
    }
    #[derive(serde::Deserialize)]
    struct Req {
        text: String,
        doi: Option<String>,
        title: String,
    }
    let raw = CStr::from_ptr(payload_utf8).to_string_lossy().into_owned();
    let json = std::panic::catch_unwind(|| match serde_json::from_str::<Req>(&raw) {
        Ok(r) => {
            let verdict =
                crate::legacy_parity::verify_pdf_identity(&r.text, r.doi.as_deref(), &r.title);
            serde_json::json!({ "verdict": verdict }).to_string()
        }
        Err(e) => serde_json::json!({ "error": e.to_string() }).to_string(),
    })
    .unwrap_or_else(|_| r#"{"verdict":"needs_review"}"#.into());
    to_c_string(json)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn c_abi_bridge_round_trips_cleanly() {
        unsafe {
            let ver_ptr = scientifica_core_version();
            assert_eq!(CStr::from_ptr(ver_ptr).to_str().unwrap(), env!("CARGO_PKG_VERSION"));
            scientifica_free_string(ver_ptr);

            let q = CString::new("532 nm to eV").unwrap();
            let ans_ptr = scientifica_eval_omni_json(q.as_ptr());
            let ans_str = CStr::from_ptr(ans_ptr).to_str().unwrap().to_string();
            scientifica_free_string(ans_ptr);
            assert!(ans_str.contains("2.3305"));

            let wq = CString::new(r#"{"a":[12.0,13.0,14.0],"b":[9.0,10.0,11.0]}"#).unwrap();
            let w_ptr = scientifica_welch_json(wq.as_ptr());
            let w_str = CStr::from_ptr(w_ptr).to_str().unwrap().to_string();
            scientifica_free_string(w_ptr);
            assert!(w_str.contains("cohens_d"));
        }
    }
}
