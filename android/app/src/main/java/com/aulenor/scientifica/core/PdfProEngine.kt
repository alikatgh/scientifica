// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Pure-Kotlin Acrobat Pro & Scientific PDF Pro Engine for Android (JVM-testable, zero external deps):
// - Canonical rotation-invariant 0..1 PDF geometry, CropBox mapping & Organize Pages remapping
// - 13 Acrobat/Scientific annotation kinds + Adobe XFDF XML & Peer-Review Referee Markdown export
// - Scientific Table Extractor (CSV, Markdown, LaTeX booktabs)
// - Manuscript v1 vs v2 Word-Level LCS Diff (numeric/p-value alerts) & RGBA Visual Pixel Diff
// - Pure-Kotlin ISO 32000 Binary PDF Engineering: Watermarks, Sequential Bates Numbering,
//   CropBox Margin Trim, Page Rotation, Double-Blind Metadata Sanitizer, Burn Annotations & Merge.

package com.aulenor.scientifica.core

import java.io.ByteArrayOutputStream
import java.nio.charset.StandardCharsets
import java.util.Locale
import java.util.zip.Inflater
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

// ---------------------------------------------------------------------------
// 1. Canonical PDF Coordinate Geometry
// ---------------------------------------------------------------------------

data class PdfNormPoint(val x: Double, val y: Double)
data class PdfNormRect(val x: Double, val y: Double, val w: Double, val h: Double)
data class PdfBoxRect(val x: Double, val y: Double, val width: Double, val height: Double)
data class PdfPageRemapOp(val sourcePage: Int, val rotateDelta: Int = 0)

object PdfGeometry {
    fun normalizeAngle(deg: Int): Int {
        val snapped = (((deg / 90.0).roundToInt() * 90) % 360 + 360) % 360
        return if (snapped == 90 || snapped == 180 || snapped == 270) snapped else 0
    }

    fun screenToCanonical(pt: PdfNormPoint, viewRotation: Int): PdfNormPoint {
        val r = normalizeAngle(viewRotation)
        val x = pt.x.coerceIn(0.0, 1.0)
        val y = pt.y.coerceIn(0.0, 1.0)
        return when (r) {
            90 -> PdfNormPoint(y, 1.0 - x)
            180 -> PdfNormPoint(1.0 - x, 1.0 - y)
            270 -> PdfNormPoint(1.0 - y, x)
            else -> PdfNormPoint(x, y)
        }
    }

    fun canonicalToScreen(pt: PdfNormPoint, viewRotation: Int): PdfNormPoint {
        val r = normalizeAngle(viewRotation)
        val x = pt.x.coerceIn(0.0, 1.0)
        val y = pt.y.coerceIn(0.0, 1.0)
        return when (r) {
            90 -> PdfNormPoint(1.0 - y, x)
            180 -> PdfNormPoint(1.0 - x, 1.0 - y)
            270 -> PdfNormPoint(y, 1.0 - x)
            else -> PdfNormPoint(x, y)
        }
    }

    fun canonicalToScreen(rect: PdfNormRect, viewRotation: Int): PdfNormRect {
        val p1 = canonicalToScreen(PdfNormPoint(rect.x, rect.y), viewRotation)
        val p2 = canonicalToScreen(PdfNormPoint(rect.x + rect.w, rect.y + rect.h), viewRotation)
        val x = min(p1.x, p2.x)
        val y = min(p1.y, p2.y)
        return PdfNormRect(x, y, max(0.0, max(p1.x, p2.x) - x), max(0.0, max(p1.y, p2.y) - y))
    }

    fun canonicalToPdfUserPoint(pt: PdfNormPoint, cropBox: PdfBoxRect, intrinsicRotate: Int): Pair<Double, Double> {
        val rawTL = screenToCanonical(pt, intrinsicRotate)
        return (cropBox.x + rawTL.x * cropBox.width) to (cropBox.y + (1.0 - rawTL.y) * cropBox.height)
    }

    fun canonicalToPdfUserRect(rect: PdfNormRect, cropBox: PdfBoxRect, intrinsicRotate: Int): PdfBoxRect {
        val (x1, y1) = canonicalToPdfUserPoint(PdfNormPoint(rect.x, rect.y), cropBox, intrinsicRotate)
        val (x2, y2) = canonicalToPdfUserPoint(PdfNormPoint(rect.x + rect.w, rect.y + rect.h), cropBox, intrinsicRotate)
        val x = min(x1, x2)
        val y = min(y1, y2)
        return PdfBoxRect(x, y, max(1.0, max(x1, x2) - x), max(1.0, max(y1, y2) - y))
    }

    fun mergeSelectionRects(rects: List<PdfNormRect>): List<PdfNormRect> {
        val valid = rects.filter { it.w > 0.002 && it.h > 0.003 }
        if (valid.size <= 1) return valid
        val sorted = valid.sortedWith { a, b ->
            if (abs(a.y - b.y) > 0.008) a.y.compareTo(b.y) else a.x.compareTo(b.x)
        }
        val merged = mutableListOf<PdfNormRect>()
        for (r in sorted) {
            val prev = merged.lastOrNull()
            if (prev != null) {
                val prevMid = prev.y + prev.h * 0.5
                val rMid = r.y + r.h * 0.5
                val sameLine = abs(prevMid - rMid) <= max(prev.h, r.h) * 0.55
                val horizClose = r.x <= prev.x + prev.w + 0.012 && r.x + r.w >= prev.x - 0.006
                if (sameLine && horizClose) {
                    val x1 = min(prev.x, r.x)
                    val y1 = min(prev.y, r.y)
                    val x2 = max(prev.x + prev.w, r.x + r.w)
                    val y2 = max(prev.y + prev.h, r.y + r.h)
                    merged[merged.lastIndex] = PdfNormRect(x1, y1, x2 - x1, y2 - y1)
                    continue
                }
            }
            merged.add(r)
        }
        return merged
    }

    fun parsePageRange(input: String, maxPages: Int): List<Int> {
        if (maxPages <= 0) return emptyList()
        val trimmed = input.trim().lowercase(Locale.US)
        if (trimmed.isEmpty() || trimmed == "all") return (1..maxPages).toList()
        val set = sortedSetOf<Int>()
        for (part in trimmed.split(Regex("[,;\\s]+"))) {
            if (part.isEmpty()) continue
            val dash = part.indexOf('-')
            if (dash > 0) {
                val a = part.substring(0, dash).trim().toIntOrNull()
                val b = part.substring(dash + 1).trim().toIntOrNull()
                if (a != null && b != null) {
                    val lo = min(a, b).coerceIn(1, maxPages)
                    val hi = max(a, b).coerceIn(1, maxPages)
                    for (p in lo..hi) set.add(p)
                }
            } else {
                val p = part.toIntOrNull()
                if (p != null && p in 1..maxPages) set.add(p)
            }
        }
        return set.toList()
    }

    fun computeCalibratedDistance(
        start: PdfNormPoint,
        end: PdfNormPoint,
        pageWidthPt: Double,
        pageHeightPt: Double,
        unitsPerPt: Double
    ): Double = hypot((end.x - start.x) * pageWidthPt, (end.y - start.y) * pageHeightPt) * unitsPerPt
}

// ---------------------------------------------------------------------------
// 2. Acrobat Pro + Scientific PDF Pro Annotations (13 Kinds + XFDF + Referee .md)
// ---------------------------------------------------------------------------

enum class PdfMarkupKind(val xfdfTag: String, val displayName: String) {
    HIGHLIGHT("highlight", "Highlight"),
    AREA_HIGHLIGHT("square", "Area Highlight"),
    UNDERLINE("underline", "Underline"),
    SQUIGGLY("squiggly", "Squiggly"),
    STRIKETHROUGH("strikeout", "Strikethrough"),
    INK("ink", "Ink Pen"),
    LINE("line", "Line"),
    ARROW("line", "Arrow"),
    RECT("square", "Callout Box"),
    ELLIPSE("circle", "Ellipse"),
    NOTE("text", "Sticky Note"),
    TEXT("freetext", "Text Callout"),
    STAMP("stamp", "Stamp"),
    REDACTION("square", "Redaction"),
    SIGNATURE("stamp", "Signature"),
    MEASURE("line", "Scale Ruler")
}

data class PdfProMarkup(
    val id: String,
    val kind: PdfMarkupKind,
    val page: Int,
    val color: PdfAnnotationColor = PdfAnnotationColor.YELLOW,
    val rects: List<PdfNormRect> = emptyList(),
    val rect: PdfNormRect? = null,
    val points: List<PdfNormPoint> = emptyList(),
    val start: PdfNormPoint? = null,
    val end: PdfNormPoint? = null,
    val x: Double? = null,
    val y: Double? = null,
    val quote: String = "",
    val text: String = "",
    val label: String = "",
    val author: String = "Researcher",
    val strokeWidth: Double = 2.0,
    val fontSize: Double = 11.0,
    val createdAtIso: String = "2026-12-30T00:00:00Z"
)

object PdfProExporters {
    private fun xmlEsc(s: String): String = s
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("\"", "&quot;")

    fun exportXfdf(annotations: List<PdfProMarkup>, fileName: String): String {
        val rows = annotations.map { ann ->
            val page0 = (ann.page - 1).coerceAtLeast(0)
            val hex = String.format(Locale.US, "#%06x", ann.color.argb and 0xFFFFFF)
            val r = ann.rect ?: ann.rects.firstOrNull() ?: PdfNormRect(ann.x ?: 0.1, ann.y ?: 0.1, 0.14, 0.03)
            val rectAttr = String.format(
                Locale.US, "%.1f,%.1f,%.1f,%.1f",
                r.x * 612.0, (1.0 - r.y - r.h) * 792.0, (r.x + r.w) * 612.0, (1.0 - r.y) * 792.0
            )
            val body = listOf(ann.quote, ann.text, ann.label).firstOrNull { it.isNotBlank() } ?: ""
            "    <${ann.kind.xfdfTag} page=\"$page0\" color=\"$hex\" name=\"${xmlEsc(ann.id)}\" rect=\"$rectAttr\" title=\"${xmlEsc(ann.author)}\" creationdate=\"${xmlEsc(ann.createdAtIso)}\"><contents>${xmlEsc(body)}</contents></${ann.kind.xfdfTag}>"
        }
        return buildString {
            appendLine("<?xml version=\"1.0\" encoding=\"UTF-8\"?>")
            appendLine("<xfdf xmlns=\"http://ns.adobe.com/xfdf/\" xml:space=\"preserve\">")
            appendLine("  <f href=\"${xmlEsc(fileName)}\" />")
            appendLine("  <annots>")
            rows.forEach { appendLine(it) }
            appendLine("  </annots>")
            append("</xfdf>")
        }
    }

    private fun xmlUnesc(s: String): String = s
        .replace("&quot;", "\"")
        .replace("&gt;", ">")
        .replace("&lt;", "<")
        .replace("&amp;", "&")

    private fun colorFromHex(hex: String?): PdfAnnotationColor {
        val h = (hex ?: "").lowercase(Locale.US)
        return when {
            h.contains("059669") || h.contains("10b981") || h.contains("14b8a6") -> PdfAnnotationColor.GREEN
            h.contains("1c447c") || h.contains("3b82f6") || h.contains("6366f1") -> PdfAnnotationColor.BLUE
            h.contains("b91c1c") || h.contains("ef4444") || h.contains("f43f5e") || h.contains("dc2626") -> PdfAnnotationColor.RED
            h.contains("475569") || h.contains("64748b") || h.contains("8b5cf6") -> PdfAnnotationColor.PURPLE
            else -> PdfAnnotationColor.YELLOW
        }
    }

    /**
     * Imports standard Adobe Acrobat / Zotero / Scientifica XFDF XML back into canonical markups.
     */
    fun importXfdf(xml: String): List<PdfProMarkup> {
        val tagRe = Regex("<(highlight|underline|squiggly|strikeout|text|freetext|square|circle|stamp|line)\\b([^>]*)>([\\s\\S]*?)</\\1>", RegexOption.IGNORE_CASE)
        val contentRe = Regex("<contents>([\\s\\S]*?)</contents>", RegexOption.IGNORE_CASE)
        fun attr(attrs: String, name: String): String? =
            Regex("\\b$name=\"([^\"]*)\"", RegexOption.IGNORE_CASE).find(attrs)?.groupValues?.get(1)?.let(::xmlUnesc)

        val out = mutableListOf<PdfProMarkup>()
        var seq = 0
        for (m in tagRe.findAll(xml)) {
            val tag = m.groupValues[1].lowercase(Locale.US)
            val attrs = m.groupValues[2]
            val inner = m.groupValues[3]
            val contents = contentRe.find(inner)?.groupValues?.get(1)?.trim()?.let(::xmlUnesc) ?: ""
            val page = ((attr(attrs, "page")?.toIntOrNull() ?: 0) + 1).coerceAtLeast(1)
            val id = attr(attrs, "name") ?: "xfdf-${seq++}"
            val color = colorFromHex(attr(attrs, "color"))
            val author = attr(attrs, "title") ?: "Researcher"
            val created = attr(attrs, "creationdate") ?: "2026-12-31T00:00:00Z"

            var rect = PdfNormRect(0.1, 0.1, 0.18, 0.03)
            attr(attrs, "rect")?.let { rs ->
                val nums = rs.split(",").mapNotNull { it.trim().toDoubleOrNull() }
                if (nums.size == 4) {
                    val x1 = (min(nums[0], nums[2]) / 612.0).coerceIn(0.0, 1.0)
                    val x2 = (max(nums[0], nums[2]) / 612.0).coerceIn(0.0, 1.0)
                    val yTop = (1.0 - max(nums[1], nums[3]) / 792.0).coerceIn(0.0, 1.0)
                    val yBot = (1.0 - min(nums[1], nums[3]) / 792.0).coerceIn(0.0, 1.0)
                    rect = PdfNormRect(x1, yTop, max(0.01, x2 - x1), max(0.01, yBot - yTop))
                }
            }

            val kind = when (tag) {
                "highlight" -> PdfMarkupKind.HIGHLIGHT
                "underline" -> PdfMarkupKind.UNDERLINE
                "squiggly" -> PdfMarkupKind.SQUIGGLY
                "strikeout" -> PdfMarkupKind.STRIKETHROUGH
                "text" -> PdfMarkupKind.NOTE
                "freetext" -> PdfMarkupKind.TEXT
                "stamp" -> PdfMarkupKind.STAMP
                "circle" -> PdfMarkupKind.ELLIPSE
                "line" -> PdfMarkupKind.LINE
                "square" -> if (contents.contains("[REDACTED]")) PdfMarkupKind.REDACTION else PdfMarkupKind.RECT
                else -> PdfMarkupKind.HIGHLIGHT
            }
            out.add(
                PdfProMarkup(
                    id = id,
                    kind = kind,
                    page = page,
                    color = color,
                    rects = if (kind in listOf(PdfMarkupKind.HIGHLIGHT, PdfMarkupKind.UNDERLINE, PdfMarkupKind.SQUIGGLY, PdfMarkupKind.STRIKETHROUGH)) listOf(rect) else emptyList(),
                    rect = rect,
                    x = rect.x,
                    y = rect.y,
                    quote = if (kind == PdfMarkupKind.HIGHLIGHT) contents else "",
                    text = if (kind == PdfMarkupKind.NOTE || kind == PdfMarkupKind.TEXT) contents else "",
                    label = attr(attrs, "icon") ?: contents,
                    author = author,
                    createdAtIso = created
                )
            )
        }
        return out
    }

    fun exportRefereeSummaryMarkdown(title: String, citekey: String, annotations: List<PdfProMarkup>): String {
        val sorted = annotations.sortedWith(compareBy<PdfProMarkup> { it.page }.thenBy { it.createdAtIso })
        val sb = StringBuilder()
        sb.appendLine("# Peer-Review & PDF Markup Summary")
        sb.appendLine()
        sb.appendLine("- **Manuscript:** $title")
        sb.appendLine("- **Citekey:** `$citekey`")
        sb.appendLine("- **Total Marks:** ${sorted.size}")
        sb.appendLine()
        var curPage = -1
        for (ann in sorted) {
            if (ann.page != curPage) {
                curPage = ann.page
                sb.appendLine("## Page $curPage")
                sb.appendLine()
            }
            val body = when {
                ann.quote.isNotBlank() -> "“${ann.quote}”"
                ann.text.isNotBlank() -> ann.text
                ann.label.isNotBlank() -> ann.label
                else -> ann.color.roleLabel
            }
            sb.appendLine("- **${ann.kind.displayName.uppercase(Locale.US)} (${ann.color.roleLabel})**: $body")
        }
        return sb.toString().trimEnd()
    }
}

// ---------------------------------------------------------------------------
// 3. Scientific Table Extractor (CSV / Markdown / LaTeX booktabs)
// ---------------------------------------------------------------------------

data class PdfTableGlyphBox(val text: String, val x: Double, val y: Double, val w: Double, val h: Double)
data class PdfExtractedTable(val rows: List<List<String>>, val csv: String, val markdown: String, val latex: String)

object PdfTableExtractor {
    private fun escCsv(c: String): String =
        if (c.contains(',') || c.contains('"') || c.contains('\n')) "\"${c.replace("\"", "\"\"")}\"" else c

    private fun escLatex(c: String): String = buildString {
        for (ch in c) {
            when (ch) {
                '\\' -> append("\\textbackslash{}")
                '&', '%', '$', '#', '_', '{', '}' -> append("\\$ch")
                '~' -> append("\\textasciitilde{}")
                '^' -> append("\\textasciicircum{}")
                else -> append(ch)
            }
        }
    }

    fun extract(boxes: List<PdfTableGlyphBox>, region: PdfNormRect): PdfExtractedTable {
        val rx2 = region.x + region.w
        val ry2 = region.y + region.h
        val inside = boxes.filter { b ->
            b.text.isNotBlank() &&
                (b.x + b.w * 0.5) in region.x..rx2 &&
                (b.y + b.h * 0.5) in region.y..ry2
        }
        if (inside.isEmpty()) return PdfExtractedTable(emptyList(), "", "", "")

        val sortedY = inside.sortedWith(compareBy<PdfTableGlyphBox> { it.y }.thenBy { it.x })
        val medianH = max(0.008, sortedY[sortedY.size / 2].h)
        val rowTol = max(0.006, medianH * 0.65)

        val rowGroups = mutableListOf<MutableList<PdfTableGlyphBox>>()
        for (item in sortedY) {
            val mid = item.y + item.h * 0.5
            val last = rowGroups.lastOrNull()
            if (last != null) {
                val lastMid = last.sumOf { it.y + it.h * 0.5 } / last.size
                if (abs(mid - lastMid) <= rowTol) {
                    last.add(item)
                    continue
                }
            }
            rowGroups.add(mutableListOf(item))
        }

        data class Span(var text: String, val x1: Double, var x2: Double)
        val wordGapTol = max(0.012, medianH * 1.15)
        val rowSpans = rowGroups.map { row ->
            val spans = mutableListOf<Span>()
            for (item in row.sortedBy { it.x }) {
                val prev = spans.lastOrNull()
                if (prev != null && item.x - prev.x2 <= wordGapTol) {
                    prev.text = "${prev.text} ${item.text.trim()}"
                    prev.x2 = max(prev.x2, item.x + item.w)
                } else {
                    spans.add(Span(item.text.trim(), item.x, item.x + item.w))
                }
            }
            spans
        }

        val allLefts = rowSpans.flatMap { r -> r.map { it.x1 } }.sorted()
        val colTol = max(0.025, region.w * 0.045)
        val anchors = mutableListOf<Double>()
        for (lx in allLefts) {
            if (anchors.none { abs(it - lx) <= colTol }) anchors.add(lx)
        }
        anchors.sort()
        val ncols = max(1, anchors.size)

        val grid = rowSpans.map { spans ->
            val row = MutableList(ncols) { "" }
            for (sp in spans) {
                var bestC = 0
                var bestD = Double.POSITIVE_INFINITY
                anchors.forEachIndexed { c, ax ->
                    val d = abs(sp.x1 - ax)
                    if (d < bestD) { bestD = d; bestC = c }
                }
                row[bestC] = if (row[bestC].isEmpty()) sp.text else "${row[bestC]} ${sp.text}"
            }
            row
        }

        val activeCols = (0 until ncols).filter { c -> grid.any { it[c].isNotBlank() } }
        val rows = grid.map { r -> activeCols.map { r[it] } }
        val csv = rows.joinToString("\n") { r -> r.joinToString(",") { escCsv(it) } }
        val header = rows.firstOrNull().orEmpty()
        val md = if (rows.isEmpty()) "" else buildList {
            add("| ${header.joinToString(" | ") { it.replace("|", "\\|") }} |")
            add("| ${header.joinToString(" | ") { "---" }} |")
            rows.drop(1).forEach { r -> add("| ${r.joinToString(" | ") { it.replace("|", "\\|") }} |") }
        }.joinToString("\n")

        val colSpec = header.indices.joinToString("") { if (it == 0) "l" else "r" }
        val latex = if (rows.isEmpty()) "" else buildList {
            add("\\begin{tabular}{$colSpec}")
            add("\\toprule")
            add("${header.joinToString(" & ") { escLatex(it) }} \\\\")
            add("\\midrule")
            rows.drop(1).forEach { r -> add("${r.joinToString(" & ") { escLatex(it) }} \\\\") }
            add("\\bottomrule")
            add("\\end{tabular}")
        }.joinToString("\n")

        return PdfExtractedTable(rows, csv, md, latex)
    }
}

// ---------------------------------------------------------------------------
// 4. Manuscript Revision Diff Engine (v1 vs v2)
// ---------------------------------------------------------------------------

enum class PdfDiffOp { EQUAL, INSERT, DELETE }
data class PdfDiffToken(val op: PdfDiffOp, val text: String)
data class PdfChangedNumber(val before: String, val after: String)
data class PdfPageTextDiff(
    val page: Int,
    val tokens: List<PdfDiffToken>,
    val insertions: Int,
    val deletions: Int,
    val changedNumbers: List<PdfChangedNumber>
)

object PdfDiffEngine {
    private val numRegex = Regex("\\d+(?:\\.\\d+)?%?")

    private fun lcs(a: List<String>, b: List<String>): List<PdfDiffToken> {
        val m = a.size
        val n = b.size
        if (m == 0) return b.map { PdfDiffToken(PdfDiffOp.INSERT, it) }
        if (n == 0) return a.map { PdfDiffToken(PdfDiffOp.DELETE, it) }
        val stride = n + 1
        val dp = IntArray((m + 1) * stride)
        for (i in m - 1 downTo 0) {
            for (j in n - 1 downTo 0) {
                dp[i * stride + j] = if (a[i] == b[j]) {
                    dp[(i + 1) * stride + (j + 1)] + 1
                } else {
                    max(dp[(i + 1) * stride + j], dp[i * stride + (j + 1)])
                }
            }
        }
        val out = mutableListOf<PdfDiffToken>()
        var i = 0; var j = 0
        while (i < m && j < n) {
            when {
                a[i] == b[j] -> { out.add(PdfDiffToken(PdfDiffOp.EQUAL, a[i])); i++; j++ }
                dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)] -> { out.add(PdfDiffToken(PdfDiffOp.DELETE, a[i])); i++ }
                else -> { out.add(PdfDiffToken(PdfDiffOp.INSERT, b[j])); j++ }
            }
        }
        while (i < m) out.add(PdfDiffToken(PdfDiffOp.DELETE, a[i++]))
        while (j < n) out.add(PdfDiffToken(PdfDiffOp.INSERT, b[j++]))
        return out
    }

    fun diffPageText(v1: String, v2: String, page: Int): PdfPageTextDiff {
        val a = v1.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
        val b = v2.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
        val raw = if (a.size <= 450 && b.size <= 450) {
            lcs(a, b)
        } else {
            val out = mutableListOf<PdfDiffToken>()
            var idx = 0
            val maxLen = max(a.size, b.size)
            while (idx < maxLen) {
                val sa = a.subList(min(idx, a.size), min(idx + 300, a.size))
                val sb = b.subList(min(idx, b.size), min(idx + 300, b.size))
                out.addAll(lcs(sa, sb))
                idx += 300
            }
            out
        }
        val tokens = mutableListOf<PdfDiffToken>()
        var ins = 0; var del = 0
        for (t in raw) {
            if (t.op == PdfDiffOp.INSERT) ins++ else if (t.op == PdfDiffOp.DELETE) del++
            val prev = tokens.lastOrNull()
            if (prev != null && prev.op == t.op) {
                tokens[tokens.lastIndex] = prev.copy(text = "${prev.text} ${t.text}")
            } else {
                tokens.add(t)
            }
        }
        val changedNums = mutableListOf<PdfChangedNumber>()
        for (k in 0 until tokens.size - 1) {
            if (tokens[k].op == PdfDiffOp.DELETE && tokens[k + 1].op == PdfDiffOp.INSERT) {
                val na = numRegex.findAll(tokens[k].text).map { it.value }.toList()
                val nb = numRegex.findAll(tokens[k + 1].text).map { it.value }.toList()
                if (na.isNotEmpty() && nb.isNotEmpty() && na != nb) {
                    changedNums.add(PdfChangedNumber(tokens[k].text.take(60), tokens[k + 1].text.take(60)))
                }
            }
        }
        return PdfPageTextDiff(page, tokens, ins, del, changedNums)
    }
}

// ---------------------------------------------------------------------------
// 5. Pure-Kotlin Binary ISO 32000 PDF Engineering Engine
//    (Double-Blind Sanitizer, Watermark, Bates, CropBox, Rotate & Merge)
// ---------------------------------------------------------------------------

object PdfBinaryProEngine {
    private val latin1 = StandardCharsets.ISO_8859_1

    private fun escPdf(s: String): String = buildString {
        for (ch in s) {
            val m = when (ch) {
                '“', '”' -> '"'
                '‘', '’' -> '\''
                '—', '–' -> '-'
                'µ', 'μ' -> 'u'
                in ' '..'~' -> ch
                else -> '?'
            }
            when (m) {
                '\\' -> append("\\\\")
                '(' -> append("\\(")
                ')' -> append("\\)")
                else -> append(m)
            }
        }
    }

    fun createMinimalPdf(title: String = "", author: String = "", pageTexts: List<String> = listOf("")): ByteArray {
        val pages = if (pageTexts.isEmpty()) listOf("") else pageTexts
        val objs = sortedMapOf<Int, ByteArray>()
        val kids = pages.indices.joinToString(" ") { "${5 + 2 * it} 0 R" }
        objs[1] = "<< /Type /Catalog /Pages 2 0 R >>".toByteArray(latin1)
        objs[2] = "<< /Type /Pages /Kids [ $kids ] /Count ${pages.size} >>".toByteArray(latin1)
        objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".toByteArray(latin1)
        objs[4] = "<< /Title (${escPdf(title)}) /Author (${escPdf(author)}) /Creator (Scientifica) >>".toByteArray(latin1)

        pages.forEachIndexed { idx, txt ->
            val pid = 5 + 2 * idx
            val sid = 6 + 2 * idx
            val stream = "BT /F1 11 Tf 54 740 Td (${escPdf(txt)}) Tj ET"
            objs[pid] = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents $sid 0 R >>".toByteArray(latin1)
            objs[sid] = "<< /Length ${stream.length} >>\nstream\n$stream\nendstream".toByteArray(latin1)
        }
        return serializeObjects(objs, 1, 4)
    }

    private fun serializeObjects(objs: Map<Int, ByteArray>, rootId: Int, infoId: Int?): ByteArray {
        val maxId = objs.keys.maxOrNull() ?: 0
        val out = java.io.ByteArrayOutputStream()
        out.write("%PDF-1.4\n".toByteArray(latin1))
        val offsets = mutableMapOf<Int, Int>()
        for ((id, body) in objs.toSortedMap()) {
            offsets[id] = out.size()
            out.write("$id 0 obj\n".toByteArray(latin1))
            out.write(body)
            out.write("\nendobj\n".toByteArray(latin1))
        }
        val xrefOff = out.size()
        out.write("xref\n0 ${maxId + 1}\n".toByteArray(latin1))
        out.write("0000000000 65535 f \n".toByteArray(latin1))
        for (id in 1..maxId) {
            val off = offsets[id]
            if (off != null) {
                out.write(String.format(Locale.US, "%010d 00000 n \n", off).toByteArray(latin1))
            } else {
                out.write("0000000000 65535 f \n".toByteArray(latin1))
            }
        }
        val infoPart = infoId?.let { " /Info $it 0 R" } ?: ""
        out.write("trailer\n<< /Size ${maxId + 1} /Root $rootId 0 R$infoPart >>\nstartxref\n$xrefOff\n%%EOF\n".toByteArray(latin1))
        return out.toByteArray()
    }

    private fun inflateZlib(raw: ByteArray): ByteArray? = runCatching {
        val inflater = Inflater()
        inflater.setInput(raw)
        val out = ByteArrayOutputStream()
        val buf = ByteArray(4096)
        while (!inflater.finished()) {
            val n = inflater.inflate(buf)
            if (n == 0) {
                if (inflater.needsInput() || inflater.needsDictionary()) break
            } else {
                out.write(buf, 0, n)
            }
        }
        inflater.end()
        out.toByteArray()
    }.getOrNull()

    private fun parseObjects(bytes: ByteArray): MutableMap<Int, String> {
        val s = String(bytes, latin1)
        require(s.take(1024).contains("%PDF-")) { "Not a valid PDF file." }
        val map = sortedMapOf<Int, String>()
        val re = Regex("(?m)^(\\d+)\\s+\\d+\\s+obj\\s*([\\s\\S]*?)\\s*endobj")
        for (m in re.findAll(s)) {
            val id = m.groupValues[1].toIntOrNull() ?: continue
            map[id] = m.groupValues[2]
        }
        // Unpack PDF 1.5+ compressed /ObjStm streams (FlateDecode via java.util.zip.Inflater)
        val objStmIds = map.entries.filter { it.value.contains("/ObjStm") }.map { it.key }.toList()
        for (id in objStmIds) {
            val body = map[id] ?: continue
            val stIdx = body.indexOf("stream")
            val endIdx = if (stIdx >= 0) body.indexOf("endstream", stIdx + 6) else -1
            if (stIdx < 0 || endIdx <= stIdx) continue
            val header = body.substring(0, stIdx)
            val nObjs = Regex("/N\\s+(\\d+)").find(header)?.groupValues?.get(1)?.toIntOrNull() ?: continue
            val firstOff = Regex("/First\\s+(\\d+)").find(header)?.groupValues?.get(1)?.toIntOrNull() ?: continue
            var payloadStart = stIdx + 6
            if (payloadStart < endIdx && body[payloadStart] == '\r') payloadStart++
            if (payloadStart < endIdx && body[payloadStart] == '\n') payloadStart++
            var payloadEnd = endIdx
            while (payloadEnd > payloadStart && (body[payloadEnd - 1] == '\r' || body[payloadEnd - 1] == '\n')) payloadEnd--
            val rawPayload = body.substring(payloadStart, payloadEnd).toByteArray(latin1)
            val decodedBytes = decodeStreamBytes(header, rawPayload) ?: continue
            val decodedStr = String(decodedBytes, latin1)
            if (firstOff > decodedStr.length) continue
            val nums = decodedStr.substring(0, firstOff).trim().split(Regex("\\s+")).mapNotNull { it.toIntOrNull() }
            if (nums.size < nObjs * 2) continue
            for (k in 0 until nObjs) {
                val innerId = nums[k * 2]
                val start = firstOff + nums[k * 2 + 1]
                val end = if (k + 1 < nObjs) firstOff + nums[(k + 1) * 2 + 1] else decodedStr.length
                if (start in 0..end && end <= decodedStr.length) {
                    map.putIfAbsent(innerId, decodedStr.substring(start, end))
                }
            }
        }
        require(map.isNotEmpty()) { "No readable indirect PDF objects found." }
        return map
    }

    private fun parseRef(dict: String, key: String): Int? =
        Regex("${Regex.escape(key)}\\s+(\\d+)\\s+0\\s+R").find(dict)?.groupValues?.get(1)?.toIntOrNull()

    private fun collectPagesTree(objs: Map<Int, String>, nodeId: Int, visited: MutableSet<Int>, out: MutableList<Int>) {
        if (!visited.add(nodeId)) return
        val body = objs[nodeId] ?: return
        val kidsM = Regex("/Kids\\s*\\[([^\\]]*)\\]").find(body)
        if (kidsM != null) {
            for (rm in Regex("(\\d+)\\s+0\\s+R").findAll(kidsM.groupValues[1])) {
                rm.groupValues[1].toIntOrNull()?.let { collectPagesTree(objs, it, visited, out) }
            }
            return
        }
        if (Regex("/Type\\s*/Page(?![A-Za-z0-9])").containsMatchIn(body)) {
            out.add(nodeId)
        }
    }

    private fun findPageIds(objs: Map<Int, String>): List<Int> {
        val catId = findCatalogId(objs)
        val pagesRoot = objs[catId]?.let { parseRef(it, "/Pages") }
        if (pagesRoot != null) {
            val ordered = mutableListOf<Int>()
            collectPagesTree(objs, pagesRoot, mutableSetOf(), ordered)
            if (ordered.isNotEmpty()) return ordered
        }
        return objs.entries.filter { (_, body) ->
            Regex("/Type\\s*/Page(?![A-Za-z0-9])").containsMatchIn(body)
        }.map { it.key }
    }

    private fun usesXrefStream(bytes: ByteArray): Boolean {
        val sx = findStartXref(bytes)
        if (sx != null && sx in 0 until bytes.size) {
            val head = String(bytes, sx, min(16, bytes.size - sx), latin1)
            return !head.startsWith("xref")
        }
        return String(bytes, latin1).contains("/XRef")
    }

    private fun finalizeUpdates(
        original: ByteArray,
        allObjs: Map<Int, String>,
        updates: Map<Int, String>,
        rootId: Int,
        infoId: Int?,
        newSize: Int
    ): ByteArray {
        if (usesXrefStream(original)) {
            val combined = sortedMapOf<Int, ByteArray>()
            for ((id, body) in allObjs) {
                val head = body.take(256)
                if (head.contains("/ObjStm") || head.contains("/XRef")) continue
                combined[id] = body.toByteArray(latin1)
            }
            for ((id, body) in updates) combined[id] = body.toByteArray(latin1)
            return serializeObjects(combined, rootId, infoId)
        }
        return appendIncremental(original, updates, rootId, infoId, newSize)
    }

    private fun findCatalogId(objs: Map<Int, String>): Int =
        objs.entries.firstOrNull { it.value.contains("/Catalog") }?.key ?: objs.keys.first()

    private fun findStartXref(bytes: ByteArray): Int? {
        val tail = String(bytes, max(0, bytes.size - 2048), min(bytes.size, 2048), latin1)
        val idx = tail.lastIndexOf("startxref")
        if (idx < 0) return null
        return Regex("\\d+").find(tail, idx + 9)?.value?.toIntOrNull()
    }

    private fun appendIncremental(original: ByteArray, updates: Map<Int, String>, rootId: Int, infoId: Int?, newSize: Int): ByteArray {
        val prevXref = findStartXref(original)
        val out = java.io.ByteArrayOutputStream()
        out.write(original)
        if (original.isEmpty() || original.last() != '\n'.code.toByte()) out.write('\n'.code)
        val offsets = mutableListOf<Pair<Int, Int>>()
        for ((id, body) in updates.toSortedMap()) {
            offsets.add(id to out.size())
            out.write("$id 0 obj\n$body\nendobj\n".toByteArray(latin1))
        }
        val xrefOff = out.size()
        out.write("xref\n".toByteArray(latin1))
        for ((id, off) in offsets) {
            out.write(String.format(Locale.US, "%d 1\n%010d 00000 n \n", id, off).toByteArray(latin1))
        }
        val prevPart = prevXref?.let { " /Prev $it" } ?: ""
        val infoPart = infoId?.let { " /Info $it 0 R" } ?: ""
        out.write("trailer\n<< /Size $newSize /Root $rootId 0 R$infoPart$prevPart >>\nstartxref\n$xrefOff\n%%EOF\n".toByteArray(latin1))
        return out.toByteArray()
    }

    private fun attachOverlay(allObjs: Map<Int, String>, updates: MutableMap<Int, String>, pageBody: String, streamId: Int, fontId: Int): String {
        var s = pageBody
        val contentsRe = Regex("/Contents\\s*(\\[[^\\]]*\\]|\\d+\\s+\\d+\\s+R)")
        val cm = contentsRe.find(s)
        s = if (cm != null) {
            val g = cm.groupValues[1]
            val repl = if (g.startsWith("[")) {
                "/Contents ${g.dropLast(1)} $streamId 0 R ]"
            } else {
                "/Contents [ $g $streamId 0 R ]"
            }
            s.replaceRange(cm.range, repl)
        } else {
            val end = s.lastIndexOf(">>")
            if (end >= 0) s.substring(0, end) + " /Contents $streamId 0 R >>" else s
        }
        val resRef = parseRef(s, "/Resources")
        if (resRef != null) {
            val baseRes = updates[resRef] ?: allObjs[resRef] ?: "<< >>"
            if (!baseRes.contains("/FSciFont")) {
                val fIdx = baseRes.indexOf("/Font")
                val updatedRes = if (fIdx >= 0) {
                    val open = baseRes.indexOf("<<", fIdx)
                    if (open >= 0) baseRes.substring(0, open + 2) + " /FSciFont $fontId 0 R " + baseRes.substring(open + 2) else baseRes
                } else {
                    val end = baseRes.lastIndexOf(">>")
                    if (end >= 0) baseRes.substring(0, end) + " /Font << /FSciFont $fontId 0 R >> >>" else baseRes
                }
                updates[resRef] = updatedRes
            }
            return s
        }
        val fontIdx = s.indexOf("/Font")
        s = if (fontIdx >= 0) {
            val open = s.indexOf("<<", fontIdx)
            if (open >= 0) s.substring(0, open + 2) + " /FSciFont $fontId 0 R " + s.substring(open + 2) else s
        } else {
            val end = s.lastIndexOf(">>")
            if (end >= 0) s.substring(0, end) + " /Resources << /Font << /FSciFont $fontId 0 R >> >> >>" else s
        }
        return s
    }

    private fun findStreamKeywordOffset(body: String): Int {
        // Locate `stream` ONLY after the top-level dictionary's balanced `>>` so titles containing "stream" never truncate dict parsing
        var depth = 0
        var i = 0
        val n = body.length
        while (i < n) {
            if (body[i] == '(') {
                i++
                var pDepth = 1
                while (i < n && pDepth > 0) {
                    if (body[i] == '\\' && i + 1 < n) {
                        i += 2
                        continue
                    }
                    if (body[i] == '(') pDepth++
                    else if (body[i] == ')') pDepth--
                    i++
                }
                continue
            }
            if (i + 1 < n && body[i] == '<' && body[i + 1] == '<') {
                depth++
                i += 2
                continue
            }
            if (i + 1 < n && body[i] == '>' && body[i + 1] == '>') {
                depth = (depth - 1).coerceAtLeast(0)
                i += 2
                if (depth == 0) {
                    val restIdx = body.indexOf("stream", i)
                    return restIdx
                }
                continue
            }
            i++
        }
        return body.indexOf("stream")
    }

    private fun extractDictEntryValue(dict: String, key: String): String? {
        val m = Regex("${Regex.escape(key)}\\s*(\\[[^\\]]*\\]|<<[\\s\\S]*?>>|\\d+\\s+0\\s+R|-?\\d+(?:\\.\\d+)?)").find(dict)
        return m?.groupValues?.get(1)?.trim()
    }

    private fun resolveInheritedPageEntry(objs: Map<Int, String>, pageId: Int, key: String): String? {
        val visited = mutableSetOf<Int>()
        var curId: Int? = pageId
        while (curId != null && visited.add(curId)) {
            val body = objs[curId] ?: break
            val found = extractDictEntryValue(body, key)
            if (found != null) return found
            curId = Regex("/Parent\\s+(\\d+)\\s+0\\s+R").find(body)?.groupValues?.get(1)?.toIntOrNull()
        }
        return null
    }

    private fun parseBoxArray(raw: String?): PdfBoxRect {
        if (raw != null) {
            val nums = Regex("-?\\d+(?:\\.\\d+)?").findAll(raw).mapNotNull { it.value.toDoubleOrNull() }.toList()
            if (nums.size >= 4) {
                val x0 = min(nums[0], nums[2])
                val y0 = min(nums[1], nums[3])
                val w = max(1.0, abs(nums[2] - nums[0]))
                val h = max(1.0, abs(nums[3] - nums[1]))
                return PdfBoxRect(x0, y0, w, h)
            }
        }
        return PdfBoxRect(0.0, 0.0, 612.0, 792.0)
    }

    private fun injectEntry(dict: String, key: String, value: String): String {
        val stIdx = findStreamKeywordOffset(dict)
        val head = if (stIdx >= 0) dict.substring(0, stIdx) else dict
        val tail = if (stIdx >= 0) dict.substring(stIdx) else ""
        val cleaned = head.replace(
            Regex("${Regex.escape(key)}\\s*(\\[[^\\]]*\\]|<<[\\s\\S]*?>>|\\((?:\\\\.|[^\\\\)])*\\)|<[0-9A-Fa-f\\s]*>|\\d+\\s+0\\s+R|/[A-Za-z0-9._-]+|true|false|null|-?\\d+(?:\\.\\d+)?)"),
            " "
        )
        val end = cleaned.lastIndexOf(">>")
        val updatedHead = if (end >= 0) cleaned.substring(0, end) + " $key $value >>" else cleaned
        return updatedHead + tail
    }

    fun stripMetadataDoubleBlind(bytes: ByteArray): ByteArray {
        val objs = parseObjects(bytes)
        val rootId = findCatalogId(objs)
        val dropped = mutableSetOf<Int>()
        objs[rootId]?.let { cat ->
            Regex("/Metadata\\s+(\\d+)\\s+0\\s+R").find(cat)?.groupValues?.get(1)?.toIntOrNull()?.let { dropped.add(it) }
        }
        val tailStr = String(bytes.copyOfRange(max(0, bytes.size - 8192), bytes.size), latin1)
        Regex("/Info\\s+(\\d+)\\s+0\\s+R").find(tailStr)?.groupValues?.get(1)?.toIntOrNull()?.let { dropped.add(it) }

        val cleanObjs = sortedMapOf<Int, ByteArray>()
        for ((id, body) in objs) {
            if (id in dropped) continue
            val h = body.take(384)
            if (h.contains("/ObjStm") || h.contains("/XRef") ||
                h.contains("/Type /Metadata") || h.contains("/Type/Metadata") ||
                h.contains("/Subtype /XML") || h.contains("/Subtype/XML")
            ) continue
            if (!h.contains("/Type ") && !h.contains("/Type/") && findStreamKeywordOffset(body) < 0 &&
                (h.contains("/Author") || h.contains("/Creator") || h.contains("/Producer"))
            ) continue
            val nextBody = when {
                id == rootId -> body.replace(Regex("/(Metadata|OpenAction|AA)\\s+(\\d+\\s+0\\s+R|<<[\\s\\S]*?>>|\\[[^\\]]*\\]|/[A-Za-z0-9._-]+)"), " ")
                findStreamKeywordOffset(body) < 0 && (h.contains("/Metadata") || h.contains("/AA")) ->
                    body.replace(Regex("/(Metadata|AA)\\s+(\\d+\\s+0\\s+R|<<[\\s\\S]*?>>)"), " ")
                else -> body
            }
            cleanObjs[id] = nextBody.toByteArray(latin1)
        }
        val newInfoId = (cleanObjs.keys.maxOrNull() ?: rootId) + 1
        cleanObjs[newInfoId] = "<< /Title () /Author () /Subject () /Keywords () /Creator () /Producer () >>".toByteArray(latin1)
        return serializeObjects(cleanObjs, rootId, newInfoId)
    }

    fun applyWatermark(bytes: ByteArray, text: String, angleDeg: Double = 45.0, fontSize: Double = 44.0, pageRange: String = "all"): ByteArray {
        require(text.isNotBlank()) { "Watermark text cannot be empty." }
        val objs = parseObjects(bytes)
        val rootId = findCatalogId(objs)
        val pageIds = findPageIds(objs)
        val targets = PdfGeometry.parsePageRange(pageRange, pageIds.size).toSet()
        var nextId = (objs.keys.maxOrNull() ?: 1) + 1
        val fontId = nextId++
        val updates = mutableMapOf<Int, String>()
        updates[fontId] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"
        val rad = Math.toRadians(angleDeg)
        val cosA = cos(rad); val sinA = sin(rad)
        val esc = escPdf(text.trim())
        pageIds.forEachIndexed { idx, pid ->
            if ((idx + 1) !in targets) return@forEachIndexed
            val stream = String.format(
                Locale.US,
                "q 0.78 0.78 0.78 rg BT /FSciFont %.1f Tf %.4f %.4f %.4f %.4f 180.00 340.00 Tm (%s) Tj ET Q",
                fontSize.coerceIn(14.0, 96.0), cosA, sinA, -sinA, cosA, esc
            )
            val sid = nextId++
            updates[sid] = "<< /Length ${stream.length} >>\nstream\n$stream\nendstream"
            updates[pid] = attachOverlay(objs, updates, objs.getValue(pid), sid, fontId)
        }
        return finalizeUpdates(bytes, objs, updates, rootId, null, nextId)
    }

    fun applyBates(bytes: ByteArray, prefix: String = "STUDY-", start: Int = 1, digits: Int = 4, skipFirst: Boolean = false, pageRange: String = "all"): ByteArray {
        val objs = parseObjects(bytes)
        val rootId = findCatalogId(objs)
        val pageIds = findPageIds(objs)
        val targets = PdfGeometry.parsePageRange(pageRange, pageIds.size).toSet()
        var nextId = (objs.keys.maxOrNull() ?: 1) + 1
        val fontId = nextId++
        val updates = mutableMapOf<Int, String>()
        updates[fontId] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
        var counter = start
        pageIds.forEachIndexed { idx, pid ->
            val pnum = idx + 1
            if (pnum !in targets || (skipFirst && pnum == 1)) return@forEachIndexed
            val label = "$prefix${counter.toString().padStart(digits.coerceIn(1, 10), '0')}"
            counter++
            val stream = "q 0.22 0.25 0.30 rg BT /FSciFont 9 Tf 480 14 Td (${escPdf(label)}) Tj ET Q"
            val sid = nextId++
            updates[sid] = "<< /Length ${stream.length} >>\nstream\n$stream\nendstream"
            updates[pid] = attachOverlay(objs, updates, objs.getValue(pid), sid, fontId)
        }
        return finalizeUpdates(bytes, objs, updates, rootId, null, nextId)
    }

    fun cropMargins(bytes: ByteArray, topPct: Double, rightPct: Double, bottomPct: Double, leftPct: Double, pageRange: String = "all"): ByteArray {
        val objs = parseObjects(bytes)
        val rootId = findCatalogId(objs)
        val pageIds = findPageIds(objs)
        val targets = PdfGeometry.parsePageRange(pageRange, pageIds.size).toSet()
        val maxId = objs.keys.maxOrNull() ?: 1
        val updates = mutableMapOf<Int, String>()
        val tf = topPct.coerceIn(0.0, 35.0) / 100.0
        val rf = rightPct.coerceIn(0.0, 35.0) / 100.0
        val bf = bottomPct.coerceIn(0.0, 35.0) / 100.0
        val lf = leftPct.coerceIn(0.0, 35.0) / 100.0
        pageIds.forEachIndexed { idx, pid ->
            if ((idx + 1) !in targets) return@forEachIndexed
            val box = parseBoxArray(
                resolveInheritedPageEntry(objs, pid, "/CropBox")
                    ?: resolveInheritedPageEntry(objs, pid, "/MediaBox")
            )
            val minW = min(72.0, box.width)
            val minH = min(72.0, box.height)
            val nw = max(minW, box.width * (1.0 - lf - rf))
            val nh = max(minH, box.height * (1.0 - tf - bf))
            val nx = min(box.x + box.width - nw, box.x + box.width * lf)
            val ny = min(box.y + box.height - nh, box.y + box.height * bf)
            val boxStr = String.format(Locale.US, "[ %.2f %.2f %.2f %.2f ]", nx, ny, nx + nw, ny + nh)
            updates[pid] = injectEntry(objs.getValue(pid), "/CropBox", boxStr)
        }
        return finalizeUpdates(bytes, objs, updates, rootId, null, maxId + 1)
    }

    fun rotatePages(bytes: ByteArray, pageRange: String, rotateDelta: Int): ByteArray {
        val objs = parseObjects(bytes)
        val rootId = findCatalogId(objs)
        val pageIds = findPageIds(objs)
        val targets = PdfGeometry.parsePageRange(pageRange, pageIds.size).toSet()
        val maxId = objs.keys.maxOrNull() ?: 1
        val updates = mutableMapOf<Int, String>()
        pageIds.forEachIndexed { idx, pid ->
            if ((idx + 1) !in targets) return@forEachIndexed
            val body = objs.getValue(pid)
            val existing = Regex("/Rotate\\s+(-?\\d+)").find(body)?.groupValues?.get(1)?.toIntOrNull() ?: 0
            val nextRot = PdfGeometry.normalizeAngle(existing + rotateDelta)
            updates[pid] = injectEntry(body, "/Rotate", nextRot.toString())
        }
        return finalizeUpdates(bytes, objs, updates, rootId, null, maxId + 1)
    }

    fun organizePages(bytes: ByteArray, operations: List<PdfPageRemapOp>): ByteArray {
        require(operations.isNotEmpty()) { "Cannot produce an empty PDF." }
        val objs = parseObjects(bytes)
        val pageIds = findPageIds(objs)
        val outObjs = sortedMapOf<Int, ByteArray>()
        for ((id, body) in objs) {
            val h = body.take(256)
            if (h.contains("/ObjStm") || h.contains("/XRef") || h.contains("/Catalog") || h.contains("/Type /Pages") || h.contains("/Type/Pages")) continue
            outObjs[id] = body.toByteArray(latin1)
        }
        var nextId = (outObjs.keys.maxOrNull() ?: 2) + 1
        val pagesRootId = nextId++
        val catalogId = nextId++
        val kids = mutableListOf<Int>()
        for (op in operations) {
            if (op.sourcePage == 0) {
                val pid = nextId++
                val rot = PdfGeometry.normalizeAngle(op.rotateDelta)
                val rotPart = if (rot != 0) " /Rotate $rot" else ""
                outObjs[pid] = "<< /Type /Page /Parent $pagesRootId 0 R /MediaBox [0 0 612 792]$rotPart >>".toByteArray(latin1)
                kids.add(pid)
            } else {
                val origPid = pageIds.getOrNull(op.sourcePage - 1) ?: continue
                val origBody = objs[origPid] ?: continue
                val pid = nextId++
                var b = origBody
                if (extractDictEntryValue(b, "/MediaBox") == null) {
                    resolveInheritedPageEntry(objs, origPid, "/MediaBox")?.let { b = injectEntry(b, "/MediaBox", it) }
                }
                if (extractDictEntryValue(b, "/Resources") == null) {
                    resolveInheritedPageEntry(objs, origPid, "/Resources")?.let { b = injectEntry(b, "/Resources", it) }
                }
                if (extractDictEntryValue(b, "/Rotate") == null) {
                    resolveInheritedPageEntry(objs, origPid, "/Rotate")?.let { b = injectEntry(b, "/Rotate", it) }
                }
                b = injectEntry(b, "/Parent", "$pagesRootId 0 R")
                val delta = PdfGeometry.normalizeAngle(op.rotateDelta)
                if (delta != 0) {
                    val existing = Regex("/Rotate\\s+(-?\\d+)").find(b)?.groupValues?.get(1)?.toIntOrNull() ?: 0
                    b = injectEntry(b, "/Rotate", PdfGeometry.normalizeAngle(existing + delta).toString())
                }
                outObjs[pid] = b.toByteArray(latin1)
                kids.add(pid)
            }
        }
        outObjs[pagesRootId] = "<< /Type /Pages /Kids [ ${kids.joinToString(" ") { "$it 0 R" }} ] /Count ${kids.size} >>".toByteArray(latin1)
        outObjs[catalogId] = "<< /Type /Catalog /Pages $pagesRootId 0 R >>".toByteArray(latin1)
        return serializeObjects(outObjs, catalogId, null)
    }

    fun mergePdfs(docs: List<ByteArray>): ByteArray {
        require(docs.isNotEmpty()) { "Provide at least one PDF to merge." }
        val merged = sortedMapOf<Int, ByteArray>()
        val allPageIds = mutableListOf<Int>()
        var offset = 2
        val refRe = Regex("(\\d+)\\s+0\\s+R(?![A-Za-z0-9])")
        for (doc in docs) {
            val objs = parseObjects(doc)
            val orderedPageIds = findPageIds(objs)
            val pageSet = orderedPageIds.toSet()
            val maxId = objs.keys.maxOrNull() ?: 0
            for ((oldId, rawBody) in objs) {
                val h = rawBody.take(256)
                if (h.contains("/ObjStm") || h.contains("/XRef") || h.contains("/Catalog") || h.contains("/Type /Pages") || h.contains("/Type/Pages")) continue
                var body = rawBody
                if (oldId in pageSet) {
                    if (extractDictEntryValue(body, "/MediaBox") == null) {
                        resolveInheritedPageEntry(objs, oldId, "/MediaBox")?.let { body = injectEntry(body, "/MediaBox", it) }
                    }
                    if (extractDictEntryValue(body, "/Resources") == null) {
                        resolveInheritedPageEntry(objs, oldId, "/Resources")?.let { body = injectEntry(body, "/Resources", it) }
                    }
                    if (extractDictEntryValue(body, "/Rotate") == null) {
                        resolveInheritedPageEntry(objs, oldId, "/Rotate")?.let { body = injectEntry(body, "/Rotate", it) }
                    }
                }
                val newId = oldId + offset
                val streamIdx = findStreamKeywordOffset(body)
                val head = if (streamIdx >= 0) body.substring(0, streamIdx) else body
                val tail = if (streamIdx >= 0) body.substring(streamIdx) else ""
                var shiftedHead = refRe.replace(head) { m -> "${m.groupValues[1].toInt() + offset} 0 R" }
                if (oldId in pageSet) {
                    shiftedHead = injectEntry(shiftedHead, "/Parent", "2 0 R")
                }
                merged[newId] = (shiftedHead + tail).toByteArray(latin1)
            }
            // Preserve authentic /Kids page order
            for (pid in orderedPageIds) {
                allPageIds.add(pid + offset)
            }
            offset += maxId
        }
        val kids = allPageIds.joinToString(" ") { "$it 0 R" }
        merged[1] = "<< /Type /Catalog /Pages 2 0 R >>".toByteArray(latin1)
        merged[2] = "<< /Type /Pages /Kids [ $kids ] /Count ${allPageIds.size} >>".toByteArray(latin1)
        return serializeObjects(merged, 1, null)
    }

    // -----------------------------------------------------------------------
    // 6. Clean-Room ISO 32000 PDF Text Extractor, Metadata, Split, Diff & Audit
    // -----------------------------------------------------------------------

    data class PdfMetadataInfo(
        val title: String = "",
        val author: String = "",
        val subject: String = "",
        val keywords: String = "",
        val creator: String = "",
        val producer: String = "",
        val pageCount: Int = 0
    )

    data class PdfPageStatFinding(val page: Int, val finding: StatCheckFinding)
    data class PdfPageBlindLeak(val page: Int, val leak: BlindLeakFinding)

    data class PdfAuditReport(
        val pageCount: Int,
        val metadata: PdfMetadataInfo,
        val statcheckFindings: List<PdfPageStatFinding>,
        val decisionErrors: Int,
        val blindLeaks: List<PdfPageBlindLeak>,
        val metadataLeaks: List<String>
    )

    private fun decodeAsciiHex(raw: ByteArray): ByteArray {
        val s = String(raw, latin1)
        val end = s.indexOf('>').let { if (it < 0) s.length else it }
        return hexToBytes(s.substring(0, end))
    }

    private fun decodeAscii85(raw: ByteArray): ByteArray? {
        val out = ByteArrayOutputStream()
        val tuple = LongArray(5)
        var count = 0
        var i = 0
        while (i < raw.size) {
            val b = raw[i].toInt() and 0xFF
            if (b == 32 || b == 9 || b == 10 || b == 13 || b == 12) { i++; continue }
            if (b == '~'.code && i + 1 < raw.size && (raw[i + 1].toInt() and 0xFF) == '>'.code) break
            if (b == 'z'.code && count == 0) {
                out.write(byteArrayOf(0, 0, 0, 0)); i++; continue
            }
            if (b !in '!'.code..'u'.code) { i++; continue }
            tuple[count++] = (b - '!'.code).toLong()
            if (count == 5) {
                var v = 0L
                for (k in 0..4) v = v * 85L + tuple[k]
                if (v > 0xFFFFFFFFL) return null
                out.write(((v shr 24) and 0xFF).toInt())
                out.write(((v shr 16) and 0xFF).toInt())
                out.write(((v shr 8) and 0xFF).toInt())
                out.write((v and 0xFF).toInt())
                count = 0
            }
            i++
        }
        if (count >= 2) {
            for (k in count..4) tuple[k] = 84L
            var v = 0L
            for (k in 0..4) v = v * 85L + tuple[k]
            val bytes = byteArrayOf(
                ((v shr 24) and 0xFF).toByte(),
                ((v shr 16) and 0xFF).toByte(),
                ((v shr 8) and 0xFF).toByte(),
                (v and 0xFF).toByte()
            )
            out.write(bytes, 0, count - 1)
        }
        return out.toByteArray()
    }

    private fun paeth(a: Int, b: Int, c: Int): Int {
        val p = a + b - c
        val pa = abs(p - a)
        val pb = abs(p - b)
        val pc = abs(p - c)
        return when {
            pa <= pb && pa <= pc -> a
            pb <= pc -> b
            else -> c
        }
    }

    private fun unpredictStream(data: ByteArray, predictor: Int, columns: Int, colors: Int, bpc: Int): ByteArray {
        if (predictor <= 1 || columns <= 0) return data
        val bpp = (colors.coerceAtLeast(1) * bpc.coerceAtLeast(1) + 7) / 8
        val rowBytes = (columns * colors.coerceAtLeast(1) * bpc.coerceAtLeast(1) + 7) / 8
        if (rowBytes <= 0) return data
        if (predictor == 2) {
            val out = data.copyOf()
            var row = 0
            while (row < out.size) {
                val end = min(out.size, row + rowBytes)
                for (j in (row + bpp) until end) {
                    out[j] = ((out[j].toInt() and 0xFF) + (out[j - bpp].toInt() and 0xFF)).toByte()
                }
                row += rowBytes
            }
            return out
        }
        if (predictor in 10..15) {
            val stride = rowBytes + 1
            val out = ByteArrayOutputStream(data.size)
            val prev = ByteArray(rowBytes)
            var off = 0
            while (off < data.size) {
                val filter = data[off].toInt() and 0xFF
                val end = min(data.size, off + stride)
                val len = (end - (off + 1)).coerceAtLeast(0)
                val cur = ByteArray(len)
                for (j in 0 until len) {
                    val rawB = data[off + 1 + j].toInt() and 0xFF
                    val left = if (j >= bpp) (cur[j - bpp].toInt() and 0xFF) else 0
                    val up = if (j < prev.size) (prev[j].toInt() and 0xFF) else 0
                    val upLeft = if (j >= bpp && j - bpp < prev.size) (prev[j - bpp].toInt() and 0xFF) else 0
                    val v = when (filter) {
                        0 -> rawB
                        1 -> rawB + left
                        2 -> rawB + up
                        3 -> rawB + ((left + up) / 2)
                        4 -> rawB + paeth(left, up, upLeft)
                        else -> rawB
                    }
                    cur[j] = (v and 0xFF).toByte()
                }
                out.write(cur)
                prev.fill(0)
                System.arraycopy(cur, 0, prev, 0, min(cur.size, prev.size))
                off += stride
            }
            return out.toByteArray()
        }
        return data
    }

    internal fun decodeStreamBytes(dictHead: String, raw: ByteArray): ByteArray? {
        val fIdx = dictHead.indexOf("/Filter")
        val chain = mutableListOf<String>()
        if (fIdx >= 0) {
            val after = dictHead.substring(fIdx + 7).trimStart()
            val slice = if (after.startsWith("[")) after.substring(1, after.indexOf(']').let { if (it < 0) after.length else it })
            else after.takeWhile { !it.isWhitespace() && it != '>' && it != '[' && it != ']' }
            Regex("/([A-Za-z0-9]+)").findAll(slice).forEach { m ->
                when (m.groupValues[1]) {
                    "FlateDecode", "Fl" -> chain.add("FlateDecode")
                    "ASCII85Decode", "A85" -> chain.add("ASCII85Decode")
                    "ASCIIHexDecode", "AHx" -> chain.add("ASCIIHexDecode")
                    "DCTDecode", "JPXDecode", "JBIG2Decode", "CCITTFaxDecode", "LZWDecode" -> return null
                }
            }
        }
        var cur = raw
        for (f in chain) {
            cur = when (f) {
                "ASCIIHexDecode" -> decodeAsciiHex(cur)
                "ASCII85Decode" -> decodeAscii85(cur) ?: return null
                "FlateDecode" -> {
                    val inflated = inflateZlib(cur) ?: return null
                    val pred = Regex("/Predictor\\s+(\\d+)").find(dictHead)?.groupValues?.get(1)?.toIntOrNull() ?: 1
                    val cols = Regex("/Columns\\s+(\\d+)").find(dictHead)?.groupValues?.get(1)?.toIntOrNull() ?: 1
                    val colors = Regex("/Colors\\s+(\\d+)").find(dictHead)?.groupValues?.get(1)?.toIntOrNull() ?: 1
                    val bpc = Regex("/BitsPerComponent\\s+(\\d+)").find(dictHead)?.groupValues?.get(1)?.toIntOrNull() ?: 8
                    unpredictStream(inflated, pred, cols, colors, bpc)
                }
                else -> cur
            }
        }
        return cur
    }

    private fun decompressStream(body: String): ByteArray? {
        var search = 0
        var kwPos = -1
        while (true) {
            val idx = body.indexOf("stream", search)
            if (idx < 0) break
            val isEnd = idx >= 3 && body.substring(idx - 3, idx) == "end"
            val after = body.getOrNull(idx + 6)
            if (!isEnd && (after == '\r' || after == '\n' || after == ' ')) {
                kwPos = idx
                break
            }
            search = idx + 6
        }
        if (kwPos < 0) return null
        val dictHead = body.substring(0, kwPos)
        var start = kwPos + 6
        if (start + 1 < body.length && body[start] == '\r' && body[start + 1] == '\n') start += 2
        else if (start < body.length && (body[start] == '\n' || body[start] == '\r')) start += 1
        val endIdx = body.indexOf("endstream", start)
        if (endIdx < 0) return null
        var end = endIdx
        if (end > start && body[end - 1] == '\n') end--
        if (end > start && body[end - 1] == '\r') end--
        return decodeStreamBytes(dictHead, body.substring(start, end).toByteArray(latin1))
    }

    private fun hexToBytes(hex: String): ByteArray {
        val clean = hex.filter { it in '0'..'9' || it in 'a'..'f' || it in 'A'..'F' }
        val out = ByteArray((clean.length + 1) / 2)
        var i = 0
        var o = 0
        while (i < clean.length) {
            val hi = Character.digit(clean[i], 16)
            val lo = if (i + 1 < clean.length) Character.digit(clean[i + 1], 16) else 0
            out[o++] = ((hi shl 4) or lo).toByte()
            i += 2
        }
        return out
    }

    private fun bytesToUnicode(bytes: ByteArray): String {
        if (bytes.size >= 2 && (bytes[0].toInt() and 0xFF) == 0xFE && (bytes[1].toInt() and 0xFF) == 0xFF) {
            return String(bytes, 2, bytes.size - 2, Charsets.UTF_16BE)
        }
        if (bytes.size >= 2 && bytes.size % 2 == 0) {
            val str = String(bytes, Charsets.UTF_16BE)
            if (str.all { it.code >= 0x20 || it == '\t' || it == '\n' || it == '\r' }) return str
        }
        return String(bytes, latin1)
    }

    private fun parseToUnicodeCMap(data: ByteArray): Map<Int, String> {
        val text = String(data, latin1)
        val map = mutableMapOf<Int, String>()
        val hexRe = Regex("<([0-9A-Fa-f\\s]+)>")
        Regex("beginbfchar([\\s\\S]*?)endbfchar").findAll(text).forEach { m ->
            val hs = hexRe.findAll(m.groupValues[1]).map { it.groupValues[1].trim() }.toList()
            var i = 0
            while (i + 1 < hs.size) {
                val code = hs[i].toIntOrNull(16)
                if (code != null) {
                    val dec = bytesToUnicode(hexToBytes(hs[i + 1]))
                    if (dec.isNotEmpty()) map[code] = dec
                }
                i += 2
            }
        }
        Regex("beginbfrange([\\s\\S]*?)endbfrange").findAll(text).forEach { m ->
            for (line in m.groupValues[1].lines()) {
                val hs = hexRe.findAll(line).map { it.groupValues[1].trim() }.toList()
                if (hs.size >= 3) {
                    val lo = hs[0].toIntOrNull(16) ?: continue
                    val hi = hs[1].toIntOrNull(16) ?: continue
                    if (line.contains('[')) {
                        for (idx in 2 until hs.size) {
                            val code = lo + (idx - 2)
                            if (code > hi) break
                            val dec = bytesToUnicode(hexToBytes(hs[idx]))
                            if (dec.isNotEmpty()) map[code] = dec
                        }
                    } else {
                        var dst = hs[2].toIntOrNull(16) ?: continue
                        for (code in lo..min(hi, lo + 256)) {
                            map[code] = dst.toChar().toString()
                            dst++
                        }
                    }
                }
            }
        }
        return map
    }

    private fun collectPageCMap(objs: Map<Int, String>, pageBody: String): Map<Int, String> {
        val merged = mutableMapOf<Int, String>()
        val resStr = parseRef(pageBody, "/Resources")?.let { objs[it] } ?: pageBody
        val fontStr = parseRef(resStr, "/Font")?.let { objs[it] } ?: resStr
        Regex("(\\d+)\\s+0\\s+R").findAll(fontStr).forEach { m ->
            val fid = m.groupValues[1].toIntOrNull() ?: return@forEach
            val fbody = objs[fid] ?: return@forEach
            val tuId = parseRef(fbody, "/ToUnicode") ?: return@forEach
            val tuBody = objs[tuId] ?: return@forEach
            decompressStream(tuBody)?.let { merged.putAll(parseToUnicodeCMap(it)) }
        }
        return merged
    }

    private fun decodeLiteralString(src: String, openParen: Int): Pair<String, Int> {
        val out = ByteArrayOutputStream()
        var i = openParen + 1
        var depth = 1
        while (i < src.length && depth > 0) {
            val ch = src[i]
            if (ch == '\\' && i + 1 < src.length) {
                val nxt = src[i + 1]
                when (nxt) {
                    'n' -> { out.write('\n'.code); i += 2 }
                    'r' -> { out.write('\r'.code); i += 2 }
                    't' -> { out.write('\t'.code); i += 2 }
                    'b' -> { out.write(8); i += 2 }
                    'f' -> { out.write(12); i += 2 }
                    '(', ')', '\\' -> { out.write(nxt.code); i += 2 }
                    '\r' -> { i += if (src.getOrNull(i + 2) == '\n') 3 else 2 }
                    '\n' -> { i += 2 }
                    in '0'..'7' -> {
                        var v = nxt - '0'
                        var adv = 2
                        for (k in 0..1) {
                            val d = src.getOrNull(i + 2 + k)
                            if (d != null && d in '0'..'7') { v = v * 8 + (d - '0'); adv++ } else break
                        }
                        out.write(v and 0xFF); i += adv
                    }
                    else -> { out.write(nxt.code); i += 2 }
                }
            } else if (ch == '(') {
                depth++; out.write(ch.code); i++
            } else if (ch == ')') {
                depth--; if (depth > 0) out.write(ch.code); i++
            } else {
                out.write(ch.code and 0xFF); i++
            }
        }
        val raw = out.toByteArray()
        val decoded = if (raw.size >= 2 && (raw[0].toInt() and 0xFF) == 0xFE && (raw[1].toInt() and 0xFF) == 0xFF) {
            bytesToUnicode(raw)
        } else {
            String(raw, latin1)
        }
        return decoded to i
    }

    private fun decodeHexWithCMap(hex: String, cmap: Map<Int, String>): String {
        val raw = hexToBytes(hex)
        if (raw.size >= 2 && (raw[0].toInt() and 0xFF) == 0xFE && (raw[1].toInt() and 0xFF) == 0xFF) {
            return bytesToUnicode(raw)
        }
        if (cmap.isNotEmpty()) {
            val sb = StringBuilder()
            val useTwo = cmap.keys.any { it > 0xFF } && raw.size % 2 == 0
            var i = 0
            while (i < raw.size) {
                if (useTwo && i + 1 < raw.size) {
                    val code = ((raw[i].toInt() and 0xFF) shl 8) or (raw[i + 1].toInt() and 0xFF)
                    val mapped = cmap[code]
                    if (mapped != null) { sb.append(mapped); i += 2; continue }
                }
                val b = raw[i].toInt() and 0xFF
                sb.append(cmap[b] ?: if (b >= 0x20) b.toChar().toString() else "")
                i++
            }
            return sb.toString()
        }
        return raw.map { it.toInt() and 0xFF }.filter { it >= 0x20 || it == 10 || it == 13 || it == 9 }.map { it.toChar() }.joinToString("")
    }

    private fun extractTextFromStream(content: ByteArray, cmap: Map<Int, String>): String {
        val src = String(content, latin1)
        val n = src.length
        val out = StringBuilder()
        var inBt = false
        var lastTmY: Double? = null
        val ops = mutableListOf<Any>() // String (text), Double (num), List<Any> (array)
        var i = 0

        fun applyCMapLiteral(s: String): String =
            if (cmap.isEmpty()) s else buildString { for (c in s) append(cmap[c.code] ?: c) }

        while (i < n) {
            val ch = src[i]
            if (ch.isWhitespace()) { i++; continue }
            if (ch == '%') { while (i < n && src[i] != '\n' && src[i] != '\r') i++; continue }
            if (ch == '(') {
                val (s, nxt) = decodeLiteralString(src, i)
                ops.add(applyCMapLiteral(s))
                i = nxt
                continue
            }
            if (ch == '<') {
                if (src.getOrNull(i + 1) == '<') {
                    i += 2; var d = 1
                    while (i + 1 < n && d > 0) {
                        if (src[i] == '<' && src[i + 1] == '<') { d++; i += 2 }
                        else if (src[i] == '>' && src[i + 1] == '>') { d--; i += 2 }
                        else i++
                    }
                    continue
                }
                val end = src.indexOf('>', i + 1).let { if (it < 0) n else it }
                ops.add(decodeHexWithCMap(src.substring(i + 1, end), cmap))
                i = min(n, end + 1)
                continue
            }
            if (ch == '[') {
                i++
                val items = mutableListOf<Any>()
                while (i < n && src[i] != ']') {
                    val c2 = src[i]
                    when {
                        c2.isWhitespace() -> i++
                        c2 == '(' -> { val (s, nxt) = decodeLiteralString(src, i); items.add(applyCMapLiteral(s)); i = nxt }
                        c2 == '<' -> {
                            val end = src.indexOf('>', i + 1).let { if (it < 0) n else it }
                            items.add(decodeHexWithCMap(src.substring(i + 1, end), cmap))
                            i = min(n, end + 1)
                        }
                        else -> {
                            val st = i
                            while (i < n && !src[i].isWhitespace() && src[i] !in charArrayOf(']', '(', '<', '[')) i++
                            src.substring(st, i).toDoubleOrNull()?.let { items.add(it) }
                        }
                    }
                }
                if (i < n && src[i] == ']') i++
                ops.add(items)
                continue
            }
            if (ch == '/') {
                i++
                while (i < n && !src[i].isWhitespace() && src[i] !in charArrayOf('/', '[', ']', '<', '>', '(', ')')) i++
                continue
            }
            val st = i
            while (i < n && !src[i].isWhitespace() && src[i] !in charArrayOf('/', '[', ']', '<', '>', '(', ')', '%')) i++
            val word = src.substring(st, i)
            val num = word.toDoubleOrNull()
            if (num != null) {
                ops.add(num)
            } else {
                when (word) {
                    "BT" -> { inBt = true; lastTmY = null }
                    "ET" -> { if (inBt && out.isNotEmpty() && out.last() != '\n') out.append('\n'); inBt = false }
                    "Tj" -> if (inBt) (ops.lastOrNull() as? String)?.let { out.append(it) }
                    "TJ" -> if (inBt) {
                        @Suppress("UNCHECKED_CAST")
                        (ops.lastOrNull() as? List<Any>)?.forEach { item ->
                            when (item) {
                                is String -> out.append(item)
                                is Double -> if (item < -180.0 && out.isNotEmpty() && out.last() != ' ' && out.last() != '\n') out.append(' ')
                            }
                        }
                    }
                    "'", "\"" -> if (inBt) {
                        if (out.isNotEmpty() && out.last() != '\n') out.append('\n')
                        (ops.lastOrNull() as? String)?.let { out.append(it) }
                    }
                    "T*" -> if (inBt && out.isNotEmpty() && out.last() != '\n') out.append('\n')
                    "Td", "TD" -> if (inBt && ops.size >= 2) {
                        val tx = ops[ops.size - 2] as? Double
                        val ty = ops[ops.size - 1] as? Double
                        if (tx != null && ty != null) {
                            if (abs(ty) > 1.0 && out.isNotEmpty() && out.last() != '\n') out.append('\n')
                            else if (abs(tx) > 2.0 && out.isNotEmpty() && out.last() != ' ' && out.last() != '\n') out.append(' ')
                        }
                    }
                    "Tm" -> if (inBt && ops.size >= 6) {
                        val ty = ops[ops.size - 1] as? Double
                        if (ty != null) {
                            lastTmY?.let { prev ->
                                if (abs(ty - prev) > 2.0 && out.isNotEmpty() && out.last() != '\n') out.append('\n')
                                else if (out.isNotEmpty() && out.last() != ' ' && out.last() != '\n') out.append(' ')
                            }
                            lastTmY = ty
                        }
                    }
                }
                ops.clear()
            }
        }
        return out.toString().lines().map { it.trim().replace(Regex("\\s+"), " ") }.filter { it.isNotEmpty() }.joinToString("\n")
    }

    private fun collectContentIds(objs: Map<Int, String>, pageBody: String): List<Int> {
        val idx = pageBody.indexOf("/Contents")
        if (idx < 0) return emptyList()
        val after = pageBody.substring(idx + 9).trimStart()
        if (after.startsWith("[")) {
            val end = after.indexOf(']').let { if (it < 0) after.length else it }
            return Regex("(\\d+)\\s+0\\s+R").findAll(after.substring(1, end)).mapNotNull { it.groupValues[1].toIntOrNull() }.toList()
        }
        val cid = parseRef(pageBody, "/Contents") ?: return emptyList()
        val target = objs[cid]?.trimStart() ?: return listOf(cid)
        if (target.startsWith("[")) {
            val end = target.indexOf(']').let { if (it < 0) target.length else it }
            val arr = Regex("(\\d+)\\s+0\\s+R").findAll(target.substring(1, end)).mapNotNull { it.groupValues[1].toIntOrNull() }.toList()
            if (arr.isNotEmpty()) return arr
        }
        return listOf(cid)
    }

    private fun collectXObjectRefs(objs: Map<Int, String>, holderBody: String): Map<String, Int> {
        val map = mutableMapOf<String, Int>()
        val resStr = parseRef(holderBody, "/Resources")?.let { objs[it] } ?: holderBody
        val xStr = parseRef(resStr, "/XObject")?.let { objs[it] } ?: run {
            val pos = resStr.indexOf("/XObject")
            if (pos < 0) return map
            val after = resStr.substring(pos + 8)
            after.substring(0, after.indexOf(">>").let { if (it < 0) after.length else it })
        }
        Regex("(/[A-Za-z0-9_.-]+)\\s+(\\d+)\\s+0\\s+R").findAll(xStr).forEach { m ->
            m.groupValues[2].toIntOrNull()?.let { map[m.groupValues[1]] = it }
        }
        return map
    }

    private fun extractStreamAndForms(
        objs: Map<Int, String>,
        holderBody: String,
        content: ByteArray,
        cmap: Map<Int, String>,
        visited: MutableSet<Int>,
        depth: Int
    ): String {
        val parts = mutableListOf<String>()
        val main = extractTextFromStream(content, cmap)
        if (main.isNotEmpty()) parts.add(main)
        if (depth < 8) {
            val xobjs = collectXObjectRefs(objs, holderBody)
            if (xobjs.isNotEmpty()) {
                val cs = String(content, latin1)
                Regex("(/[A-Za-z0-9_.-]+)\\s+Do\\b").findAll(cs).forEach { m ->
                    val xid = xobjs[m.groupValues[1]] ?: return@forEach
                    if (!visited.add(xid)) return@forEach
                    val xbody = objs[xid] ?: return@forEach
                    if (xbody.take(320).contains("/Form")) {
                        decompressStream(xbody)?.let { xc ->
                            val xcmap = cmap.toMutableMap().apply { putAll(collectPageCMap(objs, xbody)) }
                            val sub = extractStreamAndForms(objs, xbody, xc, xcmap, visited, depth + 1)
                            if (sub.isNotEmpty()) parts.add(sub)
                        }
                    }
                }
            }
        }
        return parts.joinToString("\n")
    }

    /** Extracts UTF-8 page-by-page text from any PDF 1.4–1.7 binary (FlateDecode + PNG Predictor, ASCII85, /ObjStm, /ToUnicode & Form XObjects). */
    fun extractPagesText(bytes: ByteArray): List<Pair<Int, String>> {
        val objs = parseObjects(bytes)
        val pageIds = findPageIds(objs)
        return pageIds.mapIndexed { idx, pid ->
            val pbody = objs[pid] ?: ""
            val cmap = collectPageCMap(objs, pbody)
            val combined = ByteArrayOutputStream()
            for (cid in collectContentIds(objs, pbody)) {
                val cbody = objs[cid] ?: continue
                decompressStream(cbody)?.let { combined.write(it); combined.write('\n'.code) }
            }
            (idx + 1) to extractStreamAndForms(objs, pbody, combined.toByteArray(), cmap, mutableSetOf(), 0)
        }
    }

    private fun extractInfoField(dict: String, key: String): String {
        var search = 0
        var matchedPos = -1
        while (true) {
            val idx = dict.indexOf(key, search)
            if (idx < 0) break
            val after = dict.getOrNull(idx + key.length)
            if (after != null && (after.isWhitespace() || after == '(' || after == '<')) {
                matchedPos = idx
                break
            }
            search = idx + key.length
        }
        if (matchedPos < 0) return ""
        var i = matchedPos + key.length
        while (i < dict.length && dict[i].isWhitespace()) i++
        return when (dict.getOrNull(i)) {
            '(' -> decodeLiteralString(dict, i).first
            '<' -> {
                val end = dict.indexOf('>', i + 1).let { if (it < 0) dict.length else it }
                bytesToUnicode(hexToBytes(dict.substring(i + 1, end)))
            }
            else -> ""
        }
    }

    fun readMetadata(bytes: ByteArray): PdfMetadataInfo {
        val objs = parseObjects(bytes)
        val pageCount = findPageIds(objs).size
        val tail = String(bytes, max(0, bytes.size - 4096), min(bytes.size, 4096), latin1)
        val lastInfoPos = tail.lastIndexOf("/Info")
        val infoId = (if (lastInfoPos >= 0) parseRef(tail.substring(lastInfoPos), "/Info") else null)
            ?: objs.entries.firstOrNull { (_, body) ->
                val h = body.take(300)
                (h.contains("/Author") || h.contains("/Producer") || h.contains("/Creator")) &&
                    !h.contains("/Type /Page") && !h.contains("/Type /Catalog")
            }?.key
        val body = infoId?.let { objs[it] } ?: return PdfMetadataInfo(pageCount = pageCount)
        return PdfMetadataInfo(
            title = extractInfoField(body, "/Title"),
            author = extractInfoField(body, "/Author"),
            subject = extractInfoField(body, "/Subject"),
            keywords = extractInfoField(body, "/Keywords"),
            creator = extractInfoField(body, "/Creator"),
            producer = extractInfoField(body, "/Producer"),
            pageCount = pageCount
        )
    }

    fun splitPages(bytes: ByteArray): List<Pair<Int, ByteArray>> {
        val count = findPageIds(parseObjects(bytes)).size
        return (1..count).map { p -> p to organizePages(bytes, listOf(PdfPageRemapOp(p, 0))) }
    }

    fun diffPdfBytes(v1: ByteArray, v2: ByteArray): List<PdfPageTextDiff> {
        val p1 = extractPagesText(v1)
        val p2 = extractPagesText(v2)
        val maxPages = max(p1.size, p2.size)
        return (0 until maxPages).map { i ->
            PdfDiffEngine.diffPageText(p1.getOrNull(i)?.second ?: "", p2.getOrNull(i)?.second ?: "", i + 1)
        }
    }

    fun auditPdfBytes(bytes: ByteArray, denyTerms: List<String> = emptyList()): PdfAuditReport {
        val meta = readMetadata(bytes)
        val pages = extractPagesText(bytes)
        val stats = mutableListOf<PdfPageStatFinding>()
        val leaks = mutableListOf<PdfPageBlindLeak>()
        var decErrs = 0
        for ((pageNum, txt) in pages) {
            for (f in ScientificaEngine.runStatCheck(txt)) {
                if (f.status == "decisionError") decErrs++
                stats.add(PdfPageStatFinding(pageNum, f))
            }
            for (l in ScientificaEngine.auditDoubleBlind(txt, denyTerms)) {
                leaks.add(PdfPageBlindLeak(pageNum, l))
            }
        }
        val metaLeaks = mutableListOf<String>()
        if (meta.author.isNotBlank()) metaLeaks.add("PDF /Author metadata populated: '${meta.author.trim()}'")
        return PdfAuditReport(pages.size, meta, stats, decErrs, leaks, metaLeaks)
    }

    // -----------------------------------------------------------------------
    // 7. Pure-Kotlin AcroForms, PDF /Outlines Bookmarks, Optimizer & Preflight
    // -----------------------------------------------------------------------

    data class PdfAcroFormField(
        val objectId: Int,
        val name: String,
        val fieldType: String,
        val value: String,
        val readOnly: Boolean
    )

    data class PdfOutlineEntry(val title: String, val page: Int)

    data class PdfOptimizeSummary(
        val originalBytes: Int,
        val optimizedBytes: Int,
        val savedBytes: Int,
        val savedPercent: Double,
        val removedObjects: Int,
        val compressedStreams: Int
    )

    data class PdfPreflightCheck(val code: String, val title: String, val severity: String, val detail: String)

    data class PdfPreflightReport(
        val profile: String,
        val passed: Boolean,
        val failCount: Int,
        val warnCount: Int,
        val pageCount: Int,
        val fileBytes: Int,
        val checks: List<PdfPreflightCheck>
    )

    fun inspectAcroFormFields(bytes: ByteArray): List<PdfAcroFormField> {
        val objs = parseObjects(bytes)
        val out = mutableListOf<PdfAcroFormField>()
        val seen = mutableSetOf<String>()
        for ((oid, body) in objs) {
            val h = body.take(1024)
            if (!h.contains("/FT") && !h.contains("/Widget")) continue
            val name = extractInfoField(body, "/T")
            if (name.isEmpty() || !seen.add(name)) continue
            val fType = when {
                h.contains("/Tx") -> "text"
                h.contains("/Btn") -> "checkbox"
                h.contains("/Ch") -> "choice"
                else -> "unknown"
            }
            val value = if (fType == "checkbox") {
                if (h.contains("/V /Yes") || h.contains("/V/Yes") || h.contains("/AS /Yes") || h.contains("/V /On")) "true" else "false"
            } else {
                extractInfoField(body, "/V")
            }
            val ff = Regex("/Ff\\s+(\\d+)").find(h)?.groupValues?.get(1)?.toIntOrNull() ?: 0
            out.add(PdfAcroFormField(oid, name, fType, value, (ff and 1) != 0))
        }
        return out
    }

    fun fillAcroForm(bytes: ByteArray, values: Map<String, String>, flatten: Boolean = false): ByteArray {
        val objs = parseObjects(bytes)
        val rootId = findCatalogId(objs)
        val maxId = objs.keys.maxOrNull() ?: 1
        val fields = inspectAcroFormFields(bytes)
        val updates = mutableMapOf<Int, String>()
        for (f in fields) {
            val body = objs[f.objectId] ?: continue
            val newVal = values[f.name]
            var next = if (newVal != null) {
                if (f.fieldType == "checkbox") {
                    val on = newVal.lowercase(Locale.US) in setOf("true", "1", "yes", "on")
                    val st = if (on) "/Yes" else "/Off"
                    injectEntry(injectEntry(body, "/V", st), "/AS", st)
                } else {
                    injectEntry(body, "/V", "(${escPdf(newVal)})")
                }
            } else {
                if (!flatten) continue
                body
            }
            if (flatten) {
                val ff = (Regex("/Ff\\s+(\\d+)").find(next)?.groupValues?.get(1)?.toIntOrNull() ?: 0) or 1
                next = injectEntry(next, "/Ff", ff.toString())
            }
            updates[f.objectId] = next
        }
        objs[rootId]?.let { cat ->
            parseRef(cat, "/AcroForm")?.let { afId ->
                objs[afId]?.let { af -> updates[afId] = injectEntry(af, "/NeedAppearances", "true") }
            }
        }
        return finalizeUpdates(bytes, objs, updates, rootId, null, maxId + 1)
    }

    fun readOutlines(bytes: ByteArray): List<PdfOutlineEntry> {
        val objs = parseObjects(bytes)
        val rootId = findCatalogId(objs)
        val pageMap = findPageIds(objs).mapIndexed { idx, pid -> pid to (idx + 1) }.toMap()
        val outlinesId = objs[rootId]?.let { parseRef(it, "/Outlines") } ?: return emptyList()
        var cur = objs[outlinesId]?.let { parseRef(it, "/First") }
        val visited = mutableSetOf<Int>()
        val entries = mutableListOf<PdfOutlineEntry>()
        while (cur != null && visited.add(cur)) {
            val body = objs[cur] ?: break
            val title = extractInfoField(body, "/Title")
            var pageNum = 1
            val destPos = body.indexOf("/Dest").let { if (it >= 0) it else body.indexOf("/D ") }
            if (destPos >= 0) {
                val slice = body.substring(destPos, min(body.length, destPos + 96))
                for (m in Regex("(\\d+)\\s+0\\s+R").findAll(slice)) {
                    val pid = m.groupValues[1].toIntOrNull() ?: continue
                    val p = pageMap[pid]
                    if (p != null) { pageNum = p; break }
                }
            }
            if (title.isNotEmpty()) entries.add(PdfOutlineEntry(title, pageNum))
            cur = parseRef(body, "/Next")
        }
        return entries
    }

    fun embedOutlines(bytes: ByteArray, entries: List<PdfOutlineEntry>): ByteArray {
        require(entries.isNotEmpty()) { "Provide at least one bookmark entry." }
        val objs = parseObjects(bytes)
        val rootId = findCatalogId(objs)
        val pageIds = findPageIds(objs)
        require(pageIds.isNotEmpty()) { "No /Page objects found." }
        var nextId = (objs.keys.maxOrNull() ?: 1) + 1
        val outlinesRootId = nextId++
        val itemIds = entries.map { nextId++ }
        val updates = mutableMapOf<Int, String>()
        entries.forEachIndexed { idx, entry ->
            val pIdx = (entry.page - 1).coerceIn(0, pageIds.lastIndex)
            val prevPart = if (idx > 0) " /Prev ${itemIds[idx - 1]} 0 R" else ""
            val nextPart = if (idx + 1 < entries.size) " /Next ${itemIds[idx + 1]} 0 R" else ""
            updates[itemIds[idx]] = "<< /Title (${escPdf(entry.title)}) /Parent $outlinesRootId 0 R$prevPart$nextPart /Dest [ ${pageIds[pIdx]} 0 R /Fit ] >>"
        }
        updates[outlinesRootId] = "<< /Type /Outlines /First ${itemIds.first()} 0 R /Last ${itemIds.last()} 0 R /Count ${entries.size} >>"
        val cat = objs.getValue(rootId)
        updates[rootId] = injectEntry(injectEntry(cat, "/Outlines", "$outlinesRootId 0 R"), "/PageMode", "/UseOutlines")
        return finalizeUpdates(bytes, objs, updates, rootId, null, nextId)
    }

    fun optimizePdf(bytes: ByteArray, stripMetadata: Boolean = false): Pair<ByteArray, PdfOptimizeSummary> {
        val originalBytes = bytes.size
        val objs = parseObjects(bytes)
        val rootId = findCatalogId(objs)
        val tail = String(bytes, max(0, bytes.size - 4096), min(bytes.size, 4096), latin1)
        val infoId = if (stripMetadata) null else tail.lastIndexOf("/Info").takeIf { it >= 0 }?.let { parseRef(tail.substring(it), "/Info") }
        val reachable = mutableSetOf<Int>()
        val queue = ArrayDeque<Int>().apply {
            addLast(rootId)
            if (infoId != null) addLast(infoId)
        }
        val refRe = Regex("(\\d+)\\s+0\\s+R")
        while (queue.isNotEmpty()) {
            val id = queue.removeFirst()
            if (!reachable.add(id)) continue
            val body = objs[id] ?: continue
            val head = body.indexOf("stream").let { if (it >= 0) body.substring(0, it) else body }
            refRe.findAll(head).forEach { m ->
                val child = m.groupValues[1].toIntOrNull() ?: return@forEach
                if (child in objs && child !in reachable) queue.addLast(child)
            }
        }
        val removed = (objs.size - reachable.size).coerceAtLeast(0)
        val outObjs = sortedMapOf<Int, ByteArray>()
        var compressedStreams = 0
        for (id in reachable) {
            val body = objs[id] ?: continue
            val h = body.take(300)
            if (h.contains("/ObjStm") || h.contains("/XRef")) continue
            val stIdx = body.indexOf("stream")
            if (stIdx >= 0 && !(stIdx >= 3 && body.substring(stIdx - 3, stIdx) == "end")) {
                val dictPart = body.substring(0, stIdx)
                if (!dictPart.contains("/Filter")) {
                    var start = stIdx + 6
                    if (start + 1 < body.length && body[start] == '\r' && body[start + 1] == '\n') start += 2
                    else if (start < body.length && (body[start] == '\n' || body[start] == '\r')) start += 1
                    val endIdx = body.indexOf("endstream", start)
                    if (endIdx > start + 128) {
                        var end = endIdx
                        if (end > start && body[end - 1] == '\n') end--
                        if (end > start && body[end - 1] == '\r') end--
                        val payload = body.substring(start, end).toByteArray(latin1)
                        val deflater = java.util.zip.Deflater(java.util.zip.Deflater.BEST_COMPRESSION)
                        deflater.setInput(payload); deflater.finish()
                        val compOut = ByteArrayOutputStream()
                        val buf = ByteArray(2048)
                        while (!deflater.finished()) { val n = deflater.deflate(buf); compOut.write(buf, 0, n) }
                        deflater.end()
                        val comp = compOut.toByteArray()
                        if (comp.size + 24 < payload.size) {
                            val d2 = injectEntry(injectEntry(dictPart, "/Filter", "/FlateDecode"), "/Length", comp.size.toString())
                            val rebuilt = ByteArrayOutputStream()
                            rebuilt.write(d2.toByteArray(latin1))
                            rebuilt.write("\nstream\n".toByteArray(latin1))
                            rebuilt.write(comp)
                            rebuilt.write("\nendstream".toByteArray(latin1))
                            outObjs[id] = rebuilt.toByteArray()
                            compressedStreams++
                            continue
                        }
                    }
                }
            }
            outObjs[id] = body.toByteArray(latin1)
        }
        val outBytes = serializeObjects(outObjs, rootId, infoId?.takeIf { it in outObjs })
        val saved = originalBytes - outBytes.size
        val pct = if (originalBytes > 0) saved * 100.0 / originalBytes else 0.0
        return outBytes to PdfOptimizeSummary(originalBytes, outBytes.size, saved, pct, removed, compressedStreams)
    }

    private val standard14Fonts = setOf(
        "Courier", "Courier-Bold", "Courier-Oblique", "Courier-BoldOblique",
        "Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique",
        "Times-Roman", "Times-Bold", "Times-Italic", "Times-BoldItalic",
        "Symbol", "ZapfDingbats"
    )

    fun preflightPdf(bytes: ByteArray, profile: String = "general"): PdfPreflightReport {
        val prof = profile.trim().lowercase(Locale.US).ifEmpty { "general" }
        val objs = parseObjects(bytes)
        val pageIds = findPageIds(objs)
        val checks = mutableListOf<PdfPreflightCheck>()

        val encrypted = String(bytes, latin1).contains("/Encrypt")
        checks.add(PdfPreflightCheck("ENCRYPT", "No PDF Encryption", if (encrypted) "fail" else "pass", if (encrypted) "Contains /Encrypt dictionary." else "Unencrypted PDF."))

        val activeKws = listOf("/JavaScript", "/JS ", "/Launch", "/OpenAction", "/AA ")
        val activeHits = objs.values.flatMap { b -> val h = b.take(512); activeKws.filter { h.contains(it) } }.distinct()
        checks.add(PdfPreflightCheck("ACTIVE_CONTENT", "No JavaScript / OpenAction", if (activeHits.isEmpty()) "pass" else "fail", if (activeHits.isEmpty()) "Zero active triggers." else "Found: ${activeHits.joinToString()}"))

        val unembedded = mutableListOf<String>()
        var fontCount = 0
        for (body in objs.values) {
            val h = body.take(800)
            if (!h.contains("/Type /Font") && !h.contains("/Type/Font")) continue
            fontCount++
            val bf = Regex("/BaseFont\\s*/([A-Za-z0-9_+.-]+)").find(h)?.groupValues?.get(1) ?: ""
            if (bf.isEmpty() || bf in standard14Fonts) continue
            val fdId = parseRef(h, "/FontDescriptor")
            val embedded = (fdId != null && (objs[fdId]?.contains("/FontFile") == true)) || h.contains("/FontFile") || h.contains("/DescendantFonts")
            if (!embedded) unembedded.add(bf)
        }
        checks.add(PdfPreflightCheck(
            "FONTS_EMBEDDED",
            "Font Embedding Compliance",
            if (unembedded.isEmpty()) "pass" else if (prof == "ieee") "fail" else "warn",
            if (unembedded.isEmpty()) "All $fontCount font(s) Standard-14 or embedded." else "Unembedded: ${unembedded.joinToString()}"
        ))

        val editableForms = inspectAcroFormFields(bytes).count { !it.readOnly }
        checks.add(PdfPreflightCheck(
            "ACROFORM_FLATTENED",
            "Interactive Forms Flattened",
            if (editableForms == 0) "pass" else if (prof == "nih" || prof == "ieee") "fail" else "warn",
            if (editableForms == 0) "No editable AcroForm fields." else "$editableForms editable field(s) should be flattened."
        ))

        val maxMb = when (prof) { "nih" -> 10; "nature" -> 30; "ieee" -> 40; else -> 25 }
        val sizeOk = bytes.size <= maxMb * 1024 * 1024
        checks.add(PdfPreflightCheck("FILE_SIZE_BUDGET", "File Size ≤ $maxMb MB", if (sizeOk) "pass" else "fail", String.format(Locale.US, "%.2f MB (%d B)", bytes.size / 1048576.0, bytes.size)))

        val audit = auditPdfBytes(bytes)
        val blindCount = audit.blindLeaks.size + audit.metadataLeaks.size
        checks.add(PdfPreflightCheck(
            "DOUBLE_BLIND",
            "Double-Blind Identity Hygiene",
            if (blindCount == 0) "pass" else if (prof == "blind") "fail" else "warn",
            "$blindCount text/metadata identity leak(s)."
        ))
        checks.add(PdfPreflightCheck(
            "STATCHECK",
            "In-PDF Statistical Reporting (statcheck)",
            if (audit.decisionErrors == 0) "pass" else if (prof == "nature" || prof == "blind") "fail" else "warn",
            "${audit.statcheckFindings.size} test(s) checked, ${audit.decisionErrors} decision error(s)."
        ))

        val fails = checks.count { it.severity == "fail" }
        val warns = checks.count { it.severity == "warn" }
        return PdfPreflightReport(prof, fails == 0, fails, warns, pageIds.size, bytes.size, checks)
    }

    // -----------------------------------------------------------------------
    // Ligature/De-Hyphenation Normalizer, Auto-TOC & Camera-Ready Report PDF
    // -----------------------------------------------------------------------

    private val canonicalHeadings = setOf(
        "abstract", "introduction", "background", "related work", "literature review",
        "methods", "methodology", "materials and methods", "experimental setup", "experiments",
        "results", "results and discussion", "discussion", "limitations",
        "conclusion", "conclusions", "ethics statement", "broader impact",
        "acknowledgments", "acknowledgements", "funding", "data availability",
        "code availability", "references", "bibliography", "appendix", "supplementary material"
    )

    private val numberedHeadingRe = Regex("""^(?:\d{1,2}(?:\.\d{1,2}){0,2}|[IVX]{1,4}|[A-Z]\.\d)\.?\s+[A-Z][A-Za-z0-9 ,:&/\-()]{2,70}$""")

    fun normalizePdfText(raw: String): String {
        val cleaned = raw
            .replace("\uFB00", "ff")
            .replace("\uFB01", "fi")
            .replace("\uFB02", "fl")
            .replace("\uFB03", "ffi")
            .replace("\uFB04", "ffl")
            .replace("\uFB05", "ft")
            .replace("\uFB06", "st")
            .replace("\u00AD", "")
            .replace("\u00A0", " ")
            .replace("\r\n", "\n")
            .replace("\r", "\n")
        return cleaned.replace(Regex("""([A-Za-z]{2,})-\n[ \t]*([a-z]{2,})"""), "$1$2")
    }

    fun autoDetectHeadings(pages: List<Pair<Int, String>>): List<PdfOutlineEntry> {
        val out = mutableListOf<PdfOutlineEntry>()
        val seen = mutableSetOf<String>()
        for ((pageNum, rawText) in pages) {
            for (rawLine in normalizePdfText(rawText).lines()) {
                val line = rawLine.trim()
                if (line.length < 4 || line.length > 78) continue
                if (line.endsWith('.') || line.endsWith(',') || line.endsWith(';')) continue
                val lower = line.lowercase(Locale.US)
                if (lower.startsWith("fig.") || lower.startsWith("figure ") || lower.startsWith("table ") || lower.startsWith("tbl.") || lower.startsWith("eq.")) continue
                val stripped = lower.removeSuffix(":").trim()
                val matched = stripped in canonicalHeadings || (numberedHeadingRe.matches(line) && line.split(Regex("\\s+")).size <= 11)
                if (matched && seen.add(stripped)) {
                    out.add(PdfOutlineEntry(line.removeSuffix(":"), pageNum))
                    if (out.size >= 48) return out
                }
            }
        }
        return out
    }

    fun autoTocPdf(bytes: ByteArray): Pair<ByteArray, List<PdfOutlineEntry>> {
        val pages = extractPagesText(bytes)
        val headings = autoDetectHeadings(pages)
        require(headings.isNotEmpty()) { "No scholarly section headings detected in PDF text." }
        return embedOutlines(bytes, headings) to headings
    }

    fun renderFormattedReportPdf(
        title: String,
        subtitle: String,
        footer: String,
        sections: List<Pair<String, String>>
    ): ByteArray {
        fun asciiSafe(s: String): String = normalizePdfText(s)
            .replace('\u201C', '"').replace('\u201D', '"')
            .replace('\u2018', '\'').replace('\u2019', '\'')
            .replace('\u2014', '-').replace('\u2013', '-')
            .replace("\u2026", "...")
            .map { if (it == '\n' || it.code in 32..126) it else '?' }
            .joinToString("")

        fun wrap(s: String, maxChars: Int): List<String> {
            val out = mutableListOf<String>()
            for (para in asciiSafe(s).lines()) {
                val p = para.trim()
                if (p.isEmpty()) { out.add(""); continue }
                var cur = ""
                for (w in p.split(Regex("\\s+"))) {
                    cur = when {
                        cur.isEmpty() -> w
                        cur.length + 1 + w.length <= maxChars -> "$cur $w"
                        else -> { out.add(cur); w }
                    }
                }
                if (cur.isNotEmpty()) out.add(cur)
            }
            return out
        }

        val flow = mutableListOf<Pair<String, String>>()
        wrap(title, 54).filter { it.isNotEmpty() }.forEach { flow.add("T" to it) }
        if (subtitle.isNotBlank()) wrap(subtitle, 78).filter { it.isNotEmpty() }.forEach { flow.add("S" to it) }
        flow.add("R" to "")
        for ((h, b) in sections) {
            if (h.isNotBlank()) {
                flow.add("P" to "")
                wrap(h, 68).filter { it.isNotEmpty() }.forEach { flow.add("H" to it) }
            }
            wrap(b, 84).forEach { flow.add((if (it.isEmpty()) "P" else "B") to it) }
        }

        val pagesOps = mutableListOf<String>()
        val cur = StringBuilder()
        var y = 736.0
        for ((k, txt) in flow) {
            val need = when (k) { "T" -> 22.0; "S", "R" -> 14.0; "H" -> 18.0; "B" -> 13.5; else -> 8.0 }
            if (y - need < 68.0) {
                pagesOps.add(cur.toString()); cur.clear(); y = 736.0
            }
            when (k) {
                "T" -> cur.append("BT /F2 16 Tf 0.08 0.09 0.11 rg 54 ${String.format(Locale.US, "%.1f", y)} Td (${escPdf(txt)}) Tj ET\n")
                "S" -> cur.append("BT /F1 9.5 Tf 0.38 0.40 0.44 rg 54 ${String.format(Locale.US, "%.1f", y)} Td (${escPdf(txt)}) Tj ET\n")
                "R" -> cur.append("q 0.78 0.80 0.84 RG 0.8 w 54 ${String.format(Locale.US, "%.1f", y + 4)} m 558 ${String.format(Locale.US, "%.1f", y + 4)} l S Q\n")
                "H" -> cur.append("BT /F2 11.5 Tf 0.07 0.16 0.32 rg 54 ${String.format(Locale.US, "%.1f", y)} Td (${escPdf(txt)}) Tj ET\n")
                "B" -> cur.append("BT /F1 10 Tf 0.12 0.13 0.15 rg 54 ${String.format(Locale.US, "%.1f", y)} Td (${escPdf(txt)}) Tj ET\n")
            }
            y -= need
        }
        if (cur.isNotEmpty() || pagesOps.isEmpty()) pagesOps.add(cur.toString())

        val total = pagesOps.size
        val foot = asciiSafe(footer).take(78).ifBlank { "Generated locally by Scientifica" }
        val objs = sortedMapOf<Int, ByteArray>()
        objs[1] = "<< /Type /Catalog /Pages 2 0 R >>".toByteArray(latin1)
        objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".toByteArray(latin1)
        objs[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>".toByteArray(latin1)
        objs[5] = "<< /Title (${escPdf(asciiSafe(title))}) /Producer (Scientifica Report Engine) >>".toByteArray(latin1)
        val pageIds = mutableListOf<Int>()
        var nextId = 6
        pagesOps.forEachIndexed { idx, body ->
            val ops = body +
                "q 0.82 0.84 0.87 RG 0.5 w 54 46 m 558 46 l S Q\n" +
                "BT /F1 8 Tf 0.42 0.44 0.48 rg 54 32 Td (${escPdf(foot)}) Tj ET\n" +
                "BT /F1 8 Tf 0.42 0.44 0.48 rg 496 32 Td (Page ${idx + 1} of $total) Tj ET\n"
            val pid = nextId++; val sid = nextId++
            pageIds.add(pid)
            objs[pid] = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents $sid 0 R >>".toByteArray(latin1)
            objs[sid] = "<< /Length ${ops.length} >>\nstream\n$ops\nendstream".toByteArray(latin1)
        }
        objs[2] = "<< /Type /Pages /Kids [ ${pageIds.joinToString(" ") { "$it 0 R" }} ] /Count ${pageIds.size} >>".toByteArray(latin1)
        return serializeObjects(objs, 1, 5)
    }

    // -----------------------------------------------------------------------
    // In-PDF Reference Extractor & Document Telemetry (v4.4)
    // -----------------------------------------------------------------------

    data class ExtractedPdfReference(
        val index: Int?,
        val firstAuthorSurname: String?,
        val year: Int?,
        val titleGuess: String,
        val doi: String?,
        val arxiv: String?,
        val rawText: String,
        val page: Int
    )

    data class PdfDocumentStats(
        val pageCount: Int,
        val wordCount: Int,
        val estimatedReadMinutes: Int,
        val headingCount: Int,
        val figureCount: Int,
        val tableCount: Int,
        val referenceCount: Int,
        val doiCount: Int,
        val fileBytes: Int
    )

    private val doiExtractRe = Regex("""\b(10\.\d{4,9}/[^\s"<>\]]+)""")
    private val arxivExtractRe = Regex("""\barXiv:\s*(\d{4}\.\d{4,5}(?:v\d+)?)\b""", RegexOption.IGNORE_CASE)
    private val yearExtractRe = Regex("""\b(19\d{2}|20\d{2})\b""")
    private val surnameExtractRe = Regex("""^[^A-Za-z]*([A-Z][A-Za-z'\-]{1,23})""")

    fun extractReferences(bytes: ByteArray): List<ExtractedPdfReference> {
        val pages = extractPagesText(bytes)
        if (pages.isEmpty()) return emptyList()
        var refStartIdx = -1
        for (idx in pages.lastIndex downTo 0) {
            val norm = normalizePdfText(pages[idx].second)
            val hit = norm.lines().any { line ->
                val t = line.trim().lowercase(Locale.US).trimStart { it.isDigit() || it == '.' || it == ' ' }.trimEnd(':', ' ')
                t == "references" || t == "bibliography" || t == "works cited" || t == "literature cited"
            }
            if (hit) { refStartIdx = idx; break }
        }
        if (refStartIdx < 0) return emptyList()

        val refs = mutableListOf<ExtractedPdfReference>()
        val seen = mutableSetOf<String>()
        for (pi in refStartIdx until pages.size) {
            val (pageNum, rawText) = pages[pi]
            var lines = normalizePdfText(rawText).lines().map { it.trim() }.filter { it.isNotEmpty() }
            if (pi == refStartIdx) {
                val pos = lines.indexOfFirst { line ->
                    val t = line.lowercase(Locale.US).trimStart { it.isDigit() || it == '.' || it == ' ' }.trimEnd(':', ' ')
                    t == "references" || t == "bibliography" || t == "works cited" || t == "literature cited"
                }
                if (pos >= 0) lines = lines.drop(pos + 1)
            }
            var curIdx: Int? = null
            val buf = mutableListOf<String>()
            fun flush() {
                val raw = buf.joinToString(" ").replace(Regex("\\s+"), " ").trim().take(420)
                val idxVal = curIdx
                curIdx = null
                buf.clear()
                if (raw.length < 16) return
                val yr = yearExtractRe.find(raw)?.groupValues?.get(1)?.toIntOrNull()
                val surname = surnameExtractRe.find(raw)?.groupValues?.get(1)
                val key = idxVal?.let { "n-$it" } ?: "ay-${(surname ?: "ref").lowercase(Locale.US)}-${yr ?: refs.size}"
                if (!seen.add(key)) return
                val doi = doiExtractRe.find(raw)?.groupValues?.get(1)?.trimEnd('.', ',', ';', ')', ':')
                val arxiv = arxivExtractRe.find(raw)?.groupValues?.get(1)
                val afterYear = Regex("""\(\s*(?:19|20)\d{2}[a-z]?\s*\)\.?\s+([^.]{10,180})""").find(raw)?.groupValues?.get(1)?.trim()
                val segs = raw.split(". ").map { it.trim() }.filter { s ->
                    val low = s.lowercase(Locale.US)
                    s.length >= 12 && !low.startsWith("doi") && !low.startsWith("arxiv") && !low.startsWith("http") && !low.startsWith("10.")
                }
                val titleGuess = (afterYear ?: segs.firstOrNull { !it.contains(", ") } ?: segs.firstOrNull() ?: raw).take(160)
                refs.add(ExtractedPdfReference(idxVal, surname, yr, titleGuess, doi, arxiv, raw, pageNum))
            }
            for (line in lines) {
                val bm = Regex("""^\[(\d{1,3})\]\s*(.*)$""").find(line)
                if (bm != null) {
                    flush()
                    curIdx = bm.groupValues[1].toIntOrNull()
                    if (bm.groupValues[2].isNotBlank()) buf.add(bm.groupValues[2].trim())
                    continue
                }
                val nm = Regex("""^(\d{1,3})\.\s+(.+)$""").find(line)
                if (nm != null) {
                    flush()
                    curIdx = nm.groupValues[1].toIntOrNull()
                    buf.add(nm.groupValues[2].trim())
                    continue
                }
                if (buf.isNotEmpty() && curIdx == null && line.contains(", ") && line[0].isUpperCase() && yearExtractRe.containsMatchIn(line)) {
                    flush()
                }
                buf.add(line)
            }
            flush()
        }
        return refs
    }

    fun exportReferencesBibTeX(refs: List<ExtractedPdfReference>): String =
        refs.mapIndexed { idx, r ->
            val auth = (r.firstAuthorSurname ?: "ref").lowercase(Locale.US)
            val yr = r.year?.toString() ?: "nd"
            val key = "${auth}${yr}_${r.index ?: (idx + 1)}"
            buildString {
                append("@misc{$key,\n")
                r.firstAuthorSurname?.let { append("  author = {$it},\n") }
                append("  title = {${r.titleGuess.replace("{", "").replace("}", "")}},\n")
                r.year?.let { append("  year = {$it},\n") }
                r.doi?.let { append("  doi = {$it},\n") }
                r.arxiv?.let { append("  eprint = {$it},\n  archivePrefix = {arXiv},\n") }
                append("  note = {${r.rawText.replace("{", "").replace("}", "")}}\n}")
            }
        }.joinToString("\n\n")

    fun computeDocumentStats(bytes: ByteArray): PdfDocumentStats {
        val pages = extractPagesText(bytes)
        val headings = autoDetectHeadings(pages)
        val refs = extractReferences(bytes)
        var words = 0
        val figs = mutableSetOf<String>()
        val tables = mutableSetOf<String>()
        val dois = mutableSetOf<String>()
        for ((_, raw) in pages) {
            val norm = normalizePdfText(raw)
            words += norm.split(Regex("\\s+")).count { it.isNotEmpty() }
            for (line in norm.lines()) {
                val t = line.trim()
                val low = t.lowercase(Locale.US)
                if (low.startsWith("figure ") || low.startsWith("fig. ") || low.startsWith("fig ")) {
                    t.split(Regex("\\s+")).getOrNull(1)?.trimEnd('.', ':', ',')?.takeIf { it.isNotEmpty() }?.let { figs.add(it) }
                } else if (low.startsWith("table ") || low.startsWith("tbl. ")) {
                    t.split(Regex("\\s+")).getOrNull(1)?.trimEnd('.', ':', ',')?.takeIf { it.isNotEmpty() }?.let { tables.add(it) }
                }
                doiExtractRe.findAll(t).forEach { dois.add(it.groupValues[1].trimEnd('.', ',', ';', ')', ':')) }
            }
        }
        return PdfDocumentStats(
            pageCount = pages.size,
            wordCount = words,
            estimatedReadMinutes = max(1, (words + 219) / 220),
            headingCount = headings.size,
            figureCount = figs.size,
            tableCount = tables.size,
            referenceCount = refs.size,
            doiCount = dois.size,
            fileBytes = bytes.size
        )
    }
}
