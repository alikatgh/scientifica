// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

// MARK: - Advanced Biostatistics, Non-Parametrics, Regression, Clinical Epidemiology & Bayesian Helpers

public struct AnovaResult: Sendable, Equatable {
    public let kGroups: Int
    public let totalN: Int
    public let dfBetween: Double
    public let dfWithin: Double
    public let fStatistic: Double
    public let pValue: Double
    public let etaSquared: Double
    public let omegaSquared: Double
}

public struct CorrelationResult: Sendable, Equatable {
    public let n: Int
    public let pearsonR: Double
    public let pearsonR2: Double
    public let pearsonPValue: Double
    public let spearmanRho: Double
    public let spearmanPValue: Double
    public let slope: Double
    public let intercept: Double
}

public struct MannWhitneyResult: Sendable, Equatable {
    public let uStatistic: Double
    public let zScore: Double
    public let twoTailedPValue: Double
    public let rankBiserialR: Double
}

public struct Diagnostic2x2Result: Sendable, Equatable {
    public let sensitivity: Double
    public let specificity: Double
    public let ppv: Double
    public let npv: Double
    public let accuracy: Double
    public let balancedAccuracy: Double
    public let f1Score: Double
    public let mcc: Double
    public let youdenJ: Double
    public let lrPositive: Double
    public let lrNegative: Double
    public let oddsRatio: Double
    public let oddsRatioCI95: (low: Double, high: Double)
    public let relativeRisk: Double
    public let absoluteRiskReduction: Double
    public let nnt: Double?
    public let fisherExactTwoTailedP: Double
    public let chiSquareStatistic: Double

    public static func == (lhs: Diagnostic2x2Result, rhs: Diagnostic2x2Result) -> Bool {
        abs(lhs.sensitivity - rhs.sensitivity) < 1e-9 && abs(lhs.fisherExactTwoTailedP - rhs.fisherExactTwoTailedP) < 1e-9
    }
}

public enum AdvancedBiostatisticsEngine {
    // MARK: - One-Way ANOVA (Exact F-distribution p-value via Regularized Incomplete Beta)

    public static func oneWayANOVA(_ groups: [[Double]]) -> AnovaResult? {
        let nonEmpty = groups.filter { $0.count >= 2 }
        guard nonEmpty.count >= 2 else { return nil }
        let allValues = nonEmpty.flatMap { $0 }
        let nTotal = allValues.count
        let k = nonEmpty.count
        guard nTotal > k else { return nil }

        let grandMean = allValues.reduce(0, +) / Double(nTotal)
        var ssBetween = 0.0
        var ssWithin = 0.0
        for g in nonEmpty {
            let mean = g.reduce(0, +) / Double(g.count)
            ssBetween += Double(g.count) * (mean - grandMean) * (mean - grandMean)
            for v in g {
                ssWithin += (v - mean) * (v - mean)
            }
        }
        let dfB = Double(k - 1)
        let dfW = Double(nTotal - k)
        let msB = ssBetween / dfB
        let msW = ssWithin / dfW
        guard msW > 0 else { return nil }

        let fStat = msB / msW
        let x = dfW / (dfW + dfB * fStat)
        let pVal = regularizedBeta(x: x, a: dfW / 2.0, b: dfB / 2.0)
        let ssTotal = ssBetween + ssWithin
        let eta2 = ssTotal > 0 ? ssBetween / ssTotal : 0
        let omega2 = max(0, (ssBetween - dfB * msW) / (ssTotal + msW))

        return AnovaResult(
            kGroups: k,
            totalN: nTotal,
            dfBetween: dfB,
            dfWithin: dfW,
            fStatistic: fStat,
            pValue: pVal,
            etaSquared: eta2,
            omegaSquared: omega2
        )
    }

    // MARK: - Pearson r, Spearman ρ & OLS Linear Regression

    public static func correlationAndRegression(x: [Double], y: [Double]) -> CorrelationResult? {
        let n = min(x.count, y.count)
        guard n >= 3 else { return nil }
        let xs = Array(x.prefix(n))
        let ys = Array(y.prefix(n))
        let mx = xs.reduce(0, +) / Double(n)
        let my = ys.reduce(0, +) / Double(n)
        var sxx = 0.0, syy = 0.0, sxy = 0.0
        for i in 0..<n {
            let dx = xs[i] - mx
            let dy = ys[i] - my
            sxx += dx * dx
            syy += dy * dy
            sxy += dx * dy
        }
        guard sxx > 0, syy > 0 else { return nil }
        let r = max(-1.0, min(1.0, sxy / sqrt(sxx * syy)))
        let slope = sxy / sxx
        let intercept = my - slope * mx
        let df = Double(n - 2)
        let tPearson = abs(r) >= 1.0 ? 1e9 : r * sqrt(df / max(1e-15, 1.0 - r * r))
        let pPearson = StatsWorkbench.twoTailedStudentTPValue(t: abs(tPearson), df: df)

        let rx = averageRanks(xs)
        let ry = averageRanks(ys)
        let mrx = rx.reduce(0, +) / Double(n)
        let mry = ry.reduce(0, +) / Double(n)
        var srxx = 0.0, sryy = 0.0, srxy = 0.0
        for i in 0..<n {
            let dx = rx[i] - mrx
            let dy = ry[i] - mry
            srxx += dx * dx; sryy += dy * dy; srxy += dx * dy
        }
        let rho = (srxx > 0 && sryy > 0) ? max(-1.0, min(1.0, srxy / sqrt(srxx * sryy))) : 0.0
        let tSpearman = abs(rho) >= 1.0 ? 1e9 : rho * sqrt(df / max(1e-15, 1.0 - rho * rho))
        let pSpearman = StatsWorkbench.twoTailedStudentTPValue(t: abs(tSpearman), df: df)

        return CorrelationResult(
            n: n,
            pearsonR: r,
            pearsonR2: r * r,
            pearsonPValue: pPearson,
            spearmanRho: rho,
            spearmanPValue: pSpearman,
            slope: slope,
            intercept: intercept
        )
    }

    // MARK: - Mann-Whitney U Test (Non-Parametric Rank-Sum with Tie Correction)

    public static func mannWhitneyU(groupA: [Double], groupB: [Double]) -> MannWhitneyResult? {
        guard !groupA.isEmpty, !groupB.isEmpty else { return nil }
        let combined = groupA.map { (val: $0, isA: true) } + groupB.map { (val: $0, isA: false) }
        let ranks = averageRanks(combined.map(\.val))
        var rankSumA = 0.0
        for i in 0..<combined.count where combined[i].isA {
            rankSumA += ranks[i]
        }
        let n1 = Double(groupA.count)
        let n2 = Double(groupB.count)
        let u1 = rankSumA - n1 * (n1 + 1.0) / 2.0
        let u2 = n1 * n2 - u1
        let uMin = min(u1, u2)
        let meanU = n1 * n2 / 2.0
        let sigmaU = sqrt(n1 * n2 * (n1 + n2 + 1.0) / 12.0)
        guard sigmaU > 0 else { return nil }
        let z = (u1 - meanU) / sigmaU
        let p = 2.0 * (1.0 - StatsWorkbench.standardNormalCDF(abs(z)))
        let rbc = (2.0 * u1) / (n1 * n2) - 1.0
        return MannWhitneyResult(uStatistic: uMin, zScore: z, twoTailedPValue: p, rankBiserialR: rbc)
    }

    // MARK: - 2×2 Clinical Epidemiology, Diagnostic Accuracy & Fisher's Exact Test

    public static func analyze2x2(tp: Int, fp: Int, fn: Int, tn: Int) -> Diagnostic2x2Result? {
        guard tp >= 0, fp >= 0, fn >= 0, tn >= 0, (tp + fp + fn + tn) > 0 else { return nil }
        let a = Double(tp), b = Double(fp), c = Double(fn), d = Double(tn)
        let n = a + b + c + d

        let sens = (a + c) > 0 ? a / (a + c) : 0
        let spec = (b + d) > 0 ? d / (b + d) : 0
        let ppv = (a + b) > 0 ? a / (a + b) : 0
        let npv = (c + d) > 0 ? d / (c + d) : 0
        let acc = (a + d) / n
        let balAcc = (sens + spec) / 2.0
        let f1 = (2 * a + b + c) > 0 ? (2 * a) / (2 * a + b + c) : 0
        let mccDen = sqrt((a + b) * (a + c) * (d + b) * (d + c))
        let mcc = mccDen > 0 ? ((a * d) - (b * c)) / mccDen : 0
        let youdenJ = sens + spec - 1.0
        let lrPos = spec < 1.0 ? sens / (1.0 - spec) : .infinity
        let lrNeg = spec > 0.0 ? (1.0 - sens) / spec : .infinity

        // Haldane-Anscombe 0.5 continuity correction when any cell is zero
        let aa = (tp == 0 || fp == 0 || fn == 0 || tn == 0) ? a + 0.5 : a
        let bb = (tp == 0 || fp == 0 || fn == 0 || tn == 0) ? b + 0.5 : b
        let cc = (tp == 0 || fp == 0 || fn == 0 || tn == 0) ? c + 0.5 : c
        let dd = (tp == 0 || fp == 0 || fn == 0 || tn == 0) ? d + 0.5 : d
        let or = (aa * dd) / (bb * cc)
        let seLogOR = sqrt(1.0 / aa + 1.0 / bb + 1.0 / cc + 1.0 / dd)
        let orLo = exp(log(or) - 1.959964 * seLogOR)
        let orHi = exp(log(or) + 1.959964 * seLogOR)

        // Risk metrics treating Row 1 (TP/FP) as Exposed/Treatment vs Row 2 (FN/TN) as Control
        let r1 = (a + b) > 0 ? a / (a + b) : 0
        let r2 = (c + d) > 0 ? c / (c + d) : 0
        let rr = r2 > 0 ? r1 / r2 : .infinity
        let arr = r2 - r1
        let nnt: Double? = abs(arr) > 1e-9 ? (1.0 / abs(arr)) : nil

        let chiDen = (a + b) * (c + d) * (a + c) * (b + d)
        let chi2 = chiDen > 0 ? n * pow(a * d - b * c, 2) / chiDen : 0
        let fisherP = fisherExactTwoTailed(a: tp, b: fp, c: fn, d: tn)

        return Diagnostic2x2Result(
            sensitivity: sens,
            specificity: spec,
            ppv: ppv,
            npv: npv,
            accuracy: acc,
            balancedAccuracy: balAcc,
            f1Score: f1,
            mcc: mcc,
            youdenJ: youdenJ,
            lrPositive: lrPos,
            lrNegative: lrNeg,
            oddsRatio: or,
            oddsRatioCI95: (orLo, orHi),
            relativeRisk: rr,
            absoluteRiskReduction: arr,
            nnt: nnt,
            fisherExactTwoTailedP: fisherP,
            chiSquareStatistic: chi2
        )
    }

    public static func fisherExactTwoTailed(a: Int, b: Int, c: Int, d: Int) -> Double {
        let r1 = a + b
        let r2 = c + d
        let c1 = a + c
        let n = r1 + r2
        guard n > 0 else { return 1.0 }
        let pObs = hypergeometricProb(k: a, r1: r1, r2: r2, c1: c1, n: n)
        let lo = max(0, c1 - r2)
        let hi = min(r1, c1)
        var pSum = 0.0
        for k in lo...hi {
            let pk = hypergeometricProb(k: k, r1: r1, r2: r2, c1: c1, n: n)
            if pk <= pObs + 1e-12 {
                pSum += pk
            }
        }
        return min(1.0, pSum)
    }

    /// Bayes' theorem post-test probability given pre-test prevalence, sensitivity, and specificity.
    public static func bayesPostTestProbability(prevalence: Double, sensitivity: Double, specificity: Double, testPositive: Bool) -> Double? {
        guard prevalence >= 0, prevalence <= 1, sensitivity >= 0, sensitivity <= 1, specificity >= 0, specificity <= 1 else { return nil }
        if testPositive {
            let num = sensitivity * prevalence
            let den = num + (1.0 - specificity) * (1.0 - prevalence)
            return den > 0 ? num / den : 0
        } else {
            let num = (1.0 - sensitivity) * prevalence
            let den = num + specificity * (1.0 - prevalence)
            return den > 0 ? num / den : 0
        }
    }

    /// Schoenfeld formula for required number of events in a two-arm survival log-rank trial.
    public static func schoenfeldRequiredEvents(hazardRatio: Double, alpha: Double = 0.05, power: Double = 0.80, allocationRatio: Double = 1.0) -> Int? {
        guard hazardRatio > 0, abs(hazardRatio - 1.0) > 1e-6, allocationRatio > 0 else { return nil }
        let zAlpha = StatsWorkbench.inverseStandardNormal(1.0 - alpha / 2.0)
        let zBeta = StatsWorkbench.inverseStandardNormal(power)
        let p = allocationRatio / (1.0 + allocationRatio)
        let events = pow(zAlpha + zBeta, 2) / (p * (1.0 - p) * pow(log(hazardRatio), 2))
        return max(1, Int(ceil(events)))
    }

    public static func interpretBayesFactor10(_ bf10: Double) -> String {
        switch bf10 {
        case ..<(1.0 / 100.0): return "Extreme evidence for H₀"
        case (1.0 / 100.0)..<(1.0 / 30.0): return "Very strong evidence for H₀"
        case (1.0 / 30.0)..<(1.0 / 10.0): return "Strong evidence for H₀"
        case (1.0 / 10.0)..<(1.0 / 3.0): return "Moderate evidence for H₀"
        case (1.0 / 3.0)..<1.0: return "Anecdotal evidence for H₀"
        case 1.0..<3.0: return "Anecdotal evidence for H₁"
        case 3.0..<10.0: return "Moderate evidence for H₁"
        case 10.0..<30.0: return "Strong evidence for H₁"
        case 30.0..<100.0: return "Very strong evidence for H₁"
        default: return "Extreme evidence for H₁ (Jeffreys scale)"
        }
    }

    // MARK: - Internal Helpers

    private static func averageRanks(_ values: [Double]) -> [Double] {
        let sorted = values.enumerated().sorted { $0.element < $1.element }
        var ranks = Array(repeating: 0.0, count: values.count)
        var i = 0
        while i < sorted.count {
            var j = i
            while j + 1 < sorted.count && sorted[j + 1].element == sorted[i].element { j += 1 }
            let avgRank = Double(i + j + 2) / 2.0
            for k in i...j { ranks[sorted[k].offset] = avgRank }
            i = j + 1
        }
        return ranks
    }

    private static func logChoose(_ n: Int, _ k: Int) -> Double {
        guard k >= 0, k <= n else { return -.infinity }
        return lgamma(Double(n + 1)) - lgamma(Double(k + 1)) - lgamma(Double(n - k + 1))
    }

    private static func hypergeometricProb(k: Int, r1: Int, r2: Int, c1: Int, n: Int) -> Double {
        exp(logChoose(r1, k) + logChoose(r2, c1 - k) - logChoose(n, c1))
    }

    private static func regularizedBeta(x: Double, a: Double, b: Double) -> Double {
        if x <= 0.0 { return 0.0 }
        if x >= 1.0 { return 1.0 }
        let bt = exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * log(x) + b * log(1.0 - x))
        func cf(x: Double, a: Double, b: Double) -> Double {
            let eps = 3e-12, fpMin = 1e-30
            let qab = a + b, qap = a + 1, qam = a - 1
            var c = 1.0
            var d = 1.0 - qab * x / qap
            if abs(d) < fpMin { d = fpMin }
            d = 1.0 / d
            var h = d
            for m in 1...200 {
                let mD = Double(m), m2 = 2.0 * mD
                var aa = mD * (b - mD) * x / ((qam + m2) * (a + m2))
                d = 1.0 + aa * d; if abs(d) < fpMin { d = fpMin }
                c = 1.0 + aa / c; if abs(c) < fpMin { c = fpMin }
                d = 1.0 / d; h *= d * c
                aa = -(a + mD) * (qab + mD) * x / ((a + m2) * (qap + m2))
                d = 1.0 + aa * d; if abs(d) < fpMin { d = fpMin }
                c = 1.0 + aa / c; if abs(c) < fpMin { c = fpMin }
                d = 1.0 / d
                let del = d * c
                h *= del
                if abs(del - 1.0) < eps { break }
            }
            return h
        }
        return x < (a + 1.0) / (a + b + 2.0)
            ? bt * cf(x: x, a: a, b: b) / a
            : 1.0 - bt * cf(x: 1.0 - x, a: b, b: a) / b
    }
}
