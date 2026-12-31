// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica.core

import org.junit.Assert.*
import org.junit.Test

class ScientificaEngineTest {
    @Test
    fun formulaMolarMassParsesHydratesAndParentheses() {
        val glucose = ScientificaEngine.parseFormula("C6H12O6")!!
        assertEquals(180.156, glucose.molarMass, 0.05)

        val hydrate = ScientificaEngine.parseFormula("CuSO4·5H2O")!!
        assertEquals(249.68, hydrate.molarMass, 0.1)

        val caoh2 = ScientificaEngine.parseFormula("Ca(OH)2")!!
        assertEquals(74.093, caoh2.molarMass, 0.05)
    }

    @Test
    fun grimWelchKappaDnaAndSha256WitnessAllVerify() {
        assertFalse(ScientificaEngine.grimTest(3.45, 18).isPossible)
        assertTrue(ScientificaEngine.grimTest(3.44, 18).isPossible)

        val w = ScientificaEngine.welchTTest(listOf(12.0, 13.0, 14.0), listOf(9.0, 10.0, 11.0))!!
        assertTrue(w.tStat > 2.5)
        assertTrue(w.cohensD > 2.0)

        val kappa = ScientificaEngine.cohensKappa(5, 1, 1, 3)!!
        assertEquals(0.5833, kappa, 0.001)

        val dna = ScientificaEngine.analyzeDNA("ATGCGATC")!!
        assertEquals("GATCGCAT", dna.revComp)

        val sealed = LabNoteRecord("1", "AND-001", "Assay", "H1", "Observed 2x gain").sealed()
        assertTrue(sealed.verifySeal())
        assertFalse(sealed.copy(observations = "Tampered").verifySeal())
    }

    @Test
    fun statcheckGrimmerAndDoubleBlindParityVerify() {
        val grimmerFail = ScientificaEngine.grimmerTest(5.00, 1.00, 10)
        assertTrue(grimmerFail.grimPassed)
        assertFalse(grimmerFail.passed)

        val grimmerPass = ScientificaEngine.grimmerTest(5.00, 0.94, 10)
        assertTrue(grimmerPass.passed)

        val stats = ScientificaEngine.runStatCheck(
            "t(28) = 2.41, p = 0.023. F(2, 45) = 4.10, p = 0.023. t(20) = 1.10, p = 0.012. χ²(1, N = 100) = 6.63, p = 0.010."
        )
        assertEquals(4, stats.size)
        assertEquals("consistent", stats[0].status)
        assertEquals("consistent", stats[1].status)
        assertEquals("decisionError", stats[2].status)
        assertEquals("consistent", stats[3].status)

        val leaks = ScientificaEngine.auditDoubleBlind(
            "In our previous work: https://github.com/lab/repo (a@mit.edu, 0000-0002-1825-0097).\n\\section*{Acknowledgments}\nMIT.",
            listOf("MIT")
        )
        assertTrue(leaks.size >= 5)
        assertTrue(ScientificaEngine.auditDoubleBlind("Anonymous: https://anonymous.4open.science/r/123.", listOf("MIT")).isEmpty())
    }

    @Test
    fun rocAucAndKaplanMeierSurvivalVerify() {
        val roc = ScientificaEngine.computeRocAuc(listOf(
            0.95 to true, 0.88 to true, 0.72 to true, 0.61 to false,
            0.55 to true, 0.42 to false, 0.30 to false, 0.12 to false
        ))!!
        assertEquals(0.9375, roc.auc, 1e-6)
        assertTrue(roc.optimalYoudenJ >= 0.74)

        val km = ScientificaEngine.kaplanMeierLogRank(listOf(
            ScientificaEngine.SurvivalObs(2.0, true, 0),
            ScientificaEngine.SurvivalObs(3.0, true, 0),
            ScientificaEngine.SurvivalObs(5.0, true, 0),
            ScientificaEngine.SurvivalObs(6.0, false, 0),
            ScientificaEngine.SurvivalObs(7.0, true, 0),
            ScientificaEngine.SurvivalObs(12.0, true, 1),
            ScientificaEngine.SurvivalObs(15.0, false, 1),
            ScientificaEngine.SurvivalObs(18.0, true, 1),
            ScientificaEngine.SurvivalObs(22.0, false, 1),
            ScientificaEngine.SurvivalObs(25.0, true, 1)
        ))!!
        assertEquals(5.0, km.groupA.medianSurvival!!, 1e-6)
        assertTrue(km.logRankP!! < 0.025)
    }

    @Test
    fun eggerMannWhitneyRegressionCiAndAnovaTukeyVerify() {
        val egger = ScientificaEngine.eggerBiasTest(listOf(
            ScientificaEngine.MetaStudy("S1", 0.42, 0.14),
            ScientificaEngine.MetaStudy("S2", 0.58, 0.18),
            ScientificaEngine.MetaStudy("S3", 0.25, 0.12),
            ScientificaEngine.MetaStudy("S4", 0.61, 0.16)
        ))!!
        assertEquals(2.0, egger.df, 1e-9)
        assertTrue(egger.se > 0.0)

        val mw = ScientificaEngine.mannWhitneyU(listOf(12.0, 14.0, 14.0, 18.0, 21.0), listOf(7.0, 9.0, 10.0, 14.0, 11.0))!!
        assertTrue(mw.uStat <= 3.0)
        assertTrue(mw.pTwoTailed < 0.05)
        assertTrue(mw.tieCorrection < 1.0)
        assertTrue(mw.rankBiserialR > 0.7)

        val reg = ScientificaEngine.correlationAndRegression(
            listOf(1.0, 2.0, 3.0, 4.0, 5.0, 6.0),
            listOf(2.1, 3.9, 6.2, 8.1, 9.8, 12.2)
        )!!
        assertTrue(reg.pearsonR > 0.998)
        assertEquals(2.0, reg.slope, 0.08)
        assertTrue(reg.slopeCi95Low < reg.slope && reg.slopeCi95High > reg.slope)
        assertEquals(1.0, reg.spearmanRho, 1e-9)

        val anova = ScientificaEngine.oneWayAnovaTukey(listOf(
            "Control" to listOf(10.0, 10.5, 9.8, 10.2),
            "LowDose" to listOf(12.1, 12.5, 11.9, 12.3),
            "HighDose" to listOf(16.2, 15.8, 16.5, 16.0)
        ))!!
        assertTrue(anova.fStat > 200.0)
        assertTrue(anova.pValue < 1e-6)
        assertEquals(3, anova.pairwise.size)
        assertTrue(anova.pairwise.all { it.holmP < 0.001 })
    }
}
