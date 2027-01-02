// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.file.Files

class WorkspaceSyncClientTest {

    @Test
    fun pairingUriRoundTripAndValidation() {
        val uri = WorkspaceSyncClient.buildPairingUri(
            vaultId = "vault_android_01",
            syncSecret = "SCISYNC-0123456789ABCDEF0123456789ABCDEF",
            serverUrl = "https://collab.scientifica.aulenor.com/"
        )
        assertTrue(uri.startsWith("scientifica://sync?"))
        val parsed = WorkspaceSyncClient.parsePairingInput(uri)
        assertNotNull(parsed)
        assertEquals("vault_android_01", parsed!!.first)
        assertEquals("SCISYNC-0123456789ABCDEF0123456789ABCDEF", parsed.second)
        assertEquals("https://collab.scientifica.aulenor.com", parsed.third)

        val compact = WorkspaceSyncClient.parsePairingInput("vault_android_01:SCISYNC-0123456789ABCDEF0123456789ABCDEF")
        assertNotNull(compact)
        assertEquals("vault_android_01", compact!!.first)

        assertNull(WorkspaceSyncClient.parsePairingInput("bad"))
    }

    @Test
    fun snapshotExportMergeAndTombstoneEnforcement() {
        val localPapers = listOf(
            SyncedPaperItem("jumper2021", "jumper2021", "AlphaFold", "Jumper et al.", 2021, doi = "10.1038/s41586-021-03819-2", tags = listOf("local"), decision = "Include"),
            SyncedPaperItem("doomed-1", "doomed2024", "Removed On macOS", "Doe", 2024, decision = "Pending")
        )
        val localNotes = listOf(
            LabNoteRecord("n1", "EXP-001", "Local Wet Lab Note", "H1", "Obs1", "abcd1234")
        )
        val snapJson = WorkspaceSyncClient.buildSnapshotJson(localPapers, localNotes, "Dr. Android", "2027-01-02T05:00:00Z")
        assertTrue(snapJson.contains("\"schemaVersion\":1"))
        assertTrue(snapJson.contains("AlphaFold"))
        assertTrue(snapJson.contains("EXP-001"))

        val serverResp = """
        {
          "vaultId": "vault_android_01",
          "vaultName": "Personal Research Vault",
          "revision": 4,
          "updatedAt": "2027-01-02T05:10:00Z",
          "devices": [
            {"deviceId": "macos-1", "deviceName": "MacBook Pro", "platform": "macos", "lastSeenAt": "2027-01-02T05:09:00Z", "lastRevision": 3},
            {"deviceId": "android-1", "deviceName": "Pixel", "platform": "android", "lastSeenAt": "2027-01-02T05:10:00Z", "lastRevision": 4}
          ],
          "snapshot": {
            "schemaVersion": 1,
            "publications": [
              {
                "id": "jumper2021",
                "citekey": "jumper2021",
                "title": "AlphaFold",
                "authors": ["John Jumper"],
                "year": 2021,
                "doi": "10.1038/s41586-021-03819-2",
                "tags": ["synced-from-macos"]
              },
              {
                "id": "linux-paper-2",
                "citekey": "vaswani2017",
                "title": "Attention Is All You Need",
                "authors": ["Ashish Vaswani"],
                "year": 2017,
                "venue": "NeurIPS"
              }
            ],
            "labEntries": [
              {"id": "eln-linux-1", "code": "LNX-01", "title": "Linux Sync Note", "hypothesis": "Works", "observations": "Confirmed", "witnessSHA256": "deadbeef"}
            ],
            "tombstones": {
              "publications": {"doomed-1": "2027-01-02T05:05:00Z"}
            }
          }
        }
        """.trimIndent()

        val merged = WorkspaceSyncClient.parseAndMergePushResponse(
            serverResp,
            "vault_android_01",
            "Personal Research Vault",
            localPapers,
            localNotes
        )
        assertEquals(4, merged.revision)
        assertEquals(2, merged.devices.size)
        assertEquals(2, merged.papers.size)
        val alphaFold = merged.papers.first { it.citekey == "jumper2021" }
        assertTrue(alphaFold.tags.contains("local"))
        assertTrue(alphaFold.tags.contains("synced-from-macos"))
        assertEquals("Include", alphaFold.decision)
        assertTrue(merged.papers.none { it.id == "doomed-1" })
        assertEquals(2, merged.labNotes.size)
    }

    @Test
    fun configAtomicPersistenceRoundTrip() {
        val tmpDir = Files.createTempDirectory("sci_sync_test").toFile()
        try {
            val cfg = SyncVaultConfig(
                vaultId = "vault_android_01",
                vaultName = "Lab Sync",
                syncSecret = "SCISYNC-0123456789ABCDEF0123456789ABCDEF",
                deviceId = "android-abc",
                deviceName = "Pixel 9",
                lastRevision = 7
            )
            WorkspaceSyncClient.saveConfigToDir(tmpDir, cfg)
            val loaded = WorkspaceSyncClient.loadConfigFromDir(tmpDir)
            assertNotNull(loaded)
            assertEquals("vault_android_01", loaded!!.vaultId)
            assertEquals(7, loaded.lastRevision)

            WorkspaceSyncClient.saveConfigToDir(tmpDir, null)
            assertNull(WorkspaceSyncClient.loadConfigFromDir(tmpDir))
        } finally {
            tmpDir.deleteRecursively()
        }
    }
}
