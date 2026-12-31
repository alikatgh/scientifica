// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica.core

import java.security.MessageDigest
import java.util.Locale
import kotlin.math.*

data class FormulaResult(val formula: String, val molarMass: Double, val counts: Map<String, Int>)
data class GrimResult(val isPossible: Boolean, val nearestMean: Double, val summary: String)
data class GrimmerResult(val passed: Boolean, val grimPassed: Boolean, val reason: String, val nearestValidSd: Double?)
data class StatCheckFinding(val line: Int, val rawExcerpt: String, val testKind: String, val reportedP: Double, val computedP: Double, val status: String)
data class BlindLeakFinding(val line: Int, val category: String, val matched: String)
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
        if (lower.startsWith("grimmer ")) {
            val parts = q.substring(8).trim().split(Regex("\\s+"))
            val mStr = parts.getOrNull(0) ?: ""
            val sdStr = parts.getOrNull(1) ?: ""
            val m = mStr.toDoubleOrNull()
            val sd = sdStr.toDoubleOrNull()
            val n = parts.getOrNull(2)?.toIntOrNull()
            val dm = if (mStr.contains(".")) mStr.substringAfter(".").length.coerceIn(0, 6) else 2
            val ds = if (sdStr.contains(".")) sdStr.substringAfter(".").length.coerceIn(0, 6) else 2
            if (m != null && sd != null && n != null) return grimmerTest(m, sd, n, dm, ds).reason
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
        return "No direct match. Try: MW KMnO4, 532 nm to eV, 37 C to K, grim 3.45 18, grimmer 5.00 1.00 10, dna ATGC, or hbar."
    }

    // MARK: - GRIMMER Variance / SD Granularity Auditor (Anaya 2016)
    fun grimmerTest(mean: Double, sd: Double, n: Int, meanDecimals: Int = 2, sdDecimals: Int = 2, sampleSd: Boolean = true): GrimmerResult {
        if (!mean.isFinite() || !sd.isFinite() || sd < 0.0 || n < 2) {
            return GrimmerResult(false, false, "Invalid inputs: requires finite mean, sd >= 0, and n >= 2", null)
        }
        val dm = meanDecimals.coerceIn(0, 6)
        val ds = sdDecimals.coerceIn(0, 6)
        val epsM = 0.5 * 10.0.pow(-dm) + 1e-12
        val epsS = 0.5 * 10.0.pow(-ds) + 1e-12
        val nf = n.toDouble()
        val denom = if (sampleSd) (n - 1).toDouble() else nf

        val sMin = ceil((mean - epsM) * nf).toLong()
        val sMax = floor((mean + epsM) * nf).toLong()
        if (sMin > sMax) {
            return GrimmerResult(false, false, String.format(Locale.US, "GRIM failed for mean %." + dm + "f (n = %d)", mean, n), null)
        }
        if (sMax - sMin > 500L) return GrimmerResult(true, true, "Granularity non-constraining for large n", sd)

        val sdLo = max(0.0, sd - epsS)
        val sdHi = sd + epsS
        var bestNearest: Double? = null
        var bestDist = Double.POSITIVE_INFINITY

        for (s in sMin..sMax) {
            val sf = s.toDouble()
            val q = floor(sf / nf).toLong()
            val r = s - n.toLong() * q
            val qMin = (n.toLong() - r) * q * q + r * (q + 1L) * (q + 1L)
            val base = (sf * sf) / nf
            val qLo = ceil(denom * sdLo * sdLo + base - 1e-9).toLong()
            val qHi = floor(denom * sdHi * sdHi + base + 1e-9).toLong()
            val parity = ((s % 2L) + 2L) % 2L

            val start = max(qLo, qMin)
            if (start <= qHi) {
                val firstValid = if ((((start % 2L) + 2L) % 2L) == parity) start else start + 1L
                if (firstValid <= qHi) {
                    val exactSd = sqrt(max(0.0, firstValid.toDouble() - base) / denom)
                    return GrimmerResult(true, true, String.format(Locale.US, "GRIMMER PASS (S=%d, Q=%d, SD=%.4f)", s, firstValid, exactSd), exactSd)
                }
            }

            val targetQ = round(denom * sd * sd + base).toLong()
            for (offset in -3L..3L) {
                val candQ = max(qMin, targetQ + offset)
                if ((((candQ % 2L) + 2L) % 2L) != parity) continue
                val candSd = sqrt(max(0.0, candQ.toDouble() - base) / denom)
                val dist = abs(candSd - sd)
                if (dist < bestDist) {
                    bestDist = dist
                    bestNearest = candSd
                }
            }
        }
        val msg = bestNearest?.let {
            String.format(Locale.US, "GRIMMER FAIL: SD %." + ds + "f impossible (n=%d); nearest valid SD = %." + ds + "f", sd, n, it)
        } ?: "GRIMMER FAIL"
        return GrimmerResult(false, true, msg, bestNearest)
    }

    // MARK: - statcheck Statistical Reporting Consistency Auditor (Nuijten et al. 2016)
    private fun lgamma(z: Double): Double {
        val g = 7.0
        val p = doubleArrayOf(
            0.99999999999980993, 676.5203681218851, -1259.1392167224028,
            771.32342877765313, -176.61502916214059, 12.507343278686905,
            -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7
        )
        if (z < 0.5) return ln(PI / sin(PI * z)) - lgamma(1.0 - z)
        val zm = z - 1.0
        var x = p[0]
        for (i in 1 until p.size) x += p[i] / (zm + i)
        val t = zm + g + 0.5
        return 0.5 * ln(2.0 * PI) + (zm + 0.5) * ln(t) - t + ln(x)
    }

    private fun regularizedBeta(x: Double, a: Double, b: Double): Double {
        if (x <= 0.0) return 0.0
        if (x >= 1.0) return 1.0
        val bt = exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * ln(x) + b * ln(1.0 - x))
        fun cf(xv: Double, av: Double, bv: Double): Double {
            val eps = 3e-12; val fpMin = 1e-30
            val qab = av + bv; val qap = av + 1.0; val qam = av - 1.0
            var c = 1.0; var d = 1.0 - qab * xv / qap
            if (abs(d) < fpMin) d = fpMin
            d = 1.0 / d; var h = d
            for (m in 1..200) {
                val m2 = 2.0 * m; val md = m.toDouble()
                var aa = md * (bv - md) * xv / ((qam + m2) * (av + m2))
                d = 1.0 + aa * d; if (abs(d) < fpMin) d = fpMin
                c = 1.0 + aa / c; if (abs(c) < fpMin) c = fpMin
                d = 1.0 / d; h *= d * c
                aa = -(av + md) * (qab + md) * xv / ((av + m2) * (qap + m2))
                d = 1.0 + aa * d; if (abs(d) < fpMin) d = fpMin
                c = 1.0 + aa / c; if (abs(c) < fpMin) c = fpMin
                d = 1.0 / d
                val del = d * c
                h *= del
                if (abs(del - 1.0) < eps) break
            }
            return h
        }
        return if (x < (a + 1.0) / (a + b + 2.0)) bt * cf(x, a, b) / a else 1.0 - bt * cf(1.0 - x, b, a) / b
    }

    private fun chiSquareUpperTailP(chi2: Double, df: Double): Double {
        if (!chi2.isFinite() || !df.isFinite() || df <= 0.0 || chi2 < 0.0) return 1.0
        if (chi2 == 0.0) return 1.0
        val a = df / 2.0; val x = chi2 / 2.0; val gln = lgamma(a)
        if (x < a + 1.0) {
            var ap = a; var sum = 1.0 / a; var del = sum
            for (i in 0 until 200) {
                ap += 1.0; del *= x / ap; sum += del
                if (abs(del) < abs(sum) * 3e-12) break
            }
            return (1.0 - sum * exp(-x + a * ln(x) - gln)).coerceIn(0.0, 1.0)
        }
        val fpMin = 1e-30
        var b = x + 1.0 - a; var c = 1.0 / fpMin; var d = 1.0 / b; var h = d
        for (i in 1..200) {
            val an = -i * (i - a)
            b += 2.0
            d = an * d + b; if (abs(d) < fpMin) d = fpMin
            c = b + an / c; if (abs(c) < fpMin) c = fpMin
            d = 1.0 / d
            val del = d * c
            h *= del
            if (abs(del - 1.0) < 3e-12) break
        }
        return (exp(-x + a * ln(x) - gln) * h).coerceIn(0.0, 1.0)
    }

    private fun erfcApprox(x: Double): Double {
        val z = abs(x)
        val t = 1.0 / (1.0 + 0.5 * z)
        val ans = t * exp(
            -z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 +
                t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 +
                t * (-0.82215223 + t * 0.17087277))))))))
        )
        return if (x >= 0.0) ans else 2.0 - ans
    }

    fun runStatCheck(text: String): List<StatCheckFinding> {
        val re = Regex("""(?<![A-Za-z0-9])(chi2|Chi2|X2|[tTF]|[r]|[zZ])\s*(?:\(\s*([0-9]+(?:\.[0-9]+)?)(?:\s*,\s*(?:[Nn]\s*=\s*[0-9]+|([0-9]+(?:\.[0-9]+)?)))?\s*\))?\s*=\s*([+-]?[0-9]+(?:\.[0-9]+)?)\s*[,;]\s*[pP]\s*(<=|>=|=|<|>)\s*(0?\.[0-9]+|[01](?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)""")
        val out = mutableListOf<StatCheckFinding>()
        text.lines().forEachIndexed { idx, rawLine ->
            val norm = rawLine.replace("χ²", "chi2").replace("χ2", "chi2").replace("\\chi^2", "chi2").replace("−", "-").replace("$", " ")
            for (m in re.findAll(norm)) {
                val sym = m.groupValues[1]
                val df1 = m.groupValues[2].toDoubleOrNull()
                val df2 = m.groupValues[3].toDoubleOrNull()
                val stat = m.groupValues[4].toDoubleOrNull() ?: continue
                val comp = m.groupValues[5]
                val pTok = m.groupValues[6]
                val repP = pTok.toDoubleOrNull() ?: continue
                if (repP < 0.0 || repP > 1.0) continue

                val (kind, computedP) = when (sym) {
                    "t", "T" -> {
                        val df = df1 ?: continue
                        if (df <= 0.0) continue
                        "t" to regularizedBeta(df / (df + stat * stat), df / 2.0, 0.5).coerceIn(0.0, 1.0)
                    }
                    "F" -> {
                        val d1 = df1 ?: continue; val d2 = df2 ?: continue
                        if (d1 <= 0.0 || d2 <= 0.0 || stat < 0.0) continue
                        "F" to (if (stat == 0.0) 1.0 else regularizedBeta(d2 / (d2 + d1 * stat), d2 / 2.0, d1 / 2.0)).coerceIn(0.0, 1.0)
                    }
                    "r" -> {
                        val df = df1 ?: continue
                        if (df <= 0.0 || abs(stat) > 1.0) continue
                        val denom = 1.0 - stat * stat
                        val p = if (abs(denom) < 1e-15) 0.0 else {
                            val tv = abs(stat) * sqrt(df / denom)
                            regularizedBeta(df / (df + tv * tv), df / 2.0, 0.5)
                        }
                        "r" to p.coerceIn(0.0, 1.0)
                    }
                    "z", "Z" -> "z" to erfcApprox(abs(stat) / sqrt(2.0)).coerceIn(0.0, 1.0)
                    else -> {
                        val df = df1 ?: continue
                        if (df <= 0.0 || stat < 0.0) continue
                        "chi2" to chiSquareUpperTailP(stat, df)
                    }
                }

                val dec = if (pTok.contains(".")) pTok.substringAfter(".").length.coerceIn(1, 6) else 2
                val tol = 0.5 * 10.0.pow(-dec) + 1e-6
                val consistent = when (comp) {
                    "=" -> abs(computedP - repP) <= tol
                    "<", "<=" -> computedP <= repP + tol
                    else -> computedP >= repP - tol
                }
                val status = if (consistent) "consistent" else {
                    val repSig = if (comp == "=") repP < 0.05 else if (comp == "<" || comp == "<=") repP <= 0.05 else false
                    if (repSig != (computedP < 0.05)) "decisionError" else "inconsistency"
                }
                out.add(StatCheckFinding(idx + 1, m.value, kind, repP, computedP, status))
            }
        }
        return out
    }

    // MARK: - Double-Blind Peer-Review Anonymization Auditor
    fun auditDoubleBlind(text: String, customDenyTerms: List<String> = emptyList()): List<BlindLeakFinding> {
        val leaks = mutableListOf<BlindLeakFinding>()
        val selfPhrases = listOf(
            "in our previous work", "our previous paper", "our earlier work",
            "we previously showed", "we previously introduced", "our laboratory",
            "our lab ", "our institution", "funded by", "supported by grant", "grant no.", "grant #"
        )
        val ackMarkers = listOf("\\section*{acknowledg", "\\section{acknowledg", "\\begin{acks}", "\\thanks{", "## acknowledg")
        val nonAnonHosts = listOf("github.com/", "gitlab.com/", "bitbucket.org/", "huggingface.co/")
        val emailRe = Regex("""\b[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b""")
        val orcidRe = Regex("""\b\d{4}-\d{4}-\d{4}-\d{3}[\dX]\b""")
        val denyLower = customDenyTerms.map { it.trim().lowercase(Locale.US) }.filter { it.length >= 2 }

        text.lines().forEachIndexed { idx, raw ->
            val trimmed = raw.trim()
            if (trimmed.isEmpty() || trimmed.startsWith("%")) return@forEachIndexed
            val lower = raw.lowercase(Locale.US)
            val line = idx + 1
            selfPhrases.firstOrNull { lower.contains(it) }?.let { leaks.add(BlindLeakFinding(line, "Self-Identifying Phrase", it)) }
            ackMarkers.firstOrNull { lower.contains(it) }?.let { leaks.add(BlindLeakFinding(line, "Acknowledgments / Funding", it)) }
            if (!lower.contains("anonymous.4open.science")) {
                nonAnonHosts.firstOrNull { lower.contains(it) }?.let { leaks.add(BlindLeakFinding(line, "Non-Anonymous Repository URL", it)) }
            }
            emailRe.find(raw)?.let { leaks.add(BlindLeakFinding(line, "Author Email Address", it.value)) }
            orcidRe.find(raw)?.let { leaks.add(BlindLeakFinding(line, "Author ORCID", it.value)) }
            denyLower.filter { lower.contains(it) }.forEach { leaks.add(BlindLeakFinding(line, "Denied Author / Institution", it)) }
        }
        return leaks
    }

    // MARK: - ROC-AUC (Hanley-McNeil SE) & Kaplan-Meier Survival + Mantel-Cox Log-Rank (v4.1)

    data class RocPoint(val threshold: Double, val fpr: Double, val tpr: Double)
    data class RocAucResult(
        val auc: Double,
        val seHanleyMcNeil: Double,
        val ci95Low: Double,
        val ci95High: Double,
        val optimalThreshold: Double,
        val optimalYoudenJ: Double,
        val optimalSensitivity: Double,
        val optimalSpecificity: Double,
        val nPos: Int,
        val nNeg: Int,
        val curve: List<RocPoint>
    )

    fun computeRocAuc(scoresAndLabels: List<Pair<Double, Boolean>>): RocAucResult? {
        val pairs = scoresAndLabels.filter { it.first.isFinite() }.sortedByDescending { it.first }
        val nPos = pairs.count { it.second }
        val nNeg = pairs.size - nPos
        if (nPos == 0 || nNeg == 0) return null
        val curve = mutableListOf(RocPoint(Double.POSITIVE_INFINITY, 0.0, 0.0))
        var tp = 0; var fp = 0; var i = 0
        while (i < pairs.size) {
            val thr = pairs[i].first
            while (i < pairs.size && abs(pairs[i].first - thr) <= 1e-12) {
                if (pairs[i].second) tp++ else fp++
                i++
            }
            curve.add(RocPoint(thr, fp.toDouble() / nNeg, tp.toDouble() / nPos))
        }
        var auc = 0.0
        for (k in 1 until curve.size) {
            auc += (curve[k].fpr - curve[k - 1].fpr) * 0.5 * (curve[k - 1].tpr + curve[k].tpr)
        }
        auc = auc.coerceIn(0.0, 1.0)
        val q1 = auc / (2.0 - auc)
        val q2 = (2.0 * auc * auc) / (1.0 + auc)
        val n1 = nPos.toDouble(); val n0 = nNeg.toDouble()
        val se = sqrt(((auc * (1.0 - auc) + (n1 - 1.0) * (q1 - auc * auc) + (n0 - 1.0) * (q2 - auc * auc)) / (n1 * n0)).coerceAtLeast(0.0))
        var bestJ = -2.0; var best = curve[1]
        for (pt in curve.drop(1)) {
            val j = pt.tpr - pt.fpr
            if (j > bestJ) { bestJ = j; best = pt }
        }
        return RocAucResult(
            auc = auc,
            seHanleyMcNeil = se,
            ci95Low = (auc - 1.959964 * se).coerceIn(0.0, 1.0),
            ci95High = (auc + 1.959964 * se).coerceIn(0.0, 1.0),
            optimalThreshold = best.threshold,
            optimalYoudenJ = bestJ,
            optimalSensitivity = best.tpr,
            optimalSpecificity = 1.0 - best.fpr,
            nPos = nPos,
            nNeg = nNeg,
            curve = curve
        )
    }

    data class SurvivalObs(val time: Double, val event: Boolean, val group: Int = 0)
    data class KmPoint(val time: Double, val survival: Double, val seGreenwood: Double, val atRisk: Int, val events: Int, val censored: Int)
    data class KmGroupSummary(val group: Int, val n: Int, val events: Int, val medianSurvival: Double?, val points: List<KmPoint>)
    data class KaplanMeierResult(
        val groupA: KmGroupSummary,
        val groupB: KmGroupSummary?,
        val logRankChi2: Double?,
        val logRankP: Double?,
        val hazardRatioApprox: Double?
    )

    private fun computeSingleKm(group: Int, obs: List<Pair<Double, Boolean>>): KmGroupSummary {
        val sorted = obs.filter { it.first.isFinite() && it.first >= 0.0 }.sortedBy { it.first }
        val nTotal = sorted.size
        val totalEvents = sorted.count { it.second }
        val pts = mutableListOf(KmPoint(0.0, 1.0, 0.0, nTotal, 0, 0))
        var atRisk = nTotal; var surv = 1.0; var gw = 0.0; var median: Double? = null
        var i = 0
        while (i < sorted.size) {
            val t = sorted[i].first
            var d = 0; var c = 0
            while (i < sorted.size && abs(sorted[i].first - t) <= 1e-12) {
                if (sorted[i].second) d++ else c++
                i++
            }
            if (d > 0 && atRisk > 0) {
                surv *= 1.0 - d.toDouble() / atRisk.toDouble()
                if (atRisk > d) gw += d.toDouble() / (atRisk.toDouble() * (atRisk - d).toDouble())
                if (median == null && surv <= 0.5 + 1e-12) median = t
            }
            pts.add(KmPoint(t, surv.coerceIn(0.0, 1.0), (surv * sqrt(gw)).coerceIn(0.0, 1.0), atRisk, d, c))
            atRisk = (atRisk - d - c).coerceAtLeast(0)
        }
        return KmGroupSummary(group, nTotal, totalEvents, median, pts)
    }

    fun kaplanMeierLogRank(observations: List<SurvivalObs>): KaplanMeierResult? {
        val aObs = observations.filter { it.group == 0 && it.time.isFinite() && it.time >= 0.0 }.map { it.time to it.event }
        val bObs = observations.filter { it.group == 1 && it.time.isFinite() && it.time >= 0.0 }.map { it.time to it.event }
        if (aObs.isEmpty()) return null
        val groupA = computeSingleKm(0, aObs)
        if (bObs.isEmpty()) return KaplanMeierResult(groupA, null, null, null, null)
        val groupB = computeSingleKm(1, bObs)
        val uniqueTimes = mutableListOf<Double>()
        for (t in (aObs + bObs).filter { it.second }.map { it.first }.sorted()) {
            if (uniqueTimes.lastOrNull()?.let { abs(it - t) <= 1e-12 } == true) continue
            uniqueTimes.add(t)
        }
        var o1 = 0.0; var e1 = 0.0; var o2 = 0.0; var e2 = 0.0; var vSum = 0.0
        for (t in uniqueTimes) {
            val n1 = aObs.count { it.first >= t - 1e-12 }.toDouble()
            val n2 = bObs.count { it.first >= t - 1e-12 }.toDouble()
            val n = n1 + n2
            if (n <= 1.0) continue
            val d1 = aObs.count { it.second && abs(it.first - t) <= 1e-12 }.toDouble()
            val d2 = bObs.count { it.second && abs(it.first - t) <= 1e-12 }.toDouble()
            val d = d1 + d2
            o1 += d1; e1 += n1 * (d / n)
            o2 += d2; e2 += n2 * (d / n)
            vSum += (n1 * n2 * d * (n - d)) / (n * n * (n - 1.0))
        }
        val chi2 = if (vSum > 1e-12) (o1 - e1).pow(2) / vSum else 0.0
        val pVal = if (vSum > 1e-12) chiSquareUpperTailP(chi2, 1.0) else 1.0
        val hr = if (o1 > 0.0 && e1 > 0.0 && e2 > 0.0) (o2 / e2) / (o1 / e1) else null
        return KaplanMeierResult(groupA, groupB, chi2, pVal, hr)
    }

    // MARK: - Egger's Funnel Asymmetry, Tie-Corrected Mann-Whitney U, OLS Regression & ANOVA + Tukey (v4.3)

    data class MetaStudy(val label: String, val effect: Double, val se: Double)
    data class EggerBiasResult(val kStudies: Int, val intercept: Double, val slope: Double, val se: Double, val tStat: Double, val df: Double, val pTwoTailed: Double)
    data class MannWhitneyResult(val nA: Int, val nB: Int, val uStat: Double, val zScore: Double, val pTwoTailed: Double, val rankBiserialR: Double, val tieCorrection: Double)
    data class RegressionResult(
        val n: Int, val pearsonR: Double, val rSquared: Double, val pearsonP: Double,
        val spearmanRho: Double, val spearmanP: Double, val slope: Double, val intercept: Double,
        val slopeSe: Double, val slopeCi95Low: Double, val slopeCi95High: Double, val residualSe: Double
    )
    data class AnovaPairwise(val groupA: String, val groupB: String, val meanDiff: Double, val tukeyQ: Double, val rawP: Double, val holmP: Double)
    data class AnovaResult(val kGroups: Int, val totalN: Int, val dfBetween: Double, val dfWithin: Double, val fStat: Double, val pValue: Double, val etaSquared: Double, val omegaSquared: Double, val pairwise: List<AnovaPairwise>)

    private fun studentTTwoTailedP(tAbs: Double, df: Double): Double {
        if (!tAbs.isFinite() || !df.isFinite() || df <= 0.0) return 1.0
        return regularizedBeta(df / (df + tAbs * tAbs), df / 2.0, 0.5).coerceIn(0.0, 1.0)
    }

    private fun studentTCrit95(df: Double): Double {
        if (df > 500.0) return 1.95996398454
        var lo = 1.9; var hi = 13.0
        repeat(48) {
            val mid = 0.5 * (lo + hi)
            if (studentTTwoTailedP(mid, df) > 0.05) lo = mid else hi = mid
        }
        return 0.5 * (lo + hi)
    }

    private fun averageRanksAndTies(values: List<Double>): Pair<DoubleArray, Double> {
        val n = values.size
        val indexed = values.indices.sortedBy { values[it] }
        val ranks = DoubleArray(n)
        var tieCubic = 0.0
        var i = 0
        while (i < n) {
            var j = i
            while (j + 1 < n && abs(values[indexed[j + 1]] - values[indexed[i]]) <= 1e-12) j++
            val avg = (i + j + 2).toDouble() / 2.0
            val t = (j - i + 1).toDouble()
            if (t > 1.0) tieCubic += t * t * t - t
            for (k in i..j) ranks[indexed[k]] = avg
            i = j + 1
        }
        return ranks to tieCubic
    }

    fun eggerBiasTest(studies: List<MetaStudy>): EggerBiasResult? {
        val valid = studies.filter { it.effect.isFinite() && it.se.isFinite() && it.se > 0.0 }
        val k = valid.size
        if (k < 3) return null
        val kf = k.toDouble()
        val xs = valid.map { 1.0 / it.se }
        val ys = valid.map { it.effect / it.se }
        val mx = xs.average(); val my = ys.average()
        var sxx = 0.0; var sxy = 0.0
        for (i in 0 until k) {
            val dx = xs[i] - mx
            sxx += dx * dx; sxy += dx * (ys[i] - my)
        }
        if (!sxx.isFinite() || sxx <= 1e-15) return null
        val slope = sxy / sxx
        val intercept = my - slope * mx
        val df = (k - 2).toDouble()
        var sse = 0.0
        for (i in 0 until k) {
            val e = ys[i] - (intercept + slope * xs[i])
            sse += e * e
        }
        val s2 = (sse / df).coerceAtLeast(0.0)
        val seInt = sqrt(s2 * (1.0 / kf + (mx * mx) / sxx))
        val (tStat, pVal) = if (seInt > 1e-15) {
            val t = intercept / seInt
            t to studentTTwoTailedP(abs(t), df)
        } else if (abs(intercept) <= 1e-15) {
            0.0 to 1.0
        } else {
            (if (intercept >= 0.0) 1e9 else -1e9) to 0.0
        }
        return EggerBiasResult(k, intercept, slope, seInt, tStat, df, pVal)
    }

    fun mannWhitneyU(rawA: List<Double>, rawB: List<Double>): MannWhitneyResult? {
        val a = rawA.filter { it.isFinite() }
        val b = rawB.filter { it.isFinite() }
        if (a.isEmpty() || b.isEmpty()) return null
        val n1 = a.size.toDouble(); val n2 = b.size.toDouble(); val nTot = n1 + n2
        if (nTot <= 1.0) return null
        val (ranks, tieSum) = averageRanksAndTies(a + b)
        var rankSumA = 0.0
        for (i in a.indices) rankSumA += ranks[i]
        val u1 = rankSumA - n1 * (n1 + 1.0) / 2.0
        val u2 = n1 * n2 - u1
        val meanU = n1 * n2 / 2.0
        val tieFactor = (1.0 - tieSum / (nTot * (nTot * nTot - 1.0))).coerceAtLeast(0.0)
        val varU = (n1 * n2 * (nTot + 1.0) / 12.0) * tieFactor
        if (varU <= 1e-15) return null
        val z = (u1 - meanU) / sqrt(varU)
        val p = erfcApprox(abs(z) / sqrt(2.0)).coerceIn(0.0, 1.0)
        val rbc = ((2.0 * u1) / (n1 * n2) - 1.0).coerceIn(-1.0, 1.0)
        return MannWhitneyResult(a.size, b.size, min(u1, u2), z, p, rbc, tieFactor)
    }

    fun correlationAndRegression(rawX: List<Double>, rawY: List<Double>): RegressionResult? {
        val pairs = rawX.zip(rawY).filter { it.first.isFinite() && it.second.isFinite() }
        val n = pairs.size
        if (n < 3) return null
        val xs = pairs.map { it.first }; val ys = pairs.map { it.second }
        val mx = xs.average(); val my = ys.average()
        var sxx = 0.0; var syy = 0.0; var sxy = 0.0
        for (i in 0 until n) {
            val dx = xs[i] - mx; val dy = ys[i] - my
            sxx += dx * dx; syy += dy * dy; sxy += dx * dy
        }
        if (sxx <= 1e-15 || syy <= 1e-15) return null
        val r = (sxy / sqrt(sxx * syy)).coerceIn(-1.0, 1.0)
        val df = (n - 2).toDouble()
        val pPearson = if (abs(1.0 - r * r) < 1e-15) 0.0 else studentTTwoTailedP(abs(r) * sqrt(df / (1.0 - r * r)), df)
        val slope = sxy / sxx
        val intercept = my - slope * mx
        var sse = 0.0
        for (i in 0 until n) { val e = ys[i] - (intercept + slope * xs[i]); sse += e * e }
        val resSe = sqrt((sse / df).coerceAtLeast(0.0))
        val slopeSe = resSe / sqrt(sxx)
        val tCrit = studentTCrit95(df)

        val (rx, _) = averageRanksAndTies(xs); val (ry, _) = averageRanksAndTies(ys)
        val mrx = rx.average(); val mry = ry.average()
        var srxx = 0.0; var sryy = 0.0; var srxy = 0.0
        for (i in 0 until n) {
            val da = rx[i] - mrx; val db = ry[i] - mry
            srxx += da * da; sryy += db * db; srxy += da * db
        }
        val rho = if (srxx > 1e-15 && sryy > 1e-15) (srxy / sqrt(srxx * sryy)).coerceIn(-1.0, 1.0) else 0.0
        val pSpearman = if (abs(1.0 - rho * rho) < 1e-15) 0.0 else studentTTwoTailedP(abs(rho) * sqrt(df / (1.0 - rho * rho)), df)
        return RegressionResult(n, r, r * r, pPearson, rho, pSpearman, slope, intercept, slopeSe, slope - tCrit * slopeSe, slope + tCrit * slopeSe, resSe)
    }

    fun oneWayAnovaTukey(groups: List<Pair<String, List<Double>>>): AnovaResult? {
        val valid = groups.map { it.first to it.second.filter { v -> v.isFinite() } }.filter { it.second.size >= 2 }
        val k = valid.size
        if (k < 2) return null
        val totalN = valid.sumOf { it.second.size }
        if (totalN <= k) return null
        val grandMean = valid.flatMap { it.second }.average()
        val means = valid.map { it.second.average() }
        var ssB = 0.0; var ssW = 0.0
        for (i in 0 until k) {
            val vals = valid[i].second
            ssB += vals.size * (means[i] - grandMean).pow(2)
            for (v in vals) ssW += (v - means[i]).pow(2)
        }
        val dfB = (k - 1).toDouble(); val dfW = (totalN - k).toDouble()
        val msB = ssB / dfB; val msW = ssW / dfW
        if (!msW.isFinite() || msW <= 0.0 || !msB.isFinite()) return null
        val fStat = msB / msW
        val pVal = regularizedBeta(dfW / (dfW + dfB * fStat), dfW / 2.0, dfB / 2.0).coerceIn(0.0, 1.0)
        val ssTot = ssB + ssW
        val eta2 = if (ssTot > 0.0) ssB / ssTot else 0.0
        val omega2 = ((ssB - dfB * msW) / (ssTot + msW)).coerceAtLeast(0.0)

        data class RawPair(val a: String, val b: String, val diff: Double, val q: Double, val p: Double)
        val raw = mutableListOf<RawPair>()
        for (i in 0 until k) {
            for (j in (i + 1) until k) {
                val diff = means[i] - means[j]
                val seTk = sqrt(0.5 * msW * (1.0 / valid[i].second.size + 1.0 / valid[j].second.size))
                val q = if (seTk > 1e-15) abs(diff) / seTk else 0.0
                val rp = studentTTwoTailedP(q / sqrt(2.0), dfW)
                raw.add(RawPair(valid[i].first, valid[j].first, diff, q, rp))
            }
        }
        val m = raw.size
        val order = (0 until m).sortedBy { raw[it].p }
        val holm = DoubleArray(m) { 1.0 }
        var rMax = 0.0
        order.forEachIndexed { rank, idx ->
            val adj = (raw[idx].p * (m - rank)).coerceAtMost(1.0)
            rMax = max(rMax, adj)
            holm[idx] = rMax
        }
        val pairwise = raw.mapIndexed { idx, r -> AnovaPairwise(r.a, r.b, r.diff, r.q, r.p, holm[idx]) }
        return AnovaResult(k, totalN, dfB, dfW, fStat, pVal, eta2, omega2, pairwise)
    }

    // MARK: - Exact 2x2 Contingency (Fisher's Exact, Pearson/Yates Chi2, Woolf OR & Katz RR 95% CIs)

    data class Contingency2x2ExactResult(
        val a: Int,
        val b: Int,
        val c: Int,
        val d: Int,
        val totalN: Int,
        val chi2Pearson: Double,
        val chi2PearsonP: Double,
        val chi2Yates: Double,
        val chi2YatesP: Double,
        val fisherExactP: Double,
        val oddsRatio: Double,
        val orCi95Low: Double,
        val orCi95High: Double,
        val riskRatio: Double,
        val rrCi95Low: Double,
        val rrCi95High: Double,
        val riskExposed: Double,
        val riskUnexposed: Double,
        val arr: Double,
        val nnt: Double?,
        val sensitivity: Double,
        val specificity: Double,
        val ppv: Double,
        val npv: Double,
        val mcc: Double,
        val haldaneCorrected: Boolean
    )

    private fun logChoose(n: Int, k: Int): Double {
        if (k < 0 || k > n) return Double.NEGATIVE_INFINITY
        return lgamma(n + 1.0) - lgamma(k + 1.0) - lgamma((n - k) + 1.0)
    }

    fun contingency2x2Exact(a: Int, b: Int, c: Int, d: Int): Contingency2x2ExactResult? {
        if (a < 0 || b < 0 || c < 0 || d < 0) return null
        val totalN = a + b + c + d
        if (totalN <= 0) return null
        val r1 = a + b; val r2 = c + d; val c1 = a + c; val c2 = b + d
        val nf = totalN.toDouble(); val af = a.toDouble(); val bf = b.toDouble(); val cf = c.toDouble(); val df = d.toDouble()
        val denom = r1.toDouble() * r2.toDouble() * c1.toDouble() * c2.toDouble()
        val det = af * df - bf * cf
        val chi2P: Double; val chi2PP: Double; val chi2Y: Double; val chi2YP: Double; val mcc: Double
        if (denom > 0.0) {
            chi2P = nf * det * det / denom
            chi2PP = chiSquareUpperTailP(chi2P, 1.0)
            val yAbs = max(0.0, abs(det) - 0.5 * nf)
            chi2Y = nf * yAbs * yAbs / denom
            chi2YP = chiSquareUpperTailP(chi2Y, 1.0)
            mcc = det / sqrt(denom)
        } else {
            chi2P = 0.0; chi2PP = 1.0; chi2Y = 0.0; chi2YP = 1.0; mcc = 0.0
        }
        val lo = max(0, c1 - r2)
        val hi = min(r1, c1)
        val fisherP = if (hi >= lo && (hi - lo) <= 100_000) {
            val logDen = logChoose(totalN, c1)
            val pObs = exp(logChoose(r1, a) + logChoose(r2, c1 - a) - logDen)
            var sum = 0.0
            for (k in lo..hi) {
                val pk = exp(logChoose(r1, k) + logChoose(r2, c1 - k) - logDen)
                if (pk <= pObs * (1.0 + 1e-12) + 1e-15) sum += pk
            }
            sum.coerceIn(0.0, 1.0)
        } else chi2PP

        val haldane = (a == 0 || b == 0 || c == 0 || d == 0)
        val aa = if (haldane) af + 0.5 else af
        val bb = if (haldane) bf + 0.5 else bf
        val cc = if (haldane) cf + 0.5 else cf
        val dd = if (haldane) df + 0.5 else df
        val z = 1.95996398454
        val orVal = (aa * dd) / (bb * cc)
        val seLnOr = sqrt(1.0 / aa + 1.0 / bb + 1.0 / cc + 1.0 / dd)
        val orLo = exp(ln(orVal) - z * seLnOr)
        val orHi = exp(ln(orVal) + z * seLnOr)

        val p1c = aa / (aa + bb); val p2c = cc / (cc + dd)
        val rrVal = p1c / p2c
        val seLnRr = sqrt(((1.0 / aa - 1.0 / (aa + bb)) + (1.0 / cc - 1.0 / (cc + dd))).coerceAtLeast(0.0))
        val rrLo = exp(ln(rrVal) - z * seLnRr)
        val rrHi = exp(ln(rrVal) + z * seLnRr)

        val riskExp = if (r1 > 0) af / r1 else 0.0
        val riskUnexp = if (r2 > 0) cf / r2 else 0.0
        val arr = riskUnexp - riskExp
        val nnt = if (abs(arr) > 1e-12) 1.0 / arr else null

        return Contingency2x2ExactResult(
            a, b, c, d, totalN,
            chi2P, chi2PP, chi2Y, chi2YP, fisherP,
            orVal, orLo, orHi, rrVal, rrLo, rrHi,
            riskExp, riskUnexp, arr, nnt,
            if (c1 > 0) af / c1 else 0.0,
            if (c2 > 0) df / c2 else 0.0,
            if (r1 > 0) af / r1 else 0.0,
            if (r2 > 0) df / r2 else 0.0,
            mcc, haldane
        )
    }

    // MARK: - Paired Student's t-Test, Tie-Corrected Wilcoxon Signed-Rank & Bland-Altman

    data class PairedAgreementResult(
        val nPairs: Int,
        val meanDiff: Double,
        val sdDiff: Double,
        val semDiff: Double,
        val df: Double,
        val tStat: Double,
        val tPTwoTailed: Double,
        val diffCi95Low: Double,
        val diffCi95High: Double,
        val cohensDz: Double,
        val wilcoxonNonZeroN: Int,
        val wilcoxonWPlus: Double,
        val wilcoxonWMinus: Double,
        val wilcoxonW: Double,
        val wilcoxonZ: Double,
        val wilcoxonP: Double,
        val rankBiserialR: Double,
        val baBias: Double,
        val baSd: Double,
        val baLoaLow: Double,
        val baLoaHigh: Double,
        val proportionalBiasSlope: Double?,
        val proportionalBiasP: Double?
    )

    fun pairedTWilcoxonBlandAltman(pre: List<Double>, post: List<Double>): PairedAgreementResult? {
        val pairs = pre.zip(post).filter { it.first.isFinite() && it.second.isFinite() }
        val n = pairs.size
        if (n < 2) return null
        val nf = n.toDouble()
        val diffs = pairs.map { it.second - it.first }
        val means = pairs.map { 0.5 * (it.first + it.second) }
        val meanDiff = diffs.average()
        val sdDiff = sqrt((diffs.sumOf { (it - meanDiff).pow(2) } / (nf - 1.0)).coerceAtLeast(0.0))
        val semDiff = sdDiff / sqrt(nf)
        val df = (n - 1).toDouble()
        val tStat = if (semDiff > 1e-15) meanDiff / semDiff else 0.0
        val tP = if (semDiff > 1e-15) studentTTwoTailedP(abs(tStat), df) else if (abs(meanDiff) > 1e-15) 0.0 else 1.0
        val tCrit = studentTCrit95(df)
        val dz = if (sdDiff > 1e-15) meanDiff / sdDiff else 0.0

        val nz = diffs.filter { abs(it) > 1e-12 }
        val m = nz.size
        var wPlus = 0.0; var wMinus = 0.0; var wStat = 0.0; var wZ = 0.0; var wP = 1.0; var rbc = 0.0
        if (m > 0) {
            val (ranks, tieCubic) = averageRanksAndTies(nz.map { abs(it) })
            for (i in 0 until m) {
                if (nz[i] > 0.0) wPlus += ranks[i] else wMinus += ranks[i]
            }
            wStat = min(wPlus, wMinus)
            val mf = m.toDouble()
            val meanW = mf * (mf + 1.0) / 4.0
            val varW = (mf * (mf + 1.0) * (2.0 * mf + 1.0) - 0.5 * tieCubic) / 24.0
            if (varW > 1e-15) {
                val delta = wPlus - meanW
                val mag = max(0.0, abs(delta) - 0.5) / sqrt(varW)
                wZ = if (delta >= 0.0) mag else -mag
                wP = erfcApprox(abs(wZ) / sqrt(2.0)).coerceIn(0.0, 1.0)
            }
            rbc = (wPlus - wMinus) / (mf * (mf + 1.0) / 2.0)
        }
        val z95 = 1.95996398454
        val prop = correlationAndRegression(means, diffs)
        return PairedAgreementResult(
            n, meanDiff, sdDiff, semDiff, df, tStat, tP,
            meanDiff - tCrit * semDiff, meanDiff + tCrit * semDiff, dz,
            m, wPlus, wMinus, wStat, wZ, wP, rbc,
            meanDiff, sdDiff, meanDiff - z95 * sdDiff, meanDiff + z95 * sdDiff,
            prop?.slope, prop?.pearsonP
        )
    }
}
