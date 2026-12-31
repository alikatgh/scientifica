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

    @Test
    fun crossRuntimeGoldenBiostatsParityAndDegenerateEdgesHold() {
        val studies = listOf(
            ScientificaEngine.MetaStudy("Chen", 0.42, 0.14),
            ScientificaEngine.MetaStudy("Patel", 0.58, 0.18),
            ScientificaEngine.MetaStudy("Lindqvist", 0.25, 0.12),
            ScientificaEngine.MetaStudy("Okonkwo", 0.61, 0.16)
        )
        val eg = ScientificaEngine.eggerBiasTest(studies)!!
        assertEquals(6.39634, eg.intercept, 1e-3)
        assertEquals(1.65054, eg.se, 1e-3)
        assertEquals(3.87530, eg.tStat, 1e-3)
        assertEquals(0.06060, eg.pTwoTailed, 1e-3)

        val mw = ScientificaEngine.mannWhitneyU(listOf(12.0, 14.0, 14.0, 18.0, 21.0), listOf(7.0, 9.0, 10.0, 14.0, 11.0))!!
        assertEquals(2.0, mw.uStat, 1e-9)
        assertEquals(2.22026, mw.zScore, 1e-3)
        assertEquals(0.02640, mw.pTwoTailed, 1e-3)
        assertEquals(0.84, mw.rankBiserialR, 1e-6)
        assertEquals(0.97576, mw.tieCorrection, 1e-4)

        val reg = ScientificaEngine.correlationAndRegression(
            listOf(1.0, 2.0, 3.0, 4.0, 5.0, 6.0),
            listOf(2.1, 3.9, 6.2, 8.1, 9.8, 12.2)
        )!!
        assertEquals(2.00286, reg.slope, 1e-4)
        assertEquals(0.04000, reg.intercept, 1e-4)
        assertEquals(1.88103, reg.slopeCi95Low, 1e-3)
        assertEquals(2.12468, reg.slopeCi95High, 1e-3)
        assertEquals(0.99904, reg.pearsonR, 1e-4)

        val anova = ScientificaEngine.oneWayAnovaTukey(listOf(
            "Control" to listOf(10.0, 10.5, 9.8, 10.2),
            "Low" to listOf(12.1, 12.5, 11.9, 12.3),
            "High" to listOf(16.2, 15.8, 16.5, 16.0)
        ))!!
        assertEquals(454.7857, anova.fStat, 1e-2)
        assertEquals(0.9902, anova.etaSquared, 1e-3)
        assertEquals(14.522, anova.pairwise[0].tukeyQ, 1e-2)

        val c2 = ScientificaEngine.contingency2x2Exact(18, 7, 6, 19)!!
        assertEquals(0.0015672, c2.fisherExactP, 1e-5)
        assertEquals(11.5385, c2.chi2Pearson, 1e-3)
        assertEquals(8.14286, c2.oddsRatio, 1e-3)
        assertEquals(2.294, c2.orCi95Low, 1e-2)
        assertEquals(3.0, c2.riskRatio, 1e-6)
        assertFalse(c2.haldaneCorrected)
        val cz = ScientificaEngine.contingency2x2Exact(10, 0, 2, 8)!!
        assertTrue(cz.haldaneCorrected)
        assertTrue(cz.orCi95High.isFinite())

        val pa = ScientificaEngine.pairedTWilcoxonBlandAltman(
            listOf(100.0, 110.0, 120.0, 130.0, 140.0, 150.0, 160.0, 170.0),
            listOf(104.0, 115.0, 126.0, 134.0, 146.0, 155.0, 166.0, 174.0)
        )!!
        assertEquals(5.0, pa.meanDiff, 1e-9)
        assertEquals(15.27525, pa.tStat, 1e-3)
        assertEquals(36.0, pa.wilcoxonWPlus, 1e-9)
        assertEquals(0.013213, pa.wilcoxonP, 1e-4)
        assertEquals(3.1854, pa.baLoaLow, 1e-3)
        assertEquals(6.8146, pa.baLoaHigh, 1e-3)

        assertNull(ScientificaEngine.contingency2x2Exact(0, 0, 0, 0))
        assertNull(ScientificaEngine.pairedTWilcoxonBlandAltman(listOf(1.0), listOf(2.0)))
        assertNull(ScientificaEngine.eggerBiasTest(studies.take(2)))
        assertNull(ScientificaEngine.mannWhitneyU(listOf(5.0, 5.0), listOf(5.0, 5.0)))
        assertNull(ScientificaEngine.correlationAndRegression(listOf(1.0, 1.0, 1.0), listOf(2.0, 3.0, 4.0)))
        assertNull(ScientificaEngine.computeRocAuc(listOf(0.9 to true, 0.8 to true)))
        assertNull(ScientificaEngine.kaplanMeierLogRank(listOf(ScientificaEngine.SurvivalObs(-1.0, true, 0))))
    }
}
