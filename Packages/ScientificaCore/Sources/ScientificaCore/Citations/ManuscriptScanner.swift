// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

public struct ManuscriptScanResult: Sendable {
    public var resolvedDocument: String
    public var bibliography: FormattedCitationOutput
    public var citedPublications: [Publication]
    public var unresolvedTokens: [String]
    public var integrityWarnings: [String]

    public init(
        resolvedDocument: String,
        bibliography: FormattedCitationOutput,
        citedPublications: [Publication],
        unresolvedTokens: [String],
        integrityWarnings: [String] = []
    ) {
        self.resolvedDocument = resolvedDocument
        self.bibliography = bibliography
        self.citedPublications = citedPublications
        self.unresolvedTokens = unresolvedTokens
        self.integrityWarnings = integrityWarnings
    }
}

/// Scans Markdown, LaTeX, or RTF manuscripts for `[@citekey]` or `{Author, Year}` markers,
/// resolves them against the user's library, and formats in-text citations + bibliography.
public enum ManuscriptScanner {
    public static func scan(
        manuscript: String,
        library: [Publication],
        style: CitationStyle
    ) -> ManuscriptScanResult {
        var citekeyMap: [String: Publication] = [:]
        for pub in library where !pub.isDeleted {
            citekeyMap[pub.citekey.lowercased()] = pub
        }

        // Matches [@citekey], [@citekey, p. 42], or {Author, 2024}
        let pattern = #"\[@([A-Za-z0-9_\-:.]+)(?:,\s*([^\]]+))?\]|\{([A-Za-z][A-Za-z\- ]+),\s*(\d{4})\}"#
        guard let regex = try? NSRegularExpression(pattern: pattern) else {
            return ManuscriptScanResult(
                resolvedDocument: manuscript,
                bibliography: CitationFormatter.bibliography(for: [], style: style),
                citedPublications: [],
                unresolvedTokens: []
            )
        }

        let nsRange = NSRange(manuscript.startIndex..<manuscript.endIndex, in: manuscript)
        let matches = regex.matches(in: manuscript, range: nsRange)

        var citedOrder: [Publication] = []
        var indexByID: [UUID: Int] = [:]
        var unresolved: [String] = []
        var replacements: [(NSRange, String)] = []

        for match in matches {
            var matchedPub: Publication?
            var locator: String?
            var rawToken = ""
            if let r = Range(match.range, in: manuscript) {
                rawToken = String(manuscript[r])
            }

            if match.range(at: 1).location != NSNotFound, let keyRange = Range(match.range(at: 1), in: manuscript) {
                let key = String(manuscript[keyRange]).lowercased()
                matchedPub = citekeyMap[key]
                if match.range(at: 2).location != NSNotFound, let locRange = Range(match.range(at: 2), in: manuscript) {
                    locator = String(manuscript[locRange]).trimmingCharacters(in: .whitespaces)
                }
            } else if match.range(at: 3).location != NSNotFound,
                      match.range(at: 4).location != NSNotFound,
                      let authRange = Range(match.range(at: 3), in: manuscript),
                      let yrRange = Range(match.range(at: 4), in: manuscript) {
                let authorNeedle = String(manuscript[authRange]).trimmingCharacters(in: .whitespaces).lowercased()
                let yrNeedle = Int(String(manuscript[yrRange]))
                matchedPub = library.first { pub in
                    !pub.isDeleted &&
                    pub.year == yrNeedle &&
                    pub.creators.contains(where: { $0.lastName.lowercased() == authorNeedle })
                }
            }

            if let pub = matchedPub {
                let idx: Int
                if let existing = indexByID[pub.id] {
                    idx = existing
                } else {
                    idx = citedOrder.count + 1
                    indexByID[pub.id] = idx
                    citedOrder.append(pub)
                }
                let formatted = CitationFormatter.inlineCitation(for: pub, style: style, numericIndex: idx, locator: locator)
                replacements.append((match.range, formatted))
            } else {
                if !unresolved.contains(rawToken) {
                    unresolved.append(rawToken)
                }
            }
        }

        let mutable = NSMutableString(string: manuscript)
        for (range, replacement) in replacements.reversed() {
            mutable.replaceCharacters(in: range, with: replacement)
        }
        let bib = CitationFormatter.bibliography(for: citedOrder, style: style)
        var finalDoc = mutable as String
        if !bib.plainText.isEmpty {
            finalDoc += "\n\nReferences\n\n\(bib.plainText)\n"
        }
        let integrityWarnings: [String] = citedOrder.compactMap { pub in
            switch pub.integrityStatus {
            case .retracted:
                return "RETRACTED: '\(pub.title)' (\(pub.citekey)) is flagged as retracted\(pub.integrityNote.map { " — \($0)" } ?? "")."
            case .expressionOfConcern:
                return "CONCERN: '\(pub.title)' (\(pub.citekey)) carries an expression of concern."
            case .supersededByPublished:
                return "PREPRINT UPDATE: '\(pub.title)' (\(pub.citekey)) has a published journal version\(pub.publishedUpgradeDOI.map { " (DOI: \($0))" } ?? "")."
            default:
                return nil
            }
        }
        return ManuscriptScanResult(
            resolvedDocument: finalDoc,
            bibliography: bib,
            citedPublications: citedOrder,
            unresolvedTokens: unresolved,
            integrityWarnings: integrityWarnings
        )
    }
}
