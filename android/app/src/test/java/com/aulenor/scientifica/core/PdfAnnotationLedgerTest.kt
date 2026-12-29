// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica.core

import org.junit.Assert.*
import org.junit.Test

class PdfAnnotationLedgerTest {
    @Test
    fun ledgerAddsSortsFiltersAndCountsAllFiveScientificColors() {
        var ledger = PdfAnnotationLedger(documentTitle = "AlphaFold2.pdf", pageCount = 14)

        ledger = ledger
            .addAnnotation(
                pageNumber = 11,
                color = PdfAnnotationColor.RED,
                note = "Small-ligand binding pockets are not modeled explicitly.",
                excerpt = "Discussion §4.2",
                id = "a1",
                createdAtEpochMs = 1_000L
            )
            .addAnnotation(
                pageNumber = 2,
                color = PdfAnnotationColor.YELLOW,
                note = "Median backbone accuracy reaches 0.96 Å r.m.s.d.95 on CASP14.",
                excerpt = "Fig. 1b",
                id = "a2",
                createdAtEpochMs = 2_000L
            )
            .addAnnotation(
                pageNumber = 5,
                color = PdfAnnotationColor.BLUE,
                note = "Frame Aligned Point Error (FAPE) invariant under global rigid motions.",
                excerpt = "Eq. (28)",
                id = "a3",
                createdAtEpochMs = 3_000L
            )
            .addAnnotation(
                pageNumber = 4,
                color = PdfAnnotationColor.GREEN,
                note = "Evoformer alternates MSA row/column attention with triangle multiplicative updates.",
                id = "a4",
                createdAtEpochMs = 4_000L
            )
            .addAnnotation(
                pageNumber = 11,
                color = PdfAnnotationColor.PURPLE,
                note = "Reproduce multi-chain inference latency benchmark on local GPU.",
                id = "a5",
                createdAtEpochMs = 5_000L
            )

        assertEquals(5, ledger.annotations.size)
        // Sorted strictly by ascending page number, then creation timestamp
        assertEquals(listOf(2, 4, 5, 11, 11), ledger.sortedAnnotations().map { it.pageNumber })
        assertEquals(listOf("a1", "a5"), ledger.annotationsForPage(11).map { it.id })
        assertEquals(listOf("a3"), ledger.filterByColor(PdfAnnotationColor.BLUE).map { it.id })

        val counts = ledger.countsByColor()
        for (c in PdfAnnotationColor.entries) {
            assertEquals(1, counts[c])
        }

        val afterDelete = ledger.removeAnnotation("a3")
        assertEquals(4, afterDelete.annotations.size)
        assertEquals(0, afterDelete.countsByColor()[PdfAnnotationColor.BLUE])
    }

    @Test
    fun exportMarkdownAnchorsExactPageNumbersAndIncludesQuotes() {
        val ledger = PdfAnnotationLedger(documentTitle = "Vaswani2017_Attention.pdf", pageCount = 15)
            .addAnnotation(
                pageNumber = 4,
                color = PdfAnnotationColor.BLUE,
                note = "Scaled dot-product divides by sqrt(d_k) to prevent softmax saturation.",
                excerpt = "Attention(Q, K, V) = softmax(QK^T / sqrt(d_k))V",
                id = "eq1",
                createdAtEpochMs = 10L
            )
            .addAnnotation(
                pageNumber = 1,
                color = PdfAnnotationColor.YELLOW,
                note = "Achieves 28.4 BLEU on WMT 2014 English-to-German with zero recurrence.",
                id = "kf1",
                createdAtEpochMs = 20L
            )

        val md = ledger.exportMarkdown()
        assertTrue(md.contains("# Reading Notes — Vaswani2017_Attention.pdf"))
        assertTrue(md.contains("_Pages: 15 · Annotations: 2_"))
        assertTrue(md.contains("- **Key Finding (Yellow):** 1"))
        assertTrue(md.contains("- **Equation (Blue):** 1"))
        assertTrue(md.contains("### Page 1"))
        assertTrue(md.contains("- **[p. 1] [Key Finding · Yellow]** Achieves 28.4 BLEU"))
        assertTrue(md.contains("### Page 4"))
        assertTrue(md.contains("- **[p. 4] [Equation · Blue]** Scaled dot-product divides by sqrt(d_k)"))
        assertTrue(md.contains("  > Attention(Q, K, V) = softmax(QK^T / sqrt(d_k))V"))
        // Page 1 must appear before Page 4 in export
        assertTrue(md.indexOf("### Page 1") < md.indexOf("### Page 4"))
    }

    @Test
    fun emptyLedgerMarkdownExportIsCleanAndTruthful() {
        val ledger = PdfAnnotationLedger(documentTitle = "EmptyPaper.pdf", pageCount = 8)
        val md = ledger.exportMarkdown()
        assertTrue(md.contains("# Reading Notes — EmptyPaper.pdf"))
        assertTrue(md.contains("_No annotations recorded yet._"))
    }

    @Test(expected = IllegalArgumentException::class)
    fun addingOutOfRangePageThrows() {
        PdfAnnotationLedger(documentTitle = "Short.pdf", pageCount = 3)
            .addAnnotation(pageNumber = 4, color = PdfAnnotationColor.YELLOW, note = "Invalid page")
    }

    @Test(expected = IllegalArgumentException::class)
    fun addingBlankNoteThrows() {
        PdfAnnotationLedger(documentTitle = "Short.pdf", pageCount = 3)
            .addAnnotation(pageNumber = 1, color = PdfAnnotationColor.GREEN, note = "   ")
    }

    @Test
    fun viewportMathComputesHighDpiAspectPreservingDimensionsAndClampsZoom() {
        assertEquals(1.0f, PdfViewportMath.clampZoom(0.25f), 0.0001f)
        assertEquals(3.5f, PdfViewportMath.clampZoom(9.0f), 0.0001f)
        assertEquals(1.5f, PdfViewportMath.clampZoom(1.5f), 0.0001f)
        assertEquals(listOf(1.0f, 1.5f, 2.0f), PdfViewportMath.ZOOM_PRESETS)

        // Standard US Letter aspect ratio (612 x 792 pt) on 1080px phone at 2x high-DPI
        val (w, h) = PdfViewportMath.computeRenderDimensions(
            pageWidthPt = 612,
            pageHeightPt = 792,
            viewportWidthPx = 1080,
            highDpiMultiplier = 2.0f
        )
        assertEquals(2160, w)
        assertEquals(2795, h)

        // Giant poster must stay capped within maxDimensionPx to avoid OOM
        val (posterW, posterH) = PdfViewportMath.computeRenderDimensions(
            pageWidthPt = 1000,
            pageHeightPt = 4000,
            viewportWidthPx = 1440,
            highDpiMultiplier = 2.0f,
            maxDimensionPx = 4096
        )
        assertTrue(posterW <= 4096 && posterH <= 4096)
        assertEquals(4096, posterH)

        // Pan clamping resets at 1x and bounds symmetrically when zoomed
        assertEquals(0f to 0f, PdfViewportMath.clampPanOffset(120f, -80f, 1.0f, 1000f, 1400f))
        val (panX, panY) = PdfViewportMath.clampPanOffset(900f, -900f, 2.0f, 1000f, 1400f)
        assertEquals(500f, panX, 0.01f)
        assertEquals(-700f, panY, 0.01f)
    }
}
