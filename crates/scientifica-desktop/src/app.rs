// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Main 3-pane Archival Reading Room GPUI Workbench for Linux, Windows & macOS:
// Scrollable panes, native file picker PDFium attachment, side-by-side Pin Page Peek, 5-color highlights,
// live FTS5 search, clipboard integration, BibTeX paste import, full keyboard navigation & persisted preferences.

use crate::command_palette::render_command_palette;
use crate::pdf_viewer::{CachedPdfTile, PdfTileCache};
use crate::studios::{
    render_biostats_studio, render_eln_studio, render_prisma_studio, render_rebuttal_studio,
    render_toolkit_studio, BiostatsCohortPreset,
};
use crate::theme::ArchivalTheme;
use gpui::{
    actions, div, img, prelude::*, px, ClipboardItem, Context, FocusHandle, ImageSource,
    KeyDownEvent, MouseButton, PathPromptOptions, Window,
};
use scientifica_core::citations::{
    export_bibtex, extract_repro_artifacts, format_citation, parse_bibtex, CitationStyle,
    Publication,
};
use scientifica_core::integrity::{LabEntry, PrismaDecision, RebuttalItem, ScreeningRecord};
use scientifica_core::legacy_parity::{
    build_ai_context_bundle, build_source_provenance, import_zotero_into_store,
};
use scientifica_core::manuscript::{audit_double_blind, statcheck_text, StatCheckStatus};
use scientifica_core::omni::evaluate_omni_query;
use scientifica_core::pdf_pro::{
    apply_bates_and_footer_pdf, apply_watermark_pdf, audit_pdf_bytes, auto_toc_pdf,
    compute_pdf_stats, crop_pdf_margins, diff_pdf_files, embed_pdf_outlines,
    export_annotations_xfdf, export_diff_summary_markdown, export_pdf_references_bibtex,
    export_referee_summary_markdown, extract_pdf_references, merge_pdfs, optimize_pdf,
    organize_pdf_pages, preflight_pdf, render_formatted_report_pdf, rotate_pdf_pages,
    split_pdf_pages, strip_pdf_metadata_double_blind, AnnotationKind, MarkupColor, PageRemapOp,
    PdfOutlineEntry, PdfProAnnotation,
};
use scientifica_core::sci_files::{inspect_scientific_bytes, ScientificFileKind};
use scientifica_core::storage::{PdfHighlight, ScientificaStore};
use std::path::{Path, PathBuf};
use std::sync::Arc;

actions!(scientifica, [TogglePalette, ToggleSearch, ToggleTheme, QuitApp]);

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
    search_active: bool,
    search_query: String,
    selected_pub_id: Option<String>,
    citation_style: CitationStyle,
    biostats_preset: BiostatsCohortPreset,
    prisma_records: Vec<ScreeningRecord>,
    lab_entries: Vec<LabEntry>,
    rebuttals: Vec<RebuttalItem>,
    highlights: Vec<PdfHighlight>,
    pdf_page_index: usize,
    pdf_total_pages: usize,
    pdf_zoom_px: u32,
    pinned_page_index: Option<usize>,
    bookmarked_pages: Vec<usize>,
    current_pdf_tile: Option<Arc<CachedPdfTile>>,
    pinned_pdf_tile: Option<Arc<CachedPdfTile>>,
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

        let dark = store
            .get_meta("theme")
            .ok()
            .flatten()
            .map(|v| v == "dark")
            .unwrap_or(false);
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
            dark,
            section: WorkspaceSection::Library,
            inspector_tab: InspectorTab::Metadata,
            publications,
            search_active: false,
            search_query: String::new(),
            selected_pub_id,
            citation_style: CitationStyle::Nature,
            biostats_preset: BiostatsCohortPreset::ClinicalPositive,
            prisma_records,
            lab_entries,
            rebuttals,
            highlights,
            pdf_page_index: 0,
            pdf_total_pages: 1,
            pdf_zoom_px: 840,
            pinned_page_index: None,
            bookmarked_pages: Vec::new(),
            current_pdf_tile: None,
            pinned_pdf_tile: None,
            pdf_status_note,
            palette_open: false,
            palette_query: String::new(),
            toast: None,
        }
    }

    /// Launch GPUI Desktop with OS-passed file paths (Linux .desktop / Windows Explorer double-click / CLI args).
    pub fn new_with_files(
        cx: &mut Context<Self>,
        initial_files: Vec<PathBuf>,
        mut window: Option<&mut Window>,
    ) -> Self {
        let mut wb = Self::new(cx);
        for path in initial_files {
            wb.open_external_file(&path, window.as_deref_mut());
        }
        wb
    }

    pub fn connect_sync_uri(&mut self, uri: &str) {
        let now_iso = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();
        match scientifica_core::sync::connect_sync_vault_from_pairing(&self.store, uri) {
            Ok(_) => match scientifica_core::sync::sync_store_now(&self.store, &now_iso) {
                Ok(out) => {
                    self.reload_publications();
                    self.toast = Some(format!(
                        "Synced '{}' (rev {} · {} papers · {} devices)",
                        out.vault_name, out.revision, out.publications_synced, out.device_count
                    ));
                }
                Err(e) => {
                    self.toast = Some(format!("Connected vault, sync deferred: {}", e));
                }
            },
            Err(e) => {
                self.toast = Some(format!("Invalid sync URI: {}", e));
            }
        }
    }

    pub fn sync_now_or_init(&mut self) {
        let now_iso = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();
        if scientifica_core::sync::load_sync_config(&self.store).is_none() {
            match scientifica_core::sync::create_sync_vault(
                &self.store,
                "Personal Research Vault",
                scientifica_core::sync::DEFAULT_SYNC_SERVER,
            ) {
                Ok(cfg) => {
                    let uri = scientifica_core::sync::build_pairing_uri(
                        &cfg.vault_id,
                        &cfg.sync_secret,
                        &cfg.server_url,
                    );
                    if let Ok(out) = scientifica_core::sync::sync_store_now(&self.store, &now_iso) {
                        self.reload_publications();
                        self.toast = Some(format!(
                            "Vault created (rev {}). Pair URI: {}",
                            out.revision, uri
                        ));
                    } else {
                        self.toast = Some(format!("Vault created. Pair URI: {}", uri));
                    }
                }
                Err(e) => {
                    self.toast = Some(format!("Sync setup failed: {}", e));
                }
            }
            return;
        }
        match scientifica_core::sync::sync_store_now(&self.store, &now_iso) {
            Ok(out) => {
                self.reload_publications();
                self.toast = Some(format!(
                    "Synced '{}' (rev {} · {} papers · {} devices)",
                    out.vault_name, out.revision, out.publications_synced, out.device_count
                ));
            }
            Err(e) => {
                self.toast = Some(format!("Sync failed: {}", e));
            }
        }
    }

    pub fn open_external_file(&mut self, path: &Path, window: Option<&mut Window>) {
        let fname = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("document");
        if fname.to_lowercase().ends_with(".sqlite") || fname.to_lowercase().ends_with(".sqlite3") {
            match import_zotero_into_store(&self.store, path) {
                Ok(rep) => {
                    self.reload_publications();
                    self.toast = Some(format!(
                        "Imported Zotero SQLite: {} papers, {} highlights, {} collections",
                        rep.publications.len(),
                        rep.highlights.len(),
                        rep.collections.len()
                    ));
                }
                Err(e) => {
                    self.toast = Some(format!("SQLite import skipped: {}", e));
                }
            }
            return;
        }
        let Ok(bytes) = std::fs::read(path) else {
            self.toast = Some(format!("Could not read {}", path.display()));
            return;
        };
        let report = inspect_scientific_bytes(fname, &bytes);
        match report.kind {
            ScientificFileKind::Pdf => {
                let stem = path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("Local PDF")
                    .replace(['_', '-'], " ");
                let pub_id = format!("local-pdf-{}", chrono::Utc::now().timestamp_millis());
                let pub_item = Publication {
                    id: pub_id.clone(),
                    citekey: stem
                        .chars()
                        .filter(|c| c.is_ascii_alphanumeric())
                        .take(18)
                        .collect::<String>()
                        .to_lowercase(),
                    title: stem,
                    authors: vec!["Local PDF".into()],
                    year: 2027,
                    venue: "Local Document".into(),
                    volume: String::new(),
                    pages: String::new(),
                    doi: String::new(),
                    arxiv_id: String::new(),
                    abstract_text: report.summary.clone(),
                    notes: String::new(),
                    tags: vec!["local-pdf".into()],
                    pdf_path: Some(path.display().to_string()),
                    is_favorite: false,
                    in_reading_queue: false,
                    is_retracted: false,
                    added_at: chrono::Utc::now().to_rfc3339(),
                };
                let _ = self.store.upsert_publication(&pub_item);
                self.reload_publications();
                self.selected_pub_id = Some(pub_id);
                self.section = WorkspaceSection::Library;
                self.refresh_pdf_tile(window);
                self.toast = Some(format!("Opened PDF natively: {}", report.summary));
            }
            ScientificFileKind::Bibliography => {
                let txt = String::from_utf8_lossy(&bytes);
                let parsed = if report.extension == "ris" {
                    scientifica_core::citations::parse_ris(&txt)
                } else {
                    parse_bibtex(&txt)
                };
                let count = parsed.len();
                for p in parsed {
                    let _ = self.store.upsert_publication(&p);
                }
                self.reload_publications();
                self.toast = Some(format!("Imported {} reference(s) from {}", count, fname));
            }
            _ => {
                self.toast = Some(format!("Inspected {}: {}", fname, report.summary));
            }
        }
    }

    pub fn focus_handle(&self) -> FocusHandle {
        self.focus_handle.clone()
    }

    fn reload_publications(&mut self) {
        self.publications = if self.search_query.trim().is_empty() {
            self.store.list_publications().unwrap_or_default()
        } else {
            self.store
                .search_publications(&self.search_query)
                .unwrap_or_default()
        };
        self.ensure_valid_selection();
    }

    fn ensure_valid_selection(&mut self) {
        let visible_ids: Vec<String> = self
            .filtered_publications()
            .iter()
            .map(|p| p.id.clone())
            .collect();
        let still_visible = self
            .selected_pub_id
            .as_ref()
            .map(|id| visible_ids.contains(id))
            .unwrap_or(false);
        if !still_visible {
            self.selected_pub_id = visible_ids.into_iter().next();
            self.highlights = self
                .selected_pub_id
                .as_deref()
                .and_then(|id| self.store.list_highlights(id).ok())
                .unwrap_or_default();
        }
    }

    fn selected_pub(&self) -> Option<&Publication> {
        let id = self.selected_pub_id.as_deref()?;
        self.publications.iter().find(|p| p.id == id)
    }

    fn select_publication(&mut self, id: String, window: Option<&mut Window>, cx: &mut Context<Self>) {
        self.selected_pub_id = Some(id.clone());
        self.highlights = self.store.list_highlights(&id).unwrap_or_default();
        self.pdf_page_index = 0;
        self.pinned_page_index = None;
        self.pinned_pdf_tile = None;
        self.bookmarked_pages.clear();
        self.toast = None;
        self.refresh_pdf_tile(window);
        cx.notify();
    }

    fn refresh_pdf_tile(&mut self, mut window: Option<&mut Window>) {
        self.current_pdf_tile = None;
        self.pinned_pdf_tile = None;
        let pdf_path = self.selected_pub().and_then(|p| p.pdf_path.clone());
        if let Some(path_str) = pdf_path {
            let p = Path::new(&path_str);
            match self.pdf_cache.inspect(p) {
                Ok(meta) => {
                    self.pdf_total_pages = meta.page_count.max(1);
                    self.pdf_page_index = self.pdf_page_index.min(self.pdf_total_pages - 1);
                    match self.pdf_cache.get_or_render_page(
                        p,
                        self.pdf_page_index,
                        self.pdf_zoom_px,
                        window.as_deref_mut(),
                    ) {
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
                            self.pdf_status_note = format!(
                                "{} ({} pages, {:.1} KB) — {}",
                                p.file_name().and_then(|s| s.to_str()).unwrap_or("PDF"),
                                meta.page_count,
                                (meta.file_bytes as f64) / 1024.0,
                                e
                            );
                        }
                    }
                    if let Some(pin_idx) = self.pinned_page_index {
                        let clamped = pin_idx.min(self.pdf_total_pages - 1);
                        if let Ok(ptile) = self.pdf_cache.get_or_render_page(
                            p,
                            clamped,
                            (self.pdf_zoom_px / 2).max(360),
                            window.as_deref_mut(),
                        ) {
                            self.pinned_pdf_tile = Some(ptile);
                        }
                    }
                }
                Err(e) => {
                    self.pdf_status_note = e;
                }
            }
        } else {
            self.pdf_status_note = format!(
                "{} · Click 'Attach Local PDF…' above to render pages",
                self.pdf_cache.backend_label()
            );
        }
    }

    fn run_pdf_pro_transform(&mut self, action: &str, window: &mut Window, cx: &mut Context<Self>) {
        let Some(pub_rec) = self.selected_pub().cloned() else {
            self.toast = Some("Select a publication first.".into());
            cx.notify();
            return;
        };
        if action == "xfdf" || action == "referee_md" {
            let annots: Vec<PdfProAnnotation> = self
                .highlights
                .iter()
                .map(|h| PdfProAnnotation {
                    id: h.id.clone(),
                    kind: AnnotationKind::Highlight,
                    page: h.page_index + 1,
                    color: match h.color.as_str() {
                        "sage" => MarkupColor::Emerald,
                        "slate" => MarkupColor::Blue,
                        "rose" => MarkupColor::Red,
                        "ochre" => MarkupColor::Slate,
                        _ => MarkupColor::Amber,
                    },
                    rects: vec![],
                    rect: None,
                    points: vec![],
                    start: None,
                    end: None,
                    x: None,
                    y: None,
                    quote: h.quote.clone(),
                    text: h.note.clone(),
                    label: String::new(),
                    author: "Researcher".into(),
                    status: "open".into(),
                    stroke_width: 2.0,
                    font_size: 11.0,
                    created_at: h.created_at.clone(),
                })
                .collect();
            let text = if action == "xfdf" {
                export_annotations_xfdf(&annots, &format!("{}.pdf", pub_rec.citekey))
            } else {
                export_referee_summary_markdown(&pub_rec.title, &pub_rec.citekey, &annots)
            };
            cx.write_to_clipboard(ClipboardItem::new_string(text));
            self.toast = Some(if action == "xfdf" {
                format!("Copied Adobe XFDF XML ({} marks) to clipboard.", annots.len())
            } else {
                format!("Copied Referee Markdown Summary ({} marks) to clipboard.", annots.len())
            });
            cx.notify();
            return;
        }

        let Some(pdf_path_str) = pub_rec.pdf_path.clone() else {
            self.toast = Some("Attach a local PDF first to run PDF Pro document tools.".into());
            cx.notify();
            return;
        };
        let src_path = PathBuf::from(&pdf_path_str);
        let bytes = match std::fs::read(&src_path) {
            Ok(b) => b,
            Err(e) => {
                self.toast = Some(format!("Read PDF failed: {}", e));
                cx.notify();
                return;
            }
        };
        let page_str = (self.pdf_page_index + 1).to_string();
        let (suffix, result) = match action {
            "rotate" => ("rotated", rotate_pdf_pages(&bytes, &page_str, 90)),
            "watermark" => ("watermarked", apply_watermark_pdf(&bytes, "CONFIDENTIAL - DRAFT", 45.0, 44.0, "all")),
            "bates" => ("bates", apply_bates_and_footer_pdf(&bytes, "STUDY-", 1, 4, "Page {page} of {total}", false, "all")),
            "crop" => ("cropped", crop_pdf_margins(&bytes, 6.0, 6.0, 6.0, 6.0, "all")),
            "blind" => ("blinded", strip_pdf_metadata_double_blind(&bytes)),
            "blank_cover" => {
                let mut ops = vec![PageRemapOp { source_page: 0, rotate_delta: 0 }];
                for p in 1..=self.pdf_total_pages.max(1) {
                    ops.push(PageRemapOp { source_page: p, rotate_delta: 0 });
                }
                ("with-cover", organize_pdf_pages(&bytes, &ops))
            }
            _ => return,
        };
        match result {
            Ok(out_bytes) => {
                let stem = src_path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("paper");
                let out_path = src_path.with_file_name(format!("{stem}-{suffix}.pdf"));
                match std::fs::write(&out_path, &out_bytes) {
                    Ok(()) => {
                        if action == "rotate" || action == "crop" {
                            let _ = self.store.attach_pdf(&pub_rec.id, &out_path.to_string_lossy());
                            self.reload_publications();
                            self.refresh_pdf_tile(Some(window));
                        }
                        self.toast = Some(format!(
                            "Saved {} ({:.1} KB).",
                            out_path.file_name().and_then(|s| s.to_str()).unwrap_or("output.pdf"),
                            out_bytes.len() as f64 / 1024.0
                        ));
                    }
                    Err(e) => {
                        self.toast = Some(format!("Failed writing output PDF: {}", e));
                    }
                }
            }
            Err(e) => {
                self.toast = Some(format!("PDF Pro tool failed: {}", e));
            }
        }
        cx.notify();
    }

    fn prompt_merge_pdf(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(src_str) = self.selected_pub().and_then(|p| p.pdf_path.clone()) else {
            self.toast = Some("Attach a local PDF first before merging.".into());
            cx.notify();
            return;
        };
        let prompt = cx.prompt_for_paths(PathPromptOptions {
            files: true,
            directories: false,
            multiple: false,
            prompt: Some("Select a second PDF to append & merge".into()),
        });
        let win_handle = window.window_handle();
        cx.spawn(async move |this, cx| {
            if let Ok(Ok(Some(paths))) = prompt.await {
                if let Some(extra_path) = paths.into_iter().next() {
                    let _ = this.update(cx, |this, cx| {
                        let src_path = PathBuf::from(&src_str);
                        match (std::fs::read(&src_path), std::fs::read(&extra_path)) {
                            (Ok(a), Ok(b)) => match merge_pdfs(&[&a, &b]) {
                                Ok(merged) => {
                                    let stem = src_path.file_stem().and_then(|s| s.to_str()).unwrap_or("paper");
                                    let out_path = src_path.with_file_name(format!("{stem}-merged.pdf"));
                                    if std::fs::write(&out_path, &merged).is_ok() {
                                        if let Some(pid) = this.selected_pub_id.clone() {
                                            let _ = this.store.attach_pdf(&pid, &out_path.to_string_lossy());
                                            this.reload_publications();
                                        }
                                        this.toast = Some(format!(
                                            "Merged PDF saved to {} ({:.1} KB).",
                                            out_path.file_name().and_then(|s| s.to_str()).unwrap_or("merged.pdf"),
                                            merged.len() as f64 / 1024.0
                                        ));
                                    }
                                }
                                Err(e) => this.toast = Some(format!("Merge error: {}", e)),
                            },
                            _ => this.toast = Some("Could not read both PDF files.".into()),
                        }
                        let _ = cx.update_window(win_handle, |_, window, _| {
                            this.refresh_pdf_tile(Some(window));
                        });
                        cx.notify();
                    });
                }
            }
        })
        .detach();
    }

    fn run_live_pdf_audit(&mut self, cx: &mut Context<Self>) {
        if let Some(pdf_path) = self.selected_pub().and_then(|p| p.pdf_path.clone()) {
            if let Ok(bytes) = std::fs::read(&pdf_path) {
                if let Ok(rep) = audit_pdf_bytes(&bytes, &[]) {
                    let summary = format!(
                        "PDF Audit ({} pp.): {} statcheck ({} decision err) · {} text blind leaks · {} meta leaks",
                        rep.page_count,
                        rep.statcheck_findings.len(),
                        rep.decision_errors,
                        rep.blind_leaks.len(),
                        rep.metadata_leaks.len()
                    );
                    if rep.decision_errors > 0 || !rep.blind_leaks.is_empty() || !rep.metadata_leaks.is_empty() {
                        let mut lines = vec![summary.clone()];
                        for sf in rep.statcheck_findings.iter().take(12) {
                            lines.push(format!("- [p.{} {:?}] {} (calc p={:.4})", sf.page, sf.finding.status, sf.finding.raw_excerpt, sf.finding.computed_p));
                        }
                        for bl in rep.blind_leaks.iter().take(12) {
                            lines.push(format!("- [p.{} BLIND {}] {}", bl.page, bl.leak.category, bl.leak.matched));
                        }
                        for ml in &rep.metadata_leaks {
                            lines.push(format!("- [META] {}", ml));
                        }
                        cx.write_to_clipboard(ClipboardItem::new_string(lines.join("\n")));
                        self.toast = Some(format!("{} (report copied to clipboard)", summary));
                    } else {
                        self.toast = Some(summary);
                    }
                    cx.notify();
                    return;
                }
            }
        }
        let text = self
            .current_pdf_tile
            .as_ref()
            .map(|t| t.extracted_text.clone())
            .or_else(|| self.selected_pub().map(|p| format!("{}\n{}", p.title, p.abstract_text)))
            .unwrap_or_default();
        let stats = statcheck_text(&text);
        let dec_errs = stats.iter().filter(|s| s.status == StatCheckStatus::DecisionError).count();
        let leaks = audit_double_blind(&text, &[]);
        self.toast = Some(format!(
            "Audit p.{}: {} statcheck tests ({} decision errors) · {} blind-review leak(s).",
            self.pdf_page_index + 1,
            stats.len(),
            dec_errs,
            leaks.len()
        ));
        cx.notify();
    }

    fn run_split_pdf(&mut self, cx: &mut Context<Self>) {
        let Some(pdf_path_str) = self.selected_pub().and_then(|p| p.pdf_path.clone()) else {
            self.toast = Some("Attach a local PDF first to split pages.".into());
            cx.notify();
            return;
        };
        let src = PathBuf::from(&pdf_path_str);
        match std::fs::read(&src).map_err(|e| e.to_string()).and_then(|b| split_pdf_pages(&b)) {
            Ok(singles) => {
                let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("paper");
                let out_dir = src.with_file_name(format!("{stem}-pages"));
                let _ = std::fs::create_dir_all(&out_dir);
                let mut written = 0usize;
                for (p, data) in &singles {
                    if std::fs::write(out_dir.join(format!("{stem}-p{p:03}.pdf")), data).is_ok() {
                        written += 1;
                    }
                }
                self.toast = Some(format!("Split {} page(s) into {}/", written, out_dir.file_name().and_then(|s| s.to_str()).unwrap_or("pages")));
            }
            Err(e) => self.toast = Some(format!("Split PDF error: {}", e)),
        }
        cx.notify();
    }

    fn run_optimize_pdf(&mut self, cx: &mut Context<Self>) {
        let Some(pdf_path_str) = self.selected_pub().and_then(|p| p.pdf_path.clone()) else {
            self.toast = Some("Attach a local PDF first to optimize.".into());
            cx.notify();
            return;
        };
        let src = PathBuf::from(&pdf_path_str);
        match std::fs::read(&src).map_err(|e| e.to_string()).and_then(|b| optimize_pdf(&b, false)) {
            Ok((out, sum)) => {
                let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("paper");
                let dest = src.with_file_name(format!("{stem}-optimized.pdf"));
                if std::fs::write(&dest, &out).is_ok() {
                    self.toast = Some(format!(
                        "Optimized -> {} ({:.1} KB → {:.1} KB, saved {:.1}%, {} stream(s) compressed).",
                        dest.file_name().and_then(|s| s.to_str()).unwrap_or("optimized.pdf"),
                        sum.original_bytes as f64 / 1024.0,
                        sum.optimized_bytes as f64 / 1024.0,
                        sum.saved_percent,
                        sum.compressed_streams
                    ));
                }
            }
            Err(e) => self.toast = Some(format!("Optimize error: {}", e)),
        }
        cx.notify();
    }

    fn run_preflight_pdf(&mut self, cx: &mut Context<Self>) {
        let Some(pdf_path_str) = self.selected_pub().and_then(|p| p.pdf_path.clone()) else {
            self.toast = Some("Attach a local PDF first to run journal preflight.".into());
            cx.notify();
            return;
        };
        match std::fs::read(&pdf_path_str).map_err(|e| e.to_string()).and_then(|b| preflight_pdf(&b, "ieee")) {
            Ok(rep) => {
                let lines: Vec<String> = rep
                    .checks
                    .iter()
                    .map(|c| format!("[{:?}] {}: {}", c.severity, c.title, c.detail))
                    .collect();
                cx.write_to_clipboard(ClipboardItem::new_string(lines.join("\n")));
                self.toast = Some(format!(
                    "IEEE Preflight ({} pp.): {} FAIL · {} WARN (full report copied).",
                    rep.page_count, rep.fail_count, rep.warn_count
                ));
            }
            Err(e) => self.toast = Some(format!("Preflight error: {}", e)),
        }
        cx.notify();
    }

    fn run_save_bookmarks_outlines(&mut self, cx: &mut Context<Self>) {
        let Some(pdf_path_str) = self.selected_pub().and_then(|p| p.pdf_path.clone()) else {
            self.toast = Some("Attach a local PDF first.".into());
            cx.notify();
            return;
        };
        if self.bookmarked_pages.is_empty() {
            self.toast = Some("Bookmark at least one page first before embedding PDF /Outlines.".into());
            cx.notify();
            return;
        }
        let entries: Vec<PdfOutlineEntry> = self
            .bookmarked_pages
            .iter()
            .map(|&p| PdfOutlineEntry { title: format!("Bookmark — Page {}", p + 1), page: p + 1 })
            .collect();
        let src = PathBuf::from(&pdf_path_str);
        match std::fs::read(&src).map_err(|e| e.to_string()).and_then(|b| embed_pdf_outlines(&b, &entries)) {
            Ok(out) => {
                let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("paper");
                let dest = src.with_file_name(format!("{stem}-outlined.pdf"));
                if std::fs::write(&dest, &out).is_ok() {
                    self.toast = Some(format!("Embedded {} bookmark(s) into PDF /Outlines TOC.", entries.len()));
                }
            }
            Err(e) => self.toast = Some(format!("Outline embed error: {}", e)),
        }
        cx.notify();
    }

    fn run_auto_toc_pdf(&mut self, cx: &mut Context<Self>) {
        let Some(pdf_path_str) = self.selected_pub().and_then(|p| p.pdf_path.clone()) else {
            self.toast = Some("Attach a local PDF first.".into());
            cx.notify();
            return;
        };
        let src = PathBuf::from(&pdf_path_str);
        match std::fs::read(&src).map_err(|e| e.to_string()).and_then(|b| auto_toc_pdf(&b)) {
            Ok((out, headings)) => {
                let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("paper");
                let dest = src.with_file_name(format!("{stem}-auto-toc.pdf"));
                if std::fs::write(&dest, &out).is_ok() {
                    self.toast = Some(format!(
                        "Auto-detected & embedded {} heading(s) into {} (/Outlines).",
                        headings.len(),
                        dest.file_name().and_then(|s| s.to_str()).unwrap_or("auto-toc.pdf")
                    ));
                }
            }
            Err(e) => self.toast = Some(format!("Auto-TOC: {}", e)),
        }
        cx.notify();
    }

    fn run_extract_pdf_refs(&mut self, cx: &mut Context<Self>) {
        let Some(pdf_path_str) = self.selected_pub().and_then(|p| p.pdf_path.clone()) else {
            self.toast = Some("Attach a local PDF first.".into());
            cx.notify();
            return;
        };
        match std::fs::read(&pdf_path_str)
            .map_err(|e| e.to_string())
            .and_then(|b| Ok((extract_pdf_references(&b)?, compute_pdf_stats(&b)?)))
        {
            Ok((refs, st)) => {
                if !refs.is_empty() {
                    let bib = export_pdf_references_bibtex(&refs);
                    cx.write_to_clipboard(ClipboardItem::new_string(bib));
                }
                self.toast = Some(format!(
                    "PDF Stats: {} words (~{} min), {} headings, {} refs extracted{} ({} DOIs).",
                    st.word_count,
                    st.estimated_read_minutes,
                    st.heading_count,
                    refs.len(),
                    if refs.is_empty() { "" } else { " & BibTeX copied" },
                    st.doi_count
                ));
            }
            Err(e) => self.toast = Some(format!("PDF Refs/Stats error: {}", e)),
        }
        cx.notify();
    }

    fn prompt_compare_pdf(&mut self, _window: &mut Window, cx: &mut Context<Self>) {
        let Some(src_str) = self.selected_pub().and_then(|p| p.pdf_path.clone()) else {
            self.toast = Some("Attach a local PDF first before comparing revisions.".into());
            cx.notify();
            return;
        };
        let prompt = cx.prompt_for_paths(PathPromptOptions {
            files: true,
            directories: false,
            multiple: false,
            prompt: Some("Select revised v2 PDF to compare".into()),
        });
        cx.spawn(async move |this, cx| {
            if let Ok(Ok(Some(paths))) = prompt.await {
                if let Some(v2_path) = paths.into_iter().next() {
                    let _ = this.update(cx, |this, cx| {
                        let v1_path = PathBuf::from(&src_str);
                        match (std::fs::read(&v1_path), std::fs::read(&v2_path)) {
                            (Ok(b1), Ok(b2)) => match diff_pdf_files(&b1, &b2) {
                                Ok(diffs) => {
                                    let changed_pages = diffs.iter().filter(|d| d.insertions > 0 || d.deletions > 0).count();
                                    let num_edits: usize = diffs.iter().map(|d| d.changed_numbers.len()).sum();
                                    let md = export_diff_summary_markdown(
                                        v1_path.file_name().and_then(|s| s.to_str()).unwrap_or("v1.pdf"),
                                        v2_path.file_name().and_then(|s| s.to_str()).unwrap_or("v2.pdf"),
                                        &diffs,
                                    );
                                    cx.write_to_clipboard(ClipboardItem::new_string(md));
                                    this.toast = Some(format!(
                                        "PDF Diff: {} changed page(s), {} numeric/p-value edits (Markdown copied).",
                                        changed_pages, num_edits
                                    ));
                                }
                                Err(e) => this.toast = Some(format!("Compare error: {}", e)),
                            },
                            _ => this.toast = Some("Could not read both PDF files.".into()),
                        }
                        cx.notify();
                    });
                }
            }
        })
        .detach();
    }

    fn prompt_attach_pdf(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(pub_id) = self.selected_pub_id.clone() else {
            self.toast = Some("Select a publication first.".into());
            cx.notify();
            return;
        };
        let rx = cx.prompt_for_paths(PathPromptOptions {
            files: true,
            directories: false,
            multiple: false,
            prompt: Some("Attach Local Scientific PDF".into()),
        });
        cx.spawn_in(window, async move |this, cx| {
            if let Ok(Ok(Some(paths))) = rx.await {
                if let Some(path) = paths.into_iter().next() {
                    let path_str = path.to_string_lossy().to_string();
                    let _ = this.update_in(cx, |view, win, cx| {
                        let _ = view.store.attach_pdf(&pub_id, &path_str);
                        view.reload_publications();
                        view.pdf_page_index = 0;
                        view.refresh_pdf_tile(Some(win));
                        view.toast = Some(format!(
                            "Attached {}",
                            path.file_name().and_then(|s| s.to_str()).unwrap_or("PDF")
                        ));
                        cx.notify();
                    });
                }
            }
        })
        .detach();
    }

    fn copy_text(&mut self, text: String, label: &str, cx: &mut Context<Self>) {
        cx.write_to_clipboard(ClipboardItem::new_string(text));
        self.toast = Some(format!("Copied {} to clipboard", label));
        cx.notify();
    }

    fn import_bibtex_from_clipboard(&mut self, cx: &mut Context<Self>) {
        let Some(item) = cx.read_from_clipboard() else {
            self.toast = Some("Clipboard is empty — copy a BibTeX entry first.".into());
            cx.notify();
            return;
        };
        let raw = item.text().unwrap_or_default();
        let parsed = parse_bibtex(&raw);
        if parsed.is_empty() {
            self.toast = Some("No valid @article/@inproceedings BibTeX entries found in clipboard.".into());
            cx.notify();
            return;
        }
        let count = parsed.len();
        let first_id = parsed[0].id.clone();
        for p in parsed {
            let _ = self.store.upsert_publication(&p);
        }
        self.reload_publications();
        self.selected_pub_id = Some(first_id);
        self.toast = Some(format!("Imported {} publication(s) from BibTeX clipboard", count));
        cx.notify();
    }

    fn toggle_favorite(&mut self, cx: &mut Context<Self>) {
        let Some(mut pub_item) = self.selected_pub().cloned() else { return };
        pub_item.is_favorite = !pub_item.is_favorite;
        let _ = self.store.upsert_publication(&pub_item);
        self.reload_publications();
        self.toast = Some(if pub_item.is_favorite {
            "Marked as Favorite".into()
        } else {
            "Removed from Favorites".into()
        });
        cx.notify();
    }

    fn toggle_queue(&mut self, cx: &mut Context<Self>) {
        let Some(mut pub_item) = self.selected_pub().cloned() else { return };
        pub_item.in_reading_queue = !pub_item.in_reading_queue;
        let _ = self.store.upsert_publication(&pub_item);
        self.reload_publications();
        self.toast = Some(if pub_item.in_reading_queue {
            "Added to Reading Queue".into()
        } else {
            "Removed from Reading Queue".into()
        });
        cx.notify();
    }

    fn delete_selected_pub(&mut self, cx: &mut Context<Self>) {
        let Some(pub_item) = self.selected_pub().cloned() else { return };
        let _ = self.store.delete_publication(&pub_item.id);
        self.prisma_records = self.store.list_prisma().unwrap_or_default();
        self.reload_publications();
        self.current_pdf_tile = None;
        self.pinned_pdf_tile = None;
        self.toast = Some(format!("Deleted '{}'", pub_item.citekey));
        cx.notify();
    }

    fn add_quick_highlight(&mut self, color: &str, cx: &mut Context<Self>) {
        let Some(pub_item) = self.selected_pub().cloned() else { return };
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

    fn delete_highlight(&mut self, hl_id: String, cx: &mut Context<Self>) {
        let _ = self.store.delete_highlight(&hl_id);
        if let Some(pid) = self.selected_pub_id.as_deref() {
            self.highlights = self.store.list_highlights(pid).unwrap_or_default();
        }
        self.toast = Some("Removed highlight".into());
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

    fn toggle_prisma_stage(&mut self, record_id: String, cx: &mut Context<Self>) {
        if let Some(rec) = self.prisma_records.iter_mut().find(|r| r.id == record_id) {
            rec.stage = if rec.stage == "Full-Text" {
                "Title/Abstract".into()
            } else {
                "Full-Text".into()
            };
            let _ = self.store.upsert_prisma(rec);
        }
        cx.notify();
    }

    fn sync_library_to_prisma(&mut self, cx: &mut Context<Self>) {
        let existing_ids: std::collections::HashSet<String> = self
            .prisma_records
            .iter()
            .map(|r| r.publication_id.clone())
            .collect();
        let mut added = 0usize;
        for p in &self.publications {
            if !existing_ids.contains(&p.id) {
                let rec = ScreeningRecord {
                    id: format!("pr-{}", p.id),
                    publication_id: p.id.clone(),
                    title: p.title.clone(),
                    stage: "Title/Abstract".into(),
                    reviewer_a: PrismaDecision::Pending,
                    reviewer_b: PrismaDecision::Pending,
                    exclusion_reason: String::new(),
                };
                let _ = self.store.upsert_prisma(&rec);
                added += 1;
            }
        }
        self.prisma_records = self.store.list_prisma().unwrap_or_default();
        self.toast = Some(format!("Imported {} library paper(s) into PRISMA queue", added));
        cx.notify();
    }

    fn create_eln_entry(&mut self, cx: &mut Context<Self>) {
        let idx = self.lab_entries.len() + 1;
        let now = chrono::Utc::now().to_rfc3339();
        let entry = LabEntry {
            id: format!("eln-{}-{}", idx, chrono::Utc::now().timestamp_millis()),
            title: format!("EXP-{:03} · Bench Experiment Draft", idx),
            hypothesis: "State testable hypothesis before sealing.".into(),
            protocol: "Record exact reagents, concentrations, and instrument settings.".into(),
            observations: "Log primary measurements and replicate variance.".into(),
            parameters_json: r#"{"replicates":3,"temp_c":25}"#.into(),
            status: "Draft".into(),
            sealed_sha256: None,
            sealed_at: None,
            updated_at: now,
        };
        let _ = self.store.upsert_lab_entry(&entry);
        self.lab_entries = self.store.list_lab_entries().unwrap_or_default();
        self.toast = Some("Created new unsealed ELN draft".into());
        cx.notify();
    }

    fn seal_eln(&mut self, entry_id: String, cx: &mut Context<Self>) {
        if let Some(entry) = self.lab_entries.iter_mut().find(|e| e.id == entry_id) {
            let now = chrono::Utc::now().to_rfc3339();
            entry.status = "Sealed".into();
            entry.seal(&now);
            let _ = self.store.upsert_lab_entry(entry);
            self.toast = Some("ELN entry cryptographically sealed (RFC-6234 SHA-256)".into());
        }
        cx.notify();
    }

    fn delete_eln(&mut self, entry_id: String, cx: &mut Context<Self>) {
        let _ = self.store.delete_lab_entry(&entry_id);
        self.lab_entries = self.store.list_lab_entries().unwrap_or_default();
        self.toast = Some("Deleted ELN entry".into());
        cx.notify();
    }

    fn export_eln_pdf(&mut self, entry_id: String, cx: &mut Context<Self>) {
        let Some(entry) = self.lab_entries.iter().find(|e| e.id == entry_id) else { return };
        let digest = entry.sealed_sha256.clone().unwrap_or_else(|| entry.compute_digest());
        let pdf = render_formatted_report_pdf(
            &entry.title,
            &format!("Electronic Lab Notebook · {}", entry.status),
            &format!("SHA-256 Witness: {}...", digest.chars().take(40).collect::<String>()),
            &[
                ("1. Provenance".into(), format!("ID: {}\nStatus: {}\nSHA-256: {}", entry.id, entry.status, digest)),
                ("2. Hypothesis".into(), entry.hypothesis.clone()),
                ("3. Protocol & Methods".into(), entry.protocol.clone()),
                ("4. Observations".into(), entry.observations.clone()),
            ],
        );
        let dir = std::env::var("HOME").map(PathBuf::from).unwrap_or_else(|_| PathBuf::from(".")).join(".scientifica");
        let _ = std::fs::create_dir_all(&dir);
        let safe_id: String = entry
            .id
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
            .take(64)
            .collect();
        let safe_stem = safe_id.trim_matches('_');
        let stem = if safe_stem.is_empty() { "eln" } else { safe_stem };
        let dest = dir.join(format!("{}-witnessed.pdf", stem));
        if std::fs::write(&dest, &pdf).is_ok() {
            self.toast = Some(format!("Exported Witnessed ELN PDF -> {}", dest.display()));
        }
        cx.notify();
    }

    fn export_rebuttal_pdf(&mut self, cx: &mut Context<Self>) {
        let mut sections = vec![("Cover Letter".into(), "We thank the Editor and Reviewers for their constructive feedback.".into())];
        for it in &self.rebuttals {
            sections.push((
                format!("{} ({} · {})", it.reviewer_code, it.severity, it.status),
                format!("Reviewer Comment:\n{}\n\nAuthor Response:\n{}", it.comment, it.response),
            ));
        }
        let pdf = render_formatted_report_pdf(
            "Response to Reviewers",
            &format!("Point-by-Point Referee Rebuttal · {} item(s)", self.rebuttals.len()),
            "Generated locally by Scientifica",
            &sections,
        );
        let dir = std::env::var("HOME").map(PathBuf::from).unwrap_or_else(|_| PathBuf::from(".")).join(".scientifica");
        let _ = std::fs::create_dir_all(&dir);
        let dest = dir.join("scientifica-rebuttal.pdf");
        if std::fs::write(&dest, &pdf).is_ok() {
            self.toast = Some(format!("Exported Rebuttal PDF -> {}", dest.display()));
        }
        cx.notify();
    }

    fn add_rebuttal(&mut self, cx: &mut Context<Self>) {
        let n = self.rebuttals.len() + 1;
        let item = RebuttalItem {
            id: format!("reb-{}", chrono::Utc::now().timestamp_millis()),
            reviewer_code: format!("R1.{}", n),
            severity: "Minor".into(),
            status: "Open".into(),
            comment: "Reviewer requested additional sensitivity analysis and citation verification.".into(),
            response: "We performed the requested sensitivity check and updated Section 3 accordingly.".into(),
            citekeys: self
                .selected_pub()
                .map(|p| vec![p.citekey.clone()])
                .unwrap_or_default(),
        };
        let _ = self.store.upsert_rebuttal(&item);
        self.rebuttals = self.store.list_rebuttals().unwrap_or_default();
        self.toast = Some(format!("Added rebuttal item R1.{}", n));
        cx.notify();
    }

    fn cycle_rebuttal_status(&mut self, id: String, cx: &mut Context<Self>) {
        if let Some(item) = self.rebuttals.iter_mut().find(|r| r.id == id) {
            item.status = match item.status.as_str() {
                "Open" => "Drafted".into(),
                "Drafted" => "Resolved".into(),
                _ => "Open".into(),
            };
            let _ = self.store.upsert_rebuttal(item);
        }
        cx.notify();
    }

    fn delete_rebuttal(&mut self, id: String, cx: &mut Context<Self>) {
        let _ = self.store.delete_rebuttal(&id);
        self.rebuttals = self.store.list_rebuttals().unwrap_or_default();
        self.toast = Some("Deleted rebuttal item".into());
        cx.notify();
    }

    fn handle_key_down(&mut self, event: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        let key = event.keystroke.key.as_str();
        let mod_primary = event.keystroke.modifiers.platform || event.keystroke.modifiers.control;

        // 1. Command Palette input handling
        if self.palette_open {
            if mod_primary && key == "v" {
                if let Some(clip) = cx.read_from_clipboard().and_then(|c| c.text()) {
                    self.palette_query.push_str(clip.trim());
                    cx.notify();
                }
                return;
            }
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
                    if let Some(ans) = evaluate_omni_query(&self.palette_query) {
                        self.copy_text(ans.copy_value, "evaluated result", cx);
                    }
                }
                _ if !mod_primary => {
                    if let Some(ref ch) = event.keystroke.key_char {
                        self.palette_query.push_str(ch);
                        cx.notify();
                    }
                }
                _ => {}
            }
            return;
        }

        // 2. Library FTS5 search input handling
        if self.search_active {
            match key {
                "escape" => {
                    self.search_active = false;
                    self.search_query.clear();
                    self.reload_publications();
                    cx.notify();
                }
                "backspace" => {
                    self.search_query.pop();
                    self.reload_publications();
                    cx.notify();
                }
                "enter" => {
                    self.search_active = false;
                    cx.notify();
                }
                _ if !mod_primary => {
                    if let Some(ref ch) = event.keystroke.key_char {
                        self.search_query.push_str(ch);
                        self.reload_publications();
                        cx.notify();
                    }
                }
                _ => {}
            }
            return;
        }

        // 3. Global keyboard navigation (paper list Up/Down, PDF pages Left/Right)
        match key {
            "down" => {
                let ids: Vec<String> = self.filtered_publications().iter().map(|p| p.id.clone()).collect();
                if let Some(pos) = self.selected_pub_id.as_ref().and_then(|cur| ids.iter().position(|x| x == cur)) {
                    if pos + 1 < ids.len() {
                        self.select_publication(ids[pos + 1].clone(), Some(window), cx);
                    }
                }
            }
            "up" => {
                let ids: Vec<String> = self.filtered_publications().iter().map(|p| p.id.clone()).collect();
                if let Some(pos) = self.selected_pub_id.as_ref().and_then(|cur| ids.iter().position(|x| x == cur)) {
                    if pos > 0 {
                        self.select_publication(ids[pos - 1].clone(), Some(window), cx);
                    }
                }
            }
            "right" if self.inspector_tab == InspectorTab::PdfStudio => {
                if self.pdf_page_index + 1 < self.pdf_total_pages {
                    self.pdf_page_index += 1;
                    self.refresh_pdf_tile(Some(window));
                    cx.notify();
                }
            }
            "left" if self.inspector_tab == InspectorTab::PdfStudio => {
                if self.pdf_page_index > 0 {
                    self.pdf_page_index -= 1;
                    self.refresh_pdf_tile(Some(window));
                    cx.notify();
                }
            }
            _ => {}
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
            ("Favorites", WorkspaceSection::Favorites, self.publications.iter().filter(|p| p.is_favorite).count()),
            ("Reading Queue", WorkspaceSection::ReadingQueue, self.publications.iter().filter(|p| p.in_reading_queue).count()),
        ];

        let studios: &[(&str, WorkspaceSection)] = &[
            ("PRISMA 2020", WorkspaceSection::Prisma),
            ("Lab Notebook (ELN)", WorkspaceSection::Eln),
            ("Biostats & Forest", WorkspaceSection::Biostats),
            ("Peer Rebuttals", WorkspaceSection::Rebuttals),
            ("510+ Toolkit", WorkspaceSection::Toolkit),
        ];

        let mut top = div().id("sidebar-scroll").flex().flex_col().flex_1().overflow_y_scroll().gap_1();
        top = top.child(div().px_2().pb_2().text_xs().text_color(theme.stone).child("LIBRARY"));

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
                            this.ensure_valid_selection();
                            cx.notify();
                        }),
                    )
                    .flex()
                    .items_center()
                    .justify_between()
                    .child(div().text_xs().text_color(if active { theme.snow } else { theme.fog }).child(*label))
                    .child(div().text_xs().text_color(theme.stone).child(count.to_string())),
            );
        }

        top = top.child(div().px_2().pt_4().pb_2().text_xs().text_color(theme.stone).child("RESEARCH STUDIOS"));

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
                    .child(div().text_xs().text_color(if active { theme.accent } else { theme.fog }).child(*label)),
            );
        }

        let sync_cfg = scientifica_core::sync::load_sync_config(&self.store);
        let sync_label = match &sync_cfg {
            Some(c) => format!("Sync Now · rev {}", c.last_revision),
            None => "Enable Cross-Device Sync".to_string(),
        };
        let footer = div()
            .pt_3()
            .border_t_1()
            .border_color(theme.smoke)
            .flex()
            .flex_col()
            .gap_1p5()
            .child(
                div()
                    .id("sidebar-sync-btn")
                    .cursor_pointer()
                    .px_2p5()
                    .py_1p5()
                    .rounded_sm()
                    .bg(theme.onyx)
                    .border_1()
                    .border_color(if sync_cfg.is_some() { theme.accent } else { theme.smoke })
                    .on_mouse_down(
                        MouseButton::Left,
                        cx.listener(|this, _, _, cx| {
                            this.sync_now_or_init();
                            cx.notify();
                        }),
                    )
                    .child(div().text_xs().text_color(theme.snow).child(sync_label)),
            )
            .child(div().text_xs().text_color(theme.stone).child("AULENOR GPUI + PDFIUM"))
            .child(div().text_xs().text_color(theme.fog).child(format!("Core v{} · Apache-2.0", scientifica_core::ENGINE_VERSION)));

        div()
            .w(px(224.0))
            .h_full()
            .bg(theme.soot)
            .border_r_1()
            .border_color(theme.smoke)
            .flex()
            .flex_col()
            .justify_between()
            .p_3()
            .child(top)
            .child(footer)
    }

    fn render_library_split(&self, theme: ArchivalTheme, cx: &mut Context<Self>) -> impl IntoElement {
        let items = self.filtered_publications();

        let search_label = if self.search_active {
            format!("FTS5 Search: {}|", self.search_query)
        } else if !self.search_query.is_empty() {
            format!("Filter: {} (⌘F)", self.search_query)
        } else {
            "Search library FTS5… (⌘F)".into()
        };

        let mut list_pane = div()
            .w(px(340.0))
            .h_full()
            .bg(theme.void)
            .border_r_1()
            .border_color(theme.smoke)
            .flex()
            .flex_col()
            .p_3()
            .gap_2()
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .gap_1p5()
                    .child(
                        div()
                            .id("lib-search-box")
                            .cursor_pointer()
                            .flex_1()
                            .px_2p5()
                            .py_1()
                            .rounded_sm()
                            .bg(theme.onyx)
                            .border_1()
                            .border_color(if self.search_active { theme.accent } else { theme.smoke })
                            .text_xs()
                            .text_color(if self.search_query.is_empty() && !self.search_active { theme.stone } else { theme.snow })
                            .on_mouse_down(
                                MouseButton::Left,
                                cx.listener(|this, _, window, cx| {
                                    this.search_active = !this.search_active;
                                    this.focus_handle.focus(window, cx);
                                    cx.notify();
                                }),
                            )
                            .child(search_label),
                    )
                    .child(tool_btn(
                        "paste-bib-btn",
                        "+ BibTeX",
                        theme,
                        cx.listener(|this, _, _, cx| this.import_bibtex_from_clipboard(cx)),
                    )),
            )
            .child(
                div()
                    .px_1()
                    .text_xs()
                    .text_color(theme.stone)
                    .child(format!("{} PUBLICATIONS · ↑↓ NAVIGATE", items.len())),
            );

        let mut scroll_rows = div()
            .id("pub-list-scroll")
            .flex()
            .flex_col()
            .flex_1()
            .overflow_y_scroll()
            .gap_2();

        for (idx, p) in items.iter().enumerate() {
            let selected = self.selected_pub_id.as_deref() == Some(p.id.as_str());
            let pid = p.id.clone();
            scroll_rows = scroll_rows.child(
                div()
                    .id(("pub-row", idx))
                    .cursor_pointer()
                    .p_3()
                    .rounded_sm()
                    .bg(if selected { theme.onyx } else { theme.void })
                    .border_1()
                    .border_color(if p.is_retracted {
                        theme.terracotta
                    } else if selected {
                        theme.accent
                    } else {
                        theme.smoke
                    })
                    .on_mouse_down(
                        MouseButton::Left,
                        cx.listener(move |this, _, window, cx| this.select_publication(pid.clone(), Some(window), cx)),
                    )
                    .flex()
                    .flex_col()
                    .gap_1()
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .justify_between()
                            .gap_1()
                            .child(div().text_sm().text_color(theme.snow).child(p.title.clone()))
                            .when(p.is_retracted, |d| {
                                d.child(div().text_xs().text_color(theme.terracotta).child("RETRACTED"))
                            }),
                    )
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
                            .child(format!(
                                "\\cite{{{}}}{}{}",
                                p.citekey,
                                if p.is_favorite { " · ★" } else { "" },
                                if p.pdf_path.is_some() { " · PDF" } else { "" }
                            )),
                    ),
            );
        }

        list_pane = list_pane.child(scroll_rows);

        div()
            .flex()
            .flex_1()
            .h_full()
            .overflow_hidden()
            .child(list_pane)
            .child(self.render_inspector(theme, cx))
    }

    fn render_inspector(&self, theme: ArchivalTheme, cx: &mut Context<Self>) -> impl IntoElement {
        let mut pane = div()
            .id("inspector-scroll")
            .flex()
            .flex_col()
            .flex_1()
            .h_full()
            .overflow_y_scroll()
            .bg(theme.onyx)
            .p_6()
            .gap_4();

        let Some(p) = self.selected_pub().cloned() else {
            return pane.child(
                div()
                    .text_sm()
                    .text_color(theme.stone)
                    .child("Select a publication from the library or click '+ BibTeX' to import from clipboard."),
            );
        };

        let tabs: &[(&str, InspectorTab)] = &[
            ("01 Reading Brief", InspectorTab::Metadata),
            ("02 PDFium Studio", InspectorTab::PdfStudio),
            ("03 8-Style Citations", InspectorTab::Citations),
        ];

        let mut tab_row = div()
            .flex()
            .items_center()
            .justify_between()
            .flex_wrap()
            .gap_2()
            .pb_3()
            .border_b_1()
            .border_color(theme.smoke);

        let mut tab_buttons = div().flex().gap_1p5();
        for (idx, (label, tab)) in tabs.iter().enumerate() {
            let active = self.inspector_tab == *tab;
            let target = *tab;
            tab_buttons = tab_buttons.child(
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
                        cx.listener(move |this, _, window, cx| {
                            this.inspector_tab = target;
                            if target == InspectorTab::PdfStudio {
                                this.refresh_pdf_tile(Some(window));
                            }
                            cx.notify();
                        }),
                    )
                    .child(*label),
            );
        }

        let quick_actions = div()
            .flex()
            .gap_1p5()
            .child(tool_btn(
                "pub-fav",
                if p.is_favorite { "★ Favorited" } else { "☆ Favorite" },
                theme,
                cx.listener(|this, _, _, cx| this.toggle_favorite(cx)),
            ))
            .child(tool_btn(
                "pub-queue",
                if p.in_reading_queue { "In Queue ✓" } else { "+ Queue" },
                theme,
                cx.listener(|this, _, _, cx| this.toggle_queue(cx)),
            ))
            .child(tool_btn(
                "pub-del",
                "Delete",
                theme,
                cx.listener(|this, _, _, cx| this.delete_selected_pub(cx)),
            ));

        tab_row = tab_row.child(tab_buttons).child(quick_actions);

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
                let provenance = build_source_provenance(&p, None, None, None);
                let ai_ctx_copy = build_ai_context_bundle(std::slice::from_ref(&p), None, &[]).prompt_block;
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
                    )
                    .child({
                        let mut prov_box = div()
                            .p_3()
                            .rounded_sm()
                            .bg(theme.void)
                            .border_1()
                            .border_color(theme.smoke)
                            .flex()
                            .flex_col()
                            .gap_1p5()
                            .child(
                                div()
                                    .flex()
                                    .items_center()
                                    .justify_between()
                                    .child(div().text_xs().text_color(theme.accent).child("SOURCE PROVENANCE & AI CONTEXT"))
                                    .child(tool_btn(
                                        "copy-ai-context-s1",
                                        "Copy AI Context [S1]",
                                        theme,
                                        cx.listener(move |this, _, _, cx| {
                                            this.copy_text(ai_ctx_copy.clone(), "Grounded AI Context [S1]", cx)
                                        }),
                                    )),
                            )
                            .child(div().text_xs().text_color(theme.fog).child(provenance.method.clone()))
                            .child(div().text_xs().text_color(theme.stone).child(format!("Origin: {}", provenance.bibliography_origin)));
                        if !provenance.links.is_empty() {
                            let mut link_row = div().flex().flex_wrap().gap_2();
                            for (idx, link) in provenance.links.into_iter().enumerate() {
                                let url = link.url.clone();
                                link_row = link_row.child(
                                    div()
                                        .id(("prov-link", idx))
                                        .cursor_pointer()
                                        .text_xs()
                                        .text_color(theme.accent)
                                        .on_mouse_down(
                                            MouseButton::Left,
                                            cx.listener(move |_, _, _, cx| cx.open_url(&url)),
                                        )
                                        .child(format!("{} ↗", link.label)),
                                );
                            }
                            prov_box = prov_box.child(link_row);
                        }
                        prov_box
                    });

                if !artifacts.is_empty() {
                    let mut art_box = div()
                        .p_3()
                        .rounded_sm()
                        .bg(theme.soot)
                        .border_1()
                        .border_color(theme.smoke)
                        .flex()
                        .flex_col()
                        .gap_1()
                        .child(div().text_xs().text_color(theme.sage).child("EXTRACTED REPRODUCIBILITY ARTIFACTS (CLICK TO OPEN)"));
                    for (idx, a) in artifacts.into_iter().enumerate() {
                        let url = if a.identifier.starts_with("http") {
                            a.identifier.clone()
                        } else if a.identifier.starts_with("NCT") {
                            format!("https://clinicaltrials.gov/study/{}", a.identifier)
                        } else {
                            format!("https://{}", a.identifier)
                        };
                        art_box = art_box.child(
                            div()
                                .id(("repro-link", idx))
                                .cursor_pointer()
                                .text_xs()
                                .text_color(theme.accent)
                                .on_mouse_down(
                                    MouseButton::Left,
                                    cx.listener(move |_, _, _, cx| cx.open_url(&url)),
                                )
                                .child(format!("{} → {} ↗", a.kind, a.identifier)),
                        );
                    }
                    pane = pane.child(art_box);
                }
            }
            InspectorTab::PdfStudio => {
                let attach_cb = cx.listener(|this, _, window, cx| this.prompt_attach_pdf(window, cx));
                let zoom_minus = cx.listener(|this, _, window, cx| {
                    this.pdf_zoom_px = this.pdf_zoom_px.saturating_sub(140).max(480);
                    this.refresh_pdf_tile(Some(window));
                    cx.notify();
                });
                let zoom_plus = cx.listener(|this, _, window, cx| {
                    this.pdf_zoom_px = (this.pdf_zoom_px + 140).min(1680);
                    this.refresh_pdf_tile(Some(window));
                    cx.notify();
                });
                let prev_page = cx.listener(|this, _, window, cx| {
                    this.pdf_page_index = this.pdf_page_index.saturating_sub(1);
                    this.refresh_pdf_tile(Some(window));
                    cx.notify();
                });
                let next_page = cx.listener(|this, _, window, cx| {
                    if this.pdf_page_index + 1 < this.pdf_total_pages {
                        this.pdf_page_index += 1;
                    }
                    this.refresh_pdf_tile(Some(window));
                    cx.notify();
                });
                let pin_toggle = cx.listener(|this, _, window, cx| {
                    this.pinned_page_index = if this.pinned_page_index.is_some() {
                        None
                    } else {
                        Some(this.pdf_page_index)
                    };
                    this.refresh_pdf_tile(Some(window));
                    cx.notify();
                });

                pane = pane
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .justify_between()
                            .flex_wrap()
                            .gap_2()
                            .p_2()
                            .rounded_sm()
                            .bg(theme.soot)
                            .border_1()
                            .border_color(theme.smoke)
                            .child(
                                div()
                                    .flex()
                                    .gap_1p5()
                                    .child(tool_btn("pdf-attach", "Attach Local PDF…", theme, attach_cb))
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
                                    .gap_1()
                                    .child(tool_btn("hl-amber", "Amber", theme, cx.listener(|this, _, _, cx| this.add_quick_highlight("amber", cx))))
                                    .child(tool_btn("hl-sage", "Sage", theme, cx.listener(|this, _, _, cx| this.add_quick_highlight("sage", cx))))
                                    .child(tool_btn("hl-slate", "Slate", theme, cx.listener(|this, _, _, cx| this.add_quick_highlight("slate", cx))))
                                    .child(tool_btn("hl-ochre", "Ochre", theme, cx.listener(|this, _, _, cx| this.add_quick_highlight("ochre", cx))))
                                    .child(tool_btn("hl-rose", "Rose", theme, cx.listener(|this, _, _, cx| this.add_quick_highlight("rose", cx)))),
                            ),
                    )
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .flex_wrap()
                            .gap_1p5()
                            .px_2()
                            .py_1p5()
                            .rounded_sm()
                            .bg(theme.void)
                            .border_1()
                            .border_color(theme.smoke)
                            .child(div().text_xs().text_color(theme.stone).child("PDF PRO:"))
                            .child(tool_btn("pro-rot", "Rotate p.90°", theme, cx.listener(|this, _, window, cx| this.run_pdf_pro_transform("rotate", window, cx))))
                            .child(tool_btn("pro-cover", "+Blank Cover", theme, cx.listener(|this, _, window, cx| this.run_pdf_pro_transform("blank_cover", window, cx))))
                            .child(tool_btn("pro-split", "Split PDF", theme, cx.listener(|this, _, _, cx| this.run_split_pdf(cx))))
                            .child(tool_btn("pro-merge", "Merge PDF…", theme, cx.listener(|this, _, window, cx| this.prompt_merge_pdf(window, cx))))
                            .child(tool_btn("pro-diff", "Compare PDF…", theme, cx.listener(|this, _, window, cx| this.prompt_compare_pdf(window, cx))))
                            .child(tool_btn("pro-wm", "Watermark", theme, cx.listener(|this, _, window, cx| this.run_pdf_pro_transform("watermark", window, cx))))
                            .child(tool_btn("pro-bates", "Bates", theme, cx.listener(|this, _, window, cx| this.run_pdf_pro_transform("bates", window, cx))))
                            .child(tool_btn("pro-crop", "Crop 6%", theme, cx.listener(|this, _, window, cx| this.run_pdf_pro_transform("crop", window, cx))))
                            .child(tool_btn("pro-blind", "Blind Sanitize", theme, cx.listener(|this, _, window, cx| this.run_pdf_pro_transform("blind", window, cx))))
                            .child(tool_btn("pro-opt", "Optimize PDF", theme, cx.listener(|this, _, _, cx| this.run_optimize_pdf(cx))))
                            .child(tool_btn("pro-pre", "Preflight", theme, cx.listener(|this, _, _, cx| this.run_preflight_pdf(cx))))
                            .child(tool_btn("pro-audit", "Audit PDF", theme, cx.listener(|this, _, _, cx| this.run_live_pdf_audit(cx))))
                            .child(tool_btn("pro-toc", "Save TOC", theme, cx.listener(|this, _, _, cx| this.run_save_bookmarks_outlines(cx))))
                            .child(tool_btn("pro-autotoc", "Auto-TOC", theme, cx.listener(|this, _, _, cx| this.run_auto_toc_pdf(cx))))
                            .child(tool_btn("pro-refs", "Refs & Stats", theme, cx.listener(|this, _, _, cx| this.run_extract_pdf_refs(cx))))
                            .child(tool_btn("pro-bm", if self.bookmarked_pages.contains(&self.pdf_page_index) { "★ Bookmarked" } else { "☆ Bookmark" }, theme, cx.listener(|this, _, _, cx| {
                                let p = this.pdf_page_index;
                                if let Some(pos) = this.bookmarked_pages.iter().position(|&x| x == p) {
                                    this.bookmarked_pages.remove(pos);
                                } else {
                                    this.bookmarked_pages.push(p);
                                    this.bookmarked_pages.sort_unstable();
                                }
                                cx.notify();
                            })))
                            .child(tool_btn("pro-xfdf", "Copy .xfdf", theme, cx.listener(|this, _, window, cx| this.run_pdf_pro_transform("xfdf", window, cx))))
                            .child(tool_btn("pro-refmd", "Copy Review .md", theme, cx.listener(|this, _, window, cx| this.run_pdf_pro_transform("referee_md", window, cx)))),
                    );

                if let Some(tile) = &self.current_pdf_tile {
                    let mut stage = div()
                        .flex()
                        .items_start()
                        .gap_4()
                        .p_4()
                        .rounded_sm()
                        .bg(theme.void)
                        .border_1()
                        .border_color(theme.smoke)
                        .child(
                            img(ImageSource::Render(Arc::clone(&tile.image)))
                                .w(px(tile.width_px as f32)),
                        );

                    if let (Some(pin_idx), Some(pin_tile)) = (self.pinned_page_index, &self.pinned_pdf_tile) {
                        stage = stage.child(
                            div()
                                .flex()
                                .flex_col()
                                .gap_1()
                                .p_2()
                                .rounded_sm()
                                .bg(theme.soot)
                                .border_1()
                                .border_color(theme.accent)
                                .child(
                                    div()
                                        .text_xs()
                                        .text_color(theme.accent)
                                        .child(format!("PINNED PEEK · PAGE {}", pin_idx + 1)),
                                )
                                .child(
                                    img(ImageSource::Render(Arc::clone(&pin_tile.image)))
                                        .w(px((pin_tile.width_px as f32).min(340.0))),
                                ),
                        );
                    }
                    pane = pane.child(stage);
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
                                    .child("Click 'Attach Local PDF…' above or run 'scientifica lib attach-pdf <ID> <FILE.pdf>'. Drop libpdfium beside the binary or set PDFIUM_PATH for 120 FPS GPU page rasterization."),
                            ),
                    );
                }

                if !self.highlights.is_empty() {
                    let mut hl_box = div()
                        .p_3()
                        .rounded_sm()
                        .bg(theme.void)
                        .border_1()
                        .border_color(theme.smoke)
                        .flex()
                        .flex_col()
                        .gap_1p5()
                        .child(
                            div()
                                .text_xs()
                                .text_color(theme.stone)
                                .child(format!("PERSISTED HIGHLIGHTS ({}) — CLICK TO JUMP PAGE", self.highlights.len())),
                        );
                    for (idx, h) in self.highlights.iter().enumerate() {
                        let jump_page = h.page_index;
                        let hid_del = h.id.clone();
                        hl_box = hl_box.child(
                            div()
                                .flex()
                                .items_center()
                                .justify_between()
                                .gap_2()
                                .py_1()
                                .border_b_1()
                                .border_color(theme.soot)
                                .child(
                                    div()
                                        .id(("hl-jump", idx))
                                        .cursor_pointer()
                                        .text_xs()
                                        .text_color(theme.fog)
                                        .on_mouse_down(
                                            MouseButton::Left,
                                            cx.listener(move |this, _, window, cx| {
                                                this.pdf_page_index = jump_page;
                                                this.refresh_pdf_tile(Some(window));
                                                cx.notify();
                                            }),
                                        )
                                        .child(format!("[p. {} · {}] {}", h.page_index + 1, h.color, h.quote)),
                                )
                                .child(tool_btn(
                                    ("hl-del", idx),
                                    "×",
                                    theme,
                                    cx.listener(move |this, _, _, cx| this.delete_highlight(hid_del.clone(), cx)),
                                )),
                        );
                    }
                    pane = pane.child(hl_box);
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

                let formatted = format_citation(&p, &self.citation_style);
                let formatted_copy = formatted.clone();
                let bib = export_bibtex(std::slice::from_ref(&p));
                let bib_copy = bib.clone();
                let latex_snip = format!("\\cite{{{}}}", p.citekey);
                let quarto_snip = format!("[@{}]", p.citekey);
                let typst_snip = format!("@{}", p.citekey);
                let csl_snip = scientifica_core::citations::export_csl_json(std::slice::from_ref(&p));

                pane = pane
                    .child(style_bar)
                    .child(
                        div()
                            .flex()
                            .flex_wrap()
                            .gap_1p5()
                            .child(tool_btn(
                                "copy-latex-key",
                                "Copy \\cite{key}",
                                theme,
                                cx.listener(move |this, _, _, cx| this.copy_text(latex_snip.clone(), "LaTeX \\cite", cx)),
                            ))
                            .child(tool_btn(
                                "copy-quarto-key",
                                "Copy Quarto [@key]",
                                theme,
                                cx.listener(move |this, _, _, cx| this.copy_text(quarto_snip.clone(), "Quarto [@key]", cx)),
                            ))
                            .child(tool_btn(
                                "copy-typst-key",
                                "Copy Typst @key",
                                theme,
                                cx.listener(move |this, _, _, cx| this.copy_text(typst_snip.clone(), "Typst @key", cx)),
                            ))
                            .child(tool_btn(
                                "copy-csl-json",
                                "Copy CSL-JSON",
                                theme,
                                cx.listener(move |this, _, _, cx| this.copy_text(csl_snip.clone(), "CSL-JSON", cx)),
                            )),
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
                            .gap_2()
                            .child(
                                div()
                                    .flex()
                                    .items_center()
                                    .justify_between()
                                    .child(div().text_xs().text_color(theme.accent).child(self.citation_style.label()))
                                    .child(tool_btn(
                                        "copy-cite",
                                        "Copy Citation",
                                        theme,
                                        cx.listener(move |this, _, _, cx| {
                                            this.copy_text(formatted_copy.clone(), "formatted citation", cx)
                                        }),
                                    )),
                            )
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
                            .gap_2()
                            .child(
                                div()
                                    .flex()
                                    .items_center()
                                    .justify_between()
                                    .child(div().text_xs().text_color(theme.stone).child("BIBTEX"))
                                    .child(tool_btn(
                                        "copy-bib",
                                        "Copy BibTeX",
                                        theme,
                                        cx.listener(move |this, _, _, cx| {
                                            this.copy_text(bib_copy.clone(), "BibTeX entry", cx)
                                        }),
                                    )),
                            )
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
                                cx.listener(|this, _, window, cx| {
                                    this.palette_open = !this.palette_open;
                                    this.focus_handle.focus(window, cx);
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
                                    let _ = this.store.set_meta("theme", if this.dark { "dark" } else { "light" });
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
                |this, id, cx| this.toggle_prisma_stage(id, cx),
                |this, cx| this.sync_library_to_prisma(cx),
                |this, svg, cx| this.copy_text(svg, "PRISMA 2020 SVG", cx),
            ),
            WorkspaceSection::Eln => render_eln_studio(
                &self.lab_entries,
                theme,
                cx,
                |this, cx| this.create_eln_entry(cx),
                |this, id, cx| this.seal_eln(id, cx),
                |this, id, cx| this.delete_eln(id, cx),
                |this, digest, cx| this.copy_text(digest, "SHA-256 witness digest", cx),
                |this, id, cx| this.export_eln_pdf(id, cx),
            ),
            WorkspaceSection::Biostats => render_biostats_studio(
                self.biostats_preset,
                theme,
                cx,
                |this, preset, cx| {
                    this.biostats_preset = preset;
                    cx.notify();
                },
            ),
            WorkspaceSection::Rebuttals => render_rebuttal_studio(
                &self.rebuttals,
                theme,
                cx,
                |this, cx| this.add_rebuttal(cx),
                |this, id, cx| this.cycle_rebuttal_status(id, cx),
                |this, id, cx| this.delete_rebuttal(id, cx),
                |this, tex, cx| this.copy_text(tex, "LaTeX Rebuttal", cx),
                |this, cx| this.export_rebuttal_pdf(cx),
            ),
            WorkspaceSection::Toolkit => render_toolkit_studio(theme, cx, |this, query, cx| {
                this.palette_query = query;
                this.palette_open = true;
                cx.notify();
            }),
        };

        let status_right = if let Some(msg) = &self.toast {
            msg.clone()
        } else {
            let mode = if self.pdf_cache.is_pdfium_active() {
                "PDFium GPU Active"
            } else {
                "Structural Fallback"
            };
            format!("PDF Engine: {} ({})", mode, self.pdf_cache.backend_label())
        };

        let statusbar = div()
            .id("status-bar")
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
            .on_mouse_down(
                MouseButton::Left,
                cx.listener(|this, _, _, cx| {
                    this.toast = None;
                    cx.notify();
                }),
            )
            .child(format!(
                "Local SQLite WAL: {} · {} papers",
                self.db_path.display(),
                self.publications.len()
            ))
            .child(status_right);

        let mut root = div()
            .relative()
            .track_focus(&self.focus_handle)
            .on_key_down(cx.listener(Self::handle_key_down))
            .on_action(cx.listener(|this, _: &TogglePalette, window, cx| {
                this.palette_open = !this.palette_open;
                this.focus_handle.focus(window, cx);
                cx.notify();
            }))
            .on_action(cx.listener(|this, _: &ToggleSearch, window, cx| {
                this.section = WorkspaceSection::Library;
                this.search_active = true;
                this.focus_handle.focus(window, cx);
                cx.notify();
            }))
            .on_action(cx.listener(|this, _: &ToggleTheme, _, cx| {
                this.dark = !this.dark;
                let _ = this.store.set_meta("theme", if this.dark { "dark" } else { "light" });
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
                |this, val, cx| this.copy_text(val, "Omni-Palette value", cx),
            ));
        }

        root
    }
}

fn tool_btn(
    id: impl Into<gpui::ElementId>,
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
