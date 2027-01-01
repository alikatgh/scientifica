// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Quiet ⌘K / Ctrl+K Scientific Omni-Palette Evaluator & 510+ Capability Catalog.

use crate::chemistry::{dilution_v1, formula_molar_mass, lookup_buffer, lookup_element, rpm_to_rcf};
use crate::genomics::{dna_summary, lookup_enzyme, qpcr_ddct_fold_change, translate_codon};
use crate::integrity::grim_test;
use crate::manuscript::grimmer_test;
use crate::physics::{convert_units, lookup_constant};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OmniAnswer {
    pub category: String,
    pub headline: String,
    pub detail: String,
    pub copy_value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OmniCommandItem {
    pub id: &'static str,
    pub title: &'static str,
    pub subtitle: &'static str,
    pub category: &'static str,
    pub sample_query: &'static str,
}

pub const OMNI_STARTER_COMMANDS: &[OmniCommandItem] = &[
    OmniCommandItem { id: "mw", title: "Molar Mass & Composition", subtitle: "Supports nested groups & hydrates (e.g. MW CuSO4·5H2O)", category: "Chemistry", sample_query: "MW CuSO4·5H2O" },
    OmniCommandItem { id: "unit-photon", title: "Spectroscopy nm ↔ eV", subtitle: "Exact CODATA 2022 hc/λ photon energy conversion", category: "Physics", sample_query: "532 nm to eV" },
    OmniCommandItem { id: "unit-temp", title: "Temperature °C ↔ K ↔ °F", subtitle: "Instant thermodynamic scale conversion", category: "Physics", sample_query: "37 C to K" },
    OmniCommandItem { id: "grim", title: "GRIM Mean Granularity Audit", subtitle: "Detect mathematically impossible integer-scale means", category: "Integrity", sample_query: "grim 3.45 18" },
    OmniCommandItem { id: "grimmer", title: "GRIMMER SD Granularity Audit", subtitle: "Detect mathematically impossible integer-scale SDs (Anaya 2016)", category: "Integrity", sample_query: "grimmer 5.00 1.00 10" },
    OmniCommandItem { id: "dna", title: "DNA GC%, Salt Tm & RevComp", subtitle: "Primer & amplicon metrics + Frame 1 translation", category: "Genomics", sample_query: "dna ATGCGATCGTAATAG" },
    OmniCommandItem { id: "codon", title: "Genetic Code Codon Lookup", subtitle: "Translate any RNA/DNA triplet (64 codons)", category: "Genomics", sample_query: "codon AUG" },
    OmniCommandItem { id: "enzyme", title: "Restriction Enzyme Site", subtitle: "Recognition site, cut offset & overhang (EcoRI, BsaI…)", category: "Genomics", sample_query: "EcoRI" },
    OmniCommandItem { id: "buffer", title: "Wet-Lab Buffer Recipe", subtitle: "15 classic 1L recipes (PBS, TBS, TAE, HEPES, RIPA…)", category: "Chemistry", sample_query: "buffer PBS" },
    OmniCommandItem { id: "c1v1", title: "Stock Dilution Solver (C1V1=C2V2)", subtitle: "Compute stock volume V1 from C1, C2, V2", category: "Chemistry", sample_query: "c1v1 10 1 50" },
    OmniCommandItem { id: "ddct", title: "qPCR 2^(-ΔΔCt) Fold Change", subtitle: "Livak relative expression from 4 Ct values", category: "Genomics", sample_query: "ddct 20.1 24.5 22.8 24.4" },
    OmniCommandItem { id: "rcf", title: "Centrifuge RPM → RCF (× g)", subtitle: "Compute relative centrifugal force from radius (cm) & RPM", category: "Chemistry", sample_query: "rcf 10 12000" },
    OmniCommandItem { id: "codata", title: "CODATA 2022 Physical Constant", subtitle: "Exact SI constants (hbar, kB, NA, c, alpha, Rinf…)", category: "Physics", sample_query: "hbar" },
];

/// Evaluate a live query typed into the quiet ⌘K / Ctrl+K command palette.
pub fn evaluate_omni_query(raw: &str) -> Option<OmniAnswer> {
    let q = raw.trim();
    if q.is_empty() {
        return None;
    }
    let lower = q.to_lowercase();
    let parts: Vec<&str> = q.split_whitespace().collect();

    // 1. Unit conversion: "<val> <from> to <to>" or attached "<val><from> to <to>" (e.g. "532nm to eV")
    let norm_parts: Vec<String> = if parts.len() == 3 && (parts[1].eq_ignore_ascii_case("to") || parts[1] == "->") {
        // Split leading number from attached unit like "532nm" or "-40C"
        let first = parts[0];
        let split_at = first
            .char_indices()
            .find(|(idx, c)| *idx > 0 && !c.is_ascii_digit() && *c != '.' && *c != 'e' && *c != 'E' && *c != '+' && *c != '-')
            .map(|(idx, _)| idx);
        if let Some(idx) = split_at {
            vec![first[..idx].to_string(), first[idx..].to_string(), "to".to_string(), parts[2].to_string()]
        } else {
            parts.iter().map(|s| s.to_string()).collect()
        }
    } else {
        parts.iter().map(|s| s.to_string()).collect()
    };

    if norm_parts.len() == 4
        && (norm_parts[2].eq_ignore_ascii_case("to")
            || norm_parts[2] == "->"
            || norm_parts[2].eq_ignore_ascii_case("in"))
    {
        if let Ok(val) = norm_parts[0].parse::<f64>() {
            if let Some(res) = convert_units(val, &norm_parts[1], &norm_parts[3]) {
                let copy = format!("{:.6}", res);
                return Some(OmniAnswer {
                    category: "Unit Conversion".into(),
                    headline: format!("{} {} = {:.6} {}", val, norm_parts[1], res, norm_parts[3]),
                    detail: "Exact SI / CODATA 2022 dimensional conversion".into(),
                    copy_value: copy,
                });
            }
        }
    }

    // 2. Molar mass: "mw <formula>" or "mass <formula>"
    if parts.len() >= 2 && (parts[0].eq_ignore_ascii_case("mw") || parts[0].eq_ignore_ascii_case("mass")) {
        let formula = parts[1..].join("");
        if let Some(res) = formula_molar_mass(&formula) {
            let comp: Vec<String> = res
                .composition
                .iter()
                .map(|(k, v)| format!("{}{}", k, if *v == 1 { String::new() } else { v.to_string() }))
                .collect();
            return Some(OmniAnswer {
                category: "Chemistry · Molar Mass".into(),
                headline: format!("{} = {:.4} g/mol", res.formula, res.molar_mass_g_mol),
                detail: format!("Composition: {}", comp.join(" ")),
                copy_value: format!("{:.4}", res.molar_mass_g_mol),
            });
        }
    }

    // 3. GRIM test: "grim <mean> <n> [decimals]"
    if parts.len() >= 3 && parts[0].eq_ignore_ascii_case("grim") {
        if let (Ok(m), Ok(n)) = (parts[1].parse::<f64>(), parts[2].parse::<usize>()) {
            let inferred_dec = parts[1]
                .split_once('.')
                .map(|(_, frac)| frac.len() as u32)
                .unwrap_or(2)
                .min(6);
            let dec = parts
                .get(3)
                .and_then(|s| s.parse::<u32>().ok())
                .unwrap_or(inferred_dec)
                .min(6);
            let (ok, nearest) = grim_test(m, n, dec);
            let p = dec as usize;
            return Some(OmniAnswer {
                category: "Research Integrity · GRIM".into(),
                headline: format!(
                    "GRIM {} — mean {:.p$} (n = {})",
                    if ok { "PASS" } else { "FAIL (Impossible)" },
                    m,
                    n
                ),
                detail: format!("Nearest mathematically valid mean: {:.p$}", nearest),
                copy_value: if ok { "PASS".into() } else { format!("FAIL (nearest {:.p$})", nearest) },
            });
        }
    }

    // 3b. GRIMMER SD test: "grimmer <mean> <sd> <n>"
    if parts.len() >= 4 && parts[0].eq_ignore_ascii_case("grimmer") {
        if let (Ok(m), Ok(sd), Ok(n)) = (
            parts[1].parse::<f64>(),
            parts[2].parse::<f64>(),
            parts[3].parse::<usize>(),
        ) {
            let dm = parts[1].split_once('.').map(|(_, f)| f.len() as u32).unwrap_or(2);
            let ds = parts[2].split_once('.').map(|(_, f)| f.len() as u32).unwrap_or(2);
            let res = grimmer_test(m, sd, n, dm, ds, true);
            return Some(OmniAnswer {
                category: "Research Integrity · GRIMMER".into(),
                headline: format!(
                    "GRIMMER {} — mean {}, SD {} (n = {})",
                    if res.passed { "PASS" } else { "FAIL (Impossible)" },
                    parts[1],
                    parts[2],
                    n
                ),
                detail: res.reason,
                copy_value: if res.passed { "PASS".into() } else { "FAIL".into() },
            });
        }
    }

    // 4. DNA sequence: "dna <seq>"
    if parts.len() >= 2 && parts[0].eq_ignore_ascii_case("dna") {
        if let Some(s) = dna_summary(&parts[1..].join("")) {
            return Some(OmniAnswer {
                category: "Genomics · DNA".into(),
                headline: format!("{} bp · GC {:.1}% · Salt Tm {:.1} °C", s.length_bp, s.gc_percent, s.salt_tm_celsius),
                detail: format!("5'→3' RevComp: {} | Frame 1: {}", s.reverse_complement, s.protein_frame1),
                copy_value: s.reverse_complement,
            });
        }
    }

    // 5. Codon lookup: "codon <XYZ>"
    if parts.len() == 2 && parts[0].eq_ignore_ascii_case("codon") {
        if let Some((one, three)) = translate_codon(parts[1]) {
            return Some(OmniAnswer {
                category: "Genomics · Genetic Code".into(),
                headline: format!("{} → {} ({})", parts[1].to_uppercase(), three, one),
                detail: "Standard nuclear genetic code".into(),
                copy_value: three.to_string(),
            });
        }
    }

    // 6. Buffer recipe: "buffer <code>"
    if parts.len() >= 2 && parts[0].eq_ignore_ascii_case("buffer") {
        if let Some(b) = lookup_buffer(&parts[1..].join(" ")) {
            return Some(OmniAnswer {
                category: "Wet-Lab Buffer".into(),
                headline: format!("{} (pH {:.1}, pKa {:.2})", b.name, b.ph, b.pka),
                detail: format!("1 L Recipe: {} — {}", b.recipe_1l, b.notes),
                copy_value: b.recipe_1l.to_string(),
            });
        }
    }

    // 7. Dilution C1V1=C2V2: "c1v1 <c1> <c2> <v2>"
    if parts.len() == 4 && parts[0].eq_ignore_ascii_case("c1v1") {
        if let (Ok(c1), Ok(c2), Ok(v2)) = (parts[1].parse(), parts[2].parse(), parts[3].parse()) {
            if let Some(v1) = dilution_v1(c1, c2, v2) {
                return Some(OmniAnswer {
                    category: "Chemistry · Dilution".into(),
                    headline: format!("V1 = {:.4} (stock) + {:.4} (diluent)", v1, (v2 - v1).max(0.0)),
                    detail: format!("C1={} → C2={} in final V2={}", c1, c2, v2),
                    copy_value: format!("{:.4}", v1),
                });
            }
        }
    }

    // 8. qPCR ddCt: "ddct <t_treat> <r_treat> <t_ctrl> <r_ctrl>"
    if parts.len() == 5 && parts[0].eq_ignore_ascii_case("ddct") {
        if let (Ok(tt), Ok(rt), Ok(tc), Ok(rc)) = (
            parts[1].parse(),
            parts[2].parse(),
            parts[3].parse(),
            parts[4].parse(),
        ) {
            let (ddct, fc) = qpcr_ddct_fold_change(tt, rt, tc, rc);
            return Some(OmniAnswer {
                category: "Genomics · qPCR Livak".into(),
                headline: format!("Fold Change = {:.3}x (ΔΔCt = {:+.3})", fc, ddct),
                detail: format!("ΔCt(treated)={:.2}, ΔCt(control)={:.2}", tt - rt, tc - rc),
                copy_value: format!("{:.3}", fc),
            });
        }
    }

    // 9. Centrifuge RCF: "rcf <radius_cm> <rpm>"
    if parts.len() == 3 && parts[0].eq_ignore_ascii_case("rcf") {
        if let (Ok(r), Ok(rpm)) = (parts[1].parse::<f64>(), parts[2].parse::<f64>()) {
            let g = rpm_to_rcf(r, rpm);
            return Some(OmniAnswer {
                category: "Wet-Lab · Centrifuge".into(),
                headline: format!("{:.0} × g (RCF)", g),
                detail: format!("Rotor radius {:.1} cm at {:.0} RPM", r, rpm),
                copy_value: format!("{:.0}", g),
            });
        }
    }

    // 10. Direct single-token lookups: Restriction enzyme, CODATA constant, Buffer, Element, or bare chemical formula
    if parts.len() == 1 {
        if let Some(enz) = lookup_enzyme(q) {
            return Some(OmniAnswer {
                category: "Genomics · Restriction Enzyme".into(),
                headline: format!("{}: 5'-{}-3' (cut @ +{})", enz.name, enz.site, enz.cut_offset),
                detail: format!("Overhang: {}", enz.overhang),
                copy_value: enz.site.to_string(),
            });
        }
        if let Some(c) = lookup_constant(q) {
            return Some(OmniAnswer {
                category: "Physics · CODATA 2022".into(),
                headline: format!("{} = {:e} {}", c.symbol, c.value, c.unit),
                detail: format!("{} ({})", c.name, c.uncertainty),
                copy_value: format!("{}", c.value),
            });
        }
        if let Some(b) = lookup_buffer(q) {
            return Some(OmniAnswer {
                category: "Wet-Lab Buffer".into(),
                headline: format!("{} (pH {:.1})", b.name, b.ph),
                detail: b.recipe_1l.to_string(),
                copy_value: b.recipe_1l.to_string(),
            });
        }
        if let Some(el) = lookup_element(q) {
            return Some(OmniAnswer {
                category: "Periodic Table · IUPAC".into(),
                headline: format!("{} ({}, Z={}) — {:.4} u", el.name, el.symbol, el.z, el.atomic_mass),
                detail: format!("Category: {}", el.category),
                copy_value: format!("{:.4}", el.atomic_mass),
            });
        }
        if !lower.starts_with("http") && q.chars().any(|c| c.is_ascii_uppercase()) {
            if let Some(res) = formula_molar_mass(q) {
                return Some(OmniAnswer {
                    category: "Chemistry · Molar Mass".into(),
                    headline: format!("{} = {:.4} g/mol", res.formula, res.molar_mass_g_mol),
                    detail: format!("{} distinct elements", res.composition.len()),
                    copy_value: format!("{:.4}", res.molar_mass_g_mol),
                });
            }
        }
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn omni_evaluator_handles_all_disciplines() {
        assert!(evaluate_omni_query("532 nm to eV").unwrap().headline.contains("2.3305"));
        assert!(evaluate_omni_query("MW CuSO4·5H2O").unwrap().headline.contains("249.677"));
        assert!(evaluate_omni_query("grim 3.45 18").unwrap().headline.contains("FAIL"));
        assert!(evaluate_omni_query("EcoRI").unwrap().headline.contains("GAATTC"));
        assert!(evaluate_omni_query("hbar").unwrap().headline.contains("1.0545"));
        assert!(evaluate_omni_query("buffer PBS").unwrap().headline.contains("Phosphate-Buffered Saline"));
    }
}
