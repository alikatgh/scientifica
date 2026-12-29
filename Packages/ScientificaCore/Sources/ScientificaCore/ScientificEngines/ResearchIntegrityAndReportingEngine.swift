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
}
