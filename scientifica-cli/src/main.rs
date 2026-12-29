// Copyright (c) 2026 Aulenor LLC. All rights reserved.

use scientifica_cli::{
    audit_bibtex, convert_units, dersimonian_laird, dna_summary, formula_molar_mass, grim_test,
    inspect_research_pack, render_ascii_forest_plot, sha256_hex, welch_t_test, MetaStudy,
};
use std::env;
use std::fs;
use std::path::Path;
use std::process;

fn print_usage() {
    println!(
        "Scientifica CLI 2.0.0 — Clean-Room Scientific Workbench for Linux, Windows & macOS\n\
         \n\
         USAGE:\n\
           scientifica chem mw <FORMULA>            Molar mass (supports parentheses & hydrates)\n\
           scientifica units <VAL> <FROM> <TO>      Convert units (C/K/F, nm/eV, eV/kJ/mol, atm/Torr)\n\
           scientifica dna <SEQUENCE>               GC%, salt-adjusted Tm & reverse complement\n\
           scientifica grim <MEAN> <N> [DECIMALS]   Peer-review GRIM mean granularity test\n\
           scientifica stats welch <A_CSV> <B_CSV>  Welch's t-test, Cohen's d & Hedges' g\n\
           scientifica stats meta <L:ES:SE,...>     DerSimonian-Laird meta-analysis + ASCII Forest Plot\n\
           scientifica bib check <FILE.bib>         Audit BibTeX citekeys & brace balance\n\
           scientifica pack inspect <PACK_DIR>      Verify a .scientifica-pack research folder\n\
           scientifica sha256 <FILE>                Compute SHA-256 provenance digest"
    );
}

fn parse_csv(raw: &str) -> Vec<f64> {
    raw.split(',').filter_map(|s| s.trim().parse::<f64>().ok()).collect()
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.is_empty() || args[0] == "-h" || args[0] == "--help" {
        print_usage();
        return;
    }

    match args[0].as_str() {
        "chem" if args.get(1).map(String::as_str) == Some("mw") => {
            let f = args.get(2).map(String::as_str).unwrap_or("");
            match formula_molar_mass(f) {
                Some((mass, counts)) => println!("{} = {:.4} g/mol ({:?})", f, mass, counts),
                None => { eprintln!("Could not parse chemical formula '{}'", f); process::exit(1); }
            }
        }
        "units" if args.len() >= 4 => {
            let v: f64 = args[1].parse().unwrap_or_else(|_| { eprintln!("Invalid number"); process::exit(1); });
            match convert_units(v, &args[2], &args[3]) {
                Some(res) => println!("{} {} = {:.6} {}", v, args[2], res, args[3]),
                None => { eprintln!("Unsupported conversion: {} -> {}", args[2], args[3]); process::exit(1); }
            }
        }
        "dna" if args.len() >= 2 => {
            match dna_summary(&args[1]) {
                Some((len, gc, rev, tm)) => println!("{} bp | GC {:.1}% | Salt Tm {:.1} C | RevComp: {}", len, gc, tm, rev),
                None => { eprintln!("No valid DNA bases."); process::exit(1); }
            }
        }
        "grim" if args.len() >= 3 => {
            let m: f64 = args[1].parse().unwrap_or(0.0);
            let n: usize = args[2].parse().unwrap_or(0);
            let d: u32 = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(2);
            let (ok, nearest) = grim_test(m, n, d);
            println!("GRIM {} (reported={:.2}, n={}, nearest={:.2})", if ok { "PASS" } else { "FAIL" }, m, n, nearest);
        }
        "stats" if args.get(1).map(String::as_str) == Some("welch") && args.len() >= 4 => {
            let a = parse_csv(&args[2]);
            let b = parse_csv(&args[3]);
            match welch_t_test(&a, &b) {
                Some(r) => println!("Welch t = {:.4} (df = {:.2}) | Cohen's d = {:.3} | Hedges' g = {:.3} | Mean A = {:.3}, B = {:.3}", r.t, r.df, r.cohens_d, r.hedges_g, r.mean_a, r.mean_b),
                None => { eprintln!("Need >= 2 numbers per group."); process::exit(1); }
            }
        }
        "stats" if args.get(1).map(String::as_str) == Some("meta") && args.len() >= 3 => {
            let studies: Vec<MetaStudy> = args[2].split(',').filter_map(|item| {
                let p: Vec<&str> = item.split(':').collect();
                if p.len() == 3 {
                    Some(MetaStudy { label: p[0].to_string(), effect: p[1].parse().ok()?, se: p[2].parse().ok()? })
                } else { None }
            }).collect();
            match dersimonian_laird(&studies) {
                Some(res) => print!("{}", render_ascii_forest_plot(&studies, &res)),
                None => { eprintln!("Provide >= 2 studies as Label:Effect:SE,..."); process::exit(1); }
            }
        }
        "bib" if args.get(1).map(String::as_str) == Some("check") && args.len() >= 3 => {
            let content = fs::read_to_string(&args[2]).unwrap_or_else(|e| { eprintln!("Read error: {}", e); process::exit(1); });
            let issues = audit_bibtex(&content);
            if issues.is_empty() { println!("BibTeX OK: zero duplicate citekeys or brace mismatches."); }
            else { for i in issues { println!("[ISSUE] {}", i); } process::exit(2); }
        }
        "pack" if args.get(1).map(String::as_str) == Some("inspect") && args.len() >= 3 => {
            match inspect_research_pack(Path::new(&args[2])) {
                Ok(msg) => println!("{}", msg),
                Err(e) => { eprintln!("{}", e); process::exit(1); }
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
