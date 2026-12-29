// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room, zero-dependency pure Rust scientific core for Linux HPC clusters, Windows & macOS.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;

// MARK: - Pure-Rust RFC 6234 SHA-256 (for ELN Witness Verification & Sealing on Air-Gapped Linux)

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
            w[i] = u32::from_be_bytes([chunk[4 * i], chunk[4 * i + 1], chunk[4 * i + 2], chunk[4 * i + 3]]);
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
            let temp1 = hh.wrapping_add(s1).wrapping_add(ch).wrapping_add(K[i]).wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            hh = g; g = f; f = e;
            e = d.wrapping_add(temp1);
            d = c; c = b; b = a;
            a = temp1.wrapping_add(temp2);
        }
        h[0] = h[0].wrapping_add(a); h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c); h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e); h[5] = h[5].wrapping_add(f);
        h[6] = h[6].wrapping_add(g); h[7] = h[7].wrapping_add(hh);
    }
    h.iter().map(|v| format!("{:08x}", v)).collect()
}

// MARK: - Chemistry Molar Mass Formula Parser (Parentheses + Hydrates)

fn atomic_weight(sym: &str) -> Option<f64> {
    Some(match sym {
        "H" => 1.008, "He" => 4.002602, "Li" => 6.94, "Be" => 9.012183, "B" => 10.81,
        "C" => 12.011, "N" => 14.007, "O" => 15.999, "F" => 18.998403, "Ne" => 20.1797,
        "Na" => 22.989769, "Mg" => 24.305, "Al" => 26.981539, "Si" => 28.085, "P" => 30.973762,
        "S" => 32.06, "Cl" => 35.45, "Ar" => 39.948, "K" => 39.0983, "Ca" => 40.078,
        "Ti" => 47.867, "Cr" => 51.9961, "Mn" => 54.938044, "Fe" => 55.845, "Co" => 58.933194,
        "Ni" => 58.6934, "Cu" => 63.546, "Zn" => 65.38, "As" => 74.921595, "Se" => 78.971,
        "Br" => 79.904, "Ag" => 107.8682, "Cd" => 112.414, "Sn" => 118.71, "I" => 126.90447,
        "Ba" => 137.327, "W" => 183.84, "Pt" => 195.084, "Au" => 196.966569, "Hg" => 200.592,
        "Pb" => 207.2, "U" => 238.02891,
        _ => return None,
    })
}

pub fn formula_molar_mass(formula: &str) -> Option<(f64, HashMap<String, usize>)> {
    let normalized = formula.trim().replace('·', ".").replace('*', ".");
    if normalized.is_empty() { return None; }
    let mut total: HashMap<String, usize> = HashMap::new();
    for seg in normalized.split('.') {
        let s = seg.trim();
        if s.is_empty() { continue; }
        let chars: Vec<char> = s.chars().collect();
        let mut idx = 0usize;
        let mut lead = 0usize;
        while idx < chars.len() && chars[idx].is_ascii_digit() {
            lead = lead * 10 + (chars[idx] as usize - '0' as usize);
            idx += 1;
        }
        let mult = if lead > 0 { lead } else { 1 };
        let parsed = parse_segment(&chars[idx..])?;
        for (k, v) in parsed {
            *total.entry(k).or_insert(0) += v * mult;
        }
    }
    if total.is_empty() { return None; }
    let mut mass = 0.0;
    for (sym, cnt) in &total {
        mass += atomic_weight(sym)? * (*cnt as f64);
    }
    Some((mass, total))
}

fn parse_segment(chars: &[char]) -> Option<HashMap<String, usize>> {
    let mut i = 0usize;
    let mut stack: Vec<HashMap<String, usize>> = vec![HashMap::new()];
    let read_int = |idx: &mut usize| -> usize {
        let mut v = 0usize;
        while *idx < chars.len() && chars[*idx].is_ascii_digit() {
            v = v * 10 + (chars[*idx] as usize - '0' as usize);
            *idx += 1;
        }
        if v > 0 { v } else { 1 }
    };
    while i < chars.len() {
        let ch = chars[i];
        if ch == '(' || ch == '[' {
            stack.push(HashMap::new());
            i += 1;
        } else if ch == ')' || ch == ']' {
            if stack.len() <= 1 { return None; }
            i += 1;
            let m = read_int(&mut i);
            let group = stack.pop()?;
            let top = stack.last_mut()?;
            for (k, v) in group {
                *top.entry(k).or_insert(0) += v * m;
            }
        } else if ch.is_ascii_uppercase() {
            let mut sym = String::new();
            sym.push(ch);
            i += 1;
            while i < chars.len() && chars[i].is_ascii_lowercase() {
                sym.push(chars[i]);
                i += 1;
            }
            atomic_weight(&sym)?;
            let cnt = read_int(&mut i);
            let top = stack.last_mut()?;
            *top.entry(sym).or_insert(0) += cnt;
        } else {
            return None;
        }
    }
    if stack.len() == 1 { stack.pop() } else { None }
}

// MARK: - Biostatistics (Welch t, Cohen's d, DerSimonian-Laird Meta-Analysis + ASCII Forest Plot, GRIM)

#[derive(Debug, Clone, PartialEq)]
pub struct WelchResult {
    pub t: f64,
    pub df: f64,
    pub cohens_d: f64,
    pub hedges_g: f64,
    pub mean_a: f64,
    pub mean_b: f64,
}

pub fn welch_t_test(a: &[f64], b: &[f64]) -> Option<WelchResult> {
    if a.len() < 2 || b.len() < 2 { return None; }
    let na = a.len() as f64;
    let nb = b.len() as f64;
    let ma = a.iter().sum::<f64>() / na;
    let mb = b.iter().sum::<f64>() / nb;
    let va = a.iter().map(|x| (x - ma).powi(2)).sum::<f64>() / (na - 1.0);
    let vb = b.iter().map(|x| (x - mb).powi(2)).sum::<f64>() / (nb - 1.0);
    let se = (va / na + vb / nb).sqrt();
    if se <= 0.0 { return None; }
    let t = (ma - mb) / se;
    let num = (va / na + vb / nb).powi(2);
    let den = (va / na).powi(2) / (na - 1.0) + (vb / nb).powi(2) / (nb - 1.0);
    let df = if den > 0.0 { num / den } else { na + nb - 2.0 };
    let pooled = (((na - 1.0) * va + (nb - 1.0) * vb) / (na + nb - 2.0)).sqrt();
    let d = (ma - mb) / pooled;
    let j = 1.0 - (3.0 / (4.0 * (na + nb - 2.0) - 1.0));
    Some(WelchResult { t, df, cohens_d: d, hedges_g: d * j, mean_a: ma, mean_b: mb })
}

#[derive(Debug, Clone)]
pub struct MetaStudy {
    pub label: String,
    pub effect: f64,
    pub se: f64,
}

#[derive(Debug, Clone)]
pub struct MetaResult {
    pub random_effect: f64,
    pub random_se: f64,
    pub ci_low: f64,
    pub ci_high: f64,
    pub q: f64,
    pub i2_percent: f64,
    pub tau2: f64,
}

pub fn dersimonian_laird(studies: &[MetaStudy]) -> Option<MetaResult> {
    if studies.len() < 2 { return None; }
    let w: Vec<f64> = studies.iter().map(|s| 1.0 / (s.se * s.se)).collect();
    let sum_w: f64 = w.iter().sum();
    let sum_w2: f64 = w.iter().map(|x| x * x).sum();
    let fe: f64 = w.iter().zip(studies).map(|(wi, s)| wi * s.effect).sum::<f64>() / sum_w;
    let q: f64 = w.iter().zip(studies).map(|(wi, s)| wi * (s.effect - fe).powi(2)).sum();
    let df = (studies.len() - 1) as f64;
    let c = sum_w - (sum_w2 / sum_w);
    let tau2 = if c > 0.0 { ((q - df) / c).max(0.0) } else { 0.0 };
    let i2 = if q > 0.0 { (((q - df) / q) * 100.0).max(0.0) } else { 0.0 };

    let rw: Vec<f64> = studies.iter().map(|s| 1.0 / (s.se * s.se + tau2)).collect();
    let sum_rw: f64 = rw.iter().sum();
    let re = rw.iter().zip(studies).map(|(wi, s)| wi * s.effect).sum::<f64>() / sum_rw;
    let rse = (1.0 / sum_rw).sqrt();
    Some(MetaResult {
        random_effect: re,
        random_se: rse,
        ci_low: re - 1.959964 * rse,
        ci_high: re + 1.959964 * rse,
        q,
        i2_percent: i2,
        tau2,
    })
}

pub fn render_ascii_forest_plot(studies: &[MetaStudy], res: &MetaResult) -> String {
    let mut lo = res.ci_low.min(0.0);
    let mut hi = res.ci_high.max(0.0);
    for s in studies {
        lo = lo.min(s.effect - 1.96 * s.se);
        hi = hi.max(s.effect + 1.96 * s.se);
    }
    let span = (hi - lo).max(0.01);
    let width = 36usize;
    let pos = |v: f64| -> usize { (((v - lo) / span) * (width as f64)).round().clamp(0.0, width as f64) as usize };
    let zero_col = pos(0.0);

    let mut out = String::new();
    out.push_str(&format!("{:<18} | {:<37} | ES [95% CI]\n", "Study", "Forest Plot (| = 0)"));
    out.push_str(&"-".repeat(78));
    out.push('\n');
    for s in studies {
        let mut bar = vec![' '; width + 1];
        bar[zero_col] = '|';
        let a = pos(s.effect - 1.96 * s.se);
        let b = pos(s.effect + 1.96 * s.se);
        let m = pos(s.effect);
        for c in a..=b { bar[c] = '-'; }
        bar[m] = '#';
        let bar_str: String = bar.into_iter().collect();
        out.push_str(&format!("{:<18} | {} | {:+.2} [{:+.2}, {:+.2}]\n", &s.label[..s.label.len().min(18)], bar_str, s.effect, s.effect - 1.96 * s.se, s.effect + 1.96 * s.se));
    }
    let mut pooled = vec![' '; width + 1];
    pooled[zero_col] = '|';
    for c in pos(res.ci_low)..=pos(res.ci_high) { pooled[c] = '='; }
    pooled[pos(res.random_effect)] = '<';
    let p_str: String = pooled.into_iter().collect();
    out.push_str(&format!("{:<18} | {} | {:+.2} [{:+.2}, {:+.2}]\n", "Pooled (DL-RE)", p_str, res.random_effect, res.ci_low, res.ci_high));
    out.push_str(&format!("Heterogeneity: Q = {:.2}, I^2 = {:.1}%, tau^2 = {:.4}\n", res.q, res.i2_percent, res.tau2));
    out
}

pub fn grim_test(mean: f64, n: usize, decimals: u32) -> (bool, f64) {
    let scale = 10f64.powi(decimals as i32);
    if (n as f64) >= scale {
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
        if d < best_diff { best_diff = d; best = m; }
        if d <= half { ok = true; }
    }
    (ok, (best * scale).round() / scale)
}

// MARK: - Genomics & Unit Conversions

pub fn dna_summary(raw: &str) -> Option<(usize, f64, String, f64)> {
    let seq: String = raw.to_uppercase().chars().filter(|c| matches!(c, 'A' | 'T' | 'G' | 'C')).collect();
    if seq.is_empty() { return None; }
    let gc = seq.chars().filter(|&c| c == 'G' || c == 'C').count() as f64 * 100.0 / (seq.len() as f64);
    let rev: String = seq.chars().rev().map(|c| match c { 'A' => 'T', 'T' => 'A', 'G' => 'C', 'C' => 'G', _ => 'N' }).collect();
    let tm = 81.5 + 16.6 * 0.05f64.log10() + 0.41 * gc - (675.0 / (seq.len() as f64));
    Some((seq.len(), gc, rev, tm))
}

pub fn convert_units(val: f64, from: &str, to: &str) -> Option<f64> {
    match (from.to_lowercase().as_str(), to.to_lowercase().as_str()) {
        ("c", "k") => Some(val + 273.15),
        ("k", "c") => Some(val - 273.15),
        ("c", "f") => Some(val * 9.0 / 5.0 + 32.0),
        ("f", "c") => Some((val - 32.0) * 5.0 / 9.0),
        ("nm", "ev") if val > 0.0 => Some(1239.8419843320026 / val),
        ("ev", "nm") if val > 0.0 => Some(1239.8419843320026 / val),
        ("ev", "kj/mol") => Some(val * 96.48533212),
        ("kj/mol", "ev") => Some(val / 96.48533212),
        ("atm", "torr") | ("atm", "mmhg") => Some(val * 760.0),
        ("atm", "pa") => Some(val * 101_325.0),
        _ => None,
    }
}

// MARK: - BibTeX Audit & .scientifica-pack Inspection

pub fn audit_bibtex(content: &str) -> Vec<String> {
    let mut issues = Vec::new();
    let mut keys = HashSet::new();
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('@') {
            if let Some(open) = trimmed.find('{') {
                if let Some(comma) = trimmed[open + 1..].find(',') {
                    let key = trimmed[open + 1..open + 1 + comma].trim();
                    if key.is_empty() {
                        issues.push("Empty BibTeX citekey detected.".to_string());
                    } else if !keys.insert(key.to_string()) {
                        issues.push(format!("Duplicate BibTeX citekey: {}", key));
                    }
                }
            }
        }
    }
    let opens = content.chars().filter(|&c| c == '{').count();
    let closes = content.chars().filter(|&c| c == '}').count();
    if opens != closes {
        issues.push(format!("Unbalanced braces in BibTeX file: {} '{{' vs {} '}}'.", opens, closes));
    }
    issues
}

pub fn inspect_research_pack(dir: &Path) -> Result<String, String> {
    let manifest_path = dir.join("manifest.json");
    let manifest = fs::read_to_string(&manifest_path)
        .map_err(|e| format!("Not a valid .scientifica-pack (missing manifest.json): {}", e))?;
    let papers_count = fs::read_dir(dir.join("papers"))
        .map(|rd| rd.filter_map(Result::ok).filter(|e| e.path().extension().and_then(|s| s.to_str()) == Some("json")).count())
        .unwrap_or(0);
    let eln_count = fs::read_dir(dir.join("lab-notebook"))
        .map(|rd| rd.filter_map(Result::ok).filter(|e| e.path().extension().and_then(|s| s.to_str()) == Some("json")).count())
        .unwrap_or(0);
    let no_creds = manifest.contains("\"containsCredentials\" : false") || manifest.contains("\"containsCredentials\":false") || manifest.contains("\"containsCredentials\": false");
    Ok(format!(
        "Scientifica Pack OK: {} paper JSONs, {} ELN entries, credentials_excluded={}",
        papers_count, eln_count, no_creds
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha256_matches_rfc6234_vector() {
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn formula_parser_matches_swift_and_kotlin_engines() {
        let (mass, _) = formula_molar_mass("CuSO4·5H2O").unwrap();
        assert!((mass - 249.68).abs() < 0.1);
        let (caoh2, _) = formula_molar_mass("Ca(OH)2").unwrap();
        assert!((caoh2 - 74.093).abs() < 0.05);
    }

    #[test]
    fn biostats_grim_and_forest_plot_verify() {
        let w = welch_t_test(&[12.0, 13.0, 14.0], &[9.0, 10.0, 11.0]).unwrap();
        assert!(w.t > 2.5 && w.cohens_d > 2.0);

        let (pass_fail, _) = grim_test(3.45, 18, 2);
        assert!(!pass_fail);
        let (pass_ok, _) = grim_test(3.44, 18, 2);
        assert!(pass_ok);

        let studies = vec![
            MetaStudy { label: "Chen 2022".into(), effect: 0.42, se: 0.14 },
            MetaStudy { label: "Patel 2023".into(), effect: 0.58, se: 0.18 },
        ];
        let meta = dersimonian_laird(&studies).unwrap();
        let ascii = render_ascii_forest_plot(&studies, &meta);
        assert!(ascii.contains("Pooled (DL-RE)"));
        assert!((convert_units(532.0, "nm", "eV").unwrap() - 2.3305).abs() < 0.01);
    }

    #[test]
    fn bibtex_audit_detects_duplicates_and_dna_revcomp() {
        let issues = audit_bibtex("@article{k1, title={A}}\n@article{k1, title={B}}");
        assert_eq!(issues.len(), 1);
        let (_, _, rev, _) = dna_summary("ATGCGATC").unwrap();
        assert_eq!(rev, "GATCGCAT");
    }
}
