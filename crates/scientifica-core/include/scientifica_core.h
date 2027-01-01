/* Copyright (c) 2026 Aulenor LLC. All rights reserved. */
/* Clean-room C-ABI header for scientifica-core (Swift XCFramework, Kotlin JNI, Python ctypes). */

#ifndef SCIENTIFICA_CORE_H
#define SCIENTIFICA_CORE_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

void scientifica_free_string(char *ptr);
char *scientifica_core_version(void);
char *scientifica_eval_omni_json(const char *query_utf8);
char *scientifica_welch_json(const char *payload_utf8);
char *scientifica_meta_json(const char *studies_json);
char *scientifica_molar_mass_json(const char *formula_utf8);
char *scientifica_dna_json(const char *seq_utf8);
char *scientifica_grim_json(double mean, size_t n, uint32_t decimals);
char *scientifica_fdr_json(const char *pvals_json);
char *scientifica_audit_bibtex_json(const char *bibtex_utf8);
char *scientifica_statcheck_json(const char *text_utf8);
char *scientifica_grimmer_json(double mean, double sd, size_t n, uint32_t mean_decimals, uint32_t sd_decimals);
char *scientifica_blind_audit_json(const char *text_utf8);
char *scientifica_diff_text_json(const char *payload_utf8);
char *scientifica_extract_table_json(const char *payload_utf8);
char *scientifica_export_xfdf(const char *annots_json, const char *file_name_utf8);
char *scientifica_import_xfdf_json(const char *xfdf_utf8);
char *scientifica_pdf_blind_sanitize_file(const char *in_path_utf8, const char *out_path_utf8);
char *scientifica_pdf_extract_text_json(const char *path_utf8);
char *scientifica_pdf_audit_file_json(const char *path_utf8, const char *deny_csv_utf8);
char *scientifica_pdf_diff_files_json(const char *v1_path_utf8, const char *v2_path_utf8);
char *scientifica_pdf_preflight_file_json(const char *path_utf8, const char *profile_utf8);
char *scientifica_pdf_optimize_file_json(const char *in_path_utf8, const char *out_path_utf8, bool strip_metadata);
char *scientifica_pdf_forms_and_outlines_json(const char *path_utf8);
char *scientifica_pdf_embed_outlines_file(const char *in_path_utf8, const char *out_path_utf8, const char *outlines_json);
char *scientifica_pdf_auto_toc_file(const char *in_path_utf8, const char *out_path_utf8);
char *scientifica_biostats_roc_json(const char *pairs_json);
char *scientifica_biostats_km_json(const char *obs_json);
char *scientifica_biostats_egger_json(const char *studies_json);
char *scientifica_biostats_mann_whitney_json(const char *payload_utf8);
char *scientifica_biostats_regression_json(const char *payload_utf8);
char *scientifica_biostats_anova_json(const char *groups_json);
char *scientifica_biostats_contingency_json(uint64_t a, uint64_t b, uint64_t c, uint64_t d);
char *scientifica_biostats_paired_json(const char *payload_utf8);
char *scientifica_pdf_refs_json(const char *path_utf8);
char *scientifica_pdf_stats_json(const char *path_utf8);
char *scientifica_inspect_file_path_json(const char *path_utf8);
char *scientifica_import_zotero_sqlite_json(const char *zotero_sqlite_path_utf8);
char *scientifica_verify_pdf_identity_json(const char *payload_utf8);

#ifdef __cplusplus
}
#endif

#endif /* SCIENTIFICA_CORE_H */
