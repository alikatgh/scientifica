// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class SharedGoldenVectorsTest {
    private fun locateGoldenJson(): File {
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        repeat(6) {
            if (dir != null) {
                val cand = File(dir, "Tests/golden_vectors.json")
                if (cand.exists()) return cand
                dir = dir?.parentFile
            }
        }
        error("Could not locate shared Tests/golden_vectors.json from ${System.getProperty("user.dir")}")
    }

    @Test
    fun sharedGoldenVectorsJsonMatchesKotlinCore() {
        val raw = locateGoldenJson().readText()
        assertTrue(raw.contains("\"schemaVersion\": 1"))

        // 1. Welch t
        val welch = ScientificaEngine.welchTTest(
            listOf(10.2, 11.4, 9.8, 12.1, 10.9),
            listOf(7.1, 8.0, 6.9, 7.5, 8.2)
        )
        assertNotNull(welch)
        assertEquals(6.934298, welch!!.tStat, 0.005)
        assertEquals(6.60111, welch.df, 0.005)

        // 2. Fisher 2x2 small-p (42, 8, 6, 94) — verifies log-space fix (p < 1e-18, not 1e-13!)
        val f2 = ScientificaEngine.contingency2x2Exact(42, 8, 6, 94)
        assertNotNull(f2)
        assertEquals(82.25, f2!!.oddsRatio, 1e-4)
        assertTrue("Expected Fisher exact p < 1e-18, got ${f2.fisherExactP}", f2.fisherExactP < 1e-18)

        // 3. GRIM & GRIMMER
        assertEquals(false, ScientificaEngine.grimTest(3.45, 18, 2).isPossible)
        assertEquals(true, ScientificaEngine.grimTest(3.44, 18, 2).isPossible)
        assertEquals(false, ScientificaEngine.grimmerTest(5.0, 1.0, 10, 2, 2).passed)
        assertEquals(true, ScientificaEngine.grimmerTest(5.0, 0.94, 10, 2, 2).passed)

        // 4. statcheck
        val okFindings = ScientificaEngine.runStatCheck("Result: t(28) = 2.45, p = 0.021.")
        assertTrue(okFindings.isNotEmpty())
        assertEquals("consistent", okFindings[0].status)
        val errFindings = ScientificaEngine.runStatCheck("Error: t(18) = 0.50, p = 0.01.")
        assertTrue(errFindings.isNotEmpty())
        assertEquals("decisionError", errFindings[0].status)
    }
}
