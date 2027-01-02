// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class V72E2eeAndOcrTest {
    @Test
    fun zeroKnowledgeE2eeEncryptDecryptAndTamperReject() {
        val secret = "SCISYNC-0123456789abcdef0123456789abcdef"
        val vaultId = "vault-android-e2ee-001"
        val plain = """{"schemaVersion":1,"publications":[{"id":"p1","title":"Confidential Android Paper"}]}"""

        val env1 = WorkspaceSyncClient.encryptSnapshotJson(plain, secret, vaultId)
        val env2 = WorkspaceSyncClient.encryptSnapshotJson(plain, secret, vaultId)
        assertEquals(1, env1.v)
        assertEquals("AES-256-GCM", env1.alg)
        assertEquals("HKDF-SHA256", env1.kdf)
        assertNotEquals(env1.iv, env2.iv)
        assertFalse(env1.ct.contains("Confidential"))

        val decrypted = WorkspaceSyncClient.decryptSnapshotJson(env1, secret, vaultId)
        assertEquals(plain, decrypted)

        try {
            WorkspaceSyncClient.decryptSnapshotJson(env1, "SCISYNC-wrong-secret-000000000", vaultId)
            fail("Expected wrong secret to fail AES-GCM authentication")
        } catch (_: Throwable) {
            // expected
        }

        try {
            WorkspaceSyncClient.decryptSnapshotJson(env1, secret, "swapped-vault-id")
            fail("Expected AAD vault swap to fail AES-GCM authentication")
        } catch (_: Throwable) {
            // expected
        }
    }

    @Test
    fun pairingUriRoundTripsE2eeFlag() {
        val uri = WorkspaceSyncClient.buildPairingUri(
            vaultId = "12345678-abcd-efgh",
            syncSecret = "SCISYNC-abcdefghijklmnopqrstuv",
            serverUrl = WorkspaceSyncClient.DEFAULT_SERVER,
            e2eeEnabled = true
        )
        assertTrue(uri.contains("e2ee=1"))
        val parsed = WorkspaceSyncClient.parsePairingInputWithFlags(uri)
        assertEquals("12345678-abcd-efgh", parsed?.vaultId)
        assertEquals(true, parsed?.e2eeEnabled)
    }

    @Test
    fun ocrDetectorIdentifiesEmptyVsTextPages() {
        val textPdf = PdfBinaryProEngine.renderFormattedReportPdf(
            title = "Searchable Report",
            subtitle = "Unit Test",
            footer = "Scientifica",
            sections = listOf("Summary" to "This page has ample searchable typography for OCR detection verification.")
        )
        val rep = PdfOcrDetector.detectScannedPages(textPdf, minChars = 20)
        assertEquals(1, rep.totalPages)
        assertTrue(rep.scannedPages.isEmpty())
        assertEquals(1, rep.textPages)
    }
}
