// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica.core

import java.security.MessageDigest
import java.util.Locale
import kotlin.math.*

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
        return digest.joinToString("") { String.format(Locale.US, "%02x", it) }
    }

    fun verifySeal(): Boolean = witnessSha256 != null && witnessSha256 == canonicalHash()
    fun sealed(): LabNoteRecord = copy(witnessSha256 = canonicalHash())
}

/**
 * Clean-room native Kotlin scientific engine for Scientifica Android.
 * Matches ScientificaCore (Swift) and scientifica-core (Rust): 118 IUPAC elements, strict bracket matching,
 * overflow protection, Locale.US formatting, Wallace/Salt DNA Tm, and guarded GRIM granularity audits.
 */
object ScientificaEngine {
    val atomicWeights: Map<String, Double> = mapOf(
        "H" to 1.008, "He" to 4.002602, "Li" to 6.94, "Be" to 9.012183, "B" to 10.81,
        "C" to 12.011, "N" to 14.007, "O" to 15.999, "F" to 18.998403, "Ne" to 20.1797,
        "Na" to 22.989769, "Mg" to 24.305, "Al" to 26.981539, "Si" to 28.085, "P" to 30.973762,
        "S" to 32.06, "Cl" to 35.45, "Ar" to 39.948, "K" to 39.0983, "Ca" to 40.078,
        "Sc" to 44.955908, "Ti" to 47.867, "V" to 50.9415, "Cr" to 51.9961, "Mn" to 54.938044,
        "Fe" to 55.845, "Co" to 58.933194, "Ni" to 58.6934, "Cu" to 63.546, "Zn" to 65.38,
        "Ga" to 69.723, "Ge" to 72.630, "As" to 74.921595, "Se" to 78.971, "Br" to 79.904,
        "Kr" to 83.798, "Rb" to 85.4678, "Sr" to 87.62, "Y" to 88.90584, "Zr" to 91.224,
        "Nb" to 92.90637, "Mo" to 95.95, "Tc" to 98.0, "Ru" to 101.07, "Rh" to 102.9055,
        "Pd" to 106.42, "Ag" to 107.8682, "Cd" to 112.414, "In" to 114.818, "Sn" to 118.71,
        "Sb" to 121.76, "Te" to 127.60, "I" to 126.90447, "Xe" to 131.293, "Cs" to 132.90545,
        "Ba" to 137.327, "La" to 138.90547, "Ce" to 140.116, "Pr" to 140.90766, "Nd" to 144.242,
        "Pm" to 145.0, "Sm" to 150.36, "Eu" to 151.964, "Gd" to 157.25, "Tb" to 158.92535,
        "Dy" to 162.500, "Ho" to 164.93033, "Er" to 167.259, "Tm" to 168.93422, "Yb" to 173.045,
        "Lu" to 174.9668, "Hf" to 178.49, "Ta" to 180.94788, "W" to 183.84, "Re" to 186.207,
        "Os" to 190.23, "Ir" to 192.217, "Pt" to 195.084, "Au" to 196.966569, "Hg" to 200.592,
        "Tl" to 204.38, "Pb" to 207.2, "Bi" to 208.9804, "Po" to 209.0, "At" to 210.0,
        "Rn" to 222.0, "Fr" to 223.0, "Ra" to 226.0, "Ac" to 227.0, "Th" to 232.0377,
        "Pa" to 231.03588, "U" to 238.02891, "Np" to 237.0, "Pu" to 244.0, "Am" to 243.0,
        "Cm" to 247.0, "Bk" to 247.0, "Cf" to 251.0, "Es" to 252.0, "Fm" to 257.0,
        "Md" to 258.0, "No" to 259.0, "Lr" to 266.0, "Rf" to 267.0, "Db" to 268.0,
        "Sg" to 269.0, "Bh" to 270.0, "Hs" to 277.0, "Mt" to 278.0, "Ds" to 281.0,
        "Rg" to 282.0, "Cn" to 285.0, "Nh" to 286.0, "Fl" to 289.0, "Mc" to 290.0,
        "Lv" to 293.0, "Ts" to 294.0, "Og" to 294.0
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
        val cleaned = raw.trim().replace(" ", "")
        if (cleaned.isEmpty() || cleaned.length > 2000) return null
        val segments = cleaned.replace('·', '.').replace('*', '.').split('.')
        val total = mutableMapOf<String, Int>()
        for (seg in segments) {
            val s = seg.trim()
            if (s.isEmpty()) continue
            var idx = 0
            var mult = 0L
            while (idx < s.length && s[idx].isDigit()) {
                mult = mult * 10L + (s[idx] - '0')
                if (mult > 10_000L) return null
                idx++
            }
            if (idx > 0 && mult == 0L) return null
            val factor = if (mult > 0L) mult.toInt() else 1
            val parsed = parseSegment(s.substring(idx)) ?: return null
            for ((k, v) in parsed) {
                val sum = (total[k] ?: 0).toLong() + v.toLong() * factor.toLong()
                if (sum > Int.MAX_VALUE) return null
                total[k] = sum.toInt()
            }
        }
        if (total.isEmpty()) return null
        var mass = 0.0
        for ((sym, cnt) in total) {
            val w = atomicWeights[sym] ?: return null
            mass += w * cnt
        }
        return FormulaResult(raw.trim(), mass, total)
    }

    private fun parseSegment(s: String): Map<String, Int>? {
        var i = 0
        val stack = ArrayDeque<Pair<Char?, MutableMap<String, Int>>>()
        stack.addLast(null to mutableMapOf())

        fun readInt(): Int? {
            val start = i
            var v = 0L
            while (i < s.length && s[i].isDigit()) {
                v = v * 10L + (s[i] - '0')
                if (v > 100_000L) return null
                i++
            }
            if (i == start) return 1
            return if (v > 0L) v.toInt() else null
        }

        while (i < s.length) {
            val ch = s[i]
            when {
                ch == '(' || ch == '[' -> {
                    if (stack.size > 32) return null
                    stack.addLast(ch to mutableMapOf())
                    i++
                }
                ch == ')' || ch == ']' -> {
                    if (stack.size <= 1) return null
                    val expected = if (ch == ')') '(' else '['
                    i++
                    val m = readInt() ?: return null
                    val (opener, group) = stack.removeLast()
                    if (opener != expected) return null
                    val top = stack.last().second
                    for ((k, v) in group) {
                        val prod = v.toLong() * m.toLong()
                        val sum = (top[k] ?: 0).toLong() + prod
                        if (prod > Int.MAX_VALUE || sum > Int.MAX_VALUE) return null
                        top[k] = sum.toInt()
                    }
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
                    val cnt = readInt() ?: return null
                    val top = stack.last().second
                    val sum = (top[sym] ?: 0).toLong() + cnt.toLong()
                    if (sum > Int.MAX_VALUE) return null
                    top[sym] = sum.toInt()
                }
                else -> return null
            }
        }
        return if (stack.size == 1) stack.last().second else null
    }

    fun grimTest(reportedMean: Double, sampleSize: Int, decimalPlaces: Int = 2): GrimResult {
        if (!reportedMean.isFinite() || sampleSize <= 0 || decimalPlaces < 0 || decimalPlaces > 6) {
            return GrimResult(false, 0.0, "GRIM requires finite mean and sample size n >= 1.")
        }
        val scale = 10.0.pow(decimalPlaces)
        if (sampleSize >= scale) {
            return GrimResult(true, reportedMean, "Uninformative when n ($sampleSize) ≥ 10^$decimalPlaces.")
        }
        val target = reportedMean * sampleSize
        if (abs(target) > Long.MAX_VALUE / 4.0) {
            return GrimResult(false, reportedMean, "Reported mean out of integer granularity range.")
        }
        val lo = floor(target).toLong()
        val hi = ceil(target).toLong()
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
            String.format(Locale.US, "GRIM Pass: mean %.$decimalPlaces" + "f is reachable for n = %d.", reportedMean, sampleSize)
        } else {
            String.format(Locale.US, "GRIM FAIL: no integer sum / %d rounds to %.$decimalPlaces" + "f (nearest: %.$decimalPlaces" + "f).", sampleSize, reportedMean, rounded)
        }
        return GrimResult(possible, rounded, msg)
    }

    fun welchTTest(rawA: List<Double>, rawB: List<Double>): WelchResult? {
        val a = rawA.filter { it.isFinite() }
        val b = rawB.filter { it.isFinite() }
        if (a.size < 2 || b.size < 2) return null
        val ma = a.average()
        val mb = b.average()
        val va = a.sumOf { (it - ma).pow(2) } / (a.size - 1)
        val vb = b.sumOf { (it - mb).pow(2) } / (b.size - 1)
        val se = sqrt(va / a.size + vb / b.size)
        if (!se.isFinite() || se <= 0.0) return null
        val t = (ma - mb) / se
        val num = (va / a.size + vb / b.size).pow(2)
        val den = (va / a.size).pow(2) / (a.size - 1) + (vb / b.size).pow(2) / (b.size - 1)
        val df = if (den > 0) num / den else (a.size + b.size - 2).toDouble()
        val pooled = sqrt(((a.size - 1) * va + (b.size - 1) * vb) / (a.size + b.size - 2))
        val d = if (pooled > 0) (ma - mb) / pooled else 0.0
        if (!t.isFinite() || !df.isFinite() || !d.isFinite()) return null
        return WelchResult(t, df, d, ma, mb)
    }

    fun cohensKappa(aIncBInc: Int, aIncBExc: Int, aExcBInc: Int, aExcBExc: Int): Double? {
        if (aIncBInc < 0 || aIncBExc < 0 || aExcBInc < 0 || aExcBExc < 0) return null
        val n = aIncBInc.toLong() + aIncBExc.toLong() + aExcBInc.toLong() + aExcBExc.toLong()
        if (n <= 0L) return null
        val nd = n.toDouble()
        val po = (aIncBInc + aExcBExc) / nd
        val pa = (aIncBInc + aIncBExc) / nd
        val pb = (aIncBInc + aExcBInc) / nd
        val pe = pa * pb + (1.0 - pa) * (1.0 - pb)
        return if (abs(1.0 - pe) < 1e-12) 1.0 else (po - pe) / (1.0 - pe)
    }

    fun analyzeDNA(raw: String): DnaResult? {
        val seq = raw.uppercase(Locale.US).replace('U', 'T').filter { it in setOf('A', 'T', 'G', 'C') }
        if (seq.isEmpty()) return null
        val gcCount = seq.count { it == 'G' || it == 'C' }
        val atCount = seq.length - gcCount
        val gc = gcCount * 100.0 / seq.length
        val rev = seq.reversed().map { when (it) { 'A' -> 'T'; 'T' -> 'A'; 'G' -> 'C'; 'C' -> 'G'; else -> 'N' } }.joinToString("")
        // Wallace rule for short oligos (< 14 bp); 50 mM Na+ salt-adjusted Tm for >= 14 bp
        val tm = if (seq.length < 14) {
            2.0 * atCount + 4.0 * gcCount
        } else {
            81.5 + 16.6 * log10(0.05) + 0.41 * gc - (675.0 / seq.length)
        }
        return DnaResult(seq.length, gc, rev, tm)
    }

    fun evaluateOmni(query: String): String {
        val q = query.trim()
        if (q.isEmpty()) return "Try: MW CuSO4·5H2O · 532 nm to eV · 37 C to K · grim 3.45 18 · dna ATGCGATC"
        val lower = q.lowercase(Locale.US)
        if (lower.startsWith("mw ")) {
            val res = parseFormula(q.substring(3))
            return res?.let { String.format(Locale.US, "%s = %.4f g/mol", it.formula, it.molarMass) } ?: "Could not parse formula."
        }
        if (lower.startsWith("grim ")) {
            val parts = q.substring(5).trim().split(Regex("\\s+"))
            val meanStr = parts.getOrNull(0) ?: ""
            val m = meanStr.toDoubleOrNull()
            val n = parts.getOrNull(1)?.toIntOrNull()
            val dec = if (meanStr.contains(".")) meanStr.substringAfter(".").length.coerceIn(0, 6) else 2
            if (m != null && n != null) return grimTest(m, n, dec).summary
        }
        if (lower.startsWith("dna ")) {
            val d = analyzeDNA(q.substring(4))
            return d?.let { String.format(Locale.US, "%d bp · GC %.1f%% · Tm %.1f °C · RevComp: %s", it.length, it.gcPercent, it.saltTmC, it.revComp) } ?: "Enter A/T/G/C bases."
        }
        if (lower.contains(" to ")) {
            val parts = lower.split(" to ")
            val lhs = parts[0].trim().split(Regex("\\s+"))
            val v = lhs.getOrNull(0)?.toDoubleOrNull()
            val fromU = lhs.getOrNull(1) ?: ""
            val toU = parts.getOrNull(1)?.trim() ?: ""
            if (v != null) {
                if (fromU == "c" && toU == "k") return String.format(Locale.US, "%s °C = %.2f K", v, v + 273.15)
                if (fromU == "k" && toU == "c") return String.format(Locale.US, "%s K = %.2f °C", v, v - 273.15)
                if (fromU == "nm" && toU == "ev" && v > 0) return String.format(Locale.US, "%s nm = %.4f eV", v, 1239.841984 / v)
                if (fromU == "ev" && toU == "nm" && v > 0) return String.format(Locale.US, "%s eV = %.2f nm", v, 1239.841984 / v)
            }
        }
        val constant = codataConstants.firstOrNull { it.first.equals(q, true) || (q.length >= 4 && it.second.contains(q, true)) }
        if (constant != null) return "${constant.first} (${constant.second}) = ${constant.third}"
        return "No direct match. Try: MW KMnO4, 532 nm to eV, 37 C to K, grim 3.45 18, dna ATGC, or hbar."
    }
}
