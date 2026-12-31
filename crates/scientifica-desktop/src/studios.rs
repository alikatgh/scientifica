// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Interactive, Scrollable Scientific Studios for GPUI Desktop:
// PRISMA 2020 (+ SVG copy & stage toggle), SHA-256 ELN (+ create/seal/tamper/copy),
// Biostatistics (+ dynamic signed Forest Plot & cohort selector), Peer Review Rebuttals (+ add/status/LaTeX copy) & Toolkit.

use crate::theme::ArchivalTheme;
use gpui::{div, prelude::*, px, AnyElement, MouseButton};
use scientifica_core::biostats::{
    benjamini_hochberg_fdr, compute_roc_auc, contingency_2x2_exact, correlation_and_regression,
    dersimonian_laird, egger_bias_test, kaplan_meier_log_rank, mann_whitney_u,
    one_way_anova_tukey, paired_t_wilcoxon_bland_altman, welch_t_test, MetaStudy, SurvivalObs,
};
use scientifica_core::chemistry::{ELEMENTS, WET_LAB_BUFFERS};
use scientifica_core::genomics::RESTRICTION_ENZYMES;
use scientifica_core::integrity::{
    cohens_kappa, export_rebuttal_latex, render_prisma_svg, LabEntry, PrismaDecision, RebuttalItem,
    ScreeningRecord,
};
use scientifica_core::physics::CODATA_CONSTANTS;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BiostatsCohortPreset {
    ClinicalPositive,
    NegativeLogOdds,
    HighHeterogeneity,
}

impl BiostatsCohortPreset {
    pub fn label(&self) -> &'static str {
        match self {
            Self::ClinicalPositive => "Cohort A: Positive Effect (Hedges' g)",
            Self::NegativeLogOdds => "Cohort B: Protective Risk (Negative log-OR)",
            Self::HighHeterogeneity => "Cohort C: High Heterogeneity (I² > 60%)",
        }
    }

    pub fn data(&self) -> (&'static [f64], &'static [f64], Vec<MetaStudy>) {
        match self {
            Self::ClinicalPositive => (
                &[12.4, 13.1, 12.8, 14.2, 13.7, 13.0],
                &[9.8, 10.4, 10.1, 11.0, 9.6, 10.5],
                vec![
                    MetaStudy { label: "Chen et al. 2022".into(), effect: 0.42, se: 0.14 },
                    MetaStudy { label: "Patel et al. 2023".into(), effect: 0.58, se: 0.18 },
                    MetaStudy { label: "Kowalski et al. 2024".into(), effect: 0.35, se: 0.11 },
                    MetaStudy { label: "Nakamura et al. 2025".into(), effect: 0.49, se: 0.13 },
                ],
            ),
            Self::NegativeLogOdds => (
                &[0.42, 0.38, 0.45, 0.36, 0.41],
                &[0.68, 0.72, 0.65, 0.74, 0.70],
                vec![
                    MetaStudy { label: "Müller et al. 2021".into(), effect: -0.64, se: 0.19 },
                    MetaStudy { label: "Sato et al. 2023".into(), effect: -0.38, se: 0.15 },
                    MetaStudy { label: "Okafor et al. 2024".into(), effect: -0.51, se: 0.16 },
                    MetaStudy { label: "Alvarez et al. 2025".into(), effect: -0.22, se: 0.18 },
                ],
            ),
            Self::HighHeterogeneity => (
                &[4.1, 5.9, 6.2, 4.8, 7.1],
                &[3.9, 4.2, 4.5, 4.0, 4.1],
                vec![
                    MetaStudy { label: "Trial North 2022".into(), effect: -0.15, se: 0.16 },
                    MetaStudy { label: "Trial Central 2023".into(), effect: 0.45, se: 0.14 },
                    MetaStudy { label: "Trial South 2024".into(), effect: 0.92, se: 0.19 },
                    MetaStudy { label: "Trial East 2025".into(), effect: 0.18, se: 0.15 },
                ],
            ),
        }
    }
}

pub fn render_prisma_studio<V: 'static>(
    records: &[ScreeningRecord],
    theme: ArchivalTheme,
    cx: &mut gpui::Context<V>,
    on_vote: impl Fn(&mut V, String, PrismaDecision, &mut gpui::Context<V>) + Copy + 'static,
    on_toggle_stage: impl Fn(&mut V, String, &mut gpui::Context<V>) + Copy + 'static,
    on_sync_library: impl Fn(&mut V, &mut gpui::Context<V>) + Copy + 'static,
    on_copy_svg: impl Fn(&mut V, String, &mut gpui::Context<V>) + Copy + 'static,
) -> AnyElement {
    let kappa = cohens_kappa(records);
    let agreed_inc = records
        .iter()
        .filter(|r| r.reviewer_a == PrismaDecision::Include && r.reviewer_b == PrismaDecision::Include)
        .count();
    let excluded = records
        .iter()
        .filter(|r| r.reviewer_a == PrismaDecision::Exclude || r.reviewer_b == PrismaDecision::Exclude)
        .count();
    let svg = render_prisma_svg(records.len(), records.len(), excluded, agreed_inc);

    let sync_cb = cx.listener(move |this, _, _, cx| on_sync_library(this, cx));
    let svg_cb = cx.listener(move |this, _, _, cx| on_copy_svg(this, svg.clone(), cx));

    let mut root = div()
        .id("prisma-studio-scroll")
        .flex()
        .flex_col()
        .flex_1()
        .h_full()
        .overflow_y_scroll()
        .p_6()
        .gap_4()
        .bg(theme.void)
        .child(
            div()
                .flex()
                .items_center()
                .justify_between()
                .flex_wrap()
                .gap_3()
                .pb_3()
                .border_b_1()
                .border_color(theme.smoke)
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .gap_0p5()
                        .child(div().text_lg().text_color(theme.snow).child("PRISMA 2020 Screening Studio"))
                        .child(
                            div()
                                .text_xs()
                                .text_color(theme.stone)
                                .child("Dual-reviewer eligibility queue with exact Cohen's κ, stage transitions & SVG export"),
                        ),
                )
                .child(
                    div()
                        .flex()
                        .gap_2()
                        .child(solid_btn("prisma-sync-lib", "+ Import Missing Library Papers", theme, sync_cb))
                        .child(outline_btn("prisma-copy-svg", "Copy PRISMA SVG", theme, svg_cb)),
                ),
        )
        .child(
            div()
                .flex()
                .gap_3()
                .flex_wrap()
                .child(metric_pill("Cohen's κ", &format!("{:.2}", kappa.kappa), theme.accent, theme))
                .child(metric_pill("Agreement", &format!("{:.0}%", kappa.agreement_percent), theme.sage, theme))
                .child(metric_pill("Agreed Included", &agreed_inc.to_string(), theme.sage, theme))
                .child(metric_pill("Conflicts / Maybe", &kappa.conflicts.to_string(), theme.terracotta, theme)),
        )
        .child(
            div()
                .px_3()
                .py_2()
                .rounded_sm()
                .bg(theme.soot)
                .border_1()
                .border_color(theme.smoke)
                .text_xs()
                .text_color(theme.fog)
                .child(format!(
                    "Landis & Koch Reliability: {} · Paired votes: {} · Conflicts: {} (Maybe: {})",
                    kappa.interpretation, kappa.paired_count, kappa.conflicts, kappa.maybe_count
                )),
        );

    let mut list = div().flex().flex_col().gap_2();
    for (idx, rec) in records.iter().enumerate() {
        let id_inc = rec.id.clone();
        let id_exc = rec.id.clone();
        let id_may = rec.id.clone();
        let id_stage = rec.id.clone();
        let conflict = (matches!(rec.reviewer_a, PrismaDecision::Include | PrismaDecision::Exclude)
            && matches!(rec.reviewer_b, PrismaDecision::Include | PrismaDecision::Exclude)
            && rec.reviewer_a != rec.reviewer_b)
            || rec.reviewer_b == PrismaDecision::Maybe;

        let vote_inc = cx.listener(move |this, _, _, cx| on_vote(this, id_inc.clone(), PrismaDecision::Include, cx));
        let vote_exc = cx.listener(move |this, _, _, cx| on_vote(this, id_exc.clone(), PrismaDecision::Exclude, cx));
        let vote_may = cx.listener(move |this, _, _, cx| on_vote(this, id_may.clone(), PrismaDecision::Maybe, cx));
        let stage_cb = cx.listener(move |this, _, _, cx| on_toggle_stage(this, id_stage.clone(), cx));

        list = list.child(
            div()
                .p_3()
                .rounded_sm()
                .bg(theme.onyx)
                .border_1()
                .border_color(if conflict { theme.terracotta } else { theme.smoke })
                .flex()
                .items_center()
                .justify_between()
                .gap_4()
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .gap_1()
                        .child(div().text_sm().text_color(theme.snow).child(rec.title.clone()))
                        .child(
                            div()
                                .text_xs()
                                .text_color(theme.stone)
                                .child(format!(
                                    "{} · Reviewer A: {} · Your Vote (B): {}{}",
                                    rec.stage,
                                    rec.reviewer_a.as_str().to_uppercase(),
                                    rec.reviewer_b.as_str().to_uppercase(),
                                    if conflict { " · ATTENTION" } else { "" }
                                )),
                        ),
                )
                .child(
                    div()
                        .flex()
                        .gap_1p5()
                        .child(outline_btn(("pr-stg", idx), if rec.stage == "Full-Text" { "Full-Text ⇄" } else { "Title/Abs ⇄" }, theme, stage_cb))
                        .child(action_btn(("pr-inc", idx), "Include", rec.reviewer_b == PrismaDecision::Include, theme.sage, theme, vote_inc))
                        .child(action_btn(("pr-may", idx), "Maybe", rec.reviewer_b == PrismaDecision::Maybe, theme.amber, theme, vote_may))
                        .child(action_btn(("pr-exc", idx), "Exclude", rec.reviewer_b == PrismaDecision::Exclude, theme.terracotta, theme, vote_exc)),
                ),
        );
    }

    root = root.child(list);
    root.into_any_element()
}

pub fn render_eln_studio<V: 'static>(
    entries: &[LabEntry],
    theme: ArchivalTheme,
    cx: &mut gpui::Context<V>,
    on_create: impl Fn(&mut V, &mut gpui::Context<V>) + Copy + 'static,
    on_seal: impl Fn(&mut V, String, &mut gpui::Context<V>) + Copy + 'static,
    on_delete: impl Fn(&mut V, String, &mut gpui::Context<V>) + Copy + 'static,
    on_copy_digest: impl Fn(&mut V, String, &mut gpui::Context<V>) + Copy + 'static,
    on_export_pdf: impl Fn(&mut V, String, &mut gpui::Context<V>) + Copy + 'static,
) -> AnyElement {
    let create_cb = cx.listener(move |this, _, _, cx| on_create(this, cx));

    let mut root = div()
        .id("eln-studio-scroll")
        .flex()
        .flex_col()
        .flex_1()
        .h_full()
        .overflow_y_scroll()
        .p_6()
        .gap_4()
        .bg(theme.void)
        .child(
            div()
                .pb_3()
                .border_b_1()
                .border_color(theme.smoke)
                .flex()
                .items_center()
                .justify_between()
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .gap_0p5()
                        .child(div().text_lg().text_color(theme.snow).child("Electronic Lab Notebook (SHA-256 Witnessed)"))
                        .child(
                            div()
                                .text_xs()
                                .text_color(theme.stone)
                                .child("Canonical JSON RFC-6234 SHA-256 witness seals persisted in SQLite WAL"),
                        ),
                )
                .child(solid_btn("eln-new-btn", "+ New Experiment Entry", theme, create_cb)),
        );

    for (idx, entry) in entries.iter().enumerate() {
        let seal_state = entry.verify_seal();
        let (badge_text, badge_color) = match seal_state {
            Some(true) => ("SHA-256 SEAL INTACT", theme.sage),
            Some(false) => ("TAMPERED POST-SEAL", theme.terracotta),
            None => ("UNSEALED DRAFT", theme.amber),
        };
        let eid = entry.id.clone();
        let eid_del = entry.id.clone();
        let eid_pdf = entry.id.clone();
        let seal_cb = cx.listener(move |this, _, _, cx| on_seal(this, eid.clone(), cx));
        let del_cb = cx.listener(move |this, _, _, cx| on_delete(this, eid_del.clone(), cx));
        let pdf_cb = cx.listener(move |this, _, _, cx| on_export_pdf(this, eid_pdf.clone(), cx));
        let digest = entry.sealed_sha256.clone().unwrap_or_else(|| entry.compute_digest());
        let short_digest: String = digest.chars().take(32).collect();
        let digest_copy = digest.clone();
        let copy_cb = cx.listener(move |this, _, _, cx| on_copy_digest(this, digest_copy.clone(), cx));

        root = root.child(
            div()
                .p_4()
                .rounded_sm()
                .bg(theme.onyx)
                .border_1()
                .border_color(theme.smoke)
                .flex()
                .flex_col()
                .gap_2p5()
                .child(
                    div()
                        .flex()
                        .items_center()
                        .justify_between()
                        .gap_2()
                        .child(div().text_base().text_color(theme.snow).child(entry.title.clone()))
                        .child(
                            div()
                                .flex()
                                .items_center()
                                .gap_1p5()
                                .child(
                                    div()
                                        .px_2()
                                        .py_0p5()
                                        .rounded_sm()
                                        .border_1()
                                        .border_color(badge_color)
                                        .text_xs()
                                        .text_color(badge_color)
                                        .child(badge_text),
                                )
                                .child(solid_btn(("eln-seal", idx), "Seal SHA-256", theme, seal_cb))
                                .child(outline_btn(("eln-pdf", idx), "Export PDF", theme, pdf_cb))
                                .child(outline_btn(("eln-copy", idx), "Copy Digest", theme, copy_cb))
                                .child(outline_btn(("eln-del", idx), "Delete", theme, del_cb)),
                        ),
                )
                .child(kv_block("HYPOTHESIS", &entry.hypothesis, theme))
                .child(kv_block("PROTOCOL", &entry.protocol, theme))
                .child(kv_block("OBSERVATIONS", &entry.observations, theme))
                .child(
                    div()
                        .pt_2()
                        .border_t_1()
                        .border_color(theme.smoke)
                        .text_xs()
                        .text_color(theme.stone)
                        .child(format!("Digest: {}… · Params: {}", short_digest, entry.parameters_json)),
                ),
        );
    }

    root.into_any_element()
}

pub fn render_biostats_studio<V: 'static>(
    preset: BiostatsCohortPreset,
    theme: ArchivalTheme,
    cx: &mut gpui::Context<V>,
    on_select_preset: impl Fn(&mut V, BiostatsCohortPreset, &mut gpui::Context<V>) + Copy + 'static,
) -> AnyElement {
    let (group_a, group_b, studies) = preset.data();
    let welch = welch_t_test(group_a, group_b);
    let meta = dersimonian_laird(&studies);
    let fdr_input = [0.0012, 0.018, 0.044, 0.21];
    let fdr_q = benjamini_hochberg_fdr(&fdr_input);

    let presets = [
        BiostatsCohortPreset::ClinicalPositive,
        BiostatsCohortPreset::NegativeLogOdds,
        BiostatsCohortPreset::HighHeterogeneity,
    ];

    let mut preset_bar = div().flex().flex_wrap().gap_1p5();
    for (idx, p) in presets.iter().enumerate() {
        let chosen = *p;
        let active = preset == chosen;
        let cb = cx.listener(move |this, _, _, cx| on_select_preset(this, chosen, cx));
        preset_bar = preset_bar.child(action_btn(("bio-pre", idx), chosen.label(), active, theme.accent, theme, cb));
    }

    let mut root = div()
        .id("biostats-studio-scroll")
        .flex()
        .flex_col()
        .flex_1()
        .h_full()
        .overflow_y_scroll()
        .p_6()
        .gap_4()
        .bg(theme.void)
        .child(
            div()
                .pb_3()
                .border_b_1()
                .border_color(theme.smoke)
                .flex()
                .flex_col()
                .gap_0p5()
                .child(div().text_lg().text_color(theme.snow).child("Biostatistics & DerSimonian-Laird Forest Plot"))
                .child(
                    div()
                        .text_xs()
                        .text_color(theme.stone)
                        .child("Signed-scale random-effects Forest Plot (exact null line x = 0), Welch t-test & BH-FDR"),
                ),
        )
        .child(preset_bar);

    if let Some(w) = welch {
        root = root.child(
            div()
                .p_4()
                .rounded_sm()
                .bg(theme.onyx)
                .border_1()
                .border_color(theme.smoke)
                .flex()
                .flex_col()
                .gap_2()
                .child(div().text_xs().text_color(theme.accent).child("WELCH TWO-SAMPLE T-TEST (EXACT REGULARIZED BETA P-VALUE)"))
                .child(
                    div()
                        .flex()
                        .flex_wrap()
                        .gap_3()
                        .child(metric_pill("Welch t", &format!("{:+.3}", w.t), theme.snow, theme))
                        .child(metric_pill("df", &format!("{:.2}", w.df), theme.snow, theme))
                        .child(metric_pill("Exact p", &format!("{:.4e}", w.p_two_tailed), theme.sage, theme))
                        .child(metric_pill("Hedges' g", &format!("{:+.2}", w.hedges_g), theme.accent, theme)),
                ),
        );
    }

    if let Some(m) = meta {
        // Dynamic signed bounds covering every study CI, pooled CI, and x = 0 null reference
        let mut lo = m.ci_low.min(0.0);
        let mut hi = m.ci_high.max(0.0);
        for s in &studies {
            lo = lo.min(s.effect - 1.96 * s.se);
            hi = hi.max(s.effect + 1.96 * s.se);
        }
        let pad = (hi - lo).max(0.2) * 0.1;
        lo -= pad;
        hi += pad;
        let span = (hi - lo).max(0.01);
        let track_w = 280.0_f64;
        let map_x = |v: f64| -> f32 { (((v - lo) / span).clamp(0.0, 1.0) * track_w) as f32 };
        let zero_x = map_x(0.0);

        let mut plot = div()
            .p_4()
            .rounded_sm()
            .bg(theme.onyx)
            .border_1()
            .border_color(theme.smoke)
            .flex()
            .flex_col()
            .gap_2p5()
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .child(div().text_xs().text_color(theme.accent).child("DERSIMONIAN-LAIRD RANDOM-EFFECTS FOREST PLOT (VERTICAL LINE = 0)"))
                    .child(
                        div()
                            .text_xs()
                            .text_color(theme.stone)
                            .child(format!(
                                "Q = {:.2} · I² = {:.1}% · τ² = {:.4} · p = {:.4e}",
                                m.q, m.i2_percent, m.tau2, m.p_two_tailed
                            )),
                    ),
            );

        for s in &studies {
            let x_lo = map_x(s.effect - 1.96 * s.se);
            let x_hi = map_x(s.effect + 1.96 * s.se);
            let bar_w = (x_hi - x_lo).max(4.0);
            let dot_x = map_x(s.effect);

            plot = plot.child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .gap_3()
                    .py_1()
                    .border_b_1()
                    .border_color(theme.soot)
                    .child(div().w(px(164.0)).text_xs().text_color(theme.snow).child(s.label.clone()))
                    .child(
                        div()
                            .relative()
                            .w(px(track_w as f32))
                            .h(px(18.0))
                            .bg(theme.void)
                            .border_1()
                            .border_color(theme.smoke)
                            .child(
                                div()
                                    .absolute()
                                    .top_0()
                                    .left(px(zero_x))
                                    .w(px(1.0))
                                    .h_full()
                                    .bg(theme.terracotta),
                            )
                            .child(
                                div()
                                    .absolute()
                                    .top(px(8.0))
                                    .left(px(x_lo))
                                    .w(px(bar_w))
                                    .h(px(2.0))
                                    .bg(theme.stone),
                            )
                            .child(
                                div()
                                    .absolute()
                                    .top(px(5.0))
                                    .left(px((dot_x - 4.0).max(0.0)))
                                    .size(px(8.0))
                                    .bg(theme.accent),
                            ),
                    )
                    .child(
                        div()
                            .w(px(150.0))
                            .text_xs()
                            .text_color(theme.fog)
                            .child(format!("{:+.2} [{:+.2}, {:+.2}]", s.effect, s.effect - 1.96 * s.se, s.effect + 1.96 * s.se)),
                    ),
            );
        }

        let p_lo = map_x(m.ci_low);
        let p_hi = map_x(m.ci_high);
        let p_w = (p_hi - p_lo).max(10.0);
        let egger_line = egger_bias_test(&studies)
            .map(|eg| {
                format!(
                    "Egger's Funnel Asymmetry Test: intercept = {:+.2} (SE = {:.2}, t = {:+.2}, p = {:.4})",
                    eg.intercept, eg.se, eg.t_stat, eg.p_two_tailed
                )
            })
            .unwrap_or_default();
        plot = plot
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .gap_3()
                    .pt_2()
                    .child(div().w(px(164.0)).text_xs().text_color(theme.accent).child("Pooled (DL-RE)"))
                    .child(
                        div()
                            .relative()
                            .w(px(track_w as f32))
                            .h(px(20.0))
                            .bg(theme.soot)
                            .child(
                                div()
                                    .absolute()
                                    .top_0()
                                    .left(px(zero_x))
                                    .w(px(1.0))
                                    .h_full()
                                    .bg(theme.terracotta),
                            )
                            .child(
                                div()
                                    .absolute()
                                    .top(px(6.0))
                                    .left(px(p_lo))
                                    .w(px(p_w))
                                    .h(px(8.0))
                                    .bg(theme.sage),
                            ),
                    )
                    .child(
                        div()
                            .w(px(150.0))
                            .text_xs()
                            .text_color(theme.sage)
                            .child(format!("{:+.2} [{:+.2}, {:+.2}]", m.random_effect, m.ci_low, m.ci_high)),
                    ),
            )
            .child(div().pt_1().text_xs().text_color(theme.stone).child(egger_line));

        root = root.child(plot);
    }

    if let (Some(mw), Some(reg), Some(anova)) = (
        mann_whitney_u(group_a, group_b),
        correlation_and_regression(
            &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0],
            &[2.2, 4.1, 5.9, 8.3, 10.0, 12.1],
        ),
        one_way_anova_tukey(&[
            ("Control".into(), group_b.to_vec()),
            ("Treatment".into(), group_a.to_vec()),
            ("High-Dose".into(), group_a.iter().map(|v| v + 1.8).collect()),
        ]),
    ) {
        root = root.child(
            div()
                .flex()
                .flex_wrap()
                .gap_3()
                .child(
                    div()
                        .flex_1()
                        .min_w(px(220.0))
                        .p_4()
                        .rounded_sm()
                        .bg(theme.onyx)
                        .border_1()
                        .border_color(theme.smoke)
                        .flex()
                        .flex_col()
                        .gap_1()
                        .child(div().text_xs().text_color(theme.accent).child("MANN-WHITNEY U (TIE-CORRECTED)"))
                        .child(div().text_xs().text_color(theme.snow).child(format!(
                            "U = {:.1} · Z = {:+.2} · p = {:.4}",
                            mw.u_stat, mw.z_score, mw.p_two_tailed
                        )))
                        .child(div().text_xs().text_color(theme.fog).child(format!(
                            "Rank-biserial r = {:+.3} · tie-factor = {:.3}",
                            mw.rank_biserial_r, mw.tie_correction
                        ))),
                )
                .child(
                    div()
                        .flex_1()
                        .min_w(px(220.0))
                        .p_4()
                        .rounded_sm()
                        .bg(theme.onyx)
                        .border_1()
                        .border_color(theme.smoke)
                        .flex()
                        .flex_col()
                        .gap_1()
                        .child(div().text_xs().text_color(theme.accent).child("OLS REGRESSION & CORRELATION"))
                        .child(div().text_xs().text_color(theme.snow).child(format!(
                            "y = {:.2}x + {:.2} · R² = {:.3}",
                            reg.slope, reg.intercept, reg.r_squared
                        )))
                        .child(div().text_xs().text_color(theme.fog).child(format!(
                            "r = {:.3}, ρ = {:.3} · Slope CI [{:.2}, {:.2}]",
                            reg.pearson_r, reg.spearman_rho, reg.slope_ci95_low, reg.slope_ci95_high
                        ))),
                )
                .child(
                    div()
                        .flex_1()
                        .min_w(px(220.0))
                        .p_4()
                        .rounded_sm()
                        .bg(theme.onyx)
                        .border_1()
                        .border_color(theme.smoke)
                        .flex()
                        .flex_col()
                        .gap_1()
                        .child(div().text_xs().text_color(theme.accent).child("ONE-WAY ANOVA + TUKEY-KRAMER"))
                        .child(div().text_xs().text_color(theme.snow).child(format!(
                            "F({:.0},{:.0}) = {:.2} · p = {:.4e}",
                            anova.df_between, anova.df_within, anova.f_stat, anova.p_value
                        )))
                        .child(div().text_xs().text_color(theme.fog).child(format!(
                            "η² = {:.3} · ω² = {:.3} · {} pairwise tests",
                            anova.eta_squared, anova.omega_squared, anova.pairwise.len()
                        ))),
                ),
        );
    }

    if let (Some(c2x2), Some(pa)) = (
        contingency_2x2_exact(18, 7, 6, 19),
        paired_t_wilcoxon_bland_altman(
            &[100.0, 110.0, 120.0, 130.0, 140.0, 150.0, 160.0, 170.0],
            &[104.0, 115.0, 126.0, 134.0, 146.0, 155.0, 166.0, 174.0],
        ),
    ) {
        root = root.child(
            div()
                .flex()
                .flex_wrap()
                .gap_3()
                .child(
                    div()
                        .flex_1()
                        .min_w(px(260.0))
                        .p_4()
                        .rounded_sm()
                        .bg(theme.onyx)
                        .border_1()
                        .border_color(theme.smoke)
                        .flex()
                        .flex_col()
                        .gap_1()
                        .child(div().text_xs().text_color(theme.accent).child("2×2 FISHER'S EXACT & CHI-SQUARE"))
                        .child(div().text_xs().text_color(theme.snow).child(format!(
                            "Fisher p = {:.4} · χ² = {:.2} (Yates {:.2})",
                            c2x2.fisher_exact_p, c2x2.chi2_pearson, c2x2.chi2_yates
                        )))
                        .child(div().text_xs().text_color(theme.fog).child(format!(
                            "OR = {:.2} [{:.2}, {:.2}] · RR = {:.2} [{:.2}, {:.2}]",
                            c2x2.odds_ratio, c2x2.or_ci95_low, c2x2.or_ci95_high,
                            c2x2.risk_ratio, c2x2.rr_ci95_low, c2x2.rr_ci95_high
                        ))),
                )
                .child(
                    div()
                        .flex_1()
                        .min_w(px(260.0))
                        .p_4()
                        .rounded_sm()
                        .bg(theme.onyx)
                        .border_1()
                        .border_color(theme.smoke)
                        .flex()
                        .flex_col()
                        .gap_1()
                        .child(div().text_xs().text_color(theme.accent).child("PAIRED T / WILCOXON / BLAND-ALTMAN"))
                        .child(div().text_xs().text_color(theme.snow).child(format!(
                            "Δ = {:+.2} [{:+.2}, {:+.2}] · t = {:.2} (p = {:.4e})",
                            pa.mean_diff, pa.diff_ci95_low, pa.diff_ci95_high, pa.t_stat, pa.t_p_two_tailed
                        )))
                        .child(div().text_xs().text_color(theme.fog).child(format!(
                            "Wilcoxon W+ = {:.0} (p = {:.4}) · 95% LoA [{:+.2}, {:+.2}]",
                            pa.wilcoxon_w_plus, pa.wilcoxon_p, pa.ba_loa_low, pa.ba_loa_high
                        ))),
                ),
        );
    }

    root = root.child(
        div()
            .p_4()
            .rounded_sm()
            .bg(theme.onyx)
            .border_1()
            .border_color(theme.smoke)
            .flex()
            .flex_col()
            .gap_1p5()
            .child(div().text_xs().text_color(theme.accent).child("BENJAMINI-HOCHBERG FDR ADJUSTMENT"))
            .child(
                div()
                    .text_xs()
                    .text_color(theme.fog)
                    .child(
                        fdr_input
                            .iter()
                            .zip(fdr_q.iter())
                            .map(|(p, q)| format!("p={:.4} → q={:.4}", p, q))
                            .collect::<Vec<_>>()
                            .join("   |   "),
                    ),
            ),
    );

    let roc_demo = compute_roc_auc(&[
        (0.96, true), (0.91, true), (0.84, true), (0.77, true),
        (0.68, false), (0.62, true), (0.51, false), (0.44, false), (0.33, false), (0.19, false),
    ]);
    let km_demo = kaplan_meier_log_rank(&[
        SurvivalObs { time: 2.0, event: true, group: 0 },
        SurvivalObs { time: 3.0, event: true, group: 0 },
        SurvivalObs { time: 5.0, event: true, group: 0 },
        SurvivalObs { time: 6.0, event: false, group: 0 },
        SurvivalObs { time: 7.0, event: true, group: 0 },
        SurvivalObs { time: 12.0, event: true, group: 1 },
        SurvivalObs { time: 15.0, event: false, group: 1 },
        SurvivalObs { time: 18.0, event: true, group: 1 },
        SurvivalObs { time: 22.0, event: false, group: 1 },
        SurvivalObs { time: 25.0, event: true, group: 1 },
    ]);

    if let (Some(roc), Some(km)) = (roc_demo, km_demo) {
        root = root.child(
            div()
                .flex()
                .flex_wrap()
                .gap_3()
                .child(
                    div()
                        .flex_1()
                        .min_w(px(280.0))
                        .p_4()
                        .rounded_sm()
                        .bg(theme.onyx)
                        .border_1()
                        .border_color(theme.smoke)
                        .flex()
                        .flex_col()
                        .gap_1p5()
                        .child(div().text_xs().text_color(theme.accent).child("ROC-AUC (HANLEY-MCNEIL SE & YOUDEN J)"))
                        .child(div().text_xs().text_color(theme.snow).child(format!(
                            "AUC = {:.3} (95% CI [{:.2}, {:.2}]) · SE = {:.4}",
                            roc.auc, roc.ci95_low, roc.ci95_high, roc.se_hanley_mcneil
                        )))
                        .child(div().text_xs().text_color(theme.fog).child(format!(
                            "Optimal Threshold = {:.2} (J = {:.2}, Sens = {:.0}%, Spec = {:.0}%)",
                            roc.optimal_threshold, roc.optimal_youden_j, roc.optimal_sensitivity * 100.0, roc.optimal_specificity * 100.0
                        ))),
                )
                .child(
                    div()
                        .flex_1()
                        .min_w(px(280.0))
                        .p_4()
                        .rounded_sm()
                        .bg(theme.onyx)
                        .border_1()
                        .border_color(theme.smoke)
                        .flex()
                        .flex_col()
                        .gap_1p5()
                        .child(div().text_xs().text_color(theme.accent).child("KAPLAN-MEIER SURVIVAL & MANTEL-COX LOG-RANK"))
                        .child(div().text_xs().text_color(theme.snow).child(format!(
                            "Median A = {:.1} · Median B = {:.1} | χ² = {:.2}, p = {:.4}",
                            km.group_a.median_survival.unwrap_or(0.0),
                            km.group_b.as_ref().and_then(|g| g.median_survival).unwrap_or(0.0),
                            km.log_rank_chi2.unwrap_or(0.0),
                            km.log_rank_p.unwrap_or(1.0)
                        )))
                        .child(div().text_xs().text_color(theme.fog).child(format!(
                            "Approx Hazard Ratio (Arm B / Arm A) = {:.3}",
                            km.hazard_ratio_approx.unwrap_or(1.0)
                        ))),
                ),
        );
    }

    root.into_any_element()
}

pub fn render_rebuttal_studio<V: 'static>(
    items: &[RebuttalItem],
    theme: ArchivalTheme,
    cx: &mut gpui::Context<V>,
    on_add: impl Fn(&mut V, &mut gpui::Context<V>) + Copy + 'static,
    on_cycle_status: impl Fn(&mut V, String, &mut gpui::Context<V>) + Copy + 'static,
    on_delete: impl Fn(&mut V, String, &mut gpui::Context<V>) + Copy + 'static,
    on_copy_latex: impl Fn(&mut V, String, &mut gpui::Context<V>) + Copy + 'static,
    on_export_pdf: impl Fn(&mut V, &mut gpui::Context<V>) + Copy + 'static,
) -> AnyElement {
    let latex_preview = export_rebuttal_latex("Manuscript Revision", items);
    let add_cb = cx.listener(move |this, _, _, cx| on_add(this, cx));
    let copy_tex = latex_preview.clone();
    let copy_cb = cx.listener(move |this, _, _, cx| on_copy_latex(this, copy_tex.clone(), cx));
    let pdf_cb = cx.listener(move |this, _, _, cx| on_export_pdf(this, cx));

    let mut root = div()
        .id("rebuttal-studio-scroll")
        .flex()
        .flex_col()
        .flex_1()
        .h_full()
        .overflow_y_scroll()
        .p_6()
        .gap_4()
        .bg(theme.void)
        .child(
            div()
                .pb_3()
                .border_b_1()
                .border_color(theme.smoke)
                .flex()
                .items_center()
                .justify_between()
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .gap_0p5()
                        .child(div().text_lg().text_color(theme.snow).child("Peer Review & Point-by-Point Rebuttal Studio"))
                        .child(
                            div()
                                .text_xs()
                                .text_color(theme.stone)
                                .child("LaTeX-escaped referee responses with linked BibTeX citekeys persisted in SQLite"),
                        ),
                )
                .child(
                    div()
                        .flex()
                        .gap_2()
                        .child(solid_btn("reb-add", "+ Add Comment", theme, add_cb))
                        .child(outline_btn("reb-pdf", "Export PDF", theme, pdf_cb))
                        .child(outline_btn("reb-copy-tex", "Copy LaTeX", theme, copy_cb)),
                ),
        );

    for (idx, item) in items.iter().enumerate() {
        let id_status = item.id.clone();
        let id_del = item.id.clone();
        let status_cb = cx.listener(move |this, _, _, cx| on_cycle_status(this, id_status.clone(), cx));
        let del_cb = cx.listener(move |this, _, _, cx| on_delete(this, id_del.clone(), cx));

        root = root.child(
            div()
                .p_4()
                .rounded_sm()
                .bg(theme.onyx)
                .border_1()
                .border_color(theme.smoke)
                .flex()
                .flex_col()
                .gap_2()
                .child(
                    div()
                        .flex()
                        .items_center()
                        .justify_between()
                        .child(
                            div()
                                .text_sm()
                                .text_color(theme.snow)
                                .child(format!("{} · {} Comment", item.reviewer_code, item.severity)),
                        )
                        .child(
                            div()
                                .flex()
                                .gap_1p5()
                                .child(outline_btn(("reb-st", idx), match item.status.as_str() {
                                    "Open" => "Open ⇄",
                                    "Drafted" => "Drafted ⇄",
                                    _ => "Resolved ⇄",
                                }, theme, status_cb))
                                .child(outline_btn(("reb-del", idx), "Delete", theme, del_cb)),
                        ),
                )
                .child(kv_block("REFEREE COMMENT", &item.comment, theme))
                .child(kv_block("DRAFTED RESPONSE", &item.response, theme))
                .child(
                    div()
                        .text_xs()
                        .text_color(theme.accent)
                        .child(format!("Linked Citekeys: \\cite{{{}}}", item.citekeys.join(", "))),
                ),
        );
    }

    root = root.child(
        div()
            .p_3()
            .rounded_sm()
            .bg(theme.soot)
            .border_1()
            .border_color(theme.smoke)
            .flex()
            .flex_col()
            .gap_1()
            .child(div().text_xs().text_color(theme.stone).child("LATEX EXPORT PREVIEW (AUTO-ESCAPED)"))
            .child(div().text_xs().text_color(theme.fog).child(latex_preview)),
    );

    root.into_any_element()
}

pub fn render_toolkit_studio<V: 'static>(
    theme: ArchivalTheme,
    cx: &mut gpui::Context<V>,
    on_run_query: impl Fn(&mut V, String, &mut gpui::Context<V>) + Copy + 'static,
) -> AnyElement {
    let quick_demos = [
        ("MW CuSO4·5H2O", "Hydrate Stoichiometry"),
        ("532nm to eV", "Photon Spectroscopy"),
        ("grim 3.45 18", "GRIM Integrity Audit"),
        ("dna ATGCGATCGTAATAG", "DNA GC% / Tm / Frame 1"),
        ("EcoRI", "Restriction Site"),
        ("hbar", "CODATA 2022"),
    ];

    let mut demo_row = div().flex().flex_wrap().gap_2();
    for (idx, (q, label)) in quick_demos.iter().enumerate() {
        let query = (*q).to_string();
        let cb = cx.listener(move |this, _, _, cx| on_run_query(this, query.clone(), cx));
        demo_row = demo_row.child(outline_btn(("tk-run", idx), *label, theme, cb));
    }

    div()
        .id("toolkit-studio-scroll")
        .flex()
        .flex_col()
        .flex_1()
        .h_full()
        .overflow_y_scroll()
        .p_6()
        .gap_4()
        .bg(theme.void)
        .child(
            div()
                .pb_3()
                .border_b_1()
                .border_color(theme.smoke)
                .flex()
                .flex_col()
                .gap_0p5()
                .child(div().text_lg().text_color(theme.snow).child("Offline Scientific Instruments (scientifica-core)"))
                .child(
                    div()
                        .text_xs()
                        .text_color(theme.stone)
                        .child("Click any instrument to launch directly inside ⌘K / Ctrl+K, or browse all 15 wet-lab buffers & 25 CODATA constants"),
                ),
        )
        .child(demo_row)
        .child(
            div()
                .flex()
                .flex_wrap()
                .gap_3()
                .child(metric_pill("IUPAC Elements", &ELEMENTS.len().to_string(), theme.accent, theme))
                .child(metric_pill("Wet-Lab Buffers", &WET_LAB_BUFFERS.len().to_string(), theme.sage, theme))
                .child(metric_pill("CODATA Constants", &CODATA_CONSTANTS.len().to_string(), theme.snow, theme))
                .child(metric_pill("Restriction Enzymes", &RESTRICTION_ENZYMES.len().to_string(), theme.amber, theme)),
        )
        .child(
            div()
                .p_4()
                .rounded_sm()
                .bg(theme.onyx)
                .border_1()
                .border_color(theme.smoke)
                .flex()
                .flex_col()
                .gap_2()
                .child(div().text_xs().text_color(theme.accent).child("ALL 15 WET-LAB BUFFER RECIPES (1 L)"))
                .children(WET_LAB_BUFFERS.iter().map(|b| {
                    div()
                        .py_1p5()
                        .border_b_1()
                        .border_color(theme.soot)
                        .flex()
                        .flex_col()
                        .gap_0p5()
                        .child(
                            div()
                                .text_xs()
                                .text_color(theme.snow)
                                .child(format!("{} — {} (pH {:.1}, pKa {:.2})", b.code, b.name, b.ph, b.pka)),
                        )
                        .child(div().text_xs().text_color(theme.stone).child(b.recipe_1l))
                })),
        )
        .into_any_element()
}

fn metric_pill(label: &str, value: &str, color: gpui::Rgba, theme: ArchivalTheme) -> impl IntoElement {
    div()
        .px_3()
        .py_1p5()
        .rounded_sm()
        .bg(theme.onyx)
        .border_1()
        .border_color(theme.smoke)
        .flex()
        .flex_col()
        .gap_0p5()
        .child(div().text_xs().text_color(theme.stone).child(label.to_string()))
        .child(div().text_sm().text_color(color).child(value.to_string()))
}

fn kv_block(label: &str, body: &str, theme: ArchivalTheme) -> impl IntoElement {
    div()
        .flex()
        .flex_col()
        .gap_0p5()
        .child(div().text_xs().text_color(theme.stone).child(label.to_string()))
        .child(div().text_xs().text_color(theme.fog).child(body.to_string()))
}

fn solid_btn(
    id: impl Into<gpui::ElementId>,
    label: &'static str,
    theme: ArchivalTheme,
    cb: impl Fn(&gpui::MouseDownEvent, &mut gpui::Window, &mut gpui::App) + 'static,
) -> impl IntoElement {
    div()
        .id(id)
        .cursor_pointer()
        .px_2p5()
        .py_1()
        .rounded_sm()
        .bg(theme.snow)
        .text_color(theme.snow_inv)
        .text_xs()
        .on_mouse_down(MouseButton::Left, cb)
        .child(label)
}

fn outline_btn(
    id: impl Into<gpui::ElementId>,
    label: &'static str,
    theme: ArchivalTheme,
    cb: impl Fn(&gpui::MouseDownEvent, &mut gpui::Window, &mut gpui::App) + 'static,
) -> impl IntoElement {
    div()
        .id(id)
        .cursor_pointer()
        .px_2p5()
        .py_1()
        .rounded_sm()
        .bg(theme.void)
        .border_1()
        .border_color(theme.smoke)
        .text_color(theme.fog)
        .text_xs()
        .on_mouse_down(MouseButton::Left, cb)
        .child(label)
}

fn action_btn(
    id: (&'static str, usize),
    label: &'static str,
    active: bool,
    active_color: gpui::Rgba,
    theme: ArchivalTheme,
    cb: impl Fn(&gpui::MouseDownEvent, &mut gpui::Window, &mut gpui::App) + 'static,
) -> impl IntoElement {
    div()
        .id(id)
        .cursor_pointer()
        .px_2p5()
        .py_1()
        .rounded_sm()
        .border_1()
        .border_color(if active { active_color } else { theme.smoke })
        .bg(if active { active_color } else { theme.void })
        .text_color(if active { theme.snow_inv } else { theme.fog })
        .text_xs()
        .on_mouse_down(MouseButton::Left, cb)
        .child(label)
}
