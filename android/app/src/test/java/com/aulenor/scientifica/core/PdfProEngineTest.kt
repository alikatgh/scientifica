// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.charset.StandardCharsets

class PdfProEngineTest {
    @Test
    fun canonicalGeometryTableExtractorAndDiffParity() {
        val pt = PdfNormPoint(0.22, 0.68)
        for (rot in listOf(0, 90, 180, 270)) {
            val s = PdfGeometry.canonicalToScreen(pt, rot)
            val back = PdfGeometry.screenToCanonical(s, rot)
            assertEquals(pt.x, back.x, 1e-6)
            assertEquals(pt.y, back.y, 1e-6)
        }
        assertEquals(listOf(1, 2, 3, 5, 7, 8), PdfGeometry.parsePageRange("1-3, 5, 8-7", 10))
        val dist = PdfGeometry.computeCalibratedDistance(
            PdfNormPoint(0.1, 0.5),
            PdfNormPoint(0.1 + 72.0 / 612.0, 0.5),
            612.0, 792.0, 100.0 / 72.0
        )
        assertEquals(100.0, dist, 1e-3)

        val boxes = listOf(
            PdfTableGlyphBox("Model", 0.1, 0.2, 0.08, 0.015),
            PdfTableGlyphBox("F1", 0.35, 0.2, 0.05, 0.015),
            PdfTableGlyphBox("A & B", 0.1, 0.25, 0.08, 0.015),
            PdfTableGlyphBox("92.4%", 0.35, 0.25, 0.06, 0.015)
        )
        val tbl = PdfTableExtractor.extract(boxes, PdfNormRect(0.0, 0.1, 0.8, 0.3))
        assertEquals(2, tbl.rows.size)
        assertTrue(tbl.latex.contains("A \\& B"))
        assertTrue(tbl.latex.contains("92.4\\%"))

        val diff = PdfDiffEngine.diffPageText("Cohort n = 48 p = 0.042", "Cohort n = 64 p = 0.008", 1)
        assertTrue(diff.insertions > 0 && diff.deletions > 0)
        assertTrue(diff.changedNumbers.isNotEmpty())
    }

    @Test
    fun binaryPdfWatermarkBatesCropRotateSanitizeMergeAndXfdf() {
        val pdf1 = PdfBinaryProEngine.createMinimalPdf("Confidential Study", "Dr. Jane Doe", listOf("Page 1", "Page 2"))
        val blinded = PdfBinaryProEngine.stripMetadataDoubleBlind(pdf1)
        assertTrue(String(blinded, StandardCharsets.ISO_8859_1).contains("/Author ()"))

        val wm = PdfBinaryProEngine.applyWatermark(blinded, "CONFIDENTIAL")
        assertTrue(String(wm, StandardCharsets.ISO_8859_1).contains("CONFIDENTIAL"))

        val bates = PdfBinaryProEngine.applyBates(wm, prefix = "IRB-", start = 1, digits = 4)
        assertTrue(String(bates, StandardCharsets.ISO_8859_1).contains("IRB-0001"))

        val cropped = PdfBinaryProEngine.cropMargins(bates, 6.0, 6.0, 6.0, 6.0, "1")
        assertTrue(String(cropped, StandardCharsets.ISO_8859_1).contains("/CropBox"))

        val rotated = PdfBinaryProEngine.rotatePages(cropped, "2", 90)
        assertTrue(String(rotated, StandardCharsets.ISO_8859_1).contains("/Rotate 90"))

        val pdf2 = PdfBinaryProEngine.createMinimalPdf("SI", "Author", listOf("SI Page"))
        val merged = PdfBinaryProEngine.mergePdfs(listOf(pdf1, pdf2))
        assertTrue(String(merged, StandardCharsets.ISO_8859_1).contains("/Count 3"))

        val markup = PdfProMarkup(
            id = "m1",
            kind = PdfMarkupKind.STAMP,
            page = 1,
            color = PdfAnnotationColor.RED,
            rect = PdfNormRect(0.1, 0.1, 0.3, 0.06),
            label = "PEER REVIEW"
        )
        val xfdf = PdfProExporters.exportXfdf(listOf(markup), "study.pdf")
        assertTrue(xfdf.contains("<xfdf xmlns=\"http://ns.adobe.com/xfdf/\""))
        val refMd = PdfProExporters.exportRefereeSummaryMarkdown("Study", "doe2026", listOf(markup))
        assertTrue(refMd.contains("PEER REVIEW"))
    }
}
