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
        val reimported = PdfProExporters.importXfdf(xfdf)
        assertEquals(1, reimported.size)
        assertEquals(PdfMarkupKind.STAMP, reimported[0].kind)
        assertEquals("PEER REVIEW", reimported[0].label)

        val refMd = PdfProExporters.exportRefereeSummaryMarkdown("Study", "doe2026", listOf(markup))
        assertTrue(refMd.contains("PEER REVIEW"))

        val organized = PdfBinaryProEngine.organizePages(
            pdf1,
            listOf(PdfPageRemapOp(0, 0), PdfPageRemapOp(2, 90), PdfPageRemapOp(1, 0))
        )
        assertTrue(String(organized, StandardCharsets.ISO_8859_1).contains("/Count 3"))
    }

    @Test
    fun handlesPdf15CompressedObjStmIndirectResourcesAndXrefRewrite() {
        val obj2 = "<< /Type /Pages /Kids [ 3 0 R ] /Count 1 >>"
        val obj3 = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources 5 0 R /Contents 4 0 R >>"
        val obj5 = "<< /Font << /F1 6 0 R >> >>"
        val header = "2 0 3 ${obj2.length} 5 ${obj2.length + obj3.length} "
        val raw = (header + obj2 + obj3 + obj5).toByteArray(StandardCharsets.ISO_8859_1)

        val deflater = java.util.zip.Deflater()
        deflater.setInput(raw)
        deflater.finish()
        val compOut = java.io.ByteArrayOutputStream()
        val buf = ByteArray(1024)
        while (!deflater.finished()) {
            val n = deflater.deflate(buf)
            compOut.write(buf, 0, n)
        }
        deflater.end()
        val compressed = compOut.toByteArray()

        val pdfOut = java.io.ByteArrayOutputStream()
        pdfOut.write("%PDF-1.5\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n4 0 obj\n<< /Length 2 >>\nstream\nqQ\nendstream\nendobj\n6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n".toByteArray(StandardCharsets.ISO_8859_1))
        pdfOut.write("7 0 obj\n<< /Type /ObjStm /N 3 /First ${header.length} /Filter /FlateDecode /Length ${compressed.size} >>\nstream\n".toByteArray(StandardCharsets.ISO_8859_1))
        pdfOut.write(compressed)
        pdfOut.write("\nendstream\nendobj\n".toByteArray(StandardCharsets.ISO_8859_1))
        val xrefOff = pdfOut.size()
        pdfOut.write("8 0 obj\n<< /Type /XRef /Size 9 /Root 1 0 R /Length 0 >>\nstream\n\nendstream\nendobj\nstartxref\n$xrefOff\n%%EOF\n".toByteArray(StandardCharsets.ISO_8859_1))

        val wm = PdfBinaryProEngine.applyWatermark(pdfOut.toByteArray(), "ANDROID-PDF15-OK")
        val s = String(wm, StandardCharsets.ISO_8859_1)
        assertTrue(s.startsWith("%PDF-1.4"))
        assertTrue(s.contains("ANDROID-PDF15-OK"))
        assertTrue(s.contains("/FSciFont"))
        assertTrue(!s.contains("/Type /XRef"))
    }

    @Test
    fun extractsFlateAndToUnicodePdfTextSplitsDiffsAndAuditsBinaryPdfs() {
        val streamSrc = "BT /F1 12 Tf 72 720 Td (Cohort t(28) = 1.20, p = 0.012) Tj 0 -18 Td <00410042> Tj 0 -18 Td (Code at github.com/my-lab/secret) Tj ET".toByteArray(StandardCharsets.ISO_8859_1)
        val deflater = java.util.zip.Deflater()
        deflater.setInput(streamSrc); deflater.finish()
        val compOut = java.io.ByteArrayOutputStream()
        val buf = ByteArray(1024)
        while (!deflater.finished()) { val n = deflater.deflate(buf); compOut.write(buf, 0, n) }
        deflater.end()
        val comp = compOut.toByteArray()

        val cmap = "/CIDInit /ProcSet findresource begin\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n2 beginbfchar\n<0041> <0041>\n<0042> <0042>\nendbfchar\nendcmap\n"
        val pdfOut = java.io.ByteArrayOutputStream()
        pdfOut.write("%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n".toByteArray(StandardCharsets.ISO_8859_1))
        pdfOut.write("2 0 obj\n<< /Type /Pages /Kids [ 3 0 R ] /Count 1 >>\nendobj\n".toByteArray(StandardCharsets.ISO_8859_1))
        pdfOut.write("3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>\nendobj\n".toByteArray(StandardCharsets.ISO_8859_1))
        pdfOut.write("4 0 obj\n<< /Filter /FlateDecode /Length ${comp.size} >>\nstream\n".toByteArray(StandardCharsets.ISO_8859_1))
        pdfOut.write(comp)
        pdfOut.write("\nendstream\nendobj\n".toByteArray(StandardCharsets.ISO_8859_1))
        pdfOut.write("5 0 obj\n<< /Type /Font /Subtype /Type0 /BaseFont /Helvetica /ToUnicode 6 0 R >>\nendobj\n".toByteArray(StandardCharsets.ISO_8859_1))
        pdfOut.write("6 0 obj\n<< /Length ${cmap.length} >>\nstream\n$cmap\nendstream\nendobj\n".toByteArray(StandardCharsets.ISO_8859_1))
        pdfOut.write("7 0 obj\n<< /Title (Trial Draft) /Author (Dr. Jane Doe) >>\nendobj\n".toByteArray(StandardCharsets.ISO_8859_1))
        pdfOut.write("trailer\n<< /Size 8 /Root 1 0 R /Info 7 0 R >>\nstartxref\n0\n%%EOF\n".toByteArray(StandardCharsets.ISO_8859_1))
        val pdfV1 = pdfOut.toByteArray()

        val pages = PdfBinaryProEngine.extractPagesText(pdfV1)
        assertEquals(1, pages.size)
        assertTrue(pages[0].second.contains("t(28) = 1.20, p = 0.012"))
        assertTrue(pages[0].second.contains("AB"))

        val meta = PdfBinaryProEngine.readMetadata(pdfV1)
        assertEquals("Trial Draft", meta.title)
        assertEquals("Dr. Jane Doe", meta.author)

        val audit = PdfBinaryProEngine.auditPdfBytes(pdfV1)
        assertEquals(1, audit.decisionErrors)
        assertTrue(audit.blindLeaks.isNotEmpty())
        assertTrue(audit.metadataLeaks.isNotEmpty())

        val pdfV2 = PdfBinaryProEngine.createMinimalPdf("V2", "", listOf("Cohort t(28) = 1.20, p = 0.240", "Second page"))
        val splits = PdfBinaryProEngine.splitPages(pdfV2)
        assertEquals(2, splits.size)
        assertEquals("Second page", PdfBinaryProEngine.extractPagesText(splits[1].second)[0].second)

        val diffs = PdfBinaryProEngine.diffPdfBytes(pdfV1, pdfV2)
        assertEquals(2, diffs.size)
        assertTrue(diffs[0].changedNumbers.any { it.before.contains("0.012") && it.after.contains("0.240") })
    }

    @Test
    fun handlesPngPredictorAscii85FormXObjectAcroFormOutlinesOptimizerAndPreflight() {
        // 1. PNG Up Predictor (12) + ASCII85
        val plain = "ABCD1234".toByteArray(StandardCharsets.ISO_8859_1)
        val pred = byteArrayOf(0, plain[0], plain[1], plain[2], plain[3], 2,
            (plain[4] - plain[0]).toByte(), (plain[5] - plain[1]).toByte(), (plain[6] - plain[2]).toByte(), (plain[7] - plain[3]).toByte())
        val deflater = java.util.zip.Deflater()
        deflater.setInput(pred); deflater.finish()
        val cOut = java.io.ByteArrayOutputStream(); val buf = ByteArray(512)
        while (!deflater.finished()) { val n = deflater.deflate(buf); cOut.write(buf, 0, n) }
        deflater.end()
        val decoded = PdfBinaryProEngine.decodeStreamBytes("<< /Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 4 >> >>", cOut.toByteArray())!!
        assertEquals("ABCD1234", String(decoded, StandardCharsets.ISO_8859_1))

        val a85 = PdfBinaryProEngine.decodeStreamBytes("<< /Filter /ASCII85Decode >>", "9jqo^~>".toByteArray(StandardCharsets.ISO_8859_1))!!
        assertEquals("Man ", String(a85, StandardCharsets.ISO_8859_1))

        // 2. Form XObject + AcroForm + Uncompressed big stream + Orphan object
        val bigStream = "BT /F1 12 Tf 72 720 Td (Main Body ${"repeated scientific text ".repeat(25)}) Tj ET /Fm1 Do"
        val formStream = "BT /F1 10 Tf (Inside Form XObject) Tj ET"
        val rawPdf = buildString {
            append("%PDF-1.4\n")
            append("1 0 obj\n<< /Type /Catalog /Pages 2 0 R /AcroForm 9 0 R >>\nendobj\n")
            append("2 0 obj\n<< /Type /Pages /Kids [ 3 0 R ] /Count 1 >>\nendobj\n")
            append("3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> /XObject << /Fm1 6 0 R >> >> /Contents 4 0 R /Annots [ 10 0 R ] >>\nendobj\n")
            append("4 0 obj\n<< /Length ${bigStream.length} >>\nstream\n$bigStream\nendstream\nendobj\n")
            append("5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n")
            append("6 0 obj\n<< /Type /XObject /Subtype /Form /BBox [0 0 200 50] /Length ${formStream.length} >>\nstream\n$formStream\nendstream\nendobj\n")
            append("7 0 obj\n<< /Title (Clean Paper) /Author () >>\nendobj\n")
            append("8 0 obj\n<< /UnusedOrphan (orphan garbage) >>\nendobj\n")
            append("9 0 obj\n<< /Fields [ 10 0 R ] >>\nendobj\n")
            append("10 0 obj\n<< /Type /Annot /Subtype /Widget /FT /Tx /T (grant_id) /V () >>\nendobj\n")
            append("trailer\n<< /Size 11 /Root 1 0 R /Info 7 0 R >>\nstartxref\n0\n%%EOF\n")
        }.toByteArray(StandardCharsets.ISO_8859_1)

        val extracted = PdfBinaryProEngine.extractPagesText(rawPdf)
        assertTrue(extracted[0].second.contains("Main Body"))
        assertTrue(extracted[0].second.contains("Inside Form XObject"))

        val fields = PdfBinaryProEngine.inspectAcroFormFields(rawPdf)
        assertEquals(1, fields.size)
        assertEquals("grant_id", fields[0].name)
        val filled = PdfBinaryProEngine.fillAcroForm(rawPdf, mapOf("grant_id" to "NIH-R01-2026"), flatten = true)
        val fields2 = PdfBinaryProEngine.inspectAcroFormFields(filled)
        assertEquals("NIH-R01-2026", fields2[0].value)
        assertTrue(fields2[0].readOnly)

        val outlined = PdfBinaryProEngine.embedOutlines(filled, listOf(PdfBinaryProEngine.PdfOutlineEntry("1. Abstract", 1), PdfBinaryProEngine.PdfOutlineEntry("2. Methods", 1)))
        val toc = PdfBinaryProEngine.readOutlines(outlined)
        assertEquals(2, toc.size)
        assertEquals("1. Abstract", toc[0].title)

        val (optBytes, optSum) = PdfBinaryProEngine.optimizePdf(outlined, stripMetadata = false)
        assertTrue(optSum.removedObjects >= 1)
        assertTrue(optSum.compressedStreams >= 1)
        assertTrue(optSum.optimizedBytes < optSum.originalBytes)
        assertTrue(PdfBinaryProEngine.extractPagesText(optBytes)[0].second.contains("Inside Form XObject"))

        assertTrue(!PdfBinaryProEngine.preflightPdf(rawPdf, "nih").passed)
        assertTrue(PdfBinaryProEngine.preflightPdf(optBytes, "ieee").passed)
    }

    @Test
    fun normalizesLigaturesAutoDetectsHeadingsAndRendersReportPdf() {
        assertEquals("efficient algorithm flow", PdfBinaryProEngine.normalizePdfText("ef\uFB01cient algo-\nrithm \uFB02ow"))
        val report = PdfBinaryProEngine.renderFormattedReportPdf(
            title = "EXP-042: Catalytic Assay",
            subtitle = "Witnessed Electronic Lab Notebook",
            footer = "SHA-256 Witness: 9f86d081884c7d65",
            sections = listOf(
                "Abstract" to "We evaluate a clean-room catalytic protocol.",
                "1. Introduction" to "Background context and hypothesis.",
                "2. Methods" to "Buffers prepared at pH 7.4 and 37 C.",
                "References" to "[1] Doe et al., 2026."
            )
        )
        val (autoPdf, headings) = PdfBinaryProEngine.autoTocPdf(report)
        assertTrue(headings.any { it.title == "Abstract" })
        assertTrue(headings.any { it.title == "1. Introduction" })
        assertEquals(headings.size, PdfBinaryProEngine.readOutlines(autoPdf).size)

        val paper = PdfBinaryProEngine.renderFormattedReportPdf(
            title = "Clean-Room Evaluation",
            subtitle = "Methods Paper",
            footer = "Scientifica",
            sections = listOf(
                "Abstract" to "Figure 1 shows latency. Table 1 summarizes F1 scores.",
                "1. Introduction" to "See [1] and [2] for prior transformers.",
                "References" to "[1] Vaswani, A. et al. (2017). Attention Is All You Need. NeurIPS. doi:10.48550/arXiv.1706.03762 arXiv:1706.03762\n[2] Jumper, J. et al. (2021). Highly accurate protein structure prediction with AlphaFold. Nature. 10.1038/s41586-021-03819-2"
            )
        )
        val refs = PdfBinaryProEngine.extractReferences(paper)
        assertEquals(2, refs.size)
        assertEquals(2017, refs[0].year)
        assertEquals("1706.03762", refs[0].arxiv)
        assertEquals("10.1038/s41586-021-03819-2", refs[1].doi)
        val bib = PdfBinaryProEngine.exportReferencesBibTeX(refs)
        assertTrue(bib.contains("@misc{vaswani2017_1"))
        assertTrue(bib.contains("10.1038/s41586-021-03819-2"))

        val stats = PdfBinaryProEngine.computeDocumentStats(paper)
        assertEquals(2, stats.referenceCount)
        assertTrue(stats.wordCount >= 20)
        assertTrue(stats.headingCount >= 3)
        assertTrue(stats.doiCount >= 2)
    }
}
