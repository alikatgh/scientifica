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
    p_raw: &str,
    decimals: usize,
) -> StatCheckStatus {
    let alpha = 0.05;
    let tol = if let Some((mant, exp_s)) = p_raw.split_once(['e', 'E']) {
        let mant_dec = mant.split_once('.').map(|(_, f)| f.len() as i32).unwrap_or(0);
        let exp = exp_s.parse::<i32>().unwrap_or(0);
        0.5 * 10f64.powi(exp - mant_dec) + 1e-12
    } else {
        let dec = decimals.clamp(1, 6) as i32;
        0.5 * 10f64.powi(-dec) + 1e-6
    };
    let ineq_eps = 1e-6;
    let is_consistent = match comparator {
        "=" => (computed_p - reported_p).abs() <= tol,
        "<" => computed_p < reported_p + ineq_eps,
        "<=" => computed_p <= reported_p + ineq_eps,
        ">" => computed_p > reported_p - ineq_eps,
        ">=" => computed_p >= reported_p - ineq_eps,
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
            let (kind, after_sym) = if bytes[i..].starts_with(b"chi2")
                || bytes[i..].starts_with(b"Chi2")
                || bytes[i..].starts_with(b"X2")
            {
                let len = if bytes[i..].starts_with(b"X2") { 2 } else { 4 };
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
            let p_start = skip_ws(bytes, cur);
            let Some((rep_p, after_p, rep_dec)) = parse_number_at(bytes, p_start) else {
                i = after_stat;
                continue;
            };
            if !(0.0..=1.0).contains(&rep_p) {
                i = after_p;
                continue;
            }
            if kind != StatTestKind::Z && df1.map(|d| d <= 0.0).unwrap_or(true) {
                i = after_p;
                continue;
            }
            if kind == StatTestKind::F && (df2.map(|d| d <= 0.0).unwrap_or(true) || stat_val < 0.0) {
                i = after_p;
                continue;
            }
            if kind == StatTestKind::Chi2 && stat_val < 0.0 {
                i = after_p;
                continue;
            }
            if kind == StatTestKind::R && stat_val.abs() > 1.0 {
                i = after_p;
                continue;
            }

            let p_raw = std::str::from_utf8(&bytes[p_start..after_p]).unwrap_or("");
            let computed_p = match kind {
                StatTestKind::T => student_t_two_tailed_p(stat_val, df1.unwrap_or(0.0)),
                StatTestKind::F => f_upper_tail_p(stat_val, df1.unwrap_or(0.0), df2.unwrap_or(0.0)),
                StatTestKind::R => pearson_r_two_tailed_p(stat_val, df1.unwrap_or(0.0)),
                StatTestKind::Chi2 => chi_square_upper_tail_p(stat_val, df1.unwrap_or(0.0)),
                StatTestKind::Z => normal_two_tailed_p(stat_val),
            };
            let status = classify_p_consistency(computed_p, comp, rep_p, p_raw, rep_dec);
            let excerpt = norm.get(i..after_p).unwrap_or("").trim().to_string();
            findings.push(StatCheckFinding {
                line: line_idx + 1,
                raw_excerpt: excerpt,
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
    // Markdown `## Abstract` ... next heading (UTF-8 safe without cross-string byte offset indexing)
    let mut in_abstract = false;
    let mut abs_buf = String::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if !in_abstract {
            if trimmed.eq_ignore_ascii_case("## abstract") || trimmed.eq_ignore_ascii_case("# abstract") {
                in_abstract = true;
            }
        } else if trimmed.starts_with('#') {
            break;
        } else {
            abs_buf.push_str(line);
            abs_buf.push('\n');
        }
    }
    if in_abstract {
        return strip_latex_for_word_count(&abs_buf)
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
            let pb = pref.as_bytes();
            if i + pb.len() < n && bytes[i..].starts_with(pb) {
                let prev_alnum = i > 0 && bytes[i - 1].is_ascii_alphanumeric();
                if prev_alnum {
                    continue;
                }
                let mut j = i + pb.len();
                while j < n && (bytes[j] == b' ' || bytes[j] == b'.' || bytes[j] == b'~') {
                    j += 1;
                }
                let start = j;
                while j < n && bytes[j].is_ascii_digit() {
                    j += 1;
                }
                if j > start {
                    if let Ok(num) = std::str::from_utf8(&bytes[start..j]).unwrap_or("").parse::<usize>() {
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

// MARK: - GRIMMER Variance / SD Granularity Auditor (Anaya 2016; Allard 2018)

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GrimmerResult {
    pub passed: bool,
    pub grim_passed: bool,
    pub reason: String,
    pub nearest_valid_sd: Option<f64>,
}

/// Checks whether a reported mean and standard deviation (sample `n - 1` or population `n`)
/// are mathematically possible for `n` integer observations (Likert / count scales).
/// Verifies both GRIM mean granularity and the integer sum-of-squares parity invariant:
/// `sum(x_i^2) ≡ sum(x_i) (mod 2)` together with the minimum sum-of-squares bound `Q_min(n, S)`.
pub fn grimmer_test(
    mean: f64,
    sd: f64,
    n: usize,
    mean_decimals: u32,
    sd_decimals: u32,
    sample_sd: bool,
) -> GrimmerResult {
    if !mean.is_finite() || !sd.is_finite() || sd < 0.0 || n < 2 {
        return GrimmerResult {
            passed: false,
            grim_passed: false,
            reason: "Invalid inputs: requires finite mean, sd >= 0, and n >= 2".into(),
            nearest_valid_sd: None,
        };
    }
    let dm = mean_decimals.min(6);
    let ds = sd_decimals.min(6);
    let eps_m = 0.5 * 10f64.powi(-(dm as i32)) + 1e-12;
    let eps_s = 0.5 * 10f64.powi(-(ds as i32)) + 1e-12;
    let nf = n as f64;
    let denom = if sample_sd { (n - 1) as f64 } else { nf };

    // Step 1: Enumerate all integer sums S consistent with the reported mean within rounding tolerance.
    let s_min = ((mean - eps_m) * nf).ceil() as i64;
    let s_max = ((mean + eps_m) * nf).floor() as i64;
    if s_min > s_max {
        return GrimmerResult {
            passed: false,
            grim_passed: false,
            reason: format!(
                "GRIM failed: no integer sum yields mean {:.*} for n = {}",
                dm as usize, mean, n
            ),
            nearest_valid_sd: None,
        };
    }

    // For very large n where >500 integer sums round to the same mean, granularity no longer constrains SD.
    if (s_max - s_min) > 500 {
        return GrimmerResult {
            passed: true,
            grim_passed: true,
            reason: "Granularity non-constraining for large n/precision ratio".into(),
            nearest_valid_sd: Some(sd),
        };
    }

    let sd_lo = (sd - eps_s).max(0.0);
    let sd_hi = sd + eps_s;
    let mut best_nearest_sd: Option<f64> = None;
    let mut best_dist = f64::INFINITY;

    for s in s_min..=s_max {
        let sf = s as f64;
        let q = s.div_euclid(n as i64);
        let r = s.rem_euclid(n as i64);
        // Minimum possible sum of squares for n integers summing to s
        let q_min: i128 = ((n as i64 - r) as i128) * (q as i128).pow(2)
            + (r as i128) * ((q + 1) as i128).pow(2);
        let base = (sf * sf) / nf;

        let q_lo = (denom * sd_lo * sd_lo + base - 1e-9).ceil() as i128;
        let q_hi = (denom * sd_hi * sd_hi + base + 1e-9).floor() as i128;
        let parity = (s.rem_euclid(2)) as i128;

        // Check if any integer Q in [max(q_lo, q_min), q_hi] matches parity S (mod 2)
        let start = q_lo.max(q_min);
        if start <= q_hi {
            let first_valid = if start.rem_euclid(2) == parity {
                start
            } else {
                start + 1
            };
            if first_valid <= q_hi {
                return GrimmerResult {
                    passed: true,
                    grim_passed: true,
                    reason: format!(
                        "Consistent (S = {}, Q = {}, exact SD = {:.4})",
                        s,
                        first_valid,
                        (((first_valid as f64 - base).max(0.0)) / denom).sqrt()
                    ),
                    nearest_valid_sd: Some((((first_valid as f64 - base).max(0.0)) / denom).sqrt()),
                };
            }
        }

        // Compute nearest mathematically valid SD (respecting Q >= q_min and Q ≡ S mod 2)
        let target_q = (denom * sd * sd + base).round() as i128;
        for cand_offset in -3i128..=3i128 {
            let cand_q = (target_q + cand_offset).max(q_min);
            if cand_q.rem_euclid(2) != parity {
                continue;
            }
            let cand_sd = (((cand_q as f64 - base).max(0.0)) / denom).sqrt();
            let dist = (cand_sd - sd).abs();
            if dist < best_dist {
                best_dist = dist;
                best_nearest_sd = Some(cand_sd);
            }
        }
    }

    GrimmerResult {
        passed: false,
        grim_passed: true,
        reason: match best_nearest_sd {
            Some(nsd) => format!(
                "GRIMMER FAIL: SD {:.*} impossible for integer mean {:.*} (n = {}); nearest valid SD = {:.*}",
                ds as usize, sd, dm as usize, mean, n, ds as usize, nsd
            ),
            None => format!(
                "GRIMMER FAIL: SD {:.*} impossible for integer mean {:.*} (n = {})",
                ds as usize, sd, dm as usize, mean, n
            ),
        },
        nearest_valid_sd: best_nearest_sd,
    }
}

// MARK: - Double-Blind Peer-Review Anonymization Auditor

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BlindLeakFinding {
    pub line: usize,
    pub category: String,
    pub matched: String,
    pub excerpt: String,
}

fn contains_email(line: &str) -> Option<String> {
    for tok in line.split(|c: char| c.is_whitespace() || matches!(c, '<' | '>' | '(' | ')' | '{' | '}' | ',' | ';' | '"' | '\'')) {
        if let Some((local, domain)) = tok.split_once('@') {
            if !local.is_empty()
                && !domain.is_empty()
                && domain.contains('.')
                && !domain.starts_with('.')
                && !domain.ends_with('.')
                && local.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | '+'))
                && domain.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-'))
            {
                return Some(tok.to_string());
            }
        }
    }
    None
}

fn contains_orcid(line: &str) -> Option<String> {
    let bytes = line.as_bytes();
    if bytes.len() < 19 {
        return None;
    }
    for i in 0..=bytes.len() - 19 {
        let s = &bytes[i..i + 19];
        if s[0..4].iter().all(|b| b.is_ascii_digit())
            && s[4] == b'-'
            && s[5..9].iter().all(|b| b.is_ascii_digit())
            && s[9] == b'-'
            && s[10..14].iter().all(|b| b.is_ascii_digit())
            && s[14] == b'-'
            && s[15..18].iter().all(|b| b.is_ascii_digit())
            && (s[18].is_ascii_digit() || s[18] == b'X')
        {
            if let Ok(found) = std::str::from_utf8(s) {
                return Some(found.to_string());
            }
        }
    }
    None
}

/// Audits a LaTeX or Markdown manuscript for double-blind anonymization leaks before submission
/// to venues such as NeurIPS, ICML, ICLR, ACL, or double-blind Nature/journal tracks.
pub fn audit_double_blind(text: &str, custom_deny_terms: &[String]) -> Vec<BlindLeakFinding> {
    let mut findings = Vec::new();
    let self_cite_phrases = [
        "in our previous work",
        "our previous paper",
        "our earlier work",
        "we previously showed",
        "we previously introduced",
        "our laboratory",
        "our lab ",
        "our institution",
        "funded by",
        "supported by grant",
        "grant no.",
        "grant #",
    ];
    let ack_markers = [
        "\\section*{acknowledg",
        "\\section{acknowledg",
        "\\begin{acks}",
        "\\thanks{",
        "## acknowledg",
    ];
    let non_anon_hosts = [
        "github.com/",
        "gitlab.com/",
        "bitbucket.org/",
        "huggingface.co/",
    ];

    let deny_lower: Vec<String> = custom_deny_terms
        .iter()
        .map(|t| t.trim().to_lowercase())
        .filter(|t| t.len() >= 2)
        .collect();

    for (idx, raw_line) in text.lines().enumerate() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() || trimmed.starts_with('%') {
            continue;
        }
        let line_no = idx + 1;
        let lower = raw_line.to_lowercase();
        let excerpt: String = trimmed.chars().take(100).collect();

        for phrase in &self_cite_phrases {
            if lower.contains(phrase) {
                findings.push(BlindLeakFinding {
                    line: line_no,
                    category: "Self-Identifying Phrase".into(),
                    matched: (*phrase).into(),
                    excerpt: excerpt.clone(),
                });
                break;
            }
        }

        for marker in &ack_markers {
            if lower.contains(marker) {
                findings.push(BlindLeakFinding {
                    line: line_no,
                    category: "Acknowledgments / Funding".into(),
                    matched: (*marker).into(),
                    excerpt: excerpt.clone(),
                });
                break;
            }
        }

        if !lower.contains("anonymous.4open.science") {
            for host in &non_anon_hosts {
                if lower.contains(host) {
                    findings.push(BlindLeakFinding {
                        line: line_no,
                        category: "Non-Anonymous Repository URL".into(),
                        matched: (*host).into(),
                        excerpt: excerpt.clone(),
                    });
                    break;
                }
            }
        }

        if let Some(email) = contains_email(raw_line) {
            findings.push(BlindLeakFinding {
                line: line_no,
                category: "Author Email Address".into(),
                matched: email,
                excerpt: excerpt.clone(),
            });
        }

        if let Some(orcid) = contains_orcid(raw_line) {
            findings.push(BlindLeakFinding {
                line: line_no,
                category: "Author ORCID".into(),
                matched: orcid,
                excerpt: excerpt.clone(),
            });
        }

        for deny in &deny_lower {
            if lower.contains(deny.as_str()) {
                findings.push(BlindLeakFinding {
                    line: line_no,
                    category: "Denied Author / Institution".into(),
                    matched: deny.clone(),
                    excerpt: excerpt.clone(),
                });
            }
        }
    }

    findings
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

    #[test]
    fn grimmer_catches_integer_parity_impossible_sd_and_passes_valid_sd() {
        // Textbook Anaya/Allard parity failure: n=10, mean=5.00 (S=50 even), sd=1.00 requires Q=259 (odd!)
        let fail = grimmer_test(5.00, 1.00, 10, 2, 2, true);
        assert!(fail.grim_passed);
        assert!(!fail.passed);
        assert!(fail.nearest_valid_sd.is_some());

        // Valid nearby SD: Q=258 -> sqrt(8/9) = 0.9428 -> 0.94
        let pass = grimmer_test(5.00, 0.94, 10, 2, 2, true);
        assert!(pass.grim_passed);
        assert!(pass.passed);

        // GRIM failure fails GRIMMER immediately
        let grim_fail = grimmer_test(3.45, 1.12, 18, 2, 2, true);
        assert!(!grim_fail.grim_passed);
        assert!(!grim_fail.passed);
    }

    #[test]
    fn double_blind_audit_catches_leaks_and_passes_clean_anonymous_draft() {
        let leaky = "\
            % Comment mentioning github.com/ignored should not trigger\n\
            In our previous work we introduced this architecture.\n\
            Code is hosted at https://github.com/my-lab/secret-repo.\n\
            Contact alice@stanford.edu (ORCID 0000-0002-1825-0097).\n\
            \\section*{Acknowledgments}\n\
            Funded by NSF Grant #12345 at Stanford University.\n";
        let leaks = audit_double_blind(leaky, &["Stanford".into()]);
        assert!(leaks.iter().any(|f| f.category == "Self-Identifying Phrase"));
        assert!(leaks.iter().any(|f| f.category == "Non-Anonymous Repository URL"));
        assert!(leaks.iter().any(|f| f.category == "Author Email Address"));
        assert!(leaks.iter().any(|f| f.category == "Author ORCID"));
        assert!(leaks.iter().any(|f| f.category == "Acknowledgments / Funding"));
        assert!(leaks.iter().any(|f| f.category == "Denied Author / Institution"));

        let clean = "\
            \\section{Introduction}\n\
            Prior studies \\cite{vaswani2017attention} evaluated attention scaling.\n\
            Code is archived anonymously at https://anonymous.4open.science/r/study-1234.\n";
        let clean_leaks = audit_double_blind(clean, &["Stanford".into()]);
        assert!(clean_leaks.is_empty());
    }

    #[test]
    fn forensic_utf8_and_statcheck_inequality_regressions() {
        // RST-01 / RST-06 / RST-21: Multi-byte UTF-8 near statcheck, figures, and abstract boundaries must never panic
        let utf8_prose = "München α-helix — μ = 4.2, β = 0.8; Figure 1 and Figure 3 show effect: t(28) = 2.45, p = 0.021. χ²(1) = 0.10, p < 0.05. z = 0.10, p = 1.2e-4.";
        let findings = statcheck_text(utf8_prose);
        assert!(findings.len() >= 2);
        // RST-12: t(28)=2.45 has p≈0.0208 (Consistent), while χ²(1)=0.10 has p≈0.75 vs p < 0.05 (DecisionError)
        assert_eq!(findings[0].status, StatCheckStatus::Consistent);
        assert!(findings.iter().any(|f| f.status == StatCheckStatus::DecisionError));

        let gaps = find_sequence_gaps("Übersicht: Figure 1 und Figure 3 (μm).", &["Figure"], "Figure");
        assert_eq!(gaps.len(), 1);

        let ris = "\u{FEFF}TY  - JOUR\r\nTI  - Über Café\r\nAU  - Müller, Hans\r\nPY  - 2026\r\nER  - \r\n";
        let pubs = crate::citations::parse_ris(ris);
        assert_eq!(pubs.len(), 1);
        assert_eq!(pubs[0].title, "Über Café");
    }
}
