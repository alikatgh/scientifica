// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Native Scientific File Extension Inspector for Android (1:1 parity with Rust sci_files.rs).
package com.aulenor.scientifica.core

import java.util.Locale

enum class ScientificFileKind {
    PDF,
    TABULAR,
    NOTEBOOK,
    FASTA,
    FASTQ,
    PDB,
    CIF,
    CHEMISTRY,
    MANUSCRIPT,
    BIBLIOGRAPHY,
    XFDF,
    PACK,
    UNKNOWN
}

data class ScientificFileReport(
    val filename: String,
    val extension: String,
    val kind: ScientificFileKind,
    val byteSize: Int,
    val headline: String,
    val metrics: List<String>,
    val preview: String
)

object ScientificFileInspector {
    fun detectKind(filename: String): Pair<String, ScientificFileKind> {
        val ext = filename.substringAfterLast('.', "").lowercase(Locale.US)
        val kind = when (ext) {
            "pdf" -> ScientificFileKind.PDF
            "csv", "tsv" -> ScientificFileKind.TABULAR
            "ipynb" -> ScientificFileKind.NOTEBOOK
            "fasta", "fa", "fna", "faa", "ffn" -> ScientificFileKind.FASTA
            "fastq", "fq" -> ScientificFileKind.FASTQ
            "pdb", "ent" -> ScientificFileKind.PDB
            "cif", "mmcif" -> ScientificFileKind.CIF
            "sdf", "mol" -> ScientificFileKind.CHEMISTRY
            "tex", "ltx", "qmd", "rmd", "typ", "md", "markdown" -> ScientificFileKind.MANUSCRIPT
            "bib", "bibtex", "ris", "enw", "nbib" -> ScientificFileKind.BIBLIOGRAPHY
            "xfdf" -> ScientificFileKind.XFDF
            "scientifica-pack" -> ScientificFileKind.PACK
            else -> ScientificFileKind.UNKNOWN
        }
        return ext to kind
    }

    fun inspect(filename: String, text: String, byteSize: Int = text.toByteArray().size): ScientificFileReport {
        val (ext, kind) = detectKind(filename)
        val preview = text.take(1500)
        return when (kind) {
            ScientificFileKind.TABULAR -> {
                val lines = text.lines().map { it.trimEnd() }.filter { it.isNotBlank() }
                val delim = if (ext == "tsv") '\t' else ','
                val headers = lines.firstOrNull()?.split(delim)?.map { it.trim() } ?: emptyList()
                val rows = (lines.size - 1).coerceAtLeast(0)
                ScientificFileReport(
                    filename, ext, kind, byteSize,
                    "${ext.uppercase(Locale.US)} · $rows rows × ${headers.size} cols",
                    listOf("Rows: $rows", "Columns: ${headers.size}", "Headers: ${headers.take(6).joinToString(", ")}"),
                    preview
                )
            }
            ScientificFileKind.NOTEBOOK -> {
                val codeCount = Regex(""""cell_type"\s*:\s*"code"""").findAll(text).count()
                val mdCount = Regex(""""cell_type"\s*:\s*"markdown"""").findAll(text).count()
                ScientificFileReport(
                    filename, ext, kind, byteSize,
                    "Jupyter Notebook · ${codeCount + mdCount} cells ($codeCount code, $mdCount markdown)",
                    listOf("Code cells: $codeCount", "Markdown cells: $mdCount"),
                    preview
                )
            }
            ScientificFileKind.FASTA, ScientificFileKind.FASTQ -> {
                val lines = text.lines().map { it.trim() }.filter { it.isNotEmpty() }
                var records = 0
                var bases = 0
                var gc = 0
                if (kind == ScientificFileKind.FASTA) {
                    for (l in lines) {
                        if (l.startsWith(">")) records++
                        else if (!l.startsWith(";")) {
                            val u = l.uppercase(Locale.US)
                            bases += u.length
                            gc += u.count { it == 'G' || it == 'C' }
                        }
                    }
                } else {
                    var i = 0
                    while (i + 3 < lines.size) {
                        if (lines[i].startsWith("@") && lines[i + 2].startsWith("+")) {
                            records++
                            val u = lines[i + 1].uppercase(Locale.US)
                            bases += u.length
                            gc += u.count { it == 'G' || it == 'C' }
                            i += 4
                        } else i++
                    }
                }
                val gcPct = if (bases > 0) String.format(Locale.US, "%.1f%%", gc * 100.0 / bases) else "n/a"
                ScientificFileReport(
                    filename, ext, kind, byteSize,
                    "${ext.uppercase(Locale.US)} · $records record(s) · $bases bp/aa · GC $gcPct",
                    listOf("Records: $records", "Length: $bases", "GC%: $gcPct"),
                    preview
                )
            }
            ScientificFileKind.PDB, ScientificFileKind.CIF -> {
                val lines = text.lines()
                val atoms = lines.count { it.startsWith("ATOM") || it.startsWith("HETATM") }
                val helices = lines.count { it.startsWith("HELIX") }
                val sheets = lines.count { it.startsWith("SHEET") }
                ScientificFileReport(
                    filename, ext, kind, byteSize,
                    "${ext.uppercase(Locale.US)} Structure · $atoms atoms · $helices helices · $sheets sheets",
                    listOf("Atoms: $atoms", "Helices: $helices", "Sheets: $sheets"),
                    preview
                )
            }
            ScientificFileKind.CHEMISTRY -> {
                val mols = text.split("$$$$").count { it.isNotBlank() }
                ScientificFileReport(
                    filename, ext, kind, byteSize,
                    "${ext.uppercase(Locale.US)} · $mols molecule(s)",
                    listOf("Molecules: $mols"),
                    preview
                )
            }
            ScientificFileKind.MANUSCRIPT -> {
                val words = text.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }.size
                val cites = Regex("""\\cite[a-zA-Z*]*\{([^}]+)\}""").findAll(text).count()
                ScientificFileReport(
                    filename, ext, kind, byteSize,
                    "${ext.uppercase(Locale.US)} Manuscript · $words words · $cites citation commands",
                    listOf("Words: $words", "Citations: $cites"),
                    preview
                )
            }
            else -> ScientificFileReport(
                filename, ext, kind, byteSize,
                "$filename ($byteSize bytes)",
                listOf("Bytes: $byteSize"),
                preview
            )
        }
    }
}
