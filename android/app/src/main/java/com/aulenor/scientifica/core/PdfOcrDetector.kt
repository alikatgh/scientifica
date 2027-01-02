// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica.core

/**
 * Pure-Kotlin scanned-PDF page detector for Android (runs identically on ART and JVM JUnit).
 * Identifies 1-indexed pages whose embedded text layer has fewer than [minChars] non-whitespace
 * characters so the reader can offer local on-device OCR without uploading any PDF bytes.
 */
data class AndroidScannedPdfReport(
    val totalPages: Int,
    val scannedPages: List<Int>,
    val textPages: Int
)

object PdfOcrDetector {
    fun detectScannedPages(pdfBytes: ByteArray, minChars: Int = 20): AndroidScannedPdfReport {
        val pagesText = runCatching { PdfBinaryProEngine.extractPagesText(pdfBytes) }.getOrDefault(emptyList())
        val scanned = mutableListOf<Int>()
        for (idx in pagesText.indices) {
            val nonWs = pagesText[idx].count { !it.isWhitespace() }
            if (nonWs < minChars) {
                scanned.add(idx + 1)
            }
        }
        return AndroidScannedPdfReport(
            totalPages = pagesText.size,
            scannedPages = scanned,
            textPages = (pagesText.size - scanned.size).coerceAtLeast(0)
        )
    }
}
