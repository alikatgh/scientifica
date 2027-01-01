// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica.core

enum class PdfIdentityVerdict {
    MATCHED, MISMATCH, NEEDS_REVIEW
}

data class ProvenanceLink(val label: String, val url: String)

data class SourceProvenance(
    val method: String,
    val origin: String,
    val links: List<ProvenanceLink>
)

/**
 * Clean-room Legacy Feature-Parity Engine for Scientifica Android:
 * - PDF Identity Verification (DOI + title guard against wrong-article PDFs)
 * - Publication Search Title Confidence Scoring
 * - Source Provenance Links (DOI, Crossref, arXiv abstract/PDF)
 * - Quoted Paper Title Extraction inside AI answers (1-click verification)
 * - Multi-Source Grounded AI Context Prompt Builder ([S1], [S2], [p. N])
 */
object LegacyParityEngine {
    private val doiRegex = Regex("""10\.\d{4,9}/[^\s<>"?#]+""", RegexOption.IGNORE_CASE)
    private val quotedTitleRegex = Regex("""[“"]([^”"\n]{14,160})[”"]""")

    fun normalizeDoi(raw: String?): String? {
        if (raw.isNullOrBlank()) return null
        var s = raw.trim()
        for (prefix in listOf("https://doi.org/", "http://doi.org/", "https://dx.doi.org/", "http://dx.doi.org/", "doi:", "DOI:")) {
            if (s.startsWith(prefix)) s = s.removePrefix(prefix).trim()
        }
        val m = doiRegex.find(s) ?: return null
        var clean = m.value.trimEnd('.', ',', ';')
        while (clean.endsWith(")") && clean.count { it == ')' } > clean.count { it == '(' }) {
            clean = clean.dropLast(1)
        }
        return clean.lowercase()
    }

    fun verifyPdfIdentity(firstPagesText: String, expectedDoi: String?, expectedTitle: String): PdfIdentityVerdict {
        val normExpected = normalizeDoi(expectedDoi)
        val foundDois = doiRegex.findAll(firstPagesText).mapNotNull { normalizeDoi(it.value) }.toSet()
        fun fold(v: String) = v.lowercase().filter { it.isLetterOrDigit() }
        val foldedTitle = fold(expectedTitle)
        val titleMatch = foldedTitle.length >= 22 && fold(firstPagesText).contains(foldedTitle)
        val soleDoiMatch = normExpected != null && foundDois.size == 1 && foundDois.contains(normExpected)

        if (titleMatch || soleDoiMatch) return PdfIdentityVerdict.MATCHED
        if (normExpected != null && foundDois.any { it != normExpected }) return PdfIdentityVerdict.MISMATCH
        return PdfIdentityVerdict.NEEDS_REVIEW
    }

    fun scoreTitleSimilarity(a: String, b: String): Double {
        fun tokenize(s: String) = s.lowercase().split(Regex("""[^a-z0-9]+""")).filter { it.length > 2 }.toSet()
        val wa = tokenize(a)
        val wb = tokenize(b)
        if (wa.isEmpty() || wb.isEmpty()) return 0.0
        val overlap = wa.intersect(wb).size
        return overlap.toDouble() / maxOf(wa.size, wb.size).toDouble()
    }

    fun buildSourceProvenance(
        title: String,
        doi: String? = null,
        arxivId: String? = null,
        hasLocalPdf: Boolean = false,
        isTracedReference: Boolean = false
    ): SourceProvenance {
        val links = mutableListOf<ProvenanceLink>()
        val seen = mutableSetOf<String>()
        fun addHttps(label: String, url: String) {
            if (url.startsWith("https://") && seen.add(url)) {
                links.add(ProvenanceLink(label, url))
            }
        }
        normalizeDoi(doi)?.let {
            addHttps("DOI Record", "https://doi.org/$it")
            addHttps("Crossref Metadata", "https://api.crossref.org/works/$it")
        }
        if (!arxivId.isNullOrBlank()) {
            val clean = arxivId.trim().removePrefix("arXiv:").removePrefix("arxiv:")
            addHttps("arXiv Abstract", "https://arxiv.org/abs/$clean")
            addHttps("arXiv PDF", "https://arxiv.org/pdf/$clean.pdf")
        }
        val method = when {
            hasLocalPdf && isTracedReference -> "Verified public PDF stored in local Vault"
            hasLocalPdf -> "Local PDF stored in Scientifica Android Vault"
            else -> "Bibliographic metadata record ($title)"
        }
        val origin = when {
            isTracedReference -> "Traced from citing paper bibliography"
            !doi.isNullOrBlank() -> "Deposited scholarly DOI record"
            else -> "Local Scientifica library"
        }
        return SourceProvenance(method = method, origin = origin, links = links)
    }

    fun extractQuotedPaperTitles(markdown: String): List<String> {
        val out = mutableListOf<String>()
        val seen = mutableSetOf<String>()
        for (m in quotedTitleRegex.findAll(markdown)) {
            val cand = m.groupValues[1].trim().trimEnd('.', ',', ';', ':')
            val words = cand.split(Regex("""\s+""")).filter { it.isNotEmpty() }
            if (words.size !in 3..24) continue
            if (cand.none { it.isUpperCase() }) continue
            if (cand.any { it in "{}[]<>=" }) continue
            if (seen.add(cand.lowercase())) out.add(cand)
            if (out.size >= 8) break
        }
        return out
    }

    fun buildMultiSourceAiPrompt(
        title: String,
        authors: String,
        year: Int,
        selectedPassage: String? = null,
        pageNumber: Int? = null
    ): String {
        val sb = StringBuilder()
        sb.appendLine("You are Scientifica, a grounded research assistant. Cite sources explicitly with [S1] or [p. N].")
        var idx = 1
        if (!selectedPassage.isNullOrBlank()) {
            val pageTag = pageNumber?.let { " · p. $it" } ?: ""
            sb.appendLine("\n--- [S$idx] Selected Passage$pageTag ---")
            sb.appendLine(selectedPassage.trim())
            idx++
        }
        sb.appendLine("\n--- [S$idx] $title ($year) ---")
        sb.appendLine("Authors: $authors")
        return sb.toString()
    }
}
