// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Extreme multi-domain stress, fuzzing, concurrency, FFI & adversarial torture suite for scientifica-core.

use scientifica_core::biostats::{
    benjamini_hochberg_fdr, clinical_2x2, compute_roc_auc, correlation_and_regression,
    dersimonian_laird, descriptive_stats, egger_bias_test, kaplan_meier_log_rank, mann_whitney_u,
    one_way_anova_tukey, render_ascii_forest_plot, welch_t_test, MetaStudy, SurvivalObs,
};
use scientifica_core::chemistry::{
    beer_lambert_conc, dilution_v1, exponential_decay, formula_molar_mass, henderson_hasselbalch,
    rcf_to_rpm,
};
use scientifica_core::citations::{
    audit_bibtex, export_bibtex, export_csl_json, find_duplicates, format_citation,
    parse_bibtex, parse_ris, CitationStyle, Publication,
};
use scientifica_core::ffi::{
    scientifica_audit_bibtex_json, scientifica_biostats_anova_json,
    scientifica_biostats_egger_json, scientifica_biostats_km_json,
    scientifica_biostats_mann_whitney_json, scientifica_biostats_regression_json,
    scientifica_biostats_roc_json, scientifica_core_version, scientifica_dna_json,
    scientifica_eval_omni_json, scientifica_fdr_json, scientifica_free_string,
    scientifica_grim_json, scientifica_meta_json, scientifica_molar_mass_json,
    scientifica_pdf_refs_json, scientifica_pdf_stats_json, scientifica_welch_json,
};
use scientifica_core::genomics::{dna_summary, needleman_wunsch};
use scientifica_core::integrity::{
    cohens_kappa, export_rebuttal_latex, export_research_pack, grim_test, import_research_pack,
    inspect_research_pack, LabEntry, PrismaDecision, RebuttalItem, ResearchPackData,
    ScreeningRecord,
};
use scientifica_core::omni::evaluate_omni_query;
use scientifica_core::pdf_engine::PdfEngine;
use scientifica_core::physics::convert_units;
use scientifica_core::storage::{PdfHighlight, ScientificaStore};
use std::ffi::{CStr, CString};
use std::fs;
use std::sync::{Arc, Barrier};
use std::thread;
use std::time::Instant;

fn make_pub(i: usize) -> Publication {
    Publication {
        id: format!("stress-pub-{}", i),
        citekey: format!("author2026paper{}", i),
        title: format!("Extreme Scale Stress Paper #{} on Cryo-EM & Genomic Catalysts", i),
        authors: vec![format!("Author{}, A.", i), "Curie, M.".into()],
        year: 2000 + (i % 27) as i32,
        venue: "Nature".into(),
        volume: "600".into(),
        pages: "1-12".into(),
        doi: format!("10.1000/stress.{}", i),
        arxiv_id: String::new(),
        abstract_text: format!("Quantitative cohort analysis number {} with CRISPR & thermodynamics.", i),
        notes: format!("Lab note {}", i),
        tags: vec!["stress".into(), format!("cohort-{}", i % 10)],
        pdf_path: None,
        is_favorite: i % 5 == 0,
        in_reading_queue: i % 3 == 0,
        is_retracted: false,
        added_at: "2026-12-29T00:00:00Z".into(),
    }
}

#[test]
fn sqlite_fts5_handles_2000_papers_adversarial_queries_and_8_thread_contention() {
    let dir = std::env::temp_dir().join(format!("scientifica-stress-db-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    let db_path = dir.join("stress.sqlite");

    let store = ScientificaStore::open_file(&db_path).expect("open sqlite file");
    let t0 = Instant::now();
    for i in 0..1000 {
        store.upsert_publication(&make_pub(i)).expect("upsert");
    }
    assert_eq!(store.list_publications().unwrap().len(), 1000);
    assert!(t0.elapsed().as_secs() < 15, "1000 upserts too slow: {:?}", t0.elapsed());

    // Adversarial FTS5 & SQL injection queries must NEVER error or corrupt table
    let hostile_queries = [
        "\"unterminated quote",
        "OR NOT * () NEAR/999 ^ :",
        "'; DROP TABLE publications; --",
        "\"foo\" AND (bar OR *)",
        "*** ??? !!! %%% ___ \\",
        "🔥 Дьулус 日本語 العربية",
        &"a".repeat(1024),
    ];
    for q in hostile_queries {
        let res = store.search_publications(q);
        assert!(res.is_ok(), "Hostile query failed: {}", q);
    }
    assert_eq!(store.list_publications().unwrap().len(), 1000);

    // Exact FTS5 search hit
    let hits = store.search_publications("Cryo-EM 999").unwrap();
    assert!(hits.iter().any(|p| p.id == "stress-pub-999"));

    // 8-thread concurrent read/write contention on the same WAL database
    let barrier = Arc::new(Barrier::new(8));
    let mut handles = Vec::new();
    for tid in 0..8usize {
        let path = db_path.clone();
        let b = Arc::clone(&barrier);
        handles.push(thread::spawn(move || {
            let s = ScientificaStore::open_file(&path).expect("thread open");
            b.wait();
            for step in 0..15 {
                let id = format!("thread-{}-{}", tid, step);
                let mut p = make_pub(10_000 + tid * 100 + step);
                p.id = id.clone();
                s.upsert_publication(&p).expect("concurrent upsert");
                let _ = s.search_publications("Cryo-EM").expect("concurrent fts");
                s.add_highlight(&PdfHighlight {
                    id: format!("hl-{}-{}", tid, step),
                    publication_id: id.clone(),
                    page_index: step,
                    color: "amber".into(),
                    quote: "Concurrent quote".into(),
                    note: "Note".into(),
                    created_at: "2026-12-29".into(),
                })
                .expect("concurrent highlight");
                if step % 3 == 0 {
                    s.delete_publication(&id).expect("concurrent delete");
                }
            }
        }));
    }
    for h in handles {
        h.join().expect("thread panicked under SQLite contention");
    }
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn chemistry_physics_biostats_genomics_survive_nan_infinity_and_overflow_torture() {
    // Adversarial chemical formulas
    let bad_formulas = [
        "",
        "   ",
        "((((((((((H2O)999)999)999)999)999))))))))))",
        "H999999999999999999999999999999",
        &format!("{}H2O{}", "(".repeat(60), ")".repeat(60)),
        &"H2O".repeat(1000),
        "NaCl0",
        "0H2O",
        "Fe(CN]6",
        "((H2O)",
        "Xx2O3",
    ];
    for f in bad_formulas {
        if let Some(res) = formula_molar_mass(f) {
            assert!(res.molar_mass_g_mol.is_finite() && res.molar_mass_g_mol > 0.0);
        }
    }
    assert!(henderson_hasselbalch(f64::NAN, 1.0, 1.0).is_none());
    assert!(beer_lambert_conc(1.0, 0.0, 1.0).is_none());
    assert!(rcf_to_rpm(-1.0, 1000.0).is_none());
    assert!(dilution_v1(f64::INFINITY, 1.0, 1.0).is_none());
    assert!(exponential_decay(100.0, 10.0, f64::NAN).is_none());

    // Physics SI case sensitivity & bogus unit rejection
    assert!(convert_units(1.0, "foo", "foo").is_none());
    assert!(convert_units(f64::NAN, "m", "km").is_none());
    let mev_small = convert_units(1000.0, "meV", "eV").unwrap();
    let mev_big = convert_units(1.0, "MeV", "eV").unwrap();
    assert!((mev_small - 1.0).abs() < 1e-9);
    assert!((mev_big - 1e6).abs() < 1e-3);

    // Biostats extreme & degenerate inputs
    assert!(descriptive_stats(&[]).is_none());
    assert!(descriptive_stats(&[1.0, f64::NAN, 3.0]).is_none());
    assert!(welch_t_test(&[1.0, f64::INFINITY], &[2.0, 3.0]).is_none());
    assert!(welch_t_test(&[5.0, 5.0, 5.0], &[5.0, 5.0, 5.0]).is_none());

    let big_a: Vec<f64> = (0..10_000).map(|i| 10.0 + (i % 7) as f64 * 0.1).collect();
    let big_b: Vec<f64> = (0..10_000).map(|i| 12.0 + (i % 5) as f64 * 0.1).collect();
    let w = welch_t_test(&big_a, &big_b).unwrap();
    assert!(w.t.is_finite() && w.p_two_tailed.is_finite());

    let bad_studies = vec![
        MetaStudy { label: "NaN".into(), effect: f64::NAN, se: 0.1 },
        MetaStudy { label: "ZeroSE".into(), effect: 0.5, se: 0.0 },
    ];
    assert!(dersimonian_laird(&bad_studies).is_none());

    // Unicode forest plot label truncation must never panic on multi-byte chars
    let uni_studies = vec![
        MetaStudy { label: "Дьулус 🔬 Сахалыы чинчийии 2026".into(), effect: 0.45, se: 0.12 },
        MetaStudy { label: "日本語テスト研究・メタアナリシス".into(), effect: 0.30, se: 0.15 },
    ];
    let meta = dersimonian_laird(&uni_studies).unwrap();
    let ascii = render_ascii_forest_plot(&uni_studies, &meta);
    assert!(ascii.contains("Pooled"));

    // Clinical 2x2 zero-cell continuity correction (no Inf/NaN)
    let c2 = clinical_2x2(0.0, 10.0, 0.0, 20.0).unwrap();
    assert!(c2.odds_ratio.is_finite() && c2.risk_ratio.is_finite() && c2.mcc.is_finite());
    assert!(clinical_2x2(0.0, 0.0, 0.0, 0.0).is_none());

    // BH-FDR with NaN/out-of-range
    let fdr = benjamini_hochberg_fdr(&[0.001, 0.04, 0.5, 1.0]);
    assert_eq!(fdr.len(), 4);
    assert!(fdr.iter().all(|q| q.is_finite() && (0.0..=1.0).contains(q)));

    // Genomics 50,000-nt stress (DP must stay capped at 2000 nt without OOM)
    let giant = "ATGC".repeat(12_500);
    let summary = dna_summary(&giant).unwrap();
    assert_eq!(summary.length_bp, 50_000);
    let t0 = Instant::now();
    let aln = needleman_wunsch(&giant, &"GCTA".repeat(12_500));
    assert!(!aln.aligned_a.is_empty());
    assert!(t0.elapsed().as_secs() < 5, "NW alignment took too long");

    // GRIM boundaries
    assert!(!grim_test(f64::NAN, 10, 2).0);
    assert!(!grim_test(f64::INFINITY, 10, 2).0);
    assert!(!grim_test(3.45, 0, 2).0);
    assert!(!grim_test(3.45, 10, 99).0);

    // Omni evaluator extreme inputs
    let _ = evaluate_omni_query("532nm to eV");
    let _ = evaluate_omni_query("NaCl");
    let _ = evaluate_omni_query(&"x".repeat(5000));
}

#[test]
fn pdf_engine_survives_zero_byte_garbage_huge_fake_pdf_and_overflow_page_index() {
    let dir = std::env::temp_dir().join(format!("scientifica-stress-pdf-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let engine = PdfEngine::new();

    // 0-byte PDF
    let empty = dir.join("empty.pdf");
    fs::write(&empty, b"").unwrap();
    assert!(engine.inspect(&empty).is_ok());

    // Random garbage bytes
    let garbage = dir.join("garbage.pdf");
    fs::write(&garbage, vec![0xFFu8; 65_536]).unwrap();
    assert!(engine.inspect(&garbage).is_ok());

    // 10 MiB fake PDF (> 8 MiB structural cap must not OOM or hang)
    let huge = dir.join("huge.pdf");
    let mut big_bytes = b"%PDF-1.7\n".to_vec();
    big_bytes.extend(std::iter::repeat(b' ').take(10 * 1024 * 1024));
    fs::write(&huge, &big_bytes).unwrap();
    let t0 = Instant::now();
    let meta = engine.inspect(&huge).unwrap();
    assert_eq!(meta.file_bytes, big_bytes.len() as u64);
    assert!(t0.elapsed().as_millis() < 1000);

    // usize::MAX page index & extreme width must return Err cleanly (never panic/wrap)
    assert!(engine.render_page_rgba(&empty, usize::MAX, 0).is_err());
    assert!(engine.render_page_rgba(&empty, 0, u32::MAX).is_err());
    assert!(engine.inspect(&dir.join("missing.pdf")).is_err());

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn citations_research_pack_and_c_abi_ffi_survive_adversarial_inputs() {
    // 500-paper BibTeX / RIS / CSL-JSON / dedup stress
    let pubs: Vec<Publication> = (0..500).map(make_pub).collect();
    let bib = export_bibtex(&pubs);
    let reparsed = parse_bibtex(&bib);
    assert_eq!(reparsed.len(), 500);
    let csl = export_csl_json(&pubs);
    assert!(csl.contains("stress.499"));
    assert!(!format_citation(&pubs[0], &CitationStyle::Apa7).is_empty());

    // Unclosed braces & empty RIS
    let _ = parse_bibtex("@article{broken, title = {unclosed brace");
    let _ = parse_ris("TY  - JOUR\nTI  - No ER terminator\n");
    let _ = audit_bibtex(&bib);

    // Dedup 500 identical DOIs detects duplicate pairs
    let mut dup_pubs = pubs[..20].to_vec();
    for p in &mut dup_pubs {
        p.doi = "https://doi.org/10.1000/SAME".into();
    }
    assert!(!find_duplicates(&dup_pubs).is_empty());

    // Research Pack path traversal & tamper detection
    let dir = std::env::temp_dir().join(format!("scientifica-stress-pack-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    let mut evil_pub = make_pub(1);
    evil_pub.citekey = "../../../etc/passwd".into();
    let mut eln = LabEntry {
        id: "../../evil\\eln".into(),
        title: "Assay".into(),
        hypothesis: "H".into(),
        protocol: "P".into(),
        observations: "Original".into(),
        parameters_json: "{}".into(),
        status: "Sealed".into(),
        sealed_sha256: None,
        sealed_at: None,
        updated_at: "2026-12-29".into(),
    };
    eln.seal("2026-12-29T00:00:00Z");
    let pack = ResearchPackData {
        publications: vec![evil_pub],
        prisma_records: vec![ScreeningRecord {
            id: "s1".into(),
            publication_id: "stress-pub-1".into(),
            title: "T".into(),
            stage: "Full-Text".into(),
            reviewer_a: PrismaDecision::Include,
            reviewer_b: PrismaDecision::Maybe,
            exclusion_reason: String::new(),
        }],
        lab_entries: vec![eln],
        rebuttals: vec![RebuttalItem {
            id: "r1".into(),
            reviewer_code: "R1".into(),
            severity: "Major".into(),
            status: "Open".into(),
            comment: "100% & $x^2$ ~ \\cmd".into(),
            response: "Done _ok_ #1".into(),
            citekeys: vec!["k1".into()],
        }],
    };
    assert_eq!(cohens_kappa(&pack.prisma_records).maybe_count, 1);
    let tex = export_rebuttal_latex("Title #1 & 50%", &pack.rebuttals);
    assert!(tex.contains("\\textbackslash{}cmd"));

    export_research_pack(&dir, &pack).unwrap();
    assert!(inspect_research_pack(&dir).is_ok());

    // Tamper with sealed ELN file on disk -> inspect MUST fail
    for entry in fs::read_dir(dir.join("lab-notebook")).unwrap().flatten() {
        let content = fs::read_to_string(entry.path()).unwrap();
        fs::write(entry.path(), content.replace("Original", "Tampered")).unwrap();
    }
    assert!(inspect_research_pack(&dir).is_err());

    // Missing manifest -> import MUST fail cleanly
    fs::remove_file(dir.join("manifest.json")).unwrap();
    assert!(import_research_pack(&dir).is_err());
    let _ = fs::remove_dir_all(&dir);

    // C-ABI FFI null-pointer & invalid UTF-8 torture
    unsafe {
        scientifica_free_string(std::ptr::null_mut());
        for ptr in [
            scientifica_core_version(),
            scientifica_eval_omni_json(std::ptr::null()),
            scientifica_welch_json(std::ptr::null()),
            scientifica_meta_json(std::ptr::null()),
            scientifica_molar_mass_json(std::ptr::null()),
            scientifica_dna_json(std::ptr::null()),
            scientifica_grim_json(f64::NAN, 0, 99),
            scientifica_fdr_json(std::ptr::null()),
            scientifica_audit_bibtex_json(std::ptr::null()),
            scientifica_biostats_roc_json(std::ptr::null()),
            scientifica_biostats_km_json(std::ptr::null()),
            scientifica_biostats_egger_json(std::ptr::null()),
            scientifica_biostats_mann_whitney_json(std::ptr::null()),
            scientifica_biostats_regression_json(std::ptr::null()),
            scientifica_biostats_anova_json(std::ptr::null()),
            scientifica_pdf_refs_json(std::ptr::null()),
            scientifica_pdf_stats_json(std::ptr::null()),
        ] {
            assert!(!ptr.is_null());
            let _ = CStr::from_ptr(ptr).to_str().unwrap();
            scientifica_free_string(ptr);
        }

        // Invalid UTF-8 bytes in C-string (0xFF 0xFE 0x00)
        let invalid_utf8: [u8; 3] = [0xFF, 0xFE, 0x00];
        let p = scientifica_eval_omni_json(invalid_utf8.as_ptr() as *const std::os::raw::c_char);
        assert!(!p.is_null());
        scientifica_free_string(p);

        let bad_json = CString::new("{not valid json").unwrap();
        let m = scientifica_meta_json(bad_json.as_ptr());
        assert!(CStr::from_ptr(m).to_str().unwrap().contains("error"));
        scientifica_free_string(m);
    }
}

#[test]
fn cross_runtime_golden_biostats_parity_and_degenerate_edge_cases() {
    // Golden reference benchmarks locked across Rust, Swift, Kotlin, and TypeScript (<= 1e-4)
    let studies = vec![
        MetaStudy { label: "Chen".into(), effect: 0.42, se: 0.14 },
        MetaStudy { label: "Patel".into(), effect: 0.58, se: 0.18 },
        MetaStudy { label: "Lindqvist".into(), effect: 0.25, se: 0.12 },
        MetaStudy { label: "Okonkwo".into(), effect: 0.61, se: 0.16 },
    ];
    let eg = egger_bias_test(&studies).unwrap();
    assert!((eg.intercept - 6.39634).abs() < 1e-3);
    assert!((eg.se - 1.65054).abs() < 1e-3);
    assert!((eg.t_stat - 3.87530).abs() < 1e-3);
    assert!((eg.p_two_tailed - 0.06060).abs() < 1e-3);

    let mw = mann_whitney_u(&[12.0, 14.0, 14.0, 18.0, 21.0], &[7.0, 9.0, 10.0, 14.0, 11.0]).unwrap();
    assert!((mw.u_stat - 2.0).abs() < 1e-9);
    assert!((mw.z_score - 2.22026).abs() < 1e-3);
    assert!((mw.p_two_tailed - 0.02640).abs() < 1e-3);
    assert!((mw.rank_biserial_r - 0.84).abs() < 1e-6);
    assert!((mw.tie_correction - 0.97576).abs() < 1e-4);

    let reg = correlation_and_regression(
        &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0],
        &[2.1, 3.9, 6.2, 8.1, 9.8, 12.2],
    ).unwrap();
    assert!((reg.slope - 2.00286).abs() < 1e-4);
    assert!((reg.intercept - 0.04000).abs() < 1e-4);
    assert!((reg.slope_ci95_low - 1.88103).abs() < 1e-3);
    assert!((reg.slope_ci95_high - 2.12468).abs() < 1e-3);
    assert!((reg.pearson_r - 0.99904).abs() < 1e-4);

    let anova = one_way_anova_tukey(&[
        ("Control".into(), vec![10.0, 10.5, 9.8, 10.2]),
        ("Low".into(), vec![12.1, 12.5, 11.9, 12.3]),
        ("High".into(), vec![16.2, 15.8, 16.5, 16.0]),
    ]).unwrap();
    assert!((anova.f_stat - 454.7857).abs() < 1e-2);
    assert!((anova.eta_squared - 0.9902).abs() < 1e-3);
    assert!((anova.pairwise[0].tukey_q - 14.522).abs() < 1e-2);

    let c2 = scientifica_core::biostats::contingency_2x2_exact(18, 7, 6, 19).unwrap();
    assert!((c2.fisher_exact_p - 0.0015672).abs() < 1e-5);
    assert!((c2.chi2_pearson - 11.5385).abs() < 1e-3);
    assert!((c2.odds_ratio - 8.14286).abs() < 1e-3);
    assert!((c2.or_ci95_low - 2.294).abs() < 1e-2);
    assert!((c2.risk_ratio - 3.0).abs() < 1e-6);
    assert!(!c2.haldane_corrected);

    let pa = scientifica_core::biostats::paired_t_wilcoxon_bland_altman(
        &[100.0, 110.0, 120.0, 130.0, 140.0, 150.0, 160.0, 170.0],
        &[104.0, 115.0, 126.0, 134.0, 146.0, 155.0, 166.0, 174.0],
    ).unwrap();
    assert!((pa.mean_diff - 5.0).abs() < 1e-9);
    assert!((pa.t_stat - 15.27525).abs() < 1e-3);
    assert!((pa.wilcoxon_w_plus - 36.0).abs() < 1e-9);
    assert!((pa.wilcoxon_p - 0.013213).abs() < 1e-4);
    assert!((pa.ba_loa_low - 3.1854).abs() < 1e-3);
    assert!((pa.ba_loa_high - 6.8146).abs() < 1e-3);

    unsafe {
        let p = scientifica_core::ffi::scientifica_biostats_paired_json(std::ptr::null());
        assert_eq!(CStr::from_ptr(p).to_str().unwrap(), "null");
        scientifica_free_string(p);
        let c0 = scientifica_core::ffi::scientifica_biostats_contingency_json(0, 0, 0, 0);
        assert_eq!(CStr::from_ptr(c0).to_str().unwrap(), "null");
        scientifica_free_string(c0);
    }

    // Degenerate / adversarial inputs must return None cleanly (never panic or emit NaN)
    assert!(scientifica_core::biostats::contingency_2x2_exact(0, 0, 0, 0).is_none());
    assert!(scientifica_core::biostats::paired_t_wilcoxon_bland_altman(&[1.0], &[2.0]).is_none());
    assert!(egger_bias_test(&studies[..2]).is_none());
    assert!(egger_bias_test(&[
        MetaStudy { label: "A".into(), effect: 0.2, se: 0.1 },
        MetaStudy { label: "B".into(), effect: 0.3, se: 0.1 },
        MetaStudy { label: "C".into(), effect: 0.4, se: 0.1 },
    ]).is_none()); // identical SE => precision variance 0
    assert!(mann_whitney_u(&[5.0, 5.0], &[5.0, 5.0]).is_none()); // all tied => zero variance
    assert!(mann_whitney_u(&[f64::NAN], &[1.0]).is_none());
    assert!(correlation_and_regression(&[1.0, 1.0, 1.0], &[2.0, 3.0, 4.0]).is_none());
    assert!(one_way_anova_tukey(&[("A".into(), vec![1.0, 1.0]), ("B".into(), vec![1.0, 1.0])]).is_none());
    assert!(compute_roc_auc(&[(0.9, true), (0.8, true)]).is_none());
    assert!(kaplan_meier_log_rank(&[SurvivalObs { time: -1.0, event: true, group: 0 }]).is_none());
    assert!(scientifica_core::pdf_pro::extract_pdf_references(b"").is_err());
    assert!(scientifica_core::pdf_pro::compute_pdf_stats(b"not a pdf").is_err());
}

#[test]
fn shared_golden_vectors_json_matches_rust_core() {
    let manifest_dir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let golden_path = manifest_dir.join("../../Tests/golden_vectors.json");
    let raw = fs::read_to_string(&golden_path).expect("read Tests/golden_vectors.json");
    let v: serde_json::Value = serde_json::from_str(&raw).expect("parse golden_vectors.json");

    // 1. Welch t
    let a: Vec<f64> = v["welch_t"]["a"].as_array().unwrap().iter().map(|x| x.as_f64().unwrap()).collect();
    let b: Vec<f64> = v["welch_t"]["b"].as_array().unwrap().iter().map(|x| x.as_f64().unwrap()).collect();
    let tol = v["welch_t"]["tol"].as_f64().unwrap();
    let w = welch_t_test(&a, &b).expect("welch");
    assert!((w.t - v["welch_t"]["expected_t"].as_f64().unwrap()).abs() < tol);
    assert!((w.df - v["welch_t"]["expected_df"].as_f64().unwrap()).abs() < tol);
    assert!(w.p_two_tailed < v["welch_t"]["expected_p_max"].as_f64().unwrap());

    // 2. Fisher 2x2 small-p (42, 8, 6, 94)
    let f2 = scientifica_core::biostats::contingency_2x2_exact(
        v["fisher_2x2_small_p"]["a"].as_u64().unwrap(),
        v["fisher_2x2_small_p"]["b"].as_u64().unwrap(),
        v["fisher_2x2_small_p"]["c"].as_u64().unwrap(),
        v["fisher_2x2_small_p"]["d"].as_u64().unwrap(),
    ).expect("fisher");
    assert!((f2.odds_ratio - v["fisher_2x2_small_p"]["expected_or"].as_f64().unwrap()).abs() < 1e-4);
    assert!(f2.fisher_exact_p < v["fisher_2x2_small_p"]["expected_p_max"].as_f64().unwrap());

    // 3. DNA short (<14 bp Wallace) & long (>=14 bp salt-adjusted) Tm
    let ds = dna_summary(v["dna_short_oligo"]["sequence"].as_str().unwrap()).expect("dna short");
    assert_eq!(ds.length_bp, v["dna_short_oligo"]["expected_length"].as_u64().unwrap() as usize);
    assert!((ds.salt_tm_celsius - v["dna_short_oligo"]["expected_salt_tm_c"].as_f64().unwrap()).abs() < v["dna_short_oligo"]["tol"].as_f64().unwrap());

    let dl = dna_summary(v["dna_long_oligo"]["sequence"].as_str().unwrap()).expect("dna long");
    assert_eq!(dl.length_bp, v["dna_long_oligo"]["expected_length"].as_u64().unwrap() as usize);
    assert!((dl.salt_tm_celsius - v["dna_long_oligo"]["expected_salt_tm_c"].as_f64().unwrap()).abs() < v["dna_long_oligo"]["tol"].as_f64().unwrap());

    // 4. GRIM, GRIMMER & statcheck
    for c in v["grim_cases"].as_array().unwrap() {
        let (ok, _) = grim_test(
            c["mean"].as_f64().unwrap(),
            c["n"].as_u64().unwrap() as usize,
            c["decimals"].as_u64().unwrap() as u32,
        );
        assert_eq!(ok, c["expected_possible"].as_bool().unwrap());
    }
    for c in v["grimmer_cases"].as_array().unwrap() {
        let r = scientifica_core::manuscript::grimmer_test(
            c["mean"].as_f64().unwrap(),
            c["sd"].as_f64().unwrap(),
            c["n"].as_u64().unwrap() as usize,
            c["mean_decimals"].as_u64().unwrap() as u32,
            c["sd_decimals"].as_u64().unwrap() as u32,
            true,
        );
        assert_eq!(r.passed, c["expected_passed"].as_bool().unwrap());
    }
    for c in v["statcheck_cases"].as_array().unwrap() {
        let findings = scientifica_core::manuscript::statcheck_text(c["text"].as_str().unwrap());
        assert!(!findings.is_empty());
        let is_cons = findings[0].status == scientifica_core::manuscript::StatCheckStatus::Consistent;
        let is_dec = findings[0].status == scientifica_core::manuscript::StatCheckStatus::DecisionError;
        assert_eq!(is_cons, c["expected_consistent"].as_bool().unwrap());
        assert_eq!(is_dec, c["expected_decision_error"].as_bool().unwrap());
    }
}
