// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Thin CLI library façade re-exporting scientifica-core.

pub use scientifica_core::biostats::{
    benjamini_hochberg_fdr, clinical_2x2, dersimonian_laird, descriptive_stats,
    render_ascii_forest_plot, welch_t_test, MetaResult, MetaStudy, WelchResult,
};
pub use scientifica_core::chemistry::{
    dilution_v1, formula_molar_mass, henderson_hasselbalch, lookup_buffer, lookup_element,
    rcf_to_rpm, rpm_to_rcf,
};
pub use scientifica_core::citations::{
    audit_bibtex, export_bibtex, export_ris, extract_repro_artifacts, find_duplicates,
    format_citation, CitationStyle, Publication,
};
pub use scientifica_core::genomics::{
    dna_summary, lookup_enzyme, needleman_wunsch, qpcr_ddct_fold_change, translate_codon,
};
pub use scientifica_core::integrity::{
    cohens_kappa, export_rebuttal_latex, grim_test, inspect_research_pack, render_prisma_svg,
    sha256_hex, LabEntry, PrismaDecision, ScreeningRecord,
};
pub use scientifica_core::omni::{evaluate_omni_query, OmniAnswer, OMNI_STARTER_COMMANDS};
pub use scientifica_core::physics::{convert_units, lookup_constant};
pub use scientifica_core::storage::ScientificaStore;
