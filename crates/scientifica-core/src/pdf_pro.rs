// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Pure-Rust Acrobat Pro & Scientific PDF Pro Engine (Apache-2.0, zero GPL/AGPL deps):
// - Canonical rotation-invariant 0..1 geometry, CropBox mapping & Organize Pages remapping
// - 13 Acrobat/Scientific annotation kinds + Adobe XFDF XML & Referee Markdown export
// - Scientific Table Extractor (CSV, Markdown, LaTeX booktabs)
// - Manuscript v1 vs v2 Word-Level LCS Diff (numeric/p-value alerts) & RGBA Visual Pixel Diff
// - Pure-Rust ISO 32000 binary PDF manipulation: Burn Annotations, Double-Blind Metadata Sanitizer,
//   Diagonal Watermarks, Sequential Bates Numbering, CropBox Margin Trim, Page Rotation & PDF Merge.

use flate2::read::{DeflateDecoder, ZlibDecoder};
use flate2::write::ZlibEncoder;
use flate2::Compression;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, VecDeque};
use std::io::{Read, Write};

// ---------------------------------------------------------------------------
// 1. Canonical PDF Coordinate Geometry (1:1 parity with Web & Swift/Kotlin)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct NormPoint {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct NormRect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct PdfBox {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct PageRemapOp {
    /// 1-indexed original page number, or 0 for a newly inserted blank page
    pub source_page: usize,
    /// Additional clockwise rotation in degrees (0, 90, 180, 270)
    pub rotate_delta: i32,
}

pub fn normalize_angle(deg: i32) -> i32 {
    let snapped = ((deg as f64 / 90.0).round() as i32 * 90).rem_euclid(360);
    match snapped {
        90 | 180 | 270 => snapped,
        _ => 0,
    }
}

pub fn screen_to_canonical_point(pt: NormPoint, view_rotation: i32) -> NormPoint {
    let r = normalize_angle(view_rotation);
    let x = pt.x.clamp(0.0, 1.0);
    let y = pt.y.clamp(0.0, 1.0);
    match r {
        90 => NormPoint { x: y, y: 1.0 - x },
        180 => NormPoint { x: 1.0 - x, y: 1.0 - y },
        270 => NormPoint { x: 1.0 - y, y: x },
        _ => NormPoint { x, y },
    }
}

pub fn canonical_to_screen_point(pt: NormPoint, view_rotation: i32) -> NormPoint {
    let r = normalize_angle(view_rotation);
    let x = pt.x.clamp(0.0, 1.0);
    let y = pt.y.clamp(0.0, 1.0);
    match r {
        90 => NormPoint { x: 1.0 - y, y: x },
        180 => NormPoint { x: 1.0 - x, y: 1.0 - y },
        270 => NormPoint { x: y, y: 1.0 - x },
        _ => NormPoint { x, y },
    }
}

pub fn screen_to_canonical_rect(rect: NormRect, view_rotation: i32) -> NormRect {
    let p1 = screen_to_canonical_point(NormPoint { x: rect.x, y: rect.y }, view_rotation);
    let p2 = screen_to_canonical_point(
        NormPoint { x: rect.x + rect.w, y: rect.y + rect.h },
        view_rotation,
    );
    let x = p1.x.min(p2.x);
    let y = p1.y.min(p2.y);
    NormRect {
        x,
        y,
        w: (p1.x.max(p2.x) - x).max(0.0),
        h: (p1.y.max(p2.y) - y).max(0.0),
    }
}

pub fn canonical_to_screen_rect(rect: NormRect, view_rotation: i32) -> NormRect {
    let p1 = canonical_to_screen_point(NormPoint { x: rect.x, y: rect.y }, view_rotation);
    let p2 = canonical_to_screen_point(
        NormPoint { x: rect.x + rect.w, y: rect.y + rect.h },
        view_rotation,
    );
    let x = p1.x.min(p2.x);
    let y = p1.y.min(p2.y);
    NormRect {
        x,
        y,
        w: (p1.x.max(p2.x) - x).max(0.0),
        h: (p1.y.max(p2.y) - y).max(0.0),
    }
}

pub fn canonical_to_pdf_user_point(
    pt: NormPoint,
    crop_box: PdfBox,
    intrinsic_rotate: i32,
) -> (f64, f64) {
    let raw_tl = screen_to_canonical_point(pt, intrinsic_rotate);
    (
        crop_box.x + raw_tl.x * crop_box.width,
        crop_box.y + (1.0 - raw_tl.y) * crop_box.height,
    )
}

pub fn canonical_to_pdf_user_rect(
    rect: NormRect,
    crop_box: PdfBox,
    intrinsic_rotate: i32,
) -> PdfBox {
    let (x1, y1) = canonical_to_pdf_user_point(
        NormPoint { x: rect.x, y: rect.y },
        crop_box,
        intrinsic_rotate,
    );
    let (x2, y2) = canonical_to_pdf_user_point(
        NormPoint { x: rect.x + rect.w, y: rect.y + rect.h },
        crop_box,
        intrinsic_rotate,
    );
    let x = x1.min(x2);
    let y = y1.min(y2);
    PdfBox {
        x,
        y,
        width: (x1.max(x2) - x).max(1.0),
        height: (y1.max(y2) - y).max(1.0),
    }
}

pub fn merge_selection_rects(rects: &[NormRect]) -> Vec<NormRect> {
    let mut valid: Vec<NormRect> = rects
        .iter()
        .copied()
        .filter(|r| r.w > 0.002 && r.h > 0.003)
        .collect();
    if valid.len() <= 1 {
        return valid;
    }
    valid.sort_by(|a, b| {
        if (a.y - b.y).abs() > 0.008 {
            a.y.total_cmp(&b.y)
        } else {
            a.x.total_cmp(&b.x)
        }
    });
    let mut merged: Vec<NormRect> = Vec::with_capacity(valid.len());
    for r in valid {
        if let Some(prev) = merged.last_mut() {
            let prev_mid = prev.y + prev.h * 0.5;
            let r_mid = r.y + r.h * 0.5;
            let same_line = (prev_mid - r_mid).abs() <= prev.h.max(r.h) * 0.55;
            let horiz_close = r.x <= prev.x + prev.w + 0.012 && r.x + r.w >= prev.x - 0.006;
            if same_line && horiz_close {
                let x1 = prev.x.min(r.x);
                let y1 = prev.y.min(r.y);
                let x2 = (prev.x + prev.w).max(r.x + r.w);
                let y2 = (prev.y + prev.h).max(r.y + r.h);
                prev.x = x1;
                prev.y = y1;
                prev.w = x2 - x1;
                prev.h = y2 - y1;
                continue;
            }
        }
        merged.push(r);
    }
    merged
}

pub fn parse_page_range(input: &str, max_pages: usize) -> Vec<usize> {
    if max_pages == 0 {
        return vec![];
    }
    let trimmed = input.trim().to_lowercase();
    if trimmed.is_empty() || trimmed == "all" {
        return (1..=max_pages).collect();
    }
    let mut set = BTreeSet::new();
    for part in trimmed.split(|c: char| c == ',' || c == ';' || c.is_whitespace()) {
        if part.is_empty() {
            continue;
        }
        if let Some((a_s, b_s)) = part.split_once('-') {
            if let (Ok(a), Ok(b)) = (a_s.trim().parse::<usize>(), b_s.trim().parse::<usize>()) {
                let ca = a.clamp(1, max_pages);
                let cb = b.clamp(1, max_pages);
                for p in ca.min(cb)..=ca.max(cb) {
                    set.insert(p);
                }
            }
        } else if let Ok(p) = part.parse::<usize>() {
            if (1..=max_pages).contains(&p) {
                set.insert(p);
            }
        }
    }
    set.into_iter().collect()
}

pub fn compute_calibrated_distance(
    start: NormPoint,
    end: NormPoint,
    page_width_pt: f64,
    page_height_pt: f64,
    units_per_pt: f64,
) -> f64 {
    let dx = (end.x - start.x) * page_width_pt;
    let dy = (end.y - start.y) * page_height_pt;
    dx.hypot(dy) * units_per_pt
}

// ---------------------------------------------------------------------------
// 2. Acrobat Pro + Scientific PDF Pro Annotations (13 kinds + XFDF + Referee .md)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MarkupColor {
    Amber,
    Emerald,
    Blue,
    Red,
    Slate,
}

impl MarkupColor {
    pub fn hex(self) -> &'static str {
        match self {
            Self::Amber => "#d97706",
            Self::Emerald => "#007a4d",
            Self::Blue => "#0265dc",
            Self::Red => "#d31510",
            Self::Slate => "#6e6e6e",
        }
    }

    pub fn rgb(self) -> (f64, f64, f64) {
        match self {
            Self::Amber => (0.96, 0.62, 0.04),
            Self::Emerald => (0.00, 0.48, 0.30),
            Self::Blue => (0.01, 0.40, 0.86),
            Self::Red => (0.83, 0.08, 0.06),
            Self::Slate => (0.43, 0.43, 0.43),
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Amber => "Key Finding",
            Self::Emerald => "Method",
            Self::Blue => "Equation",
            Self::Red => "Critique",
            Self::Slate => "Follow-up",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AnnotationKind {
    Highlight,
    Underline,
    Squiggly,
    Strikethrough,
    AreaHighlight,
    Ink,
    Line,
    Arrow,
    Rect,
    Ellipse,
    Note,
    Text,
    Stamp,
    Redaction,
    Signature,
    Measure,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfProAnnotation {
    pub id: String,
    pub kind: AnnotationKind,
    pub page: usize,
    pub color: MarkupColor,
    #[serde(default)]
    pub rects: Vec<NormRect>,
    #[serde(default)]
    pub rect: Option<NormRect>,
    #[serde(default)]
    pub points: Vec<NormPoint>,
    #[serde(default)]
    pub start: Option<NormPoint>,
    #[serde(default)]
    pub end: Option<NormPoint>,
    #[serde(default)]
    pub x: Option<f64>,
    #[serde(default)]
    pub y: Option<f64>,
    #[serde(default)]
    pub quote: String,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub stroke_width: f64,
    #[serde(default)]
    pub font_size: f64,
    #[serde(default)]
    pub created_at: String,
}

pub fn rotate_annotation_canonical(ann: &PdfProAnnotation, delta: i32) -> PdfProAnnotation {
    let r = normalize_angle(delta);
    let mut out = ann.clone();
    if r == 0 {
        return out;
    }
    out.rects = ann
        .rects
        .iter()
        .map(|b| canonical_to_screen_rect(*b, r))
        .collect();
    out.rect = ann.rect.map(|b| canonical_to_screen_rect(b, r));
    out.points = ann
        .points
        .iter()
        .map(|p| canonical_to_screen_point(*p, r))
        .collect();
    out.start = ann.start.map(|p| canonical_to_screen_point(p, r));
    out.end = ann.end.map(|p| canonical_to_screen_point(p, r));
    if let (Some(x), Some(y)) = (ann.x, ann.y) {
        let p = canonical_to_screen_point(NormPoint { x, y }, r);
        out.x = Some(p.x);
        out.y = Some(p.y);
    }
    out
}

pub fn remap_annotations_after_organize(
    annotations: &[PdfProAnnotation],
    operations: &[PageRemapOp],
) -> Vec<PdfProAnnotation> {
    let mut by_source: HashMap<usize, Vec<&PdfProAnnotation>> = HashMap::new();
    for a in annotations {
        by_source.entry(a.page).or_default().push(a);
    }
    let mut out = Vec::new();
    let mut seen: HashMap<usize, usize> = HashMap::new();
    for (idx, op) in operations.iter().enumerate() {
        if op.source_page == 0 {
            continue;
        }
        let new_page = idx + 1;
        let Some(orig_list) = by_source.get(&op.source_page) else {
            continue;
        };
        let dup_idx = *seen.get(&op.source_page).unwrap_or(&0);
        seen.insert(op.source_page, dup_idx + 1);
        for ann in orig_list {
            let mut rotated = rotate_annotation_canonical(ann, op.rotate_delta);
            if dup_idx > 0 {
                rotated.id = format!("{}-dup{}", rotated.id, dup_idx);
            }
            rotated.page = new_page;
            out.push(rotated);
        }
    }
    out
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

pub fn export_annotations_xfdf(annotations: &[PdfProAnnotation], file_name: &str) -> String {
    let mut rows = Vec::new();
    for ann in annotations {
        let page0 = ann.page.saturating_sub(1);
        let hex = ann.color.hex();
        let author_attr = if ann.author.is_empty() {
            String::new()
        } else {
            format!(" title=\"{}\"", xml_escape(&ann.author))
        };
        let date_attr = format!(" creationdate=\"{}\"", xml_escape(&ann.created_at));
        let tag = match ann.kind {
            AnnotationKind::Highlight => "highlight",
            AnnotationKind::Underline => "underline",
            AnnotationKind::Squiggly => "squiggly",
            AnnotationKind::Strikethrough => "strikeout",
            AnnotationKind::Note => "text",
            AnnotationKind::Text => "freetext",
            AnnotationKind::Stamp => "stamp",
            AnnotationKind::Line | AnnotationKind::Arrow | AnnotationKind::Measure => "line",
            AnnotationKind::Ellipse => "circle",
            AnnotationKind::Ink => "ink",
            _ => "square",
        };
        let r = ann
            .rect
            .or_else(|| ann.rects.first().copied())
            .unwrap_or(NormRect {
                x: ann.x.unwrap_or(0.1),
                y: ann.y.unwrap_or(0.1),
                w: 0.12,
                h: 0.03,
            });
        let rect_attr = format!(
            "{:.1},{:.1},{:.1},{:.1}",
            r.x * 612.0,
            (1.0 - r.y - r.h) * 792.0,
            (r.x + r.w) * 612.0,
            (1.0 - r.y) * 792.0
        );
        let body = if !ann.quote.is_empty() && !ann.text.is_empty() {
            format!("{} — {}", ann.quote, ann.text)
        } else if !ann.quote.is_empty() {
            ann.quote.clone()
        } else if !ann.text.is_empty() {
            ann.text.clone()
        } else {
            ann.label.clone()
        };
        rows.push(format!(
            "    <{tag} page=\"{page0}\" color=\"{hex}\" name=\"{}\" rect=\"{rect_attr}\"{author_attr}{date_attr}><contents>{}</contents></{tag}>",
            xml_escape(&ann.id),
            xml_escape(&body)
        ));
    }
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<xfdf xmlns=\"http://ns.adobe.com/xfdf/\" xml:space=\"preserve\">\n  <f href=\"{}\" />\n  <annots>\n{}\n  </annots>\n</xfdf>",
        xml_escape(file_name),
        rows.join("\n")
    )
}

fn xml_unescape(s: &str) -> String {
    s.replace("&quot;", "\"")
        .replace("&gt;", ">")
        .replace("&lt;", "<")
        .replace("&amp;", "&")
}

fn color_from_hex(hex: &str) -> MarkupColor {
    let h = hex.trim().to_lowercase();
    if h.contains("059669") || h.contains("10b981") || h.contains("14b8a6") {
        MarkupColor::Emerald
    } else if h.contains("1c447c") || h.contains("3b82f6") || h.contains("6366f1") {
        MarkupColor::Blue
    } else if h.contains("b91c1c") || h.contains("ef4444") || h.contains("f43f5e") || h.contains("dc2626") {
        MarkupColor::Red
    } else if h.contains("475569") || h.contains("64748b") || h.contains("8b5cf6") {
        MarkupColor::Slate
    } else {
        MarkupColor::Amber
    }
}

fn parse_xml_attr(tag_head: &str, name: &str) -> Option<String> {
    let pat = format!("{name}=\"");
    let start = tag_head.find(&pat)? + pat.len();
    let end = tag_head[start..].find('"')?;
    Some(xml_unescape(&tag_head[start..start + end]))
}

/// Imports standard Adobe Acrobat / Zotero / Scientifica XFDF XML back into canonical annotations
/// for full bidirectional cross-platform markup interchange.
pub fn import_annotations_xfdf(xml: &str) -> Vec<PdfProAnnotation> {
    let mut out = Vec::new();
    let tags = [
        ("highlight", AnnotationKind::Highlight),
        ("underline", AnnotationKind::Underline),
        ("squiggly", AnnotationKind::Squiggly),
        ("strikeout", AnnotationKind::Strikethrough),
        ("text", AnnotationKind::Note),
        ("freetext", AnnotationKind::Text),
        ("stamp", AnnotationKind::Stamp),
        ("square", AnnotationKind::Rect),
        ("circle", AnnotationKind::Ellipse),
        ("line", AnnotationKind::Line),
        ("ink", AnnotationKind::Ink),
    ];

    let mut pos = 0usize;
    let mut seq = 0usize;
    while let Some(rel_lt) = xml[pos..].find('<') {
        let tag_start = pos + rel_lt;
        let rest = &xml[tag_start + 1..];
        if rest.starts_with('/') || rest.starts_with('?') || rest.starts_with('!') {
            pos = tag_start + 1;
            continue;
        }
        let Some(gt_rel) = rest.find('>') else { break };
        let head = &rest[..gt_rel];
        let tag_name = head
            .split(|c: char| c.is_whitespace() || c == '/')
            .next()
            .unwrap_or("")
            .to_ascii_lowercase();

        if let Some((_, kind)) = tags.iter().find(|(t, _)| *t == tag_name) {
            let self_closing = head.ends_with('/');
            let after_open = tag_start + 1 + gt_rel + 1;
            let close_pat = format!("</{tag_name}>");
            let (inner, next_pos) = if self_closing {
                ("", after_open)
            } else if let Some(close_rel) = xml[after_open..].to_ascii_lowercase().find(&close_pat) {
                (&xml[after_open..after_open + close_rel], after_open + close_rel + close_pat.len())
            } else {
                ("", after_open)
            };

            let contents = if let Some(cs) = inner.find("<contents>") {
                if let Some(ce) = inner[cs + 10..].find("</contents>") {
                    xml_unescape(&inner[cs + 10..cs + 10 + ce])
                } else {
                    String::new()
                }
            } else {
                String::new()
            };

            let page = parse_xml_attr(head, "page")
                .and_then(|s| s.parse::<usize>().ok())
                .map(|p0| p0 + 1)
                .unwrap_or(1);
            let id = parse_xml_attr(head, "name").unwrap_or_else(|| format!("xfdf-{seq}"));
            seq += 1;
            let color = parse_xml_attr(head, "color")
                .map(|c| color_from_hex(&c))
                .unwrap_or(MarkupColor::Amber);
            let author = parse_xml_attr(head, "title").unwrap_or_default();
            let created_at = parse_xml_attr(head, "creationdate")
                .unwrap_or_else(|| "2026-12-31T00:00:00Z".into());

            let norm_rect = parse_xml_attr(head, "rect").and_then(|rs| {
                let nums: Vec<f64> = rs
                    .split(',')
                    .filter_map(|t| t.trim().parse::<f64>().ok())
                    .collect();
                if nums.len() == 4 {
                    let x1 = (nums[0].min(nums[2]) / 612.0).clamp(0.0, 1.0);
                    let x2 = (nums[0].max(nums[2]) / 612.0).clamp(0.0, 1.0);
                    let y_top = (1.0 - nums[1].max(nums[3]) / 792.0).clamp(0.0, 1.0);
                    let y_bot = (1.0 - nums[1].min(nums[3]) / 792.0).clamp(0.0, 1.0);
                    Some(NormRect {
                        x: x1,
                        y: y_top,
                        w: (x2 - x1).max(0.01),
                        h: (y_bot - y_top).max(0.01),
                    })
                } else {
                    None
                }
            });

            let actual_kind = if *kind == AnnotationKind::Rect && contents.contains("[REDACTED]") {
                AnnotationKind::Redaction
            } else {
                kind.clone()
            };

            let (rects, rect, x, y, quote, text, label) = match actual_kind {
                AnnotationKind::Highlight
                | AnnotationKind::Underline
                | AnnotationKind::Squiggly
                | AnnotationKind::Strikethrough => (
                    norm_rect.into_iter().collect(),
                    None,
                    None,
                    None,
                    contents,
                    String::new(),
                    String::new(),
                ),
                AnnotationKind::Note | AnnotationKind::Text => (
                    vec![],
                    None,
                    norm_rect.map(|r| r.x),
                    norm_rect.map(|r| r.y),
                    String::new(),
                    contents,
                    String::new(),
                ),
                AnnotationKind::Stamp => (
                    vec![],
                    norm_rect,
                    None,
                    None,
                    String::new(),
                    String::new(),
                    parse_xml_attr(head, "icon").unwrap_or(contents),
                ),
                _ => (vec![], norm_rect, None, None, String::new(), String::new(), contents),
            };

            out.push(PdfProAnnotation {
                id,
                kind: actual_kind,
                page,
                color,
                rects,
                rect,
                points: vec![],
                start: norm_rect.map(|r| NormPoint { x: r.x, y: r.y }),
                end: norm_rect.map(|r| NormPoint { x: r.x + r.w, y: r.y + r.h }),
                x,
                y,
                quote,
                text,
                label,
                author,
                status: "open".into(),
                stroke_width: 2.0,
                font_size: 11.0,
                created_at,
            });
            pos = next_pos;
            continue;
        }
        pos = tag_start + 1 + gt_rel + 1;
    }
    out
}

pub fn export_referee_summary_markdown(
    title: &str,
    citekey: &str,
    annotations: &[PdfProAnnotation],
) -> String {
    let mut sorted = annotations.to_vec();
    sorted.sort_by(|a, b| a.page.cmp(&b.page).then_with(|| a.created_at.cmp(&b.created_at)));
    let mut lines = vec![
        "# Peer-Review & PDF Markup Summary".to_string(),
        String::new(),
        format!("- **Manuscript:** {title}"),
        format!("- **Citekey:** `{citekey}`"),
        format!("- **Total Marks:** {}", sorted.len()),
        String::new(),
    ];
    let mut cur_page = 0usize;
    for ann in &sorted {
        if ann.page != cur_page {
            cur_page = ann.page;
            lines.push(format!("## Page {cur_page}"));
            lines.push(String::new());
        }
        let body = if !ann.quote.is_empty() {
            format!("“{}”", ann.quote)
        } else if !ann.text.is_empty() {
            ann.text.clone()
        } else if !ann.label.is_empty() {
            ann.label.clone()
        } else {
            ann.color.label().to_string()
        };
        lines.push(format!(
            "- **{:?} ({})**: {}",
            ann.kind,
            ann.color.label(),
            body
        ));
    }
    lines.join("\n")
}

// ---------------------------------------------------------------------------
// 3. Scientific Table Extractor (CSV, Markdown, LaTeX booktabs)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RawTextGlyphBox {
    pub text: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtractedTable {
    pub rows: Vec<Vec<String>>,
    pub csv: String,
    pub markdown: String,
    pub latex: String,
}

fn escape_csv_cell(cell: &str) -> String {
    if cell.contains(',') || cell.contains('"') || cell.contains('\n') || cell.contains('\r') {
        format!("\"{}\"", cell.replace('"', "\"\""))
    } else {
        cell.to_string()
    }
}

fn escape_latex_cell(cell: &str) -> String {
    let mut out = String::with_capacity(cell.len() + 8);
    for ch in cell.chars() {
        match ch {
            '\\' => out.push_str("\\textbackslash{}"),
            '&' | '%' | '$' | '#' | '_' | '{' | '}' => {
                out.push('\\');
                out.push(ch);
            }
            '~' => out.push_str("\\textasciitilde{}"),
            '^' => out.push_str("\\textasciicircum{}"),
            _ => out.push(ch),
        }
    }
    out
}

pub fn extract_table_from_text_boxes(
    boxes: &[RawTextGlyphBox],
    region: NormRect,
) -> ExtractedTable {
    let rx2 = region.x + region.w;
    let ry2 = region.y + region.h;
    let mut inside: Vec<&RawTextGlyphBox> = boxes
        .iter()
        .filter(|b| {
            if b.text.trim().is_empty() {
                return false;
            }
            let cx = b.x + b.w * 0.5;
            let cy = b.y + b.h * 0.5;
            cx >= region.x && cx <= rx2 && cy >= region.y && cy <= ry2
        })
        .collect();

    if inside.is_empty() {
        return ExtractedTable {
            rows: vec![],
            csv: String::new(),
            markdown: String::new(),
            latex: String::new(),
        };
    }

    inside.sort_by(|a, b| a.y.total_cmp(&b.y).then_with(|| a.x.total_cmp(&b.x)));
    let median_h = inside[inside.len() / 2].h.max(0.008);
    let row_tol = (median_h * 0.65).max(0.006);

    let mut row_groups: Vec<Vec<&RawTextGlyphBox>> = Vec::new();
    for item in inside {
        let mid = item.y + item.h * 0.5;
        if let Some(last) = row_groups.last_mut() {
            let last_mid = last.iter().map(|x| x.y + x.h * 0.5).sum::<f64>() / last.len() as f64;
            if (mid - last_mid).abs() <= row_tol {
                last.push(item);
                continue;
            }
        }
        row_groups.push(vec![item]);
    }

    struct Span {
        text: String,
        x1: f64,
        x2: f64,
    }
    let word_gap_tol = (median_h * 1.15).max(0.012);
    let row_spans: Vec<Vec<Span>> = row_groups
        .into_iter()
        .map(|mut row| {
            row.sort_by(|a, b| a.x.total_cmp(&b.x));
            let mut spans: Vec<Span> = Vec::new();
            for item in row {
                let t = item.text.trim();
                if let Some(prev) = spans.last_mut() {
                    if item.x - prev.x2 <= word_gap_tol {
                        prev.text = format!("{} {}", prev.text, t);
                        prev.x2 = prev.x2.max(item.x + item.w);
                        continue;
                    }
                }
                spans.push(Span {
                    text: t.to_string(),
                    x1: item.x,
                    x2: item.x + item.w,
                });
            }
            spans
        })
        .collect();

    let mut all_lefts: Vec<f64> = row_spans
        .iter()
        .flat_map(|r| r.iter().map(|s| s.x1))
        .collect();
    all_lefts.sort_by(|a, b| a.total_cmp(b));
    let col_tol = (region.w * 0.045).max(0.025);
    let mut anchors: Vec<f64> = Vec::new();
    for lx in all_lefts {
        if !anchors.iter().any(|c| (c - lx).abs() <= col_tol) {
            anchors.push(lx);
        }
    }
    anchors.sort_by(|a, b| a.total_cmp(b));

    let ncols = anchors.len().max(1);
    let grid: Vec<Vec<String>> = row_spans
        .into_iter()
        .map(|spans| {
            let mut row = vec![String::new(); ncols];
            for sp in spans {
                let mut best_c = 0;
                let mut best_d = f64::INFINITY;
                for (c, &ax) in anchors.iter().enumerate() {
                    let d = (sp.x1 - ax).abs();
                    if d < best_d {
                        best_d = d;
                        best_c = c;
                    }
                }
                if row[best_c].is_empty() {
                    row[best_c] = sp.text;
                } else {
                    row[best_c] = format!("{} {}", row[best_c], sp.text);
                }
            }
            row
        })
        .collect();

    let active_cols: Vec<usize> = (0..ncols)
        .filter(|&c| grid.iter().any(|r| !r[c].trim().is_empty()))
        .collect();
    let rows: Vec<Vec<String>> = grid
        .into_iter()
        .map(|r| active_cols.iter().map(|&c| r[c].clone()).collect())
        .collect();

    let csv = rows
        .iter()
        .map(|r| r.iter().map(|c| escape_csv_cell(c)).collect::<Vec<_>>().join(","))
        .collect::<Vec<_>>()
        .join("\n");

    let header = rows.first().cloned().unwrap_or_default();
    let mut md_lines = Vec::new();
    if !rows.is_empty() {
        md_lines.push(format!(
            "| {} |",
            header
                .iter()
                .map(|c| c.replace('|', "\\|"))
                .collect::<Vec<_>>()
                .join(" | ")
        ));
        md_lines.push(format!(
            "| {} |",
            header.iter().map(|_| "---").collect::<Vec<_>>().join(" | ")
        ));
        for r in rows.iter().skip(1) {
            md_lines.push(format!(
                "| {} |",
                r.iter()
                    .map(|c| c.replace('|', "\\|"))
                    .collect::<Vec<_>>()
                    .join(" | ")
            ));
        }
    }
    let markdown = md_lines.join("\n");

    let col_spec: String = (0..header.len())
        .map(|i| if i == 0 { 'l' } else { 'r' })
        .collect();
    let mut latex_lines = Vec::new();
    if !rows.is_empty() {
        latex_lines.push(format!("\\begin{{tabular}}{{{col_spec}}}"));
        latex_lines.push("\\toprule".to_string());
        latex_lines.push(format!(
            "{} \\\\",
            header
                .iter()
                .map(|c| escape_latex_cell(c))
                .collect::<Vec<_>>()
                .join(" & ")
        ));
        latex_lines.push("\\midrule".to_string());
        for r in rows.iter().skip(1) {
            latex_lines.push(format!(
                "{} \\\\",
                r.iter()
                    .map(|c| escape_latex_cell(c))
                    .collect::<Vec<_>>()
                    .join(" & ")
            ));
        }
        latex_lines.push("\\bottomrule".to_string());
        latex_lines.push("\\end{tabular}".to_string());
    }
    let latex = latex_lines.join("\n");

    ExtractedTable {
        rows,
        csv,
        markdown,
        latex,
    }
}

// ---------------------------------------------------------------------------
// 4. Manuscript Revision Diff Engine (Word LCS + Numeric Alerts + Pixel Diff)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DiffOp {
    Equal,
    Insert,
    Delete,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiffToken {
    pub op: DiffOp,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChangedNumber {
    pub before: String,
    pub after: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PageTextDiffResult {
    pub page: usize,
    pub tokens: Vec<DiffToken>,
    pub insertions: usize,
    pub deletions: usize,
    pub changed_numbers: Vec<ChangedNumber>,
}

fn lcs_diff_words<'a>(a: &[&'a str], b: &[&'a str]) -> Vec<DiffToken> {
    let m = a.len();
    let n = b.len();
    if m == 0 {
        return b
            .iter()
            .map(|w| DiffToken { op: DiffOp::Insert, text: (*w).to_string() })
            .collect();
    }
    if n == 0 {
        return a
            .iter()
            .map(|w| DiffToken { op: DiffOp::Delete, text: (*w).to_string() })
            .collect();
    }
    let stride = n + 1;
    let mut dp = vec![0u32; (m + 1) * stride];
    for i in (0..m).rev() {
        for j in (0..n).rev() {
            if a[i] == b[j] {
                dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)] + 1;
            } else {
                dp[i * stride + j] = dp[(i + 1) * stride + j].max(dp[i * stride + (j + 1)]);
            }
        }
    }
    let mut out = Vec::new();
    let (mut i, mut j) = (0usize, 0usize);
    while i < m && j < n {
        if a[i] == b[j] {
            out.push(DiffToken { op: DiffOp::Equal, text: a[i].to_string() });
            i += 1;
            j += 1;
        } else if dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)] {
            out.push(DiffToken { op: DiffOp::Delete, text: a[i].to_string() });
            i += 1;
        } else {
            out.push(DiffToken { op: DiffOp::Insert, text: b[j].to_string() });
            j += 1;
        }
    }
    while i < m {
        out.push(DiffToken { op: DiffOp::Delete, text: a[i].to_string() });
        i += 1;
    }
    while j < n {
        out.push(DiffToken { op: DiffOp::Insert, text: b[j].to_string() });
        j += 1;
    }
    out
}

fn extract_numbers(s: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    for ch in s.chars() {
        if ch.is_ascii_digit() || (ch == '.' && !cur.is_empty()) || (ch == '%' && !cur.is_empty()) {
            cur.push(ch);
        } else if !cur.is_empty() {
            if cur.chars().any(|c| c.is_ascii_digit()) {
                out.push(cur.clone());
            }
            cur.clear();
        }
    }
    if cur.chars().any(|c| c.is_ascii_digit()) {
        out.push(cur);
    }
    out
}

pub fn diff_page_text(text_a: &str, text_b: &str, page: usize) -> PageTextDiffResult {
    let tok_a: Vec<&str> = text_a.split_whitespace().collect();
    let tok_b: Vec<&str> = text_b.split_whitespace().collect();
    let mut raw = Vec::new();
    if tok_a.len() <= 450 && tok_b.len() <= 450 {
        raw.extend(lcs_diff_words(&tok_a, &tok_b));
    } else {
        let max_len = tok_a.len().max(tok_b.len());
        let mut idx = 0;
        while idx < max_len {
            let slice_a = &tok_a[idx.min(tok_a.len())..(idx + 300).min(tok_a.len())];
            let slice_b = &tok_b[idx.min(tok_b.len())..(idx + 300).min(tok_b.len())];
            raw.extend(lcs_diff_words(slice_a, slice_b));
            idx += 300;
        }
    }

    let mut tokens: Vec<DiffToken> = Vec::new();
    let mut insertions = 0usize;
    let mut deletions = 0usize;
    for t in raw {
        match t.op {
            DiffOp::Insert => insertions += 1,
            DiffOp::Delete => deletions += 1,
            DiffOp::Equal => {}
        }
        if let Some(prev) = tokens.last_mut() {
            if prev.op == t.op {
                prev.text.push(' ');
                prev.text.push_str(&t.text);
                continue;
            }
        }
        tokens.push(t);
    }

    let mut changed_numbers = Vec::new();
    for pair in tokens.windows(2) {
        if pair[0].op == DiffOp::Delete && pair[1].op == DiffOp::Insert {
            let na = extract_numbers(&pair[0].text);
            let nb = extract_numbers(&pair[1].text);
            if !na.is_empty() && !nb.is_empty() && na != nb {
                changed_numbers.push(ChangedNumber {
                    before: pair[0].text.chars().take(60).collect(),
                    after: pair[1].text.chars().take(60).collect(),
                });
            }
        }
    }

    PageTextDiffResult {
        page,
        tokens,
        insertions,
        deletions,
        changed_numbers,
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct VisualDiffStats {
    pub changed_pixels: usize,
    pub total_pixels: usize,
    pub change_percent: f64,
}

pub fn compute_visual_pixel_diff(
    img_a: &[u8],
    img_b: &[u8],
    out_buf: &mut [u8],
    threshold: u16,
) -> VisualDiffStats {
    let len = img_a.len().min(img_b.len()).min(out_buf.len()) & !3;
    let total_pixels = len / 4;
    let mut changed_pixels = 0usize;
    let mut i = 0usize;
    while i < len {
        let (ra, ga, ba) = (img_a[i] as u16, img_a[i + 1] as u16, img_a[i + 2] as u16);
        let (rb, gb, bb) = (img_b[i] as u16, img_b[i + 1] as u16, img_b[i + 2] as u16);
        let diff = ra.abs_diff(rb) + ga.abs_diff(gb) + ba.abs_diff(bb);
        if diff > threshold {
            changed_pixels += 1;
            if rb + gb + bb < ra + ga + ba {
                out_buf[i] = 28;
                out_buf[i + 1] = 68;
                out_buf[i + 2] = 172;
                out_buf[i + 3] = 255;
            } else {
                out_buf[i] = 198;
                out_buf[i + 1] = 40;
                out_buf[i + 2] = 40;
                out_buf[i + 3] = 255;
            }
        } else {
            let luma = (rb as f64) * 0.299 + (gb as f64) * 0.587 + (bb as f64) * 0.114;
            let gray = (255.0 - (255.0 - luma) * 0.35).round().clamp(0.0, 255.0) as u8;
            out_buf[i] = gray;
            out_buf[i + 1] = gray;
            out_buf[i + 2] = gray;
            out_buf[i + 3] = 255;
        }
        i += 4;
    }
    VisualDiffStats {
        changed_pixels,
        total_pixels,
        change_percent: if total_pixels > 0 {
            (changed_pixels as f64 / total_pixels as f64) * 100.0
        } else {
            0.0
        },
    }
}

pub fn export_diff_summary_markdown(
    name_a: &str,
    name_b: &str,
    diffs: &[PageTextDiffResult],
) -> String {
    let changed: Vec<&PageTextDiffResult> = diffs
        .iter()
        .filter(|d| d.insertions > 0 || d.deletions > 0)
        .collect();
    let mut lines = vec![
        "# Manuscript Revision Diff Summary".to_string(),
        String::new(),
        format!("- **Baseline (v1):** {name_a}"),
        format!("- **Revised (v2):** {name_b}"),
        format!("- **Pages with text edits:** {} / {}", changed.len(), diffs.len()),
        String::new(),
    ];
    for d in changed {
        lines.push(format!(
            "## Page {} (+{} / -{} words)",
            d.page, d.insertions, d.deletions
        ));
        lines.push(String::new());
        if !d.changed_numbers.is_empty() {
            lines.push("**Numeric / Statistical Edits:**".to_string());
            for n in d.changed_numbers.iter().take(12) {
                lines.push(format!("- `{}` → `{}`", n.before, n.after));
            }
            lines.push(String::new());
        }
    }
    lines.join("\n")
}

// ---------------------------------------------------------------------------
// 5. Clean-Room Pure-Rust ISO 32000 Binary PDF Engineering Engine
//    (Zero GPL/AGPL deps; real incremental-update & object-rewriting binary PDFs)
// ---------------------------------------------------------------------------

fn pdf_escape_literal(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 4);
    for ch in s.chars() {
        let mapped = match ch {
            '“' | '”' => '"',
            '‘' | '’' => '\'',
            '—' | '–' => '-',
            'µ' | 'μ' => 'u',
            '×' => 'x',
            '°' => ' ',
            c if c.is_ascii() && (c as u32) >= 0x20 && (c as u32) <= 0x7E => c,
            _ => '?',
        };
        match mapped {
            '\\' => out.push_str("\\\\"),
            '(' => out.push_str("\\("),
            ')' => out.push_str("\\)"),
            c => out.push(c),
        }
    }
    out
}

/// Generates a clean, spec-compliant `%PDF-1.4` document with selectable Helvetica text
/// and optional `/Info` metadata (useful for standalone reports and binary PDF round-trip tests).
pub fn create_minimal_pdf(title: &str, author: &str, page_texts: &[&str]) -> Vec<u8> {
    let pages_slice: Vec<&str> = if page_texts.is_empty() {
        vec![""]
    } else {
        page_texts.to_vec()
    };
    let n_pages = pages_slice.len();
    // Object layout:
    // 1: Catalog, 2: Pages, 3: Helvetica Font, 4: Info,
    // For page i (0..n): Page = 5 + 2*i, Content = 6 + 2*i
    let mut objs: BTreeMap<usize, Vec<u8>> = BTreeMap::new();
    let kids: Vec<String> = (0..n_pages).map(|i| format!("{} 0 R", 5 + 2 * i)).collect();
    objs.insert(1, b"<< /Type /Catalog /Pages 2 0 R >>".to_vec());
    objs.insert(
        2,
        format!(
            "<< /Type /Pages /Kids [ {} ] /Count {} >>",
            kids.join(" "),
            n_pages
        )
        .into_bytes(),
    );
    objs.insert(
        3,
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_vec(),
    );
    objs.insert(
        4,
        format!(
            "<< /Title ({}) /Author ({}) /Creator (Scientifica) >>",
            pdf_escape_literal(title),
            pdf_escape_literal(author)
        )
        .into_bytes(),
    );

    for (i, text) in pages_slice.iter().enumerate() {
        let page_id = 5 + 2 * i;
        let stream_id = 6 + 2 * i;
        let mut stream = String::from("BT /F1 11 Tf 54 740 Td ");
        for (li, line) in text.lines().enumerate() {
            if li > 0 {
                stream.push_str("0 -15 Td ");
            }
            stream.push_str(&format!("({}) Tj ", pdf_escape_literal(line)));
        }
        stream.push_str("ET");
        let stream_bytes = stream.as_bytes();
        objs.insert(
            page_id,
            format!(
                "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents {stream_id} 0 R >>"
            )
            .into_bytes(),
        );
        let mut s_obj = format!("<< /Length {} >>\nstream\n", stream_bytes.len()).into_bytes();
        s_obj.extend_from_slice(stream_bytes);
        s_obj.extend_from_slice(b"\nendstream");
        objs.insert(stream_id, s_obj);
    }

    serialize_pdf_objects(&objs, 1, Some(4))
}

fn serialize_pdf_objects(
    objs: &BTreeMap<usize, Vec<u8>>,
    root_id: usize,
    info_id: Option<usize>,
) -> Vec<u8> {
    let max_id = objs.keys().copied().max().unwrap_or(0);
    let mut out = Vec::new();
    out.extend_from_slice(b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    let mut offsets: BTreeMap<usize, usize> = BTreeMap::new();
    for (&id, body) in objs {
        offsets.insert(id, out.len());
        out.extend_from_slice(format!("{id} 0 obj\n").as_bytes());
        out.extend_from_slice(body);
        out.extend_from_slice(b"\nendobj\n");
    }
    let xref_offset = out.len();
    out.extend_from_slice(format!("xref\n0 {}\n", max_id + 1).as_bytes());
    out.extend_from_slice(b"0000000000 65535 f \n");
    for id in 1..=max_id {
        if let Some(&off) = offsets.get(&id) {
            out.extend_from_slice(format!("{off:010} 00000 n \n").as_bytes());
        } else {
            out.extend_from_slice(b"0000000000 65535 f \n");
        }
    }
    let info_part = info_id
        .map(|i| format!(" /Info {i} 0 R"))
        .unwrap_or_default();
    out.extend_from_slice(
        format!(
            "trailer\n<< /Size {} /Root {root_id} 0 R{info_part} >>\nstartxref\n{xref_offset}\n%%EOF\n",
            max_id + 1
        )
        .as_bytes(),
    );
    out
}

fn extract_stream_payload(body: &[u8]) -> Option<&[u8]> {
    let s_pos = find_subsequence(body, b"stream")?;
    let mut start = s_pos + 6;
    if body.get(start) == Some(&b'\r') {
        start += 1;
    }
    if body.get(start) == Some(&b'\n') {
        start += 1;
    }
    let end_rel = find_subsequence(&body[start..], b"endstream")?;
    let mut end = start + end_rel;
    while end > start && matches!(body[end - 1], b'\r' | b'\n') {
        end -= 1;
    }
    Some(&body[start..end])
}

fn parse_int_entry(dict_str: &str, key: &str) -> Option<usize> {
    let pos = dict_str.find(key)?;
    let after = dict_str[pos + key.len()..].trim_start();
    let num: String = after.chars().take_while(|c| c.is_ascii_digit()).collect();
    num.parse::<usize>().ok()
}

/// Unpacks PDF 1.5+ compressed `/ObjStm` object streams (with FlateDecode via `flate2`)
/// into standard top-level indirect objects so modern arXiv/LaTeX/pdf-lib PDFs work seamlessly.
fn unpack_object_streams(objs: &mut BTreeMap<usize, Vec<u8>>) -> bool {
    let mut had_objstm = false;
    let objstm_ids: Vec<usize> = objs
        .iter()
        .filter(|(_, body)| {
            let s = String::from_utf8_lossy(body);
            s.contains("/ObjStm")
        })
        .map(|(&id, _)| id)
        .collect();

    for id in objstm_ids {
        let Some(body) = objs.get(&id).cloned() else { continue };
        let header_end = find_subsequence(&body, b"stream").unwrap_or(body.len());
        let header_str = String::from_utf8_lossy(&body[..header_end]);
        let Some(n_objs) = parse_int_entry(&header_str, "/N") else { continue };
        let Some(first_off) = parse_int_entry(&header_str, "/First") else { continue };
        let Some(raw_stream) = extract_stream_payload(&body) else { continue };

        let decoded: Vec<u8> = match decode_pdf_stream_bytes(&header_str, raw_stream) {
            Some(buf) => buf,
            None => continue,
        };

        if first_off > decoded.len() {
            continue;
        }
        let pairs_str = String::from_utf8_lossy(&decoded[..first_off]);
        let nums: Vec<usize> = pairs_str
            .split_whitespace()
            .filter_map(|t| t.parse::<usize>().ok())
            .collect();
        if nums.len() < n_objs * 2 {
            continue;
        }
        had_objstm = true;
        for k in 0..n_objs {
            let inner_id = nums[k * 2];
            let start = first_off + nums[k * 2 + 1];
            let end = if k + 1 < n_objs {
                first_off + nums[(k + 1) * 2 + 1]
            } else {
                decoded.len()
            };
            if start <= end && end <= decoded.len() {
                let slice = decoded[start..end].to_vec();
                objs.entry(inner_id).or_insert(slice);
            }
        }
    }
    had_objstm
}

fn pdf_uses_xref_stream(bytes: &[u8]) -> bool {
    if let Some(sx) = find_startxref_offset(bytes) {
        if sx < bytes.len() {
            let tail = &bytes[sx..(sx + 16).min(bytes.len())];
            return !tail.starts_with(b"xref");
        }
    }
    find_subsequence(bytes, b"/XRef").is_some()
}

fn parse_indirect_objects(bytes: &[u8]) -> Result<BTreeMap<usize, Vec<u8>>, String> {
    if !bytes.windows(5).take(1024).any(|w| w == b"%PDF-") {
        return Err("Input is not a valid PDF binary (missing %PDF- header).".into());
    }
    let mut objs = BTreeMap::new();
    let b = bytes;
    let n = b.len();
    let mut i = 0usize;
    while i < n {
        // Look for "<digits> <digits> obj" at start of line/token
        if b[i].is_ascii_digit() && (i == 0 || matches!(b[i - 1], b'\n' | b'\r' | b' ' | b'\t')) {
            let start_num = i;
            while i < n && b[i].is_ascii_digit() {
                i += 1;
            }
            let obj_num_str = std::str::from_utf8(&b[start_num..i]).unwrap_or("");
            if i < n && b[i] == b' ' {
                i += 1;
                let gen_start = i;
                while i < n && b[i].is_ascii_digit() {
                    i += 1;
                }
                if i > gen_start
                    && i + 4 <= n
                    && &b[i..i + 4] == b" obj"
                    && matches!(b.get(i + 4), Some(b'\n' | b'\r' | b' ' | b'\t' | b'<' | b'['))
                {
                    if let Ok(id) = obj_num_str.parse::<usize>() {
                        let mut body_start = i + 4;
                        while body_start < n && matches!(b[body_start], b' ' | b'\t' | b'\r' | b'\n') {
                            body_start += 1;
                        }
                        if let Some(rel_end) = find_subsequence(&b[body_start..], b"endobj") {
                            let mut body_end = body_start + rel_end;
                            while body_end > body_start
                                && matches!(b[body_end - 1], b' ' | b'\t' | b'\r' | b'\n')
                            {
                                body_end -= 1;
                            }
                            objs.insert(id, b[body_start..body_end].to_vec());
                            i = body_start + rel_end + 6;
                            continue;
                        }
                    }
                }
            }
        }
        i += 1;
    }
    let _ = unpack_object_streams(&mut objs);
    if objs.is_empty() {
        return Err("No readable indirect PDF objects found.".into());
    }
    Ok(objs)
}

fn find_subsequence(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || needle.len() > haystack.len() {
        return None;
    }
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn parse_ref_after(s: &str, key: &str) -> Option<usize> {
    let pos = s.find(key)?;
    let after = s[pos + key.len()..].trim_start();
    let num: String = after.chars().take_while(|c| c.is_ascii_digit()).collect();
    if num.is_empty() {
        return None;
    }
    let rest = after[num.len()..].trim_start();
    if rest.starts_with("0 R") || rest.starts_with("0\nR") {
        num.parse::<usize>().ok()
    } else {
        None
    }
}

fn collect_pages_from_tree(
    objs: &BTreeMap<usize, Vec<u8>>,
    node_id: usize,
    visited: &mut BTreeSet<usize>,
    out: &mut Vec<usize>,
) {
    if !visited.insert(node_id) {
        return;
    }
    let Some(body) = objs.get(&node_id) else { return };
    let s = String::from_utf8_lossy(body);
    if let Some(kpos) = s.find("/Kids") {
        if let Some(lb) = s[kpos..].find('[') {
            if let Some(rb) = s[kpos + lb..].find(']') {
                let inner = &s[kpos + lb + 1..kpos + lb + rb];
                let tokens: Vec<&str> = inner.split_whitespace().collect();
                let mut i = 0;
                while i + 2 < tokens.len() {
                    if tokens[i + 2] == "R" {
                        if let Ok(child_id) = tokens[i].parse::<usize>() {
                            collect_pages_from_tree(objs, child_id, visited, out);
                        }
                        i += 3;
                    } else {
                        i += 1;
                    }
                }
                return;
            }
        }
    }
    if let Some(pos) = s.find("/Type") {
        let after = s[pos + 5..].trim_start();
        if let Some(rest) = after.strip_prefix("/Page") {
            let next = rest.chars().next();
            if !matches!(next, Some('A'..='Z' | 'a'..='z' | '0'..='9')) {
                out.push(node_id);
            }
        }
    }
}

fn find_page_object_ids(objs: &BTreeMap<usize, Vec<u8>>) -> Vec<usize> {
    // Prefer exact document order via /Catalog -> /Pages -> /Kids traversal
    if let Some(cat_id) = find_catalog_id(objs) {
        if let Some(cat_body) = objs.get(&cat_id) {
            let cat_s = String::from_utf8_lossy(cat_body);
            if let Some(pages_root) = parse_ref_after(&cat_s, "/Pages") {
                let mut ordered = Vec::new();
                let mut visited = BTreeSet::new();
                collect_pages_from_tree(objs, pages_root, &mut visited, &mut ordered);
                if !ordered.is_empty() {
                    return ordered;
                }
            }
        }
    }
    // Fallback to indirect object scan
    let mut pages = Vec::new();
    for (&id, body) in objs {
        if find_subsequence(body, b"/Type").is_some() {
            let s = String::from_utf8_lossy(body);
            if let Some(pos) = s.find("/Type") {
                let after = s[pos + 5..].trim_start();
                if let Some(rest) = after.strip_prefix("/Page") {
                    let next = rest.chars().next();
                    if !matches!(next, Some('A'..='Z' | 'a'..='z' | '0'..='9')) {
                        pages.push(id);
                    }
                }
            }
        }
    }
    pages
}

fn find_catalog_id(objs: &BTreeMap<usize, Vec<u8>>) -> Option<usize> {
    for (&id, body) in objs {
        let s = String::from_utf8_lossy(body);
        if s.contains("/Catalog") {
            return Some(id);
        }
    }
    objs.keys().next().copied()
}

fn find_startxref_offset(bytes: &[u8]) -> Option<usize> {
    let tail_start = bytes.len().saturating_sub(2048);
    let tail = String::from_utf8_lossy(&bytes[tail_start..]);
    let pos = tail.rfind("startxref")?;
    let after = tail[pos + 9..].trim_start();
    let num_str: String = after.chars().take_while(|c| c.is_ascii_digit()).collect();
    num_str.parse::<usize>().ok()
}

fn parse_mediabox(body: &[u8]) -> PdfBox {
    let s = String::from_utf8_lossy(body);
    for key in ["/CropBox", "/MediaBox"] {
        if let Some(pos) = s.find(key) {
            if let Some(lb) = s[pos..].find('[') {
                if let Some(rb) = s[pos + lb..].find(']') {
                    let inner = &s[pos + lb + 1..pos + lb + rb];
                    let nums: Vec<f64> = inner
                        .split_whitespace()
                        .filter_map(|t| t.parse::<f64>().ok())
                        .collect();
                    if nums.len() == 4 {
                        let x = nums[0].min(nums[2]);
                        let y = nums[1].min(nums[3]);
                        let w = (nums[2] - nums[0]).abs();
                        let h = (nums[3] - nums[1]).abs();
                        if w > 10.0 && h > 10.0 {
                            return PdfBox { x, y, width: w, height: h };
                        }
                    }
                }
            }
        }
    }
    PdfBox { x: 0.0, y: 0.0, width: 612.0, height: 792.0 }
}

fn parse_page_rotate(body: &[u8]) -> i32 {
    let s = String::from_utf8_lossy(body);
    if let Some(pos) = s.find("/Rotate") {
        let after = s[pos + 7..].trim_start();
        let num: String = after
            .chars()
            .take_while(|c| c.is_ascii_digit() || *c == '-')
            .collect();
        if let Ok(deg) = num.parse::<i32>() {
            return normalize_angle(deg);
        }
    }
    0
}

fn append_incremental_update(
    original: &[u8],
    updated_objs: &BTreeMap<usize, Vec<u8>>,
    root_id: usize,
    info_id: Option<usize>,
    new_size: usize,
) -> Vec<u8> {
    let prev_xref = find_startxref_offset(original);
    let mut out = original.to_vec();
    if !out.ends_with(b"\n") {
        out.push(b'\n');
    }
    let mut offsets: Vec<(usize, usize)> = Vec::new();
    for (&id, body) in updated_objs {
        let off = out.len();
        offsets.push((id, off));
        out.extend_from_slice(format!("{id} 0 obj\n").as_bytes());
        out.extend_from_slice(body);
        out.extend_from_slice(b"\nendobj\n");
    }
    let xref_off = out.len();
    out.extend_from_slice(b"xref\n");
    for (id, off) in offsets {
        out.extend_from_slice(format!("{id} 1\n{off:010} 00000 n \n").as_bytes());
    }
    let prev_part = prev_xref.map(|p| format!(" /Prev {p}")).unwrap_or_default();
    let info_part = info_id.map(|i| format!(" /Info {i} 0 R")).unwrap_or_default();
    out.extend_from_slice(
        format!(
            "trailer\n<< /Size {new_size} /Root {root_id} 0 R{info_part}{prev_part} >>\nstartxref\n{xref_off}\n%%EOF\n"
        )
        .as_bytes(),
    );
    out
}

fn inject_dict_entry(dict_bytes: &[u8], key: &str, value_snippet: &str) -> Vec<u8> {
    let s = String::from_utf8_lossy(dict_bytes).into_owned();
    let Some(end_pos) = s.rfind(">>") else {
        return dict_bytes.to_vec();
    };
    let mut cleaned = s;
    // Remove existing simple entry if present
    if let Some(pos) = cleaned.find(key) {
        let after = &cleaned[pos + key.len()..];
        let trimmed_ws = after.len() - after.trim_start().len();
        let val_start = pos + key.len() + trimmed_ws;
        if val_start < cleaned.len() {
            let mut val_end = val_start;
            let bytes = cleaned.as_bytes();
            if bytes[val_start] == b'[' {
                if let Some(rb) = cleaned[val_start..].find(']') {
                    val_end = val_start + rb + 1;
                }
            } else {
                // Read until next '/' or '>>'
                let rest = &cleaned[val_start..];
                let stop = rest
                    .find('/')
                    .into_iter()
                    .chain(rest.find(">>"))
                    .min()
                    .unwrap_or(rest.len());
                val_end = val_start + stop;
            }
            if val_end > pos && val_end <= end_pos {
                cleaned.replace_range(pos..val_end, " ");
            }
        }
    }
    if let Some(new_end) = cleaned.rfind(">>") {
        cleaned.insert_str(new_end, &format!(" {key} {value_snippet} "));
    }
    cleaned.into_bytes()
}

fn finalize_pdf_updates(
    original: &[u8],
    all_objs: &BTreeMap<usize, Vec<u8>>,
    updated_objs: &BTreeMap<usize, Vec<u8>>,
    root_id: usize,
    info_id: Option<usize>,
    new_size: usize,
) -> Vec<u8> {
    // ISO 32000-1 §7.5.8.4: XRef-stream PDFs (1.5+) cannot receive a classical xref table /Prev
    // hybrid update — emit a clean standalone %PDF-1.4 rewrite with all unpacked ObjStm objects!
    if pdf_uses_xref_stream(original) {
        let mut combined = BTreeMap::new();
        for (&id, body) in all_objs {
            let head = &body[..body.len().min(256)];
            let hs = String::from_utf8_lossy(head);
            if hs.contains("/ObjStm") || hs.contains("/XRef") {
                continue;
            }
            combined.insert(id, body.clone());
        }
        for (&id, body) in updated_objs {
            combined.insert(id, body.clone());
        }
        return serialize_pdf_objects(&combined, root_id, info_id);
    }
    append_incremental_update(original, updated_objs, root_id, info_id, new_size)
}

fn attach_overlay_stream_to_page(
    all_objs: &BTreeMap<usize, Vec<u8>>,
    updates: &mut BTreeMap<usize, Vec<u8>>,
    page_dict: &[u8],
    overlay_stream_id: usize,
    font_obj_id: usize,
) -> Vec<u8> {
    let mut s = String::from_utf8_lossy(page_dict).into_owned();
    // 1. Wire /Contents to [orig overlay_stream_id 0 R]
    if let Some(pos) = s.find("/Contents") {
        let after = &s[pos + 9..];
        let ws = after.len() - after.trim_start().len();
        let val_start = pos + 9 + ws;
        if s.as_bytes().get(val_start) == Some(&b'[') {
            if let Some(rb) = s[val_start..].find(']') {
                s.insert_str(val_start + rb, &format!(" {overlay_stream_id} 0 R "));
            }
        } else {
            let rest = &s[val_start..];
            if let Some(r_pos) = rest.find(" R") {
                let single_ref = rest[..r_pos + 2].to_string();
                s.replace_range(
                    val_start..val_start + r_pos + 2,
                    &format!("[ {single_ref} {overlay_stream_id} 0 R ]"),
                );
            }
        }
    } else if let Some(end_pos) = s.rfind(">>") {
        s.insert_str(end_pos, &format!(" /Contents {overlay_stream_id} 0 R "));
    }

    // 2. Handle indirect /Resources N 0 R (common in LaTeX / pdf-lib / CoreGraphics PDFs!)
    if let Some(res_id) = parse_ref_after(&s, "/Resources") {
        let base_res = updates
            .get(&res_id)
            .or_else(|| all_objs.get(&res_id))
            .cloned()
            .unwrap_or_else(|| b"<< >>".to_vec());
        let mut rs = String::from_utf8_lossy(&base_res).into_owned();
        if !rs.contains("/FSciFont") {
            if let Some(fpos) = rs.find("/Font") {
                if let Some(font_ref_id) = parse_ref_after(&rs[fpos..], "/Font") {
                    let base_f = updates
                        .get(&font_ref_id)
                        .or_else(|| all_objs.get(&font_ref_id))
                        .cloned()
                        .unwrap_or_else(|| b"<< >>".to_vec());
                    let mut fs = String::from_utf8_lossy(&base_f).into_owned();
                    if !fs.contains("/FSciFont") {
                        if let Some(end_f) = fs.rfind(">>") {
                            fs.insert_str(end_f, &format!(" /FSciFont {font_obj_id} 0 R "));
                            updates.insert(font_ref_id, fs.into_bytes());
                        }
                    }
                } else if let Some(open_rel) = rs[fpos..].find("<<") {
                    rs.insert_str(fpos + open_rel + 2, &format!(" /FSciFont {font_obj_id} 0 R "));
                    updates.insert(res_id, rs.into_bytes());
                }
            } else if let Some(end_r) = rs.rfind(">>") {
                rs.insert_str(end_r, &format!(" /Font << /FSciFont {font_obj_id} 0 R >> "));
                updates.insert(res_id, rs.into_bytes());
            }
        }
        return s.into_bytes();
    }

    // 3. Inline /Resources dictionary
    if let Some(fpos) = s.find("/Font") {
        if let Some(font_ref_id) = parse_ref_after(&s[fpos..], "/Font") {
            let base_f = updates
                .get(&font_ref_id)
                .or_else(|| all_objs.get(&font_ref_id))
                .cloned()
                .unwrap_or_else(|| b"<< >>".to_vec());
            let mut fs = String::from_utf8_lossy(&base_f).into_owned();
            if !fs.contains("/FSciFont") {
                if let Some(end_f) = fs.rfind(">>") {
                    fs.insert_str(end_f, &format!(" /FSciFont {font_obj_id} 0 R "));
                    updates.insert(font_ref_id, fs.into_bytes());
                }
            }
        } else if let Some(open_rel) = s[fpos..].find("<<") {
            s.insert_str(fpos + open_rel + 2, &format!(" /FSciFont {font_obj_id} 0 R "));
        }
    } else if let Some(rpos) = s.find("/Resources") {
        if let Some(open_rel) = s[rpos..].find("<<") {
            s.insert_str(
                rpos + open_rel + 2,
                &format!(" /Font << /FSciFont {font_obj_id} 0 R >> "),
            );
        }
    } else if let Some(end_pos) = s.rfind(">>") {
        s.insert_str(
            end_pos,
            &format!(" /Resources << /Font << /FSciFont {font_obj_id} 0 R >> >> "),
        );
    }

    s.into_bytes()
}

/// 1-click Double-Blind PDF Sanitizer (non-incremental clean rewrite):
/// - Strips `/Info` objects, `/Type /Metadata` / XMP streams, `/OpenAction`, and `/AA` completely
///   so ZERO author/title/XMP bytes survive in prior incremental revisions or object streams.
pub fn strip_pdf_metadata_double_blind(bytes: &[u8]) -> Result<Vec<u8>, String> {
    let objs = parse_indirect_objects(bytes)?;
    let root_id = find_catalog_id(&objs).ok_or("Could not locate PDF /Catalog")?;
    let mut dropped_ids: BTreeSet<usize> = BTreeSet::new();

    // Identify /Metadata and /Info indirect objects to drop completely
    if let Some(cat_body) = objs.get(&root_id) {
        let cat_s = String::from_utf8_lossy(cat_body);
        if let Some(meta_id) = parse_ref_after(&cat_s, "/Metadata") {
            dropped_ids.insert(meta_id);
        }
    }
    let tail_str = String::from_utf8_lossy(&bytes[bytes.len().saturating_sub(8192)..]);
    if let Some(info_id) = parse_ref_after(&tail_str, "/Info") {
        dropped_ids.insert(info_id);
    }

    let strip_dict_keys = |raw: &[u8], keys: &[&str]| -> Vec<u8> {
        let mut s = String::from_utf8_lossy(raw).into_owned();
        for key in keys {
            while let Some(pos) = s.find(key) {
                let rest = &s[pos + key.len()..];
                let stop = rest
                    .find('/')
                    .into_iter()
                    .chain(rest.find(">>"))
                    .min()
                    .unwrap_or(rest.len());
                s.replace_range(pos..pos + key.len() + stop, " ");
            }
        }
        s.into_bytes()
    };

    let mut clean_objs: BTreeMap<usize, Vec<u8>> = BTreeMap::new();
    for (&id, body) in &objs {
        if dropped_ids.contains(&id) {
            continue;
        }
        let head = String::from_utf8_lossy(&body[..body.len().min(384)]);
        if head.contains("/ObjStm")
            || head.contains("/XRef")
            || head.contains("/Type /Metadata")
            || head.contains("/Type/Metadata")
            || head.contains("/Subtype /XML")
            || head.contains("/Subtype/XML")
        {
            continue;
        }
        // Skip unreferenced legacy /Info dictionaries that only carry metadata keys
        if !head.contains("/Type ") && !head.contains("/Type/") && !head.contains("stream")
            && (head.contains("/Author") || head.contains("/Creator") || head.contains("/Producer"))
        {
            continue;
        }
        if id == root_id {
            clean_objs.insert(id, strip_dict_keys(body, &["/Metadata", "/OpenAction", "/AA"]));
        } else if head.contains("/Metadata") || head.contains("/AA") {
            // Only strip header dict keys cleanly if not a binary stream
            if !head.contains("stream") {
                clean_objs.insert(id, strip_dict_keys(body, &["/Metadata", "/AA"]));
            } else {
                clean_objs.insert(id, body.clone());
            }
        } else {
            clean_objs.insert(id, body.clone());
        }
    }

    let new_info_id = clean_objs.keys().copied().max().unwrap_or(root_id) + 1;
    clean_objs.insert(
        new_info_id,
        b"<< /Title () /Author () /Subject () /Keywords () /Creator () /Producer () >>".to_vec(),
    );

    Ok(serialize_pdf_objects(&clean_objs, root_id, Some(new_info_id)))
}

/// Applies a diagonal text watermark onto selected pages via ISO 32000 PDF content stream overlay.
pub fn apply_watermark_pdf(
    bytes: &[u8],
    text: &str,
    angle_deg: f64,
    font_size: f64,
    page_range: &str,
) -> Result<Vec<u8>, String> {
    let clean = text.trim();
    if clean.is_empty() {
        return Err("Watermark text cannot be empty.".into());
    }
    let objs = parse_indirect_objects(bytes)?;
    let root_id = find_catalog_id(&objs).ok_or("Could not locate PDF /Catalog")?;
    let page_ids = find_page_object_ids(&objs);
    let targets: BTreeSet<usize> = parse_page_range(page_range, page_ids.len())
        .into_iter()
        .collect();

    let mut next_id = objs.keys().copied().max().unwrap_or(1) + 1;
    let font_id = next_id;
    next_id += 1;

    let mut updates = BTreeMap::new();
    updates.insert(
        font_id,
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>".to_vec(),
    );

    let rad = angle_deg.to_radians();
    let (sin_a, cos_a) = (rad.sin(), rad.cos());
    let esc = pdf_escape_literal(clean);
    let fsize = font_size.clamp(14.0, 96.0);

    for (idx, &pid) in page_ids.iter().enumerate() {
        if !targets.contains(&(idx + 1)) {
            continue;
        }
        let body = &objs[&pid];
        let cb = parse_mediabox(body);
        let cx = cb.x + cb.width * 0.5;
        let cy = cb.y + cb.height * 0.5;
        let est_w = (clean.len() as f64) * fsize * 0.52;
        let tx = cx - (est_w * 0.5) * cos_a;
        let ty = cy - (est_w * 0.5) * sin_a;
        let stream = format!(
            "q 0.78 0.78 0.78 rg BT /FSciFont {fsize:.1} Tf {cos_a:.4} {sin_a:.4} {:.4} {cos_a:.4} {tx:.2} {ty:.2} Tm ({esc}) Tj ET Q",
            -sin_a
        );
        let sid = next_id;
        next_id += 1;
        let mut s_obj = format!("<< /Length {} >>\nstream\n", stream.len()).into_bytes();
        s_obj.extend_from_slice(stream.as_bytes());
        s_obj.extend_from_slice(b"\nendstream");
        updates.insert(sid, s_obj);
        let updated_page = attach_overlay_stream_to_page(&objs, &mut updates, body, sid, font_id);
        updates.insert(pid, updated_page);
    }

    Ok(finalize_pdf_updates(bytes, &objs, &updates, root_id, None, next_id))
}

/// Stamps sequential Bates numbers (`STUDY-0001`) and optional footer onto selected pages.
pub fn apply_bates_and_footer_pdf(
    bytes: &[u8],
    prefix: &str,
    start: usize,
    digits: usize,
    footer_center: &str,
    skip_first: bool,
    page_range: &str,
) -> Result<Vec<u8>, String> {
    let objs = parse_indirect_objects(bytes)?;
    let root_id = find_catalog_id(&objs).ok_or("Could not locate PDF /Catalog")?;
    let page_ids = find_page_object_ids(&objs);
    let total = page_ids.len();
    let targets: BTreeSet<usize> = parse_page_range(page_range, total).into_iter().collect();

    let mut next_id = objs.keys().copied().max().unwrap_or(1) + 1;
    let font_id = next_id;
    next_id += 1;

    let mut updates = BTreeMap::new();
    updates.insert(
        font_id,
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_vec(),
    );

    let mut counter = start;
    let pad = digits.clamp(1, 10);
    for (idx, &pid) in page_ids.iter().enumerate() {
        let pnum = idx + 1;
        if !targets.contains(&pnum) || (skip_first && pnum == 1) {
            continue;
        }
        let body = &objs[&pid];
        let cb = parse_mediabox(body);
        let bates = format!("{prefix}{counter:0pad$}");
        counter += 1;

        let mut ops = String::from("q 0.22 0.25 0.30 rg ");
        let bx = cb.x + cb.width - 32.0 - (bates.len() as f64) * 5.0;
        let by = cb.y + 14.0;
        ops.push_str(&format!(
            "BT /FSciFont 9 Tf {bx:.2} {by:.2} Td ({}) Tj ET ",
            pdf_escape_literal(&bates)
        ));
        if !footer_center.trim().is_empty() {
            let expanded = footer_center
                .replace("{page}", &pnum.to_string())
                .replace("{total}", &total.to_string());
            let fx = cb.x + (cb.width - (expanded.len() as f64) * 4.6) * 0.5;
            ops.push_str(&format!(
                "BT /FSciFont 9 Tf {fx:.2} {by:.2} Td ({}) Tj ET ",
                pdf_escape_literal(&expanded)
            ));
        }
        ops.push('Q');

        let sid = next_id;
        next_id += 1;
        let mut s_obj = format!("<< /Length {} >>\nstream\n", ops.len()).into_bytes();
        s_obj.extend_from_slice(ops.as_bytes());
        s_obj.extend_from_slice(b"\nendstream");
        updates.insert(sid, s_obj);
        let updated_page = attach_overlay_stream_to_page(&objs, &mut updates, body, sid, font_id);
        updates.insert(pid, updated_page);
    }

    Ok(finalize_pdf_updates(bytes, &objs, &updates, root_id, None, next_id))
}

/// Trims PDF page margins by writing standard ISO 32000 `/CropBox` arrays on selected pages.
pub fn crop_pdf_margins(
    bytes: &[u8],
    top_pct: f64,
    right_pct: f64,
    bottom_pct: f64,
    left_pct: f64,
    page_range: &str,
) -> Result<Vec<u8>, String> {
    let objs = parse_indirect_objects(bytes)?;
    let root_id = find_catalog_id(&objs).ok_or("Could not locate PDF /Catalog")?;
    let page_ids = find_page_object_ids(&objs);
    let targets: BTreeSet<usize> = parse_page_range(page_range, page_ids.len())
        .into_iter()
        .collect();
    let max_id = objs.keys().copied().max().unwrap_or(1);

    let tf = top_pct.clamp(0.0, 35.0) / 100.0;
    let rf = right_pct.clamp(0.0, 35.0) / 100.0;
    let bf = bottom_pct.clamp(0.0, 35.0) / 100.0;
    let lf = left_pct.clamp(0.0, 35.0) / 100.0;

    let mut updates = BTreeMap::new();
    for (idx, &pid) in page_ids.iter().enumerate() {
        if !targets.contains(&(idx + 1)) {
            continue;
        }
        let body = &objs[&pid];
        let cb = parse_mediabox(body);
        let nx = cb.x + cb.width * lf;
        let ny = cb.y + cb.height * bf;
        let nw = (cb.width * (1.0 - lf - rf)).max(72.0);
        let nh = (cb.height * (1.0 - tf - bf)).max(72.0);
        let val = format!("[ {:.2} {:.2} {:.2} {:.2} ]", nx, ny, nx + nw, ny + nh);
        updates.insert(pid, inject_dict_entry(body, "/CropBox", &val));
    }

    Ok(finalize_pdf_updates(bytes, &objs, &updates, root_id, None, max_id + 1))
}

/// Rotates selected PDF pages clockwise by `rotate_delta` degrees via `/Rotate`.
pub fn rotate_pdf_pages(
    bytes: &[u8],
    page_range: &str,
    rotate_delta: i32,
) -> Result<Vec<u8>, String> {
    let objs = parse_indirect_objects(bytes)?;
    let root_id = find_catalog_id(&objs).ok_or("Could not locate PDF /Catalog")?;
    let page_ids = find_page_object_ids(&objs);
    let targets: BTreeSet<usize> = parse_page_range(page_range, page_ids.len())
        .into_iter()
        .collect();
    let max_id = objs.keys().copied().max().unwrap_or(1);

    let mut updates = BTreeMap::new();
    for (idx, &pid) in page_ids.iter().enumerate() {
        if !targets.contains(&(idx + 1)) {
            continue;
        }
        let body = &objs[&pid];
        let existing = parse_page_rotate(body);
        let next_rot = normalize_angle(existing + rotate_delta);
        updates.insert(pid, inject_dict_entry(body, "/Rotate", &next_rot.to_string()));
    }

    Ok(finalize_pdf_updates(bytes, &objs, &updates, root_id, None, max_id + 1))
}

/// Reorders, rotates individually, deletes, duplicates, or inserts blank pages (`source_page == 0`)
/// into a standalone `%PDF-1.4` document.
pub fn organize_pdf_pages(bytes: &[u8], operations: &[PageRemapOp]) -> Result<Vec<u8>, String> {
    if operations.is_empty() {
        return Err("Cannot create an empty PDF. Keep at least one page.".into());
    }
    let objs = parse_indirect_objects(bytes)?;
    let page_ids = find_page_object_ids(&objs);
    if page_ids.is_empty() {
        return Err("No readable /Page objects found.".into());
    }
    let mut out_objs = BTreeMap::new();
    for (&id, body) in &objs {
        let hs = String::from_utf8_lossy(&body[..body.len().min(256)]);
        if hs.contains("/ObjStm") || hs.contains("/XRef") || hs.contains("/Catalog") || hs.contains("/Type /Pages") || hs.contains("/Type/Pages") {
            continue;
        }
        out_objs.insert(id, body.clone());
    }
    let mut next_id = out_objs.keys().copied().max().unwrap_or(2) + 1;
    let pages_root_id = next_id;
    next_id += 1;
    let catalog_id = next_id;
    next_id += 1;

    let mut new_kids: Vec<usize> = Vec::with_capacity(operations.len());
    for op in operations {
        if op.source_page == 0 {
            let pid = next_id;
            next_id += 1;
            let rot = normalize_angle(op.rotate_delta);
            let rot_str = if rot != 0 { format!(" /Rotate {rot}") } else { String::new() };
            out_objs.insert(
                pid,
                format!(
                    "<< /Type /Page /Parent {pages_root_id} 0 R /MediaBox [0 0 612 792]{rot_str} >>"
                )
                .into_bytes(),
            );
            new_kids.push(pid);
        } else {
            let Some(&orig_pid) = page_ids.get(op.source_page - 1) else {
                return Err(format!("Invalid page number {}", op.source_page));
            };
            let Some(orig_body) = objs.get(&orig_pid) else { continue };
            let pid = next_id;
            next_id += 1;
            let mut body = inject_dict_entry(orig_body, "/Parent", &format!("{pages_root_id} 0 R"));
            let delta = normalize_angle(op.rotate_delta);
            if delta != 0 {
                let cur = parse_page_rotate(&body);
                body = inject_dict_entry(&body, "/Rotate", &normalize_angle(cur + delta).to_string());
            }
            out_objs.insert(pid, body);
            new_kids.push(pid);
        }
    }

    let kids_str: Vec<String> = new_kids.iter().map(|id| format!("{id} 0 R")).collect();
    out_objs.insert(
        pages_root_id,
        format!(
            "<< /Type /Pages /Kids [ {} ] /Count {} >>",
            kids_str.join(" "),
            new_kids.len()
        )
        .into_bytes(),
    );
    out_objs.insert(
        catalog_id,
        format!("<< /Type /Catalog /Pages {pages_root_id} 0 R >>").into_bytes(),
    );
    Ok(serialize_pdf_objects(&out_objs, catalog_id, None))
}

/// Burns canonical Acrobat/Scientific annotations directly into PDF page content streams.
pub fn burn_annotations_pdf(
    bytes: &[u8],
    annotations: &[PdfProAnnotation],
) -> Result<Vec<u8>, String> {
    let objs = parse_indirect_objects(bytes)?;
    let root_id = find_catalog_id(&objs).ok_or("Could not locate PDF /Catalog")?;
    let page_ids = find_page_object_ids(&objs);

    let mut by_page: BTreeMap<usize, Vec<&PdfProAnnotation>> = BTreeMap::new();
    for a in annotations {
        by_page.entry(a.page).or_default().push(a);
    }

    let mut next_id = objs.keys().copied().max().unwrap_or(1) + 1;
    let font_id = next_id;
    next_id += 1;

    let mut updates = BTreeMap::new();
    updates.insert(
        font_id,
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>".to_vec(),
    );

    for (page_num, annots) in by_page {
        let Some(&pid) = page_ids.get(page_num.saturating_sub(1)) else {
            continue;
        };
        let body = &objs[&pid];
        let cb = parse_mediabox(body);
        let rot = parse_page_rotate(body);
        let mut ops = String::from("q ");
        for ann in annots {
            let (r, g, b) = ann.color.rgb();
            match ann.kind {
                AnnotationKind::Highlight | AnnotationKind::AreaHighlight => {
                    let boxes: Vec<NormRect> = if !ann.rects.is_empty() {
                        ann.rects.clone()
                    } else {
                        ann.rect.into_iter().collect()
                    };
                    for bx in boxes {
                        let u = canonical_to_pdf_user_rect(bx, cb, rot);
                        ops.push_str(&format!(
                            "{r:.2} {g:.2} {b:.2} RG 0.8 w {:.2} {:.2} {:.2} {:.2} re S ",
                            u.x, u.y, u.width, u.height
                        ));
                    }
                }
                AnnotationKind::Underline | AnnotationKind::Squiggly | AnnotationKind::Strikethrough => {
                    let y_frac = if ann.kind == AnnotationKind::Strikethrough { 0.5 } else { 1.0 };
                    for bx in &ann.rects {
                        let p1 = canonical_to_pdf_user_point(NormPoint { x: bx.x, y: bx.y + bx.h * y_frac }, cb, rot);
                        let p2 = canonical_to_pdf_user_point(NormPoint { x: bx.x + bx.w, y: bx.y + bx.h * y_frac }, cb, rot);
                        ops.push_str(&format!(
                            "{r:.2} {g:.2} {b:.2} RG 1.4 w {:.2} {:.2} m {:.2} {:.2} l S ",
                            p1.0, p1.1, p2.0, p2.1
                        ));
                    }
                }
                AnnotationKind::Ink => {
                    if ann.points.len() >= 2 {
                        let w = ann.stroke_width.clamp(1.0, 6.0);
                        let p0 = canonical_to_pdf_user_point(ann.points[0], cb, rot);
                        ops.push_str(&format!("{r:.2} {g:.2} {b:.2} RG {w:.2} w {:.2} {:.2} m ", p0.0, p0.1));
                        for &pt in &ann.points[1..] {
                            let p = canonical_to_pdf_user_point(pt, cb, rot);
                            ops.push_str(&format!("{:.2} {:.2} l ", p.0, p.1));
                        }
                        ops.push_str("S ");
                    }
                }
                AnnotationKind::Line | AnnotationKind::Arrow | AnnotationKind::Measure => {
                    if let (Some(st), Some(en)) = (ann.start, ann.end) {
                        let p1 = canonical_to_pdf_user_point(st, cb, rot);
                        let p2 = canonical_to_pdf_user_point(en, cb, rot);
                        ops.push_str(&format!(
                            "{r:.2} {g:.2} {b:.2} RG 1.6 w {:.2} {:.2} m {:.2} {:.2} l S ",
                            p1.0, p1.1, p2.0, p2.1
                        ));
                        if !ann.label.is_empty() {
                            let mx = (p1.0 + p2.0) * 0.5;
                            let my = (p1.1 + p2.1) * 0.5 + 4.0;
                            ops.push_str(&format!(
                                "{r:.2} {g:.2} {b:.2} rg BT /FSciFont 8 Tf {mx:.2} {my:.2} Td ({}) Tj ET ",
                                pdf_escape_literal(&ann.label)
                            ));
                        }
                    }
                }
                AnnotationKind::Rect | AnnotationKind::Ellipse | AnnotationKind::Stamp => {
                    if let Some(bx) = ann.rect {
                        let u = canonical_to_pdf_user_rect(bx, cb, rot);
                        ops.push_str(&format!(
                            "{r:.2} {g:.2} {b:.2} RG 1.8 w {:.2} {:.2} {:.2} {:.2} re S ",
                            u.x, u.y, u.width, u.height
                        ));
                        if !ann.label.is_empty() {
                            ops.push_str(&format!(
                                "{r:.2} {g:.2} {b:.2} rg BT /FSciFont 10 Tf {:.2} {:.2} Td ({}) Tj ET ",
                                u.x + 5.0,
                                u.y + u.height * 0.4,
                                pdf_escape_literal(&ann.label)
                            ));
                        }
                    }
                }
                AnnotationKind::Redaction => {
                    if let Some(bx) = ann.rect {
                        let u = canonical_to_pdf_user_rect(bx, cb, rot);
                        ops.push_str(&format!(
                            "0.04 0.04 0.05 rg {:.2} {:.2} {:.2} {:.2} re f ",
                            u.x, u.y, u.width, u.height
                        ));
                        if !ann.label.is_empty() {
                            ops.push_str(&format!(
                                "1 1 1 rg BT /FSciFont 8 Tf {:.2} {:.2} Td ({}) Tj ET ",
                                u.x + 3.0,
                                u.y + u.height * 0.35,
                                pdf_escape_literal(&ann.label)
                            ));
                        }
                    }
                }
                AnnotationKind::Note | AnnotationKind::Text | AnnotationKind::Signature => {
                    let pt = canonical_to_pdf_user_point(
                        NormPoint { x: ann.x.unwrap_or(0.1), y: ann.y.unwrap_or(0.1) },
                        cb,
                        rot,
                    );
                    let txt = if !ann.text.is_empty() { &ann.text } else { &ann.label };
                    let sz = if ann.font_size > 6.0 { ann.font_size.min(28.0) } else { 9.5 };
                    ops.push_str(&format!(
                        "{r:.2} {g:.2} {b:.2} rg BT /FSciFont {sz:.1} Tf {:.2} {:.2} Td ({}) Tj ET ",
                        pt.0,
                        pt.1,
                        pdf_escape_literal(txt)
                    ));
                }
            }
        }
        ops.push('Q');

        let sid = next_id;
        next_id += 1;
        let mut s_obj = format!("<< /Length {} >>\nstream\n", ops.len()).into_bytes();
        s_obj.extend_from_slice(ops.as_bytes());
        s_obj.extend_from_slice(b"\nendstream");
        updates.insert(sid, s_obj);
        let updated_page = attach_overlay_stream_to_page(&objs, &mut updates, body, sid, font_id);
        updates.insert(pid, updated_page);
    }

    Ok(finalize_pdf_updates(bytes, &objs, &updates, root_id, None, next_id))
}

fn shift_indirect_refs(body: &[u8], offset: usize) -> Vec<u8> {
    // Shift `N 0 R` references outside stream payloads
    let stream_pos = find_subsequence(body, b"stream");
    let head = match stream_pos {
        Some(p) => &body[..p],
        None => body,
    };
    let tail = match stream_pos {
        Some(p) => &body[p..],
        None => &[],
    };
    let bytes = head;
    let n = bytes.len();
    let mut out = Vec::with_capacity(n + 32);
    let mut i = 0usize;
    while i < n {
        if bytes[i].is_ascii_digit()
            && (i == 0 || !bytes[i - 1].is_ascii_alphanumeric())
        {
            let num_start = i;
            while i < n && bytes[i].is_ascii_digit() {
                i += 1;
            }
            if i + 4 <= n
                && &bytes[i..i + 4] == b" 0 R"
                && !matches!(bytes.get(i + 4), Some(b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9'))
            {
                if let Ok(old_id) = std::str::from_utf8(&bytes[num_start..i])
                    .unwrap_or("")
                    .parse::<usize>()
                {
                    out.extend_from_slice(format!("{} 0 R", old_id + offset).as_bytes());
                    i += 4;
                    continue;
                }
            }
            out.extend_from_slice(&bytes[num_start..i]);
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    out.extend_from_slice(tail);
    out
}

/// Merges two or more standalone PDF binaries into a unified valid `%PDF-1.4` document.
pub fn merge_pdfs(docs: &[&[u8]]) -> Result<Vec<u8>, String> {
    if docs.is_empty() {
        return Err("Provide at least one PDF document to merge.".into());
    }
    // 1 = Root Catalog, 2 = Root Pages
    let mut merged: BTreeMap<usize, Vec<u8>> = BTreeMap::new();
    let mut all_page_ids: Vec<usize> = Vec::new();
    let mut next_offset = 2usize;

    for doc_bytes in docs {
        let objs = parse_indirect_objects(doc_bytes)?;
        let page_ids = find_page_object_ids(&objs);
        let page_set: BTreeSet<usize> = page_ids.iter().copied().collect();
        let max_doc_id = objs.keys().copied().max().unwrap_or(0);

        for (&old_id, body) in &objs {
            let hs = String::from_utf8_lossy(&body[..body.len().min(256)]);
            if hs.contains("/ObjStm") || hs.contains("/XRef") || hs.contains("/Catalog") || hs.contains("/Type /Pages") || hs.contains("/Type/Pages") {
                continue;
            }
            let new_id = old_id + next_offset;
            let mut shifted = shift_indirect_refs(body, next_offset);
            if page_set.contains(&old_id) {
                shifted = inject_dict_entry(&shifted, "/Parent", "2 0 R");
            }
            merged.insert(new_id, shifted);
        }
        // Preserve authentic `/Kids` page order rather than indirect object ID order
        for &pid in &page_ids {
            all_page_ids.push(pid + next_offset);
        }
        next_offset += max_doc_id;
    }

    if all_page_ids.is_empty() {
        return Err("No readable /Page objects found across input PDFs.".into());
    }

    let kids: Vec<String> = all_page_ids.iter().map(|id| format!("{id} 0 R")).collect();
    merged.insert(1, b"<< /Type /Catalog /Pages 2 0 R >>".to_vec());
    merged.insert(
        2,
        format!(
            "<< /Type /Pages /Kids [ {} ] /Count {} >>",
            kids.join(" "),
            all_page_ids.len()
        )
        .into_bytes(),
    );

    Ok(serialize_pdf_objects(&merged, 1, None))
}

// ---------------------------------------------------------------------------
// 6. Clean-Room ISO 32000 PDF Text Extractor, Metadata Editor, Split,
//    Direct PDF Diff & In-PDF Forensic Audit (PDF 1.4 – 1.7 /ObjStm + FlateDecode)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PdfMetadataInfo {
    pub title: String,
    pub author: String,
    pub subject: String,
    pub keywords: String,
    pub creator: String,
    pub producer: String,
    pub page_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PdfPageStatFinding {
    pub page: usize,
    pub finding: crate::manuscript::StatCheckFinding,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PdfPageBlindLeak {
    pub page: usize,
    pub leak: crate::manuscript::BlindLeakFinding,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PdfAuditReport {
    pub page_count: usize,
    pub metadata: PdfMetadataInfo,
    pub statcheck_findings: Vec<PdfPageStatFinding>,
    pub decision_errors: usize,
    pub blind_leaks: Vec<PdfPageBlindLeak>,
    pub metadata_leaks: Vec<String>,
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || needle.len() > haystack.len() {
        return None;
    }
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn decode_ascii_hex(raw: &[u8]) -> Vec<u8> {
    let mut digits = Vec::with_capacity(raw.len());
    for &b in raw {
        if b == b'>' {
            break;
        }
        if let Some(v) = hex_val(b) {
            digits.push(v);
        }
    }
    let mut out = Vec::with_capacity(digits.len().div_ceil(2));
    let mut i = 0;
    while i < digits.len() {
        let hi = digits[i];
        let lo = if i + 1 < digits.len() { digits[i + 1] } else { 0 };
        out.push((hi << 4) | lo);
        i += 2;
    }
    out
}

fn decode_ascii85(raw: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let mut tuple: [u32; 5] = [0; 5];
    let mut count = 0usize;
    let mut i = 0usize;
    while i < raw.len() {
        let b = raw[i];
        if b.is_ascii_whitespace() {
            i += 1;
            continue;
        }
        if b == b'~' && raw.get(i + 1) == Some(&b'>') {
            break;
        }
        if b == b'z' && count == 0 {
            out.extend_from_slice(&[0, 0, 0, 0]);
            i += 1;
            continue;
        }
        if !(b'!'..=b'u').contains(&b) {
            i += 1;
            continue;
        }
        tuple[count] = (b - b'!') as u32;
        count += 1;
        if count == 5 {
            let mut val: u64 = 0;
            for &t in &tuple {
                val = val * 85 + t as u64;
            }
            if val > u32::MAX as u64 {
                return None;
            }
            out.extend_from_slice(&(val as u32).to_be_bytes());
            count = 0;
        }
        i += 1;
    }
    if count >= 2 {
        for slot in tuple.iter_mut().skip(count) {
            *slot = 84;
        }
        let mut val: u64 = 0;
        for &t in &tuple {
            val = val * 85 + t as u64;
        }
        let bytes = (val as u32).to_be_bytes();
        out.extend_from_slice(&bytes[..(count - 1)]);
    }
    Some(out)
}

fn paeth_predictor(a: u8, b: u8, c: u8) -> u8 {
    let p = a as i32 + b as i32 - c as i32;
    let pa = (p - a as i32).abs();
    let pb = (p - b as i32).abs();
    let pc = (p - c as i32).abs();
    if pa <= pb && pa <= pc {
        a
    } else if pb <= pc {
        b
    } else {
        c
    }
}

/// Applies ISO 32000 §7.4.4.4 TIFF Predictor 2 or PNG Predictor 10–15 inverse filtering.
fn unpredict_pdf_stream(
    data: &[u8],
    predictor: usize,
    columns: usize,
    colors: usize,
    bpc: usize,
) -> Vec<u8> {
    if predictor <= 1 || columns == 0 {
        return data.to_vec();
    }
    let bpp = ((colors.max(1) * bpc.max(1)) + 7) / 8;
    let row_bytes = ((columns * colors.max(1) * bpc.max(1)) + 7) / 8;
    if row_bytes == 0 {
        return data.to_vec();
    }
    if predictor == 2 {
        let mut out = data.to_vec();
        for row in out.chunks_mut(row_bytes) {
            for i in bpp..row.len() {
                row[i] = row[i].wrapping_add(row[i - bpp]);
            }
        }
        return out;
    }
    if (10..=15).contains(&predictor) {
        let stride = row_bytes + 1;
        let mut out = Vec::with_capacity(data.len());
        let mut prev_row = vec![0u8; row_bytes];
        let mut offset = 0usize;
        while offset < data.len() {
            let filter = data[offset];
            let end = (offset + stride).min(data.len());
            let src = &data[offset + 1..end];
            let mut cur = vec![0u8; src.len()];
            match filter {
                0 => cur.copy_from_slice(src),
                1 => {
                    for i in 0..src.len() {
                        let left = if i >= bpp { cur[i - bpp] } else { 0 };
                        cur[i] = src[i].wrapping_add(left);
                    }
                }
                2 => {
                    for i in 0..src.len() {
                        let up = prev_row.get(i).copied().unwrap_or(0);
                        cur[i] = src[i].wrapping_add(up);
                    }
                }
                3 => {
                    for i in 0..src.len() {
                        let left = if i >= bpp { cur[i - bpp] as u16 } else { 0 };
                        let up = prev_row.get(i).copied().unwrap_or(0) as u16;
                        cur[i] = src[i].wrapping_add(((left + up) / 2) as u8);
                    }
                }
                4 => {
                    for i in 0..src.len() {
                        let left = if i >= bpp { cur[i - bpp] } else { 0 };
                        let up = prev_row.get(i).copied().unwrap_or(0);
                        let up_left = if i >= bpp { prev_row.get(i - bpp).copied().unwrap_or(0) } else { 0 };
                        cur[i] = src[i].wrapping_add(paeth_predictor(left, up, up_left));
                    }
                }
                _ => cur.copy_from_slice(src),
            }
            out.extend_from_slice(&cur);
            if cur.len() == row_bytes {
                prev_row.copy_from_slice(&cur);
            } else {
                prev_row.fill(0);
                prev_row[..cur.len()].copy_from_slice(&cur);
            }
            offset += stride;
        }
        return out;
    }
    data.to_vec()
}

fn parse_filter_chain(dict_header: &str) -> Vec<&'static str> {
    let Some(pos) = dict_header.find("/Filter") else {
        return Vec::new();
    };
    let after = dict_header[pos + "/Filter".len()..].trim_start();
    let slice = if let Some(rest) = after.strip_prefix('[') {
        let end = rest.find(']').unwrap_or(rest.len());
        &rest[..end]
    } else {
        let end = after
            .find(|c: char| c.is_whitespace() || matches!(c, '>' | '[' | ']'))
            .unwrap_or(after.len());
        &after[..end]
    };
    let mut chain = Vec::new();
    for tok in slice.split('/').skip(1) {
        let name = tok
            .trim()
            .trim_end_matches(|c: char| !c.is_ascii_alphanumeric());
        match name {
            "FlateDecode" | "Fl" => chain.push("FlateDecode"),
            "ASCII85Decode" | "A85" => chain.push("ASCII85Decode"),
            "ASCIIHexDecode" | "AHx" => chain.push("ASCIIHexDecode"),
            "DCTDecode" | "JPXDecode" | "JBIG2Decode" | "CCITTFaxDecode" | "LZWDecode" => {
                chain.push("UNSUPPORTED")
            }
            _ => {}
        }
    }
    chain
}

fn decode_pdf_stream_bytes(dict_header: &str, raw: &[u8]) -> Option<Vec<u8>> {
    let filters = parse_filter_chain(dict_header);
    if filters.contains(&"UNSUPPORTED") {
        return None;
    }
    let mut cur = raw.to_vec();
    for f in filters {
        match f {
            "ASCIIHexDecode" => cur = decode_ascii_hex(&cur),
            "ASCII85Decode" => cur = decode_ascii85(&cur)?,
            "FlateDecode" => {
                let mut out = Vec::new();
                if ZlibDecoder::new(cur.as_slice()).read_to_end(&mut out).is_ok() && !out.is_empty() {
                    cur = out;
                } else {
                    out.clear();
                    if DeflateDecoder::new(cur.as_slice()).read_to_end(&mut out).is_ok() && !out.is_empty() {
                        cur = out;
                    } else {
                        return None;
                    }
                }
                if let Some(predictor) = parse_int_entry(dict_header, "/Predictor") {
                    let columns = parse_int_entry(dict_header, "/Columns").unwrap_or(1);
                    let colors = parse_int_entry(dict_header, "/Colors").unwrap_or(1);
                    let bpc = parse_int_entry(dict_header, "/BitsPerComponent").unwrap_or(8);
                    cur = unpredict_pdf_stream(&cur, predictor, columns, colors, bpc);
                }
            }
            _ => {}
        }
    }
    Some(cur)
}

fn decompress_pdf_stream(body: &[u8]) -> Option<Vec<u8>> {
    let mut search = 0usize;
    let mut stream_kw = None;
    while let Some(rel) = find_subslice(&body[search..], b"stream") {
        let pos = search + rel;
        let is_endstream = pos >= 3 && &body[pos - 3..pos] == b"end";
        let after = body.get(pos + 6).copied();
        if !is_endstream && matches!(after, Some(b'\r' | b'\n' | b' ')) {
            stream_kw = Some(pos);
            break;
        }
        search = pos + 6;
    }
    let kw_pos = stream_kw?;
    let dict_header = String::from_utf8_lossy(&body[..kw_pos]);
    let mut data_start = kw_pos + 6;
    if body.get(data_start) == Some(&b'\r') && body.get(data_start + 1) == Some(&b'\n') {
        data_start += 2;
    } else if matches!(body.get(data_start), Some(b'\n' | b'\r')) {
        data_start += 1;
    }
    let end_rel = find_subslice(&body[data_start..], b"endstream")?;
    let mut data_end = data_start + end_rel;
    if data_end > data_start && body[data_end - 1] == b'\n' {
        data_end -= 1;
    }
    if data_end > data_start && body[data_end - 1] == b'\r' {
        data_end -= 1;
    }
    decode_pdf_stream_bytes(&dict_header, &body[data_start..data_end])
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn hex_str_to_bytes(hex: &str) -> Vec<u8> {
    let digits: Vec<u8> = hex.bytes().filter_map(hex_val).collect();
    let mut out = Vec::with_capacity(digits.len().div_ceil(2));
    let mut i = 0;
    while i < digits.len() {
        let hi = digits[i];
        let lo = if i + 1 < digits.len() { digits[i + 1] } else { 0 };
        out.push((hi << 4) | lo);
        i += 2;
    }
    out
}

fn bytes_to_unicode_string(bytes: &[u8]) -> String {
    if bytes.len() >= 2 && bytes[0] == 0xFE && bytes[1] == 0xFF {
        let units: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| u16::from_be_bytes([c[0], c[1]]))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    if bytes.len() >= 2 && bytes.len() % 2 == 0 {
        let units: Vec<u16> = bytes
            .chunks_exact(2)
            .map(|c| u16::from_be_bytes([c[0], c[1]]))
            .collect();
        if units.iter().all(|&u| u >= 0x0020 || matches!(u, 0x0009 | 0x000A | 0x000D)) {
            return String::from_utf16_lossy(&units);
        }
    }
    bytes.iter().map(|&b| b as char).collect()
}

fn parse_tounicode_cmap(data: &[u8]) -> BTreeMap<u32, String> {
    let text = String::from_utf8_lossy(data);
    let mut map: BTreeMap<u32, String> = BTreeMap::new();

    // Parse beginbfchar ... endbfchar
    let mut rest = text.as_ref();
    while let Some(s) = rest.find("beginbfchar") {
        let after = &rest[s + "beginbfchar".len()..];
        let Some(e) = after.find("endbfchar") else { break };
        let block = &after[..e];
        let hex_tokens: Vec<&str> = block
            .split('<')
            .skip(1)
            .filter_map(|p| p.split('>').next())
            .collect();
        for pair in hex_tokens.chunks_exact(2) {
            if let Ok(code) = u32::from_str_radix(pair[0].trim(), 16) {
                let decoded = bytes_to_unicode_string(&hex_str_to_bytes(pair[1]));
                if !decoded.is_empty() {
                    map.insert(code, decoded);
                }
            }
        }
        rest = &after[e + "endbfchar".len()..];
    }

    // Parse beginbfrange ... endbfrange
    let mut rest2 = text.as_ref();
    while let Some(s) = rest2.find("beginbfrange") {
        let after = &rest2[s + "beginbfrange".len()..];
        let Some(e) = after.find("endbfrange") else { break };
        for line in after[..e].lines() {
            let line = line.trim();
            if line.is_empty() {
                continue;
            }
            let hexes: Vec<&str> = line
                .split('<')
                .skip(1)
                .filter_map(|p| p.split('>').next())
                .collect();
            if hexes.len() >= 3 {
                let (Ok(lo), Ok(hi)) = (
                    u32::from_str_radix(hexes[0].trim(), 16),
                    u32::from_str_radix(hexes[1].trim(), 16),
                ) else {
                    continue;
                };
                if line.contains('[') {
                    for (offset, dst) in hexes[2..].iter().enumerate() {
                        let code = lo.saturating_add(offset as u32);
                        if code > hi {
                            break;
                        }
                        let decoded = bytes_to_unicode_string(&hex_str_to_bytes(dst));
                        if !decoded.is_empty() {
                            map.insert(code, decoded);
                        }
                    }
                } else if let Ok(mut dst_cp) = u32::from_str_radix(hexes[2].trim(), 16) {
                    for code in lo..=hi.min(lo.saturating_add(256)) {
                        if let Some(ch) = char::from_u32(dst_cp) {
                            map.insert(code, ch.to_string());
                        }
                        dst_cp = dst_cp.saturating_add(1);
                    }
                }
            }
        }
        rest2 = &after[e + "endbfrange".len()..];
    }

    map
}

fn collect_page_tounicode_map(objs: &BTreeMap<usize, Vec<u8>>, page_body: &[u8]) -> BTreeMap<u32, String> {
    let mut merged: BTreeMap<u32, String> = BTreeMap::new();
    let page_s = String::from_utf8_lossy(page_body);
    let res_str = if let Some(res_id) = parse_ref_after(&page_s, "/Resources") {
        objs.get(&res_id)
            .map(|b| String::from_utf8_lossy(b).into_owned())
            .unwrap_or_default()
    } else {
        page_s.into_owned()
    };
    let font_str = if let Some(fid) = parse_ref_after(&res_str, "/Font") {
        objs.get(&fid)
            .map(|b| String::from_utf8_lossy(b).into_owned())
            .unwrap_or_default()
    } else {
        res_str
    };
    // Collect all `N 0 R` references inside the font dictionary block
    let tokens: Vec<&str> = font_str
        .split(|c: char| c.is_whitespace() || matches!(c, '<' | '>' | '[' | ']'))
        .filter(|s| !s.is_empty())
        .collect();
    for w in tokens.windows(3) {
        if w[1] == "0" && w[2] == "R" {
            if let Ok(font_obj_id) = w[0].parse::<usize>() {
                if let Some(font_body) = objs.get(&font_obj_id) {
                    let fs = String::from_utf8_lossy(font_body);
                    if let Some(tu_id) = parse_ref_after(&fs, "/ToUnicode") {
                        if let Some(tu_body) = objs.get(&tu_id) {
                            if let Some(cmap_bytes) = decompress_pdf_stream(tu_body) {
                                merged.extend(parse_tounicode_cmap(&cmap_bytes));
                            }
                        }
                    }
                }
            }
        }
    }
    merged
}

fn decode_pdf_literal_string(bytes: &[u8], open_paren: usize) -> (String, usize) {
    let mut out = Vec::new();
    let mut i = open_paren + 1;
    let mut depth = 1usize;
    while i < bytes.len() && depth > 0 {
        let b = bytes[i];
        if b == b'\\' && i + 1 < bytes.len() {
            let nxt = bytes[i + 1];
            match nxt {
                b'n' => { out.push(b'\n'); i += 2; }
                b'r' => { out.push(b'\r'); i += 2; }
                b't' => { out.push(b'\t'); i += 2; }
                b'b' => { out.push(0x08); i += 2; }
                b'f' => { out.push(0x0C); i += 2; }
                b'(' | b')' | b'\\' => { out.push(nxt); i += 2; }
                b'\r' => { i += if bytes.get(i + 2) == Some(&b'\n') { 3 } else { 2 }; }
                b'\n' => { i += 2; }
                b'0'..=b'7' => {
                    let mut val = (nxt - b'0') as u16;
                    let mut adv = 2;
                    for k in 0..2 {
                        if let Some(&d @ b'0'..=b'7') = bytes.get(i + 2 + k) {
                            val = val * 8 + (d - b'0') as u16;
                            adv += 1;
                        } else {
                            break;
                        }
                    }
                    out.push((val & 0xFF) as u8);
                    i += adv;
                }
                _ => { out.push(nxt); i += 2; }
            }
        } else if b == b'(' {
            depth += 1;
            out.push(b);
            i += 1;
        } else if b == b')' {
            depth -= 1;
            if depth > 0 {
                out.push(b);
            }
            i += 1;
        } else {
            out.push(b);
            i += 1;
        }
    }
    let s = if out.len() >= 2 && out[0] == 0xFE && out[1] == 0xFF {
        bytes_to_unicode_string(&out)
    } else {
        out.iter().map(|&c| c as char).collect()
    };
    (s, i)
}

fn decode_pdf_hex_with_cmap(hex_bytes: &[u8], cmap: &BTreeMap<u32, String>) -> String {
    let hex_str = String::from_utf8_lossy(hex_bytes);
    let raw = hex_str_to_bytes(&hex_str);
    if raw.len() >= 2 && raw[0] == 0xFE && raw[1] == 0xFF {
        return bytes_to_unicode_string(&raw);
    }
    if !cmap.is_empty() {
        let mut out = String::new();
        let mut i = 0usize;
        let use_two_byte = cmap.keys().any(|&k| k > 0xFF) && raw.len() % 2 == 0;
        while i < raw.len() {
            if use_two_byte && i + 1 < raw.len() {
                let code = u16::from_be_bytes([raw[i], raw[i + 1]]) as u32;
                if let Some(mapped) = cmap.get(&code) {
                    out.push_str(mapped);
                    i += 2;
                    continue;
                }
            }
            if let Some(mapped) = cmap.get(&(raw[i] as u32)) {
                out.push_str(mapped);
            } else if raw[i] >= 0x20 {
                out.push(raw[i] as char);
            }
            i += 1;
        }
        return out;
    }
    raw.iter()
        .filter(|&&b| b >= 0x20 || matches!(b, b'\n' | b'\r' | b'\t'))
        .map(|&b| b as char)
        .collect()
}

fn decode_literal_with_cmap(raw_text: &str, cmap: &BTreeMap<u32, String>) -> String {
    if cmap.is_empty() {
        return raw_text.to_string();
    }
    let mut out = String::new();
    for ch in raw_text.chars() {
        let code = ch as u32;
        if let Some(mapped) = cmap.get(&code) {
            out.push_str(mapped);
        } else {
            out.push(ch);
        }
    }
    out
}

fn extract_text_from_content_stream(content: &[u8], cmap: &BTreeMap<u32, String>) -> String {
    #[derive(Debug)]
    enum Tok {
        Str(String),
        Num(f64),
        Array(Vec<Tok>),
        Word(String),
    }

    fn tokenize(bytes: &[u8], cmap: &BTreeMap<u32, String>) -> Vec<Tok> {
        const MAX_TOKENS: usize = 200_000;
        const MAX_ARRAY_ITEMS: usize = 50_000;
        let mut toks = Vec::new();
        let mut i = 0usize;
        let n = bytes.len();
        while i < n && toks.len() < MAX_TOKENS {
            let b = bytes[i];
            if b.is_ascii_whitespace() {
                i += 1;
                continue;
            }
            if b == b'%' {
                while i < n && bytes[i] != b'\n' && bytes[i] != b'\r' {
                    i += 1;
                }
                continue;
            }
            if b == b'(' {
                let (s, next_i) = decode_pdf_literal_string(bytes, i);
                toks.push(Tok::Str(decode_literal_with_cmap(&s, cmap)));
                i = next_i.max(i + 1);
                continue;
            }
            if b == b'<' {
                if bytes.get(i + 1) == Some(&b'<') {
                    // skip dictionary << ... >>
                    i += 2;
                    let mut depth = 1usize;
                    while i + 1 < n && depth > 0 {
                        if bytes[i] == b'<' && bytes[i + 1] == b'<' {
                            depth += 1;
                            i += 2;
                        } else if bytes[i] == b'>' && bytes[i + 1] == b'>' {
                            depth -= 1;
                            i += 2;
                        } else {
                            i += 1;
                        }
                    }
                    if depth > 0 {
                        i = n;
                    }
                    continue;
                }
                let start = i + 1;
                let mut end = start;
                while end < n && bytes[end] != b'>' {
                    end += 1;
                }
                let decoded = decode_pdf_hex_with_cmap(&bytes[start..end], cmap);
                toks.push(Tok::Str(decoded));
                i = (end + 1).min(n);
                continue;
            }
            if b == b'[' {
                i += 1;
                let mut items = Vec::new();
                while i < n && bytes[i] != b']' && items.len() < MAX_ARRAY_ITEMS {
                    if bytes[i].is_ascii_whitespace() {
                        i += 1;
                    } else if bytes[i] == b'(' {
                        let (s, next_i) = decode_pdf_literal_string(bytes, i);
                        items.push(Tok::Str(decode_literal_with_cmap(&s, cmap)));
                        i = next_i.max(i + 1);
                    } else if bytes[i] == b'<' {
                        let start = i + 1;
                        let mut end = start;
                        while end < n && bytes[end] != b'>' {
                            end += 1;
                        }
                        items.push(Tok::Str(decode_pdf_hex_with_cmap(&bytes[start..end], cmap)));
                        i = (end + 1).min(n);
                    } else if bytes[i] == b'[' {
                        // Skip unexpected nested bracket so loop always makes forward progress
                        i += 1;
                    } else {
                        let start = i;
                        while i < n
                            && !bytes[i].is_ascii_whitespace()
                            && !matches!(bytes[i], b']' | b'(' | b'<' | b'[')
                        {
                            i += 1;
                        }
                        if i == start {
                            i += 1;
                            continue;
                        }
                        let s = String::from_utf8_lossy(&bytes[start..i]);
                        if let Ok(v) = s.parse::<f64>() {
                            items.push(Tok::Num(v));
                        }
                    }
                }
                if i < n && bytes[i] == b']' {
                    i += 1;
                }
                toks.push(Tok::Array(items));
                continue;
            }
            if b == b'/' {
                let start = i;
                i += 1;
                while i < n
                    && !bytes[i].is_ascii_whitespace()
                    && !matches!(bytes[i], b'/' | b'[' | b']' | b'<' | b'>' | b'(' | b')')
                {
                    i += 1;
                }
                toks.push(Tok::Word(String::from_utf8_lossy(&bytes[start..i]).into_owned()));
                continue;
            }
            let start = i;
            while i < n
                && !bytes[i].is_ascii_whitespace()
                && !matches!(bytes[i], b'/' | b'[' | b']' | b'<' | b'>' | b'(' | b')' | b'%')
            {
                i += 1;
            }
            if i == start {
                i += 1;
                continue;
            }
            let word = String::from_utf8_lossy(&bytes[start..i]).into_owned();
            if let Ok(v) = word.parse::<f64>() {
                toks.push(Tok::Num(v));
            } else {
                toks.push(Tok::Word(word));
            }
        }
        toks
    }

    let toks = tokenize(content, cmap);
    let mut out = String::new();
    let mut in_bt = false;
    let mut operands: Vec<&Tok> = Vec::new();
    let mut last_tm_y: Option<f64> = None;

    for tok in &toks {
        match tok {
            Tok::Word(w) => {
                match w.as_str() {
                    "BT" => {
                        in_bt = true;
                        last_tm_y = None;
                    }
                    "ET" => {
                        if in_bt && !out.is_empty() && !out.ends_with('\n') {
                            out.push('\n');
                        }
                        in_bt = false;
                    }
                    "Tj" if in_bt => {
                        if let Some(Tok::Str(s)) = operands.last() {
                            out.push_str(s);
                        }
                    }
                    "TJ" if in_bt => {
                        if let Some(Tok::Array(items)) = operands.last() {
                            for it in items {
                                match it {
                                    Tok::Str(s) => out.push_str(s),
                                    Tok::Num(k) if *k < -180.0 => {
                                        if !out.ends_with(' ') && !out.ends_with('\n') {
                                            out.push(' ');
                                        }
                                    }
                                    _ => {}
                                }
                            }
                        }
                    }
                    "'" | "\"" if in_bt => {
                        if !out.is_empty() && !out.ends_with('\n') {
                            out.push('\n');
                        }
                        if let Some(Tok::Str(s)) = operands.last() {
                            out.push_str(s);
                        }
                    }
                    "T*" if in_bt => {
                        if !out.is_empty() && !out.ends_with('\n') {
                            out.push('\n');
                        }
                    }
                    "Td" | "TD" if in_bt => {
                        if operands.len() >= 2 {
                            if let (Tok::Num(tx), Tok::Num(ty)) = (operands[operands.len() - 2], operands[operands.len() - 1]) {
                                if ty.abs() > 1.0 {
                                    if !out.is_empty() && !out.ends_with('\n') {
                                        out.push('\n');
                                    }
                                } else if tx.abs() > 2.0 && !out.is_empty() && !out.ends_with(' ') && !out.ends_with('\n') {
                                    out.push(' ');
                                }
                            }
                        }
                    }
                    "Tm" if in_bt => {
                        if operands.len() >= 6 {
                            if let Tok::Num(ty) = operands[operands.len() - 1] {
                                if let Some(prev_y) = last_tm_y {
                                    if (ty - prev_y).abs() > 2.0 {
                                        if !out.is_empty() && !out.ends_with('\n') {
                                            out.push('\n');
                                        }
                                    } else if !out.is_empty() && !out.ends_with(' ') && !out.ends_with('\n') {
                                        out.push(' ');
                                    }
                                }
                                last_tm_y = Some(*ty);
                            }
                        }
                    }
                    _ => {}
                }
                operands.clear();
            }
            other => operands.push(other),
        }
    }

    out.lines()
        .map(|l| l.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}

fn collect_page_content_ids(objs: &BTreeMap<usize, Vec<u8>>, page_body: &[u8]) -> Vec<usize> {
    let s = String::from_utf8_lossy(page_body);
    let Some(pos) = s.find("/Contents") else { return Vec::new() };
    let after = s[pos + "/Contents".len()..].trim_start();
    if let Some(rest) = after.strip_prefix('[') {
        let end = rest.find(']').unwrap_or(rest.len());
        let toks: Vec<&str> = rest[..end].split_whitespace().collect();
        return toks
            .windows(3)
            .filter_map(|w| if w[1] == "0" && w[2] == "R" { w[0].parse::<usize>().ok() } else { None })
            .collect();
    }
    if let Some(cid) = parse_ref_after(&s, "/Contents") {
        // Indirect array of content stream refs?
        if let Some(target) = objs.get(&cid) {
            let ts = String::from_utf8_lossy(target);
            let trimmed = ts.trim_start();
            if let Some(rest) = trimmed.strip_prefix('[') {
                let end = rest.find(']').unwrap_or(rest.len());
                let toks: Vec<&str> = rest[..end].split_whitespace().collect();
                let ids: Vec<usize> = toks
                    .windows(3)
                    .filter_map(|w| if w[1] == "0" && w[2] == "R" { w[0].parse::<usize>().ok() } else { None })
                    .collect();
                if !ids.is_empty() {
                    return ids;
                }
            }
        }
        return vec![cid];
    }
    Vec::new()
}

fn collect_xobject_refs(objs: &BTreeMap<usize, Vec<u8>>, holder_body: &[u8]) -> BTreeMap<String, usize> {
    let mut map = BTreeMap::new();
    let s = String::from_utf8_lossy(holder_body);
    let res_str = if let Some(res_id) = parse_ref_after(&s, "/Resources") {
        objs.get(&res_id).map(|b| String::from_utf8_lossy(b).into_owned()).unwrap_or_default()
    } else {
        s.into_owned()
    };
    let xobj_str = if let Some(xid) = parse_ref_after(&res_str, "/XObject") {
        objs.get(&xid).map(|b| String::from_utf8_lossy(b).into_owned()).unwrap_or_default()
    } else if let Some(pos) = res_str.find("/XObject") {
        let after = &res_str[pos + "/XObject".len()..];
        let end = after.find(">>").unwrap_or(after.len());
        after[..end].to_string()
    } else {
        return map;
    };
    let toks: Vec<&str> = xobj_str
        .split(|c: char| c.is_whitespace() || matches!(c, '<' | '>' | '[' | ']'))
        .filter(|t| !t.is_empty())
        .collect();
    for w in toks.windows(4) {
        if w[0].starts_with('/') && w[2] == "0" && w[3] == "R" {
            if let Ok(id) = w[1].parse::<usize>() {
                map.insert(w[0].to_string(), id);
            }
        }
    }
    map
}

fn extract_stream_and_forms_text(
    objs: &BTreeMap<usize, Vec<u8>>,
    holder_body: &[u8],
    content: &[u8],
    cmap: &BTreeMap<u32, String>,
    visited: &mut BTreeSet<usize>,
    depth: usize,
) -> String {
    let mut parts = Vec::new();
    let main_txt = extract_text_from_content_stream(content, cmap);
    if !main_txt.is_empty() {
        parts.push(main_txt);
    }
    if depth < 8 {
        let xobjs = collect_xobject_refs(objs, holder_body);
        if !xobjs.is_empty() {
            let cs = String::from_utf8_lossy(content);
            let toks: Vec<&str> = cs.split_whitespace().collect();
            for w in toks.windows(2) {
                if w[1] == "Do" && w[0].starts_with('/') {
                    if let Some(&xid) = xobjs.get(w[0]) {
                        if visited.insert(xid) {
                            if let Some(xbody) = objs.get(&xid) {
                                let head = String::from_utf8_lossy(&xbody[..xbody.len().min(320)]);
                                if head.contains("/Form") {
                                    if let Some(xcontent) = decompress_pdf_stream(xbody) {
                                        let mut xcmap = cmap.clone();
                                        xcmap.extend(collect_page_tounicode_map(objs, xbody));
                                        let sub = extract_stream_and_forms_text(
                                            objs,
                                            xbody,
                                            &xcontent,
                                            &xcmap,
                                            visited,
                                            depth + 1,
                                        );
                                        if !sub.is_empty() {
                                            parts.push(sub);
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    parts.join("\n")
}

/// Extracts UTF-8 page-by-page text from any PDF 1.4–1.7 binary (including FlateDecode + PNG Predictor 10–15,
/// ASCII85/ASCIIHex, PDF 1.5+ `/ObjStm`, indirect `/Contents` arrays, `/ToUnicode` CMaps, and nested Form XObjects).
pub fn extract_pdf_pages_text(bytes: &[u8]) -> Result<Vec<(usize, String)>, String> {
    let objs = parse_indirect_objects(bytes)?;
    let page_ids = find_page_object_ids(&objs);
    if page_ids.is_empty() {
        return Err("No /Page objects found in PDF.".into());
    }
    let mut pages = Vec::with_capacity(page_ids.len());
    for (idx, &pid) in page_ids.iter().enumerate() {
        let Some(page_body) = objs.get(&pid) else { continue };
        let cmap = collect_page_tounicode_map(&objs, page_body);
        let content_ids = collect_page_content_ids(&objs, page_body);
        let mut combined = Vec::new();
        for cid in content_ids {
            if let Some(cbody) = objs.get(&cid) {
                if let Some(decoded) = decompress_pdf_stream(cbody) {
                    combined.extend_from_slice(&decoded);
                    combined.push(b'\n');
                }
            }
        }
        let mut visited = BTreeSet::new();
        let text = extract_stream_and_forms_text(&objs, page_body, &combined, &cmap, &mut visited, 0);
        pages.push((idx + 1, text));
    }
    Ok(pages)
}

fn extract_pdf_info_field(dict_bytes: &[u8], key: &str) -> String {
    let kb = key.as_bytes();
    let mut search = 0usize;
    let mut matched_pos = None;
    while let Some(rel) = find_subslice(&dict_bytes[search..], kb) {
        let pos = search + rel;
        let after = dict_bytes.get(pos + kb.len()).copied();
        if matches!(after, Some(b' ' | b'\t' | b'\r' | b'\n' | b'(' | b'<')) {
            matched_pos = Some(pos);
            break;
        }
        search = pos + kb.len();
    }
    let Some(pos) = matched_pos else {
        return String::new();
    };
    let mut i = pos + kb.len();
    while i < dict_bytes.len() && dict_bytes[i].is_ascii_whitespace() {
        i += 1;
    }
    match dict_bytes.get(i) {
        Some(b'(') => decode_pdf_literal_string(dict_bytes, i).0,
        Some(b'<') => {
            let start = i + 1;
            let mut end = start;
            while end < dict_bytes.len() && dict_bytes[end] != b'>' {
                end += 1;
            }
            bytes_to_unicode_string(&hex_str_to_bytes(&String::from_utf8_lossy(&dict_bytes[start..end])))
        }
        _ => String::new(),
    }
}

/// Reads PDF Info dictionary metadata (`/Title`, `/Author`, `/Subject`, `/Keywords`, `/Creator`, `/Producer`) & page count.
pub fn read_pdf_metadata(bytes: &[u8]) -> Result<PdfMetadataInfo, String> {
    let objs = parse_indirect_objects(bytes)?;
    let page_count = find_page_object_ids(&objs).len();
    let tail_str = String::from_utf8_lossy(&bytes[bytes.len().saturating_sub(4096)..]);
    let info_id = tail_str
        .rfind("/Info")
        .and_then(|pos| parse_ref_after(&tail_str[pos..], "/Info"))
        .or_else(|| {
        objs.iter()
            .find(|(_, body)| {
                let s = String::from_utf8_lossy(&body[..body.len().min(300)]);
                (s.contains("/Author") || s.contains("/Producer") || s.contains("/Creator"))
                    && !s.contains("/Type /Page")
                    && !s.contains("/Type /Catalog")
            })
            .map(|(&id, _)| id)
    });
    let mut info = PdfMetadataInfo { page_count, ..Default::default() };
    if let Some(iid) = info_id {
        if let Some(body) = objs.get(&iid) {
            info.title = extract_pdf_info_field(body, "/Title");
            info.author = extract_pdf_info_field(body, "/Author");
            info.subject = extract_pdf_info_field(body, "/Subject");
            info.keywords = extract_pdf_info_field(body, "/Keywords");
            info.creator = extract_pdf_info_field(body, "/Creator");
            info.producer = extract_pdf_info_field(body, "/Producer");
        }
    }
    Ok(info)
}

/// Updates PDF Info metadata cleanly on any PDF 1.4–1.7 binary.
pub fn update_pdf_metadata(bytes: &[u8], meta: &PdfMetadataInfo) -> Result<Vec<u8>, String> {
    let objs = parse_indirect_objects(bytes)?;
    let root_id = find_catalog_id(&objs).ok_or_else(|| "Missing PDF /Catalog object.".to_string())?;
    let max_id = objs.keys().copied().max().unwrap_or(0);
    let info_id = max_id + 1;
    let info_body = format!(
        "<< /Title ({}) /Author ({}) /Subject ({}) /Keywords ({}) /Creator ({}) /Producer ({}) >>",
        pdf_escape_literal(&meta.title),
        pdf_escape_literal(&meta.author),
        pdf_escape_literal(&meta.subject),
        pdf_escape_literal(&meta.keywords),
        pdf_escape_literal(&meta.creator),
        pdf_escape_literal(&meta.producer)
    )
    .into_bytes();
    let mut updates = BTreeMap::new();
    updates.insert(info_id, info_body);
    Ok(finalize_pdf_updates(bytes, &objs, &updates, root_id, Some(info_id), info_id + 1))
}

/// Splits a PDF into individual standalone 1-page `%PDF-1.4` binaries (`(page_num_1based, bytes)`).
pub fn split_pdf_pages(bytes: &[u8]) -> Result<Vec<(usize, Vec<u8>)>, String> {
    let objs = parse_indirect_objects(bytes)?;
    let page_count = find_page_object_ids(&objs).len();
    if page_count == 0 {
        return Err("No pages found to split.".into());
    }
    let mut out = Vec::with_capacity(page_count);
    for p in 1..=page_count {
        let single = organize_pdf_pages(bytes, &[PageRemapOp { source_page: p, rotate_delta: 0 }])?;
        out.push((p, single));
    }
    Ok(out)
}

/// Compares two PDF binaries page-by-page using word-level LCS diff with numeric/p-value alerts.
pub fn diff_pdf_files(v1_bytes: &[u8], v2_bytes: &[u8]) -> Result<Vec<PageTextDiffResult>, String> {
    let p1 = extract_pdf_pages_text(v1_bytes)?;
    let p2 = extract_pdf_pages_text(v2_bytes)?;
    let max_pages = p1.len().max(p2.len());
    let mut diffs = Vec::with_capacity(max_pages);
    for idx in 0..max_pages {
        let t1 = p1.get(idx).map(|(_, t)| t.as_str()).unwrap_or("");
        let t2 = p2.get(idx).map(|(_, t)| t.as_str()).unwrap_or("");
        diffs.push(diff_page_text(t1, t2, idx + 1));
    }
    Ok(diffs)
}

/// Runs in-PDF `statcheck` statistical reporting consistency + Double-Blind text & binary Info metadata leak audit directly on a compiled PDF.
pub fn audit_pdf_bytes(bytes: &[u8], deny_terms: &[String]) -> Result<PdfAuditReport, String> {
    let metadata = read_pdf_metadata(bytes)?;
    let pages = extract_pdf_pages_text(bytes)?;
    let mut statcheck_findings = Vec::new();
    let mut blind_leaks = Vec::new();
    let mut decision_errors = 0usize;

    for (page_num, text) in &pages {
        for f in crate::manuscript::statcheck_text(text) {
            if f.status == crate::manuscript::StatCheckStatus::DecisionError {
                decision_errors += 1;
            }
            statcheck_findings.push(PdfPageStatFinding { page: *page_num, finding: f });
        }
        for leak in crate::manuscript::audit_double_blind(text, deny_terms) {
            blind_leaks.push(PdfPageBlindLeak { page: *page_num, leak });
        }
    }

    let mut metadata_leaks = Vec::new();
    if !metadata.author.trim().is_empty() {
        metadata_leaks.push(format!("PDF /Author metadata populated: '{}'", metadata.author.trim()));
    }
    if !metadata.creator.trim().is_empty() {
        let lower = metadata.creator.to_lowercase();
        if deny_terms.iter().any(|d| !d.trim().is_empty() && lower.contains(&d.trim().to_lowercase())) {
            metadata_leaks.push(format!("PDF /Creator matches deny term: '{}'", metadata.creator.trim()));
        }
    }

    Ok(PdfAuditReport {
        page_count: pages.len(),
        metadata,
        statcheck_findings,
        decision_errors,
        blind_leaks,
        metadata_leaks,
    })
}

// ---------------------------------------------------------------------------
// 7. Pure-Rust AcroForm Engine, PDF /Outlines Bookmarks, Stream Optimizer &
//    Journal Submission PDF Preflight (IEEE / NIH / Nature / Double-Blind)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PdfAcroFormField {
    pub object_id: usize,
    pub name: String,
    pub field_type: String, // "text" | "checkbox" | "choice" | "unknown"
    pub value: String,
    pub read_only: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PdfOutlineEntry {
    pub title: String,
    pub page: usize, // 1-indexed
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PdfOptimizeSummary {
    pub original_bytes: usize,
    pub optimized_bytes: usize,
    pub saved_bytes: isize,
    pub saved_percent: f64,
    pub removed_objects: usize,
    pub compressed_streams: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PreflightSeverity {
    Pass,
    Warn,
    Fail,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PreflightCheck {
    pub code: String,
    pub title: String,
    pub severity: PreflightSeverity,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PdfPreflightReport {
    pub profile: String,
    pub passed: bool,
    pub fail_count: usize,
    pub warn_count: usize,
    pub page_count: usize,
    pub file_bytes: usize,
    pub checks: Vec<PreflightCheck>,
}

/// Inspects embedded interactive AcroForm fields (`/FT` + `/T` + `/V` + `/Ff`) in pure Rust.
pub fn inspect_acroform_fields(bytes: &[u8]) -> Result<Vec<PdfAcroFormField>, String> {
    let objs = parse_indirect_objects(bytes)?;
    let mut fields = Vec::new();
    let mut seen_names = BTreeSet::new();
    for (&oid, body) in &objs {
        let s = String::from_utf8_lossy(&body[..body.len().min(1024)]);
        if !s.contains("/T ") && !s.contains("/T(") && !s.contains("/T<") {
            continue;
        }
        if !s.contains("/FT") && !s.contains("/Widget") {
            continue;
        }
        let name = extract_pdf_info_field(body, "/T");
        if name.is_empty() || !seen_names.insert(name.clone()) {
            continue;
        }
        let field_type = if s.contains("/Tx") {
            "text"
        } else if s.contains("/Btn") {
            "checkbox"
        } else if s.contains("/Ch") {
            "choice"
        } else {
            "unknown"
        }
        .to_string();
        let value = if field_type == "checkbox" {
            if s.contains("/V /Yes") || s.contains("/V/Yes") || s.contains("/AS /Yes") || s.contains("/V /On") {
                "true".to_string()
            } else {
                "false".to_string()
            }
        } else {
            extract_pdf_info_field(body, "/V")
        };
        let ff = parse_int_entry(&s, "/Ff").unwrap_or(0);
        let read_only = (ff & 1) != 0;
        fields.push(PdfAcroFormField {
            object_id: oid,
            name,
            field_type,
            value,
            read_only,
        });
    }
    Ok(fields)
}

/// Fills AcroForm text/checkbox/choice fields by name and optionally locks/flattens them (`/Ff` ReadOnly bit).
pub fn fill_acroform_pdf(
    bytes: &[u8],
    values: &BTreeMap<String, String>,
    flatten: bool,
) -> Result<Vec<u8>, String> {
    let objs = parse_indirect_objects(bytes)?;
    let root_id = find_catalog_id(&objs).ok_or_else(|| "Missing /Catalog object.".to_string())?;
    let max_id = objs.keys().copied().max().unwrap_or(1);
    let fields = inspect_acroform_fields(bytes)?;
    let mut updates: BTreeMap<usize, Vec<u8>> = BTreeMap::new();

    for f in &fields {
        let Some(new_val) = values.get(&f.name) else {
            if !flatten {
                continue;
            }
            let Some(body) = objs.get(&f.object_id) else { continue };
            let s = String::from_utf8_lossy(body);
            let ff = parse_int_entry(&s, "/Ff").unwrap_or(0) | 1;
            updates.insert(f.object_id, inject_dict_entry(body, "/Ff", &ff.to_string()));
            continue;
        };
        let Some(body) = objs.get(&f.object_id) else { continue };
        let mut next = if f.field_type == "checkbox" {
            let checked = matches!(new_val.to_lowercase().as_str(), "true" | "1" | "yes" | "on");
            let state = if checked { "/Yes" } else { "/Off" };
            let b1 = inject_dict_entry(body, "/V", state);
            inject_dict_entry(&b1, "/AS", state)
        } else {
            inject_dict_entry(body, "/V", &format!("({})", pdf_escape_literal(new_val)))
        };
        if flatten {
            let s = String::from_utf8_lossy(&next);
            let ff = parse_int_entry(&s, "/Ff").unwrap_or(0) | 1;
            next = inject_dict_entry(&next, "/Ff", &ff.to_string());
        }
        updates.insert(f.object_id, next);
    }

    if let Some(cat_body) = objs.get(&root_id) {
        let cs = String::from_utf8_lossy(cat_body);
        if let Some(af_id) = parse_ref_after(&cs, "/AcroForm") {
            if let Some(af_body) = objs.get(&af_id) {
                updates.insert(af_id, inject_dict_entry(af_body, "/NeedAppearances", "true"));
            }
        }
    }

    Ok(finalize_pdf_updates(bytes, &objs, &updates, root_id, None, max_id + 1))
}

/// Reads top-level ISO 32000 `/Outlines` PDF bookmarks into `(title, 1-indexed page)` entries.
pub fn read_pdf_outlines(bytes: &[u8]) -> Result<Vec<PdfOutlineEntry>, String> {
    let objs = parse_indirect_objects(bytes)?;
    let root_id = find_catalog_id(&objs).ok_or_else(|| "Missing /Catalog object.".to_string())?;
    let page_ids = find_page_object_ids(&objs);
    let page_to_num: HashMap<usize, usize> = page_ids
        .iter()
        .enumerate()
        .map(|(i, &id)| (id, i + 1))
        .collect();

    let Some(cat_body) = objs.get(&root_id) else {
        return Ok(Vec::new());
    };
    let cat_s = String::from_utf8_lossy(cat_body);
    let Some(outlines_id) = parse_ref_after(&cat_s, "/Outlines") else {
        return Ok(Vec::new());
    };
    let Some(outlines_body) = objs.get(&outlines_id) else {
        return Ok(Vec::new());
    };
    let mut cur = parse_ref_after(&String::from_utf8_lossy(outlines_body), "/First");
    let mut visited = BTreeSet::new();
    let mut entries = Vec::new();
    while let Some(item_id) = cur {
        if !visited.insert(item_id) {
            break;
        }
        let Some(ibody) = objs.get(&item_id) else { break };
        let is = String::from_utf8_lossy(ibody);
        let title = extract_pdf_info_field(ibody, "/Title");
        let mut page_num = 1usize;
        if let Some(dpos) = is.find("/Dest").or_else(|| is.find("/D ")) {
            let slice: String = is[dpos..].chars().take(96).collect();
            let toks: Vec<&str> = slice
                .split(|c: char| c.is_whitespace() || matches!(c, '[' | ']' | '<' | '>'))
                .filter(|t| !t.is_empty())
                .collect();
            for w in toks.windows(3) {
                if w[1] == "0" && w[2] == "R" {
                    if let Ok(pid) = w[0].parse::<usize>() {
                        if let Some(&p) = page_to_num.get(&pid) {
                            page_num = p;
                            break;
                        }
                    }
                }
            }
        }
        if !title.is_empty() {
            entries.push(PdfOutlineEntry { title, page: page_num });
        }
        cur = parse_ref_after(&is, "/Next");
    }
    Ok(entries)
}

/// Embeds structured bookmarks as a spec-compliant ISO 32000 §12.3.3 `/Outlines` TOC tree inside the PDF.
pub fn embed_pdf_outlines(bytes: &[u8], entries: &[PdfOutlineEntry]) -> Result<Vec<u8>, String> {
    if entries.is_empty() {
        return Err("Provide at least one bookmark entry to embed into /Outlines.".into());
    }
    let objs = parse_indirect_objects(bytes)?;
    let root_id = find_catalog_id(&objs).ok_or_else(|| "Missing /Catalog object.".to_string())?;
    let page_ids = find_page_object_ids(&objs);
    if page_ids.is_empty() {
        return Err("No /Page objects found in PDF.".into());
    }
    let mut next_id = objs.keys().copied().max().unwrap_or(1) + 1;
    let outlines_root_id = next_id;
    next_id += 1;

    let item_ids: Vec<usize> = (0..entries.len())
        .map(|_| {
            let id = next_id;
            next_id += 1;
            id
        })
        .collect();

    let mut updates: BTreeMap<usize, Vec<u8>> = BTreeMap::new();
    for (idx, entry) in entries.iter().enumerate() {
        let item_id = item_ids[idx];
        let page_idx = entry.page.saturating_sub(1).min(page_ids.len() - 1);
        let page_ref = page_ids[page_idx];
        let prev_part = if idx > 0 {
            format!(" /Prev {} 0 R", item_ids[idx - 1])
        } else {
            String::new()
        };
        let next_part = if idx + 1 < entries.len() {
            format!(" /Next {} 0 R", item_ids[idx + 1])
        } else {
            String::new()
        };
        let body = format!(
            "<< /Title ({}) /Parent {} 0 R{}{} /Dest [ {} 0 R /Fit ] >>",
            pdf_escape_literal(&entry.title),
            outlines_root_id,
            prev_part,
            next_part,
            page_ref
        );
        updates.insert(item_id, body.into_bytes());
    }

    updates.insert(
        outlines_root_id,
        format!(
            "<< /Type /Outlines /First {} 0 R /Last {} 0 R /Count {} >>",
            item_ids[0],
            item_ids[item_ids.len() - 1],
            entries.len()
        )
        .into_bytes(),
    );

    let cat_body = objs.get(&root_id).ok_or_else(|| "Catalog missing.".to_string())?;
    let mut next_cat = inject_dict_entry(cat_body, "/Outlines", &format!("{outlines_root_id} 0 R"));
    next_cat = inject_dict_entry(&next_cat, "/PageMode", "/UseOutlines");
    updates.insert(root_id, next_cat);

    Ok(finalize_pdf_updates(bytes, &objs, &updates, root_id, None, next_id))
}

fn collect_referenced_object_ids(body: &[u8]) -> Vec<usize> {
    let head_len = find_subslice(body, b"stream").unwrap_or(body.len());
    let head = String::from_utf8_lossy(&body[..head_len]);
    let toks: Vec<&str> = head
        .split(|c: char| c.is_whitespace() || matches!(c, '<' | '>' | '[' | ']' | '(' | ')'))
        .filter(|t| !t.is_empty())
        .collect();
    let mut refs = Vec::new();
    for w in toks.windows(3) {
        if w[1] == "0" && w[2] == "R" {
            if let Ok(id) = w[0].parse::<usize>() {
                refs.push(id);
            }
        }
    }
    refs
}

/// Optimizes & compresses a PDF locally: garbage-collects unreachable objects, Flate-compresses
/// uncompressed streams with `Compression::best()`, strips optional metadata, and compacts object IDs.
pub fn optimize_pdf(bytes: &[u8], strip_metadata: bool) -> Result<(Vec<u8>, PdfOptimizeSummary), String> {
    let original_bytes = bytes.len();
    let objs = parse_indirect_objects(bytes)?;
    let root_id = find_catalog_id(&objs).ok_or_else(|| "Missing /Catalog object.".to_string())?;

    let tail_str = String::from_utf8_lossy(&bytes[bytes.len().saturating_sub(4096)..]);
    let info_id = if strip_metadata {
        None
    } else {
        tail_str
            .rfind("/Info")
            .and_then(|pos| parse_ref_after(&tail_str[pos..], "/Info"))
    };

    // BFS reachability from Catalog (+ optional Info)
    let mut reachable: BTreeSet<usize> = BTreeSet::new();
    let mut queue: VecDeque<usize> = VecDeque::new();
    queue.push_back(root_id);
    if let Some(iid) = info_id {
        queue.push_back(iid);
    }
    while let Some(id) = queue.pop_front() {
        if !reachable.insert(id) {
            continue;
        }
        if let Some(body) = objs.get(&id) {
            for child in collect_referenced_object_ids(body) {
                if objs.contains_key(&child) && !reachable.contains(&child) {
                    queue.push_back(child);
                }
            }
        }
    }

    let removed_objects = objs.len().saturating_sub(reachable.len());
    let mut out_objs: BTreeMap<usize, Vec<u8>> = BTreeMap::new();
    let mut compressed_streams = 0usize;

    for &id in &reachable {
        let Some(body) = objs.get(&id) else { continue };
        let head_str = String::from_utf8_lossy(&body[..body.len().min(300)]);
        if head_str.contains("/ObjStm") || head_str.contains("/XRef") {
            continue;
        }
        // Compress uncompressed streams (> 128 bytes) using best FlateDecode
        if let Some(kw_pos) = find_subslice(body, b"stream") {
            let is_end = kw_pos >= 3 && &body[kw_pos - 3..kw_pos] == b"end";
            if !is_end {
                let dict_part = &body[..kw_pos];
                let dict_str = String::from_utf8_lossy(dict_part);
                if !dict_str.contains("/Filter") {
                    if let Some(payload) = extract_stream_payload(body) {
                        if payload.len() > 128 {
                            let mut enc = ZlibEncoder::new(Vec::new(), Compression::best());
                            if enc.write_all(payload).is_ok() {
                                if let Ok(comp) = enc.finish() {
                                    if comp.len() + 24 < payload.len() {
                                        let d1 = inject_dict_entry(dict_part, "/Filter", "/FlateDecode");
                                        let d2 = inject_dict_entry(&d1, "/Length", &comp.len().to_string());
                                        let mut rebuilt = d2;
                                        rebuilt.extend_from_slice(b"\nstream\n");
                                        rebuilt.extend_from_slice(&comp);
                                        rebuilt.extend_from_slice(b"\nendstream");
                                        out_objs.insert(id, rebuilt);
                                        compressed_streams += 1;
                                        continue;
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        out_objs.insert(id, body.clone());
    }

    let out_bytes = serialize_pdf_objects(&out_objs, root_id, info_id.filter(|id| out_objs.contains_key(id)));
    let optimized_bytes = out_bytes.len();
    let saved_bytes = original_bytes as isize - optimized_bytes as isize;
    let saved_percent = if original_bytes > 0 {
        (saved_bytes as f64 / original_bytes as f64) * 100.0
    } else {
        0.0
    };
    Ok((
        out_bytes,
        PdfOptimizeSummary {
            original_bytes,
            optimized_bytes,
            saved_bytes,
            saved_percent,
            removed_objects,
            compressed_streams,
        },
    ))
}

fn is_standard_14_font(base_font: &str) -> bool {
    let clean = base_font.trim_start_matches('/');
    matches!(
        clean,
        "Courier"
            | "Courier-Bold"
            | "Courier-Oblique"
            | "Courier-BoldOblique"
            | "Helvetica"
            | "Helvetica-Bold"
            | "Helvetica-Oblique"
            | "Helvetica-BoldOblique"
            | "Times-Roman"
            | "Times-Bold"
            | "Times-Italic"
            | "Times-BoldItalic"
            | "Symbol"
            | "ZapfDingbats"
    )
}

/// Runs a deterministic Journal Submission PDF Preflight compliance audit (`ieee`, `nih`, `nature`, `blind`, `general`).
pub fn preflight_pdf(bytes: &[u8], profile: &str) -> Result<PdfPreflightReport, String> {
    let prof = profile.trim().to_lowercase();
    let objs = parse_indirect_objects(bytes)?;
    let page_ids = find_page_object_ids(&objs);
    let page_count = page_ids.len();
    let file_bytes = bytes.len();
    let mut checks: Vec<PreflightCheck> = Vec::new();

    // 1. Encryption check
    let encrypted = find_subslice(bytes, b"/Encrypt").is_some();
    checks.push(PreflightCheck {
        code: "ENCRYPT".into(),
        title: "No PDF Encryption / Password Lock".into(),
        severity: if encrypted { PreflightSeverity::Fail } else { PreflightSeverity::Pass },
        detail: if encrypted {
            "PDF contains /Encrypt dictionary — rejected by IEEE PDF eXpress, NIH eRA Commons, arXiv & journal portals.".into()
        } else {
            "Unencrypted PDF (portal-compatible).".into()
        },
    });

    // 2. Active scripts / auto-actions
    let mut active_hits = Vec::new();
    for body in objs.values() {
        let head = String::from_utf8_lossy(&body[..body.len().min(512)]);
        for kw in ["/JavaScript", "/JS ", "/Launch", "/OpenAction", "/AA "] {
            if head.contains(kw) && !active_hits.contains(&kw) {
                active_hits.push(kw);
            }
        }
    }
    checks.push(PreflightCheck {
        code: "ACTIVE_CONTENT".into(),
        title: "No Embedded JavaScript / Launch / OpenAction".into(),
        severity: if active_hits.is_empty() {
            PreflightSeverity::Pass
        } else {
            PreflightSeverity::Fail
        },
        detail: if active_hits.is_empty() {
            "Zero active scripts or auto-actions detected.".into()
        } else {
            format!("Found disallowed active triggers: {}", active_hits.join(", "))
        },
    });

    // 3. Font embedding check (non-Standard-14 fonts must embed /FontFile[2|3])
    let mut unembedded_fonts = Vec::new();
    let mut font_total = 0usize;
    for body in objs.values() {
        let s = String::from_utf8_lossy(&body[..body.len().min(800)]);
        if !s.contains("/Type /Font") && !s.contains("/Type/Font") {
            continue;
        }
        if s.contains("/FontDescriptor") && !s.contains("/Subtype") {
            continue;
        }
        font_total += 1;
        let base_font = s
            .find("/BaseFont")
            .map(|p| {
                s[p + 9..]
                    .trim_start()
                    .split(|c: char| c.is_whitespace() || matches!(c, '/' | '>' | '<' | '[' | ']'))
                    .nth(1)
                    .unwrap_or("")
                    .to_string()
            })
            .unwrap_or_default();
        if base_font.is_empty() || is_standard_14_font(&base_font) {
            continue;
        }
        let has_embed = if let Some(fd_id) = parse_ref_after(&s, "/FontDescriptor") {
            objs.get(&fd_id)
                .map(|fd| {
                    let fds = String::from_utf8_lossy(fd);
                    fds.contains("/FontFile")
                })
                .unwrap_or(false)
        } else {
            s.contains("/FontFile") || s.contains("/DescendantFonts")
        };
        if !has_embed {
            unembedded_fonts.push(base_font);
        }
    }
    checks.push(PreflightCheck {
        code: "FONTS_EMBEDDED".into(),
        title: "Font Embedding Compliance".into(),
        severity: if unembedded_fonts.is_empty() {
            PreflightSeverity::Pass
        } else if prof == "ieee" {
            PreflightSeverity::Fail
        } else {
            PreflightSeverity::Warn
        },
        detail: if unembedded_fonts.is_empty() {
            format!("All {} font object(s) are Standard-14 or properly embedded.", font_total)
        } else {
            format!("Non-embedded custom font(s): {}", unembedded_fonts.join(", "))
        },
    });

    // 4. Interactive AcroForm fields check
    let form_fields = inspect_acroform_fields(bytes).unwrap_or_default();
    let editable_forms = form_fields.iter().filter(|f| !f.read_only).count();
    checks.push(PreflightCheck {
        code: "ACROFORM_FLATTENED".into(),
        title: "Interactive Form Fields Flattened".into(),
        severity: if editable_forms == 0 {
            PreflightSeverity::Pass
        } else if prof == "nih" || prof == "ieee" {
            PreflightSeverity::Fail
        } else {
            PreflightSeverity::Warn
        },
        detail: if editable_forms == 0 {
            "No unflattened editable AcroForm fields.".into()
        } else {
            format!("{editable_forms} editable AcroForm field(s) should be flattened before submission.")
        },
    });

    // 5. Page geometry consistency
    let mut dims = BTreeSet::new();
    for &pid in &page_ids {
        if let Some(body) = objs.get(&pid) {
            let mb = parse_mediabox(body);
            dims.insert((mb.width.round() as i32, mb.height.round() as i32));
        }
    }
    checks.push(PreflightCheck {
        code: "PAGE_GEOMETRY".into(),
        title: "Consistent Page Geometry".into(),
        severity: if dims.len() <= 1 {
            PreflightSeverity::Pass
        } else {
            PreflightSeverity::Warn
        },
        detail: if dims.len() <= 1 {
            let (w, h) = dims.iter().next().copied().unwrap_or((612, 792));
            format!("{page_count} page(s), uniform {w}×{h} pt.")
        } else {
            format!("Detected {} distinct page sizes across {} pages.", dims.len(), page_count)
        },
    });

    // 6. File size & page budget
    let max_mb: usize = match prof.as_str() {
        "nih" => 10,
        "nature" => 30,
        "ieee" => 40,
        _ => 25,
    };
    let size_ok = file_bytes <= max_mb * 1024 * 1024;
    checks.push(PreflightCheck {
        code: "FILE_SIZE_BUDGET".into(),
        title: format!("Portal File-Size Cap (≤ {max_mb} MB)"),
        severity: if size_ok { PreflightSeverity::Pass } else { PreflightSeverity::Fail },
        detail: format!("{:.2} MB ({} bytes).", file_bytes as f64 / (1024.0 * 1024.0), file_bytes),
    });

    // 7. Forensic double-blind & statcheck audit
    if let Ok(audit) = audit_pdf_bytes(bytes, &[]) {
        let blind_total = audit.blind_leaks.len() + audit.metadata_leaks.len();
        checks.push(PreflightCheck {
            code: "DOUBLE_BLIND".into(),
            title: "Double-Blind Metadata & Identity Hygiene".into(),
            severity: if blind_total == 0 {
                PreflightSeverity::Pass
            } else if prof == "blind" {
                PreflightSeverity::Fail
            } else {
                PreflightSeverity::Warn
            },
            detail: if blind_total == 0 {
                "0 author metadata or text identity leaks detected.".into()
            } else {
                format!("{} text leak(s) + {} binary metadata leak(s).", audit.blind_leaks.len(), audit.metadata_leaks.len())
            },
        });
        checks.push(PreflightCheck {
            code: "STATCHECK".into(),
            title: "In-PDF Statistical Reporting (statcheck)".into(),
            severity: if audit.decision_errors == 0 {
                PreflightSeverity::Pass
            } else if prof == "nature" || prof == "blind" {
                PreflightSeverity::Fail
            } else {
                PreflightSeverity::Warn
            },
            detail: format!(
                "{} inline test(s) checked, {} gross decision error(s).",
                audit.statcheck_findings.len(),
                audit.decision_errors
            ),
        });
    }

    let fail_count = checks.iter().filter(|c| c.severity == PreflightSeverity::Fail).count();
    let warn_count = checks.iter().filter(|c| c.severity == PreflightSeverity::Warn).count();
    Ok(PdfPreflightReport {
        profile: if prof.is_empty() { "general".into() } else { prof },
        passed: fail_count == 0,
        fail_count,
        warn_count,
        page_count,
        file_bytes,
        checks,
    })
}

// ---------------------------------------------------------------------------
// 8. PDF Ligature & De-Hyphenation Normalizer, Auto-Detect Section Headings
//    (/Outlines TOC Builder) & Camera-Ready Multi-Page Scientific Report PDF
// ---------------------------------------------------------------------------

/// Normalizes extracted PDF text by expanding Unicode ligatures (ﬁ, ﬂ, ﬀ, ﬃ, ﬄ),
/// stripping soft hyphens, and rejoining line-break hyphenated words (`algo-\nrithm` -> `algorithm`).
pub fn normalize_pdf_text(raw: &str) -> String {
    let mut s = raw
        .replace('\u{FB00}', "ff")
        .replace('\u{FB01}', "fi")
        .replace('\u{FB02}', "fl")
        .replace('\u{FB03}', "ffi")
        .replace('\u{FB04}', "ffl")
        .replace('\u{FB05}', "ft")
        .replace('\u{FB06}', "st")
        .replace('\u{00AD}', "")
        .replace('\u{00A0}', " ")
        .replace("\r\n", "\n")
        .replace('\r', "\n");

    // Rejoin hyphenated word breaks across newlines (`word-\nnext` -> `wordnext`)
    let bytes = s.as_bytes();
    let mut out = String::with_capacity(s.len());
    let chars: Vec<char> = s.chars().collect();
    let mut i = 0usize;
    while i < chars.len() {
        if chars[i] == '-'
            && i >= 2
            && chars[i - 1].is_ascii_alphabetic()
            && chars[i - 2].is_ascii_alphabetic()
            && i + 1 < chars.len()
            && chars[i + 1] == '\n'
        {
            let mut j = i + 2;
            while j < chars.len() && (chars[j] == ' ' || chars[j] == '\t') {
                j += 1;
            }
            if j + 1 < chars.len()
                && chars[j].is_ascii_lowercase()
                && chars[j + 1].is_ascii_lowercase()
            {
                i = j;
                continue;
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    let _ = bytes;
    s = out;
    s
}

const CANONICAL_SECTION_HEADINGS: &[&str] = &[
    "abstract",
    "introduction",
    "background",
    "related work",
    "literature review",
    "methods",
    "methodology",
    "materials and methods",
    "experimental setup",
    "experiments",
    "results",
    "results and discussion",
    "discussion",
    "limitations",
    "conclusion",
    "conclusions",
    "ethics statement",
    "broader impact",
    "acknowledgments",
    "acknowledgements",
    "funding",
    "data availability",
    "code availability",
    "references",
    "bibliography",
    "appendix",
    "supplementary material",
];

fn is_probable_numbered_heading(line: &str) -> bool {
    let trimmed = line.trim();
    if trimmed.len() < 5 || trimmed.len() > 78 {
        return false;
    }
    if trimmed.ends_with('.') || trimmed.ends_with(',') || trimmed.ends_with(';') {
        return false;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("fig.")
        || lower.starts_with("figure ")
        || lower.starts_with("table ")
        || lower.starts_with("tbl.")
        || lower.starts_with("eq.")
        || lower.starts_with("equation ")
    {
        return false;
    }
    let mut parts = trimmed.splitn(2, char::is_whitespace);
    let prefix = parts.next().unwrap_or("");
    let rest = parts.next().unwrap_or("").trim();
    if rest.len() < 3 || rest.len() > 70 {
        return false;
    }
    let first_rest = rest.chars().next().unwrap_or('a');
    if !first_rest.is_ascii_uppercase() {
        return false;
    }
    let word_count = rest.split_whitespace().count();
    if word_count > 10 {
        return false;
    }
    let p_clean = prefix.trim_end_matches('.');
    if p_clean.is_empty() || p_clean.len() > 8 {
        return false;
    }
    // Accept `1`, `1.2`, `2.1.3`, `I`, `II`, `III`, `IV`, `A`, `A.1`
    let numeric_section = p_clean
        .split('.')
        .all(|seg| !seg.is_empty() && seg.len() <= 2 && seg.chars().all(|c| c.is_ascii_digit()));
    let roman_section = matches!(
        p_clean,
        "I" | "II" | "III" | "IV" | "V" | "VI" | "VII" | "VIII" | "IX" | "X"
    );
    let appendix_section = p_clean.len() == 3
        && p_clean.as_bytes()[0].is_ascii_uppercase()
        && p_clean.as_bytes()[1] == b'.'
        && p_clean.as_bytes()[2].is_ascii_digit();

    numeric_section || roman_section || appendix_section
}

/// Automatically detects canonical & numbered scholarly headings across extracted PDF pages
/// (`(1-indexed page, text)`) to generate clickable PDF `/Outlines` entries.
pub fn auto_detect_pdf_headings(pages: &[(usize, String)]) -> Vec<PdfOutlineEntry> {
    let mut entries: Vec<PdfOutlineEntry> = Vec::new();
    let mut seen: BTreeSet<String> = BTreeSet::new();

    for (page_num, raw_text) in pages {
        let norm = normalize_pdf_text(raw_text);
        for raw_line in norm.lines() {
            let line = raw_line.trim();
            if line.len() < 4 || line.len() > 78 {
                continue;
            }
            let lower = line.to_ascii_lowercase();
            let stripped = lower.trim_end_matches(':').trim();
            let matched = CANONICAL_SECTION_HEADINGS.contains(&stripped)
                || is_probable_numbered_heading(line);
            if matched {
                let key = stripped.to_string();
                if seen.insert(key) {
                    entries.push(PdfOutlineEntry {
                        title: line.trim_end_matches(':').to_string(),
                        page: *page_num,
                    });
                    if entries.len() >= 48 {
                        return entries;
                    }
                }
            }
        }
    }
    entries
}

/// Extracts text, auto-detects scholarly section headings, and embeds them into PDF `/Outlines`.
pub fn auto_toc_pdf(bytes: &[u8]) -> Result<(Vec<u8>, Vec<PdfOutlineEntry>), String> {
    let pages = extract_pdf_pages_text(bytes)?;
    let headings = auto_detect_pdf_headings(&pages);
    if headings.is_empty() {
        return Err("No scholarly section headings detected in PDF text.".into());
    }
    let out = embed_pdf_outlines(bytes, &headings)?;
    Ok((out, headings))
}

fn sanitize_report_ascii(s: &str) -> String {
    normalize_pdf_text(s)
        .replace(['\u{201C}', '\u{201D}'], "\"")
        .replace(['\u{2018}', '\u{2019}'], "'")
        .replace(['\u{2014}', '\u{2013}'], "-")
        .replace('\u{2026}', "...")
        .replace('\u{00B1}', "+/-")
        .replace('\u{2264}', "<=")
        .replace('\u{2265}', ">=")
        .replace('\u{00D7}', "x")
        .replace('\u{03BC}', "u")
        .chars()
        .map(|c| {
            if c == '\n' || c == '\t' || (c as u32 >= 0x20 && c as u32 <= 0x7E) {
                c
            } else {
                '?'
            }
        })
        .collect()
}

fn wrap_report_lines(text: &str, max_chars: usize) -> Vec<String> {
    let mut out = Vec::new();
    for para in sanitize_report_ascii(text).lines() {
        let p = para.trim();
        if p.is_empty() {
            out.push(String::new());
            continue;
        }
        let mut cur = String::new();
        for word in p.split_whitespace() {
            if cur.is_empty() {
                cur.push_str(word);
            } else if cur.len() + 1 + word.len() <= max_chars {
                cur.push(' ');
                cur.push_str(word);
            } else {
                out.push(cur);
                cur = word.to_string();
            }
        }
        if !cur.is_empty() {
            out.push(cur);
        }
    }
    out
}

/// Renders a clean, multi-page, publication-grade standalone `%PDF-1.4` report (US Letter 612x792)
/// for SHA-256 Witnessed ELN entries, Point-by-Point Referee Rebuttal Letters, or Audit Reports.
pub fn render_formatted_report_pdf(
    title: &str,
    subtitle: &str,
    footer: &str,
    sections: &[(String, String)],
) -> Vec<u8> {
    // Line representation: (is_heading, is_title, text)
    enum LineKind {
        Title,
        Subtitle,
        Rule,
        Heading,
        Body,
        Spacer,
    }
    let mut flow: Vec<(LineKind, String)> = Vec::new();
    for l in wrap_report_lines(title, 54) {
        if !l.is_empty() {
            flow.push((LineKind::Title, l));
        }
    }
    if !subtitle.trim().is_empty() {
        for l in wrap_report_lines(subtitle, 78) {
            if !l.is_empty() {
                flow.push((LineKind::Subtitle, l));
            }
        }
    }
    flow.push((LineKind::Rule, String::new()));

    for (heading, body) in sections {
        if !heading.trim().is_empty() {
            flow.push((LineKind::Spacer, String::new()));
            for hl in wrap_report_lines(heading, 68) {
                if !hl.is_empty() {
                    flow.push((LineKind::Heading, hl));
                }
            }
        }
        for bl in wrap_report_lines(body, 84) {
            if bl.is_empty() {
                flow.push((LineKind::Spacer, String::new()));
            } else {
                flow.push((LineKind::Body, bl));
            }
        }
    }

    // Paginate cleanly across US Letter pages (top=736, bottom=68)
    let mut pages_ops: Vec<String> = Vec::new();
    let mut cur_ops = String::new();
    let mut y = 736.0f64;

    for (kind, text) in &flow {
        let needed = match kind {
            LineKind::Title => 22.0,
            LineKind::Subtitle => 14.0,
            LineKind::Rule => 14.0,
            LineKind::Heading => 18.0,
            LineKind::Body => 13.5,
            LineKind::Spacer => 8.0,
        };
        if y - needed < 68.0 {
            pages_ops.push(cur_ops);
            cur_ops = String::new();
            y = 736.0;
        }
        match kind {
            LineKind::Title => {
                cur_ops.push_str(&format!(
                    "BT /F2 16 Tf 0.08 0.09 0.11 rg 54 {:.1} Td ({}) Tj ET\n",
                    y,
                    pdf_escape_literal(text)
                ));
            }
            LineKind::Subtitle => {
                cur_ops.push_str(&format!(
                    "BT /F1 9.5 Tf 0.38 0.40 0.44 rg 54 {:.1} Td ({}) Tj ET\n",
                    y,
                    pdf_escape_literal(text)
                ));
            }
            LineKind::Rule => {
                cur_ops.push_str(&format!(
                    "q 0.78 0.80 0.84 RG 0.8 w 54 {:.1} m 558 {:.1} l S Q\n",
                    y + 4.0,
                    y + 4.0
                ));
            }
            LineKind::Heading => {
                cur_ops.push_str(&format!(
                    "BT /F2 11.5 Tf 0.07 0.16 0.32 rg 54 {:.1} Td ({}) Tj ET\n",
                    y,
                    pdf_escape_literal(text)
                ));
            }
            LineKind::Body => {
                cur_ops.push_str(&format!(
                    "BT /F1 10 Tf 0.12 0.13 0.15 rg 54 {:.1} Td ({}) Tj ET\n",
                    y,
                    pdf_escape_literal(text)
                ));
            }
            LineKind::Spacer => {}
        }
        y -= needed;
    }
    if !cur_ops.is_empty() || pages_ops.is_empty() {
        pages_ops.push(cur_ops);
    }

    let total_pages = pages_ops.len();
    let clean_footer = sanitize_report_ascii(footer);
    let mut objs: BTreeMap<usize, Vec<u8>> = BTreeMap::new();
    // 1: Catalog, 2: Pages, 3: Helvetica, 4: Helvetica-Bold, 5: Info
    objs.insert(1, b"<< /Type /Catalog /Pages 2 0 R >>".to_vec());
    objs.insert(3, b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_vec());
    objs.insert(4, b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>".to_vec());
    objs.insert(
        5,
        format!(
            "<< /Title ({}) /Producer (Scientifica Report Engine) >>",
            pdf_escape_literal(&sanitize_report_ascii(title))
        )
        .into_bytes(),
    );

    let mut page_ids = Vec::new();
    let mut next_id = 6usize;
    for (idx, mut body_ops) in pages_ops.into_iter().enumerate() {
        body_ops.push_str("q 0.82 0.84 0.87 RG 0.5 w 54 46 m 558 46 l S Q\n");
        let left_foot = if clean_footer.is_empty() {
            "Generated locally by Scientifica".to_string()
        } else {
            clean_footer.chars().take(78).collect()
        };
        body_ops.push_str(&format!(
            "BT /F1 8 Tf 0.42 0.44 0.48 rg 54 32 Td ({}) Tj ET\n",
            pdf_escape_literal(&left_foot)
        ));
        body_ops.push_str(&format!(
            "BT /F1 8 Tf 0.42 0.44 0.48 rg 496 32 Td (Page {} of {}) Tj ET\n",
            idx + 1,
            total_pages
        ));

        let pid = next_id;
        let sid = next_id + 1;
        next_id += 2;
        page_ids.push(pid);
        objs.insert(
            pid,
            format!(
                "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {sid} 0 R >>"
            )
            .into_bytes(),
        );
        objs.insert(
            sid,
            format!("<< /Length {} >>\nstream\n{}\nendstream", body_ops.len(), body_ops).into_bytes(),
        );
    }
    let kids: Vec<String> = page_ids.iter().map(|id| format!("{id} 0 R")).collect();
    objs.insert(
        2,
        format!("<< /Type /Pages /Kids [ {} ] /Count {} >>", kids.join(" "), page_ids.len()).into_bytes(),
    );
    serialize_pdf_objects(&objs, 1, Some(5))
}

// ---------------------------------------------------------------------------
// 8. In-PDF Bibliography Reference Extractor & Document Telemetry (v4.4)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ExtractedPdfReference {
    pub index: Option<usize>,
    pub first_author_surname: Option<String>,
    pub year: Option<u32>,
    pub title_guess: String,
    pub doi: Option<String>,
    pub arxiv: Option<String>,
    pub raw_text: String,
    pub page: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PdfDocumentStats {
    pub page_count: usize,
    pub word_count: usize,
    pub estimated_read_minutes: usize,
    pub heading_count: usize,
    pub figure_count: usize,
    pub table_count: usize,
    pub reference_count: usize,
    pub doi_count: usize,
    pub file_bytes: usize,
}

fn extract_doi_token(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut i = 0;
    while i + 8 < bytes.len() {
        if &bytes[i..i + 3] == b"10."
            && (i == 0 || !bytes[i - 1].is_ascii_alphanumeric())
            && bytes[i + 3].is_ascii_digit()
        {
            let start = i;
            let mut j = i + 3;
            let mut digits = 0usize;
            while j < bytes.len() && bytes[j].is_ascii_digit() {
                digits += 1;
                j += 1;
            }
            if (4..=9).contains(&digits) && j < bytes.len() && bytes[j] == b'/' {
                j += 1;
                while j < bytes.len()
                    && !bytes[j].is_ascii_whitespace()
                    && !matches!(bytes[j], b'"' | b'<' | b'>' | b']' | b'}')
                {
                    j += 1;
                }
                let raw = &text[start..j];
                let cleaned = raw.trim_end_matches(|c: char| matches!(c, '.' | ',' | ';' | ')' | ':'));
                if cleaned.len() > 8 && cleaned.contains('/') {
                    return Some(cleaned.to_string());
                }
            }
        }
        i += 1;
    }
    None
}

fn extract_arxiv_token(text: &str) -> Option<String> {
    let lower = text.to_ascii_lowercase();
    let pos = lower.find("arxiv:")?;
    let rest = text[pos + 6..].trim_start();
    let tok: String = rest
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == '.' || *c == 'v' || *c == 'V')
        .collect();
    if tok.len() >= 9 && tok.as_bytes()[4] == b'.' {
        Some(tok)
    } else {
        None
    }
}

fn extract_year_token(text: &str) -> Option<u32> {
    let bytes = text.as_bytes();
    for i in 0..bytes.len().saturating_sub(3) {
        if (i == 0 || !bytes[i - 1].is_ascii_digit())
            && (i + 4 == bytes.len() || !bytes[i + 4].is_ascii_digit())
            && (&bytes[i..i + 2] == b"19" || &bytes[i..i + 2] == b"20")
            && bytes[i + 2].is_ascii_digit()
            && bytes[i + 3].is_ascii_digit()
        {
            if let Ok(y) = text[i..i + 4].parse::<u32>() {
                if (1900..=2099).contains(&y) {
                    return Some(y);
                }
            }
        }
    }
    None
}

fn is_likely_author_segment_rust(seg: &str) -> bool {
    let s = seg.trim();
    if s.len() < 4 || s.len() > 320 || s.chars().any(|c| matches!(c, ':' | '?' | '!' | '(' | ')' | '[' | ']' | '/') || c.is_ascii_digit()) {
        return false;
    }
    let words: Vec<&str> = s.split_whitespace().collect();
    if words.len() < 2 {
        return false;
    }
    const STOP: &[&str] = &[
        "neural", "machine", "translation", "attention", "sequence", "deep", "learning",
        "networks", "network", "model", "models", "modeling", "language", "representations",
        "training", "using", "with", "for", "from", "generating", "structured", "effective",
        "approaches", "simple", "fast", "factorization", "tricks", "layer", "batch",
        "normalization", "convolutional", "recurrent", "memory", "speech", "recognition",
        "proceedings", "conference", "journal", "workshop", "arxiv", "preprint", "finding",
    ];
    for w in &words {
        let low = w.trim_end_matches(|c: char| matches!(c, '.' | ',' | ';')).to_ascii_lowercase();
        if STOP.contains(&low.as_str()) {
            return false;
        }
        let is_conn = matches!(
            low.as_str(),
            "and" | "&" | "et" | "al" | "van" | "von" | "den" | "der" | "de" | "del" | "dos" | "das" | "da" | "di" | "la" | "le"
        );
        let starts_upper = w.chars().next().map(|c| c.is_uppercase()).unwrap_or(false);
        if !is_conn && !starts_upper {
            return false;
        }
    }
    s.contains(',') || s.contains(" and ") || s.contains('&') || words.len() <= 3
}

fn line_ends_with_citation_year(line: &str) -> bool {
    let trimmed = line.trim();
    if trimmed.len() < 5 {
        return false;
    }
    let stripped = trimmed.trim_end_matches('.');
    let without_suffix = stripped.strip_suffix(|c: char| c.is_ascii_lowercase()).unwrap_or(stripped);
    let last4: String = without_suffix.chars().rev().take(4).collect::<String>().chars().rev().collect();
    if last4.len() == 4 && last4.chars().all(|c| c.is_ascii_digit()) {
        if let Ok(y) = last4.parse::<u32>() {
            return (1800..=2099).contains(&y);
        }
    }
    false
}

fn guess_ref_title(raw: &str) -> String {
    if let Some(q1) = raw.find('"') {
        if let Some(q2) = raw[q1 + 1..].find('"') {
            let cand = raw[q1 + 1..q1 + 1 + q2].trim().trim_end_matches('.');
            if cand.len() >= 10 {
                return cand.to_string();
            }
        }
    }
    if let Some(pos) = raw.find("). ") {
        let after = raw[pos + 3..].trim();
        let seg = after.split(". ").next().unwrap_or(after).trim().trim_end_matches('.');
        if seg.len() >= 10 && !seg.to_ascii_lowercase().starts_with("doi") {
            return seg.chars().take(160).collect();
        }
    }
    let parts: Vec<&str> = raw
        .split(". ")
        .map(str::trim)
        .filter(|s| {
            let low = s.to_ascii_lowercase();
            s.len() >= 8 && !low.starts_with("doi") && !low.starts_with("arxiv") && !low.starts_with("http") && !low.starts_with("10.")
        })
        .collect();
    if let Some(best) = parts.iter().find(|s| !is_likely_author_segment_rust(s)) {
        return best.trim_end_matches('.').chars().take(160).collect();
    }
    if let Some(second) = parts.get(1) {
        return second.trim_end_matches('.').chars().take(160).collect();
    }
    if let Some(first) = parts.first() {
        return first.trim_end_matches('.').chars().take(160).collect();
    }
    raw.chars().take(120).collect()
}

fn first_surname(raw: &str) -> Option<String> {
    let first_clause = raw.split(". ").next().unwrap_or(raw);
    let before_comma = first_clause.split(',').next().unwrap_or(first_clause).trim();
    let words: Vec<&str> = before_comma.split_whitespace().collect();
    let candidate = if first_clause.contains(',') && words.len() == 1 {
        words[0]
    } else if !words.is_empty() {
        words[words.len() - 1]
    } else {
        return None;
    };
    let clean: String = candidate
        .chars()
        .filter(|c| c.is_alphabetic() || *c == '-' || *c == '\'')
        .collect();
    if clean.len() >= 2 && clean.len() <= 28 && !clean.eq_ignore_ascii_case("al") {
        Some(clean)
    } else {
        None
    }
}

/// Deterministically parses structured bibliography entries (`[1] ...`, `1. ...`, or unnumbered ICML/ACL/APA Author-Year)
/// from extracted PDF pages (`(1-indexed page, text)`), stripping repeating running headers and stopping at Appendices.
pub fn extract_pdf_references_from_pages(pages: &[(usize, String)]) -> Vec<ExtractedPdfReference> {
    if pages.is_empty() {
        return Vec::new();
    }
    let is_ref_hdr = |l: &str| {
        let t = l.trim().trim_end_matches(':').to_ascii_lowercase();
        let stripped = t.trim_start_matches(|c: char| c.is_ascii_digit() || c == '.' || c == ' ');
        matches!(stripped, "references" | "bibliography" | "works cited" | "literature cited")
    };
    let min_scan = if pages.len() > 3 { 1 } else { 0 };
    let mut ref_start_idx: Option<usize> = None;
    for (idx, (_, txt)) in pages.iter().enumerate().skip(min_scan) {
        let norm = normalize_pdf_text(txt);
        if norm.lines().any(is_ref_hdr) {
            ref_start_idx = Some(idx);
            break;
        }
    }
    if ref_start_idx.is_none() && normalize_pdf_text(&pages[0].1).lines().any(is_ref_hdr) {
        ref_start_idx = Some(0);
    }
    let Some(start_i) = ref_start_idx else {
        return Vec::new();
    };

    // Detect repeating running headers / footers across >= 2 pages
    let mut edge_counts: std::collections::BTreeMap<String, usize> = std::collections::BTreeMap::new();
    for (_, txt) in pages {
        let norm = normalize_pdf_text(txt);
        let lines: Vec<&str> = norm.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
        let mut uniq = BTreeSet::new();
        for l in lines.iter().take(2).chain(lines.iter().rev().take(2)) {
            let k = l.split_whitespace().collect::<Vec<_>>().join(" ").to_ascii_lowercase();
            if k.len() >= 4 && k.len() <= 120 && !is_ref_hdr(&k) {
                uniq.insert(k);
            }
        }
        for k in uniq {
            *edge_counts.entry(k).or_insert(0) += 1;
        }
    }
    let running_headers: BTreeSet<String> = edge_counts
        .into_iter()
        .filter(|(_, c)| *c >= 2)
        .map(|(k, _)| k)
        .collect();

    let mut refs: Vec<ExtractedPdfReference> = Vec::new();
    let mut seen: BTreeSet<String> = BTreeSet::new();
    let mut cur_idx: Option<usize> = None;
    let mut buf: Vec<String> = Vec::new();
    let mut buf_page = pages[start_i].0;
    let mut last_ended_year = false;
    let mut stopped_at_appendix = false;
    let mut bib_line_count: usize = 0;

    let mut flush = |cur_idx: &mut Option<usize>, buf: &mut Vec<String>, page_num: usize| {
        let joined = buf.join(" ");
        let raw: String = joined.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(520).collect();
        buf.clear();
        let idx_val = cur_idx.take();
        if raw.len() < 16 {
            return;
        }
        let year = extract_year_token(&raw);
        let surname = first_surname(&raw);
        let title_guess = guess_ref_title(&raw);
        let title_key: String = title_guess
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .take(28)
            .collect::<String>()
            .to_ascii_lowercase();
        let key = match idx_val {
            Some(n) => format!("n-{n}"),
            None => format!(
                "ay-{}-{}-{}",
                surname.as_deref().unwrap_or("ref").to_ascii_lowercase(),
                year.unwrap_or(refs.len() as u32),
                title_key
            ),
        };
        if !seen.insert(key) {
            return;
        }
        refs.push(ExtractedPdfReference {
            index: idx_val,
            first_author_surname: surname,
            year,
            title_guess,
            doi: extract_doi_token(&raw),
            arxiv: extract_arxiv_token(&raw),
            raw_text: raw,
            page: page_num,
        });
    };

    for (pi, (page_num, raw_text)) in pages.iter().enumerate().skip(start_i) {
        if stopped_at_appendix {
            break;
        }
        let norm = normalize_pdf_text(raw_text);
        let lines: Vec<&str> = norm.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
        let mut iter_start = 0usize;
        if pi == start_i {
            if let Some(pos) = lines.iter().position(|l| is_ref_hdr(l)) {
                iter_start = pos + 1;
            }
        }
        for &line in &lines[iter_start..] {
            if line.len() <= 3 && line.chars().all(|c| c.is_ascii_digit()) {
                continue;
            }
            let norm_line = line.split_whitespace().collect::<Vec<_>>().join(" ").to_ascii_lowercase();
            if running_headers.contains(&norm_line) {
                continue;
            }
            if bib_line_count >= 3
                && (norm_line.starts_with("appendix")
                    || norm_line.starts_with("supplementary material")
                    || norm_line.starts_with("supporting information"))
            {
                stopped_at_appendix = true;
                break;
            }
            bib_line_count += 1;
            if let Some(rest) = line.strip_prefix('[') {
                if let Some(close) = rest.find(']') {
                    let num_s = &rest[..close];
                    if !num_s.is_empty() && num_s.len() <= 3 && num_s.chars().all(|c| c.is_ascii_digit()) {
                        flush(&mut cur_idx, &mut buf, buf_page);
                        cur_idx = num_s.parse().ok();
                        buf_page = *page_num;
                        let after = rest[close + 1..].trim();
                        if !after.is_empty() {
                            buf.push(after.to_string());
                        }
                        last_ended_year = line_ends_with_citation_year(line);
                        continue;
                    }
                }
            }
            if let Some(dot) = line.find(". ") {
                let num_s = &line[..dot];
                if !num_s.is_empty() && num_s.len() <= 3 && num_s.chars().all(|c| c.is_ascii_digit()) {
                    flush(&mut cur_idx, &mut buf, buf_page);
                    cur_idx = num_s.parse().ok();
                    buf_page = *page_num;
                    buf.push(line[dot + 2..].trim().to_string());
                    last_ended_year = line_ends_with_citation_year(line);
                    continue;
                }
            }
            let looks_ay_start = line.contains(", ")
                && line.chars().next().map(|c| c.is_uppercase()).unwrap_or(false);
            let buf_has_year = extract_year_token(&buf.join(" ")).is_some();
            if cur_idx.is_none()
                && !buf.is_empty()
                && !norm_line.starts_with("url http")
                && (last_ended_year || (looks_ay_start && buf_has_year))
            {
                flush(&mut cur_idx, &mut buf, buf_page);
                buf_page = *page_num;
            }
            if buf.is_empty() {
                buf_page = *page_num;
            }
            buf.push(line.to_string());
            last_ended_year = line_ends_with_citation_year(line);
        }
    }
    flush(&mut cur_idx, &mut buf, buf_page);

    refs
}

/// Extracts structured bibliography references directly from PDF bytes.
pub fn extract_pdf_references(bytes: &[u8]) -> Result<Vec<ExtractedPdfReference>, String> {
    let pages = extract_pdf_pages_text(bytes)?;
    Ok(extract_pdf_references_from_pages(&pages))
}

/// Exports extracted PDF references as clean, importable BibTeX entries.
pub fn export_pdf_references_bibtex(refs: &[ExtractedPdfReference]) -> String {
    let mut out = String::new();
    for (i, r) in refs.iter().enumerate() {
        let base_author = r
            .first_author_surname
            .as_deref()
            .unwrap_or("ref")
            .to_ascii_lowercase();
        let yr = r.year.map(|y| y.to_string()).unwrap_or_else(|| "nd".into());
        let key = format!("{base_author}{yr}_{}", r.index.unwrap_or(i + 1));
        out.push_str(&format!("@misc{{{key},\n"));
        if let Some(a) = &r.first_author_surname {
            out.push_str(&format!("  author = {{{a}}},\n"));
        }
        out.push_str(&format!("  title = {{{}}},\n", r.title_guess.replace(['{', '}'], "")));
        if let Some(y) = r.year {
            out.push_str(&format!("  year = {{{y}}},\n"));
        }
        if let Some(d) = &r.doi {
            out.push_str(&format!("  doi = {{{d}}},\n"));
        }
        if let Some(ax) = &r.arxiv {
            out.push_str(&format!("  eprint = {{{ax}}},\n  archivePrefix = {{arXiv}},\n"));
        }
        out.push_str(&format!("  note = {{{}}}\n}}\n\n", r.raw_text.replace(['{', '}'], "")));
    }
    out
}

/// Computes offline document statistics (pages, words, reading time, headings, figures, tables, refs, DOIs).
pub fn compute_pdf_stats(bytes: &[u8]) -> Result<PdfDocumentStats, String> {
    let pages = extract_pdf_pages_text(bytes)?;
    let headings = auto_detect_pdf_headings(&pages);
    let refs = extract_pdf_references_from_pages(&pages);
    let mut words = 0usize;
    let mut figs: BTreeSet<String> = BTreeSet::new();
    let mut tables: BTreeSet<String> = BTreeSet::new();
    let mut dois: BTreeSet<String> = BTreeSet::new();
    for (_, raw) in &pages {
        let norm = normalize_pdf_text(raw);
        words += norm.split_whitespace().count();
        for line in norm.lines() {
            let t = line.trim();
            let lower = t.to_ascii_lowercase();
            if lower.starts_with("figure ") || lower.starts_with("fig. ") || lower.starts_with("fig ") {
                if let Some(tok) = t.split_whitespace().nth(1) {
                    let clean = tok.trim_end_matches(|c: char| !c.is_ascii_alphanumeric());
                    if !clean.is_empty() {
                        figs.insert(clean.to_string());
                    }
                }
            } else if lower.starts_with("table ") || lower.starts_with("tbl. ") {
                if let Some(tok) = t.split_whitespace().nth(1) {
                    let clean = tok.trim_end_matches(|c: char| !c.is_ascii_alphanumeric());
                    if !clean.is_empty() {
                        tables.insert(clean.to_string());
                    }
                }
            }
            if let Some(d) = extract_doi_token(t) {
                dois.insert(d);
            }
        }
    }
    Ok(PdfDocumentStats {
        page_count: pages.len(),
        word_count: words,
        estimated_read_minutes: words.div_ceil(220).max(1),
        heading_count: headings.len(),
        figure_count: figs.len(),
        table_count: tables.len(),
        reference_count: refs.len(),
        doi_count: dois.len(),
        file_bytes: bytes.len(),
    })
}

// ---------------------------------------------------------------------------
// Unit Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn canonical_geometry_round_trips_all_rotations_and_cropbox() {
        let pt = NormPoint { x: 0.22, y: 0.68 };
        let rect = NormRect { x: 0.1, y: 0.2, w: 0.35, h: 0.15 };
        for rot in [0, 90, 180, 270] {
            let sp = canonical_to_screen_point(pt, rot);
            let bp = screen_to_canonical_point(sp, rot);
            assert!((bp.x - pt.x).abs() < 1e-6);
            assert!((bp.y - pt.y).abs() < 1e-6);

            let sr = canonical_to_screen_rect(rect, rot);
            let br = screen_to_canonical_rect(sr, rot);
            assert!((br.x - rect.x).abs() < 1e-6);
            assert!((br.w - rect.w).abs() < 1e-6);
        }

        let cb = PdfBox { x: 50.0, y: 40.0, width: 500.0, height: 700.0 };
        let (ux, uy) = canonical_to_pdf_user_point(NormPoint { x: 0.1, y: 0.2 }, cb, 90);
        assert!((ux - 150.0).abs() < 1e-4);
        assert!((uy - 110.0).abs() < 1e-4);
        assert_eq!(parse_page_range("1-3, 5, 8-7", 10), vec![1, 2, 3, 5, 7, 8]);
        let d = compute_calibrated_distance(
            NormPoint { x: 0.1, y: 0.5 },
            NormPoint { x: 0.1 + 72.0 / 612.0, y: 0.5 },
            612.0,
            792.0,
            100.0 / 72.0,
        );
        assert!((d - 100.0).abs() < 1e-3);
    }

    #[test]
    fn table_extractor_and_revision_diff_match_web_parity() {
        let boxes = vec![
            RawTextGlyphBox { text: "Model".into(), x: 0.1, y: 0.2, w: 0.08, h: 0.015 },
            RawTextGlyphBox { text: "F1".into(), x: 0.35, y: 0.2, w: 0.05, h: 0.015 },
            RawTextGlyphBox { text: "A & B".into(), x: 0.1, y: 0.25, w: 0.08, h: 0.015 },
            RawTextGlyphBox { text: "92.4%".into(), x: 0.35, y: 0.25, w: 0.06, h: 0.015 },
        ];
        let tbl = extract_table_from_text_boxes(&boxes, NormRect { x: 0.0, y: 0.1, w: 0.8, h: 0.3 });
        assert_eq!(tbl.rows.len(), 2);
        assert!(tbl.csv.contains("A & B,92.4%"));
        assert!(tbl.latex.contains("A \\& B"));
        assert!(tbl.latex.contains("92.4\\%"));

        let diff = diff_page_text("Cohort n = 48 p = 0.042", "Cohort n = 64 p = 0.008", 1);
        assert!(diff.insertions > 0 && diff.deletions > 0);
        assert!(!diff.changed_numbers.is_empty());

        let img_a = [255u8, 255, 255, 255, 255, 255, 255, 255];
        let img_b = [255u8, 255, 255, 255, 0, 0, 0, 255];
        let mut out = [0u8; 8];
        let stats = compute_visual_pixel_diff(&img_a, &img_b, &mut out, 28);
        assert_eq!(stats.changed_pixels, 1);
        assert!((stats.change_percent - 50.0).abs() < 1e-4);
    }

    #[test]
    fn binary_pdf_pro_watermark_bates_crop_rotate_sanitize_burn_and_merge() {
        let pdf1 = create_minimal_pdf("Secret Study", "Dr. Jane Doe", &["Page 1 text", "Page 2 text"]);
        assert!(pdf1.starts_with(b"%PDF-1.4"));

        let blinded = strip_pdf_metadata_double_blind(&pdf1).unwrap();
        let blinded_str = String::from_utf8_lossy(&blinded);
        assert!(blinded_str.contains("/Author ()"));

        let wm = apply_watermark_pdf(&blinded, "CONFIDENTIAL", 45.0, 42.0, "all").unwrap();
        assert!(String::from_utf8_lossy(&wm).contains("CONFIDENTIAL"));

        let bates = apply_bates_and_footer_pdf(&wm, "STUDY-", 1, 4, "Page {page} of {total}", false, "all").unwrap();
        assert!(String::from_utf8_lossy(&bates).contains("STUDY-0001"));
        assert!(String::from_utf8_lossy(&bates).contains("STUDY-0002"));

        let cropped = crop_pdf_margins(&bates, 6.0, 6.0, 6.0, 6.0, "1").unwrap();
        assert!(String::from_utf8_lossy(&cropped).contains("/CropBox"));

        let rotated = rotate_pdf_pages(&cropped, "2", 90).unwrap();
        assert!(String::from_utf8_lossy(&rotated).contains("/Rotate 90"));

        let annots = vec![PdfProAnnotation {
            id: "a1".into(),
            kind: AnnotationKind::Redaction,
            page: 1,
            color: MarkupColor::Red,
            rects: vec![],
            rect: Some(NormRect { x: 0.1, y: 0.2, w: 0.3, h: 0.05 }),
            points: vec![],
            start: None,
            end: None,
            x: None,
            y: None,
            quote: String::new(),
            text: String::new(),
            label: "[REDACTED]".into(),
            author: "Reviewer 1".into(),
            status: "open".into(),
            stroke_width: 2.0,
            font_size: 10.0,
            created_at: "2026-12-30T00:00:00Z".into(),
        }];
        let burned = burn_annotations_pdf(&rotated, &annots).unwrap();
        assert!(String::from_utf8_lossy(&burned).contains("[REDACTED]"));

        let xfdf = export_annotations_xfdf(&annots, "paper.pdf");
        assert!(xfdf.contains("<xfdf xmlns=\"http://ns.adobe.com/xfdf/\""));
        let md = export_referee_summary_markdown("Test", "doe2026", &annots);
        assert!(md.contains("[REDACTED]"));

        let pdf2 = create_minimal_pdf("Supplement", "Author", &["SI Page 1"]);
        let merged = merge_pdfs(&[&pdf1, &pdf2]).unwrap();
        assert!(String::from_utf8_lossy(&merged).contains("/Count 3"));

        // Verify organize_pdf_pages (blank cover + reorder + rotate)
        let organized = organize_pdf_pages(
            &pdf1,
            &[
                PageRemapOp { source_page: 0, rotate_delta: 0 },
                PageRemapOp { source_page: 2, rotate_delta: 90 },
                PageRemapOp { source_page: 1, rotate_delta: 0 },
            ],
        )
        .unwrap();
        let org_objs = parse_indirect_objects(&organized).unwrap();
        assert_eq!(find_page_object_ids(&org_objs).len(), 3);

        // Verify bidirectional XFDF round-trip
        let round_tripped = import_annotations_xfdf(&xfdf);
        assert_eq!(round_tripped.len(), 1);
        assert_eq!(round_tripped[0].page, 1);
        assert_eq!(round_tripped[0].kind, AnnotationKind::Redaction);
        assert_eq!(round_tripped[0].label, "[REDACTED]");
    }

    #[test]
    fn handles_pdf15_compressed_objstm_indirect_resources_and_xref_stream_rewrite() {
        use flate2::write::ZlibEncoder;
        use flate2::Compression;
        use std::io::Write;

        // Build a synthetic PDF 1.5 with FlateDecode /ObjStm + indirect /Resources 5 0 R + /Type /XRef
        let obj2 = b"<< /Type /Pages /Kids [ 3 0 R ] /Count 1 >>";
        let obj3 = b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources 5 0 R /Contents 4 0 R >>";
        let obj5 = b"<< /Font << /F1 6 0 R >> >>";
        let header = format!("2 0 3 {} 5 {} ", obj2.len(), obj2.len() + obj3.len());
        let mut raw_stm = header.as_bytes().to_vec();
        raw_stm.extend_from_slice(obj2);
        raw_stm.extend_from_slice(obj3);
        raw_stm.extend_from_slice(obj5);

        let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
        enc.write_all(&raw_stm).unwrap();
        let compressed = enc.finish().unwrap();

        let mut pdf = Vec::new();
        pdf.extend_from_slice(b"%PDF-1.5\n");
        pdf.extend_from_slice(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
        pdf.extend_from_slice(b"4 0 obj\n<< /Length 2 >>\nstream\nqQ\nendstream\nendobj\n");
        pdf.extend_from_slice(b"6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n");
        pdf.extend_from_slice(
            format!(
                "7 0 obj\n<< /Type /ObjStm /N 3 /First {} /Filter /FlateDecode /Length {} >>\nstream\n",
                header.len(),
                compressed.len()
            )
            .as_bytes(),
        );
        pdf.extend_from_slice(&compressed);
        pdf.extend_from_slice(b"\nendstream\nendobj\n");
        let xref_off = pdf.len();
        pdf.extend_from_slice(b"8 0 obj\n<< /Type /XRef /Size 9 /Root 1 0 R /Length 0 >>\nstream\n\nendstream\nendobj\n");
        pdf.extend_from_slice(format!("startxref\n{xref_off}\n%%EOF\n").as_bytes());

        // Must unpack /ObjStm, resolve indirect /Resources 5 0 R, and emit clean standalone %PDF-1.4!
        let wm = apply_watermark_pdf(&pdf, "PDF15-OK", 45.0, 36.0, "all").unwrap();
        let s = String::from_utf8_lossy(&wm);
        assert!(wm.starts_with(b"%PDF-1.4"));
        assert!(s.contains("PDF15-OK"));
        assert!(s.contains("/FSciFont"));
        assert!(!s.contains("/Type /XRef"));
        assert!(s.contains("xref\n0 "));
    }

    #[test]
    fn extracts_flate_and_tounicode_pdf_text_splits_diffs_and_audits_binary_pdfs() {
        use flate2::write::ZlibEncoder;
        use flate2::Compression;
        use std::io::Write;

        // Build a PDF with a FlateDecode content stream + /ToUnicode CMap hex glyphs + /Author metadata + statcheck error
        let stream_src = b"BT /F1 12 Tf 72 720 Td (Cohort t(28) = 1.20, p = 0.012) Tj 0 -18 Td <00410042> Tj 0 -18 Td (Code at github.com/my-lab/secret) Tj ET";
        let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
        enc.write_all(stream_src).unwrap();
        let compressed = enc.finish().unwrap();

        let cmap_src = b"/CIDInit /ProcSet findresource begin\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n2 beginbfchar\n<0041> <0041>\n<0042> <0042>\nendbfchar\nendcmap\n";
        let mut objs: BTreeMap<usize, Vec<u8>> = BTreeMap::new();
        objs.insert(1, b"<< /Type /Catalog /Pages 2 0 R >>".to_vec());
        objs.insert(2, b"<< /Type /Pages /Kids [ 3 0 R ] /Count 1 >>".to_vec());
        objs.insert(3, b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>".to_vec());
        let mut s4 = format!("<< /Filter /FlateDecode /Length {} >>\nstream\n", compressed.len()).into_bytes();
        s4.extend_from_slice(&compressed);
        s4.extend_from_slice(b"\nendstream");
        objs.insert(4, s4);
        objs.insert(5, b"<< /Type /Font /Subtype /Type0 /BaseFont /Helvetica /ToUnicode 6 0 R >>".to_vec());
        let mut s6 = format!("<< /Length {} >>\nstream\n", cmap_src.len()).into_bytes();
        s6.extend_from_slice(cmap_src);
        s6.extend_from_slice(b"\nendstream");
        objs.insert(6, s6);
        objs.insert(7, b"<< /Title (Trial Draft) /Author (Dr. Jane Doe) >>".to_vec());
        let pdf_v1 = serialize_pdf_objects(&objs, 1, Some(7));

        let pages = extract_pdf_pages_text(&pdf_v1).unwrap();
        assert_eq!(pages.len(), 1);
        assert!(pages[0].1.contains("t(28) = 1.20, p = 0.012"));
        assert!(pages[0].1.contains("AB"));

        let meta = read_pdf_metadata(&pdf_v1).unwrap();
        assert_eq!(meta.title, "Trial Draft");
        assert_eq!(meta.author, "Dr. Jane Doe");

        let updated = update_pdf_metadata(&pdf_v1, &PdfMetadataInfo { title: "Revised".into(), ..Default::default() }).unwrap();
        let meta2 = read_pdf_metadata(&updated).unwrap();
        assert_eq!(meta2.title, "Revised");
        assert!(meta2.author.is_empty());

        let audit = audit_pdf_bytes(&pdf_v1, &[]).unwrap();
        assert_eq!(audit.decision_errors, 1);
        assert!(!audit.blind_leaks.is_empty());
        assert!(!audit.metadata_leaks.is_empty());

        // Multi-page split + direct PDF-to-PDF diff
        let pdf_two = create_minimal_pdf("V2", "", &["Cohort t(28) = 1.20, p = 0.240", "Second page"]);
        let splits = split_pdf_pages(&pdf_two).unwrap();
        assert_eq!(splits.len(), 2);
        assert_eq!(extract_pdf_pages_text(&splits[1].1).unwrap()[0].1, "Second page");

        let diffs = diff_pdf_files(&pdf_v1, &pdf_two).unwrap();
        assert_eq!(diffs.len(), 2);
        assert!(diffs[0]
            .changed_numbers
            .iter()
            .any(|c| c.before.contains("0.012") && c.after.contains("0.240")));
    }

    #[test]
    fn handles_png_predictor_ascii85_form_xobject_acroform_outlines_optimizer_and_preflight() {
        // 1. PNG Up Predictor (12) + /ASCII85Decode stream decoding
        let row_w = 4usize;
        let plain = b"ABCD1234"; // 2 rows of 4 bytes
        let mut pred_encoded = Vec::new();
        pred_encoded.push(0u8); // Row 0 filter = None
        pred_encoded.extend_from_slice(&plain[0..row_w]);
        pred_encoded.push(2u8); // Row 1 filter = Up
        for i in 0..row_w {
            pred_encoded.push(plain[row_w + i].wrapping_sub(plain[i]));
        }
        let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
        enc.write_all(&pred_encoded).unwrap();
        let flated = enc.finish().unwrap();
        let decoded = decode_pdf_stream_bytes(
            "<< /Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 4 >> >>",
            &flated,
        )
        .unwrap();
        assert_eq!(decoded, plain);

        // ASCII85 "Man " -> "9jqo^~>"
        let a85 = decode_pdf_stream_bytes("<< /Filter /ASCII85Decode >>", b"9jqo^~>").unwrap();
        assert_eq!(a85, b"Man ");

        // 2. Form XObject recursive text extraction (`/Fm1 Do`) + AcroForm + Uncompressed stream + Orphan obj
        let mut objs: BTreeMap<usize, Vec<u8>> = BTreeMap::new();
        objs.insert(1, b"<< /Type /Catalog /Pages 2 0 R /AcroForm 9 0 R >>".to_vec());
        objs.insert(2, b"<< /Type /Pages /Kids [ 3 0 R ] /Count 1 >>".to_vec());
        objs.insert(3, b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> /XObject << /Fm1 6 0 R >> >> /Contents 4 0 R /Annots [ 10 0 R ] >>".to_vec());
        let big_page_stream = format!(
            "BT /F1 12 Tf 72 720 Td (Main Body {}) Tj ET /Fm1 Do",
            "repeated scientific text ".repeat(25)
        );
        objs.insert(4, format!("<< /Length {} >>\nstream\n{}\nendstream", big_page_stream.len(), big_page_stream).into_bytes());
        objs.insert(5, b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_vec());
        let form_stm = b"BT /F1 10 Tf (Inside Form XObject) Tj ET";
        objs.insert(6, format!("<< /Type /XObject /Subtype /Form /BBox [0 0 200 50] /Length {} >>\nstream\n{}\nendstream", form_stm.len(), String::from_utf8_lossy(form_stm)).into_bytes());
        objs.insert(7, b"<< /Title (Clean Paper) /Author () >>".to_vec());
        objs.insert(8, b"<< /UnusedOrphan (garbage data that optimizer removes) >>".to_vec());
        objs.insert(9, b"<< /Fields [ 10 0 R ] >>".to_vec());
        objs.insert(10, b"<< /Type /Annot /Subtype /Widget /FT /Tx /T (grant_id) /V () >>".to_vec());
        let pdf = serialize_pdf_objects(&objs, 1, Some(7));

        let extracted = extract_pdf_pages_text(&pdf).unwrap();
        assert!(extracted[0].1.contains("Main Body"));
        assert!(extracted[0].1.contains("Inside Form XObject"));

        // 3. AcroForm inspect + fill + flatten
        let fields = inspect_acroform_fields(&pdf).unwrap();
        assert_eq!(fields.len(), 1);
        assert_eq!(fields[0].name, "grant_id");
        assert!(!fields[0].read_only);
        let mut fill_vals = BTreeMap::new();
        fill_vals.insert("grant_id".into(), "NIH-R01-2026".into());
        let filled = fill_acroform_pdf(&pdf, &fill_vals, true).unwrap();
        let fields2 = inspect_acroform_fields(&filled).unwrap();
        assert_eq!(fields2[0].value, "NIH-R01-2026");
        assert!(fields2[0].read_only);

        // 4. Outlines embed + read round-trip
        let outlined = embed_pdf_outlines(
            &filled,
            &[
                PdfOutlineEntry { title: "1. Abstract".into(), page: 1 },
                PdfOutlineEntry { title: "2. Methods".into(), page: 1 },
            ],
        )
        .unwrap();
        let toc = read_pdf_outlines(&outlined).unwrap();
        assert_eq!(toc.len(), 2);
        assert_eq!(toc[0].title, "1. Abstract");
        assert_eq!(toc[1].title, "2. Methods");

        // 5. Optimizer removes orphan object #8 and Flate-compresses big uncompressed stream #4!
        let (opt_bytes, opt_rep) = optimize_pdf(&outlined, false).unwrap();
        assert!(opt_rep.removed_objects >= 1);
        assert!(opt_rep.compressed_streams >= 1);
        assert!(opt_rep.optimized_bytes < opt_rep.original_bytes);
        assert!(extract_pdf_pages_text(&opt_bytes).unwrap()[0].1.contains("Inside Form XObject"));

        // 6. Preflight: raw unflattened fails NIH, optimized flattened passes IEEE & blind!
        let pre_fail = preflight_pdf(&pdf, "nih").unwrap();
        assert!(!pre_fail.passed);
        let pre_pass = preflight_pdf(&opt_bytes, "ieee").unwrap();
        assert!(pre_pass.passed);
    }

    #[test]
    fn normalizes_ligatures_auto_detects_headings_and_renders_camera_ready_report_pdf() {
        let dirty = "The ef\u{FB01}cient algo-\nrithm improves \u{FB02}ow.";
        assert_eq!(normalize_pdf_text(dirty), "The efficient algorithm improves flow.");

        let report_pdf = render_formatted_report_pdf(
            "EXP-042: Catalytic Assay",
            "Witnessed Electronic Lab Notebook",
            "SHA-256 Witness: 9f86d081884c7d659a2feaa0c55ad015",
            &[
                ("Abstract".into(), "We evaluate a clean-room catalytic protocol across 24 replicates.".into()),
                ("1. Introduction".into(), "Background context and primary hypothesis statement.".into()),
                ("2. Methods".into(), "Buffers prepared at pH 7.4 and measured at 37 C.".into()),
                ("References".into(), "[1] Doe et al., 2026.".into()),
            ],
        );
        assert!(report_pdf.starts_with(b"%PDF-1.4"));
        let (outlined, headings) = auto_toc_pdf(&report_pdf).unwrap();
        assert!(headings.iter().any(|h| h.title == "Abstract"));
        assert!(headings.iter().any(|h| h.title == "1. Introduction"));
        assert!(headings.iter().any(|h| h.title == "2. Methods"));
        assert!(headings.iter().any(|h| h.title == "References"));
        let read_back = read_pdf_outlines(&outlined).unwrap();
        assert_eq!(read_back.len(), headings.len());

        // v4.4 In-PDF reference extraction, BibTeX export & document telemetry
        let paper_pdf = render_formatted_report_pdf(
            "Clean-Room Evaluation",
            "Methods Paper",
            "Scientifica",
            &[
                ("Abstract".into(), "Figure 1 shows latency. Table 1 summarizes F1 scores across cohorts.".into()),
                ("1. Introduction".into(), "See [1] and [2] for prior transformers.".into()),
                (
                    "References".into(),
                    "[1] Vaswani, A. et al. (2017). Attention Is All You Need. NeurIPS. doi:10.48550/arXiv.1706.03762 arXiv:1706.03762\n[2] Jumper, J. et al. (2021). Highly accurate protein structure prediction with AlphaFold. Nature. 10.1038/s41586-021-03819-2".into(),
                ),
            ],
        );
        let refs = extract_pdf_references(&paper_pdf).expect("extract_pdf_references");
        assert_eq!(refs.len(), 2);
        assert_eq!(refs[0].year, Some(2017));
        assert_eq!(refs[0].arxiv.as_deref(), Some("1706.03762"));
        assert_eq!(refs[1].doi.as_deref(), Some("10.1038/s41586-021-03819-2"));
        let bib = export_pdf_references_bibtex(&refs);
        assert!(bib.contains("@misc{vaswani2017_1"));
        assert!(bib.contains("10.1038/s41586-021-03819-2"));

        let stats = compute_pdf_stats(&paper_pdf).expect("compute_pdf_stats");
        assert_eq!(stats.reference_count, 2);
        assert!(stats.word_count >= 25);
        assert!(stats.heading_count >= 3);
        assert!(stats.doi_count >= 2);
    }

    #[test]
    fn forensic_nested_array_tokenizer_terminates_and_double_blind_leaks_zero_author_bytes() {
        // RST-02: Nested '[' in PDF content stream must never hang tokenize_content_stream and must recover cleanly
        let malicious_stream = b"BT [(hello) [nested [deep]] (world)] TJ (recovered_text) Tj ET";
        let extracted = extract_text_from_content_stream(malicious_stream, &BTreeMap::new());
        assert!(extracted.contains("recovered_text"));

        // RST-03: Double-blind sanitizer must perform clean non-incremental rewrite leaving zero original author bytes
        let secret_pdf = create_minimal_pdf("Classified Grant", "Dr. Secret_Author_9941", &["Body text"]);
        assert!(String::from_utf8_lossy(&secret_pdf).contains("Dr. Secret_Author_9941"));
        let sanitized = strip_pdf_metadata_double_blind(&secret_pdf).expect("strip_pdf_metadata_double_blind");
        let sanitized_str = String::from_utf8_lossy(&sanitized);
        assert!(!sanitized_str.contains("Dr. Secret_Author_9941"));
        assert!(!sanitized_str.contains("Classified Grant"));
        assert!(sanitized_str.contains("/Author ()"));
    }
}
