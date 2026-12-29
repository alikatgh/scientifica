// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Research Integrity, Pure-Rust RFC-6234 SHA-256 ELN Witnessing, PRISMA 2020 (Cohen's Kappa + SVG),
// GRIM Granularity Test, Peer Review Rebuttals & .scientifica-pack Verification.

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

// MARK: - GRIM Mean Granularity Test

pub fn grim_test(mean: f64, n: usize, decimals: u32) -> (bool, f64) {
    let scale = 10f64.powi(decimals as i32);
    if n == 0 || (n as f64) >= scale {
        return (true, mean);
    }
    let target = mean * (n as f64);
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
    pub interpretation: &'static str,
}

pub fn cohens_kappa(records: &[ScreeningRecord]) -> KappaResult {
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
            conflicts: 0,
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
        conflicts: (a_inc_b_exc + a_exc_b_inc) as usize,
        interpretation,
    }
}

pub fn render_prisma_svg(identified: usize, screened: usize, excluded: usize, included: usize) -> String {
    format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" width="640" height="360">
  <rect width="640" height="360" fill="#f6f5f0"/>
  <g font-family="system-ui, -apple-system, sans-serif" fill="#12161d" stroke="#12161d" stroke-width="1.2">
    <rect x="40" y="24" width="240" height="56" rx="4" fill="#ffffff"/>
    <text x="160" y="48" text-anchor="middle" stroke="none" font-size="13" font-weight="600">Records Identified</text>
    <text x="160" y="68" text-anchor="middle" stroke="none" font-size="12" fill="#4f5866">n = {identified}</text>

    <line x1="160" y1="80" x2="160" y2="118"/>
    <rect x="40" y="118" width="240" height="56" rx="4" fill="#ffffff"/>
    <text x="160" y="142" text-anchor="middle" stroke="none" font-size="13" font-weight="600">Records Screened</text>
    <text x="160" y="162" text-anchor="middle" stroke="none" font-size="12" fill="#4f5866">n = {screened}</text>

    <line x1="280" y1="146" x2="360" y2="146"/>
    <rect x="360" y="118" width="240" height="56" rx="4" fill="#eeece5"/>
    <text x="480" y="142" text-anchor="middle" stroke="none" font-size="13" font-weight="600">Records Excluded</text>
    <text x="480" y="162" text-anchor="middle" stroke="none" font-size="12" fill="#735147">n = {excluded}</text>

    <line x1="160" y1="174" x2="160" y2="216"/>
    <rect x="40" y="216" width="240" height="62" rx="4" fill="#ffffff" stroke="#284b7a" stroke-width="1.8"/>
    <text x="160" y="243" text-anchor="middle" stroke="none" font-size="13" font-weight="600" fill="#284b7a">Studies Included in Synthesis</text>
    <text x="160" y="263" text-anchor="middle" stroke="none" font-size="12" fill="#12161d">n = {included}</text>
  </g>
</svg>"##
    )
}

// MARK: - Electronic Lab Notebook (ELN) with Tamper-Evident SHA-256 Witness Seal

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
        format!(
            "v1|title={}|hypothesis={}|protocol={}|observations={}|params={}",
            self.title, self.hypothesis, self.protocol, self.observations, self.parameters_json
        )
    }

    pub fn compute_digest(&self) -> String {
        sha256_hex(self.canonical_payload().as_bytes())
    }

    pub fn seal(&mut self, timestamp: &str) {
        self.sealed_sha256 = Some(self.compute_digest());
        self.sealed_at = Some(timestamp.to_string());
    }

    /// Returns None if unsealed, Some(true) if intact, Some(false) if tampered post-seal.
    pub fn verify_seal(&self) -> Option<bool> {
        self.sealed_sha256
            .as_ref()
            .map(|sealed| sealed == &self.compute_digest())
    }
}

// MARK: - Peer Review Point-by-Point Rebuttal

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RebuttalItem {
    pub id: String,
    pub reviewer_code: String, // e.g. "R1.1"
    pub severity: String,      // "Major" | "Minor"
    pub status: String,        // "Open" | "Drafted" | "Resolved"
    pub comment: String,
    pub response: String,
    pub citekeys: Vec<String>,
}

pub fn export_rebuttal_latex(manuscript_title: &str, items: &[RebuttalItem]) -> String {
    let mut out = format!(
        "% Response to Reviewers — {}\n\\section*{{Point-by-Point Response to Reviewers}}\n\n",
        manuscript_title
    );
    for item in items {
        let cites = if item.citekeys.is_empty() {
            String::new()
        } else {
            format!(" \\cite{{{}}}", item.citekeys.join(","))
        };
        out.push_str(&format!(
            "\\subsection*{{{} ({} — {})}}\n\\begin{{quote}}\\textit{{{}}}\\end{{quote}}\n\\textbf{{Response:}} {}{}\n\n",
            item.reviewer_code, item.severity, item.status, item.comment, item.response, cites
        ));
    }
    out
}

// MARK: - .scientifica-pack Inspector

pub fn inspect_research_pack(dir: &Path) -> Result<String, String> {
    let manifest_path = dir.join("manifest.json");
    let manifest = fs::read_to_string(&manifest_path)
        .map_err(|e| format!("Not a valid .scientifica-pack (missing manifest.json): {}", e))?;
    let papers_count = fs::read_dir(dir.join("papers"))
        .map(|rd| {
            rd.filter_map(Result::ok)
                .filter(|e| e.path().extension().and_then(|s| s.to_str()) == Some("json"))
                .count()
        })
        .unwrap_or(0);
    let eln_count = fs::read_dir(dir.join("lab-notebook"))
        .map(|rd| {
            rd.filter_map(Result::ok)
                .filter(|e| e.path().extension().and_then(|s| s.to_str()) == Some("json"))
                .count()
        })
        .unwrap_or(0);
    let no_creds = manifest.contains("\"containsCredentials\" : false")
        || manifest.contains("\"containsCredentials\":false")
        || manifest.contains("\"containsCredentials\": false");
    Ok(format!(
        "Scientifica Pack OK: {} paper JSONs, {} ELN entries, credentials_excluded={}",
        papers_count, eln_count, no_creds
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
    fn prisma_kappa_and_grim_verify() {
        let recs = vec![
            ScreeningRecord {
                id: "1".into(),
                publication_id: "p1".into(),
                title: "A".into(),
                stage: "Title/Abstract".into(),
                reviewer_a: PrismaDecision::Include,
                reviewer_b: PrismaDecision::Include,
                exclusion_reason: String::new(),
            },
            ScreeningRecord {
                id: "2".into(),
                publication_id: "p2".into(),
                title: "B".into(),
                stage: "Title/Abstract".into(),
                reviewer_a: PrismaDecision::Exclude,
                reviewer_b: PrismaDecision::Exclude,
                exclusion_reason: "Wrong population".into(),
            },
        ];
        let k = cohens_kappa(&recs);
        assert!((k.kappa - 1.0).abs() < 1e-9);
        assert_eq!(k.conflicts, 0);

        let (ok_bad, _) = grim_test(3.45, 18, 2);
        assert!(!ok_bad);
        let (ok_good, _) = grim_test(3.44, 18, 2);
        assert!(ok_good);
    }
}
