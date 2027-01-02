// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

// MARK: - Research Integrity Forensics (GRIM Test), Reporting Checklists, CRediT & CITATION.cff

public struct GrimTestResult: Sendable, Equatable {
    public let reportedMean: Double
    public let sampleSize: Int
    public let decimalPlaces: Int
    public let isPossible: Bool
    public let nearestPossibleMean: Double
    public let explanation: String
}

public struct ReportingChecklist: Identifiable, Hashable, Sendable {
    public var id: String { code }
    public let code: String
    public let name: String
    public let domain: String
    public let items: [String]
}

public struct JournalBudgetPreset: Identifiable, Hashable, Sendable {
    public var id: String { name }
    public let name: String
    public let maxAbstractWords: Int
    public let maxBodyWords: Int
    public let maxDisplayItems: Int
    public let maxReferences: Int
}

public struct BibTeXValidationIssue: Identifiable, Sendable, Equatable {
    public let id: UUID
    public let citekey: String
    public let severity: String
    public let message: String

    public init(id: UUID = UUID(), citekey: String, severity: String, message: String) {
        self.id = id
        self.citekey = citekey
        self.severity = severity
        self.message = message
    }
}

public enum ResearchIntegrityEngine {
    // MARK: - GRIM Test (Brown & Heathers 2017 — Granularity-Related Inconsistency of Means)

    /// Verifies whether a reported mean (at `decimalPlaces` precision) is mathematically possible
    /// for a sample of `sampleSize` integer-valued responses (e.g. Likert scales, counts).
    public static func grimTest(reportedMean: Double, sampleSize: Int, decimalPlaces: Int = 2) -> GrimTestResult? {
        guard reportedMean.isFinite, sampleSize > 0, decimalPlaces >= 0, decimalPlaces <= 4 else { return nil }
        let scale = pow(10.0, Double(decimalPlaces))
        if Double(sampleSize) >= scale {
            return GrimTestResult(
                reportedMean: reportedMean,
                sampleSize: sampleSize,
                decimalPlaces: decimalPlaces,
                isPossible: true,
                nearestPossibleMean: reportedMean,
                explanation: "GRIM is uninformative when n (\(sampleSize)) ≥ 10^d (\(Int(scale))) because every decimal value is reachable."
            )
        }
        let targetSum = reportedMean * Double(sampleSize)
        guard targetSum.isFinite, abs(targetSum) < Double(Int.max / 4) else { return nil }
        let lo = Int(floor(targetSum))
        let hi = Int(ceil(targetSum))
        let candidates = [lo, hi]
        var bestMean = Double(lo) / Double(sampleSize)
        var bestDiff = Double.infinity
        var match = false
        let halfStep = 0.5 / scale + 1e-9

        for sumInt in candidates {
            let candidateMean = Double(sumInt) / Double(sampleSize)
            let diff = abs(candidateMean - reportedMean)
            if diff < bestDiff {
                bestDiff = diff
                bestMean = candidateMean
            }
            if diff <= halfStep {
                match = true
            }
        }
        let roundedNearest = (bestMean * scale).rounded() / scale
        let msg = match
            ? "Consistent: an integer sum of \(Int((bestMean * Double(sampleSize)).rounded())) / \(sampleSize) rounds to \(String(format: "%.\(decimalPlaces)f", reportedMean))."
            : "INCONSISTENT (GRIM fail): no integer sum divided by n = \(sampleSize) rounds to \(String(format: "%.\(decimalPlaces)f", reportedMean)). Nearest valid mean is \(String(format: "%.\(decimalPlaces)f", roundedNearest))."

        return GrimTestResult(
            reportedMean: reportedMean,
            sampleSize: sampleSize,
            decimalPlaces: decimalPlaces,
            isPossible: match,
            nearestPossibleMean: roundedNearest,
            explanation: msg
        )
    }

    // MARK: - 7 International Scientific Reporting Guidelines (EQUATOR / Preclinical / ML)

    public static let reportingChecklists: [ReportingChecklist] = [
        ReportingChecklist(
            code: "CONSORT-2010",
            name: "CONSORT 2010 (Randomized Controlled Trials)",
            domain: "Clinical Trials",
            items: [
                "Title identifies study as a randomized trial",
                "Structured abstract with trial design, methods, results, and registration number",
                "Specific objectives or hypotheses stated a priori",
                "Eligibility criteria, settings, and recruitment dates defined",
                "Pre-specified primary and secondary outcome measures",
                "Sample size & power calculation explicitly reported",
                "Random sequence generation, allocation concealment & blinding detailed",
                "CONSORT participant flow diagram (enrolled, allocated, lost to follow-up, analyzed)",
                "Intention-to-treat (ITT) effect sizes with 95% confidence intervals",
                "Harms, adverse events, funding source & protocol registry ID disclosed"
            ]
        ),
        ReportingChecklist(
            code: "PRISMA-2020",
            name: "PRISMA 2020 (Systematic Reviews & Meta-Analyses)",
            domain: "Evidence Synthesis",
            items: [
                "Protocol pre-registered (e.g. PROSPERO / OSF) with amendments noted",
                "Full reproducible search strategy for every bibliographic database",
                "Explicit PICO inclusion & exclusion criteria",
                "Independent dual-reviewer screening & inter-rater reliability (Cohen's κ)",
                "PRISMA 2020 flow diagram with counts and exclusion reasons",
                "Risk-of-bias assessment tool specified (e.g. RoB 2, ROBINS-I)",
                "Effect measure and synthesis model (DerSimonian-Laird / REML) justified",
                "Heterogeneity metrics (I², τ², Q) & sensitivity / publication bias analyses"
            ]
        ),
        ReportingChecklist(
            code: "STROBE",
            name: "STROBE (Observational Epidemiology)",
            domain: "Epidemiology",
            items: [
                "Study design (cohort, case-control, cross-sectional) stated in title/abstract",
                "Setting, locations, recruitment & follow-up periods described",
                "All outcomes, exposures, predictors, confounders & effect modifiers defined",
                "Sources of selection/measurement bias & mitigation strategies discussed",
                "Missing data handling explicitly documented",
                "Unadjusted and confounder-adjusted estimates reported with 95% CIs"
            ]
        ),
        ReportingChecklist(
            code: "ARRIVE-2.0",
            name: "ARRIVE 2.0 (Animal / Preclinical Studies)",
            domain: "Preclinical Biology",
            items: [
                "Experimental & control groups clearly defined with experimental unit",
                "Exact sample size (n) and a priori justification",
                "Inclusion/exclusion criteria established before experiment",
                "Randomization method and blinding during allocation & outcome assessment",
                "Species, strain, sex, age/weight, housing & ethical approval protocol ID",
                "Statistical methods & distributional assumptions verified"
            ]
        ),
        ReportingChecklist(
            code: "TRIPOD-AI",
            name: "TRIPOD+AI (Clinical Prediction & ML Models)",
            domain: "Biomedical AI / ML",
            items: [
                "Data provenance, cohort selection, and train/validation/test split leakage checks",
                "Outcome definition and blind assessment without feature leakage",
                "Model architecture, hyperparameter tuning, and missing-data imputation documented",
                "Calibration (Brier score / calibration curve) reported alongside AUROC/F1",
                "Subgroup fairness & external validation performance reported",
                "Code, trained weights/environment, and deployment limitations disclosed"
            ]
        ),
        ReportingChecklist(
            code: "STARD-2015",
            name: "STARD 2015 (Diagnostic Accuracy Studies)",
            domain: "Diagnostics",
            items: [
                "Index test and reference standard clearly defined with positivity cutoffs",
                "Whether index test readers were blinded to reference standard",
                "Cross-tabulation (2×2 table) including indeterminate results",
                "Sensitivity, specificity, PPV/NPV, and likelihood ratios with 95% CIs"
            ]
        ),
        ReportingChecklist(
            code: "CARE",
            name: "CARE (Clinical Case Reports)",
            domain: "Clinical Medicine",
            items: [
                "De-identified patient demographics and primary clinical concerns",
                "Chronological timeline of symptoms, diagnostics, interventions, and follow-up",
                "Diagnostic reasoning and differential diagnoses",
                "Signed informed consent obtained from patient/guardian"
            ]
        )
    ]

    // MARK: - CRediT 14-Role Contributor Taxonomy

    public static let creditRoles: [String] = [
        "Conceptualization",
        "Data curation",
        "Formal analysis",
        "Funding acquisition",
        "Investigation",
        "Methodology",
        "Project administration",
        "Resources",
        "Software",
        "Supervision",
        "Validation",
        "Visualization",
        "Writing – original draft",
        "Writing – review & editing"
    ]

    public static func generateCRediTStatement(assignments: [String: [String]]) -> String {
        var lines: [String] = []
        for author in assignments.keys.sorted() {
            let roles = (assignments[author] ?? []).sorted()
            guard !roles.isEmpty else { continue }
            lines.append("**\(author):** \(roles.joined(separator: ", ")).")
        }
        return lines.joined(separator: "\n")
    }

    // MARK: - CITATION.cff v1.2.0 Generator

    public static func generateCitationCFF(
        title: String,
        version: String,
        authors: [(given: String, family: String, orcid: String)],
        repositoryURL: String,
        license: String = "AGPL-3.0-or-later",
        doi: String? = nil
    ) -> String {
        let isoDate = ISO8601DateFormatter().string(from: Date()).prefix(10)
        var lines = [
            "cff-version: 1.2.0",
            "message: \"If you use this software or research artifact, please cite it as below.\"",
            "title: \"\(title.replacingOccurrences(of: "\"", with: "\\\""))\"",
            "version: \"\(version)\"",
            "date-released: \(isoDate)",
            "license: \(license)",
            "repository-code: \"\(repositoryURL)\""
        ]
        if let doi, !doi.isEmpty {
            lines.append("doi: \"\(doi)\"")
        }
        lines.append("authors:")
        for a in authors {
            lines.append("  - family-names: \"\(a.family)\"")
            lines.append("    given-names: \"\(a.given)\"")
            if !a.orcid.isEmpty {
                lines.append("    orcid: \"https://orcid.org/\(a.orcid.replacingOccurrences(of: "https://orcid.org/", with: ""))\"")
            }
        }
        return lines.joined(separator: "\n") + "\n"
    }

    // MARK: - Journal Length & Reference Budgets

    public static let journalBudgets: [JournalBudgetPreset] = [
        JournalBudgetPreset(name: "Nature (Article)", maxAbstractWords: 200, maxBodyWords: 3000, maxDisplayItems: 6, maxReferences: 50),
        JournalBudgetPreset(name: "Science (Research Article)", maxAbstractWords: 125, maxBodyWords: 4500, maxDisplayItems: 6, maxReferences: 60),
        JournalBudgetPreset(name: "NEJM (Original Article)", maxAbstractWords: 250, maxBodyWords: 2700, maxDisplayItems: 5, maxReferences: 40),
        JournalBudgetPreset(name: "The Lancet (Article)", maxAbstractWords: 300, maxBodyWords: 3500, maxDisplayItems: 5, maxReferences: 30),
        JournalBudgetPreset(name: "PNAS (Direct Submission)", maxAbstractWords: 250, maxBodyWords: 4000, maxDisplayItems: 6, maxReferences: 50),
        JournalBudgetPreset(name: "NeurIPS / ICML (Main Body)", maxAbstractWords: 250, maxBodyWords: 6000, maxDisplayItems: 8, maxReferences: 100),
        JournalBudgetPreset(name: "IEEE TPAMI (Regular)", maxAbstractWords: 200, maxBodyWords: 11000, maxDisplayItems: 12, maxReferences: 80)
    ]

    // MARK: - Library BibTeX Integrity Validator

    public static func validateLibraryForBibTeX(_ publications: [Publication]) -> [BibTeXValidationIssue] {
        var issues: [BibTeXValidationIssue] = []
        var seenKeys: [String: Int] = [:]
        for pub in publications where !pub.isDeleted {
            let key = pub.citekey.isEmpty ? "(missing)" : pub.citekey
            seenKeys[key, default: 0] += 1
            if pub.creators.isEmpty {
                issues.append(BibTeXValidationIssue(citekey: key, severity: "Warning", message: "Missing authors/creators on '\(pub.title.prefix(40))'."))
            }
            if pub.year == nil {
                issues.append(BibTeXValidationIssue(citekey: key, severity: "Warning", message: "Missing publication year on '\(pub.title.prefix(40))'."))
            }
            if pub.integrityStatus == .retracted {
                issues.append(BibTeXValidationIssue(citekey: key, severity: "Critical", message: "RETRACTED paper present in active bibliography: '\(pub.title.prefix(45))'."))
            }
        }
        for (k, count) in seenKeys where count > 1 {
            issues.append(BibTeXValidationIssue(citekey: k, severity: "Error", message: "Duplicate BibTeX citekey '\(k)' appears \(count) times."))
        }
        return issues
    }

    // MARK: - GRIMMER Variance / SD Granularity Auditor (Anaya 2016; Allard 2018)

    public struct GrimmerTestResult: Sendable, Equatable {
        public let passed: Bool
        public let grimPassed: Bool
        public let reason: String
        public let nearestValidSD: Double?
    }

    public static func grimmerTest(
        mean: Double,
        sd: Double,
        sampleSize n: Int,
        meanDecimals: Int = 2,
        sdDecimals: Int = 2,
        sampleSD: Bool = true
    ) -> GrimmerTestResult {
        guard mean.isFinite, sd.isFinite, sd >= 0, n >= 2 else {
            return GrimmerTestResult(
                passed: false,
                grimPassed: false,
                reason: "Invalid inputs: requires finite mean, sd >= 0, and n >= 2",
                nearestValidSD: nil
            )
        }
        let dm = max(0, min(6, meanDecimals))
        let ds = max(0, min(6, sdDecimals))
        let epsM = 0.5 * pow(10.0, Double(-dm)) + 1e-12
        let epsS = 0.5 * pow(10.0, Double(-ds)) + 1e-12
        let nf = Double(n)
        let denom = sampleSD ? Double(n - 1) : nf

        let sMin = Int(ceil((mean - epsM) * nf))
        let sMax = Int(floor((mean + epsM) * nf))
        if sMin > sMax {
            return GrimmerTestResult(
                passed: false,
                grimPassed: false,
                reason: String(format: "GRIM failed: no integer sum yields mean %.\(dm)f for n = %d", mean, n),
                nearestValidSD: nil
            )
        }
        if sMax - sMin > 500 {
            return GrimmerTestResult(
                passed: true,
                grimPassed: true,
                reason: "Granularity non-constraining for large n/precision ratio",
                nearestValidSD: sd
            )
        }

        let sdLo = max(0.0, sd - epsS)
        let sdHi = sd + epsS
        var bestNearest: Double? = nil
        var bestDist = Double.infinity

        for s in sMin...sMax {
            let sf = Double(s)
            let q = Int(floor(sf / nf))
            let r = s - n * q
            let qMin = (n - r) * q * q + r * (q + 1) * (q + 1)
            let base = (sf * sf) / nf
            let qLo = Int(ceil(denom * sdLo * sdLo + base - 1e-9))
            let qHi = Int(floor(denom * sdHi * sdHi + base + 1e-9))
            let parity = ((s % 2) + 2) % 2

            let start = max(qLo, qMin)
            if start <= qHi {
                let firstValid = (((start % 2) + 2) % 2) == parity ? start : start + 1
                if firstValid <= qHi {
                    let exactSD = sqrt(max(0.0, Double(firstValid) - base) / denom)
                    return GrimmerTestResult(
                        passed: true,
                        grimPassed: true,
                        reason: String(format: "Consistent (S = %d, Q = %d, exact SD = %.4f)", s, firstValid, exactSD),
                        nearestValidSD: exactSD
                    )
                }
            }

            let targetQ = Int((denom * sd * sd + base).rounded())
            for offset in -3...3 {
                let candQ = max(qMin, targetQ + offset)
                if (((candQ % 2) + 2) % 2) != parity { continue }
                let candSD = sqrt(max(0.0, Double(candQ) - base) / denom)
                let dist = abs(candSD - sd)
                if dist < bestDist {
                    bestDist = dist
                    bestNearest = candSD
                }
            }
        }

        let msg: String
        if let nsd = bestNearest {
            msg = String(format: "GRIMMER FAIL: SD %.\(ds)f impossible for integer mean %.\(dm)f (n = %d); nearest valid SD = %.\(ds)f", sd, mean, n, nsd)
        } else {
            msg = String(format: "GRIMMER FAIL: SD %.\(ds)f impossible for integer mean %.\(dm)f (n = %d)", sd, mean, n)
        }
        return GrimmerTestResult(passed: false, grimPassed: true, reason: msg, nearestValidSD: bestNearest)
    }

    // MARK: - statcheck Statistical Reporting Consistency Auditor (Nuijten et al. 2016)

    public enum StatCheckStatus: String, Sendable, Equatable {
        case consistent
        case inconsistency
        case decisionError
    }

    public struct StatCheckFinding: Sendable, Equatable {
        public let line: Int
        public let rawExcerpt: String
        public let testKind: String
        public let reportedP: Double
        public let computedP: Double
        public let status: StatCheckStatus
    }

    private static func logGamma(_ x: Double) -> Double {
        let g: Double = lgamma(x)
        return g
    }

    private static func regularizedBeta(_ x: Double, _ a: Double, _ b: Double) -> Double {
        if x <= 0 { return 0 }
        if x >= 1 { return 1 }
        let logGammaTerm: Double = logGamma(a + b) - logGamma(a) - logGamma(b)
        let logXTerm: Double = a * log(x) + b * log(1.0 - x)
        let bt: Double = exp(logGammaTerm + logXTerm)
        func cf(_ xv: Double, _ av: Double, _ bv: Double) -> Double {
            let eps = 3e-12, fpMin = 1e-30
            let qab = av + bv, qap = av + 1.0, qam = av - 1.0
            var c = 1.0
            var d = 1.0 - qab * xv / qap
            if abs(d) < fpMin { d = fpMin }
            d = 1.0 / d
            var h = d
            for m in 1...200 {
                let m2 = Double(2 * m)
                let md = Double(m)
                var aa = md * (bv - md) * xv / ((qam + m2) * (av + m2))
                d = 1.0 + aa * d; if abs(d) < fpMin { d = fpMin }
                c = 1.0 + aa / c; if abs(c) < fpMin { c = fpMin }
                d = 1.0 / d; h *= d * c
                aa = -(av + md) * (qab + md) * xv / ((av + m2) * (qap + m2))
                d = 1.0 + aa * d; if abs(d) < fpMin { d = fpMin }
                c = 1.0 + aa / c; if abs(c) < fpMin { c = fpMin }
                d = 1.0 / d
                let del = d * c
                h *= del
                if abs(del - 1.0) < eps { break }
            }
            return h
        }
        return x < (a + 1.0) / (a + b + 2.0) ? bt * cf(x, a, b) / a : 1.0 - bt * cf(1.0 - x, b, a) / b
    }

    public static func chiSquareUpperTailP(chi2: Double, df: Double) -> Double {
        guard chi2.isFinite, df.isFinite, df > 0, chi2 >= 0 else { return 1.0 }
        if chi2 == 0 { return 1.0 }
        let a = df / 2.0, x = chi2 / 2.0, gln = logGamma(a)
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
            let an = -Double(i) * (Double(i) - a)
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

    public static func runStatCheck(on text: String) -> [StatCheckFinding] {
        let pattern = #"(?<![A-Za-z0-9])(chi2|Chi2|X2|[tTF]|[r]|[zZ])\s*(?:\(\s*([0-9]+(?:\.[0-9]+)?)(?:\s*,\s*(?:[Nn]\s*=\s*[0-9]+|([0-9]+(?:\.[0-9]+)?)))?\s*\))?\s*=\s*([+-]?[0-9]+(?:\.[0-9]+)?)\s*[,;]\s*[pP]\s*(<=|>=|=|<|>)\s*(0?\.[0-9]+|[01](?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)"#
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return [] }
        var findings: [StatCheckFinding] = []
        let lines = text.components(separatedBy: .newlines)

        for (idx, rawLine) in lines.enumerated() {
            let norm = rawLine
                .replacingOccurrences(of: "χ²", with: "chi2")
                .replacingOccurrences(of: "χ2", with: "chi2")
                .replacingOccurrences(of: "\\chi^2", with: "chi2")
                .replacingOccurrences(of: "\\chi^{2}", with: "chi2")
                .replacingOccurrences(of: "−", with: "-")
                .replacingOccurrences(of: "$", with: " ")
            let ns = norm as NSString
            let matches = regex.matches(in: norm, range: NSRange(location: 0, length: ns.length))
            for m in matches {
                let sym = ns.substring(with: m.range(at: 1))
                let df1 = m.range(at: 2).location != NSNotFound ? Double(ns.substring(with: m.range(at: 2))) : nil
                let df2 = m.range(at: 3).location != NSNotFound ? Double(ns.substring(with: m.range(at: 3))) : nil
                guard let stat = Double(ns.substring(with: m.range(at: 4))) else { continue }
                let comp = ns.substring(with: m.range(at: 5))
                let pTok = ns.substring(with: m.range(at: 6))
                guard let repP = Double(pTok), repP >= 0, repP <= 1 else { continue }

                let computedP: Double
                let kind: String
                switch sym {
                case "t", "T":
                    guard let df = df1, df > 0 else { continue }
                    kind = "t"
                    computedP = min(1.0, max(0.0, regularizedBeta(df / (df + stat * stat), df / 2.0, 0.5)))
                case "F":
                    guard let d1 = df1, let d2 = df2, d1 > 0, d2 > 0, stat >= 0 else { continue }
                    kind = "F"
                    computedP = stat == 0 ? 1.0 : min(1.0, max(0.0, regularizedBeta(d2 / (d2 + d1 * stat), d2 / 2.0, d1 / 2.0)))
                case "r":
                    guard let df = df1, df > 0, abs(stat) <= 1.0 else { continue }
                    kind = "r"
                    let denom = 1.0 - stat * stat
                    if abs(denom) < 1e-15 {
                        computedP = 0.0
                    } else {
                        let tVal = abs(stat) * sqrt(df / denom)
                        computedP = min(1.0, max(0.0, regularizedBeta(df / (df + tVal * tVal), df / 2.0, 0.5)))
                    }
                case "z", "Z":
                    kind = "z"
                    computedP = min(1.0, max(0.0, erfc(abs(stat) / sqrt(2.0))))
                default:
                    guard let df = df1, df > 0, stat >= 0 else { continue }
                    kind = "chi2"
                    computedP = chiSquareUpperTailP(chi2: stat, df: df)
                }

                let decimals = pTok.split(separator: ".").count > 1 ? min(6, max(1, pTok.split(separator: ".")[1].count)) : 2
                let tol = 0.5 * pow(10.0, Double(-decimals)) + 1e-6
                let isConsistent: Bool
                if comp == "=" {
                    isConsistent = abs(computedP - repP) <= tol
                } else if comp == "<" || comp == "<=" {
                    isConsistent = computedP <= repP + tol
                } else {
                    isConsistent = computedP >= repP - tol
                }

                let status: StatCheckStatus
                if isConsistent {
                    status = .consistent
                } else {
                    let repSig = comp == "=" ? repP < 0.05 : (comp == "<" || comp == "<=" ? repP <= 0.05 : false)
                    let compSig = computedP < 0.05
                    status = (repSig != compSig) ? .decisionError : .inconsistency
                }

                findings.append(StatCheckFinding(
                    line: idx + 1,
                    rawExcerpt: ns.substring(with: m.range),
                    testKind: kind,
                    reportedP: repP,
                    computedP: computedP,
                    status: status
                ))
            }
        }
        return findings
    }

    // MARK: - Double-Blind Peer-Review Anonymization Auditor

    public struct BlindLeakFinding: Sendable, Equatable {
        public let line: Int
        public let category: String
        public let matched: String
    }

    public static func auditDoubleBlind(text: String, customDenyTerms: [String] = []) -> [BlindLeakFinding] {
        var leaks: [BlindLeakFinding] = []
        let selfPhrases = [
            "in our previous work", "our previous paper", "our earlier work",
            "we previously showed", "we previously introduced", "our laboratory",
            "our lab ", "our institution", "funded by", "supported by grant", "grant no.", "grant #"
        ]
        let ackMarkers = ["\\section*{acknowledg", "\\section{acknowledg", "\\begin{acks}", "\\thanks{", "## acknowledg"]
        let nonAnonHosts = ["github.com/", "gitlab.com/", "bitbucket.org/", "huggingface.co/"]
        let emailRegex = try? NSRegularExpression(pattern: #"\b[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"#)
        let orcidRegex = try? NSRegularExpression(pattern: #"\b\d{4}-\d{4}-\d{4}-\d{3}[\dX]\b"#)
        let denyLower = customDenyTerms.map { $0.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }.filter { $0.count >= 2 }

        for (idx, rawLine) in text.components(separatedBy: .newlines).enumerated() {
            let trimmed = rawLine.trimmingCharacters(in: .whitespaces)
            if trimmed.isEmpty || trimmed.hasPrefix("%") { continue }
            let lower = rawLine.lowercased()
            let line = idx + 1

            for phrase in selfPhrases where lower.contains(phrase) {
                leaks.append(BlindLeakFinding(line: line, category: "Self-Identifying Phrase", matched: phrase))
                break
            }
            for marker in ackMarkers where lower.contains(marker) {
                leaks.append(BlindLeakFinding(line: line, category: "Acknowledgments / Funding", matched: marker))
                break
            }
            if !lower.contains("anonymous.4open.science") {
                for host in nonAnonHosts where lower.contains(host) {
                    leaks.append(BlindLeakFinding(line: line, category: "Non-Anonymous Repository URL", matched: host))
                    break
                }
            }
            let ns = rawLine as NSString
            let fullRange = NSRange(location: 0, length: ns.length)
            if let hit = emailRegex?.firstMatch(in: rawLine, range: fullRange) {
                leaks.append(BlindLeakFinding(line: line, category: "Author Email Address", matched: ns.substring(with: hit.range)))
            }
            if let hit = orcidRegex?.firstMatch(in: rawLine, range: fullRange) {
                leaks.append(BlindLeakFinding(line: line, category: "Author ORCID", matched: ns.substring(with: hit.range)))
            }
            for deny in denyLower where lower.contains(deny) {
                leaks.append(BlindLeakFinding(line: line, category: "Denied Author / Institution", matched: deny))
            }
        }
        return leaks
    }
}
