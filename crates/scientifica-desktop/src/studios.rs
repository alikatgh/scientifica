// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Interactive Scientific Studios for GPUI Desktop: PRISMA 2020, SHA-256 ELN, Biostatistics Forest Plot, Rebuttals & Toolkit.

use crate::theme::ArchivalTheme;
use gpui::{div, prelude::*, px, AnyElement, MouseButton};
use scientifica_core::biostats::{dersimonian_laird, welch_t_test, MetaStudy};
use scientifica_core::chemistry::{WET_LAB_BUFFERS, ELEMENTS};
use scientifica_core::genomics::RESTRICTION_ENZYMES;
use scientifica_core::integrity::{
    cohens_kappa, export_rebuttal_latex, LabEntry, PrismaDecision, RebuttalItem, ScreeningRecord,
};
use scientifica_core::physics::CODATA_CONSTANTS;

pub fn render_prisma_studio<V: 'static>(
    records: &[ScreeningRecord],
    theme: ArchivalTheme,
    cx: &mut gpui::Context<V>,
    on_vote: impl Fn(&mut V, String, PrismaDecision, &mut gpui::Context<V>) + Copy + 'static,
) -> AnyElement {
    let kappa = cohens_kappa(records);
    let included = records.iter().filter(|r| r.reviewer_b == PrismaDecision::Include).count();
    let excluded = records.iter().filter(|r| r.reviewer_b == PrismaDecision::Exclude).count();

    let mut root = div()
        .flex()
        .flex_col()
        .flex_1()
        .p_6()
        .gap_4()
        .bg(theme.void)
        .child(
            div()
                .flex()
                .items_center()
                .justify_between()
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
                                .child("Independent dual-reviewer eligibility queue with live Cohen's κ & conflict detection"),
                        ),
                )
                .child(
                    div()
                        .flex()
                        .gap_3()
                        .child(metric_pill("Cohen's κ", &format!("{:.2}", kappa.kappa), theme.accent, theme))
                        .child(metric_pill("Agreement", &format!("{:.0}%", kappa.agreement_percent), theme.sage, theme))
                        .child(metric_pill("Included", &included.to_string(), theme.sage, theme))
                        .child(metric_pill("Excluded", &excluded.to_string(), theme.terracotta, theme)),
                ),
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
                    "Landis & Koch Reliability: {} · Paired votes: {} · Conflicts: {}",
                    kappa.interpretation, kappa.paired_count, kappa.conflicts
                )),
        );

    let mut list = div().flex().flex_col().gap_2();
    for (idx, rec) in records.iter().enumerate() {
        let id_inc = rec.id.clone();
        let id_exc = rec.id.clone();
        let id_may = rec.id.clone();
        let conflict = matches!(rec.reviewer_a, PrismaDecision::Include | PrismaDecision::Exclude)
            && matches!(rec.reviewer_b, PrismaDecision::Include | PrismaDecision::Exclude)
            && rec.reviewer_a != rec.reviewer_b;

        let vote_inc = cx.listener(move |this, _, _, cx| on_vote(this, id_inc.clone(), PrismaDecision::Include, cx));
        let vote_exc = cx.listener(move |this, _, _, cx| on_vote(this, id_exc.clone(), PrismaDecision::Exclude, cx));
        let vote_may = cx.listener(move |this, _, _, cx| on_vote(this, id_may.clone(), PrismaDecision::Maybe, cx));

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
                                    if conflict { " · CONFLICT" } else { "" }
                                )),
                        ),
                )
                .child(
                    div()
                        .flex()
                        .gap_1p5()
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
    on_seal: impl Fn(&mut V, String, &mut gpui::Context<V>) + Copy + 'static,
) -> AnyElement {
    let mut root = div()
        .flex()
        .flex_col()
        .flex_1()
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
                .child(div().text_lg().text_color(theme.snow).child("Electronic Lab Notebook (SHA-256 Witnessed)"))
                .child(
                    div()
                        .text_xs()
                        .text_color(theme.stone)
                        .child("Local RFC-6234 SHA-256 content seals flag any post-seal modification immediately"),
                ),
        );

    for (idx, entry) in entries.iter().enumerate() {
        let seal_state = entry.verify_seal();
        let (badge_text, badge_color) = match seal_state {
            Some(true) => ("SHA-256 SEAL INTACT", theme.sage),
            Some(false) => ("TAMPERED POST-SEAL", theme.terracotta),
            None => ("UNSEALED DRAFT", theme.amber),
        };
        let eid = entry.id.clone();
        let seal_cb = cx.listener(move |this, _, _, cx| on_seal(this, eid.clone(), cx));
        let digest = entry
            .sealed_sha256
            .clone()
            .unwrap_or_else(|| entry.compute_digest());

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
                        .child(div().text_base().text_color(theme.snow).child(entry.title.clone()))
                        .child(
                            div()
                                .flex()
                                .items_center()
                                .gap_2()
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
                                .child(
                                    div()
                                        .id(("eln-seal", idx))
                                        .cursor_pointer()
                                        .px_2p5()
                                        .py_1()
                                        .rounded_sm()
                                        .bg(theme.snow)
                                        .text_color(theme.snow_inv)
                                        .text_xs()
                                        .on_mouse_down(MouseButton::Left, seal_cb)
                                        .child("Re-Seal SHA-256"),
                                ),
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
                        .child(format!("Digest: {} · Params: {}", &digest[..32], entry.parameters_json)),
                ),
        );
    }

    root.into_any_element()
}

pub fn render_biostats_studio(theme: ArchivalTheme) -> AnyElement {
    let welch = welch_t_test(&[12.4, 13.1, 12.8, 14.2, 13.7, 13.0], &[9.8, 10.4, 10.1, 11.0, 9.6, 10.5]);
    let studies = vec![
        MetaStudy { label: "Chen et al. 2022".into(), effect: 0.42, se: 0.14 },
        MetaStudy { label: "Patel et al. 2023".into(), effect: 0.58, se: 0.18 },
        MetaStudy { label: "Kowalski et al. 2024".into(), effect: 0.35, se: 0.11 },
        MetaStudy { label: "Nakamura et al. 2025".into(), effect: 0.49, se: 0.13 },
    ];
    let meta = dersimonian_laird(&studies);

    let mut root = div()
        .flex()
        .flex_col()
        .flex_1()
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
                        .child("100% offline Rust numerical verification (exact incomplete-beta p-values & random-effects heterogeneity)"),
                ),
        );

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
                .child(div().text_xs().text_color(theme.accent).child("WELCH TWO-SAMPLE T-TEST (BENCHMARK COHORT)"))
                .child(
                    div()
                        .flex()
                        .gap_3()
                        .child(metric_pill("Welch t", &format!("{:.3}", w.t), theme.snow, theme))
                        .child(metric_pill("df", &format!("{:.2}", w.df), theme.snow, theme))
                        .child(metric_pill("Exact p", &format!("{:.4e}", w.p_two_tailed), theme.sage, theme))
                        .child(metric_pill("Hedges' g", &format!("{:.2}", w.hedges_g), theme.accent, theme)),
                ),
        );
    }

    if let Some(m) = meta {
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
                    .child(div().text_xs().text_color(theme.accent).child("DERSIMONIAN-LAIRD RANDOM-EFFECTS FOREST PLOT"))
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
            let lo = (s.effect - 1.96 * s.se).clamp(0.0, 1.0);
            let hi = (s.effect + 1.96 * s.se).clamp(0.0, 1.0);
            let left_px = (lo * 260.0) as f32;
            let bar_w = ((hi - lo) * 260.0).max(8.0) as f32;
            let dot_px = (s.effect.clamp(0.0, 1.0) * 260.0) as f32;

            plot = plot.child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .gap_3()
                    .py_1()
                    .border_b_1()
                    .border_color(theme.soot)
                    .child(div().w(px(160.0)).text_xs().text_color(theme.snow).child(s.label.clone()))
                    .child(
                        div()
                            .relative()
                            .w(px(260.0))
                            .h(px(16.0))
                            .bg(theme.void)
                            .border_1()
                            .border_color(theme.smoke)
                            .child(
                                div()
                                    .absolute()
                                    .top(px(7.0))
                                    .left(px(left_px))
                                    .w(px(bar_w))
                                    .h(px(2.0))
                                    .bg(theme.stone),
                            )
                            .child(
                                div()
                                    .absolute()
                                    .top(px(4.0))
                                    .left(px(dot_px))
                                    .size(px(8.0))
                                    .bg(theme.accent),
                            ),
                    )
                    .child(
                        div()
                            .w(px(140.0))
                            .text_xs()
                            .text_color(theme.fog)
                            .child(format!("{:+.2} [{:+.2}, {:+.2}]", s.effect, s.effect - 1.96 * s.se, s.effect + 1.96 * s.se)),
                    ),
            );
        }

        // Pooled diamond row
        let p_lo = (m.ci_low.clamp(0.0, 1.0) * 260.0) as f32;
        let p_w = ((m.ci_high.clamp(0.0, 1.0) - m.ci_low.clamp(0.0, 1.0)) * 260.0).max(12.0) as f32;
        plot = plot.child(
            div()
                .flex()
                .items_center()
                .justify_between()
                .gap_3()
                .pt_2()
                .child(div().w(px(160.0)).text_xs().text_color(theme.accent).child("Pooled (DL-RE)"))
                .child(
                    div()
                        .relative()
                        .w(px(260.0))
                        .h(px(18.0))
                        .bg(theme.soot)
                        .child(
                            div()
                                .absolute()
                                .top(px(5.0))
                                .left(px(p_lo))
                                .w(px(p_w))
                                .h(px(8.0))
                                .bg(theme.sage),
                        ),
                )
                .child(
                    div()
                        .w(px(140.0))
                        .text_xs()
                        .text_color(theme.sage)
                        .child(format!("{:+.2} [{:+.2}, {:+.2}]", m.random_effect, m.ci_low, m.ci_high)),
                ),
        );

        root = root.child(plot);
    }

    root.into_any_element()
}

pub fn render_rebuttal_studio(items: &[RebuttalItem], theme: ArchivalTheme) -> AnyElement {
    let latex_preview = export_rebuttal_latex("Manuscript Revision", items);
    let mut root = div()
        .flex()
        .flex_col()
        .flex_1()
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
                .child(div().text_lg().text_color(theme.snow).child("Peer Review & Point-by-Point Rebuttal Studio"))
                .child(
                    div()
                        .text_xs()
                        .text_color(theme.stone)
                        .child("Track referee comments with linked BibTeX citekeys and publication-ready LaTeX output"),
                ),
        );

    for item in items {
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
                                .px_2()
                                .py_0p5()
                                .rounded_sm()
                                .border_1()
                                .border_color(theme.sage)
                                .text_xs()
                                .text_color(theme.sage)
                                .child(item.status.clone()),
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
            .child(div().text_xs().text_color(theme.stone).child("LATEX EXPORT PREVIEW"))
            .child(div().text_xs().text_color(theme.fog).child(latex_preview)),
    );

    root.into_any_element()
}

pub fn render_toolkit_studio(theme: ArchivalTheme) -> AnyElement {
    div()
        .flex()
        .flex_col()
        .flex_1()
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
                .child(div().text_lg().text_color(theme.snow).child("510+ Offline Scientific Instruments"))
                .child(
                    div()
                        .text_xs()
                        .text_color(theme.stone)
                        .child("Press ⌘K / Ctrl+K from anywhere in the workbench to evaluate formulas, units, codons, buffers, or GRIM audits instantly"),
                ),
        )
        .child(
            div()
                .flex()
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
                .child(div().text_xs().text_color(theme.accent).child("WET-LAB BUFFER QUICK REFERENCE"))
                .children(WET_LAB_BUFFERS.iter().take(6).map(|b| {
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
                                .child(format!("{} — {} (pH {:.1})", b.code, b.name, b.ph)),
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
