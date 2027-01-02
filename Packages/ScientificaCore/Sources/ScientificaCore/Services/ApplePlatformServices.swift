// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Genuine Apple Platform Integrations shared across macOS, iOS, and iPadOS:
// 1. CoreSpotlight (`CSSearchableIndex`) — system-wide ⌘Space / iOS Spotlight paper search.
// 2. Apple Continuity Handoff (`NSUserActivity`) — open a paper on Mac, continue seamlessly on iPad/iPhone.
// 3. AppIntents (Shortcuts / Siri / Spotlight Actions) — run offline scientific evaluation & statcheck natively.

import Foundation
#if canImport(CoreSpotlight)
import CoreSpotlight
#endif
#if canImport(UniformTypeIdentifiers)
import UniformTypeIdentifiers
#endif
#if canImport(AppIntents)
import AppIntents
#endif

public enum ApplePlatformServices {
    public static let spotlightDomainID = "com.aulenor.scientifica.publications"
    public static let handoffActivityType = "com.aulenor.scientifica.reading"

    /// Indexes publications into macOS/iOS Spotlight so researchers can open papers straight from ⌘Space.
    public static func indexPublicationsInSpotlight(_ publications: [Publication]) {
        #if canImport(CoreSpotlight) && canImport(UniformTypeIdentifiers)
        let items: [CSSearchableItem] = publications.prefix(500).map { pub in
            let attrs = CSSearchableItemAttributeSet(contentType: UTType.pdf)
            attrs.title = pub.title
            let authors = pub.creators.map(\.fullName).joined(separator: ", ")
            let yearStr = pub.year.map(String.init) ?? ""
            attrs.contentDescription = [authors, pub.venue, yearStr, pub.doi ?? "", pub.citekey]
                .filter { !$0.isEmpty }
                .joined(separator: " · ")
            attrs.keywords = pub.tags + [pub.citekey, pub.venue] + (pub.doi.map { [$0] } ?? [])
            attrs.identifier = pub.id.uuidString
            return CSSearchableItem(
                uniqueIdentifier: "scientifica-pub:\(pub.id.uuidString)",
                domainIdentifier: spotlightDomainID,
                attributeSet: attrs
            )
        }
        CSSearchableIndex.default().indexSearchableItems(items) { _ in }
        #endif
    }

    /// Extracts a `Publication.ID` UUID from a Spotlight (`CSSearchableItemActivityIdentifier`) or Handoff `NSUserActivity`.
    public static func extractPublicationID(from activity: NSUserActivity) -> UUID? {
        #if canImport(CoreSpotlight)
        if activity.activityType == CSSearchableItemActionType,
           let raw = activity.userInfo?[CSSearchableItemActivityIdentifier] as? String {
            let cleaned = raw.replacingOccurrences(of: "scientifica-pub:", with: "")
            return UUID(uuidString: cleaned)
        }
        #endif
        if activity.activityType == handoffActivityType,
           let raw = activity.userInfo?["publicationID"] as? String {
            return UUID(uuidString: raw)
        }
        return nil
    }

    /// Configures an `NSUserActivity` for Apple Continuity Handoff between Mac, iPad, and iPhone.
    public static func configureHandoffActivity(_ activity: NSUserActivity, for publication: Publication) {
        activity.title = publication.title
        activity.isEligibleForHandoff = true
        activity.isEligibleForSearch = true
        activity.userInfo = [
            "publicationID": publication.id.uuidString,
            "citekey": publication.citekey,
            "title": publication.title,
        ]
        if let doi = publication.doi, !doi.isEmpty, let url = URL(string: "https://doi.org/\(doi)") {
            activity.webpageURL = url
        }
    }
}

#if canImport(AppIntents)
@available(macOS 14.0, iOS 17.0, *)
public struct EvaluateScientificQueryIntent: AppIntent {
    public static var title: LocalizedStringResource = "Evaluate Scientific Query"
    public static var description = IntentDescription(
        "Runs Scientifica's 500+ offline scientific calculators (unit conversions, molar mass, DNA Tm, spectroscopy, stats) directly from Shortcuts or Siri."
    )

    @Parameter(title: "Query", description: "Example: 532nm to eV, MW CuSO4·5H2O, or DNA ATGCGTAC")
    public var query: String

    public init() {}

    public init(query: String) {
        self.query = query
    }

    public func perform() async throws -> some IntentResult & ReturnsValue<String> {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return .result(value: "Provide a scientific query such as '532nm to eV' or 'MW NaCl'.")
        }
        if let ans = OmniCommandCatalog.search(query: trimmed, publications: [], limit: 1).first {
            return .result(value: "\(ans.title): \(ans.copyValue ?? ans.subtitle) — \(ans.subtitle)")
        }
        return .result(value: "No offline evaluator matched '\(trimmed)'.")
    }
}

@available(macOS 14.0, iOS 17.0, *)
public struct AuditManuscriptStatisticsIntent: AppIntent {
    public static var title: LocalizedStringResource = "Audit Statistical Claims (statcheck)"
    public static var description = IntentDescription(
        "Checks reported t, F, r, chi-square, and z statistics in pasted manuscript text for p-value inconsistencies offline."
    )

    @Parameter(title: "Manuscript Text")
    public var text: String

    public init() {}

    public init(text: String) {
        self.text = text
    }

    public func perform() async throws -> some IntentResult & ReturnsValue<String> {
        let checks = ResearchIntegrityEngine.runStatCheck(on: text)
        if checks.isEmpty {
            return .result(value: "No APA-formatted statistical tests (t, F, r, chi2, z) detected.")
        }
        let errors = checks.filter { $0.status != .consistent }
        let summary = checks.prefix(5).map { c in
            "\(c.rawExcerpt) -> computed p=\(String(format: "%.4f", c.computedP)) [\(c.status.rawValue)]"
        }.joined(separator: "\n")
        return .result(value: "Checked \(checks.count) test(s), \(errors.count) inconsistency(s):\n\(summary)")
    }
}

@available(macOS 14.0, iOS 17.0, *)
public struct ScientificaShortcutsProvider: AppShortcutsProvider {
    public static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: EvaluateScientificQueryIntent(),
            phrases: [
                "Calculate in \(.applicationName)",
                "Run scientific calculator in \(.applicationName)"
            ],
            shortTitle: "Scientific Calculator",
            systemImageName: "function"
        )
        AppShortcut(
            intent: AuditManuscriptStatisticsIntent(),
            phrases: [
                "Audit statistics in \(.applicationName)",
                "Run statcheck in \(.applicationName)"
            ],
            shortTitle: "Audit Statistics",
            systemImageName: "checkmark.shield"
        )
    }
}
#endif
