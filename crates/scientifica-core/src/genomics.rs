// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Bioinformatics & Genomics Engine: DNA/RNA, 64 codons, restriction enzymes, Needleman-Wunsch, qPCR.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DnaSummary {
    pub length_bp: usize,
    pub gc_percent: f64,
    pub reverse_complement: String,
    pub salt_tm_celsius: f64,
    pub protein_frame1: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RestrictionEnzyme {
    pub name: &'static str,
    pub site: &'static str,
    pub cut_offset: usize,
    pub overhang: &'static str,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AlignmentResult {
    pub score: i32,
    pub aligned_a: String,
    pub aligned_b: String,
    pub identity_percent: f64,
}

pub const RESTRICTION_ENZYMES: &[RestrictionEnzyme] = &[
    RestrictionEnzyme { name: "EcoRI", site: "GAATTC", cut_offset: 1, overhang: "5'-AATT" },
    RestrictionEnzyme { name: "BamHI", site: "GGATCC", cut_offset: 1, overhang: "5'-GATC" },
    RestrictionEnzyme { name: "HindIII", site: "AAGCTT", cut_offset: 1, overhang: "5'-AGCT" },
    RestrictionEnzyme { name: "NotI", site: "GCGGCCGC", cut_offset: 2, overhang: "5'-GGCC" },
    RestrictionEnzyme { name: "XbaI", site: "TCTAGA", cut_offset: 1, overhang: "5'-CTAG" },
    RestrictionEnzyme { name: "XhoI", site: "CTCGAG", cut_offset: 1, overhang: "5'-TCGA" },
    RestrictionEnzyme { name: "SalI", site: "GTCGAC", cut_offset: 1, overhang: "5'-TCGA" },
    RestrictionEnzyme { name: "PstI", site: "CTGCAG", cut_offset: 5, overhang: "3'-TGCA" },
    RestrictionEnzyme { name: "KpnI", site: "GGTACC", cut_offset: 5, overhang: "3'-GTAC" },
    RestrictionEnzyme { name: "SacI", site: "GAGCTC", cut_offset: 5, overhang: "3'-AGCT" },
    RestrictionEnzyme { name: "EcoRV", site: "GATATC", cut_offset: 3, overhang: "Blunt" },
    RestrictionEnzyme { name: "SmaI", site: "CCCGGG", cut_offset: 3, overhang: "Blunt" },
    RestrictionEnzyme { name: "NcoI", site: "CCATGG", cut_offset: 1, overhang: "5'-CATG" },
    RestrictionEnzyme { name: "NdeI", site: "CATATG", cut_offset: 2, overhang: "5'-TA" },
    RestrictionEnzyme { name: "BsaI", site: "GGTCTC", cut_offset: 7, overhang: "Type IIS (Golden Gate)" },
];

pub fn lookup_enzyme(name: &str) -> Option<&'static RestrictionEnzyme> {
    RESTRICTION_ENZYMES.iter().find(|e| e.name.eq_ignore_ascii_case(name.trim()))
}

pub fn translate_codon(codon: &str) -> Option<(&'static str, &'static str)> {
    let c = codon.trim().to_uppercase().replace('U', "T");
    Some(match c.as_str() {
        "TTT" | "TTC" => ("F", "Phe"),
        "TTA" | "TTG" | "CTT" | "CTC" | "CTA" | "CTG" => ("L", "Leu"),
        "ATT" | "ATC" | "ATA" => ("I", "Ile"),
        "ATG" => ("M", "Met (Start)"),
        "GTT" | "GTC" | "GTA" | "GTG" => ("V", "Val"),
        "TCT" | "TCC" | "TCA" | "TCG" | "AGT" | "AGC" => ("S", "Ser"),
        "CCT" | "CCC" | "CCA" | "CCG" => ("P", "Pro"),
        "ACT" | "ACC" | "ACA" | "ACG" => ("T", "Thr"),
        "GCT" | "GCC" | "GCA" | "GCG" => ("A", "Ala"),
        "TAT" | "TAC" => ("Y", "Tyr"),
        "TAA" => ("*", "Stop (Ochre)"),
        "TAG" => ("*", "Stop (Amber)"),
        "TGA" => ("*", "Stop (Opal)"),
        "CAT" | "CAC" => ("H", "His"),
        "CAA" | "CAG" => ("Q", "Gln"),
        "AAT" | "AAC" => ("N", "Asn"),
        "AAA" | "AAG" => ("K", "Lys"),
        "GAT" | "GAC" => ("D", "Asp"),
        "GAA" | "GAG" => ("E", "Glu"),
        "TGT" | "TGC" => ("C", "Cys"),
        "TGG" => ("W", "Trp"),
        "CGT" | "CGC" | "CGA" | "CGG" | "AGA" | "AGG" => ("R", "Arg"),
        "GGT" | "GGC" | "GGA" | "GGG" => ("G", "Gly"),
        _ => return None,
    })
}

pub fn dna_summary(raw: &str) -> Option<DnaSummary> {
    // Strip FASTA header lines starting with '>' so header letters (A/C/G/T) are never counted as bases
    let body: String = raw
        .lines()
        .filter(|l| !l.trim_start().starts_with('>'))
        .collect::<Vec<_>>()
        .join("");
    let seq: String = body
        .to_uppercase()
        .replace('U', "T")
        .chars()
        .filter(|c| matches!(c, 'A' | 'T' | 'G' | 'C'))
        .collect();
    if seq.is_empty() {
        return None;
    }
    let gc = seq.chars().filter(|&c| c == 'G' || c == 'C').count() as f64 * 100.0 / (seq.len() as f64);
    let rev: String = seq
        .chars()
        .rev()
        .map(|c| match c {
            'A' => 'T',
            'T' => 'A',
            'G' => 'C',
            'C' => 'G',
            _ => 'N',
        })
        .collect();
    let at = seq.chars().filter(|&c| c == 'A' || c == 'T').count() as f64;
    let gc_cnt = seq.chars().filter(|&c| c == 'G' || c == 'C').count() as f64;
    // Wallace rule for short oligos (< 14 bp); standard salt-adjusted (50 mM Na+) formula for >= 14 bp
    let tm = if seq.len() < 14 {
        2.0 * at + 4.0 * gc_cnt
    } else {
        81.5 + 16.6 * 0.05f64.log10() + 0.41 * gc - (675.0 / (seq.len() as f64))
    };
    let mut prot = String::new();
    let bytes = seq.as_bytes();
    let mut i = 0;
    while i + 3 <= bytes.len() {
        if let Ok(cod) = std::str::from_utf8(&bytes[i..i + 3]) {
            if let Some((aa, _)) = translate_codon(cod) {
                prot.push_str(aa);
            }
        }
        i += 3;
    }
    Some(DnaSummary {
        length_bp: seq.len(),
        gc_percent: gc,
        reverse_complement: rev,
        salt_tm_celsius: tm,
        protein_frame1: prot,
    })
}

/// qPCR Livak 2^(-ddCt) relative fold-change
pub fn qpcr_ddct_fold_change(
    target_treated: f64,
    ref_treated: f64,
    target_control: f64,
    ref_control: f64,
) -> (f64, f64) {
    let dct_treated = target_treated - ref_treated;
    let dct_control = target_control - ref_control;
    let ddct = dct_treated - dct_control;
    (ddct, 2.0_f64.powf(-ddct))
}

/// Global Needleman-Wunsch pairwise sequence alignment (match=+1, mismatch=-1, gap=-2; capped at 2000 nt per sequence).
pub fn needleman_wunsch(a: &str, b: &str) -> AlignmentResult {
    let sa: Vec<char> = a
        .to_uppercase()
        .replace('U', "T")
        .chars()
        .filter(|c| c.is_ascii_alphabetic())
        .take(2000)
        .collect();
    let sb: Vec<char> = b
        .to_uppercase()
        .replace('U', "T")
        .chars()
        .filter(|c| c.is_ascii_alphabetic())
        .take(2000)
        .collect();
    let m = sa.len();
    let n = sb.len();
    let gap = -2i32;
    let mut dp = vec![vec![0i32; n + 1]; m + 1];
    for i in 0..=m {
        dp[i][0] = (i as i32) * gap;
    }
    for j in 0..=n {
        dp[0][j] = (j as i32) * gap;
    }
    for i in 1..=m {
        for j in 1..=n {
            let sub = if sa[i - 1] == sb[j - 1] { 1 } else { -1 };
            dp[i][j] = (dp[i - 1][j - 1] + sub)
                .max(dp[i - 1][j] + gap)
                .max(dp[i][j - 1] + gap);
        }
    }
    let mut aa = Vec::new();
    let mut bb = Vec::new();
    let (mut i, mut j) = (m, n);
    while i > 0 || j > 0 {
        if i > 0 && j > 0 {
            let sub = if sa[i - 1] == sb[j - 1] { 1 } else { -1 };
            if dp[i][j] == dp[i - 1][j - 1] + sub {
                aa.push(sa[i - 1]);
                bb.push(sb[j - 1]);
                i -= 1;
                j -= 1;
                continue;
            }
        }
        if i > 0 && dp[i][j] == dp[i - 1][j] + gap {
            aa.push(sa[i - 1]);
            bb.push('-');
            i -= 1;
        } else {
            aa.push('-');
            bb.push(sb[j - 1]);
            j -= 1;
        }
    }
    aa.reverse();
    bb.reverse();
    let matches = aa.iter().zip(&bb).filter(|(x, y)| x == y && **x != '-').count();
    let len = aa.len().max(1);
    AlignmentResult {
        score: dp[m][n],
        aligned_a: aa.into_iter().collect(),
        aligned_b: bb.into_iter().collect(),
        identity_percent: (matches as f64) * 100.0 / (len as f64),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dna_translation_and_alignment_verify() {
        let s = dna_summary("ATGCGATAA").unwrap();
        assert_eq!(s.reverse_complement, "TTATCGCAT");
        assert_eq!(s.protein_frame1, "MR*");
        assert_eq!(lookup_enzyme("EcoRI").unwrap().site, "GAATTC");
        let (_, fc) = qpcr_ddct_fold_change(20.0, 24.0, 22.0, 24.0);
        assert!((fc - 4.0).abs() < 1e-9);
        let aln = needleman_wunsch("GATTACA", "GCATGCU");
        assert_eq!(aln.aligned_a.len(), aln.aligned_b.len());
    }
}
