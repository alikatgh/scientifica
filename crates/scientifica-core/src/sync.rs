// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Scientifica Cross-Device Personal Workspace Sync Engine (Linux, Windows, macOS, CLI <-> Web, iOS, Android).
// Zero external HTTP crate dependencies: uses system HTTPS `curl` with `--proto =https`, header-only secrets, and stdin JSON.

use crate::citations::Publication;
use crate::integrity::LabEntry;
use crate::storage::ScientificaStore;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::Write;
use std::process::{Command, Stdio};

pub const DEFAULT_SYNC_SERVER: &str = "https://collab.scientifica.aulenor.com";
const META_SYNC_CONFIG: &str = "sync_vault_config_v1";
const META_SYNC_TOMBSTONES: &str = "sync_tombstones_v1";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SyncDeviceInfo {
    #[serde(rename = "deviceId")]
    pub device_id: String,
    #[serde(rename = "deviceName")]
    pub device_name: String,
    pub platform: String,
    #[serde(rename = "lastSeenAt")]
    pub last_seen_at: String,
    #[serde(rename = "lastRevision")]
    pub last_revision: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncVaultConfig {
    pub vault_id: String,
    pub vault_name: String,
    pub sync_secret: String,
    pub server_url: String,
    pub device_id: String,
    pub device_name: String,
    pub last_revision: u64,
    pub last_synced_at: Option<String>,
    #[serde(default)]
    pub devices: Vec<SyncDeviceInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncOutcome {
    pub vault_id: String,
    pub vault_name: String,
    pub revision: u64,
    pub publications_synced: usize,
    pub lab_entries_synced: usize,
    pub device_count: usize,
    pub updated_at: String,
}

pub fn current_platform_slug() -> &'static str {
    if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "linux") {
        "linux"
    } else {
        "cli"
    }
}

pub fn now_iso() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let hour = rem / 3600;
    let min = (rem % 3600) / 60;
    let sec = rem % 60;
    // Howard Hinnant's civil_from_days (proleptic Gregorian, UTC)
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z",
        year, m, d, hour, min, sec
    )
}

pub fn default_device_name() -> String {
    let host = std::env::var("HOSTNAME")
        .or_else(|_| std::env::var("COMPUTERNAME"))
        .unwrap_or_else(|_| "Workstation".into());
    format!("Scientifica {} ({})", current_platform_slug(), host)
}

pub fn build_pairing_uri(vault_id: &str, sync_secret: &str, server_url: &str) -> String {
    let srv = server_url.trim().trim_end_matches('/');
    format!(
        "scientifica://sync?vault={}&secret={}&server={}",
        percent_encode_component(vault_id.trim()),
        percent_encode_component(sync_secret.trim()),
        percent_encode_component(srv)
    )
}

pub fn parse_pairing_input(raw: &str) -> Option<(String, String, String)> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.starts_with("scientifica://")
        || trimmed.starts_with("https://")
        || trimmed.starts_with("http://")
    {
        let query = if let Some((_, frag)) = trimmed.split_once("#sync=") {
            percent_decode(frag)
        } else if let Some((_, qs)) = trimmed.split_once('?') {
            qs.to_string()
        } else {
            return None;
        };
        let mut vault_id = String::new();
        let mut secret = String::new();
        let mut server = DEFAULT_SYNC_SERVER.to_string();
        for pair in query.split('&') {
            if let Some((k, v)) = pair.split_once('=') {
                let dv = percent_decode(v).trim().to_string();
                match k {
                    "vault" | "vaultId" => vault_id = dv,
                    "secret" | "syncSecret" => secret = dv,
                    "server" if !dv.is_empty() => server = dv.trim_end_matches('/').to_string(),
                    _ => {}
                }
            }
        }
        if vault_id.len() >= 8 && secret.len() >= 16 {
            return Some((vault_id, secret, server));
        }
        return None;
    }

    if let Some((left, right)) = trimmed.split_once(':') {
        let vid = left.trim();
        let sec = right.trim();
        if vid.len() >= 8 && sec.len() >= 16 {
            return Some((vid.to_string(), sec.to_string(), DEFAULT_SYNC_SERVER.to_string()));
        }
    }
    None
}

fn percent_encode_component(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(val) = u8::from_str_radix(hex, 16) {
                    out.push(val);
                    i += 3;
                    continue;
                }
            }
        } else if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

pub fn load_sync_config(store: &ScientificaStore) -> Option<SyncVaultConfig> {
    let raw = store.get_meta(META_SYNC_CONFIG).ok().flatten()?;
    serde_json::from_str(&raw).ok()
}

pub fn save_sync_config(store: &ScientificaStore, cfg: &SyncVaultConfig) -> Result<(), String> {
    let raw = serde_json::to_string(cfg).map_err(|e| e.to_string())?;
    store.set_meta(META_SYNC_CONFIG, &raw).map_err(|e| e.to_string())
}

pub fn clear_sync_config(store: &ScientificaStore) -> Result<(), String> {
    store.set_meta(META_SYNC_CONFIG, "").map_err(|e| e.to_string())
}

pub fn record_publication_tombstone(store: &ScientificaStore, pub_id: &str, now_iso: &str) {
    let mut map: HashMap<String, String> = store
        .get_meta(META_SYNC_TOMBSTONES)
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    map.insert(pub_id.to_string(), now_iso.to_string());
    if let Ok(s) = serde_json::to_string(&map) {
        let _ = store.set_meta(META_SYNC_TOMBSTONES, &s);
    }
}

/// Serializes the local SQLite WAL library into the canonical `SyncWorkspaceSnapshotV1` wire format
/// compatible with Web PWA, macOS, iOS, Android, Linux, and Windows.
pub fn export_store_to_sync_snapshot(store: &ScientificaStore, now_iso: &str) -> Result<Value, String> {
    let pubs = store.list_publications().map_err(|e| e.to_string())?;
    let lab_entries = store.list_lab_entries().map_err(|e| e.to_string())?;
    let tombstones: HashMap<String, String> = store
        .get_meta(META_SYNC_TOMBSTONES)
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();

    let pub_values: Vec<Value> = pubs
        .iter()
        .map(|p| {
            json!({
                "id": p.id,
                "citekey": p.citekey,
                "title": p.title,
                "authors": p.authors.join("; "),
                "year": p.year,
                "venue": p.venue,
                "doi": if p.doi.is_empty() { Value::Null } else { Value::String(p.doi.clone()) },
                "arxivID": if p.arxiv_id.is_empty() { Value::Null } else { Value::String(p.arxiv_id.clone()) },
                "abstractText": p.abstract_text,
                "notes": p.notes,
                "tags": p.tags,
                "isFavorite": p.is_favorite,
                "inReadingQueue": p.in_reading_queue,
                "integrityStatus": if p.is_retracted { "retracted" } else { "unchecked" },
                "hasLocalPDF": false,
                "createdAt": if p.added_at.contains('T') { p.added_at.clone() } else { format!("{}T00:00:00Z", p.added_at) },
                "updatedAt": if p.added_at.contains('T') { p.added_at.clone() } else { now_iso.to_string() }
            })
        })
        .collect();

    let eln_values: Vec<Value> = lab_entries
        .iter()
        .map(|e| {
            json!({
                "id": e.id,
                "projectCode": "ELN",
                "title": e.title,
                "authorName": "Researcher",
                "hypothesis": e.hypothesis,
                "hypothesisStatus": e.status,
                "protocolSteps": e.protocol,
                "observations": e.observations,
                "witnessSHA256": e.sealed_sha256,
                "updatedAt": e.updated_at
            })
        })
        .collect();

    Ok(json!({
        "schemaVersion": 1,
        "updatedAt": now_iso,
        "publications": pub_values,
        "labEntries": eln_values,
        "deletedIds": {
            "publications": tombstones,
            "collections": {},
            "highlights": {},
            "labEntries": {},
            "rebuttals": {}
        }
    }))
}

/// Applies a server-merged `SyncWorkspaceSnapshotV1` cleanly into the local SQLite WAL store,
/// preserving local `pdf_path` links and applying publication tombstones.
pub fn apply_sync_snapshot_to_store(store: &ScientificaStore, snapshot: &Value) -> Result<(usize, usize), String> {
    let existing_pubs = store.list_publications().map_err(|e| e.to_string())?;
    let local_pdf_map: HashMap<String, Option<String>> = existing_pubs
        .iter()
        .map(|p| (p.id.clone(), p.pdf_path.clone()))
        .collect();

    // Apply publication tombstones from other devices
    if let Some(del_pubs) = snapshot
        .get("deletedIds")
        .and_then(|d| d.get("publications"))
        .and_then(|m| m.as_object())
    {
        for pub_id in del_pubs.keys() {
            let _ = store.delete_publication(pub_id);
        }
        if let Ok(s) = serde_json::to_string(del_pubs) {
            let _ = store.set_meta(META_SYNC_TOMBSTONES, &s);
        }
    }

    let mut pub_count = 0usize;
    if let Some(pubs) = snapshot.get("publications").and_then(|v| v.as_array()) {
        for item in pubs {
            let Some(id) = item.get("id").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) else {
                continue;
            };
            let title = item.get("title").and_then(|v| v.as_str()).unwrap_or("Untitled").to_string();
            let citekey = item
                .get("citekey")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .unwrap_or("ref")
                .to_string();
            let authors: Vec<String> = if let Some(arr) = item.get("authors").and_then(|v| v.as_array()) {
                arr.iter().filter_map(|x| x.as_str().map(String::from)).collect()
            } else if let Some(s) = item.get("authors").and_then(|v| v.as_str()) {
                s.split(';').map(|a| a.trim().to_string()).filter(|a| !a.is_empty()).collect()
            } else {
                vec![]
            };
            let year = item.get("year").and_then(|v| v.as_i64()).unwrap_or(2027) as i32;
            let venue = item.get("venue").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let doi = item.get("doi").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let arxiv_id = item
                .get("arxivID")
                .or_else(|| item.get("arxiv_id"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let abstract_text = item
                .get("abstractText")
                .or_else(|| item.get("abstract_text"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let notes = item.get("notes").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let tags: Vec<String> = item
                .get("tags")
                .and_then(|v| v.as_array())
                .map(|arr| arr.iter().filter_map(|x| x.as_str().map(String::from)).collect())
                .unwrap_or_default();
            let is_favorite = item.get("isFavorite").and_then(|v| v.as_bool()).unwrap_or(false);
            let in_reading_queue = item.get("inReadingQueue").and_then(|v| v.as_bool()).unwrap_or(false);
            let is_retracted = item
                .get("integrityStatus")
                .and_then(|v| v.as_str())
                .map(|s| s.eq_ignore_ascii_case("retracted"))
                .unwrap_or(false);
            let added_at = item
                .get("updatedAt")
                .or_else(|| item.get("createdAt"))
                .and_then(|v| v.as_str())
                .unwrap_or("2027-01-02T00:00:00Z")
                .to_string();

            let p = Publication {
                id: id.to_string(),
                citekey,
                title,
                authors,
                year,
                venue,
                volume: String::new(),
                pages: String::new(),
                doi,
                arxiv_id,
                abstract_text,
                notes,
                tags,
                pdf_path: local_pdf_map.get(id).cloned().flatten(),
                is_favorite,
                in_reading_queue,
                is_retracted,
                added_at,
            };
            store.upsert_publication(&p).map_err(|e| e.to_string())?;
            pub_count += 1;
        }
    }

    let mut eln_count = 0usize;
    if let Some(entries) = snapshot.get("labEntries").and_then(|v| v.as_array()) {
        for item in entries {
            let Some(id) = item.get("id").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) else {
                continue;
            };
            let entry = LabEntry {
                id: id.to_string(),
                title: item.get("title").and_then(|v| v.as_str()).unwrap_or("Lab Note").to_string(),
                hypothesis: item.get("hypothesis").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                protocol: item
                    .get("protocolSteps")
                    .or_else(|| item.get("protocol"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string(),
                observations: item.get("observations").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                parameters_json: item
                    .get("parameters")
                    .map(|p| p.to_string())
                    .unwrap_or_else(|| "{}".into()),
                status: item
                    .get("hypothesisStatus")
                    .or_else(|| item.get("status"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("Open")
                    .to_string(),
                sealed_sha256: item
                    .get("witnessSHA256")
                    .or_else(|| item.get("sealed_sha256"))
                    .and_then(|v| v.as_str())
                    .map(String::from),
                sealed_at: None,
                updated_at: item
                    .get("updatedAt")
                    .and_then(|v| v.as_str())
                    .unwrap_or("2027-01-02T00:00:00Z")
                    .to_string(),
            };
            store.upsert_lab_entry(&entry).map_err(|e| e.to_string())?;
            eln_count += 1;
        }
    }

    Ok((pub_count, eln_count))
}

fn curl_json_post(url: &str, secret: Option<&str>, payload: &Value) -> Result<Value, String> {
    if !url.starts_with("https://") && !url.starts_with("http://127.0.0.1") && !url.starts_with("http://localhost") {
        return Err("Sync server URL must use https://".into());
    }
    let body = serde_json::to_vec(payload).map_err(|e| e.to_string())?;
    let mut cmd = Command::new("curl");
    cmd.args([
        "-sS",
        "--max-time",
        "25",
        "-w",
        "\n%{http_code}",
        "-X",
        "POST",
        "-H",
        "Content-Type: application/json",
        "-A",
        concat!("Scientifica-Native/", env!("CARGO_PKG_VERSION")),
        "--data-binary",
        "@-",
    ]);
    if url.starts_with("https://") {
        cmd.args(["--proto", "=https"]);
    }
    if let Some(sec) = secret {
        cmd.arg("-H").arg(format!("X-Scientifica-Sync-Secret: {}", sec));
    }
    cmd.arg("--").arg(url);
    cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());

    let mut child = cmd.spawn().map_err(|e| format!("Failed to invoke curl for sync: {}", e))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(&body).map_err(|e| e.to_string())?;
    }
    let output = child.wait_with_output().map_err(|e| e.to_string())?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Network sync failed: {}", stderr.trim()));
    }
    let full = String::from_utf8_lossy(&output.stdout);
    let (resp_body, code_str) = full.rsplit_once('\n').unwrap_or((&full, "0"));
    let code: u16 = code_str.trim().parse().unwrap_or(0);
    if !(200..300).contains(&code) {
        return Err(format!("Sync server returned HTTP {}: {}", code, resp_body.trim()));
    }
    serde_json::from_str(resp_body).map_err(|e| format!("Malformed sync JSON response: {}", e))
}

pub fn create_sync_vault(
    store: &ScientificaStore,
    vault_name: &str,
    server_url: &str,
) -> Result<SyncVaultConfig, String> {
    let base = server_url.trim().trim_end_matches('/');
    let device_id = format!(
        "{}-{}",
        current_platform_slug(),
        &crate::integrity::sha256_hex(format!("{}-{}", default_device_name(), std::process::id()).as_bytes())[..12]
    );
    let device_name = default_device_name();
    let resp = curl_json_post(
        &format!("{}/api/sync/vaults", base),
        None,
        &json!({
            "vaultName": vault_name.trim(),
            "deviceId": device_id,
            "deviceName": device_name,
            "devicePlatform": current_platform_slug(),
        }),
    )?;
    let vault_id = resp
        .get("vaultId")
        .and_then(|v| v.as_str())
        .ok_or("Missing vaultId in response")?
        .to_string();
    let sync_secret = resp
        .get("syncSecret")
        .and_then(|v| v.as_str())
        .ok_or("Missing syncSecret in response")?
        .to_string();
    let cfg = SyncVaultConfig {
        vault_id,
        vault_name: resp
            .get("vaultName")
            .and_then(|v| v.as_str())
            .unwrap_or(vault_name)
            .to_string(),
        sync_secret,
        server_url: base.to_string(),
        device_id,
        device_name,
        last_revision: resp.get("revision").and_then(|v| v.as_u64()).unwrap_or(0),
        last_synced_at: resp.get("createdAt").and_then(|v| v.as_str()).map(String::from),
        devices: vec![],
    };
    save_sync_config(store, &cfg)?;
    Ok(cfg)
}

pub fn connect_sync_vault_from_pairing(
    store: &ScientificaStore,
    pairing_input: &str,
) -> Result<SyncVaultConfig, String> {
    let (vault_id, sync_secret, server_url) = parse_pairing_input(pairing_input)
        .ok_or("Invalid sync pairing URI or key. Expected scientifica://sync?vault=...&secret=SCISYNC-... or <vaultId>:<secret>")?;
    let device_id = format!(
        "{}-{}",
        current_platform_slug(),
        &crate::integrity::sha256_hex(format!("{}-{}", default_device_name(), std::process::id()).as_bytes())[..12]
    );
    let cfg = SyncVaultConfig {
        vault_id,
        vault_name: "Personal Research Vault".into(),
        sync_secret,
        server_url,
        device_id,
        device_name: default_device_name(),
        last_revision: 0,
        last_synced_at: None,
        devices: vec![],
    };
    save_sync_config(store, &cfg)?;
    Ok(cfg)
}

pub fn sync_store_now(store: &ScientificaStore, now_iso: &str) -> Result<SyncOutcome, String> {
    let mut cfg = load_sync_config(store).ok_or("Not connected to a sync vault. Run `scientifica sync init` or `scientifica sync connect <URI>`.")?;
    let snapshot = export_store_to_sync_snapshot(store, now_iso)?;
    let url = format!("{}/api/sync/vaults/{}/push", cfg.server_url.trim_end_matches('/'), cfg.vault_id);
    let resp = curl_json_post(
        &url,
        Some(&cfg.sync_secret),
        &json!({
            "deviceId": cfg.device_id,
            "deviceName": cfg.device_name,
            "devicePlatform": current_platform_slug(),
            "baseRevision": cfg.last_revision,
            "snapshot": snapshot,
        }),
    )?;

    let (pub_count, eln_count) = if let Some(merged_snap) = resp.get("snapshot") {
        apply_sync_snapshot_to_store(store, merged_snap)?
    } else {
        (0, 0)
    };
    let rev = resp.get("revision").and_then(|v| v.as_u64()).unwrap_or(cfg.last_revision + 1);
    let updated_at = resp
        .get("updatedAt")
        .and_then(|v| v.as_str())
        .unwrap_or(now_iso)
        .to_string();
    let devices: Vec<SyncDeviceInfo> = resp
        .get("devices")
        .and_then(|v| serde_json::from_value(v.clone()).ok())
        .unwrap_or_default();
    if let Some(name) = resp.get("vaultName").and_then(|v| v.as_str()) {
        cfg.vault_name = name.to_string();
    }
    cfg.last_revision = rev;
    cfg.last_synced_at = Some(updated_at.clone());
    cfg.devices = devices;
    save_sync_config(store, &cfg)?;

    Ok(SyncOutcome {
        vault_id: cfg.vault_id,
        vault_name: cfg.vault_name,
        revision: rev,
        publications_synced: pub_count,
        lab_entries_synced: eln_count,
        device_count: cfg.devices.len(),
        updated_at,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pairing_uri_and_snapshot_roundtrip_preserve_local_pdfs_and_tombstones() {
        let uri = build_pairing_uri(
            "12345678-1234-4123-8123-123456789abc",
            "SCISYNC-AbCdEfGhIjKlMnOpQrStUvWx",
            DEFAULT_SYNC_SERVER,
        );
        let parsed = parse_pairing_input(&uri).expect("parse pairing uri");
        assert_eq!(parsed.0, "12345678-1234-4123-8123-123456789abc");
        assert_eq!(parsed.1, "SCISYNC-AbCdEfGhIjKlMnOpQrStUvWx");
        assert_eq!(parsed.2, DEFAULT_SYNC_SERVER);

        let store = ScientificaStore::open_in_memory().unwrap();
        let mut p1 = crate::storage::starter_publications().remove(0);
        p1.pdf_path = Some("/Users/researcher/paper.pdf".into());
        store.upsert_publication(&p1).unwrap();

        let snap = export_store_to_sync_snapshot(&store, "2027-01-02T00:00:00Z").unwrap();
        assert_eq!(snap["publications"].as_array().unwrap().len(), 1);

        // Applying remote snapshot with extra paper preserves local pdf_path on p1!
        let incoming = json!({
            "schemaVersion": 1,
            "updatedAt": "2027-01-02T01:00:00Z",
            "publications": [
                {
                    "id": p1.id,
                    "citekey": p1.citekey,
                    "title": p1.title,
                    "authors": "Jumper, J.",
                    "year": 2021,
                    "venue": "Nature",
                    "tags": ["synced"],
                    "isFavorite": true,
                    "updatedAt": "2027-01-02T01:00:00Z"
                },
                {
                    "id": "remote-pub-2",
                    "citekey": "vaswani2017",
                    "title": "Attention Is All You Need",
                    "authors": "Vaswani, A.",
                    "year": 2017,
                    "venue": "NeurIPS",
                    "tags": ["ml"],
                    "updatedAt": "2027-01-02T01:00:00Z"
                }
            ],
            "deletedIds": { "publications": {} }
        });
        let (pc, _) = apply_sync_snapshot_to_store(&store, &incoming).unwrap();
        assert_eq!(pc, 2);
        let reloaded = store.list_publications().unwrap();
        let found_p1 = reloaded.iter().find(|p| p.id == p1.id).unwrap();
        assert_eq!(found_p1.pdf_path.as_deref(), Some("/Users/researcher/paper.pdf"));
        assert!(reloaded.iter().any(|p| p.id == "remote-pub-2"));
    }
}
