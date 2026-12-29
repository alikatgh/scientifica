// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Stable C-ABI JSON FFI Bridge for Swift (macOS/iOS XCFramework) & Kotlin (Android JNI).

use crate::biostats::{dersimonian_laird, welch_t_test, MetaStudy};
use crate::omni::evaluate_omni_query;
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
    let q = CStr::from_ptr(query_utf8).to_string_lossy();
    let ans = evaluate_omni_query(&q);
    to_c_string(serde_json::to_string(&ans).unwrap_or_else(|_| "null".into()))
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
    let raw = CStr::from_ptr(payload_utf8).to_string_lossy();
    let parsed: Option<Req> = serde_json::from_str(&raw).ok();
    let res = parsed.and_then(|r| welch_t_test(&r.a, &r.b));
    to_c_string(serde_json::to_string(&res).unwrap_or_else(|_| "null".into()))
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
    let raw = CStr::from_ptr(studies_json).to_string_lossy();
    let studies: Vec<MetaStudy> = serde_json::from_str(&raw).unwrap_or_default();
    let res = dersimonian_laird(&studies);
    to_c_string(serde_json::to_string(&res).unwrap_or_else(|_| "null".into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn c_abi_bridge_round_trips_cleanly() {
        unsafe {
            let ver_ptr = scientifica_core_version();
            assert_eq!(CStr::from_ptr(ver_ptr).to_str().unwrap(), "2.5.0");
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
