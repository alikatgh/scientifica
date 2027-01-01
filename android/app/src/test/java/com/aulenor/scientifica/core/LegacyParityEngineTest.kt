// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LegacyParityEngineTest {
    @Test
    fun verifiesPdfIdentityAndScoresTitleSimilarity() {
        assertEquals(
            PdfIdentityVerdict.MATCHED,
            LegacyParityEngine.verifyPdfIdentity(
                "Nature 2021 doi: 10.1038/s41586-021-03819-2 Highly accurate protein structure prediction with AlphaFold",
                "10.1038/s41586-021-03819-2",
                "Highly accurate protein structure prediction with AlphaFold"
            )
        )
        assertEquals(
            PdfIdentityVerdict.MISMATCH,
            LegacyParityEngine.verifyPdfIdentity(
                "Wrong article 10.1126/science.9999999",
                "10.1038/s41586-021-03819-2",
                "Highly accurate protein structure prediction with AlphaFold"
            )
        )
        assertEquals(1.0, LegacyParityEngine.scoreTitleSimilarity("Attention Is All You Need", "Attention is all you need"), 1e-9)
    }

    @Test
    fun buildsProvenanceAndExtractsQuotedTitles() {
        val prov = LegacyParityEngine.buildSourceProvenance(
            title = "Attention Is All You Need",
            doi = "10.48550/arXiv.1706.03762",
            arxivId = "1706.03762",
            hasLocalPdf = true,
            isTracedReference = true
        )
        assertTrue(prov.links.any { it.label == "DOI Record" })
        assertTrue(prov.links.any { it.label == "arXiv PDF" })
        val quoted = LegacyParityEngine.extractQuotedPaperTitles(
            """See "Attention Is All You Need" [p. 2] and “Highly Accurate Protein Structure Prediction with AlphaFold”."""
        )
        assertEquals(2, quoted.size)
        val prompt = LegacyParityEngine.buildMultiSourceAiPrompt(
            title = "Attention Is All You Need",
            authors = "Vaswani et al.",
            year = 2017,
            selectedPassage = "Scaled dot-product attention.",
            pageNumber = 4
        )
        assertTrue(prompt.contains("[S1] Selected Passage · p. 4"))
        assertTrue(prompt.contains("[S2] Attention Is All You Need (2017)"))
    }
}
