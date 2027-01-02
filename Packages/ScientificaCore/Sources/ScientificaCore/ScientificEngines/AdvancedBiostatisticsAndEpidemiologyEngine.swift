// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

// MARK: - Advanced Biostatistics, Non-Parametrics, Regression, Clinical Epidemiology & Bayesian Helpers

public struct AnovaPairwiseComparison: Sendable, Equatable {
    public let groupA: String
    public let groupB: String
    public let meanDiff: Double
    public let tukeyQ: Double
    public let rawP: Double
    public let holmP: Double
}

public struct AnovaResult: Sendable, Equatable {
    public let kGroups: Int
    public let totalN: Int
    public let dfBetween: Double
    public let dfWithin: Double
    public let fStatistic: Double
    public let pValue: Double
    public let etaSquared: Double
    public let omegaSquared: Double
    public let pairwise: [AnovaPairwiseComparison]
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
    public let slopeSE: Double
    public let slopeCI95Low: Double
    public let slopeCI95High: Double
    public let residualSE: Double
}

public struct MannWhitneyResult: Sendable, Equatable {
    public let uStatistic: Double
    public let zScore: Double
    public let twoTailedPValue: Double
    public let rankBiserialR: Double
    public let tieCorrection: Double
}

public struct EggerBiasResult: Sendable, Equatable {
    public let kStudies: Int
    public let intercept: Double
    public let slope: Double
    public let se: Double
    public let tStat: Double
    public let df: Double
    public let twoTailedPValue: Double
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
    // MARK: - One-Way ANOVA (Exact F-distribution p-value + Tukey-Kramer q & Holm Post-Hoc)

    public static func oneWayANOVA(_ groups: [[Double]]) -> AnovaResult? {
        let labeled = groups.enumerated().map { ("Group \($0.offset + 1)", $0.element) }
        return oneWayANOVATukey(labeled)
    }

    public static func oneWayANOVATukey(_ groups: [(label: String, values: [Double])]) -> AnovaResult? {
        let nonEmpty = groups
            .map { (label: $0.label, values: $0.values.filter(\.isFinite)) }
            .filter { $0.values.count >= 2 }
        guard nonEmpty.count >= 2 else { return nil }
        let allValues = nonEmpty.flatMap(\.values)
        let nTotal = allValues.count
        let k = nonEmpty.count
        guard nTotal > k else { return nil }

        let grandMean = allValues.reduce(0, +) / Double(nTotal)
        var means: [Double] = []
        var ssBetween = 0.0
        var ssWithin = 0.0
        for g in nonEmpty {
            let mean = g.values.reduce(0, +) / Double(g.values.count)
            means.append(mean)
            ssBetween += Double(g.values.count) * (mean - grandMean) * (mean - grandMean)
            for v in g.values {
                ssWithin += (v - mean) * (v - mean)
            }
        }
        let dfB = Double(k - 1)
        let dfW = Double(nTotal - k)
        let msB = ssBetween / dfB
        let msW = ssWithin / dfW
        guard msW.isFinite, msW > 0, msB.isFinite else { return nil }

        let fStat = msB / msW
        let x = dfW / (dfW + dfB * fStat)
        let pVal = regularizedBeta(x: x, a: dfW / 2.0, b: dfB / 2.0)
        let ssTotal = ssBetween + ssWithin
        let eta2 = ssTotal > 0 ? ssBetween / ssTotal : 0
        let omega2 = max(0, (ssBetween - dfB * msW) / (ssTotal + msW))

        var rawPairs: [(String, String, Double, Double, Double)] = []
        for i in 0..<k {
            for j in (i + 1)..<k {
                let diff = means[i] - means[j]
                let ni = Double(nonEmpty[i].values.count)
                let nj = Double(nonEmpty[j].values.count)
                let seTK = sqrt(0.5 * msW * (1.0 / ni + 1.0 / nj))
                let q = seTK > 1e-15 ? abs(diff) / seTK : 0.0
                let rawP = StatsWorkbench.twoTailedStudentTPValue(t: q / sqrt(2.0), df: dfW)
                rawPairs.append((nonEmpty[i].label, nonEmpty[j].label, diff, q, rawP))
            }
        }
        let m = rawPairs.count
        let order = (0..<m).sorted { rawPairs[$0].4 < rawPairs[$1].4 }
        var holm = Array(repeating: 1.0, count: m)
        var rMax = 0.0
        for (rank, idx) in order.enumerated() {
            let adj = min(1.0, rawPairs[idx].4 * Double(m - rank))
            rMax = max(rMax, adj)
            holm[idx] = rMax
        }
        let pairwise = rawPairs.enumerated().map { idx, item in
            AnovaPairwiseComparison(
                groupA: item.0,
                groupB: item.1,
                meanDiff: item.2,
                tukeyQ: item.3,
                rawP: item.4,
                holmP: holm[idx]
            )
        }

        return AnovaResult(
            kGroups: k,
            totalN: nTotal,
            dfBetween: dfB,
            dfWithin: dfW,
            fStatistic: fStat,
            pValue: pVal,
            etaSquared: eta2,
            omegaSquared: omega2,
            pairwise: pairwise
        )
    }

    // MARK: - Egger's Regression Test for Funnel Plot Asymmetry (Publication Bias)

    public static func eggerBiasTest(_ studies: [MetaStudyInput]) -> EggerBiasResult? {
        let valid = studies.filter { $0.effectSize.isFinite && $0.standardError.isFinite && $0.standardError > 0 }
        let k = valid.count
        guard k >= 3 else { return nil }
        let kf = Double(k)
        let xs = valid.map { 1.0 / $0.standardError }
        let ys = valid.map { $0.effectSize / $0.standardError }
        let mx = xs.reduce(0, +) / kf
        let my = ys.reduce(0, +) / kf
        var sxx = 0.0, sxy = 0.0
        for i in 0..<k {
            let dx = xs[i] - mx
            sxx += dx * dx
            sxy += dx * (ys[i] - my)
        }
        guard sxx.isFinite, sxx > 1e-15 else { return nil }
        let slope = sxy / sxx
        let intercept = my - slope * mx
        let df = Double(k - 2)
        var sse = 0.0
        for i in 0..<k {
            let e = ys[i] - (intercept + slope * xs[i])
            sse += e * e
        }
        let s2 = max(0.0, sse / df)
        let seInt = sqrt(s2 * (1.0 / kf + (mx * mx) / sxx))
        let tStat: Double
        let pVal: Double
        if seInt > 1e-15 {
            tStat = intercept / seInt
            pVal = StatsWorkbench.twoTailedStudentTPValue(t: abs(tStat), df: df)
        } else if abs(intercept) <= 1e-15 {
            tStat = 0.0
            pVal = 1.0
        } else {
            tStat = (intercept >= 0 ? 1.0 : -1.0) * 1e9
            pVal = 0.0
        }
        return EggerBiasResult(
            kStudies: k,
            intercept: intercept,
            slope: slope,
            se: seInt,
            tStat: tStat,
            df: df,
            twoTailedPValue: pVal
        )
    }

    // MARK: - Pearson r, Spearman ρ & OLS Linear Regression (95% Student-t Slope CI)

    private static func studentTCrit95(df: Double) -> Double {
        if df > 500.0 { return 1.95996398454 }
        var lo = 1.9, hi = 13.0
        for _ in 0..<48 {
            let mid = 0.5 * (lo + hi)
            if StatsWorkbench.twoTailedStudentTPValue(t: mid, df: df) > 0.05 { lo = mid } else { hi = mid }
        }
        return 0.5 * (lo + hi)
    }

    public static func correlationAndRegression(x: [Double], y: [Double]) -> CorrelationResult? {
        let pairs = zip(x, y).filter { $0.0.isFinite && $0.1.isFinite }
        let n = pairs.count
        guard n >= 3 else { return nil }
        let xs = pairs.map(\.0)
        let ys = pairs.map(\.1)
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
        guard sxx > 1e-15, syy > 1e-15 else { return nil }
        let r = max(-1.0, min(1.0, sxy / sqrt(sxx * syy)))
        let slope = sxy / sxx
        let intercept = my - slope * mx
        let df = Double(n - 2)
        let tPearson = abs(r) >= 1.0 ? 1e9 : r * sqrt(df / max(1e-15, 1.0 - r * r))
        let pPearson = StatsWorkbench.twoTailedStudentTPValue(t: abs(tPearson), df: df)
        var sse = 0.0
        for i in 0..<n {
            let e = ys[i] - (intercept + slope * xs[i])
            sse += e * e
        }
        let residualSE = sqrt(max(0.0, sse / df))
        let slopeSE = residualSE / sqrt(sxx)
        let tCrit = studentTCrit95(df: df)

        let rx = averageRanks(xs).ranks
        let ry = averageRanks(ys).ranks
        let mrx = rx.reduce(0, +) / Double(n)
        let mry = ry.reduce(0, +) / Double(n)
        var srxx = 0.0, sryy = 0.0, srxy = 0.0
        for i in 0..<n {
            let dx = rx[i] - mrx
            let dy = ry[i] - mry
            srxx += dx * dx; sryy += dy * dy; srxy += dx * dy
        }
        let rho = (srxx > 1e-15 && sryy > 1e-15) ? max(-1.0, min(1.0, srxy / sqrt(srxx * sryy))) : 0.0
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
            intercept: intercept,
            slopeSE: slopeSE,
            slopeCI95Low: slope - tCrit * slopeSE,
            slopeCI95High: slope + tCrit * slopeSE,
            residualSE: residualSE
        )
    }

    // MARK: - Mann-Whitney U Test (Non-Parametric Rank-Sum with Exact Tie Correction)

    public static func mannWhitneyU(groupA: [Double], groupB: [Double]) -> MannWhitneyResult? {
        let a = groupA.filter(\.isFinite)
        let b = groupB.filter(\.isFinite)
        guard !a.isEmpty, !b.isEmpty else { return nil }
        let combined = a.map { (val: $0, isA: true) } + b.map { (val: $0, isA: false) }
        let (ranks, tieCubicSum) = averageRanks(combined.map(\.val))
        var rankSumA = 0.0
        for i in 0..<combined.count where combined[i].isA {
            rankSumA += ranks[i]
        }
        let n1 = Double(a.count)
        let n2 = Double(b.count)
        let nTot = n1 + n2
        guard nTot > 1.0 else { return nil }
        let u1 = rankSumA - n1 * (n1 + 1.0) / 2.0
        let u2 = n1 * n2 - u1
        let uMin = min(u1, u2)
        let meanU = n1 * n2 / 2.0
        let tieFactor = max(0.0, 1.0 - tieCubicSum / (nTot * (nTot * nTot - 1.0)))
        let varU = (n1 * n2 * (nTot + 1.0) / 12.0) * tieFactor
        guard varU > 1e-15 else { return nil }
        let z = (u1 - meanU) / sqrt(varU)
        let p = 2.0 * (1.0 - StatsWorkbench.standardNormalCDF(abs(z)))
        let rbc = max(-1.0, min(1.0, (2.0 * u1) / (n1 * n2) - 1.0))
        return MannWhitneyResult(uStatistic: uMin, zScore: z, twoTailedPValue: p, rankBiserialR: rbc, tieCorrection: tieFactor)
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
        let logDen = logChoose(n, c1)
        let logPObs = logChoose(r1, a) + logChoose(r2, c1 - a) - logDen
        let lo = max(0, c1 - r2)
        let hi = min(r1, c1)
        var pSum = 0.0
        for k in lo...hi {
            let logPk = logChoose(r1, k) + logChoose(r2, c1 - k) - logDen
            if logPk <= logPObs + 1e-12 {
                pSum += exp(logPk)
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

    private static func averageRanks(_ values: [Double]) -> (ranks: [Double], tieCubicSum: Double) {
        let sorted = values.enumerated().sorted { $0.element < $1.element }
        var ranks = Array(repeating: 0.0, count: values.count)
        var tieCubicSum = 0.0
        var i = 0
        while i < sorted.count {
            var j = i
            while j + 1 < sorted.count && abs(sorted[j + 1].element - sorted[i].element) <= 1e-12 { j += 1 }
            let avgRank = Double(i + j + 2) / 2.0
            let t = Double(j - i + 1)
            if t > 1.0 { tieCubicSum += t * t * t - t }
            for k in i...j { ranks[sorted[k].offset] = avgRank }
            i = j + 1
        }
        return (ranks, tieCubicSum)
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
        let logGammaTerm: Double = lgamma(a + b) - lgamma(a) - lgamma(b)
        let logXTerm: Double = a * log(x) + b * log(1.0 - x)
        let bt: Double = exp(logGammaTerm + logXTerm)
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

    // MARK: - ROC-AUC (Hanley-McNeil SE) & Kaplan-Meier Survival + Mantel-Cox Log-Rank (v4.1)

    public struct RocPoint: Sendable, Equatable {
        public let threshold: Double
        public let fpr: Double
        public let tpr: Double
    }

    public struct RocAucResult: Sendable, Equatable {
        public let auc: Double
        public let seHanleyMcNeil: Double
        public let ci95Low: Double
        public let ci95High: Double
        public let optimalThreshold: Double
        public let optimalYoudenJ: Double
        public let optimalSensitivity: Double
        public let optimalSpecificity: Double
        public let nPos: Int
        public let nNeg: Int
        public let curve: [RocPoint]
    }

    public static func computeROCAUC(scoresAndLabels: [(score: Double, isPositive: Bool)]) -> RocAucResult? {
        let pairs = scoresAndLabels.filter { $0.score.isFinite }.sorted { $0.score > $1.score }
        let nPos = pairs.filter(\.isPositive).count
        let nNeg = pairs.count - nPos
        guard nPos > 0, nNeg > 0 else { return nil }

        var curve: [RocPoint] = [RocPoint(threshold: .infinity, fpr: 0, tpr: 0)]
        var tp = 0, fp = 0, i = 0
        while i < pairs.count {
            let thr = pairs[i].score
            while i < pairs.count && abs(pairs[i].score - thr) <= 1e-12 {
                if pairs[i].isPositive { tp += 1 } else { fp += 1 }
                i += 1
            }
            curve.append(RocPoint(threshold: thr, fpr: Double(fp) / Double(nNeg), tpr: Double(tp) / Double(nPos)))
        }
        var auc = 0.0
        for k in 1..<curve.count {
            auc += (curve[k].fpr - curve[k - 1].fpr) * 0.5 * (curve[k - 1].tpr + curve[k].tpr)
        }
        auc = min(1.0, max(0.0, auc))
        let q1 = auc / (2.0 - auc)
        let q2 = (2.0 * auc * auc) / (1.0 + auc)
        let n1 = Double(nPos), n0 = Double(nNeg)
        let variance = (auc * (1.0 - auc) + (n1 - 1.0) * (q1 - auc * auc) + (n0 - 1.0) * (q2 - auc * auc)) / (n1 * n0)
        let se = sqrt(max(0.0, variance))

        var bestJ = -2.0
        var best = curve[1]
        for pt in curve.dropFirst() {
            let j = pt.tpr - pt.fpr
            if j > bestJ { bestJ = j; best = pt }
        }
        return RocAucResult(
            auc: auc,
            seHanleyMcNeil: se,
            ci95Low: max(0.0, auc - 1.959964 * se),
            ci95High: min(1.0, auc + 1.959964 * se),
            optimalThreshold: best.threshold,
            optimalYoudenJ: bestJ,
            optimalSensitivity: best.tpr,
            optimalSpecificity: 1.0 - best.fpr,
            nPos: nPos,
            nNeg: nNeg,
            curve: curve
        )
    }

    public struct SurvivalObs: Sendable, Equatable {
        public let time: Double
        public let event: Bool
        public let group: Int
        public init(time: Double, event: Bool, group: Int = 0) {
            self.time = time
            self.event = event
            self.group = group
        }
    }

    public struct KmPoint: Sendable, Equatable {
        public let time: Double
        public let survival: Double
        public let seGreenwood: Double
        public let atRisk: Int
        public let events: Int
        public let censored: Int
    }

    public struct KmGroupSummary: Sendable, Equatable {
        public let group: Int
        public let n: Int
        public let events: Int
        public let medianSurvival: Double?
        public let points: [KmPoint]
    }

    public struct KaplanMeierResult: Sendable, Equatable {
        public let groupA: KmGroupSummary
        public let groupB: KmGroupSummary?
        public let logRankChi2: Double?
        public let logRankP: Double?
        public let hazardRatioApprox: Double?
    }

    private static func chiSquareUpperTailP(_ chi2: Double, df: Double) -> Double {
        guard chi2.isFinite, df.isFinite, df > 0, chi2 > 0 else { return 1.0 }
        let a = df / 2.0, x = chi2 / 2.0
        let gln: Double = lgamma(a)
        if x < a + 1.0 {
            var ap = a, sum = 1.0 / a, del = sum
            for _ in 0..<200 {
                ap += 1.0; del *= x / ap; sum += del
                if abs(del) < abs(sum) * 3e-12 { break }
            }
            return min(1.0, max(0.0, 1.0 - sum * exp(-x + a * log(x) - gln)))
        }
        let fpMin = 1e-30
        var b = x + 1.0 - a, c = 1.0 / fpMin, d = 1.0 / b, h = d
        for i in 1...200 {
            let fi = Double(i), an = -fi * (fi - a)
            b += 2.0
            d = an * d + b; if abs(d) < fpMin { d = fpMin }
            c = b + an / c; if abs(c) < fpMin { c = fpMin }
            d = 1.0 / d
            let del = d * c
            h *= del
            if abs(del - 1.0) < 3e-12 { break }
        }
        return min(1.0, max(0.0, exp(-x + a * log(x) - gln) * h))
    }

    private static func computeSingleKM(group: Int, obs: [(Double, Bool)]) -> KmGroupSummary {
        let sorted = obs.filter { $0.0.isFinite && $0.0 >= 0 }.sorted { $0.0 < $1.0 }
        let nTotal = sorted.count
        let totalEvents = sorted.filter(\.1).count
        var pts = [KmPoint(time: 0, survival: 1, seGreenwood: 0, atRisk: nTotal, events: 0, censored: 0)]
        var atRisk = nTotal, surv = 1.0, gw = 0.0
        var median: Double?
        var i = 0
        while i < sorted.count {
            let t = sorted[i].0
            var d = 0, c = 0
            while i < sorted.count && abs(sorted[i].0 - t) <= 1e-12 {
                if sorted[i].1 { d += 1 } else { c += 1 }
                i += 1
            }
            if d > 0 && atRisk > 0 {
                surv *= 1.0 - Double(d) / Double(atRisk)
                if atRisk > d { gw += Double(d) / Double(atRisk * (atRisk - d)) }
                if median == nil && surv <= 0.5 + 1e-12 { median = t }
            }
            pts.append(KmPoint(time: t, survival: min(1, max(0, surv)), seGreenwood: min(1, max(0, surv * sqrt(gw))), atRisk: atRisk, events: d, censored: c))
            atRisk = max(0, atRisk - d - c)
        }
        return KmGroupSummary(group: group, n: nTotal, events: totalEvents, medianSurvival: median, points: pts)
    }

    public static func kaplanMeierLogRank(_ observations: [SurvivalObs]) -> KaplanMeierResult? {
        let aObs = observations.filter { $0.group == 0 && $0.time.isFinite && $0.time >= 0 }.map { ($0.time, $0.event) }
        let bObs = observations.filter { $0.group == 1 && $0.time.isFinite && $0.time >= 0 }.map { ($0.time, $0.event) }
        guard !aObs.isEmpty else { return nil }
        let groupA = computeSingleKM(group: 0, obs: aObs)
        guard !bObs.isEmpty else {
            return KaplanMeierResult(groupA: groupA, groupB: nil, logRankChi2: nil, logRankP: nil, hazardRatioApprox: nil)
        }
        let groupB = computeSingleKM(group: 1, obs: bObs)
        let rawTimes = (aObs + bObs).filter(\.1).map(\.0).sorted()
        var uniqueTimes: [Double] = []
        for t in rawTimes {
            if let last = uniqueTimes.last, abs(last - t) <= 1e-12 { continue }
            uniqueTimes.append(t)
        }
        var o1 = 0.0, e1 = 0.0, o2 = 0.0, e2 = 0.0, vSum = 0.0
        for t in uniqueTimes {
            let n1 = Double(aObs.filter { $0.0 >= t - 1e-12 }.count)
            let n2 = Double(bObs.filter { $0.0 >= t - 1e-12 }.count)
            let n = n1 + n2
            guard n > 1 else { continue }
            let d1 = Double(aObs.filter { $0.1 && abs($0.0 - t) <= 1e-12 }.count)
            let d2 = Double(bObs.filter { $0.1 && abs($0.0 - t) <= 1e-12 }.count)
            let d = d1 + d2
            o1 += d1; e1 += n1 * (d / n)
            o2 += d2; e2 += n2 * (d / n)
            vSum += (n1 * n2 * d * (n - d)) / (n * n * (n - 1.0))
        }
        let chi2 = vSum > 1e-12 ? pow(o1 - e1, 2) / vSum : 0.0
        let pVal = vSum > 1e-12 ? chiSquareUpperTailP(chi2, df: 1.0) : 1.0
        let hr: Double? = (o1 > 0 && e1 > 0 && e2 > 0) ? (o2 / e2) / (o1 / e1) : nil
        return KaplanMeierResult(groupA: groupA, groupB: groupB, logRankChi2: chi2, logRankP: pVal, hazardRatioApprox: hr)
    }

    // MARK: - Exact 2x2 Contingency (Fisher's Exact, Pearson/Yates Chi2, Woolf OR & Katz RR 95% CIs)

    public struct Contingency2x2ExactResult: Sendable, Equatable {
        public let a: Int
        public let b: Int
        public let c: Int
        public let d: Int
        public let totalN: Int
        public let chi2Pearson: Double
        public let chi2PearsonP: Double
        public let chi2Yates: Double
        public let chi2YatesP: Double
        public let fisherExactP: Double
        public let oddsRatio: Double
        public let orCI95Low: Double
        public let orCI95High: Double
        public let riskRatio: Double
        public let rrCI95Low: Double
        public let rrCI95High: Double
        public let riskExposed: Double
        public let riskUnexposed: Double
        public let arr: Double
        public let nnt: Double?
        public let sensitivity: Double
        public let specificity: Double
        public let ppv: Double
        public let npv: Double
        public let mcc: Double
        public let haldaneCorrected: Bool
    }

    public static func contingency2x2Exact(a: Int, b: Int, c: Int, d: Int) -> Contingency2x2ExactResult? {
        guard a >= 0, b >= 0, c >= 0, d >= 0 else { return nil }
        let totalN = a + b + c + d
        guard totalN > 0 else { return nil }
        let r1 = a + b, r2 = c + d, c1 = a + c, c2 = b + d
        let nf = Double(totalN), af = Double(a), bf = Double(b), cf = Double(c), df = Double(d)
        let denom = Double(r1) * Double(r2) * Double(c1) * Double(c2)
        let det = af * df - bf * cf

        let chi2Pearson: Double
        let chi2PearsonP: Double
        let chi2Yates: Double
        let chi2YatesP: Double
        let mcc: Double
        if denom > 0 {
            chi2Pearson = nf * det * det / denom
            chi2PearsonP = chiSquareUpperTailP(chi2Pearson, df: 1.0)
            let yAbs = max(0.0, abs(det) - 0.5 * nf)
            chi2Yates = nf * yAbs * yAbs / denom
            chi2YatesP = chiSquareUpperTailP(chi2Yates, df: 1.0)
            mcc = det / sqrt(denom)
        } else {
            chi2Pearson = 0; chi2PearsonP = 1; chi2Yates = 0; chi2YatesP = 1; mcc = 0
        }

        let lo = max(0, c1 - r2)
        let hi = min(r1, c1)
        let fisherP: Double
        if hi >= lo && (hi - lo) <= 100_000 {
            let logDen = logChoose(totalN, c1)
            let logPObs = logChoose(r1, a) + logChoose(r2, c1 - a) - logDen
            var sum = 0.0
            for k in lo...hi {
                let logPk = logChoose(r1, k) + logChoose(r2, c1 - k) - logDen
                if logPk <= logPObs + 1e-12 { sum += exp(logPk) }
            }
            fisherP = min(1.0, max(0.0, sum))
        } else {
            fisherP = chi2PearsonP
        }

        let haldane = (a == 0 || b == 0 || c == 0 || d == 0)
        let aa = haldane ? af + 0.5 : af
        let bb = haldane ? bf + 0.5 : bf
        let cc = haldane ? cf + 0.5 : cf
        let dd = haldane ? df + 0.5 : df
        let z = 1.95996398454
        let oddsRatio = (aa * dd) / (bb * cc)
        let seLnOR = sqrt(1.0 / aa + 1.0 / bb + 1.0 / cc + 1.0 / dd)
        let orLow = exp(log(oddsRatio) - z * seLnOR)
        let orHigh = exp(log(oddsRatio) + z * seLnOR)

        let p1c = aa / (aa + bb)
        let p2c = cc / (cc + dd)
        let riskRatio = p1c / p2c
        let seLnRR = sqrt(max(0.0, (1.0 / aa - 1.0 / (aa + bb)) + (1.0 / cc - 1.0 / (cc + dd))))
        let rrLow = exp(log(riskRatio) - z * seLnRR)
        let rrHigh = exp(log(riskRatio) + z * seLnRR)

        let riskExp = r1 > 0 ? af / Double(r1) : 0.0
        let riskUnexp = r2 > 0 ? cf / Double(r2) : 0.0
        let arr = riskUnexp - riskExp
        let nnt: Double? = abs(arr) > 1e-12 ? 1.0 / arr : nil

        return Contingency2x2ExactResult(
            a: a, b: b, c: c, d: d, totalN: totalN,
            chi2Pearson: chi2Pearson, chi2PearsonP: chi2PearsonP,
            chi2Yates: chi2Yates, chi2YatesP: chi2YatesP,
            fisherExactP: fisherP,
            oddsRatio: oddsRatio, orCI95Low: orLow, orCI95High: orHigh,
            riskRatio: riskRatio, rrCI95Low: rrLow, rrCI95High: rrHigh,
            riskExposed: riskExp, riskUnexposed: riskUnexp,
            arr: arr, nnt: nnt,
            sensitivity: c1 > 0 ? af / Double(c1) : 0.0,
            specificity: c2 > 0 ? df / Double(c2) : 0.0,
            ppv: r1 > 0 ? af / Double(r1) : 0.0,
            npv: r2 > 0 ? df / Double(r2) : 0.0,
            mcc: mcc,
            haldaneCorrected: haldane
        )
    }

    // MARK: - Paired Student's t-Test, Tie-Corrected Wilcoxon Signed-Rank & Bland-Altman

    public struct PairedAgreementResult: Sendable, Equatable {
        public let nPairs: Int
        public let meanDiff: Double
        public let sdDiff: Double
        public let semDiff: Double
        public let df: Double
        public let tStat: Double
        public let tPTwoTailed: Double
        public let diffCI95Low: Double
        public let diffCI95High: Double
        public let cohensDz: Double
        public let wilcoxonNonZeroN: Int
        public let wilcoxonWPlus: Double
        public let wilcoxonWMinus: Double
        public let wilcoxonW: Double
        public let wilcoxonZ: Double
        public let wilcoxonP: Double
        public let rankBiserialR: Double
        public let baBias: Double
        public let baSd: Double
        public let baLoaLow: Double
        public let baLoaHigh: Double
        public let proportionalBiasSlope: Double?
        public let proportionalBiasP: Double?
    }

    public static func pairedTWilcoxonBlandAltman(pre: [Double], post: [Double]) -> PairedAgreementResult? {
        let pairs = zip(pre, post).filter { $0.0.isFinite && $0.1.isFinite }
        let n = pairs.count
        guard n >= 2 else { return nil }
        let nf = Double(n)
        let diffs = pairs.map { $0.1 - $0.0 }
        let means = pairs.map { 0.5 * ($0.0 + $0.1) }

        let meanDiff = diffs.reduce(0, +) / nf
        let varDiff = diffs.reduce(0.0) { $0 + pow($1 - meanDiff, 2) } / (nf - 1.0)
        let sdDiff = sqrt(max(0.0, varDiff))
        let semDiff = sdDiff / sqrt(nf)
        let df = Double(n - 1)
        let tStat = semDiff > 1e-15 ? meanDiff / semDiff : 0.0
        let tP: Double = semDiff > 1e-15
            ? StatsWorkbench.twoTailedStudentTPValue(t: abs(tStat), df: df)
            : (abs(meanDiff) > 1e-15 ? 0.0 : 1.0)
        let tCrit = studentTCrit95(df: df)
        let ciLow = meanDiff - tCrit * semDiff
        let ciHigh = meanDiff + tCrit * semDiff
        let dz = sdDiff > 1e-15 ? meanDiff / sdDiff : 0.0

        let nz = diffs.filter { abs($0) > 1e-12 }
        let m = nz.count
        var wPlus = 0.0, wMinus = 0.0, wStat = 0.0, wZ = 0.0, wP = 1.0, rbc = 0.0
        if m > 0 {
            let (ranks, tieCubic) = averageRanks(nz.map { abs($0) })
            for i in 0..<m {
                if nz[i] > 0 { wPlus += ranks[i] } else { wMinus += ranks[i] }
            }
            wStat = min(wPlus, wMinus)
            let mf = Double(m)
            let meanW = mf * (mf + 1.0) / 4.0
            let varW = (mf * (mf + 1.0) * (2.0 * mf + 1.0) - 0.5 * tieCubic) / 24.0
            if varW > 1e-15 {
                let delta = wPlus - meanW
                let mag = max(0.0, abs(delta) - 0.5) / sqrt(varW)
                wZ = delta >= 0 ? mag : -mag
                wP = min(1.0, max(0.0, erfc(abs(wZ) / sqrt(2.0))))
            }
            rbc = (wPlus - wMinus) / (mf * (mf + 1.0) / 2.0)
        }

        let z95 = 1.95996398454
        let propReg = correlationAndRegression(x: means, y: diffs)
        return PairedAgreementResult(
            nPairs: n,
            meanDiff: meanDiff,
            sdDiff: sdDiff,
            semDiff: semDiff,
            df: df,
            tStat: tStat,
            tPTwoTailed: tP,
            diffCI95Low: ciLow,
            diffCI95High: ciHigh,
            cohensDz: dz,
            wilcoxonNonZeroN: m,
            wilcoxonWPlus: wPlus,
            wilcoxonWMinus: wMinus,
            wilcoxonW: wStat,
            wilcoxonZ: wZ,
            wilcoxonP: wP,
            rankBiserialR: rbc,
            baBias: meanDiff,
            baSd: sdDiff,
            baLoaLow: meanDiff - z95 * sdDiff,
            baLoaHigh: meanDiff + z95 * sdDiff,
            proportionalBiasSlope: propReg?.slope,
            proportionalBiasP: propReg?.pearsonPValue
        )
    }
}
