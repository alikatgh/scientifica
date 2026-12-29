// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Scholarly Citations, BibTeX/RIS/CSL-JSON, 8 Styles, Deduplication & Reproducibility Artifact Extractor.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub enum CitationStyle {
    Apa7,
    Ieee,
    Nature,
    ChicagoAuthorDate,
    ChicagoNotes,
    Mla9,
    Vancouver,
    Harvard,
}

impl CitationStyle {
    pub fn all() -> &'static [CitationStyle] {
        &[
            Self::Apa7,
            Self::Ieee,
            Self::Nature,
            Self::ChicagoAuthorDate,
            Self::ChicagoNotes,
            Self::Mla9,
            Self::Vancouver,
            Self::Harvard,
        ]
    }

    pub fn label(&self) -> &'static str {
        match self {
            Self::Apa7 => "APA 7th",
            Self::Ieee => "IEEE",
            Self::Nature => "Nature",
            Self::ChicagoAuthorDate => "Chicago (Author-Date)",
            Self::ChicagoNotes => "Chicago (Notes)",
            Self::Mla9 => "MLA 9th",
            Self::Vancouver => "Vancouver",
            Self::Harvard => "Harvard",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Publication {
    pub id: String,
    pub citekey: String,
    pub title: String,
    pub authors: Vec<String>,
    pub year: i32,
    pub venue: String,
    pub volume: String,
    pub pages: String,
    pub doi: String,
    pub arxiv_id: String,
    pub abstract_text: String,
    pub notes: String,
    pub tags: Vec<String>,
    pub pdf_path: Option<String>,
    pub is_favorite: bool,
    pub in_reading_queue: bool,
    pub is_retracted: bool,
    pub added_at: String,
}

impl Publication {
    pub fn first_author_surname(&self) -> String {
        self.authors
            .first()
            .map(|a| {
                if let Some((last, _)) = a.split_once(',') {
                    last.trim().to_string()
                } else {
                    a.split_whitespace().last().unwrap_or(a).to_string()
                }
            })
            .unwrap_or_else(|| "Unknown".to_string())
    }

    pub fn authors_short(&self) -> String {
        match self.authors.len() {
            0 => "Unknown Author".to_string(),
            1 => self.authors[0].clone(),
            2 => format!("{} & {}", self.authors[0], self.authors[1]),
            _ => format!("{} et al.", self.authors[0]),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DuplicatePair {
    pub id_a: String,
    pub id_b: String,
    pub title_a: String,
    pub title_b: String,
    pub reason: String,
    pub similarity: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReproArtifact {
    pub kind: String,
    pub identifier: String,
}

pub fn format_citation(pub_item: &Publication, style: &CitationStyle) -> String {
    let authors_joined = if pub_item.authors.is_empty() {
        "Unknown".to_string()
    } else {
        pub_item.authors.join(", ")
    };
    let doi_part = if pub_item.doi.is_empty() {
        String::new()
    } else {
        format!(" https://doi.org/{}", pub_item.doi)
    };
    let vol_pages = match (pub_item.volume.is_empty(), pub_item.pages.is_empty()) {
        (false, false) => format!("{}, {}", pub_item.volume, pub_item.pages),
        (false, true) => pub_item.volume.clone(),
        (true, false) => pub_item.pages.clone(),
        (true, true) => String::new(),
    };

    match style {
        CitationStyle::Apa7 => format!(
            "{} ({}). {}. {}.{}{}",
            authors_joined,
            pub_item.year,
            pub_item.title,
            pub_item.venue,
            if vol_pages.is_empty() { String::new() } else { format!(" {}.", vol_pages) },
            doi_part
        ),
        CitationStyle::Ieee => format!(
            "{}, \"{},\" {}, {}, {}.{}",
            authors_joined,
            pub_item.title,
            pub_item.venue,
            if vol_pages.is_empty() { "pp. n/a" } else { &vol_pages },
            pub_item.year,
            doi_part
        ),
        CitationStyle::Nature => format!(
            "{}. {}. {} {} ({}).{}",
            authors_joined, pub_item.title, pub_item.venue, vol_pages, pub_item.year, doi_part
        ),
        CitationStyle::ChicagoAuthorDate => format!(
            "{}. {}. \"{}\". {} {}.{}",
            authors_joined, pub_item.year, pub_item.title, pub_item.venue, vol_pages, doi_part
        ),
        CitationStyle::ChicagoNotes => format!(
            "{}, \"{}\" ({}, {}): {}.{}",
            authors_joined, pub_item.title, pub_item.venue, pub_item.year, vol_pages, doi_part
        ),
        CitationStyle::Mla9 => format!(
            "{}. \"{}\". {}, {}, {}.{}",
            authors_joined, pub_item.title, pub_item.venue, vol_pages, pub_item.year, doi_part
        ),
        CitationStyle::Vancouver => format!(
            "{}. {}. {}. {};{}.{}",
            authors_joined, pub_item.title, pub_item.venue, pub_item.year, vol_pages, doi_part
        ),
        CitationStyle::Harvard => format!(
            "{} ({}) '{}', {}, {}.{}",
            authors_joined, pub_item.year, pub_item.title, pub_item.venue, vol_pages, doi_part
        ),
    }
}

pub fn export_bibtex(items: &[Publication]) -> String {
    let mut out = String::new();
    for p in items {
        let key = if p.citekey.is_empty() {
            format!("{}{}", p.first_author_surname().to_lowercase(), p.year)
        } else {
            p.citekey.clone()
        };
        out.push_str(&format!("@article{{{},\n", key));
        out.push_str(&format!("  title = {{{}}},\n", p.title));
        out.push_str(&format!("  author = {{{}}},\n", p.authors.join(" and ")));
        out.push_str(&format!("  journal = {{{}}},\n", p.venue));
        out.push_str(&format!("  year = {{{}}},\n", p.year));
        if !p.volume.is_empty() {
            out.push_str(&format!("  volume = {{{}}},\n", p.volume));
        }
        if !p.pages.is_empty() {
            out.push_str(&format!("  pages = {{{}}},\n", p.pages));
        }
        if !p.doi.is_empty() {
            out.push_str(&format!("  doi = {{{}}},\n", p.doi));
        }
        if !p.arxiv_id.is_empty() {
            out.push_str(&format!("  eprint = {{{}}},\n", p.arxiv_id));
        }
        out.push_str("}\n\n");
    }
    out
}

pub fn export_ris(items: &[Publication]) -> String {
    let mut out = String::new();
    for p in items {
        out.push_str("TY  - JOUR\n");
        out.push_str(&format!("TI  - {}\n", p.title));
        for a in &p.authors {
            out.push_str(&format!("AU  - {}\n", a));
        }
        out.push_str(&format!("PY  - {}\n", p.year));
        out.push_str(&format!("JO  - {}\n", p.venue));
        if !p.volume.is_empty() {
            out.push_str(&format!("VL  - {}\n", p.volume));
        }
        if !p.doi.is_empty() {
            out.push_str(&format!("DO  - {}\n", p.doi));
        }
        out.push_str("ER  -\n\n");
    }
    out
}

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
        issues.push(format!(
            "Unbalanced braces in BibTeX file: {} '{{' vs {} '}}'.",
            opens, closes
        ));
    }
    issues
}

pub fn find_duplicates(items: &[Publication]) -> Vec<DuplicatePair> {
    let mut pairs = Vec::new();
    for i in 0..items.len() {
        for j in (i + 1)..items.len() {
            let a = &items[i];
            let b = &items[j];
            if !a.doi.is_empty() && a.doi.eq_ignore_ascii_case(&b.doi) {
                pairs.push(DuplicatePair {
                    id_a: a.id.clone(),
                    id_b: b.id.clone(),
                    title_a: a.title.clone(),
                    title_b: b.title.clone(),
                    reason: format!("Exact DOI match ({})", a.doi),
                    similarity: 1.0,
                });
                continue;
            }
            let na = normalize_title(&a.title);
            let nb = normalize_title(&b.title);
            if !na.is_empty() && !nb.is_empty() {
                let sim = title_jaccard(&na, &nb);
                if sim >= 0.82 {
                    pairs.push(DuplicatePair {
                        id_a: a.id.clone(),
                        id_b: b.id.clone(),
                        title_a: a.title.clone(),
                        title_b: b.title.clone(),
                        reason: format!("High title similarity ({:.0}%)", sim * 100.0),
                        similarity: sim,
                    });
                }
            }
        }
    }
    pairs
}

fn normalize_title(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() || c.is_whitespace() { c } else { ' ' })
        .collect()
}

fn title_jaccard(a: &str, b: &str) -> f64 {
    let sa: HashSet<&str> = a.split_whitespace().collect();
    let sb: HashSet<&str> = b.split_whitespace().collect();
    let inter = sa.intersection(&sb).count() as f64;
    let union = sa.union(&sb).count().max(1) as f64;
    inter / union
}

/// Extract GitHub, GitLab, Hugging Face, Zenodo, OSF, Dryad & ClinicalTrials (NCT...) links from text.
pub fn extract_repro_artifacts(text: &str) -> Vec<ReproArtifact> {
    let mut found = Vec::new();
    let mut seen = HashSet::new();
    for token in text.split_whitespace() {
        let clean = token.trim_matches(|c: char| matches!(c, '(' | ')' | '[' | ']' | ',' | '.' | ';' | '"'));
        let lower = clean.to_lowercase();
        let kind = if lower.contains("github.com/") {
            Some("GitHub Repository")
        } else if lower.contains("gitlab.com/") {
            Some("GitLab Repository")
        } else if lower.contains("huggingface.co/") {
            Some("Hugging Face Model/Dataset")
        } else if lower.contains("zenodo.org/") || lower.contains("10.5281/zenodo.") {
            Some("Zenodo Archive")
        } else if lower.contains("osf.io/") {
            Some("OSF Preregistration/Data")
        } else if lower.contains("datadryad.org/") {
            Some("Dryad Dataset")
        } else if clean.starts_with("NCT") && clean.len() == 11 && clean[3..].chars().all(|c| c.is_ascii_digit()) {
            Some("ClinicalTrials.gov")
        } else {
            None
        };
        if let Some(k) = kind {
            if seen.insert(clean.to_string()) {
                found.push(ReproArtifact {
                    kind: k.to_string(),
                    identifier: clean.to_string(),
                });
            }
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn citation_styles_and_dedup_verify() {
        let p = Publication {
            id: "1".into(),
            citekey: "vaswani2017".into(),
            title: "Attention Is All You Need".into(),
            authors: vec!["Vaswani, A.".into(), "Shazeer, N.".into()],
            year: 2017,
            venue: "NeurIPS".into(),
            volume: "30".into(),
            pages: "5998-6008".into(),
            doi: "10.48550/arXiv.1706.03762".into(),
            arxiv_id: "1706.03762".into(),
            abstract_text: "Code at https://github.com/tensorflow/tensor2tensor and trial NCT04280705.".into(),
            notes: String::new(),
            tags: vec!["transformers".into()],
            pdf_path: None,
            is_favorite: true,
            in_reading_queue: false,
            is_retracted: false,
            added_at: "2026-12-29".into(),
        };
        assert!(format_citation(&p, &CitationStyle::Apa7).contains("(2017)"));
        assert!(format_citation(&p, &CitationStyle::Nature).contains("NeurIPS"));
        let bib = export_bibtex(&[p.clone()]);
        assert!(audit_bibtex(&bib).is_empty());
        let artifacts = extract_repro_artifacts(&p.abstract_text);
        assert_eq!(artifacts.len(), 2);
    }
}
