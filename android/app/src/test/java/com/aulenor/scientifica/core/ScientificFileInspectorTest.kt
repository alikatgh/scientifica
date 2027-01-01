// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ScientificFileInspectorTest {
    @Test
    fun inspectsScientificExtensionsAccurately() {
        val csv = ScientificFileInspector.inspect("assay.csv", "sample,conc\nA,10\nB,20\n")
        assertEquals(ScientificFileKind.TABULAR, csv.kind)
        assertTrue(csv.headline.contains("2 rows"))

        val nb = ScientificFileInspector.inspect("exp.ipynb", """{"cells":[{"cell_type":"markdown"},{"cell_type":"code"}]}""")
        assertEquals(ScientificFileKind.NOTEBOOK, nb.kind)
        assertTrue(nb.headline.contains("2 cells"))

        val fa = ScientificFileInspector.inspect("gene.fasta", ">BRCA1\nACGTGCGC\n")
        assertEquals(ScientificFileKind.FASTA, fa.kind)
        assertTrue(fa.headline.contains("8 bp/aa"))

        val pdb = ScientificFileInspector.inspect("1ins.pdb", "HELIX 1\nATOM 1 CA GLY A 1\n")
        assertEquals(ScientificFileKind.PDB, pdb.kind)
        assertTrue(pdb.headline.contains("1 atoms"))

        val tex = ScientificFileInspector.inspect("paper.tex", "\\section{Intro}\nWe cite \\cite{vaswani2017}.\n")
        assertEquals(ScientificFileKind.MANUSCRIPT, tex.kind)
        assertTrue(tex.headline.contains("1 citation"))
    }
}
