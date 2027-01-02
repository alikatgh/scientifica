// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica.core

import java.util.UUID
import kotlin.math.roundToInt

/**
 * Five-color scientific annotation palette shared with macOS Scientifica.
 * Each color carries an explicit semantic role so cues never rely on color alone.
 */
enum class PdfAnnotationColor(
    val colorName: String,
    val roleLabel: String,
    val argb: Long,
    val contentArgb: Long
) {
    YELLOW(
        colorName = "Yellow",
        roleLabel = "Key Finding",
        argb = 0xFFEAB308L,
        contentArgb = 0xFF422006L
    ),
    GREEN(
        colorName = "Green",
        roleLabel = "Method",
        argb = 0xFF007A4DL,
        contentArgb = 0xFFFFFFFFL
    ),
    BLUE(
        colorName = "Blue",
        roleLabel = "Equation",
        argb = 0xFF0265DCL,
        contentArgb = 0xFFFFFFFFL
    ),
    RED(
        colorName = "Red",
        roleLabel = "Limitation",
        argb = 0xFFD31510L,
        contentArgb = 0xFFFFFFFFL
    ),
    PURPLE(
        colorName = "Purple",
        roleLabel = "Follow-up",
        argb = 0xFF8B5CF6L,
        contentArgb = 0xFFFFFFFFL
    )
}

/**
 * Native GPU color-filter reading modes for zero-latency paper comfort and OLED dark reading.
 */
enum class PdfReadingMode(
    val label: String,
    val shortLabel: String,
    val description: String
) {
    CRISP_PAPER(
        label = "Crisp Paper",
        shortLabel = "Paper",
        description = "Neutral daylight archival rendering"
    ),
    SEPIA_ARCHIVE(
        label = "Sepia Archive",
        shortLabel = "Sepia",
        description = "Warm low-glare paper tint"
    ),
    INVERTED_NIGHT(
        label = "Inverted Night",
        shortLabel = "Night",
        description = "Zero-latency GPU inversion for OLED displays"
    )
}

/**
 * Single scientific annotation anchored to an exact 1-based page number `[p. N]`.
 */
data class PdfPageAnnotation(
    val id: String = UUID.randomUUID().toString(),
    val pageNumber: Int,
    val color: PdfAnnotationColor,
    val note: String,
    val excerpt: String = "",
    val createdAtEpochMs: Long = System.currentTimeMillis()
) {
    init {
        require(pageNumber >= 1) { "pageNumber must be >= 1, was $pageNumber" }
        require(note.isNotBlank()) { "Annotation note must not be blank." }
    }
}

/**
 * Immutable scientific annotation ledger for an open PDF document with deterministic Markdown export.
 */
data class PdfAnnotationLedger(
    val documentTitle: String,
    val pageCount: Int,
    val annotations: List<PdfPageAnnotation> = emptyList()
) {
    fun addAnnotation(
        pageNumber: Int,
        color: PdfAnnotationColor,
        note: String,
        excerpt: String = "",
        id: String = UUID.randomUUID().toString(),
        createdAtEpochMs: Long = System.currentTimeMillis()
    ): PdfAnnotationLedger {
        require(pageNumber >= 1) { "pageNumber must be >= 1, was $pageNumber" }
        if (pageCount > 0) {
            require(pageNumber <= pageCount) {
                "pageNumber $pageNumber exceeds document pageCount $pageCount"
            }
        }
        val cleanNote = note.trim()
        require(cleanNote.isNotEmpty()) { "Annotation note must not be blank." }
        val entry = PdfPageAnnotation(
            id = id,
            pageNumber = pageNumber,
            color = color,
            note = cleanNote,
            excerpt = excerpt.trim(),
            createdAtEpochMs = createdAtEpochMs
        )
        return copy(annotations = annotations + entry)
    }

    fun removeAnnotation(id: String): PdfAnnotationLedger =
        copy(annotations = annotations.filterNot { it.id == id })

    fun sortedAnnotations(): List<PdfPageAnnotation> =
        annotations.sortedWith(compareBy<PdfPageAnnotation> { it.pageNumber }.thenBy { it.createdAtEpochMs })

    fun annotationsForPage(pageNumber: Int): List<PdfPageAnnotation> =
        sortedAnnotations().filter { it.pageNumber == pageNumber }

    fun filterByColor(color: PdfAnnotationColor?): List<PdfPageAnnotation> =
        if (color == null) sortedAnnotations() else sortedAnnotations().filter { it.color == color }

    fun countsByColor(): Map<PdfAnnotationColor, Int> =
        PdfAnnotationColor.entries.associateWith { color -> annotations.count { it.color == color } }

    fun exportMarkdown(includeSummary: Boolean = true): String {
        val safeTitle = documentTitle.trim().ifEmpty { "Untitled PDF" }
        val sorted = sortedAnnotations()
        val sb = StringBuilder()
        sb.appendLine("# Reading Notes — $safeTitle")
        sb.appendLine()
        sb.appendLine("_Pages: $pageCount · Annotations: ${sorted.size}_")
        sb.appendLine()

        if (sorted.isEmpty()) {
            sb.appendLine("_No annotations recorded yet._")
            return sb.toString().trimEnd()
        }

        if (includeSummary) {
            sb.appendLine("## Summary by Category")
            val counts = countsByColor()
            for (color in PdfAnnotationColor.entries) {
                val count = counts[color] ?: 0
                if (count > 0) {
                    sb.appendLine("- **${color.roleLabel} (${color.colorName}):** $count")
                }
            }
            sb.appendLine()
        }

        sb.appendLine("## Anchored Notes")
        val grouped = sorted.groupBy { it.pageNumber }
        for ((page, entries) in grouped) {
            sb.appendLine()
            sb.appendLine("### Page $page")
            for (entry in entries) {
                val normalizedNote = entry.note.replace("\r\n", "\n").replace("\n", " ")
                sb.appendLine("- **[p. $page] [${entry.color.roleLabel} · ${entry.color.colorName}]** $normalizedNote")
                if (entry.excerpt.isNotBlank()) {
                    val normalizedExcerpt = entry.excerpt.replace("\r\n", "\n").replace("\n", " ")
                    sb.appendLine("  > $normalizedExcerpt")
                }
            }
        }
        return sb.toString().trimEnd()
    }
}

/**
 * Pure viewport and high-DPI bitmap geometry math for Android PdfRenderer.
 */
object PdfViewportMath {
    const val MIN_ZOOM: Float = 1.0f
    const val MAX_ZOOM: Float = 3.5f
    const val DEFAULT_HIGH_DPI_MULTIPLIER: Float = 2.0f
    const val MAX_SAFE_BITMAP_DIMENSION_PX: Int = 4096

    val ZOOM_PRESETS: List<Float> = listOf(1.0f, 1.5f, 2.0f)

    fun clampZoom(scale: Float): Float = scale.coerceIn(MIN_ZOOM, MAX_ZOOM)

    fun clampPageIndex(index: Int, pageCount: Int): Int {
        if (pageCount <= 0) return 0
        return index.coerceIn(0, pageCount - 1)
    }

    /**
     * Computes crisp high-DPI bitmap pixel dimensions while preserving the PDF page's exact
     * aspect ratio and bounding maximum dimension so large posters cannot trigger OOM.
     */
    fun computeRenderDimensions(
        pageWidthPt: Int,
        pageHeightPt: Int,
        viewportWidthPx: Int,
        highDpiMultiplier: Float = DEFAULT_HIGH_DPI_MULTIPLIER,
        maxDimensionPx: Int = MAX_SAFE_BITMAP_DIMENSION_PX
    ): Pair<Int, Int> {
        val safeW = pageWidthPt.coerceAtLeast(1)
        val safeH = pageHeightPt.coerceAtLeast(1)
        val safeViewportW = viewportWidthPx.coerceAtLeast(320)
        val safeMultiplier = highDpiMultiplier.coerceIn(1.0f, 3.0f)
        val aspect = safeH.toFloat() / safeW.toFloat()

        var targetW = (safeViewportW * safeMultiplier).roundToInt().coerceAtLeast(1)
        var targetH = (targetW * aspect).roundToInt().coerceAtLeast(1)

        val maxDim = maxOf(targetW, targetH)
        if (maxDim > maxDimensionPx) {
            val downscale = maxDimensionPx.toFloat() / maxDim.toFloat()
            targetW = (targetW * downscale).roundToInt().coerceAtLeast(1)
            targetH = (targetH * downscale).roundToInt().coerceAtLeast(1)
        }
        return targetW to targetH
    }

    /**
     * Computes pan bounds so a zoomed PDF page stays anchored inside the viewport.
     */
    fun clampPanOffset(
        offsetX: Float,
        offsetY: Float,
        scale: Float,
        viewportWidth: Float,
        viewportHeight: Float
    ): Pair<Float, Float> {
        if (scale <= 1.001f || viewportWidth <= 0f || viewportHeight <= 0f) {
            return 0f to 0f
        }
        val maxX = ((viewportWidth * (scale - 1f)) / 2f).coerceAtLeast(0f)
        val maxY = ((viewportHeight * (scale - 1f)) / 2f).coerceAtLeast(0f)
        return offsetX.coerceIn(-maxX, maxX) to offsetY.coerceIn(-maxY, maxY)
    }
}
