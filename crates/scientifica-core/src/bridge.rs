// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-Room Localhost Citation & Computation Bridge (127.0.0.1 only)
// Powers Jupyter, Quarto, RStudio, Pandoc, Typst, Neovim & VS Code live integration without external dependencies.

use crate::citations::{
    export_bibtex, export_csl_json, export_ris, format_citation, CitationStyle, Publication,
};
use crate::manuscript::{audit_double_blind, statcheck_text};
use crate::omni::evaluate_omni_query;
use crate::storage::ScientificaStore;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::time::Duration;

pub const DEFAULT_BRIDGE_PORT: u16 = 23119;
const MAX_REQUEST_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone)]
pub struct BridgeRequest {
    pub method: String,
    pub path: String,
    pub query: HashMap<String, String>,
    pub body: String,
}

#[derive(Debug, Clone)]
pub struct BridgeResponse {
    pub status: u16,
    pub status_text: &'static str,
    pub content_type: &'static str,
    pub body: String,
}

impl BridgeResponse {
    pub fn ok_json(body: String) -> Self {
        Self {
            status: 200,
            status_text: "OK",
            content_type: "application/json; charset=utf-8",
            body,
        }
    }

    pub fn ok_text(content_type: &'static str, body: String) -> Self {
        Self {
            status: 200,
            status_text: "OK",
            content_type,
            body,
        }
    }

    pub fn err_json(status: u16, status_text: &'static str, msg: &str) -> Self {
        Self {
            status,
            status_text,
            content_type: "application/json; charset=utf-8",
            body: serde_json::json!({ "error": msg }).to_string(),
        }
    }

    pub fn to_http_bytes(&self) -> Vec<u8> {
        let header = format!(
            "HTTP/1.1 {} {}\r\n\
             Content-Type: {}\r\n\
             Content-Length: {}\r\n\
             X-Content-Type-Options: nosniff\r\n\
             Cache-Control: no-store\r\n\
             Connection: close\r\n\r\n",
            self.status,
            self.status_text,
            self.content_type,
            self.body.len()
        );
        let mut out = header.into_bytes();
        out.extend_from_slice(self.body.as_bytes());
        out
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BridgeSearchItem {
    pub id: String,
    pub citekey: String,
    pub title: String,
    pub authors: Vec<String>,
    pub year: i32,
    pub venue: String,
    pub doi: String,
    pub arxiv_id: String,
    pub latex: String,
    pub quarto: String,
    pub typst: String,
    pub apa7: String,
    pub ieee: String,
}

fn pub_to_bridge_item(p: &Publication) -> BridgeSearchItem {
    let key = if p.citekey.trim().is_empty() {
        p.id.clone()
    } else {
        p.citekey.trim().to_string()
    };
    BridgeSearchItem {
        id: p.id.clone(),
        citekey: key.clone(),
        title: p.title.clone(),
        authors: p.authors.clone(),
        year: p.year,
        venue: p.venue.clone(),
        doi: p.doi.clone(),
        arxiv_id: p.arxiv_id.clone(),
        latex: format!("\\cite{{{}}}", key),
        quarto: format!("[@{}]", key),
        typst: format!("@{}", key),
        apa7: format_citation(p, &CitationStyle::Apa7),
        ieee: format_citation(p, &CitationStyle::Ieee),
    }
}

pub fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0usize;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or("");
                if let Ok(v) = u8::from_str_radix(hex, 16) {
                    out.push(v);
                    i += 3;
                } else {
                    out.push(bytes[i]);
                    i += 1;
                }
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub fn parse_http_request(raw: &[u8]) -> Option<BridgeRequest> {
    let split_pos = raw.windows(4).position(|w| w == b"\r\n\r\n");
    let (head_bytes, body_bytes) = match split_pos {
        Some(pos) => (&raw[..pos], &raw[pos + 4..]),
        None => (raw, &[][..]),
    };
    let head = std::str::from_utf8(head_bytes).ok()?;
    let first_line = head.lines().next()?;
    let mut parts = first_line.split_whitespace();
    let method = parts.next()?.to_uppercase();
    let target = parts.next()?;
    let (path_raw, qs) = match target.split_once('?') {
        Some((p, q)) => (p, Some(q)),
        None => (target, None),
    };
    let mut query = HashMap::new();
    if let Some(q) = qs {
        for kv in q.split('&') {
            if kv.is_empty() {
                continue;
            }
            let (k, v) = kv.split_once('=').unwrap_or((kv, ""));
            query.insert(percent_decode(k), percent_decode(v));
        }
    }
    Some(BridgeRequest {
        method,
        path: percent_decode(path_raw),
        query,
        body: String::from_utf8_lossy(body_bytes).into_owned(),
    })
}

fn parse_style(raw: Option<&str>) -> CitationStyle {
    match raw.unwrap_or("apa7").to_lowercase().as_str() {
        "ieee" => CitationStyle::Ieee,
        "nature" => CitationStyle::Nature,
        "chicago" | "chicago-author-date" => CitationStyle::ChicagoAuthorDate,
        "chicago-notes" => CitationStyle::ChicagoNotes,
        "mla" | "mla9" => CitationStyle::Mla9,
        "vancouver" => CitationStyle::Vancouver,
        "harvard" => CitationStyle::Harvard,
        _ => CitationStyle::Apa7,
    }
}

/// Pure, in-memory HTTP router for the local Scientifica Citation & Computation Bridge.
pub fn handle_bridge_request(
    store: &ScientificaStore,
    req: &BridgeRequest,
    watch_bib: Option<&PathBuf>,
) -> BridgeResponse {
    if req.method == "OPTIONS" {
        return BridgeResponse {
            status: 204,
            status_text: "No Content",
            content_type: "text/plain; charset=utf-8",
            body: String::new(),
        };
    }

    match (req.method.as_str(), req.path.as_str()) {
        ("GET", "/health") | ("GET", "/") => {
            let count = store.list_publications().map(|v| v.len()).unwrap_or(0);
            BridgeResponse::ok_json(
                serde_json::json!({
                    "status": "ok",
                    "service": "scientifica-citation-bridge",
                    "version": crate::ENGINE_VERSION,
                    "publications": count,
                    "endpoints": [
                        "GET /health",
                        "GET /api/search?q=<query>&limit=20",
                        "GET /api/library.bib",
                        "GET /api/library.ris",
                        "GET /api/library.json",
                        "GET /api/cite/<id_or_citekey>?style=apa7",
                        "POST /api/eval",
                        "POST /api/audit"
                    ]
                })
                .to_string(),
            )
        }
        ("GET", "/api/search") => {
            let q = req.query.get("q").map(String::as_str).unwrap_or("").trim();
            let limit: usize = req
                .query
                .get("limit")
                .and_then(|s| s.parse::<usize>().ok())
                .unwrap_or(20)
                .clamp(1, 200);
            let pubs = if q.is_empty() {
                store.list_publications().unwrap_or_default()
            } else {
                let mut hits = store.search_publications(q).unwrap_or_default();
                if hits.is_empty() {
                    let ql = q.to_lowercase();
                    hits = store
                        .list_publications()
                        .unwrap_or_default()
                        .into_iter()
                        .filter(|p| {
                            p.title.to_lowercase().contains(&ql)
                                || p.citekey.to_lowercase().contains(&ql)
                                || p.authors.iter().any(|a| a.to_lowercase().contains(&ql))
                                || p.doi.to_lowercase().contains(&ql)
                        })
                        .collect();
                }
                hits
            };
            let items: Vec<BridgeSearchItem> =
                pubs.iter().take(limit).map(pub_to_bridge_item).collect();
            BridgeResponse::ok_json(
                serde_json::json!({ "query": q, "count": items.len(), "items": items }).to_string(),
            )
        }
        ("GET", "/api/library.bib") => {
            let pubs = store.list_publications().unwrap_or_default();
            let bib = export_bibtex(&pubs);
            if let Some(p) = watch_bib {
                let _ = crate::integrity::write_file_atomic(p, bib.as_bytes());
            }
            BridgeResponse::ok_text("application/x-bibtex; charset=utf-8", bib)
        }
        ("GET", "/api/library.ris") => {
            let pubs = store.list_publications().unwrap_or_default();
            BridgeResponse::ok_text("application/x-research-info-systems; charset=utf-8", export_ris(&pubs))
        }
        ("GET", "/api/library.json") => {
            let pubs = store.list_publications().unwrap_or_default();
            BridgeResponse::ok_text("application/vnd.citationstyles.csl+json; charset=utf-8", export_csl_json(&pubs))
        }
        ("GET", path) if path.starts_with("/api/cite/") => {
            let target = path.trim_start_matches("/api/cite/").trim();
            if target.is_empty() {
                return BridgeResponse::err_json(400, "Bad Request", "Missing publication id or citekey.");
            }
            let style = parse_style(req.query.get("style").map(String::as_str));
            let pubs = store.list_publications().unwrap_or_default();
            let found = pubs
                .iter()
                .find(|p| p.id == target || p.citekey.eq_ignore_ascii_case(target));
            match found {
                Some(p) => {
                    let item = pub_to_bridge_item(p);
                    BridgeResponse::ok_json(
                        serde_json::json!({
                            "id": item.id,
                            "citekey": item.citekey,
                            "style": style.label(),
                            "formatted": format_citation(p, &style),
                            "latex": item.latex,
                            "quarto": item.quarto,
                            "typst": item.typst,
                            "bibtex": export_bibtex(std::slice::from_ref(p)),
                        })
                        .to_string(),
                    )
                }
                None => BridgeResponse::err_json(404, "Not Found", "Publication not found."),
            }
        }
        ("POST", "/api/eval") => {
            let query = if let Ok(v) = serde_json::from_str::<serde_json::Value>(&req.body) {
                v.get("query")
                    .and_then(|q| q.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string()
            } else {
                req.body.trim().to_string()
            };
            if query.is_empty() {
                return BridgeResponse::err_json(400, "Bad Request", "Provide {\"query\": \"...\"}.");
            }
            match evaluate_omni_query(&query) {
                Some(ans) => BridgeResponse::ok_json(
                    serde_json::to_string(&ans).unwrap_or_else(|_| "{}".into()),
                ),
                None => BridgeResponse::err_json(404, "Not Found", "No offline evaluator matched query."),
            }
        }
        ("POST", "/api/audit") => {
            let (text, deny): (String, Vec<String>) =
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&req.body) {
                    let t = v
                        .get("text")
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .to_string();
                    let d = v
                        .get("deny")
                        .and_then(|x| x.as_array())
                        .map(|arr| {
                            arr.iter()
                                .filter_map(|e| e.as_str().map(String::from))
                                .collect()
                        })
                        .unwrap_or_default();
                    (t, d)
                } else {
                    (req.body.clone(), Vec::new())
                };
            let stats = statcheck_text(&text);
            let leaks = audit_double_blind(&text, &deny);
            BridgeResponse::ok_json(
                serde_json::json!({
                    "statcheck": stats,
                    "double_blind_leaks": leaks,
                })
                .to_string(),
            )
        }
        _ => BridgeResponse::err_json(404, "Not Found", "Unknown bridge route."),
    }
}

fn read_http_stream(stream: &mut TcpStream) -> Option<Vec<u8>> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let mut buf = Vec::with_capacity(4096);
    let mut tmp = [0u8; 4096];
    let mut content_length: Option<usize> = None;
    let mut header_end: Option<usize> = None;

    while buf.len() < MAX_REQUEST_BYTES {
        match stream.read(&mut tmp) {
            Ok(0) => break,
            Ok(n) => {
                buf.extend_from_slice(&tmp[..n]);
                if header_end.is_none() {
                    if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                        header_end = Some(pos + 4);
                        if let Ok(h) = std::str::from_utf8(&buf[..pos]) {
                            for line in h.lines() {
                                if let Some((k, v)) = line.split_once(':') {
                                    if k.trim().eq_ignore_ascii_case("content-length") {
                                        content_length = v.trim().parse::<usize>().ok();
                                    }
                                }
                            }
                        }
                    }
                }
                if let Some(hend) = header_end {
                    let expected = hend.saturating_add(content_length.unwrap_or(0));
                    if buf.len() >= expected {
                        break;
                    }
                }
            }
            Err(_) => break,
        }
    }
    if buf.is_empty() {
        None
    } else {
        Some(buf)
    }
}

/// Starts the localhost-only HTTP Citation & Computation Bridge (`127.0.0.1:<port>`).
pub fn run_localhost_bridge(
    db_path: &PathBuf,
    port: u16,
    watch_bib: Option<PathBuf>,
) -> Result<(), String> {
    let addr = format!("127.0.0.1:{}", port);
    let listener = TcpListener::bind(&addr).map_err(|e| format!("Failed to bind {}: {}", addr, e))?;

    if let Some(ref bib_path) = watch_bib {
        if let Ok(store) = ScientificaStore::open_file(db_path) {
            let _ = store.seed_if_empty();
            let bib = export_bibtex(&store.list_publications().unwrap_or_default());
            let _ = crate::integrity::write_file_atomic(bib_path, bib.as_bytes());
        }
    }

    println!(
        "Scientifica Local Citation Bridge {} listening on http://{}",
        crate::ENGINE_VERSION,
        addr
    );
    println!("  SQLite WAL: {}", db_path.display());
    if let Some(ref b) = watch_bib {
        println!("  Live .bib : {}", b.display());
    }
    println!("  Endpoints : /health, /api/search?q=..., /api/library.bib, /api/library.json, /api/cite/<key>, POST /api/eval, POST /api/audit");

    for incoming in listener.incoming() {
        let Ok(mut stream) = incoming else { continue };
        let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let Some(raw) = read_http_stream(&mut stream) else { return };
            let resp = match parse_http_request(&raw) {
                Some(req) => match ScientificaStore::open_file(db_path) {
                    Ok(store) => {
                        let _ = store.seed_if_empty();
                        handle_bridge_request(&store, &req, watch_bib.as_ref())
                    }
                    Err(e) => BridgeResponse::err_json(500, "Internal Server Error", &e.to_string()),
                },
                None => BridgeResponse::err_json(400, "Bad Request", "Malformed HTTP/1.1 request."),
            };
            let _ = stream.write_all(&resp.to_http_bytes());
            let _ = stream.flush();
        }));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn localhost_bridge_routes_search_bibtex_csl_eval_and_audit() {
        let store = ScientificaStore::open_in_memory().unwrap();
        store.seed_if_empty().unwrap();

        let health = handle_bridge_request(
            &store,
            &parse_http_request(b"GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").unwrap(),
            None,
        );
        assert_eq!(health.status, 200);
        assert!(health.body.contains("scientifica-citation-bridge"));

        let search = handle_bridge_request(
            &store,
            &parse_http_request(b"GET /api/search?q=AlphaFold&limit=5 HTTP/1.1\r\n\r\n").unwrap(),
            None,
        );
        assert_eq!(search.status, 200);
        assert!(search.body.contains("AlphaFold"));
        assert!(search.body.contains("[@"));
        assert!(search.body.contains("\\cite{"));

        let bib = handle_bridge_request(
            &store,
            &parse_http_request(b"GET /api/library.bib HTTP/1.1\r\n\r\n").unwrap(),
            None,
        );
        assert_eq!(bib.status, 200);
        assert!(bib.body.contains("@article{"));

        let csl = handle_bridge_request(
            &store,
            &parse_http_request(b"GET /api/library.json HTTP/1.1\r\n\r\n").unwrap(),
            None,
        );
        assert_eq!(csl.status, 200);
        assert!(csl.body.contains("article-journal"));

        let eval = handle_bridge_request(
            &store,
            &parse_http_request(
                b"POST /api/eval HTTP/1.1\r\nContent-Type: application/json\r\n\r\n{\"query\":\"532 nm to eV\"}",
            )
            .unwrap(),
            None,
        );
        assert_eq!(eval.status, 200);
        assert!(eval.body.contains("2.3305"));

        let audit = handle_bridge_request(
            &store,
            &parse_http_request(
                b"POST /api/audit HTTP/1.1\r\nContent-Type: application/json\r\n\r\n{\"text\":\"We found t(20) = 1.10, p = 0.012. alice@mit.edu\",\"deny\":[\"MIT\"]}",
            )
            .unwrap(),
            None,
        );
        assert_eq!(audit.status, 200);
        assert!(audit.body.contains("decision_error") || audit.body.contains("DecisionError"));
        assert!(audit.body.contains("alice@mit.edu"));
    }
}
