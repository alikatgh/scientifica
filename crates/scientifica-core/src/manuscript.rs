// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Pre-Submission Manuscript Flight-Check, Statistical Reporting Consistency Auditor
// (statcheck: Nuijten et al. 2016, Behavior Research Methods), Cross-Reference Verifier & CRediT Generator.

use crate::biostats::{
    chi_square_upper_tail_p, f_upper_tail_p, normal_two_tailed_p, pearson_r_two_tailed_p,
    student_t_two_tailed_p,
};
use crate::citations::Publication;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum StatTestKind {
    T,
    F,
    R,
    Chi2,
    Z,
}

impl StatTestKind {
    pub fn label(&self) -> &'static str {
        match self {
            Self::T => "t",
            Self::F => "F",
            Self::R => "r",
            Self::Chi2 => "chi2",
            Self::Z => "z",
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum StatCheckStatus {
    Consistent,
    Inconsistency,
    DecisionError,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StatCheckFinding {
    pub line: usize,
    pub raw_excerpt: String,
    pub test_kind: StatTestKind,
    pub df1: Option<f64>,
    pub df2: Option<f64>,
    pub statistic: f64,
    pub comparator: String,
    pub reported_p: f64,
    pub computed_p: f64,
    pub status: StatCheckStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JournalBudgetSpec {
    pub key: &'static str,
    pub name: &'static str,
    pub max_body_words: usize,
    pub max_abstract_words: usize,
    pub max_references: usize,
}

pub const JOURNAL_BUDGETS: &[JournalBudgetSpec] = &[
    JournalBudgetSpec { key: "nature", name: "Nature (Article)", max_body_words: 3000, max_abstract_words: 150, max_references: 50 },
    JournalBudgetSpec { key: "science", name: "Science (Research Article)", max_body_words: 4500, max_abstract_words: 125, max_references: 60 },
    JournalBudgetSpec { key: "cell", name: "Cell (Article)", max_body_words: 7000, max_abstract_words: 150, max_references: 90 },
    JournalBudgetSpec { key: "nejm", name: "NEJM (Original Article)", max_body_words: 2700, max_abstract_words: 250, max_references: 40 },
    JournalBudgetSpec { key: "lancet", name: "The Lancet (Article)", max_body_words: 3500, max_abstract_words: 300, max_references: 30 },
    JournalBudgetSpec { key: "jama", name: "JAMA (Original Investigation)", max_body_words: 3000, max_abstract_words: 350, max_references: 60 },
    JournalBudgetSpec { key: "pnas", name: "PNAS (Research Report)", max_body_words: 4000, max_abstract_words: 250, max_references: 60 },
    JournalBudgetSpec { key: "neurips", name: "NeurIPS (9-page Main)", max_body_words: 5500, max_abstract_words: 250, max_references: 100 },
    JournalBudgetSpec { key: "icml", name: "ICML (8-page Main)", max_body_words: 5000, max_abstract_words: 250, max_references: 100 },
    JournalBudgetSpec { key: "elife", name: "eLife (Research Article)", max_body_words: 6000, max_abstract_words: 200, max_references: 120 },
];

pub fn lookup_journal_budget(key: &str) -> Option<&'static JournalBudgetSpec> {
    let k = key.trim().to_lowercase();
    JOURNAL_BUDGETS
        .iter()
        .find(|j| j.key == k || j.name.to_lowercase().contains(&k))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DraftMarkerHit {
    pub line: usize,
    pub marker: String,
    pub excerpt: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ComplianceCheck {
    pub label: String,
    pub present: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManuscriptFlightReport {
    pub body_words: usize,
    pub abstract_words: usize,
    pub unique_citations: usize,
    pub matched_citations: Vec<String>,
    pub missing_citations: Vec<String>,
    pub retracted_citations: Vec<String>,
    pub undefined_refs: Vec<String>,
    pub unused_labels: Vec<String>,
    pub figure_sequence_gaps: Vec<String>,
    pub table_sequence_gaps: Vec<String>,
    pub draft_markers: Vec<DraftMarkerHit>,
    pub compliance_checks: Vec<ComplianceCheck>,
    pub stat_findings: Vec<StatCheckFinding>,
    pub journal_warnings: Vec<String>,
}

// MARK: - Linear-Time Statistical Reporting Auditor (statcheck — Nuijten et al. 2016)

fn parse_number_at(bytes: &[u8], mut i: usize) -> Option<(f64, usize, usize)> {
    while i < bytes.len() && bytes[i].is_ascii_whitespace() {
        i += 1;
    }
    let start = i;
    if i < bytes.len() && (bytes[i] == b'-' || bytes[i] == b'+') {
        i += 1;
    }
    let mut saw_digit = false;
    let mut saw_dot = false;
    let mut decimals = 0usize;
    while i < bytes.len() {
        let b = bytes[i];
        if b.is_ascii_digit() {
            saw_digit = true;
            if saw_dot {
                decimals += 1;
            }
            i += 1;
        } else if b == b'.' && !saw_dot {
            saw_dot = true;
            i += 1;
        } else {
            break;
        }
    }
    if !saw_digit {
        return None;
    }
    // Optional scientific notation (e.g., 1.2e-4)
    if i < bytes.len() && (bytes[i] == b'e' || bytes[i] == b'E') {
        let exp_start = i;
        i += 1;
        if i < bytes.len() && (bytes[i] == b'+' || bytes[i] == b'-') {
            i += 1;
        }
        let mut exp_digits = false;
        while i < bytes.len() && bytes[i].is_ascii_digit() {
            exp_digits = true;
            i += 1;
        }
        if !exp_digits {
            i = exp_start;
        }
    }
    let slice = std::str::from_utf8(&bytes[start..i]).ok()?;
    let val = slice.parse::<f64>().ok()?;
    val.is_finite().then_some((val, i, decimals))
}

fn skip_ws(bytes: &[u8], mut i: usize) -> usize {
    while i < bytes.len() && bytes[i].is_ascii_whitespace() {
        i += 1;
    }
    i
}

fn classify_p_consistency(
    computed_p: f64,
    comparator: &str,
    reported_p: f64,
    decimals: usize,
) -> StatCheckStatus {
    let alpha = 0.05;
    let dec = decimals.clamp(1, 6) as i32;
    let tol = 0.5 * 10f64.powi(-dec) + 1e-6;
    let is_consistent = match comparator {
        "=" => (computed_p - reported_p).abs() <= tol,
        "<" | "<=" => computed_p <= reported_p + tol,
        ">" | ">=" => computed_p >= reported_p - tol,
        _ => false,
    };
    if is_consistent {
        return StatCheckStatus::Consistent;
    }
    let reported_sig = match comparator {
        "=" => reported_p < alpha,
        "<" | "<=" => reported_p <= alpha,
        ">" | ">=" => false,
        _ => false,
    };
    let computed_sig = computed_p < alpha;
    if reported_sig != computed_sig {
        StatCheckStatus::DecisionError
    } else {
        StatCheckStatus::Inconsistency
    }
}

/// Scans LaTeX, Markdown, or plain text in O(n) time for APA/journal-style statistical tests
/// (`t(df) = x, p = y`, `F(df1, df2) = x, p = y`, `r(df) = x, p = y`, `chi2(df) = x, p = y`, `z = x, p = y`)
/// and compares reported p-values against exact recomputed values.
pub fn statcheck_text(text: &str) -> Vec<StatCheckFinding> {
    let mut findings = Vec::new();
    // Normalize common unicode math symbols & LaTeX shorthands line-by-line
    for (line_idx, raw_line) in text.lines().enumerate() {
        let norm = raw_line
            .replace("χ²", "chi2")
            .replace("χ2", "chi2")
            .replace("\\chi^2", "chi2")
            .replace("\\chi^{2}", "chi2")
            .replace('−', "-")
            .replace('–', "-")
            .replace('$', " ");
        let bytes = norm.as_bytes();
        let n = bytes.len();
        let mut i = 0usize;
        while i < n {
            // Check word boundary before test symbol
            let prev_alnum = i > 0 && bytes[i - 1].is_ascii_alphanumeric();
            if prev_alnum {
                i += 1;
                continue;
            }
            let (kind, after_sym) = if norm[i..].starts_with("chi2") || norm[i..].starts_with("Chi2") || norm[i..].starts_with("X2") {
                let len = if norm[i..].starts_with("X2") { 2 } else { 4 };
                (StatTestKind::Chi2, i + len)
            } else if bytes[i] == b't' || bytes[i] == b'T' {
                (StatTestKind::T, i + 1)
            } else if bytes[i] == b'F' {
                (StatTestKind::F, i + 1)
            } else if bytes[i] == b'r' {
                (StatTestKind::R, i + 1)
            } else if bytes[i] == b'z' || bytes[i] == b'Z' {
                (StatTestKind::Z, i + 1)
            } else {
                i += 1;
                continue;
            };

            let mut cur = skip_ws(bytes, after_sym);
            let mut df1 = None;
            let mut df2 = None;

            if kind != StatTestKind::Z {
                if cur >= n || bytes[cur] != b'(' {
                    i += 1;
                    continue;
                }
                cur += 1;
                let Some((d1, next1, _)) = parse_number_at(bytes, cur) else {
                    i += 1;
                    continue;
                };
                df1 = Some(d1);
                cur = skip_ws(bytes, next1);
                if kind == StatTestKind::F {
                    if cur >= n || bytes[cur] != b',' {
                        i += 1;
                        continue;
                    }
                    cur += 1;
                    let Some((d2, next2, _)) = parse_number_at(bytes, cur) else {
                        i += 1;
                        continue;
                    };
                    df2 = Some(d2);
                    cur = skip_ws(bytes, next2);
                } else if kind == StatTestKind::Chi2 && cur < n && bytes[cur] == b',' {
                    // Skip optional `, N = 120` inside chi2(df, N = 120)
                    while cur < n && bytes[cur] != b')' {
                        cur += 1;
                    }
                }
                if cur >= n || bytes[cur] != b')' {
                    i += 1;
                    continue;
                }
                cur = skip_ws(bytes, cur + 1);
            }

            if cur >= n || bytes[cur] != b'=' {
                i += 1;
                continue;
            }
            cur += 1;
            let Some((stat_val, after_stat, _)) = parse_number_at(bytes, cur) else {
                i += 1;
                continue;
            };
            cur = skip_ws(bytes, after_stat);
            if cur >= n || (bytes[cur] != b',' && bytes[cur] != b';') {
                i = after_stat;
                continue;
            }
            cur = skip_ws(bytes, cur + 1);
            if cur >= n || (bytes[cur] != b'p' && bytes[cur] != b'P') {
                i = after_stat;
                continue;
            }
            cur = skip_ws(bytes, cur + 1);
            let comp = if cur + 1 < n && &bytes[cur..cur + 2] == b"<=" {
                cur += 2;
                "<="
            } else if cur + 1 < n && &bytes[cur..cur + 2] == b">=" {
                cur += 2;
                ">="
            } else if cur < n && bytes[cur] == b'=' {
                cur += 1;
                "="
            } else if cur < n && bytes[cur] == b'<' {
                cur += 1;
                "<"
            } else if cur < n && bytes[cur] == b'>' {
                cur += 1;
                ">"
            } else {
                i = after_stat;
                continue;
            };
            let Some((rep_p, after_p, rep_dec)) = parse_number_at(bytes, cur) else {
                i = after_stat;
                continue;
            };
            if !(0.0..=1.0).contains(&rep_p) {
                i = after_p;
                continue;
            }

            let computed_p = match kind {
                StatTestKind::T => student_t_two_tailed_p(stat_val, df1.unwrap_or(0.0)),
                StatTestKind::F => f_upper_tail_p(stat_val, df1.unwrap_or(0.0), df2.unwrap_or(0.0)),
                StatTestKind::R => pearson_r_two_tailed_p(stat_val, df1.unwrap_or(0.0)),
                StatTestKind::Chi2 => chi_square_upper_tail_p(stat_val, df1.unwrap_or(0.0)),
                StatTestKind::Z => normal_two_tailed_p(stat_val),
            };
            let status = classify_p_consistency(computed_p, comp, rep_p, rep_dec);
            findings.push(StatCheckFinding {
                line: line_idx + 1,
                raw_excerpt: norm[i..after_p].trim().to_string(),
                test_kind: kind,
                df1,
                df2,
                statistic: stat_val,
                comparator: comp.to_string(),
                reported_p: rep_p,
                computed_p,
                status,
            });
            i = after_p;
        }
    }
    findings
}

// MARK: - Pre-Submission Manuscript Flight-Check

fn strip_latex_for_word_count(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for line in text.lines() {
        // Strip unescaped LaTeX % comments
        let clean_line = match line.find('%') {
            Some(pos) if pos == 0 || line.as_bytes()[pos - 1] != b'\\' => &line[..pos],
            _ => line,
        };
        let chars: Vec<char> = clean_line.chars().collect();
        let mut i = 0;
        while i < chars.len() {
            if chars[i] == '\\' {
                i += 1;
                while i < chars.len() && chars[i].is_ascii_alphabetic() {
                    i += 1;
                }
                if i < chars.len() && chars[i] == '*' {
                    i += 1;
                }
                out.push(' ');
            } else if matches!(chars[i], '{' | '}' | '[' | ']' | '$' | '~') {
                out.push(' ');
                i += 1;
            } else {
                out.push(chars[i]);
                i += 1;
            }
        }
        out.push(' ');
    }
    out
}

fn extract_abstract_words(text: &str) -> usize {
    if let (Some(s), Some(e)) = (text.find("\\begin{abstract}"), text.find("\\end{abstract}")) {
        if e > s + 16 {
            return strip_latex_for_word_count(&text[s + 16..e])
                .split_whitespace()
                .count();
        }
    }
    // Markdown `## Abstract` ... next heading
    let lower = text.to_lowercase();
    if let Some(pos) = lower.find("## abstract") {
        let rest = &text[pos + 11..];
        let end = rest.find("\n#").unwrap_or(rest.len());
        return strip_latex_for_word_count(&rest[..end])
            .split_whitespace()
            .count();
    }
    0
}

fn extract_braced_commands(text: &str, commands: &[&str]) -> Vec<String> {
    let mut out = Vec::new();
    let bytes = text.as_bytes();
    let n = bytes.len();
    let mut i = 0;
    while i < n {
        if bytes[i] == b'\\' {
            let start = i + 1;
            let mut j = start;
            while j < n && bytes[j].is_ascii_alphabetic() {
                j += 1;
            }
            let cmd = &text[start..j];
            if j < n && bytes[j] == b'*' {
                j += 1;
            }
            if commands.contains(&cmd) {
                // Skip optional [...] arguments
                while j < n && bytes[j] == b'[' {
                    while j < n && bytes[j] != b']' {
                        j += 1;
                    }
                    if j < n {
                        j += 1;
                    }
                }
                if j < n && bytes[j] == b'{' {
                    let arg_start = j + 1;
                    let mut k = arg_start;
                    while k < n && bytes[k] != b'}' {
                        k += 1;
                    }
                    if k < n {
                        out.push(text[arg_start..k].to_string());
                        i = k + 1;
                        continue;
                    }
                }
            }
        }
        i += 1;
    }
    out
}

fn find_sequence_gaps(text: &str, prefixes: &[&str], label: &str) -> Vec<String> {
    let mut nums = BTreeSet::new();
    let bytes = text.as_bytes();
    let n = bytes.len();
    let mut i = 0;
    while i < n {
        for &pref in prefixes {
            if i + pref.len() < n && text[i..].starts_with(pref) {
                let prev_alnum = i > 0 && bytes[i - 1].is_ascii_alphanumeric();
                if prev_alnum {
                    continue;
                }
                let mut j = i + pref.len();
                while j < n && (bytes[j] == b' ' || bytes[j] == b'.' || bytes[j] == b'~') {
                    j += 1;
                }
                let start = j;
                while j < n && bytes[j].is_ascii_digit() {
                    j += 1;
                }
                if j > start {
                    if let Ok(num) = text[start..j].parse::<usize>() {
                        if (1..=200).contains(&num) {
                            nums.insert(num);
                        }
                    }
                }
            }
        }
        i += 1;
    }
    let mut gaps = Vec::new();
    if let Some(&max_num) = nums.iter().next_back() {
        for expected in 1..=max_num {
            if !nums.contains(&expected) {
                gaps.push(format!("{} {} never referenced (max referenced: {})", label, expected, max_num));
            }
        }
    }
    gaps
}

pub fn audit_manuscript(
    text: &str,
    library: &[Publication],
    target_journal: Option<&str>,
) -> ManuscriptFlightReport {
    let body_words = strip_latex_for_word_count(text).split_whitespace().count();
    let abstract_words = extract_abstract_words(text);

    // 1. Citations (\cite*, \citep, \citet, \parencite, \textcite, \autocite, and Pandoc [@key])
    let mut cited_keys = BTreeSet::new();
    for raw_arg in extract_braced_commands(
        text,
        &["cite", "citep", "citet", "parencite", "textcite", "autocite", "footcite"],
    ) {
        for part in raw_arg.split(',') {
            let k = part.trim();
            if !k.is_empty() && k != "?" {
                cited_keys.insert(k.to_string());
            }
        }
    }
    // Pandoc [@key]
    let bytes = text.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'[' {
            let end = text[i + 1..].find(']').map(|o| i + 1 + o);
            if let Some(e) = end {
                let slice = &text[i + 1..e];
                if slice.len() <= 500 && slice.contains('@') {
                    let mut p = 0;
                    let sb = slice.as_bytes();
                    while p < sb.len() {
                        if sb[p] == b'@' {
                            let ks = p + 1;
                            let mut ke = ks;
                            while ke < sb.len()
                                && (sb[ke].is_ascii_alphanumeric()
                                    || matches!(sb[ke], b'_' | b'-' | b':' | b'.'))
                            {
                                ke += 1;
                            }
                            let key = slice[ks..ke].trim_end_matches(['.', ',', ';']);
                            if !key.is_empty() {
                                cited_keys.insert(key.to_string());
                            }
                            p = ke;
                        } else {
                            p += 1;
                        }
                    }
                }
                i = e + 1;
                continue;
            }
        }
        i += 1;
    }

    let lib_by_key: HashMap<String, &Publication> = library
        .iter()
        .map(|p| (p.citekey.trim().to_lowercase(), p))
        .collect();
    let mut matched_citations = Vec::new();
    let mut missing_citations = Vec::new();
    let mut retracted_citations = Vec::new();
    for k in &cited_keys {
        match lib_by_key.get(&k.to_lowercase()) {
            Some(pub_item) => {
                matched_citations.push(k.clone());
                if pub_item.is_retracted {
                    retracted_citations.push(k.clone());
                }
            }
            None => missing_citations.push(k.clone()),
        }
    }

    // 2. LaTeX \label / \ref cross-reference check
    let labels: HashSet<String> = extract_braced_commands(text, &["label"])
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    let refs: HashSet<String> = extract_braced_commands(text, &["ref", "eqref", "autoref", "cref", "Cref", "pageref"])
        .into_iter()
        .flat_map(|s| s.split(',').map(|x| x.trim().to_string()).collect::<Vec<_>>())
        .filter(|s| !s.is_empty())
        .collect();
    let mut undefined_refs: Vec<String> = refs.difference(&labels).cloned().collect();
    undefined_refs.sort();
    let mut unused_labels: Vec<String> = labels.difference(&refs).cloned().collect();
    unused_labels.sort();

    // 3. Figure & Table numbering gaps
    let figure_sequence_gaps = find_sequence_gaps(text, &["Figure", "Fig."], "Figure");
    let table_sequence_gaps = find_sequence_gaps(text, &["Table"], "Table");

    // 4. Draft / placeholder leak detection
    let mut draft_markers = Vec::new();
    let marker_tokens = ["TODO", "FIXME", "TBD", "XXX", "??", "[citation needed]", "\\cite{?}"];
    for (idx, line) in text.lines().enumerate() {
        for &tok in &marker_tokens {
            if line.contains(tok) {
                draft_markers.push(DraftMarkerHit {
                    line: idx + 1,
                    marker: tok.to_string(),
                    excerpt: line.trim().chars().take(90).collect(),
                });
                break;
            }
        }
    }

    // 5. Mandatory journal compliance statements
    let lower = text.to_lowercase();
    let compliance_checks = vec![
        ComplianceCheck {
            label: "Data Availability Statement".into(),
            present: lower.contains("data availability") || lower.contains("data are available"),
        },
        ComplianceCheck {
            label: "Code Availability Statement".into(),
            present: lower.contains("code availability") || lower.contains("source code is available") || lower.contains("github.com/"),
        },
        ComplianceCheck {
            label: "Author Contributions (CRediT)".into(),
            present: lower.contains("author contributions") || lower.contains("credit") || lower.contains("conceptualization"),
        },
        ComplianceCheck {
            label: "Competing Interests / COI".into(),
            present: lower.contains("competing interest") || lower.contains("conflict of interest") || lower.contains("declare no competing"),
        },
        ComplianceCheck {
            label: "Ethics / IRB / Protocol Approval".into(),
            present: lower.contains("ethics") || lower.contains("institutional review board") || lower.contains("irb") || lower.contains("iacuc") || lower.contains("informed consent"),
        },
    ];

    // 6. Statistical reporting audit (statcheck)
    let stat_findings = statcheck_text(text);

    // 7. Target journal desk-reject budget check
    let mut journal_warnings = Vec::new();
    if let Some(j_key) = target_journal {
        if let Some(spec) = lookup_journal_budget(j_key) {
            if body_words > spec.max_body_words {
                journal_warnings.push(format!(
                    "{}: body length ({} words) exceeds limit of {} words",
                    spec.name, body_words, spec.max_body_words
                ));
            }
            if abstract_words > spec.max_abstract_words {
                journal_warnings.push(format!(
                    "{}: abstract ({} words) exceeds limit of {} words",
                    spec.name, abstract_words, spec.max_abstract_words
                ));
            }
            if cited_keys.len() > spec.max_references {
                journal_warnings.push(format!(
                    "{}: unique citations ({}) exceed limit of {}",
                    spec.name,
                    cited_keys.len(),
                    spec.max_references
                ));
            }
        }
    }

    ManuscriptFlightReport {
        body_words,
        abstract_words,
        unique_citations: cited_keys.len(),
        matched_citations,
        missing_citations,
        retracted_citations,
        undefined_refs,
        unused_labels,
        figure_sequence_gaps,
        table_sequence_gaps,
        draft_markers,
        compliance_checks,
        stat_findings,
        journal_warnings,
    }
}

// MARK: - CRediT 14-Role Taxonomy (ANSI/NISO Z39.104-2022)

pub const CREDIT_ROLES: &[&str] = &[
    "Conceptualization",
    "Data curation",
    "Formal analysis",
    "Funding acquisition",
    "Investigation",
    "Methodology",
    "Project administration",
    "Resources",
    "Software",
    "Supervision",
    "Validation",
    "Visualization",
    "Writing – original draft",
    "Writing – review & editing",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreditAuthor {
    pub name: String,
    pub orcid: String,
    pub roles: BTreeMap<String, String>, // Role -> "Lead" | "Equal" | "Supporting"
}

pub fn format_credit_prose(authors: &[CreditAuthor]) -> String {
    authors
        .iter()
        .filter(|a| !a.name.trim().is_empty() && !a.roles.is_empty())
        .map(|a| {
            let role_list: Vec<String> = a
                .roles
                .iter()
                .map(|(r, deg)| {
                    if deg.is_empty() {
                        r.clone()
                    } else {
                        format!("{} ({})", r, deg)
                    }
                })
                .collect();
            format!("{}: {}.", a.name.trim(), role_list.join(", "))
        })
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn statcheck_detects_consistent_inconsistent_and_decision_errors() {
        let prose = "\
            Treatment improved survival, t(28) = 2.41, p = 0.023.\n\
            Baseline variance differed, F(2, 45) = 4.10, p = 0.023.\n\
            Spurious report claimed significance, t(20) = 1.10, p = 0.012.\n\
            Correlation was strong, r(30) = 0.65, p < 0.001.\n\
            Chi-square association, χ²(1, N = 100) = 6.63, p = 0.010.\n\
            Z-score test, z = 1.96, p = 0.050.\n";

        let findings = statcheck_text(prose);
        assert_eq!(findings.len(), 6);
        assert_eq!(findings[0].status, StatCheckStatus::Consistent);
        assert_eq!(findings[1].status, StatCheckStatus::Consistent);
        assert_eq!(findings[2].status, StatCheckStatus::DecisionError);
        assert_eq!(findings[3].status, StatCheckStatus::Consistent);
        assert_eq!(findings[4].status, StatCheckStatus::Consistent);
        assert_eq!(findings[5].status, StatCheckStatus::Consistent);
    }

    #[test]
    fn manuscript_flight_check_catches_refs_gaps_todos_and_retracted_cites() {
        let mut retracted_pub = crate::storage::starter_publications().remove(0);
        retracted_pub.citekey = "bad2020".into();
        retracted_pub.is_retracted = true;
        let ok_pub = crate::storage::starter_publications().remove(0);

        let tex = format!(
            "\\begin{{abstract}}Short summary.\\end{{abstract}}\n\
             As shown in Figure 1 and Figure 3 (see \\ref{{fig:missing}}), we cite \\cite{{{}, bad2020, ghost2099}}.\n\
             \\label{{fig:unused}}\n\
             TODO: add final table.\n\
             Data Availability: Zenodo. Competing Interests: None.\n\
             Result: t(18) = 0.50, p = 0.01.\n",
            ok_pub.citekey
        );

        let report = audit_manuscript(&tex, &[ok_pub, retracted_pub], Some("nature"));
        assert_eq!(report.matched_citations.len(), 2);
        assert_eq!(report.missing_citations, vec!["ghost2099"]);
        assert_eq!(report.retracted_citations, vec!["bad2020"]);
        assert_eq!(report.undefined_refs, vec!["fig:missing"]);
        assert_eq!(report.unused_labels, vec!["fig:unused"]);
        assert_eq!(report.figure_sequence_gaps.len(), 1);
        assert_eq!(report.draft_markers.len(), 1);
        assert_eq!(report.stat_findings.len(), 1);
        assert_eq!(report.stat_findings[0].status, StatCheckStatus::DecisionError);
    }
}
