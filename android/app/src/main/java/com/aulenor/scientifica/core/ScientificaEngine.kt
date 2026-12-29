// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica.core

import java.security.MessageDigest
import kotlin.math.*

data class ElementInfo(val z: Int, val symbol: String, val name: String, val mass: Double, val category: String)
data class FormulaResult(val formula: String, val molarMass: Double, val counts: Map<String, Int>)
data class GrimResult(val isPossible: Boolean, val nearestMean: Double, val summary: String)
data class WelchResult(val tStat: Double, val df: Double, val cohensD: Double, val meanA: Double, val meanB: Double)
data class DnaResult(val length: Int, val gcPercent: Double, val revComp: String, val saltTmC: Double)
data class LabNoteRecord(
    val id: String,
    val code: String,
    val title: String,
    val hypothesis: String,
    val observations: String,
    val witnessSha256: String? = null
) {
    fun canonicalHash(): String {
        val blob = listOf(id, code, title, hypothesis, observations).joinToString("\n---\n")
        val digest = MessageDigest.getInstance("SHA-256").digest(blob.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    fun verifySeal(): Boolean = witnessSha256 != null && witnessSha256 == canonicalHash()
    fun sealed(): LabNoteRecord = copy(witnessSha256 = canonicalHash())
}

/**
 * Clean-room native Kotlin scientific engine for Scientifica Android.
 * Shares exact mathematical conventions with ScientificaCore (Swift) and scientifica-cli (Rust).
 */
object ScientificaEngine {
    val atomicWeights: Map<String, Double> = mapOf(
        "H" to 1.008, "He" to 4.0026, "Li" to 6.94, "Be" to 9.0122, "B" to 10.81,
        "C" to 12.011, "N" to 14.007, "O" to 15.999, "F" to 18.9984, "Ne" to 20.1797,
        "Na" to 22.9898, "Mg" to 24.305, "Al" to 26.9815, "Si" to 28.085, "P" to 30.9738,
        "S" to 32.06, "Cl" to 35.45, "Ar" to 39.948, "K" to 39.0983, "Ca" to 40.078,
        "Fe" to 55.845, "Co" to 58.9332, "Ni" to 58.6934, "Cu" to 63.546, "Zn" to 65.38,
        "Br" to 79.904, "Ag" to 107.8682, "I" to 126.9045, "Pt" to 195.084, "Au" to 196.9666,
        "Hg" to 200.592, "Pb" to 207.2, "U" to 238.0289
    )

    val codataConstants: List<Triple<String, String, String>> = listOf(
        Triple("c", "Speed of light", "299792458 m/s (exact)"),
        Triple("h", "Planck constant", "6.62607015e-34 J·s (exact)"),
        Triple("hbar", "Reduced Planck ħ", "1.054571818e-34 J·s"),
        Triple("k_B", "Boltzmann constant", "1.380649e-23 J/K (exact)"),
        Triple("N_A", "Avogadro constant", "6.02214076e23 mol⁻¹ (exact)"),
        Triple("R", "Molar gas constant", "8.314462618 J/(mol·K)"),
        Triple("e", "Elementary charge", "1.602176634e-19 C (exact)"),
        Triple("G", "Gravitational constant", "6.67430e-11 m³/(kg·s²)")
    )

    fun parseFormula(raw: String): FormulaResult? {
        val cleaned = raw.trim()
        if (cleaned.isEmpty()) return null
        val segments = cleaned.replace('·', '.').replace('*', '.').split('.')
        val total = mutableMapOf<String, Int>()
        for (seg in segments) {
            val s = seg.trim()
            if (s.isEmpty()) continue
            var idx = 0
            var mult = 0
            while (idx < s.length && s[idx].isDigit()) {
                mult = mult * 10 + (s[idx] - '0')
                idx++
            }
            val factor = if (mult > 0) mult else 1
            val parsed = parseSegment(s.substring(idx)) ?: return null
            for ((k, v) in parsed) total[k] = (total[k] ?: 0) + v * factor
        }
        if (total.isEmpty()) return null
        var mass = 0.0
        for ((sym, cnt) in total) {
            val w = atomicWeights[sym] ?: return null
            mass += w * cnt
        }
        return FormulaResult(cleaned, mass, total)
    }

    private fun parseSegment(s: String): Map<String, Int>? {
        var i = 0
        val stack = ArrayDeque<MutableMap<String, Int>>()
        stack.addLast(mutableMapOf())

        fun readInt(): Int {
            var v = 0
            while (i < s.length && s[i].isDigit()) {
                v = v * 10 + (s[i] - '0')
                i++
            }
            return if (v > 0) v else 1
        }

        while (i < s.length) {
            val ch = s[i]
            when {
                ch == '(' || ch == '[' -> {
                    stack.addLast(mutableMapOf())
                    i++
                }
                ch == ')' || ch == ']' -> {
                    if (stack.size <= 1) return null
                    i++
                    val m = readInt()
                    val group = stack.removeLast()
                    val top = stack.last()
                    for ((k, v) in group) top[k] = (top[k] ?: 0) + v * m
                }
                ch.isUpperCase() -> {
                    val sb = StringBuilder().append(ch)
                    i++
                    while (i < s.length && s[i].isLowerCase()) {
                        sb.append(s[i])
                        i++
                    }
                    val sym = sb.toString()
                    if (!atomicWeights.containsKey(sym)) return null
                    val cnt = readInt()
                    val top = stack.last()
                    top[sym] = (top[sym] ?: 0) + cnt
                }
                else -> return null
            }
        }
        return if (stack.size == 1) stack.last() else null
    }

    fun grimTest(reportedMean: Double, sampleSize: Int, decimalPlaces: Int = 2): GrimResult {
        val scale = 10.0.pow(decimalPlaces)
        if (sampleSize >= scale) {
            return GrimResult(true, reportedMean, "Uninformative when n ($sampleSize) ≥ 10^$decimalPlaces.")
        }
        val target = reportedMean * sampleSize
        val lo = floor(target).toInt()
        val hi = ceil(target).toInt()
        val halfStep = 0.5 / scale + 1e-9
        var possible = false
        var best = lo.toDouble() / sampleSize
        var bestDiff = Double.POSITIVE_INFINITY
        for (c in listOf(lo, hi)) {
            val m = c.toDouble() / sampleSize
            val d = abs(m - reportedMean)
            if (d < bestDiff) {
                bestDiff = d
                best = m
            }
            if (d <= halfStep) possible = true
        }
        val rounded = round(best * scale) / scale
        val msg = if (possible) {
            "GRIM Pass: mean $reportedMean is reachable for n = $sampleSize."
        } else {
            "GRIM FAIL: no integer sum / $sampleSize rounds to $reportedMean (nearest: $rounded)."
        }
        return GrimResult(possible, rounded, msg)
    }

    fun welchTTest(a: List<Double>, b: List<Double>): WelchResult? {
        if (a.size < 2 || b.size < 2) return null
        val ma = a.average()
        val mb = b.average()
        val va = a.sumOf { (it - ma).pow(2) } / (a.size - 1)
        val vb = b.sumOf { (it - mb).pow(2) } / (b.size - 1)
        val se = sqrt(va / a.size + vb / b.size)
        if (se <= 0.0) return null
        val t = (ma - mb) / se
        val num = (va / a.size + vb / b.size).pow(2)
        val den = (va / a.size).pow(2) / (a.size - 1) + (vb / b.size).pow(2) / (b.size - 1)
        val df = if (den > 0) num / den else (a.size + b.size - 2).toDouble()
        val pooled = sqrt(((a.size - 1) * va + (b.size - 1) * vb) / (a.size + b.size - 2))
        val d = if (pooled > 0) (ma - mb) / pooled else 0.0
        return WelchResult(t, df, d, ma, mb)
    }

    fun cohensKappa(aIncBInc: Int, aIncBExc: Int, aExcBInc: Int, aExcBExc: Int): Double? {
        val n = aIncBInc + aIncBExc + aExcBInc + aExcBExc
        if (n <= 0) return null
        val nd = n.toDouble()
        val po = (aIncBInc + aExcBExc) / nd
        val pa = (aIncBInc + aIncBExc) / nd
        val pb = (aIncBInc + aExcBInc) / nd
        val pe = pa * pb + (1.0 - pa) * (1.0 - pb)
        return if (abs(1.0 - pe) < 1e-12) 1.0 else (po - pe) / (1.0 - pe)
    }

    fun analyzeDNA(raw: String): DnaResult? {
        val seq = raw.uppercase().filter { it in setOf('A', 'T', 'G', 'C') }
        if (seq.isEmpty()) return null
        val gc = seq.count { it == 'G' || it == 'C' } * 100.0 / seq.length
        val rev = seq.reversed().map { when (it) { 'A' -> 'T'; 'T' -> 'A'; 'G' -> 'C'; 'C' -> 'G'; else -> 'N' } }.joinToString("")
        val tm = 81.5 + 16.6 * log10(0.05) + 0.41 * gc - (675.0 / seq.length)
        return DnaResult(seq.length, gc, rev, tm)
    }

    fun evaluateOmni(query: String): String {
        val q = query.trim()
        if (q.isEmpty()) return "Try: MW C6H12O6 · 532 nm to eV · 37 C to K · grim 3.45 18 · dna ATGCGATC"
        val lower = q.lowercase()
        if (lower.startsWith("mw ")) {
            val res = parseFormula(q.substring(3))
            return res?.let { "${it.formula} = %.4f g/mol".format(it.molarMass) } ?: "Could not parse formula."
        }
        if (lower.startsWith("grim ")) {
            val parts = q.substring(5).trim().split(Regex("\\s+"))
            val m = parts.getOrNull(0)?.toDoubleOrNull()
            val n = parts.getOrNull(1)?.toIntOrNull()
            if (m != null && n != null) return grimTest(m, n).summary
        }
        if (lower.startsWith("dna ")) {
            val d = analyzeDNA(q.substring(4))
            return d?.let { "${it.length} bp · GC %.1f%% · Tm %.1f °C · RevComp: ${it.revComp}".format(it.gcPercent, it.saltTmC) } ?: "Enter A/T/G/C bases."
        }
        if (lower.contains(" to ")) {
            val parts = lower.split(" to ")
            val lhs = parts[0].trim().split(Regex("\\s+"))
            val v = lhs.getOrNull(0)?.toDoubleOrNull()
            val fromU = lhs.getOrNull(1) ?: ""
            val toU = parts.getOrNull(1)?.trim() ?: ""
            if (v != null) {
                if (fromU == "c" && toU == "k") return "$v °C = %.2f K".format(v + 273.15)
                if (fromU == "k" && toU == "c") return "$v K = %.2f °C".format(v - 273.15)
                if (fromU == "nm" && toU == "ev" && v > 0) return "$v nm = %.4f eV".format(1239.841984 / v)
                if (fromU == "ev" && toU == "nm" && v > 0) return "$v eV = %.2f nm".format(1239.841984 / v)
            }
        }
        val constant = codataConstants.firstOrNull { it.first.equals(q, true) || it.second.contains(q, true) }
        if (constant != null) return "${constant.first} (${constant.second}) = ${constant.third}"
        return "No direct match. Try: MW H2SO4, 532 nm to eV, 37 C to K, grim 3.45 18, dna ATGC, or hbar."
    }
}
