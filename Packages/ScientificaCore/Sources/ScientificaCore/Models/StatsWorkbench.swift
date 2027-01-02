// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

// MARK: - Verified Biostatistics, Effect-Size, Multiple Testing & Meta-Analysis Engine

public struct DescriptiveStats: Sendable, Equatable {
    public var n: Int
    public var mean: Double
    public var sd: Double
    public var sem: Double
    public var median: Double
    public var iqr: Double
    public var ci95Low: Double
    public var ci95High: Double
}

public struct TwoSampleTestResult: Sendable, Equatable {
    public var groupA: DescriptiveStats
    public var groupB: DescriptiveStats
    public var welchT: Double
    public var degreesOfFreedom: Double
    public var twoTailedPValue: Double
    public var cohensD: Double
    public var hedgesG: Double
}

public struct MetaStudyInput: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID
    public var studyLabel: String
    public var effectSize: Double
    public var standardError: Double
    public var sampleSize: Int?

    public init(id: UUID = UUID(), studyLabel: String, effectSize: Double, standardError: Double, sampleSize: Int? = nil) {
        self.id = id
        self.studyLabel = studyLabel
        self.effectSize = effectSize
        self.standardError = standardError
        self.sampleSize = sampleSize
    }

    public var ci95Low: Double { effectSize - 1.959964 * standardError }
    public var ci95High: Double { effectSize + 1.959964 * standardError }
}

public struct MetaAnalysisResult: Sendable, Equatable {
    public var studies: [MetaStudyInput]
    public var fixedEffect: Double
    public var fixedSE: Double
    public var randomEffect: Double
    public var randomSE: Double
    public var randomCI95Low: Double
    public var randomCI95High: Double
    public var zScore: Double
    public var twoTailedPValue: Double
    public var cochranQ: Double
    public var iSquaredPercent: Double
    public var tauSquared: Double
    public var randomWeightsPercent: [Double]
}

public struct AdjustedPValueRow: Identifiable, Sendable, Equatable {
    public var id: Int { originalIndex }
    public var originalIndex: Int
    public var label: String
    public var rawP: Double
    public var bonferroniP: Double
    public var holmP: Double
    public var bhFDRQ: Double
}

public struct PowerCalculationResult: Sendable, Equatable {
    public var requiredPerGroup: Int
    public var totalSampleSize: Int
    public var effectSizeD: Double
    public var alpha: Double
    public var targetPower: Double
}

/// Pure-Swift verified biostatistics engine for rapid quantitative checks during reading, peer review,
/// and systematic review synthesis.
public enum StatsWorkbench {
    // MARK: - Parsing

    public static func parseNumbers(_ raw: String) -> [Double] {
        raw.components(separatedBy: CharacterSet(charactersIn: ",;\n\r\t "))
            .compactMap { Double($0.trimmingCharacters(in: .whitespaces)) }
            .filter(\.isFinite)
    }

    // MARK: - Descriptive Statistics

    public static func describe(_ rawValues: [Double]) -> DescriptiveStats? {
        let values = rawValues.filter(\.isFinite)
        guard !values.isEmpty else { return nil }
        let n = values.count
        let mean = values.reduce(0, +) / Double(n)
        let variance: Double = n > 1
            ? values.reduce(0) { $0 + ($1 - mean) * ($1 - mean) } / Double(n - 1)
            : 0.0
        guard mean.isFinite, variance.isFinite else { return nil }
        let sd = sqrt(max(0, variance))
        let sem = sd / sqrt(Double(n))
        let sorted = values.sorted()
        let median = quantile(sorted, q: 0.5)
        let iqr = quantile(sorted, q: 0.75) - quantile(sorted, q: 0.25)
        let crit = n > 1 ? 1.959964 : 0.0
        return DescriptiveStats(
            n: n,
            mean: mean,
            sd: sd,
            sem: sem,
            median: median,
            iqr: iqr,
            ci95Low: mean - crit * sem,
            ci95High: mean + crit * sem
        )
    }

    // MARK: - Welch's Two-Sample t-Test, Cohen's d, Hedges' g

    public static func welchTTest(groupA: [Double], groupB: [Double]) -> TwoSampleTestResult? {
        let cleanA = groupA.filter(\.isFinite)
        let cleanB = groupB.filter(\.isFinite)
        guard cleanA.count >= 2, cleanB.count >= 2,
              let a = describe(cleanA), let b = describe(cleanB) else {
            return nil
        }
        let va = a.sd * a.sd
        let vb = b.sd * b.sd
        let na = Double(a.n)
        let nb = Double(b.n)
        let seDiff = sqrt(va / na + vb / nb)
        guard seDiff.isFinite, seDiff > 0 else { return nil }

        let t = (a.mean - b.mean) / seDiff
        let num = pow(va / na + vb / nb, 2)
        let den = pow(va / na, 2) / (na - 1.0) + pow(vb / nb, 2) / (nb - 1.0)
        let df = den > 0 ? num / den : (na + nb - 2.0)
        let p = twoTailedStudentTPValue(t: abs(t), df: df)
        guard t.isFinite, df.isFinite, p.isFinite else { return nil }

        let pooledVar = ((na - 1.0) * va + (nb - 1.0) * vb) / (na + nb - 2.0)
        let pooledSD = sqrt(max(1e-18, pooledVar))
        let cohensD = (a.mean - b.mean) / pooledSD
        // Hedges' exact small-sample bias correction J(df)
        let jFactor = 1.0 - (3.0 / (4.0 * (na + nb - 2.0) - 1.0))
        let hedgesG = cohensD * jFactor

        return TwoSampleTestResult(
            groupA: a,
            groupB: b,
            welchT: t,
            degreesOfFreedom: df,
            twoTailedPValue: p,
            cohensD: cohensD,
            hedgesG: hedgesG
        )
    }

    // MARK: - Multiple-Testing Correction (Bonferroni, Holm, Benjamini-Hochberg FDR)

    public static func adjustPValues(_ inputs: [(label: String, p: Double)]) -> [AdjustedPValueRow] {
        let validInputs = inputs.filter { $0.p.isFinite }
        let m = validInputs.count
        guard m > 0 else { return [] }
        let mD = Double(m)
        let indexed = validInputs.enumerated().map { (idx: $0.offset, label: $0.element.label, p: min(1.0, max(0.0, $0.element.p))) }
        let sorted = indexed.sorted { $0.p < $1.p }

        // Holm-Bonferroni step-down
        var holmByRank = Array(repeating: 1.0, count: m)
        var runningMax = 0.0
        for (rank, item) in sorted.enumerated() {
            let adj = min(1.0, item.p * Double(m - rank))
            runningMax = max(runningMax, adj)
            holmByRank[rank] = runningMax
        }

        // Benjamini-Hochberg step-up FDR
        var bhByRank = Array(repeating: 1.0, count: m)
        var runningMin = 1.0
        for rank in stride(from: m - 1, through: 0, by: -1) {
            let raw = sorted[rank].p * mD / Double(rank + 1)
            runningMin = min(runningMin, raw)
            bhByRank[rank] = min(1.0, runningMin)
        }

        var rows: [AdjustedPValueRow] = []
        rows.reserveCapacity(m)
        for (rank, item) in sorted.enumerated() {
            rows.append(AdjustedPValueRow(
                originalIndex: item.idx,
                label: item.label,
                rawP: item.p,
                bonferroniP: min(1.0, item.p * mD),
                holmP: holmByRank[rank],
                bhFDRQ: bhByRank[rank]
            ))
        }
        return rows.sorted { $0.originalIndex < $1.originalIndex }
    }

    // MARK: - Sample Size & Power (Two-Sample Means)

    public static func requiredSampleSizeTwoSample(
        effectSizeD: Double,
        alpha: Double = 0.05,
        power: Double = 0.80
    ) -> PowerCalculationResult? {
        guard effectSizeD.isFinite, alpha.isFinite, power.isFinite,
              effectSizeD > 1e-4, alpha > 0, alpha < 0.5, power > 0.1, power < 0.9999 else { return nil }
        let zAlpha = inverseStandardNormal(1.0 - alpha / 2.0)
        let zBeta = inverseStandardNormal(power)
        let rawN = ceil(2.0 * pow((zAlpha + zBeta) / effectSizeD, 2))
        guard rawN.isFinite, rawN <= Double(Int.max / 4) else { return nil }
        let nPerGroup = Int(rawN)
        return PowerCalculationResult(
            requiredPerGroup: max(2, nPerGroup),
            totalSampleSize: max(4, nPerGroup * 2),
            effectSizeD: effectSizeD,
            alpha: alpha,
            targetPower: power
        )
    }

    // MARK: - DerSimonian-Laird Random-Effects & Inverse-Variance Fixed-Effects Meta-Analysis

    public static func randomEffectsMetaAnalysis(_ studies: [MetaStudyInput]) -> MetaAnalysisResult? {
        let valid = studies.filter { $0.standardError > 0 && $0.effectSize.isFinite && $0.standardError.isFinite }
        guard valid.count >= 2 else { return nil }

        let weights = valid.map { 1.0 / ($0.standardError * $0.standardError) }
        let sumW = weights.reduce(0, +)
        let sumW2 = weights.reduce(0) { $0 + $1 * $1 }
        let fixedEffect = zip(weights, valid).reduce(0) { $0 + $1.0 * $1.1.effectSize } / sumW
        let fixedSE = sqrt(1.0 / sumW)

        let q = zip(weights, valid).reduce(0) { acc, pair in
            let diff = pair.1.effectSize - fixedEffect
            return acc + pair.0 * diff * diff
        }
        let df = Double(valid.count - 1)
        let c = sumW - (sumW2 / sumW)
        let tau2 = c > 0 ? max(0.0, (q - df) / c) : 0.0
        let i2 = q > 0 ? max(0.0, ((q - df) / q) * 100.0) : 0.0

        let reWeights = valid.map { 1.0 / ($0.standardError * $0.standardError + tau2) }
        let sumREW = reWeights.reduce(0, +)
        let randomEffect = zip(reWeights, valid).reduce(0) { $0 + $1.0 * $1.1.effectSize } / sumREW
        let randomSE = sqrt(1.0 / sumREW)
        let z = randomEffect / randomSE
        let p = 2.0 * (1.0 - standardNormalCDF(abs(z)))
        let weightsPct = reWeights.map { ($0 / sumREW) * 100.0 }

        return MetaAnalysisResult(
            studies: valid,
            fixedEffect: fixedEffect,
            fixedSE: fixedSE,
            randomEffect: randomEffect,
            randomSE: randomSE,
            randomCI95Low: randomEffect - 1.959964 * randomSE,
            randomCI95High: randomEffect + 1.959964 * randomSE,
            zScore: z,
            twoTailedPValue: p,
            cochranQ: q,
            iSquaredPercent: i2,
            tauSquared: tau2,
            randomWeightsPercent: weightsPct
        )
    }

    // MARK: - Bench & Physics Helpers

    /// Solves C1 * V1 = C2 * V2 for stock volume V1 given target concentration C2, target volume V2, and stock concentration C1.
    public static func dilutionStockVolume(stockConc: Double, targetConc: Double, targetVolume: Double) -> Double? {
        guard stockConc > 0, targetConc >= 0, targetVolume >= 0 else { return nil }
        return (targetConc * targetVolume) / stockConc
    }

    /// Computes mass in grams required to make `volumeLiters` of `molarityM` solution for `molecularWeightGPerMol`.
    public static func molarityMassGrams(molarityM: Double, volumeLiters: Double, molecularWeightGPerMol: Double) -> Double? {
        guard molarityM >= 0, volumeLiters >= 0, molecularWeightGPerMol > 0 else { return nil }
        return molarityM * volumeLiters * molecularWeightGPerMol
    }

    // MARK: - Analytical Special Functions (Normal CDF, Inverse Normal, Regularized Incomplete Beta for Student-t)

    public static func standardNormalCDF(_ x: Double) -> Double {
        0.5 * (1.0 + erf(x / sqrt(2.0)))
    }

    /// Acklam's rational approximation to the inverse standard normal CDF (relative error < 1.15e-9).
    public static func inverseStandardNormal(_ p: Double) -> Double {
        let clamped = min(1.0 - 1e-15, max(1e-15, p))
        let a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00]
        let b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01]
        let c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00]
        let d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00]
        let pLow = 0.02425
        let pHigh = 1.0 - pLow

        if clamped < pLow {
            let q = sqrt(-2.0 * log(clamped))
            return (((((c[0]*q + c[1])*q + c[2])*q + c[3])*q + c[4])*q + c[5]) / ((((d[0]*q + d[1])*q + d[2])*q + d[3])*q + 1.0)
        } else if clamped <= pHigh {
            let q = clamped - 0.5
            let r = q * q
            return (((((a[0]*r + a[1])*r + a[2])*r + a[3])*r + a[4])*r + a[5]) * q / (((((b[0]*r + b[1])*r + b[2])*r + b[3])*r + b[4])*r + 1.0)
        } else {
            let q = sqrt(-2.0 * log(1.0 - clamped))
            return -(((((c[0]*q + c[1])*q + c[2])*q + c[3])*q + c[4])*q + c[5]) / ((((d[0]*q + d[1])*q + d[2])*q + d[3])*q + 1.0)
        }
    }

    public static func twoTailedStudentTPValue(t: Double, df: Double) -> Double {
        guard df > 0 else { return 1.0 }
        let x = df / (df + t * t)
        return min(1.0, max(0.0, regularizedIncompleteBeta(x: x, a: df / 2.0, b: 0.5)))
    }

    private static func regularizedIncompleteBeta(x: Double, a: Double, b: Double) -> Double {
        if x <= 0.0 { return 0.0 }
        if x >= 1.0 { return 1.0 }
        let logGammaTerm: Double = lgamma(a + b) - lgamma(a) - lgamma(b)
        let logXTerm: Double = a * log(x) + b * log(1.0 - x)
        let bt: Double = exp(logGammaTerm + logXTerm)
        if x < (a + 1.0) / (a + b + 2.0) {
            return bt * betacf(x: x, a: a, b: b) / a
        } else {
            return 1.0 - bt * betacf(x: 1.0 - x, a: b, b: a) / b
        }
    }

    private static func betacf(x: Double, a: Double, b: Double) -> Double {
        let maxIter = 200
        let eps = 3.0e-12
        let fpMin = 1.0e-30
        let qab = a + b
        let qap = a + 1.0
        let qam = a - 1.0
        var c = 1.0
        var d = 1.0 - qab * x / qap
        if abs(d) < fpMin { d = fpMin }
        d = 1.0 / d
        var h = d
        for m in 1...maxIter {
            let mD = Double(m)
            let m2 = 2.0 * mD
            var aa = mD * (b - mD) * x / ((qam + m2) * (a + m2))
            d = 1.0 + aa * d
            if abs(d) < fpMin { d = fpMin }
            c = 1.0 + aa / c
            if abs(c) < fpMin { c = fpMin }
            d = 1.0 / d
            h *= d * c
            aa = -(a + mD) * (qab + mD) * x / ((a + m2) * (qap + m2))
            d = 1.0 + aa * d
            if abs(d) < fpMin { d = fpMin }
            c = 1.0 + aa / c
            if abs(c) < fpMin { c = fpMin }
            d = 1.0 / d
            let del = d * c
            h *= del
            if abs(del - 1.0) < eps { break }
        }
        return h
    }

    private static func quantile(_ sorted: [Double], q: Double) -> Double {
        guard !sorted.isEmpty else { return 0 }
        let pos = q * Double(sorted.count - 1)
        let lo = Int(floor(pos))
        let hi = Int(ceil(pos))
        if lo == hi { return sorted[lo] }
        return sorted[lo] + (pos - Double(lo)) * (sorted[hi] - sorted[lo])
    }
}
