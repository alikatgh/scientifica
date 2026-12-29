// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

// MARK: - PRISMA 2020 Systematic Review & Dual-Reviewer Screening

public enum ScreeningStage: String, Codable, CaseIterable, Identifiable, Sendable {
    case identification = "Identification"
    case titleAbstract = "Title & Abstract"
    case fullText = "Full-Text Eligibility"
    case included = "Included"
    case excluded = "Excluded"

    public var id: String { rawValue }
}

public enum ScreeningDecision: String, Codable, CaseIterable, Identifiable, Sendable {
    case undecided = "Undecided"
    case include = "Include"
    case exclude = "Exclude"
    case maybe = "Maybe"

    public var id: String { rawValue }
}

public enum ExclusionReason: String, Codable, CaseIterable, Identifiable, Sendable {
    case wrongPopulation = "Wrong Population / Cohort"
    case wrongIntervention = "Wrong Intervention / Method"
    case wrongComparator = "Wrong Comparator"
    case wrongOutcome = "Wrong Outcome Measure"
    case wrongStudyDesign = "Wrong Study Design"
    case duplicateRecord = "Duplicate Record"
    case retractedStudy = "Retracted Study"
    case fullTextUnavailable = "Full Text Unavailable"
    case nonPeerReviewed = "Non-Peer-Reviewed / Commentary"
    case other = "Other"

    public var id: String { rawValue }
}

public struct ReviewerVote: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID
    public var reviewerName: String
    public var decision: ScreeningDecision
    public var exclusionReason: ExclusionReason?
    public var rationale: String
    public var votedAt: Date

    public init(
        id: UUID = UUID(),
        reviewerName: String,
        decision: ScreeningDecision,
        exclusionReason: ExclusionReason? = nil,
        rationale: String = "",
        votedAt: Date = Date()
    ) {
        self.id = id
        self.reviewerName = reviewerName
        self.decision = decision
        self.exclusionReason = exclusionReason
        self.rationale = rationale
        self.votedAt = votedAt
    }
}

public struct ScreeningRecord: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID { publicationID }
    public var publicationID: UUID
    public var stage: ScreeningStage
    public var finalDecision: ScreeningDecision
    public var finalExclusionReason: ExclusionReason?
    public var votes: [ReviewerVote]
    public var updatedAt: Date

    public init(
        publicationID: UUID,
        stage: ScreeningStage = .titleAbstract,
        finalDecision: ScreeningDecision = .undecided,
        finalExclusionReason: ExclusionReason? = nil,
        votes: [ReviewerVote] = [],
        updatedAt: Date = Date()
    ) {
        self.publicationID = publicationID
        self.stage = stage
        self.finalDecision = finalDecision
        self.finalExclusionReason = finalExclusionReason
        self.votes = votes
        self.updatedAt = updatedAt
    }

    public var hasReviewerConflict: Bool {
        let substantive = Set(votes.map(\.decision).filter { $0 == .include || $0 == .exclude })
        return substantive.count > 1 && finalDecision == .undecided
    }
}

public struct PrismaFlowCounts: Sendable, Equatable {
    public var identified: Int
    public var duplicatesRemoved: Int
    public var screened: Int
    public var excludedAtScreening: Int
    public var fullTextAssessed: Int
    public var excludedAtFullText: Int
    public var included: Int
    public var conflictCount: Int
    public var exclusionBreakdown: [ExclusionReason: Int]

    public init(
        identified: Int = 0,
        duplicatesRemoved: Int = 0,
        screened: Int = 0,
        excludedAtScreening: Int = 0,
        fullTextAssessed: Int = 0,
        excludedAtFullText: Int = 0,
        included: Int = 0,
        conflictCount: Int = 0,
        exclusionBreakdown: [ExclusionReason: Int] = [:]
    ) {
        self.identified = identified
        self.duplicatesRemoved = duplicatesRemoved
        self.screened = screened
        self.excludedAtScreening = excludedAtScreening
        self.fullTextAssessed = fullTextAssessed
        self.excludedAtFullText = excludedAtFullText
        self.included = included
        self.conflictCount = conflictCount
        self.exclusionBreakdown = exclusionBreakdown
    }
}

public struct InterRaterReliability: Sendable, Equatable {
    public var pairedItems: Int
    public var observedAgreement: Double
    public var expectedAgreement: Double
    public var cohensKappa: Double
    public var interpretation: String

    public init(
        pairedItems: Int,
        observedAgreement: Double,
        expectedAgreement: Double,
        cohensKappa: Double,
        interpretation: String
    ) {
        self.pairedItems = pairedItems
        self.observedAgreement = observedAgreement
        self.expectedAgreement = expectedAgreement
        self.cohensKappa = cohensKappa
        self.interpretation = interpretation
    }
}

public enum PrismaEngine {
    public static func computeFlowCounts(
        totalPublications: Int,
        duplicateGroupExcess: Int,
        records: [ScreeningRecord]
    ) -> PrismaFlowCounts {
        var excludedScreening = 0
        var fullTextAssessed = 0
        var excludedFullText = 0
        var included = 0
        var conflicts = 0
        var breakdown: [ExclusionReason: Int] = [:]

        for r in records {
            if r.hasReviewerConflict { conflicts += 1 }
            switch r.stage {
            case .included:
                fullTextAssessed += 1
                included += 1
            case .fullText:
                fullTextAssessed += 1
                if r.finalDecision == .exclude {
                    excludedFullText += 1
                    breakdown[r.finalExclusionReason ?? .other, default: 0] += 1
                }
            case .excluded:
                if r.finalExclusionReason == .duplicateRecord {
                    // Counted in deduplication
                } else {
                    excludedScreening += 1
                    breakdown[r.finalExclusionReason ?? .other, default: 0] += 1
                }
            case .titleAbstract, .identification:
                if r.finalDecision == .exclude {
                    excludedScreening += 1
                    breakdown[r.finalExclusionReason ?? .other, default: 0] += 1
                }
            }
        }
        let screened = max(0, totalPublications - duplicateGroupExcess)
        return PrismaFlowCounts(
            identified: totalPublications,
            duplicatesRemoved: duplicateGroupExcess,
            screened: screened,
            excludedAtScreening: excludedScreening,
            fullTextAssessed: fullTextAssessed,
            excludedAtFullText: excludedFullText,
            included: included,
            conflictCount: conflicts,
            exclusionBreakdown: breakdown
        )
    }

    /// Computes exact Cohen's kappa (κ) between two independent reviewers for binary Include/Exclude votes.
    public static func cohensKappa(
        records: [ScreeningRecord],
        reviewerA: String,
        reviewerB: String
    ) -> InterRaterReliability? {
        var aIncBInc = 0
        var aIncBExc = 0
        var aExcBInc = 0
        var aExcBExc = 0

        for r in records {
            guard let va = r.votes.last(where: { $0.reviewerName == reviewerA }),
                  let vb = r.votes.last(where: { $0.reviewerName == reviewerB }),
                  (va.decision == .include || va.decision == .exclude),
                  (vb.decision == .include || vb.decision == .exclude) else {
                continue
            }
            switch (va.decision, vb.decision) {
            case (.include, .include): aIncBInc += 1
            case (.include, .exclude): aIncBExc += 1
            case (.exclude, .include): aExcBInc += 1
            case (.exclude, .exclude): aExcBExc += 1
            default: break
            }
        }

        let n = aIncBInc + aIncBExc + aExcBInc + aExcBExc
        guard n > 0 else { return nil }
        let nD = Double(n)
        let po = Double(aIncBInc + aExcBExc) / nD
        let pAInc = Double(aIncBInc + aIncBExc) / nD
        let pBInc = Double(aIncBInc + aExcBInc) / nD
        let pAExc = 1.0 - pAInc
        let pBExc = 1.0 - pBInc
        let pe = (pAInc * pBInc) + (pAExc * pBExc)
        let kappa: Double = abs(1.0 - pe) < 1e-12 ? 1.0 : (po - pe) / (1.0 - pe)

        // Landis & Koch (1977) standard benchmarks
        let interp: String = {
            switch kappa {
            case ..<0.0: return "Poor (< 0.00)"
            case 0.0..<0.20: return "Slight (0.00–0.20)"
            case 0.20..<0.40: return "Fair (0.21–0.40)"
            case 0.40..<0.60: return "Moderate (0.41–0.60)"
            case 0.60..<0.80: return "Substantial (0.61–0.80)"
            default: return "Almost Perfect (0.81–1.00)"
            }
        }()
        return InterRaterReliability(
            pairedItems: n,
            observedAgreement: po,
            expectedAgreement: pe,
            cohensKappa: kappa,
            interpretation: interp
        )
    }

    public static func exportPRISMASVG(counts: PrismaFlowCounts, title: String = "PRISMA 2020 Flow Diagram") -> String {
        let reasonsText = counts.exclusionBreakdown
            .sorted { $0.value > $1.value }
            .prefix(4)
            .map { "\($0.key.rawValue): \($0.value)" }
            .joined(separator: " · ")

        return """
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 460" font-family="-apple-system, Helvetica, sans-serif">
          <rect width="760" height="460" fill="#FAF9F6"/>
          <text x="380" y="34" text-anchor="middle" font-size="18" font-weight="700" fill="#141C1B">\(title)</text>
          <rect x="40" y="56" width="310" height="64" rx="8" fill="#FFFFFF" stroke="#0F766E" stroke-width="1.5"/>
          <text x="195" y="83" text-anchor="middle" font-size="13" font-weight="600" fill="#141C1B">Records Identified</text>
          <text x="195" y="105" text-anchor="middle" font-size="14" fill="#0F766E">n = \(counts.identified)</text>

          <rect x="410" y="56" width="310" height="64" rx="8" fill="#FFFFFF" stroke="#B45309" stroke-width="1.2"/>
          <text x="565" y="83" text-anchor="middle" font-size="13" font-weight="600" fill="#141C1B">Duplicates Removed</text>
          <text x="565" y="105" text-anchor="middle" font-size="14" fill="#B45309">n = \(counts.duplicatesRemoved)</text>

          <line x1="350" y1="88" x2="410" y2="88" stroke="#64748B" stroke-width="1.5"/>
          <line x1="195" y1="120" x2="195" y2="154" stroke="#64748B" stroke-width="1.5"/>

          <rect x="40" y="154" width="310" height="64" rx="8" fill="#FFFFFF" stroke="#0F766E" stroke-width="1.5"/>
          <text x="195" y="181" text-anchor="middle" font-size="13" font-weight="600" fill="#141C1B">Records Screened (Title &amp; Abstract)</text>
          <text x="195" y="203" text-anchor="middle" font-size="14" fill="#0F766E">n = \(counts.screened)</text>

          <rect x="410" y="154" width="310" height="64" rx="8" fill="#FFFFFF" stroke="#991B1B" stroke-width="1.2"/>
          <text x="565" y="181" text-anchor="middle" font-size="13" font-weight="600" fill="#141C1B">Excluded at Screening</text>
          <text x="565" y="203" text-anchor="middle" font-size="14" fill="#991B1B">n = \(counts.excludedAtScreening)</text>

          <line x1="350" y1="186" x2="410" y2="186" stroke="#64748B" stroke-width="1.5"/>
          <line x1="195" y1="218" x2="195" y2="252" stroke="#64748B" stroke-width="1.5"/>

          <rect x="40" y="252" width="310" height="64" rx="8" fill="#FFFFFF" stroke="#0F766E" stroke-width="1.5"/>
          <text x="195" y="279" text-anchor="middle" font-size="13" font-weight="600" fill="#141C1B">Full-Text Articles Assessed</text>
          <text x="195" y="301" text-anchor="middle" font-size="14" fill="#0F766E">n = \(counts.fullTextAssessed)</text>

          <rect x="410" y="252" width="310" height="64" rx="8" fill="#FFFFFF" stroke="#991B1B" stroke-width="1.2"/>
          <text x="565" y="279" text-anchor="middle" font-size="13" font-weight="600" fill="#141C1B">Full-Text Excluded</text>
          <text x="565" y="301" text-anchor="middle" font-size="14" fill="#991B1B">n = \(counts.excludedAtFullText)</text>

          <line x1="350" y1="284" x2="410" y2="284" stroke="#64748B" stroke-width="1.5"/>
          <line x1="195" y1="316" x2="195" y2="352" stroke="#64748B" stroke-width="1.5"/>

          <rect x="40" y="352" width="310" height="68" rx="8" fill="#0F766E"/>
          <text x="195" y="381" text-anchor="middle" font-size="14" font-weight="700" fill="#FFFFFF">Studies Included in Synthesis</text>
          <text x="195" y="404" text-anchor="middle" font-size="15" font-weight="600" fill="#E6F4F2">n = \(counts.included)</text>

          <text x="410" y="388" font-size="11" fill="#52615F">\(reasonsText.isEmpty ? "Generated by Scientifica PRISMA 2020 Studio" : reasonsText)</text>
        </svg>
        """
    }
}
