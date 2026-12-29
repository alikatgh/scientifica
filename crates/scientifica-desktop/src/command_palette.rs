// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Quiet ⌘K / Ctrl+K Scientific Omni-Palette modal rendered natively in GPUI.

use crate::theme::ArchivalTheme;
use gpui::{div, prelude::*, px, AnyElement, MouseButton, SharedString};
use scientifica_core::omni::{evaluate_omni_query, OMNI_STARTER_COMMANDS};

pub fn render_command_palette<V: 'static>(
    query: &str,
    theme: ArchivalTheme,
    cx: &mut gpui::Context<V>,
    on_close: impl Fn(&mut V, &mut gpui::Context<V>) + 'static,
    on_pick_sample: impl Fn(&mut V, String, &mut gpui::Context<V>) + Copy + 'static,
) -> AnyElement {
    let answer = evaluate_omni_query(query);
    let q_lower = query.trim().to_lowercase();
    let matching: Vec<_> = OMNI_STARTER_COMMANDS
        .iter()
        .filter(|c| {
            q_lower.is_empty()
                || c.title.to_lowercase().contains(&q_lower)
                || c.category.to_lowercase().contains(&q_lower)
                || c.sample_query.to_lowercase().contains(&q_lower)
        })
        .take(7)
        .collect();

    let display_query: SharedString = if query.is_empty() {
        "Type a scientific query: 532 nm to eV · MW CuSO4·5H2O · grim 3.45 18 · buffer PBS · hbar".into()
    } else {
        format!("{}|", query).into()
    };

    let close_cb = cx.listener(move |this, _, _window, cx| {
        on_close(this, cx);
    });

    let mut card = div()
        .w(px(640.0))
        .max_h(px(540.0))
        .bg(theme.onyx)
        .border_1()
        .border_color(theme.smoke)
        .rounded_md()
        .shadow_lg()
        .flex()
        .flex_col()
        .overflow_hidden()
        // Header / Live input bar
        .child(
            div()
                .flex()
                .items_center()
                .justify_between()
                .px_4()
                .py_3()
                .border_b_1()
                .border_color(theme.smoke)
                .bg(theme.soot)
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap_2()
                        .child(
                            div()
                                .px_1p5()
                                .py_0p5()
                                .rounded_sm()
                                .bg(theme.snow)
                                .text_color(theme.snow_inv)
                                .text_xs()
                                .child("⌘K"),
                        )
                        .child(
                            div()
                                .text_sm()
                                .text_color(if query.is_empty() { theme.stone } else { theme.snow })
                                .child(display_query),
                        ),
                )
                .child(
                    div()
                        .id("palette-close-btn")
                        .cursor_pointer()
                        .px_2()
                        .py_0p5()
                        .rounded_sm()
                        .border_1()
                        .border_color(theme.smoke)
                        .text_xs()
                        .text_color(theme.stone)
                        .on_mouse_down(MouseButton::Left, close_cb)
                        .child("ESC"),
                ),
        );

    // Pinned live answer card
    if let Some(ans) = answer {
        card = card.child(
            div()
                .mx_4()
                .mt_3()
                .p_3()
                .rounded_sm()
                .bg(theme.void)
                .border_1()
                .border_color(theme.accent)
                .flex()
                .flex_col()
                .gap_1()
                .child(
                    div()
                        .text_xs()
                        .text_color(theme.accent)
                        .child(ans.category),
                )
                .child(
                    div()
                        .text_base()
                        .text_color(theme.snow)
                        .child(ans.headline),
                )
                .child(
                    div()
                        .text_xs()
                        .text_color(theme.fog)
                        .child(ans.detail),
                ),
        );
    }

    // Starter & filtered capability list
    let mut list = div().flex().flex_col().p_3().gap_1();
    list = list.child(
        div()
            .px_2()
            .pb_1()
            .text_xs()
            .text_color(theme.stone)
            .child("OFFLINE SCIENTIFIC INSTRUMENTS (CLICK TO RUN OR TYPE DIRECTLY)"),
    );

    for (idx, item) in matching.iter().enumerate() {
        let sample = item.sample_query.to_string();
        let pick_cb = cx.listener(move |this, _, _window, cx| {
            on_pick_sample(this, sample.clone(), cx);
        });
        list = list.child(
            div()
                .id(("omni-item", idx))
                .cursor_pointer()
                .px_3()
                .py_2()
                .rounded_sm()
                .border_1()
                .border_color(theme.smoke)
                .bg(theme.void)
                .hover(|s| s.bg(theme.soot))
                .on_mouse_down(MouseButton::Left, pick_cb)
                .flex()
                .items_center()
                .justify_between()
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .gap_0p5()
                        .child(div().text_sm().text_color(theme.snow).child(item.title))
                        .child(div().text_xs().text_color(theme.stone).child(item.subtitle)),
                )
                .child(
                    div()
                        .px_2()
                        .py_0p5()
                        .rounded_sm()
                        .bg(theme.soot)
                        .text_xs()
                        .text_color(theme.accent)
                        .child(item.sample_query),
                ),
        );
    }

    card = card.child(list);

    // Full-window calm scrim
    div()
        .absolute()
        .top_0()
        .left_0()
        .size_full()
        .bg(gpui::rgba(0x12161d88))
        .flex()
        .items_start()
        .justify_center()
        .pt(px(84.0))
        .child(card)
        .into_any_element()
}
