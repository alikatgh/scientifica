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
}
