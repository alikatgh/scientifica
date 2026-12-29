// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica.core

import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class StressTortureTest {
    @Test
    fun formulaParserResistsOverflowDeepNestingAndMalformedBrackets() {
        assertEquals(118, ScientificaEngine.atomicWeights.size)
        val hostile = listOf(
            "",
            "   ",
            "((((((H2O)99999)99999)99999))))))",
            "H999999999999999999999999",
            "(".repeat(60) + "H2O" + ")".repeat(60),
            "H2O".repeat(1000),
            "Fe(CN]6",
            "0H2O",
            "NaCl0",
            "Xx2O3"
        )
        for (f in hostile) {
            val res = ScientificaEngine.parseFormula(f)
            if (res != null) {
                assertTrue("Molar mass must stay positive finite for $f", res.molarMass.isFinite() && res.molarMass > 0.0)
            }
        }
    }

    @Test
    fun biostatsGrimDnaAndLocaleIndependenceHoldUnderExtremeInputs() {
        val prevLocale = Locale.getDefault()
        try {
            // Comma-decimal locale MUST NOT break numeric formatting or SHA-256 hex
            Locale.setDefault(Locale.FRANCE)
            val grim = ScientificaEngine.grimTest(3.45, 18)
            assertFalse(grim.isPossible)
            assertTrue(grim.summary.contains("3.45"))

            assertFalse(ScientificaEngine.grimTest(Double.NaN, 10).isPossible)
            assertFalse(ScientificaEngine.grimTest(Double.POSITIVE_INFINITY, 10).isPossible)
            assertFalse(ScientificaEngine.grimTest(3.45, 0).isPossible)
            assertFalse(ScientificaEngine.grimTest(3.45, -5).isPossible)
            assertFalse(ScientificaEngine.grimTest(3.45, 10, 99).isPossible)

            assertNull(ScientificaEngine.welchTTest(listOf(Double.NaN, 1.0), listOf(2.0, 3.0)))
            assertNull(ScientificaEngine.welchTTest(listOf(5.0, 5.0, 5.0), listOf(5.0, 5.0, 5.0)))
            val bigA = List(5000) { 10.0 + (it % 7) * 0.1 }
            val bigB = List(5000) { 12.0 + (it % 5) * 0.1 }
            val w = ScientificaEngine.welchTTest(bigA, bigB)!!
            assertTrue(w.tStat.isFinite() && w.df.isFinite() && w.cohensD.isFinite())

            assertNull(ScientificaEngine.cohensKappa(-1, 2, 3, 4))
            assertNull(ScientificaEngine.cohensKappa(0, 0, 0, 0))
            assertEquals(1.0, ScientificaEngine.cohensKappa(10_000, 0, 0, 10_000)!!, 1e-6)

            // Short oligo uses Wallace rule; 40k-nt sequence remains fast
            val shortDna = ScientificaEngine.analyzeDNA("ATGCGTAC")!!
            assertEquals(24.0, shortDna.saltTmC, 1e-6)
            val giantDna = ScientificaEngine.analyzeDNA("ATGC".repeat(10_000))!!
            assertEquals(40_000, giantDna.length)
            assertTrue(giantDna.saltTmC.isFinite())

            // Omni evaluator with garbage & long strings
            assertTrue(ScientificaEngine.evaluateOmni("mw CuSO4·5H2O").contains("249."))
            assertTrue(ScientificaEngine.evaluateOmni("x".repeat(5000)).isNotEmpty())
        } finally {
            Locale.setDefault(prevLocale)
        }
    }

    @Test
    fun vaultSurvivesCorruptionEmptyFileAnd8ThreadConcurrentWrites() {
        val dir = File(System.getProperty("java.io.tmpdir"), "scientifica-vault-stress-${System.nanoTime()}")
        dir.mkdirs()
        try {
            // Corrupt JSON on disk must fall back cleanly without crashing
            val vaultFile = File(dir, "scientifica_vault_v1.json")
            vaultFile.writeText("{corrupted json!!!", Charsets.UTF_8)
            val recovered = ScientificaVault.loadFromDir(dir)
            assertTrue(recovered.labNotes.isEmpty())

            // 0-byte file on disk
            vaultFile.writeText("", Charsets.UTF_8)
            assertTrue(ScientificaVault.loadFromDir(dir).labNotes.isEmpty())

            // 8 threads concurrently writing & reading 20 times each
            val pool = Executors.newFixedThreadPool(8)
            val start = CountDownLatch(1)
            val errors = mutableListOf<Throwable>()
            val futures = (0 until 8).map { tid ->
                pool.submit {
                    start.await()
                    try {
                        for (step in 0 until 20) {
                            val note = LabNoteRecord(
                                id = "n-$tid-$step",
                                code = "EXP-$tid",
                                title = "Concurrent Assay $step 🔬",
                                hypothesis = "H-$tid",
                                observations = "Obs $step"
                            ).sealed()
                            ScientificaVault.saveToDir(
                                dir,
                                PersistedAndroidState(
                                    labNotes = listOf(note),
                                    prismaDecisions = mapOf("p1" to "Include", "p2" to "Exclude"),
                                    researcherName = "Dr. Thread $tid",
                                    lastPdfUri = "content://doc/$tid"
                                )
                            )
                            val loaded = ScientificaVault.loadFromDir(dir)
                            assertTrue(loaded.labNotes.isNotEmpty())
                            assertTrue(loaded.labNotes.first().verifySeal())
                        }
                    } catch (t: Throwable) {
                        synchronized(errors) { errors.add(t) }
                    }
                }
            }
            start.countDown()
            futures.forEach { it.get(30, TimeUnit.SECONDS) }
            pool.shutdown()
            assertTrue("Vault concurrency errors: $errors", errors.isEmpty())
        } finally {
            dir.deleteRecursively()
        }
    }
}
