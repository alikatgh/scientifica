// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Native Scientific File Extension Parser & Inspector (Apache-2.0, zero external format deps).
// Supports: .pdf, .csv, .tsv, .ipynb, .fasta/.fa/.fna/.faa, .fastq/.fq, .pdb/.cif/.mmcif,
//           .sdf/.mol, .tex/.ltx/.qmd/.rmd/.typ/.md, .bib/.ris/.enw/.nbib, .xfdf, .scientifica-pack.

use crate::biostats::descriptive_stats;
use crate::chemistry::formula_molar_mass;
use crate::citations::{parse_bibtex, parse_ris};
use crate::genomics::dna_summary;
use crate::manuscript::{audit_double_blind, statcheck_text};
use crate::pdf_pro::{compute_pdf_stats, import_annotations_xfdf};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScientificFileKind {
    Pdf,
    TabularData,
    JupyterNotebook,
    SequenceFasta,
    SequenceFastq,
    StructurePdb,
    StructureCif,
    ChemistryMolSdf,
    Manuscript,
    Bibliography,
    XfdfAnnotations,
    ResearchPack,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NumericColumnSummary {
    pub column: String,
    pub n: usize,
    pub mean: f64,
    pub sd: f64,
    pub median: f64,
    pub iqr: f64,
    pub min: f64,
    pub max: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TabularInspection {
    pub delimiter: String,
    pub headers: Vec<String>,
    pub row_count: usize,
    pub col_count: usize,
    pub numeric_summaries: Vec<NumericColumnSummary>,
    pub preview_rows: Vec<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotebookCellSummary {
    pub index: usize,
    pub cell_type: String,
    pub execution_count: Option<i64>,
    pub source: String,
    pub output_text: Option<String>,
    pub has_image_output: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotebookInspection {
    pub kernel_name: String,
    pub language: String,
    pub nbformat: i64,
    pub total_cells: usize,
    pub code_cells: usize,
    pub markdown_cells: usize,
    pub cells: Vec<NotebookCellSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SequenceRecordSummary {
    pub id: String,
    pub description: String,
    pub alphabet: String,
    pub length: usize,
    pub gc_percent: Option<f64>,
    pub tm_celsius: Option<f64>,
    pub mean_phred: Option<f64>,
    pub q30_percent: Option<f64>,
    pub preview: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SequenceInspection {
    pub record_count: usize,
    pub total_bases_or_residues: usize,
    pub records: Vec<SequenceRecordSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StructureInspection {
    pub title: String,
    pub method: String,
    pub resolution_angstrom: Option<f64>,
    pub atom_count: usize,
    pub residue_count: usize,
    pub chains: Vec<String>,
    pub ligands: Vec<String>,
    pub helix_count: usize,
    pub sheet_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MoleculeSummary {
    pub name: String,
    pub atom_count: usize,
    pub bond_count: usize,
    pub formula: String,
    pub molar_mass_g_mol: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChemistryInspection {
    pub molecule_count: usize,
    pub molecules: Vec<MoleculeSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManuscriptInspection {
    pub word_count: usize,
    pub line_count: usize,
    pub headings: Vec<String>,
    pub citekeys: Vec<String>,
    pub statcheck_count: usize,
    pub statcheck_errors: usize,
    pub blind_leak_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScientificFileReport {
    pub filename: String,
    pub extension: String,
    pub kind: ScientificFileKind,
    pub byte_size: usize,
    pub summary: String,
    pub tabular: Option<TabularInspection>,
    pub notebook: Option<NotebookInspection>,
    pub sequences: Option<SequenceInspection>,
    pub structure: Option<StructureInspection>,
    pub chemistry: Option<ChemistryInspection>,
    pub manuscript: Option<ManuscriptInspection>,
    pub entry_count: Option<usize>,
    pub page_count: Option<usize>,
}

pub fn detect_scientific_kind(filename: &str) -> (String, ScientificFileKind) {
    let ext = Path::new(filename)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let kind = match ext.as_str() {
        "pdf" => ScientificFileKind::Pdf,
        "csv" | "tsv" => ScientificFileKind::TabularData,
        "ipynb" => ScientificFileKind::JupyterNotebook,
        "fasta" | "fa" | "fna" | "faa" | "ffn" => ScientificFileKind::SequenceFasta,
        "fastq" | "fq" => ScientificFileKind::SequenceFastq,
        "pdb" | "ent" => ScientificFileKind::StructurePdb,
        "cif" | "mmcif" => ScientificFileKind::StructureCif,
        "sdf" | "mol" => ScientificFileKind::ChemistryMolSdf,
        "tex" | "ltx" | "qmd" | "rmd" | "typ" | "md" | "markdown" => ScientificFileKind::Manuscript,
        "bib" | "bibtex" | "ris" | "enw" | "nbib" => ScientificFileKind::Bibliography,
        "xfdf" => ScientificFileKind::XfdfAnnotations,
        "scientifica-pack" => ScientificFileKind::ResearchPack,
        _ => ScientificFileKind::Unknown,
    };
    (ext, kind)
}

fn parse_csv_line(line: &str, delim: char) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '"' {
            if in_quotes && chars.peek() == Some(&'"') {
                cur.push('"');
                chars.next();
            } else {
                in_quotes = !in_quotes;
            }
        } else if c == delim && !in_quotes {
            out.push(cur.trim().to_string());
            cur.clear();
        } else {
            cur.push(c);
        }
    }
    out.push(cur.trim().to_string());
    out
}

pub fn inspect_tabular(text: &str, ext: &str) -> TabularInspection {
    let lines: Vec<&str> = text
        .lines()
        .map(|l| l.trim_end_matches('\r'))
        .filter(|l| !l.trim().is_empty())
        .collect();
    let delim = if ext == "tsv" {
        '\t'
    } else if let Some(first) = lines.first() {
        let tabs = first.matches('\t').count();
        let commas = first.matches(',').count();
        let semis = first.matches(';').count();
        if tabs > commas && tabs > semis {
            '\t'
        } else if semis > commas {
            ';'
        } else {
            ','
        }
    } else {
        ','
    };

    if lines.is_empty() {
        return TabularInspection {
            delimiter: delim.to_string(),
            headers: vec![],
            row_count: 0,
            col_count: 0,
            numeric_summaries: vec![],
            preview_rows: vec![],
        };
    }

    let headers = parse_csv_line(lines[0], delim);
    let col_count = headers.len();
    let mut col_nums: Vec<Vec<f64>> = vec![Vec::new(); col_count];
    let mut preview_rows = Vec::new();
    let row_count = lines.len().saturating_sub(1);

    for (idx, line) in lines.iter().skip(1).enumerate() {
        let cols = parse_csv_line(line, delim);
        if idx < 40 {
            preview_rows.push(cols.clone());
        }
        for (c, val) in cols.iter().enumerate().take(col_count) {
            if let Ok(v) = val.replace(',', "").parse::<f64>() {
                if v.is_finite() {
                    col_nums[c].push(v);
                }
            }
        }
    }

    let mut numeric_summaries = Vec::new();
    for (c, vals) in col_nums.into_iter().enumerate() {
        if vals.len() >= 2 {
            let min = vals.iter().copied().fold(f64::INFINITY, f64::min);
            let max = vals.iter().copied().fold(f64::NEG_INFINITY, f64::max);
            if let Some(st) = descriptive_stats(&vals) {
                numeric_summaries.push(NumericColumnSummary {
                    column: headers.get(c).cloned().unwrap_or_else(|| format!("col_{}", c + 1)),
                    n: st.n,
                    mean: st.mean,
                    sd: st.sd,
                    median: st.median,
                    iqr: st.iqr,
                    min,
                    max,
                });
            }
        }
    }

    TabularInspection {
        delimiter: if delim == '\t' { "TAB".into() } else { delim.to_string() },
        headers,
        row_count,
        col_count,
        numeric_summaries,
        preview_rows,
    }
}

pub fn inspect_notebook(text: &str) -> Option<NotebookInspection> {
    let val: serde_json::Value = serde_json::from_str(text).ok()?;
    let nbformat = val.get("nbformat").and_then(|v| v.as_i64()).unwrap_or(4);
    let kernel_name = val
        .pointer("/metadata/kernelspec/display_name")
        .or_else(|| val.pointer("/metadata/kernelspec/name"))
        .and_then(|v| v.as_str())
        .unwrap_or("Python 3")
        .to_string();
    let language = val
        .pointer("/metadata/language_info/name")
        .and_then(|v| v.as_str())
        .unwrap_or("python")
        .to_string();

    let raw_cells = val.get("cells").and_then(|c| c.as_array())?;
    let mut cells = Vec::with_capacity(raw_cells.len());
    let mut code_cells = 0;
    let mut markdown_cells = 0;

    let join_str_or_arr = |v: &serde_json::Value| -> String {
        if let Some(s) = v.as_str() {
            s.to_string()
        } else if let Some(arr) = v.as_array() {
            arr.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join("")
        } else {
            String::new()
        }
    };

    for (idx, cell) in raw_cells.iter().enumerate() {
        let cell_type = cell
            .get("cell_type")
            .and_then(|v| v.as_str())
            .unwrap_or("code")
            .to_string();
        if cell_type == "code" {
            code_cells += 1;
        } else if cell_type == "markdown" {
            markdown_cells += 1;
        }
        let execution_count = cell.get("execution_count").and_then(|v| v.as_i64());
        let source = cell.get("source").map(join_str_or_arr).unwrap_or_default();

        let mut out_parts = Vec::new();
        let mut has_image_output = false;
        if let Some(outputs) = cell.get("outputs").and_then(|o| o.as_array()) {
            for out in outputs {
                if let Some(t) = out.get("text") {
                    out_parts.push(join_str_or_arr(t));
                }
                if let Some(data) = out.get("data").and_then(|d| d.as_object()) {
                    if data.contains_key("image/png") || data.contains_key("image/svg+xml") {
                        has_image_output = true;
                    }
                    if let Some(tp) = data.get("text/plain") {
                        out_parts.push(join_str_or_arr(tp));
                    }
                }
                if let Some(ename) = out.get("ename").and_then(|e| e.as_str()) {
                    let evalue = out.get("evalue").and_then(|e| e.as_str()).unwrap_or("");
                    out_parts.push(format!("{}: {}", ename, evalue));
                }
            }
        }
        let output_text = if out_parts.is_empty() {
            None
        } else {
            Some(out_parts.join("\n").trim().to_string())
        };

        cells.push(NotebookCellSummary {
            index: idx,
            cell_type,
            execution_count,
            source,
            output_text,
            has_image_output,
        });
    }

    Some(NotebookInspection {
        kernel_name,
        language,
        nbformat,
        total_cells: cells.len(),
        code_cells,
        markdown_cells,
        cells,
    })
}

fn classify_sequence(seq: &str) -> (&'static str, Option<f64>, Option<f64>) {
    let clean: String = seq.chars().filter(|c| c.is_ascii_alphabetic()).map(|c| c.to_ascii_uppercase()).collect();
    if clean.is_empty() {
        return ("Unknown", None, None);
    }
    let dna_chars = clean.chars().filter(|c| matches!(c, 'A' | 'C' | 'G' | 'T' | 'N')).count();
    let rna_chars = clean.chars().filter(|c| matches!(c, 'A' | 'C' | 'G' | 'U' | 'N')).count();
    if dna_chars * 100 >= clean.len() * 92 {
        if let Some(s) = dna_summary(&clean) {
            return ("DNA", Some(s.gc_percent), Some(s.salt_tm_celsius));
        }
        return ("DNA", None, None);
    }
    if rna_chars * 100 >= clean.len() * 92 {
        let gc = clean.chars().filter(|c| *c == 'G' || *c == 'C').count() as f64 / clean.len() as f64 * 100.0;
        return ("RNA", Some((gc * 100.0).round() / 100.0), None);
    }
    ("Protein", None, None)
}

pub fn inspect_fasta(text: &str) -> SequenceInspection {
    let mut records = Vec::new();
    let mut cur_id = String::new();
    let mut cur_desc = String::new();
    let mut cur_seq = String::new();

    let flush = |id: &str, desc: &str, seq: &str, out: &mut Vec<SequenceRecordSummary>| {
        if id.is_empty() && seq.is_empty() {
            return;
        }
        let clean: String = seq.chars().filter(|c| !c.is_whitespace()).collect();
        let (alphabet, gc_percent, tm_celsius) = classify_sequence(&clean);
        out.push(SequenceRecordSummary {
            id: if id.is_empty() { "seq_1".into() } else { id.to_string() },
            description: desc.to_string(),
            alphabet: alphabet.to_string(),
            length: clean.len(),
            gc_percent,
            tm_celsius,
            mean_phred: None,
            q30_percent: None,
            preview: clean.chars().take(60).collect(),
        });
    };

    for line in text.lines() {
        let t = line.trim();
        if t.is_empty() || t.starts_with(';') {
            continue;
        }
        if let Some(header) = t.strip_prefix('>') {
            flush(&cur_id, &cur_desc, &cur_seq, &mut records);
            let mut parts = header.trim().splitn(2, char::is_whitespace);
            cur_id = parts.next().unwrap_or("").to_string();
            cur_desc = parts.next().unwrap_or("").trim().to_string();
            cur_seq.clear();
        } else {
            cur_seq.push_str(t);
        }
    }
    flush(&cur_id, &cur_desc, &cur_seq, &mut records);

    let total = records.iter().map(|r| r.length).sum();
    SequenceInspection {
        record_count: records.len(),
        total_bases_or_residues: total,
        records,
    }
}

pub fn inspect_fastq(text: &str) -> SequenceInspection {
    let lines: Vec<&str> = text.lines().map(|l| l.trim()).filter(|l| !l.is_empty()).collect();
    let mut records = Vec::new();
    let mut i = 0;
    while i + 3 < lines.len() {
        if lines[i].starts_with('@') && lines[i + 2].starts_with('+') {
            let header = lines[i].trim_start_matches('@').trim();
            let mut parts = header.splitn(2, char::is_whitespace);
            let id = parts.next().unwrap_or("read").to_string();
            let desc = parts.next().unwrap_or("").trim().to_string();
            let seq = lines[i + 1];
            let qual = lines[i + 3];
            let (alphabet, gc_percent, tm_celsius) = classify_sequence(seq);
            let phreds: Vec<f64> = qual.bytes().map(|b| (b.saturating_sub(33)) as f64).collect();
            let mean_phred = if phreds.is_empty() {
                None
            } else {
                Some(((phreds.iter().sum::<f64>() / phreds.len() as f64) * 100.0).round() / 100.0)
            };
            let q30_percent = if phreds.is_empty() {
                None
            } else {
                let q30 = phreds.iter().filter(|&&q| q >= 30.0).count() as f64 / phreds.len() as f64 * 100.0;
                Some((q30 * 100.0).round() / 100.0)
            };
            records.push(SequenceRecordSummary {
                id,
                description: desc,
                alphabet: alphabet.to_string(),
                length: seq.len(),
                gc_percent,
                tm_celsius,
                mean_phred,
                q30_percent,
                preview: seq.chars().take(60).collect(),
            });
            i += 4;
        } else {
            i += 1;
        }
    }
    let total = records.iter().map(|r| r.length).sum();
    SequenceInspection {
        record_count: records.len(),
        total_bases_or_residues: total,
        records,
    }
}

pub fn inspect_pdb(text: &str) -> StructureInspection {
    let mut title_parts = Vec::new();
    let mut method = String::new();
    let mut resolution: Option<f64> = None;
    let mut atom_count = 0usize;
    let mut chains = BTreeSet::new();
    let mut residues = BTreeSet::new();
    let mut ligands = BTreeSet::new();
    let mut helix_count = 0usize;
    let mut sheet_count = 0usize;

    for line in text.lines() {
        if line.starts_with("TITLE") {
            let chunk = line.get(10..).unwrap_or("").trim();
            if !chunk.is_empty() {
                title_parts.push(chunk.to_string());
            }
        } else if line.starts_with("EXPDTA") {
            let m = line.get(10..).unwrap_or("").trim();
            if !m.is_empty() {
                method = m.to_string();
            }
        } else if line.starts_with("REMARK   2 RESOLUTION.") {
            if let Some(after) = line.split("RESOLUTION.").nth(1) {
                for tok in after.split_whitespace() {
                    if let Ok(v) = tok.parse::<f64>() {
                        if v > 0.1 && v < 50.0 {
                            resolution = Some(v);
                            break;
                        }
                    }
                }
            }
        } else if line.starts_with("ATOM  ") {
            atom_count += 1;
            if let Some(ch) = line.get(21..22).map(|s| s.trim()).filter(|s| !s.is_empty()) {
                chains.insert(ch.to_string());
                let res_seq = line.get(22..26).unwrap_or("").trim();
                residues.insert((ch.to_string(), res_seq.to_string()));
            }
        } else if line.starts_with("HETATM") {
            atom_count += 1;
            if let Some(res) = line.get(17..20).map(|s| s.trim()) {
                if !res.is_empty() && res != "HOH" && res != "WAT" {
                    ligands.insert(res.to_string());
                }
            }
        } else if line.starts_with("HELIX ") {
            helix_count += 1;
        } else if line.starts_with("SHEET ") {
            sheet_count += 1;
        }
    }

    StructureInspection {
        title: if title_parts.is_empty() { "PDB Structure".into() } else { title_parts.join(" ") },
        method: if method.is_empty() { "Unknown".into() } else { method },
        resolution_angstrom: resolution,
        atom_count,
        residue_count: residues.len(),
        chains: chains.into_iter().collect(),
        ligands: ligands.into_iter().collect(),
        helix_count,
        sheet_count,
    }
}

pub fn inspect_cif(text: &str) -> StructureInspection {
    let mut title = String::new();
    let mut method = String::new();
    let mut resolution: Option<f64> = None;
    let mut atom_count = 0usize;
    let mut chains = BTreeSet::new();
    let mut residues = BTreeSet::new();
    let mut ligands = BTreeSet::new();

    for line in text.lines() {
        let t = line.trim();
        if t.starts_with("_struct.title") {
            title = t.trim_start_matches("_struct.title").trim().trim_matches('\'').trim_matches('"').to_string();
        } else if t.starts_with("_exptl.method") {
            method = t.trim_start_matches("_exptl.method").trim().trim_matches('\'').trim_matches('"').to_string();
        } else if t.starts_with("_refine.ls_d_res_high") {
            if let Some(tok) = t.split_whitespace().nth(1) {
                if let Ok(v) = tok.parse::<f64>() {
                    resolution = Some(v);
                }
            }
        } else if t.starts_with("ATOM ") || t.starts_with("HETATM ") {
            atom_count += 1;
            let cols: Vec<&str> = t.split_whitespace().collect();
            if cols.len() >= 9 {
                let comp = cols[5];
                let ch = cols[6];
                let seq = cols[8];
                if t.starts_with("ATOM ") {
                    chains.insert(ch.to_string());
                    residues.insert((ch.to_string(), seq.to_string()));
                } else if comp != "HOH" && comp != "WAT" {
                    ligands.insert(comp.to_string());
                }
            }
        }
    }

    StructureInspection {
        title: if title.is_empty() { "mmCIF Structure".into() } else { title },
        method: if method.is_empty() { "Unknown".into() } else { method },
        resolution_angstrom: resolution,
        atom_count,
        residue_count: residues.len(),
        chains: chains.into_iter().collect(),
        ligands: ligands.into_iter().collect(),
        helix_count: 0,
        sheet_count: 0,
    }
}

pub fn inspect_mol_sdf(text: &str) -> ChemistryInspection {
    let mut molecules = Vec::new();
    for raw_block in text.split("$$$$") {
        let block = raw_block.trim_start_matches(['\r', '\n']);
        let lines: Vec<&str> = block.lines().collect();
        let trimmed_nonempty = lines.iter().any(|l| !l.trim().is_empty());
        if !trimmed_nonempty || lines.len() < 4 {
            continue;
        }
        let name = lines[0].trim().to_string();
        // Line index 3 is counts line in V2000: aaabbb... (char-safe slicing)
        let counts_line = lines.get(3).copied().unwrap_or("");
        let counts_chars: Vec<char> = counts_line.chars().collect();
        let (atom_count, bond_count) = if counts_chars.len() >= 6 {
            let a_str: String = counts_chars[0..3].iter().collect();
            let b_str: String = counts_chars[3..6].iter().collect();
            let a = a_str.trim().parse::<usize>().unwrap_or(0);
            let b = b_str.trim().parse::<usize>().unwrap_or(0);
            (a, b)
        } else {
            let parts: Vec<&str> = counts_line.split_whitespace().collect();
            let a = parts.first().and_then(|s| s.parse::<usize>().ok()).unwrap_or(0);
            let b = parts.get(1).and_then(|s| s.parse::<usize>().ok()).unwrap_or(0);
            (a, b)
        };

        let mut counts: BTreeMap<String, usize> = BTreeMap::new();
        for atom_line in lines.iter().skip(4).take(atom_count) {
            let sym_owned: String = if atom_line.chars().count() >= 34 {
                atom_line.chars().skip(31).take(3).collect::<String>().trim().to_string()
            } else {
                atom_line.split_whitespace().nth(3).unwrap_or("").to_string()
            };
            if !sym_owned.is_empty() && sym_owned.chars().all(|c| c.is_ascii_alphabetic()) {
                *counts.entry(sym_owned).or_insert(0) += 1;
            }
        }
        // True IUPAC Hill order: C, H first ONLY when Carbon is present; alphabetical otherwise
        let mut formula = String::new();
        let has_carbon = counts.contains_key("C");
        if has_carbon {
            for el in ["C", "H"] {
                if let Some(&n) = counts.get(el) {
                    formula.push_str(el);
                    if n > 1 {
                        formula.push_str(&n.to_string());
                    }
                }
            }
        }
        for (el, &n) in &counts {
            if has_carbon && (el == "C" || el == "H") {
                continue;
            }
            formula.push_str(el);
            if n > 1 {
                formula.push_str(&n.to_string());
            }
        }
        let molar_mass_g_mol = if formula.is_empty() {
            None
        } else {
            formula_molar_mass(&formula).map(|r| r.molar_mass_g_mol)
        };
        molecules.push(MoleculeSummary {
            name: if name.is_empty() { format!("Molecule {}", molecules.len() + 1) } else { name },
            atom_count,
            bond_count,
            formula,
            molar_mass_g_mol,
        });
    }
    ChemistryInspection {
        molecule_count: molecules.len(),
        molecules,
    }
}

pub fn inspect_manuscript_text(text: &str) -> ManuscriptInspection {
    let word_count = text.split_whitespace().count();
    let line_count = text.lines().count();
    let mut headings = Vec::new();
    let mut citekeys = BTreeSet::new();

    for line in text.lines() {
        let t = line.trim();
        if t.starts_with('#') {
            let h = t.trim_start_matches('#').trim();
            if !h.is_empty() {
                headings.push(h.to_string());
            }
        } else if let Some(pos) = t.find("\\section{").or_else(|| t.find("\\subsection{")) {
            if let Some(open) = t[pos..].find('{') {
                let rest = &t[pos + open + 1..];
                if let Some(close) = rest.find('}') {
                    headings.push(rest[..close].trim().to_string());
                }
            }
        } else if t.starts_with("= ") || t.starts_with("== ") {
            headings.push(t.trim_start_matches('=').trim().to_string());
        }
    }

    // Extract \cite{a,b} and [@key]
    let mut rest = text;
    while let Some(pos) = rest.find("\\cite") {
        rest = &rest[pos + 5..];
        if let Some(open) = rest.find('{') {
            if open < 14 {
                let after = &rest[open + 1..];
                if let Some(close) = after.find('}') {
                    for k in after[..close].split(',') {
                        let k = k.trim();
                        if !k.is_empty() {
                            citekeys.insert(k.to_string());
                        }
                    }
                    rest = &after[close + 1..];
                }
            }
        }
    }
    let mut rest2 = text;
    while let Some(pos) = rest2.find("[@") {
        let after = &rest2[pos + 2..];
        let key: String = after
            .chars()
            .take_while(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-' || *c == ':')
            .collect();
        if !key.is_empty() {
            citekeys.insert(key);
        }
        rest2 = after;
    }

    let stats = statcheck_text(text);
    let statcheck_errors = stats
        .iter()
        .filter(|s| {
            matches!(
                s.status,
                crate::manuscript::StatCheckStatus::DecisionError
                    | crate::manuscript::StatCheckStatus::Inconsistency
            )
        })
        .count();
    let leaks = audit_double_blind(text, &[]);

    ManuscriptInspection {
        word_count,
        line_count,
        headings,
        citekeys: citekeys.into_iter().collect(),
        statcheck_count: stats.len(),
        statcheck_errors,
        blind_leak_count: leaks.len(),
    }
}

/// Inspect any scientific file (PDF or text-based scientific extension) natively in pure Rust.
pub fn inspect_scientific_bytes(filename: &str, bytes: &[u8]) -> ScientificFileReport {
    let (extension, kind) = detect_scientific_kind(filename);
    let mut report = ScientificFileReport {
        filename: filename.to_string(),
        extension: extension.clone(),
        kind,
        byte_size: bytes.len(),
        summary: String::new(),
        tabular: None,
        notebook: None,
        sequences: None,
        structure: None,
        chemistry: None,
        manuscript: None,
        entry_count: None,
        page_count: None,
    };

    match kind {
        ScientificFileKind::Pdf => {
            if let Ok(stats) = compute_pdf_stats(bytes) {
                report.page_count = Some(stats.page_count);
                report.summary = format!(
                    "PDF · {} pages · {} words · ~{} min read · {} references",
                    stats.page_count, stats.word_count, stats.estimated_read_minutes, stats.reference_count
                );
            } else {
                report.summary = format!("PDF document ({} bytes)", bytes.len());
            }
        }
        ScientificFileKind::TabularData => {
            let txt = String::from_utf8_lossy(bytes);
            let tab = inspect_tabular(&txt, &extension);
            report.summary = format!(
                "{} table · {} rows × {} cols · {} numeric columns profiled",
                extension.to_uppercase(),
                tab.row_count,
                tab.col_count,
                tab.numeric_summaries.len()
            );
            report.tabular = Some(tab);
        }
        ScientificFileKind::JupyterNotebook => {
            let txt = String::from_utf8_lossy(bytes);
            if let Some(nb) = inspect_notebook(&txt) {
                report.summary = format!(
                    "Jupyter Notebook ({}) · {} cells ({} code, {} markdown)",
                    nb.kernel_name, nb.total_cells, nb.code_cells, nb.markdown_cells
                );
                report.notebook = Some(nb);
            } else {
                report.summary = "Invalid Jupyter Notebook JSON".into();
            }
        }
        ScientificFileKind::SequenceFasta => {
            let txt = String::from_utf8_lossy(bytes);
            let seq = inspect_fasta(&txt);
            report.summary = format!(
                "FASTA · {} sequence(s) · {} total bases/residues",
                seq.record_count, seq.total_bases_or_residues
            );
            report.sequences = Some(seq);
        }
        ScientificFileKind::SequenceFastq => {
            let txt = String::from_utf8_lossy(bytes);
            let seq = inspect_fastq(&txt);
            report.summary = format!(
                "FASTQ · {} read(s) · {} total bases",
                seq.record_count, seq.total_bases_or_residues
            );
            report.sequences = Some(seq);
        }
        ScientificFileKind::StructurePdb => {
            let txt = String::from_utf8_lossy(bytes);
            let st = inspect_pdb(&txt);
            report.summary = format!(
                "PDB · {} · {} atoms · {} residues · chains [{}]",
                st.method,
                st.atom_count,
                st.residue_count,
                st.chains.join(", ")
            );
            report.structure = Some(st);
        }
        ScientificFileKind::StructureCif => {
            let txt = String::from_utf8_lossy(bytes);
            let st = inspect_cif(&txt);
            report.summary = format!(
                "mmCIF · {} · {} atoms · chains [{}]",
                st.method,
                st.atom_count,
                st.chains.join(", ")
            );
            report.structure = Some(st);
        }
        ScientificFileKind::ChemistryMolSdf => {
            let txt = String::from_utf8_lossy(bytes);
            let ch = inspect_mol_sdf(&txt);
            report.summary = format!("SDF/MOL · {} molecule(s)", ch.molecule_count);
            report.chemistry = Some(ch);
        }
        ScientificFileKind::Manuscript => {
            let txt = String::from_utf8_lossy(bytes);
            let ms = inspect_manuscript_text(&txt);
            report.summary = format!(
                "Manuscript ({}) · {} words · {} citations · {} statcheck ({} errors) · {} blind leaks",
                extension.to_uppercase(),
                ms.word_count,
                ms.citekeys.len(),
                ms.statcheck_count,
                ms.statcheck_errors,
                ms.blind_leak_count
            );
            report.manuscript = Some(ms);
        }
        ScientificFileKind::Bibliography => {
            let txt = String::from_utf8_lossy(bytes);
            let count = if extension == "ris" {
                parse_ris(&txt).len()
            } else {
                parse_bibtex(&txt).len()
            };
            report.entry_count = Some(count);
            report.summary = format!("Bibliography ({}) · {} reference entries", extension.to_uppercase(), count);
        }
        ScientificFileKind::XfdfAnnotations => {
            let txt = String::from_utf8_lossy(bytes);
            let annots = import_annotations_xfdf(&txt);
            report.entry_count = Some(annots.len());
            report.summary = format!("Adobe XFDF Annotations · {} mark(s)", annots.len());
        }
        ScientificFileKind::ResearchPack => {
            report.summary = format!("Scientifica Research Pack ({} bytes)", bytes.len());
        }
        ScientificFileKind::Unknown => {
            report.summary = format!("File '{}' ({} bytes)", filename, bytes.len());
        }
    }

    report
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inspects_csv_notebook_fasta_fastq_pdb_sdf_and_tex() {
        let csv = "sample,conc_uM,absorbance\nA,10,0.22\nB,20,0.44\nC,30,0.66\n";
        let r_csv = inspect_scientific_bytes("assay.csv", csv.as_bytes());
        assert_eq!(r_csv.kind, ScientificFileKind::TabularData);
        let tab = r_csv.tabular.unwrap();
        assert_eq!(tab.row_count, 3);
        assert_eq!(tab.numeric_summaries.len(), 2);
        assert!((tab.numeric_summaries[0].mean - 20.0).abs() < 1e-6);

        let nb = r##"{"nbformat":4,"metadata":{"kernelspec":{"display_name":"Python 3"},"language_info":{"name":"python"}},"cells":[{"cell_type":"markdown","source":["# Experiment 1"]},{"cell_type":"code","execution_count":1,"source":["print(2+2)"],"outputs":[{"output_type":"stream","text":["4\n"]}]}]}"##;
        let r_nb = inspect_scientific_bytes("analysis.ipynb", nb.as_bytes());
        assert_eq!(r_nb.kind, ScientificFileKind::JupyterNotebook);
        let nbi = r_nb.notebook.unwrap();
        assert_eq!(nbi.total_cells, 2);
        assert_eq!(nbi.cells[1].output_text.as_deref(), Some("4"));

        let fasta = ">BRCA1_frag Homo sapiens\nATGGATTTATCTGCTCTTCGCGTTGAAGAAGTACAAAATGTCATTAATGCTATGCAGAAA\n";
        let r_fa = inspect_scientific_bytes("gene.fasta", fasta.as_bytes());
        assert_eq!(r_fa.kind, ScientificFileKind::SequenceFasta);
        assert_eq!(r_fa.sequences.unwrap().records[0].alphabet, "DNA");

        let fastq = "@read1\nACGTACGT\n+\nIIIIIIII\n";
        let r_fq = inspect_scientific_bytes("reads.fastq", fastq.as_bytes());
        assert_eq!(r_fq.kind, ScientificFileKind::SequenceFastq);
        assert_eq!(r_fq.sequences.unwrap().records[0].mean_phred, Some(40.0));

        let pdb = "TITLE     INSULIN\nEXPDTA    X-RAY DIFFRACTION\nREMARK   2 RESOLUTION.    1.50 ANGSTROMS.\nHELIX    1   1 GLY A    1  CYS A   11\nATOM      1  N   GLY A   1      10.000  10.000  10.000  1.00 10.00           N\nHETATM    2  O   ZN  A  99      12.000  12.000  12.000  1.00 10.00          ZN\n";
        let r_pdb = inspect_scientific_bytes("1ins.pdb", pdb.as_bytes());
        assert_eq!(r_pdb.kind, ScientificFileKind::StructurePdb);
        let st = r_pdb.structure.unwrap();
        assert_eq!(st.resolution_angstrom, Some(1.5));
        assert_eq!(st.helix_count, 1);
        assert_eq!(st.ligands, vec!["ZN"]);

        let sdf = "Ethanol\n  Sci\n\n  3  2  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\n    1.5000    0.0000    0.0000 C   0  0\n    2.5000    1.0000    0.0000 O   0  0\n  1  2  1  0\n  2  3  1  0\nM  END\n$$$$\n";
        let r_sdf = inspect_scientific_bytes("ethanol.sdf", sdf.as_bytes());
        assert_eq!(r_sdf.kind, ScientificFileKind::ChemistryMolSdf);
        let mol = &r_sdf.chemistry.unwrap().molecules[0];
        assert_eq!(mol.formula, "C2O");
        assert!(mol.molar_mass_g_mol.unwrap() > 39.0);

        let tex = "\\section{Methods}\nWe cite \\cite{vaswani2017} and report t(28) = 2.45, p = 0.021.\n";
        let r_tex = inspect_scientific_bytes("paper.tex", tex.as_bytes());
        assert_eq!(r_tex.kind, ScientificFileKind::Manuscript);
        let ms = r_tex.manuscript.unwrap();
        assert_eq!(ms.headings, vec!["Methods"]);
        assert_eq!(ms.citekeys, vec!["vaswani2017"]);
        assert_eq!(ms.statcheck_count, 1);
    }
}
