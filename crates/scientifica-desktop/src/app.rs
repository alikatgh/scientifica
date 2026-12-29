// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Main 3-pane Archival Reading Room GPUI Workbench for Linux, Windows & macOS.

use crate::command_palette::render_command_palette;
use crate::pdf_viewer::{CachedPdfTile, PdfTileCache};
use crate::studios::{
    render_biostats_studio, render_eln_studio, render_prisma_studio, render_rebuttal_studio,
    render_toolkit_studio,
};
use crate::theme::ArchivalTheme;
use gpui::{
    actions, div, img, prelude::*, px, Context, FocusHandle, ImageSource, KeyDownEvent,
    MouseButton, Window,
};
use scientifica_core::citations::{
    extract_repro_artifacts, format_citation, CitationStyle, Publication,
};
use scientifica_core::integrity::{LabEntry, PrismaDecision, RebuttalItem, ScreeningRecord};
use scientifica_core::storage::{PdfHighlight, ScientificaStore};
use std::path::{Path, PathBuf};
use std::sync::Arc;

actions!(scientifica, [TogglePalette, ToggleTheme, QuitApp]);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WorkspaceSection {
    Library,
    Favorites,
    ReadingQueue,
    Prisma,
    Eln,
    Biostats,
    Rebuttals,
    Toolkit,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InspectorTab {
    Metadata,
    PdfStudio,
    Citations,
}

pub struct ScientificaWorkbench {
    focus_handle: FocusHandle,
    store: ScientificaStore,
    db_path: PathBuf,
    pdf_cache: PdfTileCache,
    dark: bool,
    section: WorkspaceSection,
    inspector_tab: InspectorTab,
    publications: Vec<Publication>,
    selected_pub_id: Option<String>,
    citation_style: CitationStyle,
    prisma_records: Vec<ScreeningRecord>,
    lab_entries: Vec<LabEntry>,
    rebuttals: Vec<RebuttalItem>,
    highlights: Vec<PdfHighlight>,
    pdf_page_index: usize,
    pdf_total_pages: usize,
    pdf_zoom_px: u32,
    pinned_page_index: Option<usize>,
    current_pdf_tile: Option<Arc<CachedPdfTile>>,
    pdf_status_note: String,
    palette_open: bool,
    palette_query: String,
    toast: Option<String>,
}

impl ScientificaWorkbench {
    pub fn new(cx: &mut Context<Self>) -> Self {
        let db_path = default_db_path();
        let store = ScientificaStore::open_file(&db_path)
            .or_else(|_| ScientificaStore::open_in_memory())
            .expect("SQLite WAL initialization failed");
        let _ = store.seed_if_empty();

        let publications = store.list_publications().unwrap_or_default();
        let selected_pub_id = publications.first().map(|p| p.id.clone());
        let highlights = selected_pub_id
            .as_deref()
            .and_then(|id| store.list_highlights(id).ok())
            .unwrap_or_default();
        let prisma_records = store.list_prisma().unwrap_or_default();
        let lab_entries = store.list_lab_entries().unwrap_or_default();
        let rebuttals = store.list_rebuttals().unwrap_or_default();

        let pdf_cache = PdfTileCache::new();
        let pdf_status_note = pdf_cache.backend_label();

        Self {
            focus_handle: cx.focus_handle(),
            store,
            db_path,
            pdf_cache,
            dark: false,
            section: WorkspaceSection::Library,
            inspector_tab: InspectorTab::Metadata,
            publications,
            selected_pub_id,
            citation_style: CitationStyle::Nature,
            prisma_records,
            lab_entries,
            rebuttals,
            highlights,
            pdf_page_index: 0,
            pdf_total_pages: 1,
            pdf_zoom_px: 840,
            pinned_page_index: None,
            current_pdf_tile: None,
            pdf_status_note,
            palette_open: false,
            palette_query: String::new(),
            toast: None,
        }
    }

    pub fn focus_handle(&self) -> FocusHandle {
        self.focus_handle.clone()
    }

    fn selected_pub(&self) -> Option<&Publication> {
        let id = self.selected_pub_id.as_deref()?;
        self.publications.iter().find(|p| p.id == id)
    }

    fn select_publication(&mut self, id: String, cx: &mut Context<Self>) {
        self.selected_pub_id = Some(id.clone());
        self.highlights = self.store.list_highlights(&id).unwrap_or_default();
        self.pdf_page_index = 0;
        self.pinned_page_index = None;
        self.refresh_pdf_tile();
        cx.notify();
    }

    fn refresh_pdf_tile(&mut self) {
        self.current_pdf_tile = None;
        let pdf_path = self.selected_pub().and_then(|p| p.pdf_path.clone());
        if let Some(path_str) = pdf_path {
            let p = Path::new(&path_str);
            match self.pdf_cache.inspect(p) {
                Ok(meta) => {
                    self.pdf_total_pages = meta.page_count.max(1);
                    self.pdf_page_index = self.pdf_page_index.min(self.pdf_total_pages - 1);
                    match self
                        .pdf_cache
                        .get_or_render_page(p, self.pdf_page_index, self.pdf_zoom_px)
                    {
                        Ok(tile) => {
                            self.pdf_status_note = format!(
                                "PDFium GPU · Page {} / {} · {}×{} px",
                                self.pdf_page_index + 1,
                                self.pdf_total_pages,
                                tile.width_px,
                                tile.height_px
                            );
                            self.current_pdf_tile = Some(tile);
                        }
                        Err(e) => {
                            self.pdf_status_note = e;
                        }
                    }
                }
                Err(e) => {
                    self.pdf_status_note = e;
                }
            }
        } else {
            self.pdf_status_note = format!(
                "{} · Attach a local PDF via CLI or library record to render GPU tiles",
                self.pdf_cache.backend_label()
            );
        }
    }

    fn add_quick_highlight(&mut self, color: &str, cx: &mut Context<Self>) {
        let Some(pub_item) = self.selected_pub().cloned() else {
            return;
        };
        let quote = self
            .current_pdf_tile
            .as_ref()
            .map(|t| t.extracted_text.chars().take(120).collect::<String>())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| pub_item.title.clone());
        let hl = PdfHighlight {
            id: format!("hl-{}", chrono::Utc::now().timestamp_millis()),
            publication_id: pub_item.id.clone(),
            page_index: self.pdf_page_index,
            color: color.to_string(),
            quote,
            note: format!("Captured on p. {}", self.pdf_page_index + 1),
            created_at: chrono::Utc::now().to_rfc3339(),
        };
        let _ = self.store.add_highlight(&hl);
        self.highlights = self.store.list_highlights(&pub_item.id).unwrap_or_default();
        self.toast = Some(format!("Saved {} highlight on p. {}", color, self.pdf_page_index + 1));
        cx.notify();
    }

    fn vote_prisma(&mut self, record_id: String, decision: PrismaDecision, cx: &mut Context<Self>) {
        if let Some(rec) = self.prisma_records.iter_mut().find(|r| r.id == record_id) {
            rec.reviewer_b = decision;
            let _ = self.store.upsert_prisma(rec);
            self.toast = Some(format!("Recorded PRISMA decision: {}", decision.as_str()));
        }
        cx.notify();
    }

    fn seal_eln(&mut self, entry_id: String, cx: &mut Context<Self>) {
        if let Some(entry) = self.lab_entries.iter_mut().find(|e| e.id == entry_id) {
            let now = chrono::Utc::now().to_rfc3339();
            entry.seal(&now);
            let _ = self.store.upsert_lab_entry(entry);
            self.toast = Some("ELN entry cryptographically sealed (RFC-6234 SHA-256)".into());
        }
        cx.notify();
    }

    fn handle_key_down(&mut self, event: &KeyDownEvent, _window: &mut Window, cx: &mut Context<Self>) {
        if !self.palette_open {
            return;
        }
        let key = event.keystroke.key.as_str();
        match key {
            "escape" => {
                self.palette_open = false;
                cx.notify();
            }
            "backspace" => {
                self.palette_query.pop();
                cx.notify();
            }
            "enter" => {
                // Keep palette visible showing evaluated result
                cx.notify();
            }
            _ => {
                if !event.keystroke.modifiers.control && !event.keystroke.modifiers.platform {
                    if let Some(ref ch) = event.keystroke.key_char {
                        self.palette_query.push_str(ch);
                        cx.notify();
                    }
                }
            }
        }
    }

    fn filtered_publications(&self) -> Vec<&Publication> {
        match self.section {
            WorkspaceSection::Favorites => self.publications.iter().filter(|p| p.is_favorite).collect(),
            WorkspaceSection::ReadingQueue => self.publications.iter().filter(|p| p.in_reading_queue).collect(),
            _ => self.publications.iter().collect(),
        }
    }

    fn render_sidebar(&self, theme: ArchivalTheme, cx: &mut Context<Self>) -> impl IntoElement {
        let nav_items: &[(&str, WorkspaceSection, usize)] = &[
            ("All Literature", WorkspaceSection::Library, self.publications.len()),
            (
                "Favorites",
                WorkspaceSection::Favorites,
                self.publications.iter().filter(|p| p.is_favorite).count(),
            ),
            (
                "Reading Queue",
                WorkspaceSection::ReadingQueue,
                self.publications.iter().filter(|p| p.in_reading_queue).count(),
            ),
        ];

        let studios: &[(&str, WorkspaceSection)] = &[
            ("PRISMA 2020", WorkspaceSection::Prisma),
            ("Lab Notebook (ELN)", WorkspaceSection::Eln),
            ("Biostats & Forest", WorkspaceSection::Biostats),
            ("Peer Rebuttals", WorkspaceSection::Rebuttals),
            ("510+ Toolkit", WorkspaceSection::Toolkit),
        ];

        let mut bar = div()
            .w(px(224.0))
            .h_full()
            .bg(theme.soot)
            .border_r_1()
            .border_color(theme.smoke)
            .flex()
            .flex_col()
            .justify_between()
            .p_3();

        let mut top = div().flex().flex_col().gap_1();
        top = top.child(
            div()
                .px_2()
                .pb_2()
                .text_xs()
                .text_color(theme.stone)
                .child("LIBRARY"),
        );

        for (idx, (label, sec, count)) in nav_items.iter().enumerate() {
            let active = self.section == *sec;
            let target = *sec;
            top = top.child(
                div()
                    .id(("nav-lib", idx))
                    .cursor_pointer()
                    .px_2p5()
                    .py_1p5()
                    .rounded_sm()
                    .bg(if active { theme.onyx } else { theme.soot })
                    .border_1()
                    .border_color(if active { theme.smoke } else { theme.soot })
                    .on_mouse_down(
                        MouseButton::Left,
                        cx.listener(move |this, _, _, cx| {
                            this.section = target;
                            cx.notify();
                        }),
                    )
                    .flex()
                    .items_center()
                    .justify_between()
                    .child(
                        div()
                            .text_xs()
                            .text_color(if active { theme.snow } else { theme.fog })
                            .child(*label),
                    )
                    .child(div().text_xs().text_color(theme.stone).child(count.to_string())),
            );
        }

        top = top.child(
            div()
                .px_2()
                .pt_4()
                .pb_2()
                .text_xs()
                .text_color(theme.stone)
                .child("RESEARCH STUDIOS"),
        );

        for (idx, (label, sec)) in studios.iter().enumerate() {
            let active = self.section == *sec;
            let target = *sec;
            top = top.child(
                div()
                    .id(("nav-studio", idx))
                    .cursor_pointer()
                    .px_2p5()
                    .py_1p5()
                    .rounded_sm()
                    .bg(if active { theme.onyx } else { theme.soot })
                    .border_1()
                    .border_color(if active { theme.smoke } else { theme.soot })
                    .on_mouse_down(
                        MouseButton::Left,
                        cx.listener(move |this, _, _, cx| {
                            this.section = target;
                            cx.notify();
                        }),
                    )
                    .child(
                        div()
                            .text_xs()
                            .text_color(if active { theme.accent } else { theme.fog })
                            .child(*label),
                    ),
            );
        }

        let footer = div()
            .pt_3()
            .border_t_1()
            .border_color(theme.smoke)
            .flex()
            .flex_col()
            .gap_1()
            .child(div().text_xs().text_color(theme.stone).child("AULENOR GPUI + PDFIUM"))
            .child(
                div()
                    .text_xs()
                    .text_color(theme.fog)
                    .child(format!("Core v{} · Apache-2.0", scientifica_core::ENGINE_VERSION)),
            );

        bar = bar.child(top).child(footer);
        bar
    }

    fn render_library_split(&self, theme: ArchivalTheme, cx: &mut Context<Self>) -> impl IntoElement {
        let items = self.filtered_publications();

        // Middle pane: Quiet manuscript list
        let mut list_pane = div()
            .w(px(340.0))
            .h_full()
            .bg(theme.void)
            .border_r_1()
            .border_color(theme.smoke)
            .flex()
            .flex_col()
            .p_3()
            .gap_2();

        list_pane = list_pane.child(
            div()
                .px_1()
                .pb_1()
                .text_xs()
                .text_color(theme.stone)
                .child(format!("{} PUBLICATIONS · SQLITE WAL+FTS5", items.len())),
        );

        for (idx, p) in items.iter().enumerate() {
            let selected = self.selected_pub_id.as_deref() == Some(p.id.as_str());
            let pid = p.id.clone();
            list_pane = list_pane.child(
                div()
                    .id(("pub-row", idx))
                    .cursor_pointer()
                    .p_3()
                    .rounded_sm()
                    .bg(if selected { theme.onyx } else { theme.void })
                    .border_1()
                    .border_color(if selected { theme.accent } else { theme.smoke })
                    .on_mouse_down(
                        MouseButton::Left,
                        cx.listener(move |this, _, _, cx| this.select_publication(pid.clone(), cx)),
                    )
                    .flex()
                    .flex_col()
                    .gap_1()
                    .child(div().text_sm().text_color(theme.snow).child(p.title.clone()))
                    .child(
                        div()
                            .text_xs()
                            .text_color(theme.fog)
                            .child(format!("{} · {} ({})", p.authors_short(), p.venue, p.year)),
                    )
                    .child(
                        div()
                            .text_xs()
                            .text_color(theme.stone)
                            .child(format!("\\cite{{{}}}", p.citekey)),
                    ),
            );
        }

        // Right pane: Reading Room Inspector & PDFium Studio
        let inspector = self.render_inspector(theme, cx);

        div().flex().flex_1().h_full().child(list_pane).child(inspector)
    }

    fn render_inspector(&self, theme: ArchivalTheme, cx: &mut Context<Self>) -> impl IntoElement {
        let mut pane = div()
            .flex()
            .flex_col()
            .flex_1()
            .h_full()
            .bg(theme.onyx)
            .p_6()
            .gap_4();

        let Some(p) = self.selected_pub() else {
            return pane.child(
                div()
                    .text_sm()
                    .text_color(theme.stone)
                    .child("Select a publication from the library to inspect metadata, citations, or PDF pages."),
            );
        };

        // Tab strip
        let tabs: &[(&str, InspectorTab)] = &[
            ("01 Reading Brief", InspectorTab::Metadata),
            ("02 PDFium Studio", InspectorTab::PdfStudio),
            ("03 8-Style Citations", InspectorTab::Citations),
        ];

        let mut tab_row = div().flex().gap_2().pb_3().border_b_1().border_color(theme.smoke);
        for (idx, (label, tab)) in tabs.iter().enumerate() {
            let active = self.inspector_tab == *tab;
            let target = *tab;
            tab_row = tab_row.child(
                div()
                    .id(("insp-tab", idx))
                    .cursor_pointer()
                    .px_3()
                    .py_1()
                    .rounded_sm()
                    .border_1()
                    .border_color(if active { theme.snow } else { theme.smoke })
                    .bg(if active { theme.snow } else { theme.void })
                    .text_xs()
                    .text_color(if active { theme.snow_inv } else { theme.fog })
                    .on_mouse_down(
                        MouseButton::Left,
                        cx.listener(move |this, _, _, cx| {
                            this.inspector_tab = target;
                            if target == InspectorTab::PdfStudio {
                                this.refresh_pdf_tile();
                            }
                            cx.notify();
                        }),
                    )
                    .child(*label),
            );
        }

        pane = pane
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap_1()
                    .child(div().text_lg().text_color(theme.snow).child(p.title.clone()))
                    .child(
                        div()
                            .text_xs()
                            .text_color(theme.stone)
                            .child(format!(
                                "{} · {} {} ({}) · DOI: {}",
                                p.authors.join(", "),
                                p.venue,
                                p.volume,
                                p.year,
                                if p.doi.is_empty() { "—" } else { &p.doi }
                            )),
                    ),
            )
            .child(tab_row);

        match self.inspector_tab {
            InspectorTab::Metadata => {
                let artifacts = extract_repro_artifacts(&p.abstract_text);
                pane = pane
                    .child(
                        div()
                            .p_4()
                            .rounded_sm()
                            .bg(theme.void)
                            .border_1()
                            .border_color(theme.smoke)
                            .flex()
                            .flex_col()
                            .gap_1p5()
                            .child(div().text_xs().text_color(theme.accent).child("ABSTRACT"))
                            .child(div().text_sm().text_color(theme.fog).child(p.abstract_text.clone())),
                    )
                    .child(
                        div()
                            .p_4()
                            .rounded_sm()
                            .bg(theme.void)
                            .border_1()
                            .border_color(theme.smoke)
                            .flex()
                            .flex_col()
                            .gap_1p5()
                            .child(div().text_xs().text_color(theme.stone).child("RESEARCHER NOTES"))
                            .child(div().text_sm().text_color(theme.fog).child(p.notes.clone())),
                    );

                if !artifacts.is_empty() {
                    pane = pane.child(
                        div()
                            .p_3()
                            .rounded_sm()
                            .bg(theme.soot)
                            .border_1()
                            .border_color(theme.smoke)
                            .flex()
                            .flex_col()
                            .gap_1()
                            .child(div().text_xs().text_color(theme.sage).child("EXTRACTED REPRODUCIBILITY ARTIFACTS"))
                            .children(artifacts.into_iter().map(|a| {
                                div()
                                    .text_xs()
                                    .text_color(theme.snow)
                                    .child(format!("{} → {}", a.kind, a.identifier))
                            })),
                    );
                }
            }
            InspectorTab::PdfStudio => {
                let zoom_minus = cx.listener(|this, _, _, cx| {
                    this.pdf_zoom_px = this.pdf_zoom_px.saturating_sub(120).max(480);
                    this.refresh_pdf_tile();
                    cx.notify();
                });
                let zoom_plus = cx.listener(|this, _, _, cx| {
                    this.pdf_zoom_px = (this.pdf_zoom_px + 120).min(1600);
                    this.refresh_pdf_tile();
                    cx.notify();
                });
                let prev_page = cx.listener(|this, _, _, cx| {
                    this.pdf_page_index = this.pdf_page_index.saturating_sub(1);
                    this.refresh_pdf_tile();
                    cx.notify();
                });
                let next_page = cx.listener(|this, _, _, cx| {
                    if this.pdf_page_index + 1 < this.pdf_total_pages {
                        this.pdf_page_index += 1;
                    }
                    this.refresh_pdf_tile();
                    cx.notify();
                });
                let pin_toggle = cx.listener(|this, _, _, cx| {
                    this.pinned_page_index = if this.pinned_page_index.is_some() {
                        None
                    } else {
                        Some(this.pdf_page_index)
                    };
                    cx.notify();
                });
                let hl_amber = cx.listener(|this, _, _, cx| this.add_quick_highlight("amber", cx));
                let hl_sage = cx.listener(|this, _, _, cx| this.add_quick_highlight("sage", cx));

                pane = pane.child(
                    div()
                        .flex()
                        .items_center()
                        .justify_between()
                        .p_2()
                        .rounded_sm()
                        .bg(theme.soot)
                        .border_1()
                        .border_color(theme.smoke)
                        .child(
                            div()
                                .flex()
                                .gap_1p5()
                                .child(tool_btn("pdf-prev", "← Prev", theme, prev_page))
                                .child(tool_btn("pdf-next", "Next →", theme, next_page))
                                .child(tool_btn("pdf-zminus", "−", theme, zoom_minus))
                                .child(tool_btn("pdf-zplus", "+", theme, zoom_plus))
                                .child(tool_btn(
                                    "pdf-pin",
                                    if self.pinned_page_index.is_some() { "Unpin Peek" } else { "Pin Page Peek" },
                                    theme,
                                    pin_toggle,
                                )),
                        )
                        .child(
                            div()
                                .flex()
                                .gap_1p5()
                                .child(tool_btn("hl-amber", "+ Amber Highlight", theme, hl_amber))
                                .child(tool_btn("hl-sage", "+ Sage Highlight", theme, hl_sage)),
                        ),
                );

                if let Some(tile) = &self.current_pdf_tile {
                    pane = pane.child(
                        div()
                            .flex()
                            .justify_center()
                            .p_4()
                            .rounded_sm()
                            .bg(theme.void)
                            .border_1()
                            .border_color(theme.smoke)
                            .child(
                                img(ImageSource::Render(Arc::clone(&tile.image)))
                                    .w(px((tile.width_px as f32).min(760.0))),
                            ),
                    );
                } else {
                    pane = pane.child(
                        div()
                            .p_6()
                            .rounded_sm()
                            .bg(theme.void)
                            .border_1()
                            .border_color(theme.smoke)
                            .flex()
                            .flex_col()
                            .gap_2()
                            .child(div().text_xs().text_color(theme.accent).child("PDFIUM GPU PAGE ENGINE (APACHE-2.0 / BSD-3)"))
                            .child(div().text_sm().text_color(theme.snow).child(self.pdf_status_note.clone()))
                            .child(
                                div()
                                    .text_xs()
                                    .text_color(theme.stone)
                                    .child("Set PDFIUM_PATH or bundle libpdfium.so / pdfium.dll beside scientifica-desktop for 120 FPS Vulkan/DX12 PDF tile rasterization."),
                            ),
                    );
                }

                if !self.highlights.is_empty() {
                    pane = pane.child(
                        div()
                            .p_3()
                            .rounded_sm()
                            .bg(theme.void)
                            .border_1()
                            .border_color(theme.smoke)
                            .flex()
                            .flex_col()
                            .gap_1()
                            .child(
                                div()
                                    .text_xs()
                                    .text_color(theme.stone)
                                    .child(format!("PERSISTED HIGHLIGHTS ({})", self.highlights.len())),
                            )
                            .children(self.highlights.iter().take(4).map(|h| {
                                div()
                                    .text_xs()
                                    .text_color(theme.fog)
                                    .child(format!("[p. {} · {}] {}", h.page_index + 1, h.color, h.quote))
                            })),
                    );
                }
            }
            InspectorTab::Citations => {
                let mut style_bar = div().flex().flex_wrap().gap_1p5();
                for (idx, st) in CitationStyle::all().iter().enumerate() {
                    let active = &self.citation_style == st;
                    let chosen = st.clone();
                    style_bar = style_bar.child(
                        div()
                            .id(("cite-style", idx))
                            .cursor_pointer()
                            .px_2p5()
                            .py_1()
                            .rounded_sm()
                            .border_1()
                            .border_color(if active { theme.accent } else { theme.smoke })
                            .bg(if active { theme.accent } else { theme.void })
                            .text_xs()
                            .text_color(if active { theme.snow_inv } else { theme.fog })
                            .on_mouse_down(
                                MouseButton::Left,
                                cx.listener(move |this, _, _, cx| {
                                    this.citation_style = chosen.clone();
                                    cx.notify();
                                }),
                            )
                            .child(st.label()),
                    );
                }

                let formatted = format_citation(p, &self.citation_style);
                let bib = scientifica_core::citations::export_bibtex(std::slice::from_ref(p));

                pane = pane
                    .child(style_bar)
                    .child(
                        div()
                            .p_4()
                            .rounded_sm()
                            .bg(theme.void)
                            .border_1()
                            .border_color(theme.smoke)
                            .flex()
                            .flex_col()
                            .gap_1()
                            .child(div().text_xs().text_color(theme.accent).child(self.citation_style.label()))
                            .child(div().text_sm().text_color(theme.snow).child(formatted)),
                    )
                    .child(
                        div()
                            .p_4()
                            .rounded_sm()
                            .bg(theme.soot)
                            .border_1()
                            .border_color(theme.smoke)
                            .flex()
                            .flex_col()
                            .gap_1()
                            .child(div().text_xs().text_color(theme.stone).child("BIBTEX"))
                            .child(div().text_xs().text_color(theme.fog).child(bib)),
                    );
            }
        }

        pane
    }
}

impl Render for ScientificaWorkbench {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = ArchivalTheme::for_mode(self.dark);

        let topbar = div()
            .h(px(46.0))
            .w_full()
            .px_4()
            .bg(theme.void)
            .border_b_1()
            .border_color(theme.smoke)
            .flex()
            .items_center()
            .justify_between()
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap_2p5()
                    .child(div().text_sm().text_color(theme.snow).child("SCIENTIFICA"))
                    .child(
                        div()
                            .px_2()
                            .py_0p5()
                            .rounded_sm()
                            .bg(theme.soot)
                            .border_1()
                            .border_color(theme.smoke)
                            .text_xs()
                            .text_color(theme.stone)
                            .child("GPUI · LINUX / WINDOWS / MACOS"),
                    ),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap_2()
                    .child(
                        div()
                            .id("open-palette-btn")
                            .cursor_pointer()
                            .px_3()
                            .py_1()
                            .rounded_sm()
                            .bg(theme.onyx)
                            .border_1()
                            .border_color(theme.smoke)
                            .text_xs()
                            .text_color(theme.fog)
                            .on_mouse_down(
                                MouseButton::Left,
                                cx.listener(|this, _, _, cx| {
                                    this.palette_open = !this.palette_open;
                                    cx.notify();
                                }),
                            )
                            .child("⌘K / Ctrl+K  510+ Scientific Tools…"),
                    )
                    .child(
                        div()
                            .id("theme-toggle-btn")
                            .cursor_pointer()
                            .px_2p5()
                            .py_1()
                            .rounded_sm()
                            .bg(theme.soot)
                            .border_1()
                            .border_color(theme.smoke)
                            .text_xs()
                            .text_color(theme.snow)
                            .on_mouse_down(
                                MouseButton::Left,
                                cx.listener(|this, _, _, cx| {
                                    this.dark = !this.dark;
                                    cx.notify();
                                }),
                            )
                            .child(if self.dark { "Light" } else { "Dark" }),
                    ),
            );

        let body_content = match self.section {
            WorkspaceSection::Library
            | WorkspaceSection::Favorites
            | WorkspaceSection::ReadingQueue => self.render_library_split(theme, cx).into_any_element(),
            WorkspaceSection::Prisma => render_prisma_studio(
                &self.prisma_records,
                theme,
                cx,
                |this, id, dec, cx| this.vote_prisma(id, dec, cx),
            ),
            WorkspaceSection::Eln => render_eln_studio(&self.lab_entries, theme, cx, |this, id, cx| {
                this.seal_eln(id, cx)
            }),
            WorkspaceSection::Biostats => render_biostats_studio(theme),
            WorkspaceSection::Rebuttals => render_rebuttal_studio(&self.rebuttals, theme),
            WorkspaceSection::Toolkit => render_toolkit_studio(theme),
        };

        let statusbar = div()
            .h(px(28.0))
            .w_full()
            .px_4()
            .bg(theme.soot)
            .border_t_1()
            .border_color(theme.smoke)
            .flex()
            .items_center()
            .justify_between()
            .text_xs()
            .text_color(theme.stone)
            .child(format!(
                "Local SQLite WAL: {} · {} papers",
                self.db_path.display(),
                self.publications.len()
            ))
            .child(
                self.toast
                    .clone()
                    .unwrap_or_else(|| {
                        let mode = if self.pdf_cache.is_pdfium_active() {
                            "PDFium GPU Active"
                        } else {
                            "Structural Fallback"
                        };
                        format!("PDF Engine: {} ({})", mode, self.pdf_cache.backend_label())
                    }),
            );

        let mut root = div()
            .relative()
            .track_focus(&self.focus_handle)
            .on_key_down(cx.listener(Self::handle_key_down))
            .on_action(cx.listener(|this, _: &TogglePalette, _, cx| {
                this.palette_open = !this.palette_open;
                cx.notify();
            }))
            .on_action(cx.listener(|this, _: &ToggleTheme, _, cx| {
                this.dark = !this.dark;
                cx.notify();
            }))
            .on_action(|_: &QuitApp, _, cx| cx.quit())
            .size_full()
            .flex()
            .flex_col()
            .bg(theme.void)
            .text_color(theme.snow)
            .child(topbar)
            .child(
                div()
                    .flex()
                    .flex_1()
                    .w_full()
                    .overflow_hidden()
                    .child(self.render_sidebar(theme, cx))
                    .child(body_content),
            )
            .child(statusbar);

        if self.palette_open {
            root = root.child(render_command_palette(
                &self.palette_query,
                theme,
                cx,
                |this, cx| {
                    this.palette_open = false;
                    cx.notify();
                },
                |this, sample, cx| {
                    this.palette_query = sample;
                    cx.notify();
                },
            ));
        }

        root
    }
}

fn tool_btn(
    id: &'static str,
    label: &'static str,
    theme: ArchivalTheme,
    cb: impl Fn(&gpui::MouseDownEvent, &mut Window, &mut gpui::App) + 'static,
) -> impl IntoElement {
    div()
        .id(id)
        .cursor_pointer()
        .px_2()
        .py_1()
        .rounded_sm()
        .bg(theme.onyx)
        .border_1()
        .border_color(theme.smoke)
        .text_xs()
        .text_color(theme.snow)
        .on_mouse_down(MouseButton::Left, cb)
        .child(label)
}

fn default_db_path() -> PathBuf {
    if let Ok(home) = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")) {
        PathBuf::from(home).join(".scientifica").join("library.sqlite3")
    } else {
        PathBuf::from("scientifica-library.sqlite3")
    }
}
