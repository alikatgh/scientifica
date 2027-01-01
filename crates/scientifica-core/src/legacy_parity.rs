// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Scientifica Legacy Parity Core:
// 1. Safe Read-Only Zotero SQLite Importer (copies snapshot, never locks live Zotero DB)
// 2. Source Provenance & Reference PDF Identity Verification (DOI + title guard against wrong-article PDFs)
// 3. Publication Search Confidence Scoring (exact title vs weak unverified matches)
// 4. Multi-Source Structured AI Context Packager ([S1]/[S2] + [p. N] grounded bundles)

use crate::citations::Publication;
use crate::sci_files::inspect_scientific_bytes;
use crate::storage::{PdfHighlight, ScientificaStore};
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::Path;

// ---------------------------------------------------------------------------
// 1. Safe Read-Only Zotero SQLite Database Importer
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ZoteroCollectionSummary {
    pub id: i64,
    pub name: String,
    pub item_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ZoteroImportReport {
    pub source_path: String,
    pub publications: Vec<Publication>,
    pub highlights: Vec<PdfHighlight>,
    pub collections: Vec<ZoteroCollectionSummary>,
    pub skipped_deleted: usize,
    pub warnings: Vec<String>,
}

/// Safely imports a Zotero `zotero.sqlite` database by copying it + WAL sidecar to an isolated
/// temporary snapshot and opening with `PRAGMA query_only = ON` so live Zotero sessions are never locked or modified.
pub fn import_zotero_sqlite(zotero_db_path: &Path) -> Result<ZoteroImportReport, String> {
    use std::sync::atomic::{AtomicU64, Ordering};
    static SNAP_SEQ: AtomicU64 = AtomicU64::new(0);

    struct TempDirGuard(std::path::PathBuf);
    impl Drop for TempDirGuard {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    if !zotero_db_path.is_file() {
        return Err(format!("Zotero database not found: {}", zotero_db_path.display()));
    }
    let seq = SNAP_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp_dir = std::env::temp_dir().join(format!(
        "scientifica-zotero-snap-{}-{}-{}",
        std::process::id(),
        seq,
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    ));
    std::fs::create_dir_all(&tmp_dir).map_err(|e| format!("Snapshot dir error: {}", e))?;
    let _guard = TempDirGuard(tmp_dir.clone());
    let snap_path = tmp_dir.join("zotero.sqlite");
    std::fs::copy(zotero_db_path, &snap_path).map_err(|e| format!("Snapshot copy error: {}", e))?;
    // Copy ONLY -wal (never -shm) so SQLite cleanly rebuilds shared-memory index on our isolated copy
    let wal_sidecar = Path::new(&format!("{}-wal", zotero_db_path.display())).to_path_buf();
    if wal_sidecar.is_file() {
        let _ = std::fs::copy(&wal_sidecar, tmp_dir.join("zotero.sqlite-wal"));
    }

    read_zotero_snapshot(&snap_path, zotero_db_path)
}

fn read_zotero_snapshot(snap_path: &Path, original_path: &Path) -> Result<ZoteroImportReport, String> {
    // Open isolated snapshot copy read-write + query_only=ON so WAL frames recover cleanly without mutating live Zotero DB
    let conn = Connection::open_with_flags(
        snap_path,
        OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|e| format!("Could not open Zotero SQLite snapshot: {}", e))?;
    let _ = conn.execute_batch("PRAGMA query_only = ON;");

    let mut warnings: Vec<String> = Vec::new();
    let table_exists = |name: &str| -> bool {
        conn.query_row(
            "SELECT 1 FROM sqlite_master WHERE type IN ('table','view') AND name = ?1 LIMIT 1",
            [name],
            |_| Ok(()),
        )
        .is_ok()
    };

    if !table_exists("items") || !table_exists("itemData") || !table_exists("itemDataValues") {
        return Err("File does not appear to be a valid Zotero SQLite database (missing items/itemData tables).".into());
    }

    // Deleted items set
    let mut deleted_ids: HashSet<i64> = HashSet::new();
    if table_exists("deletedItems") {
        if let Ok(mut st) = conn.prepare("SELECT itemID FROM deletedItems") {
            if let Ok(rows) = st.query_map([], |r| r.get::<_, i64>(0)) {
                for id in rows.flatten() {
                    deleted_ids.insert(id);
                }
            }
        }
    }

    // Item types lookup (supports both itemTypesCombined and itemTypes)
    let mut type_names: HashMap<i64, String> = HashMap::new();
    let type_table = if table_exists("itemTypesCombined") {
        "itemTypesCombined"
    } else if table_exists("itemTypes") {
        "itemTypes"
    } else {
        ""
    };
    if !type_table.is_empty() {
        let sql = format!("SELECT itemTypeID, typeName FROM {}", type_table);
        if let Ok(mut st) = conn.prepare(&sql) {
            if let Ok(rows) = st.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))) {
                for (id, name) in rows.flatten() {
                    type_names.insert(id, name);
                }
            }
        }
    }

    // Field names lookup
    let mut field_names: HashMap<i64, String> = HashMap::new();
    let field_table = if table_exists("fieldsCombined") {
        "fieldsCombined"
    } else if table_exists("fields") {
        "fields"
    } else {
        ""
    };
    if !field_table.is_empty() {
        let sql = format!("SELECT fieldID, fieldName FROM {}", field_table);
        if let Ok(mut st) = conn.prepare(&sql) {
            if let Ok(rows) = st.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))) {
                for (id, name) in rows.flatten() {
                    field_names.insert(id, name);
                }
            }
        }
    }

    // Collect item fields
    let mut item_fields: HashMap<i64, HashMap<String, String>> = HashMap::new();
    if let Ok(mut st) = conn.prepare(
        "SELECT d.itemID, d.fieldID, CAST(v.value AS TEXT)
         FROM itemData d
         JOIN itemDataValues v ON d.valueID = v.valueID",
    ) {
        if let Ok(rows) = st.query_map([], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?, r.get::<_, String>(2)?))
        }) {
            for (item_id, field_id, val) in rows.flatten() {
                if let Some(fname) = field_names.get(&field_id) {
                    item_fields
                        .entry(item_id)
                        .or_default()
                        .insert(fname.clone(), val);
                }
            }
        }
    }

    // Creators per item
    let mut item_authors: HashMap<i64, Vec<String>> = HashMap::new();
    if table_exists("itemCreators") && table_exists("creators") {
        if let Ok(mut st) = conn.prepare(
            "SELECT ic.itemID, COALESCE(c.firstName, ''), COALESCE(c.lastName, '')
             FROM itemCreators ic
             JOIN creators c ON ic.creatorID = c.creatorID
             ORDER BY ic.itemID, ic.orderIndex",
        ) {
            if let Ok(rows) = st.query_map([], |r| {
                Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))
            }) {
                for (item_id, first, last) in rows.flatten() {
                    let display = if first.trim().is_empty() {
                        last.trim().to_string()
                    } else if last.trim().is_empty() {
                        first.trim().to_string()
                    } else {
                        format!("{}, {}", last.trim(), first.trim())
                    };
                    if !display.is_empty() {
                        item_authors.entry(item_id).or_default().push(display);
                    }
                }
            }
        }
    }

    // Tags per item
    let mut item_tags: HashMap<i64, Vec<String>> = HashMap::new();
    if table_exists("itemTags") && table_exists("tags") {
        if let Ok(mut st) = conn.prepare(
            "SELECT it.itemID, t.name FROM itemTags it JOIN tags t ON it.tagID = t.tagID",
        ) {
            if let Ok(rows) = st.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))) {
                for (item_id, tag) in rows.flatten() {
                    let trimmed = tag.trim();
                    if !trimmed.is_empty() {
                        item_tags.entry(item_id).or_default().push(trimmed.to_string());
                    }
                }
            }
        }
    }

    // Collections + collection membership
    let mut collection_names: HashMap<i64, String> = HashMap::new();
    let mut collection_counts: HashMap<i64, usize> = HashMap::new();
    if table_exists("collections") {
        if let Ok(mut st) = conn.prepare("SELECT collectionID, collectionName FROM collections") {
            if let Ok(rows) = st.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))) {
                for (cid, cname) in rows.flatten() {
                    collection_names.insert(cid, cname);
                }
            }
        }
    }
    if table_exists("collectionItems") {
        if let Ok(mut st) = conn.prepare("SELECT collectionID, itemID FROM collectionItems") {
            if let Ok(rows) = st.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?))) {
                for (cid, iid) in rows.flatten() {
                    if !deleted_ids.contains(&iid) {
                        *collection_counts.entry(cid).or_insert(0) += 1;
                        if let Some(cname) = collection_names.get(&cid) {
                            item_tags
                                .entry(iid)
                                .or_default()
                                .push(format!("zotero:{}", cname));
                        }
                    }
                }
            }
        }
    }

    // Attachments (resolve PDF storage paths relative to Zotero data directory)
    let zotero_storage_dir = original_path
        .parent()
        .map(|p| p.join("storage"))
        .unwrap_or_default();
    let mut parent_pdf_path: HashMap<i64, String> = HashMap::new();
    let mut attachment_parent: HashMap<i64, i64> = HashMap::new();
    if table_exists("itemAttachments") {
        if let Ok(mut st) = conn.prepare(
            "SELECT ia.itemID, ia.parentItemID, COALESCE(ia.contentType, ''), COALESCE(ia.path, ''), COALESCE(i.key, '')
             FROM itemAttachments ia
             JOIN items i ON ia.itemID = i.itemID",
        ) {
            if let Ok(rows) = st.query_map([], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, Option<i64>>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                ))
            }) {
                for (att_id, parent_opt, mime, raw_path, key) in rows.flatten() {
                    if deleted_ids.contains(&att_id) {
                        continue;
                    }
                    if let Some(pid) = parent_opt {
                        attachment_parent.insert(att_id, pid);
                        let is_pdf = mime.eq_ignore_ascii_case("application/pdf")
                            || raw_path.to_lowercase().ends_with(".pdf");
                        if is_pdf && !parent_pdf_path.contains_key(&pid) {
                            let resolved = if let Some(rel) = raw_path.strip_prefix("storage:") {
                                // Sanitize storage key & filename against path traversal (`..`, absolute paths)
                                let safe_key: String = key
                                    .chars()
                                    .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
                                    .collect();
                                let safe_rel = Path::new(rel)
                                    .file_name()
                                    .and_then(|n| n.to_str())
                                    .unwrap_or("");
                                if safe_key.is_empty() || safe_rel.is_empty() {
                                    continue;
                                }
                                zotero_storage_dir.join(safe_key).join(safe_rel).display().to_string()
                            } else if !raw_path.is_empty() {
                                raw_path
                            } else {
                                continue;
                            };
                            parent_pdf_path.insert(pid, resolved);
                        }
                    }
                }
            }
        }
    }

    // Build Publications from non-deleted regular items
    let mut publications: Vec<Publication> = Vec::new();
    let mut item_to_pub_id: HashMap<i64, String> = HashMap::new();
    let mut skipped_deleted = 0usize;

    let mut st = conn
        .prepare("SELECT itemID, itemTypeID, COALESCE(key, ''), COALESCE(dateAdded, '') FROM items")
        .map_err(|e| format!("Failed reading Zotero items: {}", e))?;
    let item_rows = st
        .query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        })
        .map_err(|e| format!("Failed iterating Zotero items: {}", e))?;

    for row in item_rows.flatten() {
        let (item_id, type_id, key, date_added) = row;
        if deleted_ids.contains(&item_id) {
            skipped_deleted += 1;
            continue;
        }
        let tname = type_names
            .get(&type_id)
            .map(|s| s.as_str())
            .unwrap_or("journalArticle");
        if matches!(tname, "attachment" | "note" | "annotation") {
            continue;
        }
        let fields = match item_fields.get(&item_id) {
            Some(f) => f,
            None => continue,
        };
        let title = fields
            .get("title")
            .map(|s| s.trim().to_string())
            .unwrap_or_default();
        if title.is_empty() {
            continue;
        }
        let authors = item_authors
            .get(&item_id)
            .cloned()
            .unwrap_or_else(|| vec!["Unknown Author".into()]);
        let year = fields
            .get("date")
            .and_then(|d| extract_four_digit_year(d))
            .unwrap_or(0);
        let venue = fields
            .get("publicationTitle")
            .or_else(|| fields.get("proceedingsTitle"))
            .or_else(|| fields.get("bookTitle"))
            .or_else(|| fields.get("publisher"))
            .cloned()
            .unwrap_or_default();
        let doi = normalize_doi(fields.get("DOI").map(|s| s.as_str()).unwrap_or("")).unwrap_or_default();
        let pub_id = format!("zotero-{}", if key.is_empty() { item_id.to_string() } else { key.clone() });
        let first_surname = authors
            .first()
            .and_then(|a| a.split(',').next())
            .unwrap_or("zotero")
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .collect::<String>()
            .to_lowercase();
        let title_word = title
            .split_whitespace()
            .find(|w| w.len() >= 4)
            .unwrap_or("paper")
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .collect::<String>()
            .to_lowercase();
        let citekey = format!(
            "{}{}{}",
            if first_surname.is_empty() { "zot" } else { &first_surname },
            if year > 0 { year.to_string() } else { String::new() },
            title_word
        );

        let mut tags = item_tags.get(&item_id).cloned().unwrap_or_default();
        tags.push("zotero-import".into());
        tags.sort();
        tags.dedup();

        item_to_pub_id.insert(item_id, pub_id.clone());
        publications.push(Publication {
            id: pub_id,
            citekey,
            title,
            authors,
            year,
            venue,
            volume: fields.get("volume").cloned().unwrap_or_default(),
            pages: fields.get("pages").cloned().unwrap_or_default(),
            doi,
            arxiv_id: String::new(),
            abstract_text: fields.get("abstractNote").cloned().unwrap_or_default(),
            notes: fields.get("extra").cloned().unwrap_or_default(),
            tags,
            pdf_path: parent_pdf_path.get(&item_id).cloned(),
            is_favorite: false,
            in_reading_queue: false,
            is_retracted: false,
            added_at: if date_added.is_empty() {
                "2026-12-30T00:00:00Z".into()
            } else {
                date_added
            },
        });
    }

    // Import PDF annotations (highlights & sticky notes from Zotero 6/7 `itemAnnotations`)
    let mut highlights: Vec<PdfHighlight> = Vec::new();
    if table_exists("itemAnnotations") {
        let query_with_pos = "SELECT itemID, parentItemID, COALESCE(text, ''), COALESCE(comment, ''), COALESCE(color, '#ffd400'), COALESCE(pageLabel, '1'), COALESCE(position, '') FROM itemAnnotations";
        let query_fallback = "SELECT itemID, parentItemID, COALESCE(text, ''), COALESCE(comment, ''), COALESCE(color, '#ffd400'), COALESCE(pageLabel, '1'), '' FROM itemAnnotations";
        let stmt_res = conn.prepare(query_with_pos).or_else(|_| conn.prepare(query_fallback));
        if let Ok(mut ast) = stmt_res {
            if let Ok(rows) = ast.query_map([], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, String>(6)?,
                ))
            }) {
                for (ann_id, att_id, quote, note, hex_color, page_label, pos_json) in rows.flatten() {
                    if deleted_ids.contains(&ann_id) || (quote.trim().is_empty() && note.trim().is_empty()) {
                        continue;
                    }
                    let Some(&parent_item_id) = attachment_parent.get(&att_id) else {
                        continue;
                    };
                    let Some(pub_id) = item_to_pub_id.get(&parent_item_id) else {
                        continue;
                    };
                    let pos_page_idx = serde_json::from_str::<serde_json::Value>(&pos_json)
                        .ok()
                        .and_then(|v| v.get("pageIndex").and_then(|p| p.as_u64()))
                        .map(|p| p as usize);
                    let page_index = pos_page_idx.unwrap_or_else(|| {
                        page_label
                            .trim()
                            .parse::<usize>()
                            .ok()
                            .and_then(|p| p.checked_sub(1))
                            .unwrap_or(0)
                    });
                    let color = map_zotero_hex_to_color(&hex_color);
                    highlights.push(PdfHighlight {
                        id: format!("zot-ann-{}", ann_id),
                        publication_id: pub_id.clone(),
                        page_index,
                        color: color.into(),
                        quote,
                        note,
                        created_at: "2026-12-30T00:00:00Z".into(),
                    });
                }
            }
        }
    } else {
        warnings.push("No itemAnnotations table found (Zotero 5 or older schema); imported bibliography items only.".into());
    }

    let mut collections: Vec<ZoteroCollectionSummary> = collection_names
        .into_iter()
        .map(|(id, name)| ZoteroCollectionSummary {
            id,
            name,
            item_count: *collection_counts.get(&id).unwrap_or(&0),
        })
        .collect();
    collections.sort_by(|a, b| a.name.cmp(&b.name));

    Ok(ZoteroImportReport {
        source_path: original_path.display().to_string(),
        publications,
        highlights,
        collections,
        skipped_deleted,
        warnings,
    })
}

/// Imports a Zotero SQLite database directly into a `ScientificaStore`.
pub fn import_zotero_into_store(
    store: &ScientificaStore,
    zotero_db_path: &Path,
) -> Result<ZoteroImportReport, String> {
    let report = import_zotero_sqlite(zotero_db_path)?;
    for p in &report.publications {
        let _ = store.upsert_publication(p);
    }
    for h in &report.highlights {
        let _ = store.add_highlight(h);
    }
    Ok(report)
}

fn extract_four_digit_year(raw: &str) -> Option<i32> {
    let bytes = raw.as_bytes();
    if bytes.len() < 4 {
        return None;
    }
    for win in bytes.windows(4) {
        if win.iter().all(|b| b.is_ascii_digit()) {
            if let Ok(s) = std::str::from_utf8(win) {
                if let Ok(y) = s.parse::<i32>() {
                    if (1800..=2100).contains(&y) {
                        return Some(y);
                    }
                }
            }
        }
    }
    None
}

fn map_zotero_hex_to_color(hex: &str) -> &'static str {
    let h = hex.trim().to_lowercase();
    if h.contains("5fb236") || h.contains("green") {
        "sage"
    } else if h.contains("2ea8e5") || h.contains("blue") {
        "slate"
    } else if h.contains("ff6666") || h.contains("red") || h.contains("e56eee") {
        "rose"
    } else if h.contains("f19837") || h.contains("orange") {
        "ochre"
    } else {
        "amber"
    }
}

// ---------------------------------------------------------------------------
// 2. Source Provenance, DOI Normalization & PDF Identity Verification
// ---------------------------------------------------------------------------

pub fn normalize_doi(raw: &str) -> Option<String> {
    let mut s = raw.trim().to_string();
    for prefix in [
        "https://doi.org/",
        "http://doi.org/",
        "https://dx.doi.org/",
        "http://dx.doi.org/",
        "doi:",
        "DOI:",
    ] {
        if let Some(rest) = s.strip_prefix(prefix) {
            s = rest.trim().to_string();
        }
    }
    let start = s.find("10.")?;
    let tail = &s[start..];
    let end = tail
        .find(|c: char| c.is_whitespace() || matches!(c, '<' | '>' | '"' | '?' | '#'))
        .unwrap_or(tail.len());
    let mut cand = tail[..end].trim_end_matches(&['.', ',', ';'][..]).to_string();
    while cand.ends_with(')') && cand.matches(')').count() > cand.matches('(').count() {
        cand.pop();
    }
    let slash = cand.find('/')?;
    let registrant = &cand[3..slash];
    if registrant.len() >= 4 && registrant.len() <= 9 && registrant.chars().all(|c| c.is_ascii_digit()) && slash + 1 < cand.len() {
        Some(cand.to_lowercase())
    } else {
        None
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PdfIdentityVerdict {
    Matched,
    Mismatch,
    NeedsReview,
}

/// Day-1 Scientifica anti-wrong-PDF guard:
/// Verifies that the first pages of a downloaded PDF actually correspond to the expected article.
pub fn verify_pdf_identity(
    first_pages_text: &str,
    expected_doi: Option<&str>,
    expected_title: &str,
) -> PdfIdentityVerdict {
    let expected_norm = expected_doi.and_then(normalize_doi);
    let mut found_dois: Vec<String> = Vec::new();
    for token in first_pages_text.split_whitespace() {
        if let Some(d) = normalize_doi(token) {
            found_dois.push(d);
        }
    }
    let unique_dois: HashSet<&String> = found_dois.iter().collect();

    let fold = |s: &str| -> String {
        s.chars()
            .filter(|c| c.is_alphanumeric())
            .flat_map(|c| c.to_lowercase())
            .collect()
    };
    let folded_title = fold(expected_title);
    let title_match = folded_title.len() >= 25 && fold(first_pages_text).contains(&folded_title);

    let sole_doi_match = expected_norm
        .as_ref()
        .map(|exp| unique_dois.len() == 1 && unique_dois.contains(exp))
        .unwrap_or(false);

    if title_match || sole_doi_match {
        return PdfIdentityVerdict::Matched;
    }
    if let Some(exp) = expected_norm {
        if unique_dois.iter().any(|d| **d != exp) {
            return PdfIdentityVerdict::Mismatch;
        }
    }
    PdfIdentityVerdict::NeedsReview
}

/// Title word overlap similarity (0.0..=1.0) for publication search disambiguation.
pub fn score_publication_match(reference_title: &str, candidate_title: &str) -> f64 {
    let tokenize = |s: &str| -> HashSet<String> {
        s.to_lowercase()
            .split(|c: char| !c.is_alphanumeric())
            .filter(|w| w.len() > 2)
            .map(|w| w.to_string())
            .collect()
    };
    let a = tokenize(reference_title);
    let b = tokenize(candidate_title);
    if a.is_empty() || b.is_empty() {
        return 0.0;
    }
    let overlap = a.iter().filter(|w| b.contains(*w)).count();
    overlap as f64 / a.len().max(b.len()) as f64
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProvenanceLink {
    pub label: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SourceProvenanceRecord {
    pub title: String,
    pub method: String,
    pub bibliography_origin: String,
    pub citing_paper: Option<String>,
    pub links: Vec<ProvenanceLink>,
}

pub fn build_source_provenance(
    pub_item: &Publication,
    citing_paper: Option<&str>,
    oa_source: Option<&str>,
    pdf_url: Option<&str>,
) -> SourceProvenanceRecord {
    let mut links = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut push_https = |label: &str, url: &str| {
        let u = url.trim();
        if u.starts_with("https://") && seen.insert(u.to_string()) {
            links.push(ProvenanceLink {
                label: label.into(),
                url: u.into(),
            });
        }
    };

    if let Some(doi) = normalize_doi(&pub_item.doi) {
        push_https("DOI record", &format!("https://doi.org/{}", doi));
    }
    if !pub_item.arxiv_id.trim().is_empty() {
        let clean = pub_item.arxiv_id.trim().trim_start_matches("arXiv:");
        push_https("arXiv abstract", &format!("https://arxiv.org/abs/{}", clean));
        push_https("arXiv PDF", &format!("https://arxiv.org/pdf/{}.pdf", clean));
    }
    if let Some(u) = pdf_url {
        push_https("Public PDF source", u);
    }

    let method = if let Some(src) = oa_source {
        format!("Verified public copy via {}", src)
    } else if pub_item.tags.iter().any(|t| t == "zotero-import") {
        "Imported from local Zotero SQLite library".into()
    } else if pub_item.pdf_path.is_some() {
        "Local PDF stored in your Scientifica library".into()
    } else {
        "Bibliographic metadata record".into()
    };

    let bibliography_origin = if citing_paper.is_some() {
        "Traced from citing paper bibliography".into()
    } else if !pub_item.doi.trim().is_empty() {
        "Deposited scholarly DOI record".into()
    } else {
        "User library item".into()
    };

    SourceProvenanceRecord {
        title: pub_item.title.clone(),
        method,
        bibliography_origin,
        citing_paper: citing_paper.map(|s| s.to_string()),
        links,
    }
}

// ---------------------------------------------------------------------------
// 3. Multi-Source Structured AI Context Packager
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StagedContextSource {
    pub tag: String, // e.g. "S1", "S2"
    pub kind: String, // "paper" | "passage" | "file"
    pub title: String,
    pub body: String,
    pub estimated_tokens: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiContextBundle {
    pub sources: Vec<StagedContextSource>,
    pub total_estimated_tokens: usize,
    pub prompt_block: String,
}

pub fn build_ai_context_bundle(
    papers: &[Publication],
    selected_passage: Option<(&str, Option<usize>)>,
    extra_files: &[&Path],
) -> AiContextBundle {
    let mut sources: Vec<StagedContextSource> = Vec::new();
    let mut idx = 1usize;

    if let Some((passage, page)) = selected_passage {
        let trimmed = passage.trim();
        if !trimmed.is_empty() {
            let tag = format!("S{}", idx);
            idx += 1;
            let title = match page {
                Some(p) => format!("Selected Passage (p. {})", p),
                None => "Selected Passage".into(),
            };
            let est = (trimmed.len() / 4).max(1);
            sources.push(StagedContextSource {
                tag,
                kind: "passage".into(),
                title,
                body: trimmed.to_string(),
                estimated_tokens: est,
            });
        }
    }

    for p in papers {
        let tag = format!("S{}", idx);
        idx += 1;
        let mut body = format!(
            "Title: {}\nAuthors: {}\nYear: {} | Venue: {}\nDOI: {}\n",
            p.title,
            p.authors.join(", "),
            p.year,
            p.venue,
            if p.doi.is_empty() { "n/a" } else { &p.doi }
        );
        if !p.abstract_text.trim().is_empty() {
            body.push_str(&format!("Abstract: {}\n", p.abstract_text.trim()));
        }
        if !p.notes.trim().is_empty() {
            body.push_str(&format!("Notes: {}\n", p.notes.trim()));
        }
        let est = (body.len() / 4).max(1);
        sources.push(StagedContextSource {
            tag,
            kind: "paper".into(),
            title: format!("{} ({})", p.citekey, p.year),
            body,
            estimated_tokens: est,
        });
    }

    for path in extra_files {
        if let Ok(bytes) = std::fs::read(path) {
            let fname = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("attachment");
            let report = inspect_scientific_bytes(fname, &bytes);
            let tag = format!("S{}", idx);
            idx += 1;
            let preview = String::from_utf8_lossy(&bytes[..bytes.len().min(3000)]).to_string();
            let body = format!("File: {} ({})\nSummary: {}\nExcerpt:\n{}", fname, report.extension, report.summary, preview);
            let est = (body.len() / 4).max(1);
            sources.push(StagedContextSource {
                tag,
                kind: "file".into(),
                title: fname.into(),
                body,
                estimated_tokens: est,
            });
        }
    }

    let total_estimated_tokens = sources.iter().map(|s| s.estimated_tokens).sum();
    let mut prompt_block = String::from(
        "You are Scientifica, a grounded research assistant. Cite sources explicitly with [S1], [S2], or [p. N] when referencing facts.\n\n",
    );
    for s in &sources {
        prompt_block.push_str(&format!("--- [{}] {} ({}) ---\n{}\n\n", s.tag, s.title, s.kind, s.body));
    }

    AiContextBundle {
        sources,
        total_estimated_tokens,
        prompt_block,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zotero_sqlite_read_only_import_extracts_papers_collections_and_annotations() {
        let dir = std::env::temp_dir().join(format!(
            "sci-zot-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let db_path = dir.join("zotero.sqlite");
        {
            let conn = Connection::open(&db_path).unwrap();
            conn.execute_batch(
                "
                CREATE TABLE items (itemID INTEGER PRIMARY KEY, itemTypeID INTEGER, key TEXT, dateAdded TEXT);
                CREATE TABLE deletedItems (itemID INTEGER PRIMARY KEY);
                CREATE TABLE itemTypesCombined (itemTypeID INTEGER PRIMARY KEY, typeName TEXT);
                CREATE TABLE fieldsCombined (fieldID INTEGER PRIMARY KEY, fieldName TEXT);
                CREATE TABLE itemData (itemID INTEGER, fieldID INTEGER, valueID INTEGER);
                CREATE TABLE itemDataValues (valueID INTEGER PRIMARY KEY, value TEXT);
                CREATE TABLE creators (creatorID INTEGER PRIMARY KEY, firstName TEXT, lastName TEXT);
                CREATE TABLE itemCreators (itemID INTEGER, creatorID INTEGER, orderIndex INTEGER);
                CREATE TABLE tags (tagID INTEGER PRIMARY KEY, name TEXT);
                CREATE TABLE itemTags (itemID INTEGER, tagID INTEGER);
                CREATE TABLE collections (collectionID INTEGER PRIMARY KEY, collectionName TEXT);
                CREATE TABLE collectionItems (collectionID INTEGER, itemID INTEGER);
                CREATE TABLE itemAttachments (itemID INTEGER PRIMARY KEY, parentItemID INTEGER, contentType TEXT, path TEXT);
                CREATE TABLE itemAnnotations (itemID INTEGER PRIMARY KEY, parentItemID INTEGER, text TEXT, comment TEXT, color TEXT, pageLabel TEXT);

                INSERT INTO itemTypesCombined VALUES (1, 'journalArticle'), (2, 'attachment'), (3, 'annotation');
                INSERT INTO fieldsCombined VALUES (1, 'title'), (2, 'date'), (3, 'DOI'), (4, 'publicationTitle');

                INSERT INTO items VALUES (10, 1, 'ABC12345', '2026-01-10T00:00:00Z');
                INSERT INTO items VALUES (11, 1, 'DEL99999', '2026-01-11T00:00:00Z');
                INSERT INTO items VALUES (20, 2, 'ATT12345', '2026-01-10T00:00:00Z');
                INSERT INTO items VALUES (30, 3, 'ANN12345', '2026-01-10T00:00:00Z');
                INSERT INTO deletedItems VALUES (11);

                INSERT INTO itemDataValues VALUES (1, 'Attention Is All You Need'), (2, '2017-06-12'), (3, '10.48550/arXiv.1706.03762'), (4, 'NeurIPS'), (5, 'Deleted Paper');
                INSERT INTO itemData VALUES (10, 1, 1), (10, 2, 2), (10, 3, 3), (10, 4, 4), (11, 1, 5);

                INSERT INTO creators VALUES (1, 'Ashish', 'Vaswani');
                INSERT INTO itemCreators VALUES (10, 1, 0);

                INSERT INTO tags VALUES (1, 'transformers');
                INSERT INTO itemTags VALUES (10, 1);

                INSERT INTO collections VALUES (1, 'Foundations');
                INSERT INTO collectionItems VALUES (1, 10);

                INSERT INTO itemAttachments VALUES (20, 10, 'application/pdf', 'storage:vaswani2017.pdf');
                INSERT INTO itemAnnotations VALUES (30, 20, 'Self-attention connects all positions.', 'Core insight', '#5fb236', '3');
                ",
            )
            .unwrap();
        }

        let report = import_zotero_sqlite(&db_path).unwrap();
        assert_eq!(report.publications.len(), 1);
        assert_eq!(report.skipped_deleted, 1);
        assert_eq!(report.publications[0].title, "Attention Is All You Need");
        assert_eq!(report.publications[0].year, 2017);
        assert_eq!(report.publications[0].doi, "10.48550/arxiv.1706.03762");
        assert!(report.publications[0].tags.contains(&"zotero:Foundations".to_string()));
        assert_eq!(report.highlights.len(), 1);
        assert_eq!(report.highlights[0].page_index, 2);
        assert_eq!(report.highlights[0].color, "sage");
        assert_eq!(report.collections.len(), 1);

        let store = ScientificaStore::open_in_memory().unwrap();
        let imported = import_zotero_into_store(&store, &db_path).unwrap();
        assert_eq!(imported.publications.len(), 1);
        assert_eq!(store.list_publications().unwrap().len(), 1);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn pdf_identity_verification_catches_wrong_article_and_matches_valid() {
        assert_eq!(
            verify_pdf_identity(
                "Nature 2021 DOI: 10.1038/s41586-021-03819-2 Highly accurate protein structure prediction with AlphaFold",
                Some("10.1038/s41586-021-03819-2"),
                "Highly accurate protein structure prediction with AlphaFold"
            ),
            PdfIdentityVerdict::Matched
        );
        assert_eq!(
            verify_pdf_identity(
                "Some completely different paper DOI: 10.1126/science.9999999",
                Some("10.1038/s41586-021-03819-2"),
                "Highly accurate protein structure prediction with AlphaFold"
            ),
            PdfIdentityVerdict::Mismatch
        );
        assert_eq!(
            verify_pdf_identity(
                "Scanned image text with no DOI and short header",
                Some("10.1038/s41586-021-03819-2"),
                "Highly accurate protein structure prediction with AlphaFold"
            ),
            PdfIdentityVerdict::NeedsReview
        );
    }

    #[test]
    fn score_match_and_context_bundle_work() {
        let sim = score_publication_match(
            "Attention Is All You Need",
            "Attention is all you need (NeurIPS 2017)",
        );
        assert!(sim >= 0.65);

        let pub1 = Publication {
            id: "p1".into(),
            citekey: "vaswani2017".into(),
            title: "Attention Is All You Need".into(),
            authors: vec!["Vaswani, A.".into()],
            year: 2017,
            venue: "NeurIPS".into(),
            volume: String::new(),
            pages: String::new(),
            doi: "10.48550/arXiv.1706.03762".into(),
            arxiv_id: "1706.03762".into(),
            abstract_text: "We propose the Transformer.".into(),
            notes: String::new(),
            tags: vec![],
            pdf_path: None,
            is_favorite: false,
            in_reading_queue: false,
            is_retracted: false,
            added_at: "2026-01-01T00:00:00Z".into(),
        };
        let prov = build_source_provenance(&pub1, Some("AlphaFold 2"), Some("arXiv"), None);
        assert!(prov.links.iter().any(|l| l.label == "DOI record"));
        assert!(prov.links.iter().any(|l| l.label == "arXiv PDF"));

        let bundle = build_ai_context_bundle(&[pub1], Some(("Multi-head attention allows joint attention.", Some(4))), &[]);
        assert_eq!(bundle.sources.len(), 2);
        assert!(bundle.prompt_block.contains("[S1]"));
        assert!(bundle.prompt_block.contains("[S2]"));
    }
}
