// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Research Integrity: RFC-6234 SHA-256 ELN Witnessing, PRISMA 2020 (Cohen's Kappa + SVG),
// GRIM Granularity Test, Peer Review Rebuttals (LaTeX-escaped) & Full .scientifica-pack Export/Import/Verify.

use crate::citations::{export_bibtex, Publication};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

// MARK: - Pure-Rust RFC 6234 SHA-256

pub fn sha256_hex(data: &[u8]) -> String {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ];
    let bit_len = (data.len() as u64) * 8;
    let mut msg = data.to_vec();
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in msg.chunks_exact(64) {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[4 * i],
                chunk[4 * i + 1],
                chunk[4 * i + 2],
                chunk[4 * i + 3],
            ]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16].wrapping_add(s0).wrapping_add(w[i - 7]).wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = hh
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }
        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
        h[5] = h[5].wrapping_add(f);
        h[6] = h[6].wrapping_add(g);
        h[7] = h[7].wrapping_add(hh);
    }
    h.iter().map(|v| format!("{:08x}", v)).collect()
}

/// Atomically writes `bytes` to `path` via a sibling temp file + `sync_all` + `rename`
/// so crash/disk-full or in-place transforms never truncate existing PDFs or `.bib` files.
pub fn write_file_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    use std::sync::atomic::{AtomicU64, Ordering};
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
    let parent = path.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or_else(|| Path::new("."));
    let fname = path.file_name().and_then(|s| s.to_str()).unwrap_or("scientifica.tmp");
    let tmp = parent.join(format!(".{}.{}.{}.tmp", fname, std::process::id(), seq));
    let mut f = fs::File::create(&tmp)?;
    if let Err(e) = f.write_all(bytes).and_then(|_| f.sync_all()) {
        let _ = fs::remove_file(&tmp);
        return Err(e);
    }
    drop(f);
    if let Err(e) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(e);
    }
    Ok(())
}

// MARK: - GRIM Mean Granularity Test

pub fn grim_test(mean: f64, n: usize, decimals: u32) -> (bool, f64) {
    if n == 0 || (n as u64) > (i64::MAX as u64) || !mean.is_finite() || decimals > 6 {
        return (false, 0.0);
    }
    let scale = 10f64.powi(decimals as i32);
    if (n as f64) >= scale {
        return (true, (mean * scale).round() / scale);
    }
    let target = mean * (n as f64);
    if target.abs() > (i64::MAX as f64 / 2.0) {
        return (false, mean);
    }
    let lo = target.floor() as i64;
    let hi = target.ceil() as i64;
    let half = 0.5 / scale + 1e-9;
    let mut ok = false;
    let mut best = (lo as f64) / (n as f64);
    let mut best_diff = f64::INFINITY;
    for c in [lo, hi] {
        let m = (c as f64) / (n as f64);
        let d = (m - mean).abs();
        if d < best_diff {
            best_diff = d;
            best = m;
        }
        if d <= half {
            ok = true;
        }
    }
    (ok, (best * scale).round() / scale)
}

// MARK: - PRISMA 2020 Systematic Review & Exact Cohen's Kappa

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum PrismaDecision {
    Pending,
    Include,
    Exclude,
    Maybe,
}

impl PrismaDecision {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Include => "include",
            Self::Exclude => "exclude",
            Self::Maybe => "maybe",
        }
    }

    pub fn from_str(s: &str) -> Self {
        match s.to_lowercase().as_str() {
            "include" => Self::Include,
            "exclude" => Self::Exclude,
            "maybe" => Self::Maybe,
            _ => Self::Pending,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScreeningRecord {
    pub id: String,
    pub publication_id: String,
    pub title: String,
    pub stage: String, // "Title/Abstract" | "Full-Text"
    pub reviewer_a: PrismaDecision,
    pub reviewer_b: PrismaDecision,
    pub exclusion_reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KappaResult {
    pub kappa: f64,
    pub agreement_percent: f64,
    pub paired_count: usize,
    pub conflicts: usize,
    pub maybe_count: usize,
    pub interpretation: &'static str,
}

pub fn cohens_kappa(records: &[ScreeningRecord]) -> KappaResult {
    let maybe_count = records
        .iter()
        .filter(|r| r.reviewer_a == PrismaDecision::Maybe || r.reviewer_b == PrismaDecision::Maybe)
        .count();
    let paired: Vec<&ScreeningRecord> = records
        .iter()
        .filter(|r| {
            matches!(r.reviewer_a, PrismaDecision::Include | PrismaDecision::Exclude)
                && matches!(r.reviewer_b, PrismaDecision::Include | PrismaDecision::Exclude)
        })
        .collect();
    let n = paired.len();
    if n == 0 {
        return KappaResult {
            kappa: 0.0,
            agreement_percent: 0.0,
            paired_count: 0,
            conflicts: maybe_count,
            maybe_count,
            interpretation: "Awaiting dual-reviewer votes",
        };
    }
    let mut a_inc_b_inc = 0.0;
    let mut a_inc_b_exc = 0.0;
    let mut a_exc_b_inc = 0.0;
    let mut a_exc_b_exc = 0.0;
    for r in &paired {
        match (r.reviewer_a, r.reviewer_b) {
            (PrismaDecision::Include, PrismaDecision::Include) => a_inc_b_inc += 1.0,
            (PrismaDecision::Include, PrismaDecision::Exclude) => a_inc_b_exc += 1.0,
            (PrismaDecision::Exclude, PrismaDecision::Include) => a_exc_b_inc += 1.0,
            (PrismaDecision::Exclude, PrismaDecision::Exclude) => a_exc_b_exc += 1.0,
            _ => {}
        }
    }
    let nf = n as f64;
    let po = (a_inc_b_inc + a_exc_b_exc) / nf;
    let p_a_inc = (a_inc_b_inc + a_inc_b_exc) / nf;
    let p_b_inc = (a_inc_b_inc + a_exc_b_inc) / nf;
    let p_a_exc = 1.0 - p_a_inc;
    let p_b_exc = 1.0 - p_b_inc;
    let pe = p_a_inc * p_b_inc + p_a_exc * p_b_exc;
    let kappa = if (1.0 - pe).abs() < 1e-12 {
        1.0
    } else {
        (po - pe) / (1.0 - pe)
    };
    let interpretation = match kappa {
        k if k < 0.0 => "Poor (< 0.00)",
        k if k <= 0.20 => "Slight (0.00–0.20)",
        k if k <= 0.40 => "Fair (0.21–0.40)",
        k if k <= 0.60 => "Moderate (0.41–0.60)",
        k if k <= 0.80 => "Substantial (0.61–0.80)",
        _ => "Almost Perfect (0.81–1.00)",
    };
    KappaResult {
        kappa,
        agreement_percent: po * 100.0,
        paired_count: n,
        conflicts: (a_inc_b_exc + a_exc_b_inc) as usize + maybe_count,
        maybe_count,
        interpretation,
    }
}

pub fn render_prisma_svg(identified: usize, screened: usize, excluded: usize, included: usize) -> String {
    format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" width="640" height="360">
  <rect width="640" height="360" fill="#ffffff"/>
  <g font-family="system-ui, -apple-system, sans-serif" fill="#222222" stroke="#b1b1b1" stroke-width="1.2">
    <rect x="40" y="24" width="240" height="56" rx="4" fill="#f8f8f8"/>
    <text x="160" y="48" text-anchor="middle" stroke="none" font-size="13" font-weight="600">Records Identified</text>
    <text x="160" y="68" text-anchor="middle" stroke="none" font-size="12" fill="#6e6e6e">n = {identified}</text>

    <line x1="160" y1="80" x2="160" y2="118"/>
    <rect x="40" y="118" width="240" height="56" rx="4" fill="#f8f8f8"/>
    <text x="160" y="142" text-anchor="middle" stroke="none" font-size="13" font-weight="600">Records Screened</text>
    <text x="160" y="162" text-anchor="middle" stroke="none" font-size="12" fill="#6e6e6e">n = {screened}</text>

    <line x1="280" y1="146" x2="360" y2="146"/>
    <rect x="360" y="118" width="240" height="56" rx="4" fill="#f3f3f3" stroke="#d31510"/>
    <text x="480" y="142" text-anchor="middle" stroke="none" font-size="13" font-weight="600">Records Excluded</text>
    <text x="480" y="162" text-anchor="middle" stroke="none" font-size="12" fill="#d31510">n = {excluded}</text>

    <line x1="160" y1="174" x2="160" y2="216"/>
    <rect x="40" y="216" width="240" height="62" rx="4" fill="#ffffff" stroke="#0265dc" stroke-width="1.8"/>
    <text x="160" y="243" text-anchor="middle" stroke="none" font-size="13" font-weight="600" fill="#0265dc">Studies Included in Synthesis</text>
    <text x="160" y="263" text-anchor="middle" stroke="none" font-size="12" fill="#222222">n = {included}</text>
  </g>
</svg>"##
    )
}

// MARK: - Electronic Lab Notebook (ELN) with Unambiguous JSON Canonical SHA-256 Witness Seal

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LabEntry {
    pub id: String,
    pub title: String,
    pub hypothesis: String,
    pub protocol: String,
    pub observations: String,
    pub parameters_json: String,
    pub status: String,
    pub sealed_sha256: Option<String>,
    pub sealed_at: Option<String>,
    pub updated_at: String,
}

impl LabEntry {
    pub fn canonical_payload(&self) -> String {
        serde_json::json!({
            "v": 2,
            "title": self.title,
            "hypothesis": self.hypothesis,
            "protocol": self.protocol,
            "observations": self.observations,
            "parameters_json": self.parameters_json,
        })
        .to_string()
    }

    pub fn compute_digest(&self) -> String {
        sha256_hex(self.canonical_payload().as_bytes())
    }

    pub fn seal(&mut self, timestamp: &str) {
        self.sealed_sha256 = Some(self.compute_digest());
        self.sealed_at = Some(timestamp.to_string());
    }

    pub fn verify_seal(&self) -> Option<bool> {
        self.sealed_sha256
            .as_ref()
            .map(|sealed| sealed == &self.compute_digest())
    }
}

// MARK: - Peer Review Point-by-Point Rebuttal (LaTeX-Safe)

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RebuttalItem {
    pub id: String,
    pub reviewer_code: String,
    pub severity: String,
    pub status: String,
    pub comment: String,
    pub response: String,
    pub citekeys: Vec<String>,
}

pub fn escape_latex(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() + 16);
    for ch in raw.chars() {
        match ch {
            '\\' => out.push_str("\\textbackslash{}"),
            '{' => out.push_str("\\{"),
            '}' => out.push_str("\\}"),
            '%' => out.push_str("\\%"),
            '&' => out.push_str("\\&"),
            '$' => out.push_str("\\$"),
            '#' => out.push_str("\\#"),
            '_' => out.push_str("\\_"),
            '^' => out.push_str("\\textasciicircum{}"),
            '~' => out.push_str("\\textasciitilde{}"),
            _ => out.push(ch),
        }
    }
    out
}

pub fn export_rebuttal_latex(manuscript_title: &str, items: &[RebuttalItem]) -> String {
    let mut out = format!(
        "% Response to Reviewers — {}\n\\section*{{Point-by-Point Response to Reviewers}}\n\n",
        escape_latex(manuscript_title)
    );
    for item in items {
        let cites = if item.citekeys.is_empty() {
            String::new()
        } else {
            format!(" \\cite{{{}}}", item.citekeys.join(","))
        };
        out.push_str(&format!(
            "\\subsection*{{{} ({} — {})}}\n\\begin{{quote}}\\textit{{{}}}\\end{{quote}}\n\\textbf{{Response:}} {}{}\n\n",
            escape_latex(&item.reviewer_code),
            escape_latex(&item.severity),
            escape_latex(&item.status),
            escape_latex(&item.comment),
            escape_latex(&item.response),
            cites
        ));
    }
    out
}

/// Generates a Markdown multi-paper Synthesis Digest grouped by highlight semantic color with (citekey, p. N) citations.
pub fn export_synthesis_digest_markdown(
    pubs: &[Publication],
    highlights: &[crate::storage::PdfHighlight],
) -> String {
    let pub_map: std::collections::HashMap<&str, &Publication> =
        pubs.iter().map(|p| (p.id.as_str(), p)).collect();
    let scoped: Vec<&crate::storage::PdfHighlight> = highlights
        .iter()
        .filter(|h| pub_map.contains_key(h.publication_id.as_str()))
        .collect();
    let pdf_count = pubs.iter().filter(|p| p.pdf_path.is_some()).count();

    let mut out = format!(
        "# Scientifica Multi-Paper Synthesis Digest\n\n- **Papers Synthesized:** {}\n- **Anchored Highlights:** {}\n- **Local PDFs Attached:** {}/{}\n\n## Included Papers\n",
        pubs.len(),
        scoped.len(),
        pdf_count,
        pubs.len()
    );
    for p in pubs {
        let doi_part = if p.doi.is_empty() {
            String::new()
        } else {
            format!(" · doi:{}", p.doi)
        };
        out.push_str(&format!(
            "- **[`{}`]** {} — {} ({}){}\n",
            p.citekey,
            p.title,
            p.authors_short(),
            p.year,
            doi_part
        ));
    }
    out.push('\n');

    if scoped.is_empty() {
        out.push_str("_No highlights recorded yet across these papers._\n");
        return out;
    }

    let buckets = [
        ("amber", "Key Findings (Amber)"),
        ("sage", "Methodology & Data (Sage)"),
        ("emerald", "Methodology & Data (Emerald)"),
        ("slate", "Background & Definitions (Slate)"),
        ("blue", "Equations & Quantitative Results (Blue)"),
        ("ochre", "Equations & Quantitative Results (Ochre)"),
        ("rose", "Limitations & Critiques (Rose)"),
        ("red", "Limitations & Critiques (Red)"),
    ];
    for (col, heading) in buckets {
        let items: Vec<&&crate::storage::PdfHighlight> =
            scoped.iter().filter(|h| h.color.eq_ignore_ascii_case(col)).collect();
        if items.is_empty() {
            continue;
        }
        out.push_str(&format!("## {} ({})\n\n", heading, items.len()));
        for h in items {
            if let Some(p) = pub_map.get(h.publication_id.as_str()) {
                out.push_str(&format!(
                    "- **({}, p. {})** \"{}\"\n",
                    p.citekey,
                    h.page_index + 1,
                    h.quote.trim().replace('\n', " ")
                ));
                if !h.note.trim().is_empty() {
                    out.push_str(&format!("  - _Note:_ {}\n", h.note.trim()));
                }
            }
        }
        out.push('\n');
    }
    out
}

// MARK: - Deterministic .scientifica-pack Export, Import & Cryptographic Audit

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackManifest {
    pub schema_version: u32,
    pub exported_by: String,
    pub contains_credentials: bool,
    pub paper_count: usize,
    pub eln_count: usize,
    pub prisma_count: usize,
    pub rebuttal_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResearchPackData {
    pub publications: Vec<Publication>,
    pub prisma_records: Vec<ScreeningRecord>,
    pub lab_entries: Vec<LabEntry>,
    pub rebuttals: Vec<RebuttalItem>,
}

fn sanitize_stem(raw: &str, fallback: &str) -> String {
    let clean: String = raw
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .take(64)
        .collect();
    let trimmed = clean.trim_matches('_');
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn export_research_pack(dir: &Path, pack: &ResearchPackData) -> Result<PackManifest, String> {
    let papers_dir = dir.join("papers");
    let eln_dir = dir.join("lab-notebook");
    fs::create_dir_all(&papers_dir).map_err(|e| format!("Failed creating papers dir: {}", e))?;
    fs::create_dir_all(&eln_dir).map_err(|e| format!("Failed creating lab-notebook dir: {}", e))?;

    let mut used_paper_stems = std::collections::HashSet::new();
    for (idx, p) in pack.publications.iter().enumerate() {
        let base_stem = sanitize_stem(&p.citekey, &format!("paper_{}", idx + 1));
        let mut stem = base_stem.clone();
        let mut dup = 2usize;
        while !used_paper_stems.insert(stem.to_lowercase()) {
            stem = format!("{}_{}", base_stem, dup);
            dup += 1;
        }
        let path = papers_dir.join(format!("{}.json", stem));
        let json = serde_json::to_string_pretty(p).map_err(|e| e.to_string())?;
        fs::write(path, json).map_err(|e| e.to_string())?;
    }

    let mut used_eln_stems = std::collections::HashSet::new();
    for (idx, e) in pack.lab_entries.iter().enumerate() {
        let base_stem = sanitize_stem(&e.id, &format!("eln_{}", idx + 1));
        let mut stem = base_stem.clone();
        let mut dup = 2usize;
        while !used_eln_stems.insert(stem.to_lowercase()) {
            stem = format!("{}_{}", base_stem, dup);
            dup += 1;
        }
        let path = eln_dir.join(format!("{}.json", stem));
        let json = serde_json::to_string_pretty(e).map_err(|e| e.to_string())?;
        fs::write(path, json).map_err(|e| e.to_string())?;
    }

    fs::write(dir.join("references.bib"), export_bibtex(&pack.publications))
        .map_err(|e| e.to_string())?;
    fs::write(
        dir.join("prisma-screening.json"),
        serde_json::to_string_pretty(&pack.prisma_records).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    fs::write(
        dir.join("rebuttals.json"),
        serde_json::to_string_pretty(&pack.rebuttals).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;

    let manifest = PackManifest {
        schema_version: 1,
        exported_by: format!("scientifica-core/{}", env!("CARGO_PKG_VERSION")),
        contains_credentials: false,
        paper_count: pack.publications.len(),
        eln_count: pack.lab_entries.len(),
        prisma_count: pack.prisma_records.len(),
        rebuttal_count: pack.rebuttals.len(),
    };
    fs::write(
        dir.join("manifest.json"),
        serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    Ok(manifest)
}

pub fn import_research_pack(dir: &Path) -> Result<(PackManifest, ResearchPackData), String> {
    let manifest_raw = fs::read_to_string(dir.join("manifest.json"))
        .map_err(|e| format!("Not a valid .scientifica-pack (missing manifest.json): {}", e))?;
    let manifest: PackManifest = serde_json::from_str(&manifest_raw)
        .map_err(|e| format!("Invalid manifest.json schema: {}", e))?;
    if manifest.contains_credentials {
        return Err("Refusing to import pack flagged containsCredentials=true".into());
    }

    let mut publications = Vec::new();
    if let Ok(rd) = fs::read_dir(dir.join("papers")) {
        for entry in rd.flatten() {
            if entry.path().extension().and_then(|s| s.to_str()) == Some("json") {
                let raw = fs::read_to_string(entry.path()).map_err(|e| e.to_string())?;
                let p: Publication = serde_json::from_str(&raw)
                    .map_err(|e| format!("Invalid paper JSON {}: {}", entry.path().display(), e))?;
                publications.push(p);
            }
        }
    }

    let mut lab_entries = Vec::new();
    if let Ok(rd) = fs::read_dir(dir.join("lab-notebook")) {
        for entry in rd.flatten() {
            if entry.path().extension().and_then(|s| s.to_str()) == Some("json") {
                let raw = fs::read_to_string(entry.path()).map_err(|e| e.to_string())?;
                let e_obj: LabEntry = serde_json::from_str(&raw)
                    .map_err(|e| format!("Invalid ELN JSON {}: {}", entry.path().display(), e))?;
                lab_entries.push(e_obj);
            }
        }
    }

    let prisma_records: Vec<ScreeningRecord> = fs::read_to_string(dir.join("prisma-screening.json"))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    let rebuttals: Vec<RebuttalItem> = fs::read_to_string(dir.join("rebuttals.json"))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();

    Ok((
        manifest,
        ResearchPackData {
            publications,
            prisma_records,
            lab_entries,
            rebuttals,
        },
    ))
}

pub fn inspect_research_pack(dir: &Path) -> Result<String, String> {
    let (manifest, data) = import_research_pack(dir)?;
    let sealed_total = data.lab_entries.iter().filter(|e| e.sealed_sha256.is_some()).count();
    let sealed_ok = data.lab_entries.iter().filter(|e| e.verify_seal() == Some(true)).count();
    let tampered = sealed_total.saturating_sub(sealed_ok);
    if tampered > 0 {
        return Err(format!(
            "Scientifica Pack INTEGRITY FAILURE: {} of {} sealed ELN entries tampered!",
            tampered, sealed_total
        ));
    }
    Ok(format!(
        "Scientifica Pack OK (schema v{}): {} papers, {} ELN entries ({} SHA-256 seals verified), {} PRISMA, {} rebuttals, credentials_excluded={}",
        manifest.schema_version,
        data.publications.len(),
        data.lab_entries.len(),
        sealed_ok,
        data.prisma_records.len(),
        data.rebuttals.len(),
        !manifest.contains_credentials
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha256_and_eln_tamper_detection_verify() {
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        let mut entry = LabEntry {
            id: "eln-1".into(),
            title: "Cryo-EM Grid Screening".into(),
            hypothesis: "Blotting 3.5s yields vitreous ice < 40 nm".into(),
            protocol: "Vitrobot Mark IV, 4 C, 100% RH".into(),
            observations: "Uniform monolayer in 78% of squares".into(),
            parameters_json: r#"{"blot_s":3.5,"temp_c":4}"#.into(),
            status: "Completed".into(),
            sealed_sha256: None,
            sealed_at: None,
            updated_at: "2026-12-29".into(),
        };
        assert_eq!(entry.verify_seal(), None);
        entry.seal("2026-12-29T15:00:00Z");
        assert_eq!(entry.verify_seal(), Some(true));
        entry.observations.push_str(" (edited post-seal)");
        assert_eq!(entry.verify_seal(), Some(false));
    }

    #[test]
    fn grim_rejects_zero_n_and_latex_escapes_specials() {
        assert!(!grim_test(0.0, 0, 2).0);
        assert!(!grim_test(3.45, 18, 2).0);
        assert!(grim_test(3.44, 18, 2).0);

        let tex = export_rebuttal_latex(
            "Test 50% & I^2",
            &[RebuttalItem {
                id: "r1".into(),
                reviewer_code: "R1.1".into(),
                severity: "Major".into(),
                status: "Drafted".into(),
                comment: "Report I^2 and 52.1%".into(),
                response: "Added tau_2 & 52.1%.".into(),
                citekeys: vec!["smith2024".into()],
            }],
        );
        assert!(tex.contains("52.1\\%"));
        assert!(tex.contains("I\\textasciicircum{}2"));
        assert!(tex.contains("tau\\_2"));
    }

    #[test]
    fn research_pack_export_import_and_tamper_audit_verify() {
        let tmp = std::env::temp_dir().join(format!("scientifica-pack-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let mut eln = LabEntry {
            id: "../evil/path".into(),
            title: "Bench Test".into(),
            hypothesis: "H".into(),
            protocol: "P".into(),
            observations: "O".into(),
            parameters_json: "{}".into(),
            status: "Sealed".into(),
            sealed_sha256: None,
            sealed_at: None,
            updated_at: "2026-12-29".into(),
        };
        eln.seal("2026-12-29T00:00:00Z");
        let pack = ResearchPackData {
            publications: crate::storage::starter_publications(),
            prisma_records: crate::storage::starter_prisma(),
            lab_entries: vec![eln],
            rebuttals: vec![],
        };
        export_research_pack(&tmp, &pack).unwrap();
        let report = inspect_research_pack(&tmp).unwrap();
        assert!(report.contains("4 papers"));
        assert!(report.contains("1 SHA-256 seals verified"));
        let _ = fs::remove_dir_all(&tmp);

        let pubs = crate::storage::starter_publications();
        let digest = export_synthesis_digest_markdown(
            &pubs,
            &[crate::storage::PdfHighlight {
                id: "h1".into(),
                publication_id: pubs[0].id.clone(),
                page_index: 2,
                color: "amber".into(),
                quote: "Atomic accuracy achieved across CASP14.".into(),
                note: "Key figure".into(),
                created_at: "2026-12-31".into(),
            }],
        );
        assert!(digest.contains("Key Findings (Amber) (1)"));
        assert!(digest.contains(&format!("({}, p. 3)", pubs[0].citekey)));
    }
}
