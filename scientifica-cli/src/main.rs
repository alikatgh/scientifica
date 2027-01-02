// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Scientifica CLI — powered by shared scientifica-core (SQLite WAL+FTS5, BibTeX/RIS, Packs, Stats, Chemistry, Genomics).

use scientifica_core::biostats::{
    benjamini_hochberg_fdr, compute_roc_auc, contingency_2x2_exact, correlation_and_regression,
    dersimonian_laird, descriptive_stats, egger_bias_test, kaplan_meier_log_rank, mann_whitney_u,
    one_way_anova_tukey, paired_t_wilcoxon_bland_altman, render_ascii_forest_plot,
    required_sample_size_two_sample, welch_t_test, MetaStudy, SurvivalObs,
};
use scientifica_core::bridge::{run_localhost_bridge, DEFAULT_BRIDGE_PORT};
use scientifica_core::chemistry::formula_molar_mass;
use scientifica_core::citations::{
    audit_bibtex, export_bibtex, export_csl_json, export_ris, find_duplicates, format_citation,
    parse_bibtex, parse_ris, CitationStyle, Publication,
};
use scientifica_core::genomics::dna_summary;
use scientifica_core::integrity::{
    export_research_pack, export_synthesis_digest_markdown, grim_test, import_research_pack,
    inspect_research_pack, sha256_hex, ResearchPackData,
};
use scientifica_core::legacy_parity::{
    build_ai_context_bundle, build_source_provenance, import_zotero_into_store,
};
use scientifica_core::manuscript::{
    audit_double_blind, audit_manuscript, grimmer_test, statcheck_text, StatCheckStatus,
};
use scientifica_core::ocr::{detect_scanned_pages_in_pdf, run_local_pdf_ocr};
use scientifica_core::omni::evaluate_omni_query;
use scientifica_core::pdf_engine::PdfEngine;
use scientifica_core::pdf_pro::{
    apply_bates_and_footer_pdf, apply_watermark_pdf, audit_pdf_bytes, auto_toc_pdf,
    compute_pdf_stats, crop_pdf_margins, diff_page_text, diff_pdf_files, embed_pdf_outlines,
    export_diff_summary_markdown, export_pdf_references_bibtex, extract_pdf_pages_text,
    extract_pdf_references, fill_acroform_pdf, import_annotations_xfdf, inspect_acroform_fields,
    merge_pdfs, optimize_pdf, organize_pdf_pages, preflight_pdf, read_pdf_metadata,
    read_pdf_outlines, render_formatted_report_pdf, rotate_pdf_pages, split_pdf_pages,
    strip_pdf_metadata_double_blind, update_pdf_metadata, PageRemapOp, PdfOutlineEntry,
    PreflightSeverity,
};
use std::collections::BTreeMap;
use scientifica_core::physics::convert_units;
use scientifica_core::sci_files::inspect_scientific_bytes;
use scientifica_core::storage::ScientificaStore;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process;

fn default_db_path() -> PathBuf {
    if let Ok(p) = env::var("SCIENTIFICA_DB") {
        return PathBuf::from(p);
    }
    if let Ok(home) = env::var("HOME").or_else(|_| env::var("USERPROFILE")) {
        PathBuf::from(home).join(".scientifica").join("library.sqlite3")
    } else {
        PathBuf::from("scientifica-library.sqlite3")
    }
}

fn open_store() -> ScientificaStore {
    let p = default_db_path();
    let store = ScientificaStore::open_file(&p).unwrap_or_else(|e| {
        eprintln!("Failed to open SQLite store {}: {}", p.display(), e);
        process::exit(1);
    });
    let _ = store.seed_if_empty();
    store
}

fn print_usage() {
    println!(
        "Scientifica CLI {} — Clean-Room Scientific Workbench (powered by scientifica-core)\n\
         \n\
         USAGE:\n\
           scientifica --version                           Print version\n\
           scientifica inspect <FILE> [--json]             Inspect any scientific file (.pdf, .csv, .tsv, .ipynb, .fasta, .fastq, .pdb, .cif, .sdf, .mol, .tex, .qmd, .typ, .bib, .ris, .xfdf)\n\
           scientifica import-zotero <zotero.sqlite>       Safely import a Zotero SQLite database (read-only snapshot: papers, collections & PDF annotations)\n\
           scientifica context <PUB_ID> [--compare ID2] [--passage TEXT] [--file PATH] [--json] Build grounded [S1]/[S2] multi-source AI context bundle\n\
           scientifica provenance <PUB_ID> [--json]        Inspect article & PDF source provenance links\n\
           scientifica eval <QUERY...>                     Instant ⌘K/Ctrl+K evaluator ('532nm to eV', 'MW CuSO4·5H2O', 'NaCl', 'buffer PBS')\n\
           scientifica search <QUERY...> [--download] [--limit N] Search OpenAlex/arXiv literature & optionally download legal OA PDF into local library\n\
           scientifica lib list                            List publications in local SQLite WAL store\n\
           scientifica lib search <QUERY...>               Full-text FTS5 search across library\n\
           scientifica lib attach-pdf <PUB_ID> <FILE.pdf>  Attach a local PDF to a publication\n\
           scientifica lib digest [--out FILE.md]          Export multi-paper Markdown Synthesis Digest of highlights\n\
           scientifica lib delete <PUB_ID>                 Delete a publication and its highlights/PRISMA rows\n\
           scientifica cite <PUB_ID> [STYLE]               Format citation (apa7|ieee|nature|chicago|mla9|vancouver|harvard)\n\
           scientifica bib check <FILE.bib>                Audit BibTeX citekeys & brace balance\n\
           scientifica bib import <FILE.bib|.ris>          Import BibTeX or RIS file into local SQLite library\n\
           scientifica bib export [bib|ris|csl]            Export local library as BibTeX, RIS, or CSL-JSON\n\
           scientifica bib dedup                           Detect duplicate DOIs, arXiv IDs, and titles\n\
           scientifica serve [--port 23119] [--watch-bib FILE.bib] Start 127.0.0.1 live citation & eval bridge (Jupyter/Quarto/RStudio/Neovim)\n\
           scientifica pack export <OUT_DIR>               Export deterministic zero-credential .scientifica-pack\n\
           scientifica pack import <PACK_DIR>              Import verified .scientifica-pack into local library\n\
           scientifica pack inspect <PACK_DIR>             Verify pack schema & ELN SHA-256 witness seals\n\
           scientifica chem mw <FORMULA>                   Molar mass & composition (supports parentheses & hydrates)\n\
           scientifica units <VAL> <FROM> <TO>             Case-sensitive SI & spectroscopy unit conversion\n\
           scientifica dna <SEQUENCE>                      GC%, Wallace/Salt Tm, reverse complement & Frame 1 protein\n\
           scientifica grim <MEAN> <N> [DECIMALS]          Peer-review GRIM mean granularity test (exits 2 on FAIL)\n\
           scientifica grimmer <MEAN> <SD> <N>             Peer-review GRIMMER SD granularity test (exits 2 on FAIL)\n\
           scientifica statcheck <FILE>                    Audit reported t/F/r/chi2/z p-values in manuscript (exits 2 on decision error)\n\
           scientifica manuscript check <FILE> [--journal K] Pre-submission flight-check (words, refs, TODOs, compliance, statcheck)\n\
           scientifica manuscript blind-check <FILE> [--deny A,B] Double-blind anonymization leak audit (exits 2 on leaks)\n\
           scientifica pdf inspect <FILE.pdf>              Inspect PDF page count, size & backend\n\
           scientifica pdf text <FILE.pdf>                 Extract page-by-page UTF-8 text from PDF 1.4–1.7\n\
           scientifica pdf audit <FILE.pdf> [--deny A,B]   In-PDF statcheck + double-blind text & metadata audit (exits 2 on issues)\n\
           scientifica pdf preflight <FILE.pdf> [--profile ieee|nih|nature|blind|general] Journal submission PDF preflight (exits 2 on FAIL)\n\
           scientifica pdf optimize <IN.pdf> <OUT.pdf> [--strip-meta] Compress streams & remove orphan objects\n\
           scientifica pdf forms <FILE.pdf> [--set k=v ...] [--flatten] [--out OUT.pdf] Inspect, fill & flatten AcroForms\n\
           scientifica pdf outlines <FILE.pdf> [--set \"Title:1,Methods:2\" --out OUT.pdf] Read or embed PDF /Outlines TOC\n\
           scientifica pdf auto-toc <IN.pdf> <OUT.pdf>     Auto-detect scholarly headings & embed PDF /Outlines TOC\n\
           scientifica pdf refs <FILE.pdf> [--bibtex]      Extract bibliography entries, DOIs & arXiv IDs (JSON or BibTeX)\n\
           scientifica pdf stats <FILE.pdf>                Document telemetry (pages, words, read time, headings, figs, refs)\n\
           scientifica pdf ocr <FILE.pdf> [--lang eng] [--detect-only] [--json] Detect scanned pages & run local on-device Tesseract OCR\n\
           scientifica pdf report-pdf <OUT.pdf> --title T --body FILE.md Render camera-ready multi-page PDF report\n\
           scientifica pdf metadata <FILE.pdf> [--title T --author A --out OUT.pdf] Inspect or update PDF Info metadata\n\
           scientifica pdf blind-sanitize <IN.pdf> <OUT.pdf> Strip Info/XMP metadata & OpenAction for double-blind submission\n\
           scientifica pdf watermark <IN.pdf> <OUT.pdf> <TEXT> [--pages all] Stamp diagonal watermark onto PDF\n\
           scientifica pdf bates <IN.pdf> <OUT.pdf> [--prefix STUDY-] [--start 1] [--digits 4] Stamp sequential Bates numbers\n\
           scientifica pdf crop <IN.pdf> <OUT.pdf> [--margin 6] [--pages all] Trim PDF /CropBox margins (%)\n\
           scientifica pdf rotate <IN.pdf> <OUT.pdf> --angle 90 [--pages all] Rotate selected PDF pages CW\n\
           scientifica pdf organize <IN.pdf> <OUT.pdf> --order 0,2,1 Reorder/duplicate/insert-blank (0) pages into new PDF\n\
           scientifica pdf split <IN.pdf> <OUT_DIR>        Split every page into standalone 1-page PDF files\n\
           scientifica pdf merge <OUT.pdf> <A.pdf> <B.pdf>... Merge multiple PDFs into one standalone PDF\n\
           scientifica pdf xfdf-inspect <FILE.xfdf>        Parse Adobe Acrobat XFDF XML annotations as JSON\n\
           scientifica pdf diff <V1.pdf|.txt> <V2.pdf|.txt> Page-by-page PDF or text revision diff with numeric/p-value alerts\n\
           scientifica stats desc <CSV>                    Descriptive stats (mean, SD, median, IQR, Student-t 95% CI)\n\
           scientifica stats welch <A_CSV> <B_CSV>         Welch's t-test (exact p), Cohen's d & Hedges' g\n\
           scientifica stats fdr <P_CSV>                   Benjamini-Hochberg FDR adjusted q-values\n\
           scientifica stats meta <L:ES:SE;...>            DerSimonian-Laird meta-analysis + ASCII Forest Plot & Egger bias test\n\
           scientifica stats mann-whitney <A_CSV> <B_CSV>  Tie-corrected Mann-Whitney U test + rank-biserial r\n\
           scientifica stats regress <X_CSV> <Y_CSV>       Pearson r, Spearman rho & OLS linear regression (95% slope CI)\n\
           scientifica stats anova <G1_CSV> <G2_CSV>...    One-Way ANOVA + Tukey-Kramer q & Holm post-hoc pairwise comparisons\n\
           scientifica stats fisher <A> <B> <C> <D>        Exact 2x2 Fisher's Exact, Pearson/Yates Chi2, OR/RR 95% CIs & NNT\n\
           scientifica stats paired <PRE_CSV> <POST_CSV>   Paired t-test, tie-corrected Wilcoxon signed-rank & Bland-Altman LoA\n\
           scientifica stats roc <SCORE:0|1,...>           Exact tie-aware ROC-AUC, Hanley-McNeil 95% CI & Youden J\n\
           scientifica stats survival <A_T:E,...> [B_T:E]  Kaplan-Meier survival curve + Mantel-Cox Log-Rank test\n\
           scientifica stats power <D> [--alpha 0.05] [--power 0.80] Required two-arm sample size per group\n\
           scientifica eln export-pdf <ENTRY_ID> <OUT.pdf> Export stored SQLite ELN record to SHA-256 Witnessed PDF\n\
           scientifica rebuttal export-pdf <OUT.pdf>       Export stored SQLite referee rebuttals to camera-ready PDF\n\
           scientifica sha256 <FILE>                       Compute RFC-6234 SHA-256 provenance digest",
        env!("CARGO_PKG_VERSION")
    );
}

fn parse_csv_strict(raw: &str) -> Result<Vec<f64>, String> {
    let mut out = Vec::new();
    for tok in raw.split(',').map(str::trim).filter(|s| !s.is_empty()) {
        let v: f64 = tok
            .parse()
            .map_err(|_| format!("Invalid numeric value in CSV: '{}'", tok))?;
        if !v.is_finite() {
            return Err(format!("Non-finite number in CSV: '{}'", tok));
        }
        out.push(v);
    }
    Ok(out)
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.is_empty() || args[0] == "-h" || args[0] == "--help" {
        print_usage();
        return;
    }
    if args[0] == "-V" || args[0] == "--version" {
        println!("scientifica {}", env!("CARGO_PKG_VERSION"));
        return;
    }

    match args[0].as_str() {
        "eval" if args.len() >= 2 => {
            let query = args[1..].join(" ");
            match evaluate_omni_query(&query) {
                Some(ans) => println!("[{}] {}\n{}", ans.category, ans.headline, ans.detail),
                None => {
                    eprintln!("No scientific evaluation matched '{}'", query);
                    process::exit(1);
                }
            }
        }
        "search" if args.len() >= 2 => {
            let mut download_first = false;
            let mut limit: usize = 8;
            let mut query_tokens: Vec<String> = Vec::new();
            let mut i = 1;
            while i < args.len() {
                if args[i] == "--download" || args[i] == "-d" {
                    download_first = true;
                    i += 1;
                } else if args[i] == "--limit" && i + 1 < args.len() {
                    limit = args[i + 1].parse::<usize>().unwrap_or(8).clamp(1, 25);
                    i += 2;
                } else {
                    query_tokens.push(args[i].clone());
                    i += 1;
                }
            }
            let query = query_tokens.join(" ");
            if query.trim().is_empty() {
                eprintln!("Usage: scientifica search <QUERY...> [--download] [--limit N]");
                process::exit(1);
            }
            let encoded: String = query
                .bytes()
                .map(|b| match b {
                    b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
                    b' ' => "%20".to_string(),
                    _ => format!("%{:02X}", b),
                })
                .collect();
            let url = format!(
                "https://api.openalex.org/works?search={}&per-page={}&mailto=support@aulenor.com",
                encoded, limit
            );
            let out = process::Command::new("curl")
                .args(["-fsSL", "--proto", "=https", "--max-time", "20", "-A", concat!("Scientifica-CLI/", env!("CARGO_PKG_VERSION")), "--", &url])
                .output()
                .unwrap_or_else(|e| {
                    eprintln!("Failed to invoke curl for live literature search: {}", e);
                    process::exit(1);
                });
            if !out.status.success() {
                eprintln!("OpenAlex search failed: {}", String::from_utf8_lossy(&out.stderr));
                process::exit(1);
            }
            let json: serde_json::Value = serde_json::from_slice(&out.stdout).unwrap_or_else(|e| {
                eprintln!("Invalid JSON from OpenAlex: {}", e);
                process::exit(1);
            });
            let results = json.get("results").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            if results.is_empty() {
                println!("No matching scholarly works found for '{}'.", query);
                return;
            }
            let mut downloaded = false;
            for (idx, w) in results.iter().enumerate() {
                let title = w.get("title").and_then(|v| v.as_str()).unwrap_or("(untitled)");
                let year = w.get("publication_year").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
                let cites = w.get("cited_by_count").and_then(|v| v.as_u64()).unwrap_or(0);
                let doi = w
                    .get("doi")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim_start_matches("https://doi.org/").to_string());
                let venue = w
                    .pointer("/primary_location/source/display_name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let authors: Vec<String> = w
                    .get("authorships")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .take(6)
                            .filter_map(|a| a.pointer("/author/display_name").and_then(|n| n.as_str()).map(String::from))
                            .collect()
                    })
                    .unwrap_or_default();
                let pdf_url = w
                    .pointer("/best_oa_location/pdf_url")
                    .and_then(|v| v.as_str())
                    .or_else(|| w.pointer("/primary_location/pdf_url").and_then(|v| v.as_str()))
                    .map(String::from);
                let oa_tag = if pdf_url.is_some() { "[OA PDF]" } else { "[GATED] " };
                println!(
                    "{:>2}. {} ({}) [{} cites] {} — {}",
                    idx + 1,
                    oa_tag,
                    year,
                    cites,
                    title,
                    authors.join(", ")
                );
                if let Some(ref d) = doi {
                    println!("       DOI: {}", d);
                }
                if let Some(ref u) = pdf_url {
                    println!("       PDF: {}", u);
                }

                if download_first && !downloaded {
                    if let Some(ref u) = pdf_url {
                        if !u.starts_with("https://") {
                            eprintln!("Skipping non-HTTPS PDF URL: {}", u);
                            continue;
                        }
                        let pdf_dir = default_db_path()
                            .parent()
                            .unwrap_or_else(|| Path::new("."))
                            .join("pdfs");
                        let _ = fs::create_dir_all(&pdf_dir);
                        let first_author = authors
                            .first()
                            .and_then(|a| a.split_whitespace().last())
                            .unwrap_or("paper")
                            .chars()
                            .filter(|c| c.is_ascii_alphanumeric())
                            .collect::<String>()
                            .to_lowercase();
                        let citekey = format!("{}{}", if first_author.is_empty() { "paper" } else { &first_author }, year);
                        let dest_pdf = pdf_dir.join(format!("{}.pdf", citekey));
                        let dl = process::Command::new("curl")
                            .args([
                                "-fsSL",
                                "--proto",
                                "=https",
                                "--max-time",
                                "45",
                                "-A",
                                concat!("Scientifica-CLI/", env!("CARGO_PKG_VERSION")),
                                "-o",
                                &dest_pdf.to_string_lossy(),
                                "--",
                                u,
                            ])
                            .status();
                        if dl.map(|s| s.success()).unwrap_or(false) {
                            let bytes = fs::read(&dest_pdf).unwrap_or_default();
                            if bytes.windows(5).take(1024).any(|w| w == b"%PDF-") {
                                let store = open_store();
                                let pub_rec = Publication {
                                    id: format!("oa-{}", citekey),
                                    citekey: citekey.clone(),
                                    title: title.to_string(),
                                    authors: if authors.is_empty() { vec!["Unknown".into()] } else { authors },
                                    year,
                                    venue,
                                    doi: doi.unwrap_or_default(),
                                    arxiv_id: String::new(),
                                    volume: String::new(),
                                    pages: String::new(),
                                    abstract_text: String::new(),
                                    notes: String::new(),
                                    tags: vec!["openalex".into(), "oa-pdf".into()],
                                    is_favorite: false,
                                    in_reading_queue: true,
                                    is_retracted: w.get("is_retracted").and_then(|v| v.as_bool()).unwrap_or(false),
                                    pdf_path: Some(dest_pdf.to_string_lossy().into_owned()),
                                    added_at: "2026-12-30T00:00:00Z".into(),
                                };
                                let _ = store.upsert_publication(&pub_rec);
                                println!(
                                    "Downloaded & attached OA PDF -> {} (library citekey: {})",
                                    dest_pdf.display(),
                                    citekey
                                );
                                downloaded = true;
                            } else {
                                let _ = fs::remove_file(&dest_pdf);
                            }
                        }
                    }
                }
            }
            if download_first && !downloaded {
                eprintln!("No direct Open-Access PDF was downloadable from the top {} results.", limit);
                process::exit(2);
            }
        }
        "lib" if args.len() >= 2 => {
            let store = open_store();
            match args[1].as_str() {
                "list" => {
                    let pubs = store.list_publications().unwrap_or_default();
                    for p in pubs {
                        let pdf_mark = if p.pdf_path.is_some() { "[PDF]" } else { "     " };
                        println!("{:<18} {} ({}) {} — {}", p.id, pdf_mark, p.year, p.citekey, p.title);
                    }
                }
                "search" if args.len() >= 3 => {
                    let q = args[2..].join(" ");
                    let hits = store.search_publications(&q).unwrap_or_default();
                    for p in hits {
                        println!("{:<18} ({}) {} — {}", p.id, p.year, p.citekey, p.title);
                    }
                }
                "digest" => {
                    let pubs = store.list_publications().unwrap_or_default();
                    let mut all_hls = Vec::new();
                    for p in &pubs {
                        all_hls.extend(store.list_highlights(&p.id).unwrap_or_default());
                    }
                    let md = export_synthesis_digest_markdown(&pubs, &all_hls);
                    if let Some(out_path) = args.windows(2).find(|w| w[0] == "--out").map(|w| w[1].clone()) {
                        fs::write(&out_path, &md).unwrap_or_else(|e| {
                            eprintln!("Write error: {}", e);
                            process::exit(1);
                        });
                        println!(
                            "Exported Synthesis Digest ({} papers, {} highlights) -> {}",
                            pubs.len(),
                            all_hls.len(),
                            out_path
                        );
                    } else {
                        print!("{}", md);
                    }
                }
                "attach-pdf" if args.len() >= 4 => {
                    let pdf_path = Path::new(&args[3]);
                    if !pdf_path.exists() {
                        eprintln!("PDF not found: {}", pdf_path.display());
                        process::exit(1);
                    }
                    let abs = fs::canonicalize(pdf_path).unwrap_or_else(|_| pdf_path.to_path_buf());
                    let updated = store.attach_pdf(&args[2], &abs.to_string_lossy()).unwrap_or(0);
                    if updated == 0 {
                        eprintln!("Publication ID '{}' not found.", args[2]);
                        process::exit(1);
                    }
                    println!("Attached {} to {}", abs.display(), args[2]);
                }
                "delete" if args.len() >= 3 => {
                    if let Err(e) = store.delete_publication(&args[2]) {
                        eprintln!("Delete failed: {}", e);
                        process::exit(1);
                    }
                    println!("Deleted publication {}", args[2]);
                }
                _ => {
                    print_usage();
                    process::exit(1);
                }
            }
        }
        "cite" if args.len() >= 2 => {
            let store = open_store();
            let style = args
                .get(2)
                .and_then(|s| CitationStyle::from_name(s))
                .unwrap_or(CitationStyle::Nature);
            match store.get_publication(&args[1]).ok().flatten() {
                Some(p) => println!("{}", format_citation(&p, &style)),
                None => {
                    eprintln!("Publication '{}' not found.", args[1]);
                    process::exit(1);
                }
            }
        }
        "chem" if args.get(1).map(String::as_str) == Some("mw") => {
            let f = args.get(2).map(String::as_str).unwrap_or("");
            match formula_molar_mass(f) {
                Some(res) => println!("{} = {:.4} g/mol ({:?})", res.formula, res.molar_mass_g_mol, res.composition),
                None => {
                    eprintln!("Could not parse chemical formula '{}'", f);
                    process::exit(1);
                }
            }
        }
        "units" if args.len() >= 4 => {
            let v: f64 = args[1].parse().unwrap_or_else(|_| {
                eprintln!("Invalid number '{}'", args[1]);
                process::exit(1);
            });
            match convert_units(v, &args[2], &args[3]) {
                Some(res) => println!("{} {} = {:.6} {}", v, args[2], res, args[3]),
                None => {
                    eprintln!("Unsupported conversion: {} -> {}", args[2], args[3]);
                    process::exit(1);
                }
            }
        }
        "dna" if args.len() >= 2 => match dna_summary(&args[1]) {
            Some(s) => println!(
                "{} bp | GC {:.1}% | Tm {:.1} C | RevComp: {} | Frame1: {}",
                s.length_bp, s.gc_percent, s.salt_tm_celsius, s.reverse_complement, s.protein_frame1
            ),
            None => {
                eprintln!("No valid DNA bases.");
                process::exit(1);
            }
        },
        "grim" if args.len() >= 3 => {
            let m: f64 = args[1].parse().unwrap_or_else(|_| {
                eprintln!("Invalid mean '{}'", args[1]);
                process::exit(1);
            });
            let n: usize = args[2].parse().unwrap_or_else(|_| {
                eprintln!("Invalid integer sample size '{}'", args[2]);
                process::exit(1);
            });
            if n == 0 {
                eprintln!("Sample size N must be >= 1.");
                process::exit(1);
            }
            let inferred = args[1].split_once('.').map(|(_, f)| f.len() as u32).unwrap_or(2);
            let d: u32 = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(inferred);
            let (ok, nearest) = grim_test(m, n, d);
            let p = d as usize;
            println!(
                "GRIM {} (reported={:.p$}, n={}, nearest={:.p$})",
                if ok { "PASS" } else { "FAIL" },
                m,
                n,
                nearest
            );
            if !ok {
                process::exit(2);
            }
        }
        "stats" if args.get(1).map(String::as_str) == Some("desc") && args.len() >= 3 => {
            let vals = parse_csv_strict(&args[2]).unwrap_or_else(|e| { eprintln!("{}", e); process::exit(1); });
            match descriptive_stats(&vals) {
                Some(d) => println!(
                    "n={} | Mean={:.4} (SD={:.4}, SEM={:.4}) | Median={:.4} (IQR={:.4}) | 95% t-CI=[{:.4}, {:.4}]",
                    d.n, d.mean, d.sd, d.sem, d.median, d.iqr, d.ci95_low, d.ci95_high
                ),
                None => { eprintln!("Need >= 1 valid number."); process::exit(1); }
            }
        }
        "stats" if args.get(1).map(String::as_str) == Some("welch") && args.len() >= 4 => {
            let a = parse_csv_strict(&args[2]).unwrap_or_else(|e| { eprintln!("{}", e); process::exit(1); });
            let b = parse_csv_strict(&args[3]).unwrap_or_else(|e| { eprintln!("{}", e); process::exit(1); });
            match welch_t_test(&a, &b) {
                Some(r) => println!(
                    "Welch t = {:.4} (df = {:.2}, p = {:.4e}) | Cohen's d = {:.3} | Hedges' g = {:.3} | Mean A = {:.3}, B = {:.3}",
                    r.t, r.df, r.p_two_tailed, r.cohens_d, r.hedges_g, r.mean_a, r.mean_b
                ),
                None => {
                    eprintln!("Need >= 2 numbers per group with non-zero variance.");
                    process::exit(1);
                }
            }
        }
        "stats" if args.get(1).map(String::as_str) == Some("fdr") && args.len() >= 3 => {
            let ps = parse_csv_strict(&args[2]).unwrap_or_else(|e| { eprintln!("{}", e); process::exit(1); });
            let qs = benjamini_hochberg_fdr(&ps);
            for (i, (p, q)) in ps.iter().zip(qs.iter()).enumerate() {
                println!("Test {:>2}: p = {:.5} -> q(BH-FDR) = {:.5}", i + 1, p, q);
            }
        }
        "stats" if args.get(1).map(String::as_str) == Some("meta") && args.len() >= 3 => {
            let sep = if args[2].contains(';') { ';' } else { ',' };
            let studies: Vec<MetaStudy> = args[2]
                .split(sep)
                .filter_map(|item| {
                    let p: Vec<&str> = item.split(':').collect();
                    if p.len() == 3 {
                        Some(MetaStudy {
                            label: p[0].trim().to_string(),
                            effect: p[1].trim().parse().ok()?,
                            se: p[2].trim().parse().ok()?,
                        })
                    } else {
                        None
                    }
                })
                .collect();
            match dersimonian_laird(&studies) {
                Some(res) => {
                    print!("{}", render_ascii_forest_plot(&studies, &res));
                    if let Some(eg) = egger_bias_test(&studies) {
                        println!(
                            "Egger's Funnel Asymmetry Test (k={}): intercept = {:+.3} (SE = {:.3}, t = {:+.2}, df = {:.0}, p = {:.4})",
                            eg.k_studies, eg.intercept, eg.se, eg.t_stat, eg.df, eg.p_two_tailed
                        );
                    }
                }
                None => {
                    eprintln!("Provide >= 2 studies as Label:Effect:SE (separated by ';' or ',')");
                    process::exit(1);
                }
            }
        }
        "stats" if args.get(1).map(String::as_str) == Some("mann-whitney") && args.len() >= 4 => {
            let a = parse_csv_strict(&args[2]).unwrap_or_else(|e| { eprintln!("{}", e); process::exit(1); });
            let b = parse_csv_strict(&args[3]).unwrap_or_else(|e| { eprintln!("{}", e); process::exit(1); });
            match mann_whitney_u(&a, &b) {
                Some(r) => println!(
                    "Mann-Whitney U = {:.1} (U_A = {:.1}, Z = {:+.3}, p = {:.4e}) | rank-biserial r = {:+.3} | tie-factor = {:.4}",
                    r.u_stat, r.u_a, r.z_score, r.p_two_tailed, r.rank_biserial_r, r.tie_correction
                ),
                None => {
                    eprintln!("Need >= 1 finite value per group with non-zero rank variance.");
                    process::exit(1);
                }
            }
        }
        "stats" if args.get(1).map(String::as_str) == Some("regress") && args.len() >= 4 => {
            let x = parse_csv_strict(&args[2]).unwrap_or_else(|e| { eprintln!("{}", e); process::exit(1); });
            let y = parse_csv_strict(&args[3]).unwrap_or_else(|e| { eprintln!("{}", e); process::exit(1); });
            match correlation_and_regression(&x, &y) {
                Some(r) => println!(
                    "OLS (n={}): y = {:.4}x + {:.4} | Slope 95% CI [{:.4}, {:.4}] | R^2 = {:.4}, Res SE = {:.4}\nPearson r = {:.4} (p = {:.4e}) | Spearman rho = {:.4} (p = {:.4e})",
                    r.n, r.slope, r.intercept, r.slope_ci95_low, r.slope_ci95_high, r.r_squared, r.residual_se, r.pearson_r, r.pearson_p, r.spearman_rho, r.spearman_p
                ),
                None => {
                    eprintln!("Need >= 3 finite (x, y) pairs with non-zero variance.");
                    process::exit(1);
                }
            }
        }
        "stats" if args.get(1).map(String::as_str) == Some("anova") && args.len() >= 4 => {
            let mut groups: Vec<(String, Vec<f64>)> = Vec::new();
            for (idx, arg) in args[2..].iter().enumerate() {
                let (name, csv) = match arg.split_once(':') {
                    Some((lbl, rest)) if !lbl.trim().is_empty() => (lbl.trim().to_string(), rest),
                    _ => (format!("Group {}", idx + 1), arg.as_str()),
                };
                let vals = parse_csv_strict(csv).unwrap_or_else(|e| { eprintln!("{}", e); process::exit(1); });
                groups.push((name, vals));
            }
            match one_way_anova_tukey(&groups) {
                Some(r) => {
                    println!(
                        "One-Way ANOVA (k={}, N={}): F({:.0}, {:.0}) = {:.4}, p = {:.4e} | eta^2 = {:.4}, omega^2 = {:.4}",
                        r.k_groups, r.total_n, r.df_between, r.df_within, r.f_stat, r.p_value, r.eta_squared, r.omega_squared
                    );
                    for pw in &r.pairwise {
                        println!(
                            "  {} vs {}: diff = {:+.4}, Tukey q = {:.3}, p = {:.4e}, Holm p = {:.4e}",
                            pw.group_a, pw.group_b, pw.mean_diff, pw.tukey_q, pw.raw_p, pw.holm_p
                        );
                    }
                }
                None => {
                    eprintln!("Provide >= 2 groups (each >= 2 finite values), e.g. Control:10,11,10.5 Treatment:14,15,14.5");
                    process::exit(1);
                }
            }
        }
        "stats" if args.get(1).map(String::as_str) == Some("fisher") && args.len() >= 6 => {
            let parse_u = |s: &str| -> u64 {
                s.parse::<u64>().unwrap_or_else(|_| {
                    eprintln!("Expected non-negative integer count, got '{}'", s);
                    process::exit(1);
                })
            };
            let (a, b, c, d) = (parse_u(&args[2]), parse_u(&args[3]), parse_u(&args[4]), parse_u(&args[5]));
            match contingency_2x2_exact(a, b, c, d) {
                Some(r) => {
                    println!(
                        "2x2 Table [a={}, b={}, c={}, d={}] (N={}{}):",
                        r.a, r.b, r.c, r.d, r.total_n,
                        if r.haldane_corrected { ", Haldane +0.5 CI" } else { "" }
                    );
                    println!(
                        "  Fisher's Exact (2-tailed) p = {:.4e} | Pearson chi2 = {:.4} (p = {:.4e}) | Yates chi2 = {:.4} (p = {:.4e})",
                        r.fisher_exact_p, r.chi2_pearson, r.chi2_pearson_p, r.chi2_yates, r.chi2_yates_p
                    );
                    println!(
                        "  OR = {:.3} (95% CI [{:.3}, {:.3}]) | RR = {:.3} (95% CI [{:.3}, {:.3}]) | ARR = {:+.4} | NNT = {}",
                        r.odds_ratio, r.or_ci95_low, r.or_ci95_high, r.risk_ratio, r.rr_ci95_low, r.rr_ci95_high,
                        r.arr,
                        r.nnt.map(|v| format!("{v:.1}")).unwrap_or_else(|| "inf".into())
                    );
                    println!(
                        "  Sens = {:.1}% | Spec = {:.1}% | PPV = {:.1}% | NPV = {:.1}% | MCC = {:+.3}",
                        r.sensitivity * 100.0, r.specificity * 100.0, r.ppv * 100.0, r.npv * 100.0, r.mcc
                    );
                }
                None => {
                    eprintln!("2x2 table must have total N > 0.");
                    process::exit(1);
                }
            }
        }
        "stats" if args.get(1).map(String::as_str) == Some("paired") && args.len() >= 4 => {
            let pre = parse_csv_strict(&args[2]).unwrap_or_else(|e| { eprintln!("{}", e); process::exit(1); });
            let post = parse_csv_strict(&args[3]).unwrap_or_else(|e| { eprintln!("{}", e); process::exit(1); });
            match paired_t_wilcoxon_bland_altman(&pre, &post) {
                Some(r) => {
                    println!(
                        "Paired t-test (n={}, df={:.0}): mean diff = {:+.4} (95% CI [{:+.4}, {:+.4}]), t = {:+.3}, p = {:.4e}, Cohen's dz = {:+.3}",
                        r.n_pairs, r.df, r.mean_diff, r.diff_ci95_low, r.diff_ci95_high, r.t_stat, r.t_p_two_tailed, r.cohens_dz
                    );
                    println!(
                        "Wilcoxon Signed-Rank (n_nz={}): W+ = {:.1}, W- = {:.1}, Z = {:+.3}, p = {:.4e}, rank-biserial r = {:+.3}",
                        r.wilcoxon_non_zero_n, r.wilcoxon_w_plus, r.wilcoxon_w_minus, r.wilcoxon_z, r.wilcoxon_p, r.rank_biserial_r
                    );
                    println!(
                        "Bland-Altman Agreement: bias = {:+.4} (SD = {:.4}) | 95% LoA = [{:+.4}, {:+.4}]{}",
                        r.ba_bias, r.ba_sd, r.ba_loa_low, r.ba_loa_high,
                        match (r.proportional_bias_slope, r.proportional_bias_p) {
                            (Some(s), Some(p)) => format!(" | prop. bias slope = {:+.4} (p = {:.4})", s, p),
                            _ => String::new(),
                        }
                    );
                }
                None => {
                    eprintln!("Provide >= 2 paired finite values in PRE_CSV and POST_CSV.");
                    process::exit(1);
                }
            }
        }
        "stats" if args.get(1).map(String::as_str) == Some("roc") && args.len() >= 3 => {
            let pairs: Vec<(f64, bool)> = args[2]
                .split(',')
                .filter_map(|tok| {
                    let (s, l) = tok.trim().split_once(':')?;
                    let score = s.trim().parse::<f64>().ok()?;
                    let pos = matches!(l.trim(), "1" | "true" | "T" | "pos" | "+");
                    Some((score, pos))
                })
                .collect();
            match compute_roc_auc(&pairs) {
                Some(r) => println!(
                    "ROC-AUC = {:.4} (SE = {:.4}, 95% CI [{:.4}, {:.4}]) | Optimal threshold = {:.4} (Youden J = {:.3}, Sens = {:.1}%, Spec = {:.1}%) | n+ = {}, n- = {}",
                    r.auc,
                    r.se_hanley_mcneil,
                    r.ci95_low,
                    r.ci95_high,
                    r.optimal_threshold,
                    r.optimal_youden_j,
                    r.optimal_sensitivity * 100.0,
                    r.optimal_specificity * 100.0,
                    r.n_pos,
                    r.n_neg
                ),
                None => {
                    eprintln!("Provide >= 1 positive and >= 1 negative as score:1,score:0,...");
                    process::exit(1);
                }
            }
        }
        "stats" if args.get(1).map(String::as_str) == Some("survival") && args.len() >= 3 => {
            let parse_grp = |raw: &str, grp: usize| -> Vec<SurvivalObs> {
                raw.split(',')
                    .filter_map(|tok| {
                        let (t_s, e_s) = tok.trim().split_once(':')?;
                        Some(SurvivalObs {
                            time: t_s.trim().parse().ok()?,
                            event: matches!(e_s.trim(), "1" | "true" | "event" | "E"),
                            group: grp,
                        })
                    })
                    .collect()
            };
            let mut obs = parse_grp(&args[2], 0);
            if args.len() >= 4 {
                obs.extend(parse_grp(&args[3], 1));
            }
            match kaplan_meier_log_rank(&obs) {
                Some(r) => {
                    println!(
                        "Group A (n={}, events={}): median = {}",
                        r.group_a.n,
                        r.group_a.events,
                        r.group_a.median_survival.map(|m| format!("{m:.2}")).unwrap_or_else(|| "NR".into())
                    );
                    if let Some(gb) = &r.group_b {
                        println!(
                            "Group B (n={}, events={}): median = {}",
                            gb.n,
                            gb.events,
                            gb.median_survival.map(|m| format!("{m:.2}")).unwrap_or_else(|| "NR".into())
                        );
                    }
                    if let (Some(chi2), Some(p)) = (r.log_rank_chi2, r.log_rank_p) {
                        println!(
                            "Mantel-Cox Log-Rank: chi2 = {:.4}, p = {:.4e}{}",
                            chi2,
                            p,
                            r.hazard_ratio_approx.map(|hr| format!(" | approx HR (B/A) = {:.3}", hr)).unwrap_or_default()
                        );
                    }
                }
                None => {
                    eprintln!("Provide survival data as time:1,time:0,... (1=event, 0=censored)");
                    process::exit(1);
                }
            }
        }
        "stats" if args.get(1).map(String::as_str) == Some("power") && args.len() >= 3 => {
            let d: f64 = args[2].parse().unwrap_or(f64::NAN);
            let alpha: f64 = args.windows(2).find(|w| w[0] == "--alpha").and_then(|w| w[1].parse().ok()).unwrap_or(0.05);
            let power: f64 = args.windows(2).find(|w| w[0] == "--power").and_then(|w| w[1].parse().ok()).unwrap_or(0.80);
            match required_sample_size_two_sample(d, alpha, power) {
                Some(r) => println!(
                    "Two-sample power (d = {:.2}, two-sided alpha = {:.3}, power = {:.0}%): n = {} per arm ({} total)",
                    r.effect_size_d, r.alpha, r.target_power * 100.0, r.n_per_group, r.total_sample_size
                ),
                None => {
                    eprintln!("Invalid parameters. Usage: scientifica stats power <COHENS_D> [--alpha 0.05] [--power 0.80]");
                    process::exit(1);
                }
            }
        }
        "eln" if args.get(1).map(String::as_str) == Some("export-pdf") && args.len() >= 4 => {
            let store = open_store();
            let entries = store.list_lab_entries().unwrap_or_default();
            let target = entries
                .iter()
                .find(|e| e.id == args[2] || e.title.to_lowercase().contains(&args[2].to_lowercase()))
                .or_else(|| if args[2] == "latest" { entries.first() } else { None });
            let Some(entry) = target else {
                eprintln!("ELN entry '{}' not found in {}.", args[2], default_db_path().display());
                process::exit(1);
            };
            let digest = entry.sealed_sha256.clone().unwrap_or_else(|| entry.compute_digest());
            let footer = format!("SHA-256 Witness: {}...", digest.chars().take(40).collect::<String>());
            let sections = vec![
                ("1. Provenance".into(), format!("ID: {}\nStatus: {}\nUpdated: {}\nSHA-256: {}", entry.id, entry.status, entry.updated_at, digest)),
                ("2. Hypothesis".into(), entry.hypothesis.clone()),
                ("3. Protocol & Methods".into(), entry.protocol.clone()),
                ("4. Observations & Results".into(), entry.observations.clone()),
                ("5. Parameters (JSON)".into(), entry.parameters_json.clone()),
            ];
            let pdf = render_formatted_report_pdf(
                &entry.title,
                &format!("Electronic Lab Notebook · {}", entry.status),
                &footer,
                &sections,
            );
            fs::write(&args[3], &pdf).unwrap_or_else(|e| { eprintln!("Write error: {}", e); process::exit(1); });
            println!("Exported Witnessed ELN PDF -> {} ({} bytes)", args[3], pdf.len());
        }
        "rebuttal" if args.get(1).map(String::as_str) == Some("export-pdf") && args.len() >= 3 => {
            let store = open_store();
            let items = store.list_rebuttals().unwrap_or_default();
            let mut sections = vec![(
                "Cover Letter".into(),
                "We thank the Editor and Reviewers for their constructive feedback. Point-by-point responses follow below.".into(),
            )];
            for it in &items {
                let cites = if it.citekeys.is_empty() { String::new() } else { format!("\n\nSupporting References: {}", it.citekeys.join(", ")) };
                sections.push((
                    format!("{} ({} · {})", it.reviewer_code, it.severity, it.status),
                    format!("Reviewer Comment:\n{}\n\nAuthor Response:\n{}{}", it.comment, it.response, cites),
                ));
            }
            let pdf = render_formatted_report_pdf(
                "Response to Reviewers",
                &format!("Point-by-Point Referee Rebuttal · {} item(s)", items.len()),
                "Generated locally by Scientifica",
                &sections,
            );
            fs::write(&args[2], &pdf).unwrap_or_else(|e| { eprintln!("Write error: {}", e); process::exit(1); });
            println!("Exported Rebuttal PDF ({} item(s)) -> {} ({} bytes)", items.len(), args[2], pdf.len());
        }
        "bib" if args.len() >= 2 => match args[1].as_str() {
            "check" if args.len() >= 3 => {
                let content = fs::read_to_string(&args[2]).unwrap_or_else(|e| { eprintln!("Read error: {}", e); process::exit(1); });
                let issues = audit_bibtex(&content);
                if issues.is_empty() {
                    println!("BibTeX OK: zero duplicate citekeys or brace mismatches.");
                } else {
                    for i in issues {
                        println!("[ISSUE] {}", i);
                    }
                    process::exit(2);
                }
            }
            "import" if args.len() >= 3 => {
                let content = fs::read_to_string(&args[2]).unwrap_or_else(|e| { eprintln!("Read error: {}", e); process::exit(1); });
                let parsed = if args[2].to_lowercase().ends_with(".ris") {
                    parse_ris(&content)
                } else {
                    parse_bibtex(&content)
                };
                let store = open_store();
                for p in &parsed {
                    let _ = store.upsert_publication(p);
                }
                println!("Imported {} publications into {}", parsed.len(), default_db_path().display());
            }
            "export" => {
                let fmt = args.get(2).map(String::as_str).unwrap_or("bib");
                let store = open_store();
                let pubs = store.list_publications().unwrap_or_default();
                if fmt.eq_ignore_ascii_case("ris") {
                    print!("{}", export_ris(&pubs));
                } else if fmt.eq_ignore_ascii_case("csl") || fmt.eq_ignore_ascii_case("json") {
                    print!("{}", export_csl_json(&pubs));
                } else {
                    print!("{}", export_bibtex(&pubs));
                }
            }
            "dedup" => {
                let store = open_store();
                let pubs = store.list_publications().unwrap_or_default();
                let dups = find_duplicates(&pubs);
                if dups.is_empty() {
                    println!("No duplicates found across {} publications.", pubs.len());
                } else {
                    for d in dups {
                        println!("[DUP] {} <-> {} ({})", d.id_a, d.id_b, d.reason);
                    }
                }
            }
            _ => { print_usage(); process::exit(1); }
        },
        "serve" => {
            let port: u16 = args
                .windows(2)
                .find(|w| w[0] == "--port" || w[0] == "-p")
                .and_then(|w| w[1].parse::<u16>().ok())
                .unwrap_or(DEFAULT_BRIDGE_PORT);
            let watch_bib = args
                .windows(2)
                .find(|w| w[0] == "--watch-bib")
                .map(|w| PathBuf::from(&w[1]));
            if let Err(e) = run_localhost_bridge(&default_db_path(), port, watch_bib) {
                eprintln!("{}", e);
                process::exit(1);
            }
        }
        "pack" if args.len() >= 3 => match args[1].as_str() {
            "inspect" => match inspect_research_pack(Path::new(&args[2])) {
                Ok(msg) => println!("{}", msg),
                Err(e) => { eprintln!("{}", e); process::exit(1); }
            },
            "export" => {
                let store = open_store();
                let data = ResearchPackData {
                    publications: store.list_publications().unwrap_or_default(),
                    prisma_records: store.list_prisma().unwrap_or_default(),
                    lab_entries: store.list_lab_entries().unwrap_or_default(),
                    rebuttals: store.list_rebuttals().unwrap_or_default(),
                };
                match export_research_pack(Path::new(&args[2]), &data) {
                    Ok(m) => println!("Exported .scientifica-pack (schema v{}, {} papers, {} ELN, 0 secrets) -> {}", m.schema_version, m.paper_count, m.eln_count, args[2]),
                    Err(e) => { eprintln!("{}", e); process::exit(1); }
                }
            }
            "import" => match import_research_pack(Path::new(&args[2])) {
                Ok((_, data)) => {
                    let store = open_store();
                    for p in &data.publications { let _ = store.upsert_publication(p); }
                    for r in &data.prisma_records { let _ = store.upsert_prisma(r); }
                    for e in &data.lab_entries { let _ = store.upsert_lab_entry(e); }
                    for b in &data.rebuttals { let _ = store.upsert_rebuttal(b); }
                    println!("Imported pack into {}: {} papers, {} ELN, {} PRISMA, {} rebuttals", default_db_path().display(), data.publications.len(), data.lab_entries.len(), data.prisma_records.len(), data.rebuttals.len());
                }
                Err(e) => { eprintln!("{}", e); process::exit(1); }
            },
            _ => { print_usage(); process::exit(1); }
        },
        "statcheck" if args.len() >= 2 => {
            let content = fs::read_to_string(&args[1]).unwrap_or_else(|e| {
                eprintln!("Read error: {}", e);
                process::exit(1);
            });
            let findings = statcheck_text(&content);
            if findings.is_empty() {
                println!("statcheck: 0 reported test statistics parsed in {}", args[1]);
                return;
            }
            let mut decision_errors = 0usize;
            for f in &findings {
                let tag = match f.status {
                    StatCheckStatus::Consistent => "OK",
                    StatCheckStatus::Inconsistency => "INCONSISTENT",
                    StatCheckStatus::DecisionError => {
                        decision_errors += 1;
                        "DECISION_ERROR"
                    }
                };
                println!(
                    "L{:<4} [{}] {} -> recomputed p = {:.5} (reported {} {})",
                    f.line, tag, f.raw_excerpt, f.computed_p, f.comparator, f.reported_p
                );
            }
            println!(
                "Summary: {} tests checked, {} gross decision error(s) (alpha = 0.05).",
                findings.len(),
                decision_errors
            );
            if decision_errors > 0 {
                process::exit(2);
            }
        }
        "manuscript" if args.get(1).map(String::as_str) == Some("check") && args.len() >= 3 => {
            let content = fs::read_to_string(&args[2]).unwrap_or_else(|e| {
                eprintln!("Read error: {}", e);
                process::exit(1);
            });
            let journal = args
                .windows(2)
                .find(|w| w[0] == "--journal")
                .map(|w| w[1].as_str());
            let pubs = ScientificaStore::open_file(&default_db_path())
                .ok()
                .and_then(|s| {
                    let _ = s.seed_if_empty();
                    s.list_publications().ok()
                })
                .unwrap_or_default();
            let rep = audit_manuscript(&content, &pubs, journal);
            println!(
                "Manuscript Flight-Check: {} body words | {} abstract words | {} unique citations",
                rep.body_words, rep.abstract_words, rep.unique_citations
            );
            for w in &rep.journal_warnings {
                println!("  [BUDGET] {}", w);
            }
            for c in &rep.retracted_citations {
                println!("  [RETRACTED] {}", c);
            }
            for m in &rep.missing_citations {
                println!("  [MISSING_CITE] {}", m);
            }
            for r in &rep.undefined_refs {
                println!("  [UNDEFINED_REF] \\ref{{{}}}", r);
            }
            for g in &rep.figure_sequence_gaps {
                println!("  [FIG_GAP] {}", g);
            }
            for g in &rep.table_sequence_gaps {
                println!("  [TAB_GAP] {}", g);
            }
            for d in &rep.draft_markers {
                println!("  [DRAFT L{}] {} — {}", d.line, d.marker, d.excerpt);
            }
            let stat_dec_err = rep
                .stat_findings
                .iter()
                .filter(|f| f.status == StatCheckStatus::DecisionError)
                .count();
            for sf in &rep.stat_findings {
                if sf.status != StatCheckStatus::Consistent {
                    println!(
                        "  [STATCHECK L{}] {:?}: {} (recomputed p = {:.5})",
                        sf.line, sf.status, sf.raw_excerpt, sf.computed_p
                    );
                }
            }
            let missing_compliance: Vec<&str> = rep
                .compliance_checks
                .iter()
                .filter(|c| !c.present)
                .map(|c| c.label.as_str())
                .collect();
            if !missing_compliance.is_empty() {
                println!("  [COMPLIANCE MISSING] {}", missing_compliance.join(", "));
            }
            if !rep.retracted_citations.is_empty()
                || !rep.undefined_refs.is_empty()
                || !rep.draft_markers.is_empty()
                || stat_dec_err > 0
            {
                process::exit(2);
            }
        }
        "grimmer" if args.len() >= 4 => {
            let mean: f64 = args[1].parse().unwrap_or(f64::NAN);
            let sd: f64 = args[2].parse().unwrap_or(f64::NAN);
            let n: usize = args[3].parse().unwrap_or(0);
            let dm = args[1].split_once('.').map(|(_, f)| f.len() as u32).unwrap_or(2);
            let ds = args[2].split_once('.').map(|(_, f)| f.len() as u32).unwrap_or(2);
            let res = grimmer_test(mean, sd, n, dm, ds, true);
            println!("{} — {}", if res.passed { "GRIMMER PASS" } else { "GRIMMER FAIL" }, res.reason);
            if !res.passed {
                process::exit(2);
            }
        }
        "manuscript" if args.get(1).map(String::as_str) == Some("blind-check") && args.len() >= 3 => {
            let content = fs::read_to_string(&args[2]).unwrap_or_else(|e| {
                eprintln!("Read error: {}", e);
                process::exit(1);
            });
            let deny_terms: Vec<String> = args
                .windows(2)
                .find(|w| w[0] == "--deny")
                .map(|w| w[1].split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect())
                .unwrap_or_default();
            let leaks = audit_double_blind(&content, &deny_terms);
            if leaks.is_empty() {
                println!("Double-blind audit PASS: 0 anonymization leaks detected.");
            } else {
                for l in &leaks {
                    println!("L{:<4} [{}] '{}' — {}", l.line, l.category, l.matched, l.excerpt);
                }
                println!("Double-blind audit FAIL: {} potential anonymization leak(s).", leaks.len());
                process::exit(2);
            }
        }
        "pdf" if args.len() >= 3 => {
            match args[1].as_str() {
                "inspect" => {
                    let eng = PdfEngine::new();
                    match eng.inspect(Path::new(&args[2])) {
                        Ok(m) => println!(
                            "{} | {} pages | {} bytes | backend: {}",
                            m.path, m.page_count, m.file_bytes, m.backend
                        ),
                        Err(e) => {
                            eprintln!("PDF inspect error: {}", e);
                            process::exit(1);
                        }
                    }
                }
                "blind-sanitize" if args.len() >= 4 => {
                    let bytes = fs::read(&args[2]).unwrap_or_else(|e| {
                        eprintln!("Read error: {}", e);
                        process::exit(1);
                    });
                    let out = strip_pdf_metadata_double_blind(&bytes).unwrap_or_else(|e| {
                        eprintln!("Sanitize error: {}", e);
                        process::exit(1);
                    });
                    fs::write(&args[3], &out).unwrap_or_else(|e| {
                        eprintln!("Write error: {}", e);
                        process::exit(1);
                    });
                    println!("Wrote double-blind sanitized PDF -> {} ({} bytes)", args[3], out.len());
                }
                "watermark" if args.len() >= 5 => {
                    let bytes = fs::read(&args[2]).unwrap_or_else(|e| {
                        eprintln!("Read error: {}", e);
                        process::exit(1);
                    });
                    let pages = args
                        .windows(2)
                        .find(|w| w[0] == "--pages")
                        .map(|w| w[1].as_str())
                        .unwrap_or("all");
                    let out = apply_watermark_pdf(&bytes, &args[4], 45.0, 44.0, pages)
                        .unwrap_or_else(|e| {
                            eprintln!("Watermark error: {}", e);
                            process::exit(1);
                        });
                    fs::write(&args[3], &out).unwrap_or_else(|e| {
                        eprintln!("Write error: {}", e);
                        process::exit(1);
                    });
                    println!("Wrote watermarked PDF -> {} ({} bytes)", args[3], out.len());
                }
                "bates" if args.len() >= 4 => {
                    let bytes = fs::read(&args[2]).unwrap_or_else(|e| {
                        eprintln!("Read error: {}", e);
                        process::exit(1);
                    });
                    let prefix = args
                        .windows(2)
                        .find(|w| w[0] == "--prefix")
                        .map(|w| w[1].as_str())
                        .unwrap_or("STUDY-");
                    let start: usize = args
                        .windows(2)
                        .find(|w| w[0] == "--start")
                        .and_then(|w| w[1].parse().ok())
                        .unwrap_or(1);
                    let digits: usize = args
                        .windows(2)
                        .find(|w| w[0] == "--digits")
                        .and_then(|w| w[1].parse().ok())
                        .unwrap_or(4);
                    let skip_first = args.iter().any(|a| a == "--skip-first");
                    let out = apply_bates_and_footer_pdf(
                        &bytes,
                        prefix,
                        start,
                        digits,
                        "Page {page} of {total}",
                        skip_first,
                        "all",
                    )
                    .unwrap_or_else(|e| {
                        eprintln!("Bates error: {}", e);
                        process::exit(1);
                    });
                    fs::write(&args[3], &out).unwrap_or_else(|e| {
                        eprintln!("Write error: {}", e);
                        process::exit(1);
                    });
                    println!("Wrote Bates-numbered PDF -> {} ({} bytes)", args[3], out.len());
                }
                "crop" if args.len() >= 4 => {
                    let bytes = fs::read(&args[2]).unwrap_or_else(|e| {
                        eprintln!("Read error: {}", e);
                        process::exit(1);
                    });
                    let margin: f64 = args
                        .windows(2)
                        .find(|w| w[0] == "--margin")
                        .and_then(|w| w[1].parse().ok())
                        .unwrap_or(6.0);
                    let pages = args
                        .windows(2)
                        .find(|w| w[0] == "--pages")
                        .map(|w| w[1].as_str())
                        .unwrap_or("all");
                    let out = crop_pdf_margins(&bytes, margin, margin, margin, margin, pages)
                        .unwrap_or_else(|e| {
                            eprintln!("Crop error: {}", e);
                            process::exit(1);
                        });
                    fs::write(&args[3], &out).unwrap_or_else(|e| {
                        eprintln!("Write error: {}", e);
                        process::exit(1);
                    });
                    println!("Wrote cropped PDF ({margin:.1}% margins) -> {} ({} bytes)", args[3], out.len());
                }
                "rotate" if args.len() >= 4 => {
                    let bytes = fs::read(&args[2]).unwrap_or_else(|e| {
                        eprintln!("Read error: {}", e);
                        process::exit(1);
                    });
                    let angle: i32 = args
                        .windows(2)
                        .find(|w| w[0] == "--angle")
                        .and_then(|w| w[1].parse().ok())
                        .unwrap_or(90);
                    let pages = args
                        .windows(2)
                        .find(|w| w[0] == "--pages")
                        .map(|w| w[1].as_str())
                        .unwrap_or("all");
                    let out = rotate_pdf_pages(&bytes, pages, angle).unwrap_or_else(|e| {
                        eprintln!("Rotate error: {}", e);
                        process::exit(1);
                    });
                    fs::write(&args[3], &out).unwrap_or_else(|e| {
                        eprintln!("Write error: {}", e);
                        process::exit(1);
                    });
                    println!("Rotated pages ({pages}) by {angle}° -> {} ({} bytes)", args[3], out.len());
                }
                "organize" if args.len() >= 4 => {
                    let bytes = fs::read(&args[2]).unwrap_or_else(|e| {
                        eprintln!("Read error: {}", e);
                        process::exit(1);
                    });
                    let order_str = args
                        .windows(2)
                        .find(|w| w[0] == "--order")
                        .map(|w| w[1].as_str())
                        .unwrap_or("1");
                    let ops: Vec<PageRemapOp> = order_str
                        .split(',')
                        .filter_map(|tok| {
                            let (p_s, r_s) = tok.split_once(':').unwrap_or((tok, "0"));
                            let sp = p_s.trim().parse::<usize>().ok()?;
                            let rot = r_s.trim().parse::<i32>().unwrap_or(0);
                            Some(PageRemapOp { source_page: sp, rotate_delta: rot })
                        })
                        .collect();
                    let out = organize_pdf_pages(&bytes, &ops).unwrap_or_else(|e| {
                        eprintln!("Organize error: {}", e);
                        process::exit(1);
                    });
                    fs::write(&args[3], &out).unwrap_or_else(|e| {
                        eprintln!("Write error: {}", e);
                        process::exit(1);
                    });
                    println!("Organized {} page(s) -> {} ({} bytes)", ops.len(), args[3], out.len());
                }
                "xfdf-inspect" if args.len() >= 3 => {
                    let xml = fs::read_to_string(&args[2]).unwrap_or_else(|e| {
                        eprintln!("Read error: {}", e);
                        process::exit(1);
                    });
                    let annots = import_annotations_xfdf(&xml);
                    println!("{}", serde_json::to_string_pretty(&annots).unwrap_or_else(|_| "[]".into()));
                }
                "merge" if args.len() >= 5 => {
                    let mut buffers: Vec<Vec<u8>> = Vec::new();
                    for p in &args[3..] {
                        buffers.push(fs::read(p).unwrap_or_else(|e| {
                            eprintln!("Read error {}: {}", p, e);
                            process::exit(1);
                        }));
                    }
                    let slices: Vec<&[u8]> = buffers.iter().map(|b| b.as_slice()).collect();
                    let out = merge_pdfs(&slices).unwrap_or_else(|e| {
                        eprintln!("Merge error: {}", e);
                        process::exit(1);
                    });
                    fs::write(&args[2], &out).unwrap_or_else(|e| {
                        eprintln!("Write error: {}", e);
                        process::exit(1);
                    });
                    println!("Merged {} PDFs -> {} ({} bytes)", slices.len(), args[2], out.len());
                }
                "text" if args.len() >= 3 => {
                    let bytes = fs::read(&args[2]).unwrap_or_else(|e| {
                        eprintln!("Read error: {}", e);
                        process::exit(1);
                    });
                    let pages = extract_pdf_pages_text(&bytes).unwrap_or_else(|e| {
                        eprintln!("Text extraction error: {}", e);
                        process::exit(1);
                    });
                    for (p, txt) in pages {
                        println!("--- Page {p} ---\n{txt}\n");
                    }
                }
                "audit" if args.len() >= 3 => {
                    let bytes = fs::read(&args[2]).unwrap_or_else(|e| {
                        eprintln!("Read error: {}", e);
                        process::exit(1);
                    });
                    let deny: Vec<String> = args
                        .windows(2)
                        .find(|w| w[0] == "--deny")
                        .map(|w| w[1].split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect())
                        .unwrap_or_default();
                    let rep = audit_pdf_bytes(&bytes, &deny).unwrap_or_else(|e| {
                        eprintln!("PDF audit error: {}", e);
                        process::exit(1);
                    });
                    println!(
                        "PDF Forensic Audit ({} pages): {} statcheck tests ({} decision errors) | {} text blind leaks | {} metadata leaks",
                        rep.page_count,
                        rep.statcheck_findings.len(),
                        rep.decision_errors,
                        rep.blind_leaks.len(),
                        rep.metadata_leaks.len()
                    );
                    for sf in &rep.statcheck_findings {
                        println!(
                            "  [p.{} {:?}] {} (computed p = {:.4})",
                            sf.page, sf.finding.status, sf.finding.raw_excerpt, sf.finding.computed_p
                        );
                    }
                    for bl in &rep.blind_leaks {
                        println!("  [p.{} BLIND: {}] '{}'", bl.page, bl.leak.category, bl.leak.matched);
                    }
                    for ml in &rep.metadata_leaks {
                        println!("  [METADATA] {}", ml);
                    }
                    if rep.decision_errors > 0 || !rep.blind_leaks.is_empty() || !rep.metadata_leaks.is_empty() {
                        process::exit(2);
                    }
                }
                "preflight" if args.len() >= 3 => {
                    let bytes = fs::read(&args[2]).unwrap_or_else(|e| {
                        eprintln!("Read error: {}", e);
                        process::exit(1);
                    });
                    let profile = args
                        .windows(2)
                        .find(|w| w[0] == "--profile")
                        .map(|w| w[1].as_str())
                        .unwrap_or("general");
                    let rep = preflight_pdf(&bytes, profile).unwrap_or_else(|e| {
                        eprintln!("Preflight error: {}", e);
                        process::exit(1);
                    });
                    println!(
                        "PDF Preflight [{}] ({} pages, {:.1} KB): {} FAIL · {} WARN",
                        rep.profile.to_uppercase(),
                        rep.page_count,
                        rep.file_bytes as f64 / 1024.0,
                        rep.fail_count,
                        rep.warn_count
                    );
                    for c in &rep.checks {
                        let tag = match c.severity {
                            PreflightSeverity::Pass => "PASS",
                            PreflightSeverity::Warn => "WARN",
                            PreflightSeverity::Fail => "FAIL",
                        };
                        println!("  [{tag}] {}: {}", c.title, c.detail);
                    }
                    if !rep.passed {
                        process::exit(2);
                    }
                }
                "optimize" if args.len() >= 4 => {
                    let bytes = fs::read(&args[2]).unwrap_or_else(|e| {
                        eprintln!("Read error: {}", e);
                        process::exit(1);
                    });
                    let strip_meta = args.iter().any(|a| a == "--strip-meta");
                    let (out, sum) = optimize_pdf(&bytes, strip_meta).unwrap_or_else(|e| {
                        eprintln!("Optimize error: {}", e);
                        process::exit(1);
                    });
                    fs::write(&args[3], &out).unwrap_or_else(|e| {
                        eprintln!("Write error: {}", e);
                        process::exit(1);
                    });
                    println!(
                        "Optimized PDF -> {} ({} B → {} B, saved {:.1}%, removed {} orphan obj, compressed {} stream(s))",
                        args[3],
                        sum.original_bytes,
                        sum.optimized_bytes,
                        sum.saved_percent,
                        sum.removed_objects,
                        sum.compressed_streams
                    );
                }
                "forms" if args.len() >= 3 => {
                    let bytes = fs::read(&args[2]).unwrap_or_else(|e| {
                        eprintln!("Read error: {}", e);
                        process::exit(1);
                    });
                    let out_path = args.windows(2).find(|w| w[0] == "--out").map(|w| w[1].clone());
                    if let Some(op) = out_path {
                        let mut vals = BTreeMap::new();
                        for w in args.windows(2) {
                            if w[0] == "--set" {
                                if let Some((k, v)) = w[1].split_once('=') {
                                    vals.insert(k.trim().to_string(), v.trim().to_string());
                                }
                            }
                        }
                        let flatten = args.iter().any(|a| a == "--flatten");
                        let out = fill_acroform_pdf(&bytes, &vals, flatten).unwrap_or_else(|e| {
                            eprintln!("Fill form error: {}", e);
                            process::exit(1);
                        });
                        scientifica_core::integrity::write_file_atomic(std::path::Path::new(&op), &out).unwrap_or_else(|e| {
                            eprintln!("Write error: {}", e);
                            process::exit(1);
                        });
                        println!("Updated {} AcroForm field(s) (flatten={}) -> {}", vals.len(), flatten, op);
                    } else {
                        if args.iter().any(|a| a == "--set" || a == "--flatten") {
                            eprintln!("Error: --set/--flatten requires --out <output.pdf>");
                            process::exit(1);
                        }
                        let fields = inspect_acroform_fields(&bytes).unwrap_or_else(|e| {
                            eprintln!("Form inspect error: {}", e);
                            process::exit(1);
                        });
                        println!("{}", serde_json::to_string_pretty(&fields).unwrap_or_else(|_| "[]".into()));
                    }
                }
                "outlines" if args.len() >= 3 => {
                    let bytes = fs::read(&args[2]).unwrap_or_else(|e| {
                        eprintln!("Read error: {}", e);
                        process::exit(1);
                    });
                    let out_path = args.windows(2).find(|w| w[0] == "--out").map(|w| w[1].clone());
                    let spec = args.windows(2).find(|w| w[0] == "--set").map(|w| w[1].clone());
                    if let (Some(op), Some(sp)) = (out_path, spec) {
                        let entries: Vec<PdfOutlineEntry> = sp
                            .split(',')
                            .filter_map(|tok| {
                                let (title, pg) = tok.rsplit_once(':')?;
                                Some(PdfOutlineEntry {
                                    title: title.trim().to_string(),
                                    page: pg.trim().parse::<usize>().ok()?,
                                })
                            })
                            .collect();
                        let out = embed_pdf_outlines(&bytes, &entries).unwrap_or_else(|e| {
                            eprintln!("Embed outlines error: {}", e);
                            process::exit(1);
                        });
                        scientifica_core::integrity::write_file_atomic(std::path::Path::new(&op), &out).unwrap_or_else(|e| {
                            eprintln!("Write error: {}", e);
                            process::exit(1);
                        });
                        println!("Embedded {} PDF /Outlines bookmark(s) -> {}", entries.len(), op);
                    } else {
                        if args.iter().any(|a| a == "--set") {
                            eprintln!("Error: --set requires --out <output.pdf>");
                            process::exit(1);
                        }
                        let toc = read_pdf_outlines(&bytes).unwrap_or_else(|e| {
                            eprintln!("Read outlines error: {}", e);
                            process::exit(1);
                        });
                        println!("{}", serde_json::to_string_pretty(&toc).unwrap_or_else(|_| "[]".into()));
                    }
                }
                "auto-toc" if args.len() >= 4 => {
                    let bytes = fs::read(&args[2]).unwrap_or_else(|e| {
                        eprintln!("Read error: {}", e);
                        process::exit(1);
                    });
                    let (out, headings) = auto_toc_pdf(&bytes).unwrap_or_else(|e| {
                        eprintln!("Auto-TOC error: {}", e);
                        process::exit(1);
                    });
                    scientifica_core::integrity::write_file_atomic(std::path::Path::new(&args[3]), &out).unwrap_or_else(|e| {
                        eprintln!("Write error: {}", e);
                        process::exit(1);
                    });
                    println!(
                        "Auto-detected & embedded {} PDF /Outlines heading(s) -> {} ({} bytes)",
                        headings.len(),
                        args[3],
                        out.len()
                    );
                }
                "refs" if args.len() >= 3 => {
                    let bytes = fs::read(&args[2]).unwrap_or_else(|e| {
                        eprintln!("Read error: {}", e);
                        process::exit(1);
                    });
                    let refs = extract_pdf_references(&bytes).unwrap_or_else(|e| {
                        eprintln!("Reference extraction error: {}", e);
                        process::exit(1);
                    });
                    if args.iter().any(|a| a == "--bibtex" || a == "--bib") {
                        print!("{}", export_pdf_references_bibtex(&refs));
                    } else {
                        println!("{}", serde_json::to_string_pretty(&refs).unwrap_or_else(|_| "[]".into()));
                    }
                }
                "stats" if args.len() >= 3 => {
                    let bytes = fs::read(&args[2]).unwrap_or_else(|e| {
                        eprintln!("Read error: {}", e);
                        process::exit(1);
                    });
                    let st = compute_pdf_stats(&bytes).unwrap_or_else(|e| {
                        eprintln!("PDF stats error: {}", e);
                        process::exit(1);
                    });
                    println!(
                        "Pages: {} | Words: {} (~{} min read) | Headings: {} | Figs: {} | Tables: {} | Refs: {} | DOIs: {} | Size: {} B",
                        st.page_count,
                        st.word_count,
                        st.estimated_read_minutes,
                        st.heading_count,
                        st.figure_count,
                        st.table_count,
                        st.reference_count,
                        st.doi_count,
                        st.file_bytes
                    );
                }
                "ocr" if args.len() >= 3 => {
                    let pdf_path = PathBuf::from(&args[2]);
                    let as_json = args.iter().any(|a| a == "--json");
                    let detect_only = args.iter().any(|a| a == "--detect-only");
                    let lang = args
                        .windows(2)
                        .find(|w| w[0] == "--lang")
                        .map(|w| w[1].clone())
                        .unwrap_or_else(|| "eng".to_string());
                    if detect_only {
                        let bytes = fs::read(&pdf_path).unwrap_or_else(|e| {
                            eprintln!("Read error: {}", e);
                            process::exit(1);
                        });
                        let rep = detect_scanned_pages_in_pdf(&bytes, 20).unwrap_or_else(|e| {
                            eprintln!("OCR detect error: {}", e);
                            process::exit(1);
                        });
                        if as_json {
                            println!("{}", serde_json::to_string_pretty(&rep).unwrap());
                        } else {
                            println!(
                                "Total pages: {} | Searchable text pages: {} | Scanned pages needing OCR: {:?}",
                                rep.total_pages, rep.text_pages, rep.scanned_pages
                            );
                        }
                    } else {
                        let res = run_local_pdf_ocr(&pdf_path, None, &lang).unwrap_or_else(|e| {
                            eprintln!("Local OCR error: {}", e);
                            process::exit(1);
                        });
                        if as_json {
                            println!("{}", serde_json::to_string_pretty(&res).unwrap());
                        } else if res.processed_pages.is_empty() {
                            println!("All {} pages already contain searchable text.", res.total_pages);
                        } else {
                            println!(
                                "OCR complete ({}, {} page(s), lang={}):",
                                res.engine,
                                res.processed_pages.len(),
                                res.language
                            );
                            for p in &res.processed_pages {
                                println!("\n--- Page {} ({} chars) ---\n{}", p.page_number, p.char_count, p.text);
                            }
                        }
                    }
                }
                "report-pdf" if args.len() >= 3 => {
                    let title = args
                        .windows(2)
                        .find(|w| w[0] == "--title")
                        .map(|w| w[1].clone())
                        .unwrap_or_else(|| "Scientifica Report".into());
                    let subtitle = args
                        .windows(2)
                        .find(|w| w[0] == "--subtitle")
                        .map(|w| w[1].clone())
                        .unwrap_or_else(|| "Generated offline by Scientifica".into());
                    let footer = args
                        .windows(2)
                        .find(|w| w[0] == "--footer")
                        .map(|w| w[1].clone())
                        .unwrap_or_default();
                    let body_path = args.windows(2).find(|w| w[0] == "--body").map(|w| w[1].clone());
                    let body_raw = match body_path {
                        Some(p) => fs::read_to_string(&p).unwrap_or_else(|e| {
                            eprintln!("Read body error: {}", e);
                            process::exit(1);
                        }),
                        None => String::new(),
                    };
                    let mut sections: Vec<(String, String)> = Vec::new();
                    let mut cur_h = String::new();
                    let mut cur_b = Vec::new();
                    for line in body_raw.lines() {
                        if let Some(h) = line.strip_prefix("## ").or_else(|| line.strip_prefix("# ")) {
                            if !cur_h.is_empty() || !cur_b.is_empty() {
                                sections.push((cur_h, cur_b.join("\n")));
                                cur_b.clear();
                            }
                            cur_h = h.trim().to_string();
                        } else {
                            cur_b.push(line.to_string());
                        }
                    }
                    if !cur_h.is_empty() || !cur_b.is_empty() {
                        sections.push((cur_h, cur_b.join("\n")));
                    }
                    let pdf_bytes = render_formatted_report_pdf(&title, &subtitle, &footer, &sections);
                    fs::write(&args[2], &pdf_bytes).unwrap_or_else(|e| {
                        eprintln!("Write error: {}", e);
                        process::exit(1);
                    });
                    println!("Rendered camera-ready PDF report -> {} ({} bytes)", args[2], pdf_bytes.len());
                }
                "metadata" if args.len() >= 3 => {
                    let bytes = fs::read(&args[2]).unwrap_or_else(|e| {
                        eprintln!("Read error: {}", e);
                        process::exit(1);
                    });
                    let mut meta = read_pdf_metadata(&bytes).unwrap_or_else(|e| {
                        eprintln!("Metadata error: {}", e);
                        process::exit(1);
                    });
                    let out_path = args.windows(2).find(|w| w[0] == "--out").map(|w| w[1].clone());
                    if let Some(t) = args.windows(2).find(|w| w[0] == "--title").map(|w| w[1].clone()) { meta.title = t; }
                    if let Some(a) = args.windows(2).find(|w| w[0] == "--author").map(|w| w[1].clone()) { meta.author = a; }
                    if let Some(s) = args.windows(2).find(|w| w[0] == "--subject").map(|w| w[1].clone()) { meta.subject = s; }
                    if let Some(k) = args.windows(2).find(|w| w[0] == "--keywords").map(|w| w[1].clone()) { meta.keywords = k; }
                    if let Some(op) = out_path {
                        let out = update_pdf_metadata(&bytes, &meta).unwrap_or_else(|e| {
                            eprintln!("Update metadata error: {}", e);
                            process::exit(1);
                        });
                        fs::write(&op, &out).unwrap_or_else(|e| {
                            eprintln!("Write error: {}", e);
                            process::exit(1);
                        });
                        println!("Updated PDF metadata -> {} ({} bytes)", op, out.len());
                    } else {
                        println!("{}", serde_json::to_string_pretty(&meta).unwrap_or_else(|_| "{}".into()));
                    }
                }
                "split" if args.len() >= 4 => {
                    let bytes = fs::read(&args[2]).unwrap_or_else(|e| {
                        eprintln!("Read error: {}", e);
                        process::exit(1);
                    });
                    let out_dir = Path::new(&args[3]);
                    fs::create_dir_all(out_dir).unwrap_or_else(|e| {
                        eprintln!("Create dir error: {}", e);
                        process::exit(1);
                    });
                    let stem = Path::new(&args[2])
                        .file_stem()
                        .and_then(|s| s.to_str())
                        .unwrap_or("page");
                    let singles = split_pdf_pages(&bytes).unwrap_or_else(|e| {
                        eprintln!("Split error: {}", e);
                        process::exit(1);
                    });
                    for (p, data) in &singles {
                        let dest = out_dir.join(format!("{stem}-p{p:03}.pdf"));
                        fs::write(&dest, data).unwrap_or_else(|e| {
                            eprintln!("Write error {}: {}", dest.display(), e);
                            process::exit(1);
                        });
                    }
                    println!("Split into {} standalone 1-page PDFs in {}", singles.len(), out_dir.display());
                }
                "diff" if args.len() >= 4 => {
                    let b1 = fs::read(&args[2]).unwrap_or_else(|e| {
                        eprintln!("Read error {}: {}", args[2], e);
                        process::exit(1);
                    });
                    let b2 = fs::read(&args[3]).unwrap_or_else(|e| {
                        eprintln!("Read error {}: {}", args[3], e);
                        process::exit(1);
                    });
                    let diffs = if b1.starts_with(b"%PDF-") && b2.starts_with(b"%PDF-") {
                        diff_pdf_files(&b1, &b2).unwrap_or_else(|e| {
                            eprintln!("PDF diff error: {}", e);
                            process::exit(1);
                        })
                    } else {
                        vec![diff_page_text(
                            &String::from_utf8_lossy(&b1),
                            &String::from_utf8_lossy(&b2),
                            1,
                        )]
                    };
                    println!("{}", export_diff_summary_markdown(&args[2], &args[3], &diffs));
                }
                _ => {
                    print_usage();
                    process::exit(1);
                }
            }
        }
        "inspect" if args.len() >= 2 => {
            let file_path = &args[1];
            let as_json = args.iter().any(|a| a == "--json");
            let bytes = fs::read(file_path).unwrap_or_else(|e| {
                eprintln!("Read error {}: {}", file_path, e);
                process::exit(1);
            });
            let fname = Path::new(file_path)
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or(file_path);
            let report = inspect_scientific_bytes(fname, &bytes);
            if as_json {
                println!("{}", serde_json::to_string_pretty(&report).unwrap_or_else(|_| "{}".into()));
            } else {
                println!("{} ({} bytes)\n{}", report.filename, report.byte_size, report.summary);
                if let Some(tab) = &report.tabular {
                    for ns in &tab.numeric_summaries {
                        println!(
                            "  • {}: n={}, mean={:.4}, SD={:.4}, median={:.4}, IQR={:.4}, range=[{:.4}, {:.4}]",
                            ns.column, ns.n, ns.mean, ns.sd, ns.median, ns.iqr, ns.min, ns.max
                        );
                    }
                }
                if let Some(seq) = &report.sequences {
                    for r in seq.records.iter().take(10) {
                        println!(
                            "  • {} [{} · {} {}]{}{}",
                            r.id,
                            r.alphabet,
                            r.length,
                            if r.alphabet == "Protein" { "aa" } else { "bp" },
                            r.gc_percent.map(|g| format!(" · GC {:.1}%", g)).unwrap_or_default(),
                            r.mean_phred.map(|q| format!(" · Q̄ {:.1}", q)).unwrap_or_default()
                        );
                    }
                }
                if let Some(st) = &report.structure {
                    println!(
                        "  • {} | {} | Res: {} | Helices: {} | Sheets: {} | Ligands: {}",
                        st.title,
                        st.method,
                        st.resolution_angstrom.map(|r| format!("{:.2} Å", r)).unwrap_or_else(|| "n/a".into()),
                        st.helix_count,
                        st.sheet_count,
                        if st.ligands.is_empty() { "none".into() } else { st.ligands.join(", ") }
                    );
                }
                if let Some(ch) = &report.chemistry {
                    for m in ch.molecules.iter().take(10) {
                        println!(
                            "  • {}: {} ({} atoms, {} bonds){}",
                            m.name,
                            m.formula,
                            m.atom_count,
                            m.bond_count,
                            m.molar_mass_g_mol.map(|w| format!(" · MW {:.3} g/mol", w)).unwrap_or_default()
                        );
                    }
                }
            }
        }
        "import-zotero" if args.len() >= 2 => {
            let store = open_store();
            let zpath = Path::new(&args[1]);
            match import_zotero_into_store(&store, zpath) {
                Ok(report) => {
                    println!(
                        "Imported Zotero SQLite ({}) -> {} publications, {} PDF highlights, {} collections (skipped {} deleted)",
                        report.source_path,
                        report.publications.len(),
                        report.highlights.len(),
                        report.collections.len(),
                        report.skipped_deleted
                    );
                    for w in &report.warnings {
                        println!("  warning: {}", w);
                    }
                }
                Err(e) => {
                    eprintln!("Zotero import failed: {}", e);
                    process::exit(1);
                }
            }
        }
        "context" if args.len() >= 2 => {
            let store = open_store();
            let pubs = store.list_publications().unwrap_or_default();
            let primary = pubs
                .iter()
                .find(|p| p.id == args[1] || p.citekey.eq_ignore_ascii_case(&args[1]))
                .cloned();
            let Some(p0) = primary else {
                eprintln!("Publication not found: {}", args[1]);
                process::exit(1);
            };
            let mut selected_pubs = vec![p0];
            let mut passage: Option<String> = None;
            let mut extra_paths: Vec<PathBuf> = Vec::new();
            let as_json = args.iter().any(|a| a == "--json");
            let mut i = 2;
            while i < args.len() {
                match args[i].as_str() {
                    "--compare" if i + 1 < args.len() => {
                        let key = &args[i + 1];
                        if let Some(found) = pubs
                            .iter()
                            .find(|p| p.id == *key || p.citekey.eq_ignore_ascii_case(key))
                        {
                            selected_pubs.push(found.clone());
                        }
                        i += 2;
                    }
                    "--passage" if i + 1 < args.len() => {
                        passage = Some(args[i + 1].clone());
                        i += 2;
                    }
                    "--file" if i + 1 < args.len() => {
                        extra_paths.push(PathBuf::from(&args[i + 1]));
                        i += 2;
                    }
                    _ => i += 1,
                }
            }
            let file_refs: Vec<&Path> = extra_paths.iter().map(|p| p.as_path()).collect();
            let bundle = build_ai_context_bundle(
                &selected_pubs,
                passage.as_deref().map(|s| (s, None)),
                &file_refs,
            );
            if as_json {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&bundle).unwrap_or_else(|_| "{}".into())
                );
            } else {
                println!(
                    "Scientifica Multi-Source AI Context ({} sources, ~{} tokens)\n\n{}",
                    bundle.sources.len(),
                    bundle.total_estimated_tokens,
                    bundle.prompt_block
                );
            }
        }
        "provenance" if args.len() >= 2 => {
            let store = open_store();
            let pubs = store.list_publications().unwrap_or_default();
            let Some(pub_item) = pubs
                .iter()
                .find(|p| p.id == args[1] || p.citekey.eq_ignore_ascii_case(&args[1]))
            else {
                eprintln!("Publication not found: {}", args[1]);
                process::exit(1);
            };
            let prov = build_source_provenance(pub_item, None, None, None);
            if args.iter().any(|a| a == "--json") {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&prov).unwrap_or_else(|_| "{}".into())
                );
            } else {
                println!("Source Provenance: {}", prov.title);
                println!("  Method: {}", prov.method);
                println!("  Origin: {}", prov.bibliography_origin);
                for l in &prov.links {
                    println!("  • {}: {}", l.label, l.url);
                }
            }
        }
        "sync" if args.len() >= 2 => {
            let store = open_store();
            let now_iso = scientifica_core::sync::now_iso();
            match args[1].as_str() {
                "init" => {
                    let name = args.get(2).map(|s| s.as_str()).unwrap_or("Personal Research Vault");
                    let server = args
                        .windows(2)
                        .find(|w| w[0] == "--server")
                        .map(|w| w[1].as_str())
                        .unwrap_or(scientifica_core::sync::DEFAULT_SYNC_SERVER);
                    match scientifica_core::sync::create_sync_vault(&store, name, server) {
                        Ok(cfg) => {
                            let uri = scientifica_core::sync::build_pairing_uri(
                                &cfg.vault_id,
                                &cfg.sync_secret,
                                &cfg.server_url,
                            );
                            println!("Created Scientifica Cross-Device Sync Vault: {}", cfg.vault_name);
                            println!("  Vault ID    : {}", cfg.vault_id);
                            println!("  Pairing URI : {}", uri);
                            if let Ok(out) = scientifica_core::sync::sync_store_now(&store, &now_iso) {
                                println!(
                                    "  Initial Push: rev {} ({} papers, {} lab notes, {} device(s))",
                                    out.revision, out.publications_synced, out.lab_entries_synced, out.device_count
                                );
                            }
                        }
                        Err(e) => {
                            eprintln!("Sync init failed: {}", e);
                            process::exit(1);
                        }
                    }
                }
                "connect" if args.len() >= 3 => {
                    match scientifica_core::sync::connect_sync_vault_from_pairing(&store, &args[2]) {
                        Ok(cfg) => {
                            println!("Connected to sync vault {} ({}). Pulling & merging...", cfg.vault_id, cfg.server_url);
                            match scientifica_core::sync::sync_store_now(&store, &now_iso) {
                                Ok(out) => {
                                    println!(
                                        "Synced '{}' -> rev {} ({} papers, {} lab notes, {} device(s))",
                                        out.vault_name, out.revision, out.publications_synced, out.lab_entries_synced, out.device_count
                                    );
                                }
                                Err(e) => {
                                    eprintln!("Initial sync failed: {}", e);
                                    process::exit(1);
                                }
                            }
                        }
                        Err(e) => {
                            eprintln!("Sync connect failed: {}", e);
                            process::exit(1);
                        }
                    }
                }
                "now" | "push" | "pull" => {
                    match scientifica_core::sync::sync_store_now(&store, &now_iso) {
                        Ok(out) => {
                            if args.iter().any(|a| a == "--json") {
                                println!("{}", serde_json::to_string_pretty(&out).unwrap_or_else(|_| "{}".into()));
                            } else {
                                println!(
                                    "Synced '{}' -> rev {} ({} papers, {} lab notes, {} device(s)) at {}",
                                    out.vault_name, out.revision, out.publications_synced, out.lab_entries_synced, out.device_count, out.updated_at
                                );
                            }
                        }
                        Err(e) => {
                            eprintln!("Sync failed: {}", e);
                            process::exit(1);
                        }
                    }
                }
                "status" => {
                    match scientifica_core::sync::load_sync_config(&store) {
                        Some(cfg) => {
                            let uri = scientifica_core::sync::build_pairing_uri(
                                &cfg.vault_id,
                                &cfg.sync_secret,
                                &cfg.server_url,
                            );
                            if args.iter().any(|a| a == "--json") {
                                println!("{}", serde_json::to_string_pretty(&cfg).unwrap_or_else(|_| "{}".into()));
                            } else {
                                println!("Sync Vault  : {} ({})", cfg.vault_name, cfg.vault_id);
                                println!("Server      : {}", cfg.server_url);
                                println!("Revision    : {}", cfg.last_revision);
                                println!("Last Synced : {}", cfg.last_synced_at.as_deref().unwrap_or("Never"));
                                println!("Devices     : {}", cfg.devices.len());
                                println!("Pairing URI : {}", uri);
                            }
                        }
                        None => {
                            println!("Cross-Device Sync is not configured. Run `scientifica sync init` or `scientifica sync connect <URI>`.");
                        }
                    }
                }
                "disconnect" => {
                    let _ = scientifica_core::sync::clear_sync_config(&store);
                    println!("Disconnected from Cross-Device Sync vault. Local SQLite library remains intact.");
                }
                _ => {
                    eprintln!("Usage: scientifica sync <init [NAME] | connect <URI_OR_KEY> | now | status | disconnect>");
                    process::exit(1);
                }
            }
        }
        "sha256" if args.len() >= 2 => {
            let bytes = fs::read(&args[1]).unwrap_or_else(|e| { eprintln!("Read error: {}", e); process::exit(1); });
            println!("{}  {}", sha256_hex(&bytes), args[1]);
        }
        _ => {
            print_usage();
            process::exit(1);
        }
    }
}
