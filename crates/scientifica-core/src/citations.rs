// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Scholarly Citations: BibTeX/RIS/CSL-JSON Parser & Exporter, 8 Styles, Deduplication & Reproducibility Extractor.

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

    pub fn from_name(s: &str) -> Option<Self> {
        match s.trim().to_lowercase().as_str() {
            "apa" | "apa7" => Some(Self::Apa7),
            "ieee" => Some(Self::Ieee),
            "nature" => Some(Self::Nature),
            "chicago" | "chicago-author-date" => Some(Self::ChicagoAuthorDate),
            "chicago-notes" => Some(Self::ChicagoNotes),
            "mla" | "mla9" => Some(Self::Mla9),
            "vancouver" => Some(Self::Vancouver),
            "harvard" => Some(Self::Harvard),
            _ => None,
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
                let raw = if let Some((last, _)) = a.split_once(',') {
                    last.trim()
                } else {
                    a.split_whitespace().last().unwrap_or(a)
                };
                raw.chars()
                    .filter(|c| c.is_ascii_alphanumeric())
                    .collect::<String>()
            })
            .filter(|s| !s.is_empty())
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

pub fn normalize_doi(raw: &str) -> String {
    let s = raw.trim().to_lowercase();
    let s = s
        .strip_prefix("https://doi.org/")
        .or_else(|| s.strip_prefix("http://doi.org/"))
        .or_else(|| s.strip_prefix("https://dx.doi.org/"))
        .or_else(|| s.strip_prefix("doi:"))
        .unwrap_or(&s);
    s.trim().to_string()
}

pub fn format_citation(pub_item: &Publication, style: &CitationStyle) -> String {
    let authors_apa = match pub_item.authors.len() {
        0 => "Unknown".to_string(),
        1 => pub_item.authors[0].clone(),
        2 => format!("{}, & {}", pub_item.authors[0], pub_item.authors[1]),
        n => format!(
            "{}, & {}",
            pub_item.authors[..n - 1].join(", "),
            pub_item.authors[n - 1]
        ),
    };
    let authors_joined = if pub_item.authors.is_empty() {
        "Unknown".to_string()
    } else {
        pub_item.authors.join(", ")
    };
    let doi_part = if pub_item.doi.trim().is_empty() {
        String::new()
    } else {
        format!(" https://doi.org/{}", normalize_doi(&pub_item.doi))
    };
    let vol = pub_item.volume.trim();
    let pages = pub_item.pages.trim();
    let venue = pub_item.venue.trim();
    let vol_pages = match (vol.is_empty(), pages.is_empty()) {
        (false, false) => format!("{}, {}", vol, pages),
        (false, true) => vol.to_string(),
        (true, false) => pages.to_string(),
        (true, true) => String::new(),
    };
    let venue_vol = match (venue.is_empty(), vol_pages.is_empty()) {
        (false, false) => format!("{} {}", venue, vol_pages),
        (false, true) => venue.to_string(),
        (true, false) => vol_pages.clone(),
        (true, true) => String::new(),
    };

    match style {
        CitationStyle::Apa7 => {
            let tail = if venue_vol.is_empty() {
                String::new()
            } else {
                format!(" {}.", venue_vol)
            };
            format!("{} ({}). {}.{}{}", authors_apa, pub_item.year, pub_item.title, tail, doi_part)
        }
        CitationStyle::Ieee => {
            let mut segs = vec![format!("{}, \"{}\"", authors_joined, pub_item.title)];
            if !venue.is_empty() {
                segs.push(venue.to_string());
            }
            if !vol_pages.is_empty() {
                segs.push(vol_pages);
            }
            segs.push(pub_item.year.to_string());
            format!("{}.{}", segs.join(", "), doi_part)
        }
        CitationStyle::Nature => {
            let mid = if venue_vol.is_empty() {
                format!("({})", pub_item.year)
            } else {
                format!("{} ({})", venue_vol, pub_item.year)
            };
            format!("{}. {}. {}.{}", authors_joined, pub_item.title, mid, doi_part)
        }
        CitationStyle::ChicagoAuthorDate => {
            let tail = if venue_vol.is_empty() {
                String::new()
            } else {
                format!(" {}.", venue_vol)
            };
            format!("{}. {}. \"{}\".{}{}", authors_joined, pub_item.year, pub_item.title, tail, doi_part)
        }
        CitationStyle::ChicagoNotes => {
            let paren = if venue.is_empty() {
                format!("({})", pub_item.year)
            } else {
                format!("({}, {})", venue, pub_item.year)
            };
            let suffix = if vol_pages.is_empty() {
                ".".to_string()
            } else {
                format!(": {}.", vol_pages)
            };
            format!("{}, \"{}\" {}{}{}", authors_joined, pub_item.title, paren, suffix, doi_part)
        }
        CitationStyle::Mla9 => {
            let mut parts = vec![format!("{}. \"{}\"", authors_joined, pub_item.title)];
            if !venue.is_empty() {
                parts.push(venue.to_string());
            }
            if !vol_pages.is_empty() {
                parts.push(vol_pages);
            }
            parts.push(pub_item.year.to_string());
            format!("{}.{}", parts.join(", "), doi_part)
        }
        CitationStyle::Vancouver => {
            let tail = match (venue.is_empty(), vol_pages.is_empty()) {
                (false, false) => format!(" {}. {};{}.", venue, pub_item.year, vol_pages),
                (false, true) => format!(" {}. {}.", venue, pub_item.year),
                (true, _) => format!(" {}.", pub_item.year),
            };
            format!("{}. {}.{}{}", authors_joined, pub_item.title, tail, doi_part)
        }
        CitationStyle::Harvard => {
            let mut parts = vec![format!("{} ({}) '{}'", authors_joined, pub_item.year, pub_item.title)];
            if !venue.is_empty() {
                parts.push(venue.to_string());
            }
            if !vol_pages.is_empty() {
                parts.push(vol_pages);
            }
            format!("{}.{}", parts.join(", "), doi_part)
        }
    }
}

fn escape_bibtex_value(s: &str) -> String {
    s.replace('\\', "\\\\")
        .replace('{', "\\{")
        .replace('}', "\\}")
        .replace('\n', " ")
}

pub fn export_bibtex(items: &[Publication]) -> String {
    let mut out = String::new();
    for p in items {
        let key = if p.citekey.trim().is_empty() {
            format!("{}{}", p.first_author_surname().to_lowercase(), p.year)
        } else {
            p.citekey.trim().to_string()
        };
        out.push_str(&format!("@article{{{},\n", key));
        out.push_str(&format!("  title = {{{}}},\n", escape_bibtex_value(&p.title)));
        out.push_str(&format!("  author = {{{}}},\n", escape_bibtex_value(&p.authors.join(" and "))));
        if !p.venue.is_empty() {
            out.push_str(&format!("  journal = {{{}}},\n", escape_bibtex_value(&p.venue)));
        }
        out.push_str(&format!("  year = {{{}}},\n", p.year));
        if !p.volume.is_empty() {
            out.push_str(&format!("  volume = {{{}}},\n", escape_bibtex_value(&p.volume)));
        }
        if !p.pages.is_empty() {
            out.push_str(&format!("  pages = {{{}}},\n", escape_bibtex_value(&p.pages)));
        }
        if !p.doi.is_empty() {
            out.push_str(&format!("  doi = {{{}}},\n", normalize_doi(&p.doi)));
        }
        if !p.arxiv_id.is_empty() {
            out.push_str(&format!("  eprint = {{{}}},\n  archivePrefix = {{arXiv}},\n", p.arxiv_id.trim()));
        }
        if !p.abstract_text.is_empty() {
            out.push_str(&format!("  abstract = {{{}}},\n", escape_bibtex_value(&p.abstract_text)));
        }
        if !p.tags.is_empty() {
            out.push_str(&format!("  keywords = {{{}}},\n", escape_bibtex_value(&p.tags.join(", "))));
        }
        out.push_str("}\n\n");
    }
    out
}

/// Clean-room BibTeX parser supporting multiline entries, nested braces, quoted values, and `and`-separated authors.
pub fn parse_bibtex(input: &str) -> Vec<Publication> {
    let mut results = Vec::new();
    let bytes = input.as_bytes();
    let mut i = 0usize;
    let mut seq = 0usize;

    while i < bytes.len() {
        if bytes[i] != b'@' {
            i += 1;
            continue;
        }
        i += 1;
        let type_start = i;
        while i < bytes.len() && bytes[i].is_ascii_alphabetic() {
            i += 1;
        }
        let entry_type = input[type_start..i].to_lowercase();
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() || (bytes[i] != b'{' && bytes[i] != b'(') {
            continue;
        }
        let open_ch = bytes[i];
        let close_ch = if open_ch == b'{' { b'}' } else { b')' };
        let body_start = i + 1;
        let mut depth = 1usize;
        i += 1;
        while i < bytes.len() && depth > 0 {
            if bytes[i] == b'\\' && i + 1 < bytes.len() {
                i += 2;
                continue;
            }
            if bytes[i] == open_ch {
                depth += 1;
            } else if bytes[i] == close_ch {
                depth -= 1;
            }
            i += 1;
        }
        if matches!(entry_type.as_str(), "comment" | "preamble" | "string") {
            continue;
        }
        let body_end = if depth == 0 { i.saturating_sub(1) } else { i };
        if body_end <= body_start || !input.is_char_boundary(body_start) || !input.is_char_boundary(body_end) {
            continue;
        }
        let body = &input[body_start..body_end];
        let Some((key_raw, fields_raw)) = body.split_once(',') else {
            continue;
        };
        let citekey = key_raw.trim().to_string();
        let fields = parse_bibtex_fields(fields_raw);
        let title = fields.get("title").cloned().unwrap_or_else(|| citekey.clone());
        let authors: Vec<String> = fields
            .get("author")
            .map(|a| {
                a.split(" and ")
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .collect()
            })
            .unwrap_or_default();
        let year: i32 = fields
            .get("year")
            .and_then(|y| y.chars().filter(|c| c.is_ascii_digit()).collect::<String>().parse().ok())
            .unwrap_or(2026);
        let venue = fields
            .get("journal")
            .or_else(|| fields.get("booktitle"))
            .or_else(|| fields.get("publisher"))
            .cloned()
            .unwrap_or_default();
        let tags: Vec<String> = fields
            .get("keywords")
            .map(|k| k.split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect())
            .unwrap_or_default();

        seq += 1;
        results.push(Publication {
            id: format!("bib-{}-{}", citekey.to_lowercase(), seq),
            citekey,
            title,
            authors,
            year,
            venue,
            volume: fields.get("volume").cloned().unwrap_or_default(),
            pages: fields.get("pages").cloned().unwrap_or_default(),
            doi: fields.get("doi").map(|d| normalize_doi(d)).unwrap_or_default(),
            arxiv_id: fields.get("eprint").cloned().unwrap_or_default(),
            abstract_text: fields.get("abstract").cloned().unwrap_or_default(),
            notes: fields.get("note").cloned().unwrap_or_default(),
            tags,
            pdf_path: None,
            is_favorite: false,
            in_reading_queue: false,
            is_retracted: false,
            added_at: "2026-12-29".into(),
        });
    }
    results
}

fn parse_bibtex_fields(raw: &str) -> std::collections::HashMap<String, String> {
    let mut map = std::collections::HashMap::new();
    let chars: Vec<char> = raw.chars().collect();
    let mut i = 0usize;
    while i < chars.len() {
        while i < chars.len() && (chars[i].is_whitespace() || chars[i] == ',') {
            i += 1;
        }
        let k_start = i;
        while i < chars.len() && (chars[i].is_ascii_alphanumeric() || chars[i] == '_' || chars[i] == '-') {
            i += 1;
        }
        let key: String = chars[k_start..i].iter().collect::<String>().to_lowercase();
        while i < chars.len() && chars[i].is_whitespace() {
            i += 1;
        }
        if i >= chars.len() || chars[i] != '=' {
            while i < chars.len() && chars[i] != ',' {
                i += 1;
            }
            continue;
        }
        i += 1;
        while i < chars.len() && chars[i].is_whitespace() {
            i += 1;
        }
        if i >= chars.len() {
            break;
        }
        let mut val = String::new();
        if chars[i] == '{' {
            let mut depth = 1usize;
            i += 1;
            while i < chars.len() && depth > 0 {
                if chars[i] == '\\' && i + 1 < chars.len() {
                    val.push(chars[i + 1]);
                    i += 2;
                    continue;
                }
                if chars[i] == '{' {
                    depth += 1;
                } else if chars[i] == '}' {
                    depth -= 1;
                    if depth == 0 {
                        i += 1;
                        break;
                    }
                }
                val.push(chars[i]);
                i += 1;
            }
        } else if chars[i] == '"' {
            i += 1;
            while i < chars.len() && chars[i] != '"' {
                if chars[i] == '\\' && i + 1 < chars.len() {
                    val.push(chars[i + 1]);
                    i += 2;
                    continue;
                }
                val.push(chars[i]);
                i += 1;
            }
            if i < chars.len() {
                i += 1;
            }
        } else {
            while i < chars.len() && chars[i] != ',' && chars[i] != '\n' {
                val.push(chars[i]);
                i += 1;
            }
        }
        if !key.is_empty() {
            map.insert(key, val.trim().to_string());
        }
    }
    map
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
        if !p.venue.is_empty() {
            out.push_str(&format!("JO  - {}\n", p.venue));
        }
        if !p.volume.is_empty() {
            out.push_str(&format!("VL  - {}\n", p.volume));
        }
        if !p.pages.is_empty() {
            if let Some((sp, ep)) = p.pages.split_once('-').or_else(|| p.pages.split_once('–')) {
                out.push_str(&format!("SP  - {}\nEP  - {}\n", sp.trim(), ep.trim()));
            } else {
                out.push_str(&format!("SP  - {}\n", p.pages.trim()));
            }
        }
        if !p.doi.is_empty() {
            out.push_str(&format!("DO  - {}\n", normalize_doi(&p.doi)));
        }
        if !p.abstract_text.is_empty() {
            out.push_str(&format!("AB  - {}\n", p.abstract_text.replace('\n', " ")));
        }
        for tag in &p.tags {
            out.push_str(&format!("KW  - {}\n", tag));
        }
        if !p.notes.is_empty() {
            out.push_str(&format!("N1  - {}\n", p.notes.replace('\n', " ")));
        }
        out.push_str("ER  -\n\n");
    }
    out
}

/// Clean-room RIS parser.
pub fn parse_ris(input: &str) -> Vec<Publication> {
    let mut pubs = Vec::new();
    let mut cur: Option<Publication> = None;
    let mut sp = String::new();
    let mut ep = String::new();
    let mut seq = 0usize;

    for (line_idx, raw_line) in input.lines().enumerate() {
        let stripped = if line_idx == 0 {
            raw_line.strip_prefix('\u{feff}').unwrap_or(raw_line)
        } else {
            raw_line
        };
        let line = stripped.trim_end();
        let lb = line.as_bytes();
        if lb.len() < 5 || (!lb.starts_with(b"ER  -") && (lb.len() < 6 || &lb[2..6] != b"  - ")) {
            continue;
        }
        let Ok(tag) = std::str::from_utf8(&lb[0..2]) else { continue };
        let val = if lb.len() > 6 {
            std::str::from_utf8(&lb[6..]).unwrap_or("").trim()
        } else {
            ""
        };
        match tag {
            "TY" => {
                seq += 1;
                sp.clear();
                ep.clear();
                cur = Some(Publication {
                    id: format!("ris-{}", seq),
                    citekey: String::new(),
                    title: String::new(),
                    authors: vec![],
                    year: 2026,
                    venue: String::new(),
                    volume: String::new(),
                    pages: String::new(),
                    doi: String::new(),
                    arxiv_id: String::new(),
                    abstract_text: String::new(),
                    notes: String::new(),
                    tags: vec![],
                    pdf_path: None,
                    is_favorite: false,
                    in_reading_queue: false,
                    is_retracted: false,
                    added_at: "2026-12-29".into(),
                });
            }
            "TI" | "T1" => {
                if let Some(p) = cur.as_mut() {
                    p.title = val.to_string();
                }
            }
            "AU" | "A1" => {
                if let Some(p) = cur.as_mut() {
                    if !val.is_empty() {
                        p.authors.push(val.to_string());
                    }
                }
            }
            "PY" | "Y1" => {
                if let Some(p) = cur.as_mut() {
                    if let Ok(y) = val.chars().take(4).collect::<String>().parse::<i32>() {
                        p.year = y;
                    }
                }
            }
            "JO" | "JF" | "T2" => {
                if let Some(p) = cur.as_mut() {
                    if p.venue.is_empty() {
                        p.venue = val.to_string();
                    }
                }
            }
            "VL" => {
                if let Some(p) = cur.as_mut() {
                    p.volume = val.to_string();
                }
            }
            "SP" => sp = val.to_string(),
            "EP" => ep = val.to_string(),
            "DO" => {
                if let Some(p) = cur.as_mut() {
                    p.doi = normalize_doi(val);
                }
            }
            "AB" | "N2" => {
                if let Some(p) = cur.as_mut() {
                    p.abstract_text = val.to_string();
                }
            }
            "KW" => {
                if let Some(p) = cur.as_mut() {
                    if !val.is_empty() {
                        p.tags.push(val.to_string());
                    }
                }
            }
            "N1" => {
                if let Some(p) = cur.as_mut() {
                    p.notes = val.to_string();
                }
            }
            "ER" => {
                if let Some(mut p) = cur.take() {
                    if !sp.is_empty() {
                        p.pages = if ep.is_empty() { sp.clone() } else { format!("{}-{}", sp, ep) };
                    }
                    if p.citekey.is_empty() {
                        p.citekey = format!("{}{}", p.first_author_surname().to_lowercase(), p.year);
                    }
                    if !p.title.is_empty() {
                        pubs.push(p);
                    }
                }
            }
            _ => {}
        }
    }
    pubs
}

pub fn export_csl_json(items: &[Publication]) -> String {
    let arr: Vec<serde_json::Value> = items
        .iter()
        .map(|p| {
            let authors: Vec<serde_json::Value> = p
                .authors
                .iter()
                .map(|a| {
                    if let Some((fam, giv)) = a.split_once(',') {
                        serde_json::json!({ "family": fam.trim(), "given": giv.trim() })
                    } else {
                        serde_json::json!({ "literal": a.trim() })
                    }
                })
                .collect();
            serde_json::json!({
                "id": p.citekey,
                "type": "article-journal",
                "title": p.title,
                "author": authors,
                "container-title": p.venue,
                "volume": p.volume,
                "page": p.pages,
                "DOI": normalize_doi(&p.doi),
                "issued": { "date-parts": [[p.year]] },
                "abstract": p.abstract_text,
            })
        })
        .collect();
    serde_json::to_string_pretty(&arr).unwrap_or_else(|_| "[]".into())
}

pub fn audit_bibtex(content: &str) -> Vec<String> {
    let mut issues = Vec::new();
    let mut keys = HashSet::new();
    let mut opens = 0usize;
    let mut closes = 0usize;
    let bytes = content.as_bytes();
    let mut i = 0usize;

    while i < bytes.len() {
        if bytes[i] == b'\\' && i + 1 < bytes.len() {
            i += 2;
            continue;
        }
        if bytes[i] == b'{' {
            opens += 1;
        } else if bytes[i] == b'}' {
            closes += 1;
        } else if bytes[i] == b'@' {
            let start = i + 1;
            let mut j = start;
            while j < bytes.len() && bytes[j].is_ascii_alphabetic() {
                j += 1;
            }
            let etype = content[start..j].to_lowercase();
            while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                j += 1;
            }
            if j < bytes.len()
                && (bytes[j] == b'{' || bytes[j] == b'(')
                && !matches!(etype.as_str(), "comment" | "preamble" | "string")
            {
                let rest = &content[j + 1..];
                if let Some(comma) = rest.find(',') {
                    let key = rest[..comma].trim();
                    if key.is_empty() {
                        issues.push("Empty BibTeX citekey detected.".to_string());
                    } else if !keys.insert(key.to_string()) {
                        issues.push(format!("Duplicate BibTeX citekey: {}", key));
                    }
                }
            }
        }
        i += 1;
    }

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
            let da = normalize_doi(&a.doi);
            let db = normalize_doi(&b.doi);
            if !da.is_empty() && da == db {
                pairs.push(DuplicatePair {
                    id_a: a.id.clone(),
                    id_b: b.id.clone(),
                    title_a: a.title.clone(),
                    title_b: b.title.clone(),
                    reason: format!("Exact DOI match ({})", da),
                    similarity: 1.0,
                });
                continue;
            }
            let ax_a = a.arxiv_id.trim().to_lowercase();
            let ax_b = b.arxiv_id.trim().to_lowercase();
            if !ax_a.is_empty() && ax_a == ax_b {
                pairs.push(DuplicatePair {
                    id_a: a.id.clone(),
                    id_b: b.id.clone(),
                    title_a: a.title.clone(),
                    title_b: b.title.clone(),
                    reason: format!("Exact arXiv ID match ({})", ax_a),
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
    for raw_token in text.split(|c: char| c.is_whitespace() || matches!(c, '(' | ')' | '[' | ']' | '<' | '>' | '"' | '\'')) {
        let clean = raw_token.trim_matches(|c: char| matches!(c, ',' | '.' | ';' | ':' | '!' | '?' | '}' | '{'));
        if clean.is_empty() {
            continue;
        }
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
        } else if lower.starts_with("nct") && clean.len() == 11 && clean[3..].chars().all(|c| c.is_ascii_digit()) {
            Some("ClinicalTrials.gov")
        } else {
            None
        };
        if let Some(k) = kind {
            let normalized = if k == "ClinicalTrials.gov" {
                clean.to_uppercase()
            } else {
                clean.to_string()
            };
            if seen.insert(normalized.clone()) {
                found.push(ReproArtifact {
                    kind: k.to_string(),
                    identifier: normalized,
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
    fn bibtex_ris_csl_roundtrip_and_dedup_verify() {
        let p = Publication {
            id: "1".into(),
            citekey: "vaswani2017".into(),
            title: "Attention Is All You Need".into(),
            authors: vec!["Vaswani, A.".into(), "Shazeer, N.".into()],
            year: 2017,
            venue: "NeurIPS".into(),
            volume: "30".into(),
            pages: "5998-6008".into(),
            doi: "https://doi.org/10.48550/arXiv.1706.03762".into(),
            arxiv_id: "1706.03762".into(),
            abstract_text: "Code [repo](https://github.com/tensorflow/tensor2tensor) and trial nct04280705.".into(),
            notes: String::new(),
            tags: vec!["transformers".into()],
            pdf_path: None,
            is_favorite: true,
            in_reading_queue: false,
            is_retracted: false,
            added_at: "2026-12-29".into(),
        };
        assert!(format_citation(&p, &CitationStyle::Apa7).contains("& Shazeer"));
        let bib = export_bibtex(&[p.clone()]);
        assert!(audit_bibtex(&bib).is_empty());
        let parsed_bib = parse_bibtex(&bib);
        assert_eq!(parsed_bib.len(), 1);
        assert_eq!(parsed_bib[0].citekey, "vaswani2017");

        let ris = export_ris(&[p.clone()]);
        let parsed_ris = parse_ris(&ris);
        assert_eq!(parsed_ris.len(), 1);
        assert_eq!(parsed_ris[0].title, "Attention Is All You Need");

        let csl = export_csl_json(&[p.clone()]);
        assert!(csl.contains("article-journal"));

        let artifacts = extract_repro_artifacts(&p.abstract_text);
        assert_eq!(artifacts.len(), 2);
        assert_eq!(artifacts[0].identifier, "https://github.com/tensorflow/tensor2tensor");
        assert_eq!(artifacts[1].identifier, "NCT04280705");
    }
}
