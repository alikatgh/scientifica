// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Legacy Feature-Parity Engine for Apple (macOS, iOS, iPadOS):
// - PDF Identity Verification (anti-wrong-article PDF guard)
// - Publication Search Title Confidence Scoring
// - Source Provenance Links (DOI, Crossref, arXiv abstract/PDF, OA source)
// - Quoted Paper Title Extraction inside AI answers (1-click verification)
// - Multi-Source Grounded AI Context Bundle Builder ([S1], [S2], [p. N])

import Foundation

public enum PDFIdentityVerdict: String, Sendable, Equatable {
    case matched
    case mismatch
    case needsReview
}

public struct SourceProvenanceLink: Identifiable, Sendable, Equatable {
    public let id: String
    public let label: String
    public let url: URL

    public init(label: String, url: URL) {
        self.id = "\(label)::\(url.absoluteString)"
        self.label = label
        self.url = url
    }
}

public struct SourceProvenanceInfo: Sendable, Equatable {
    public let method: String
    public let origin: String
    public let links: [SourceProvenanceLink]
}

public enum LegacyParityEngine {
    public static func normalizeDOI(_ raw: String?) -> String? {
        guard var s = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty else { return nil }
        for prefix in ["https://doi.org/", "http://doi.org/", "https://dx.doi.org/", "http://dx.doi.org/", "doi:", "DOI:"] {
            if s.hasPrefix(prefix) {
                s = String(s.dropFirst(prefix.count)).trimmingCharacters(in: .whitespaces)
            }
        }
        guard let range = s.range(of: #"10\.\d{4,9}/[^\s<>"?#]+"#, options: .regularExpression) else { return nil }
        var clean = String(s[range]).trimmingCharacters(in: CharacterSet(charactersIn: ".,;"))
        while clean.hasSuffix(")"),
              clean.filter({ $0 == ")" }).count > clean.filter({ $0 == "(" }).count {
            clean.removeLast()
        }
        return clean.lowercased()
    }

    public static func verifyPDFIdentity(
        firstPagesText: String,
        expectedDOI: String?,
        expectedTitle: String
    ) -> PDFIdentityVerdict {
        let normExpected = normalizeDOI(expectedDOI)
        var foundDOIs = Set<String>()
        if let rx = try? NSRegularExpression(pattern: #"10\.\d{4,9}/[^\s<>"]+"#, options: [.caseInsensitive]) {
            let ns = firstPagesText as NSString
            for match in rx.matches(in: firstPagesText, range: NSRange(location: 0, length: ns.length)) {
                if let d = normalizeDOI(ns.substring(with: match.range)) {
                    foundDOIs.insert(d)
                }
            }
        }

        let fold: (String) -> String = { text in
            text.lowercased().unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) }.map(String.init).joined()
        }
        let foldedTitle = fold(expectedTitle)
        let titleMatch = foldedTitle.count >= 22 && fold(firstPagesText).contains(foldedTitle)
        let soleDOIMatch = normExpected.map { foundDOIs.count == 1 && foundDOIs.contains($0) } ?? false

        if titleMatch || soleDOIMatch { return .matched }
        if let exp = normExpected, foundDOIs.contains(where: { $0 != exp }) { return .mismatch }
        return .needsReview
    }

    public static func scoreTitleSimilarity(_ a: String, _ b: String) -> Double {
        let tokenize: (String) -> Set<String> = { text in
            let parts = text.lowercased().components(separatedBy: CharacterSet.alphanumerics.inverted)
            return Set(parts.filter { $0.count > 2 })
        }
        let wa = tokenize(a)
        let wb = tokenize(b)
        guard !wa.isEmpty, !wb.isEmpty else { return 0 }
        let overlap = wa.intersection(wb).count
        return Double(overlap) / Double(max(wa.count, wb.count))
    }

    public static func buildSourceProvenance(for pub: Publication, hasLocalPDF: Bool) -> SourceProvenanceInfo {
        var links: [SourceProvenanceLink] = []
        var seen = Set<String>()
        func addHTTPS(_ label: String, _ raw: String?) {
            guard let raw, let url = URL(string: raw), url.scheme?.lowercased() == "https" else { return }
            if seen.insert(url.absoluteString).inserted {
                links.append(SourceProvenanceLink(label: label, url: url))
            }
        }

        if let doi = normalizeDOI(pub.doi) {
            addHTTPS("DOI Record", "https://doi.org/\(doi)")
            addHTTPS("Crossref API", "https://api.crossref.org/works/\(doi.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? doi)")
        }
        if let arxiv = pub.arxivID?.trimmingCharacters(in: .whitespacesAndNewlines), !arxiv.isEmpty {
            let clean = arxiv.replacingOccurrences(of: "arXiv:", with: "", options: .caseInsensitive)
            addHTTPS("arXiv Abstract", "https://arxiv.org/abs/\(clean)")
            addHTTPS("arXiv PDF", "https://arxiv.org/pdf/\(clean).pdf")
        }
        if let pubURL = pub.url, !pubURL.isEmpty {
            addHTTPS("Article Page", pubURL)
        }

        let isTraced = pub.tags.contains { $0.hasPrefix("cited-by:") || $0 == "traced-reference" }
        let isZotero = pub.tags.contains { $0 == "zotero-import" || $0.hasPrefix("zotero:") }

        let method: String
        if hasLocalPDF {
            method = isTraced ? "Verified public copy stored in local Vault" : isZotero ? "Imported from Zotero SQLite library" : "Local PDF stored in Scientifica Vault"
        } else {
            method = "Bibliographic metadata record"
        }

        let origin = isTraced ? "Traced from citing paper bibliography" : (pub.doi?.isEmpty == false ? "Deposited scholarly DOI record" : "Local Scientifica library")
        return SourceProvenanceInfo(method: method, origin: origin, links: links)
    }

    public static func extractQuotedPaperTitles(from markdown: String) -> [String] {
        guard let rx = try? NSRegularExpression(pattern: #"[“"]([^”"\n]{14,160})[”"]"#) else { return [] }
        let ns = markdown as NSString
        var out: [String] = []
        var seen = Set<String>()
        for m in rx.matches(in: markdown, range: NSRange(location: 0, length: ns.length)) {
            guard m.numberOfRanges >= 2 else { continue }
            let cand = ns.substring(with: m.range(at: 1)).trimmingCharacters(in: CharacterSet(charactersIn: " .,;:"))
            let words = cand.split(whereSeparator: { $0.isWhitespace })
            guard words.count >= 3, words.count <= 24 else { continue }
            guard cand.rangeOfCharacter(from: .uppercaseLetters) != nil else { continue }
            guard cand.rangeOfCharacter(from: CharacterSet(charactersIn: "{}[]<>=")) == nil else { continue }
            let key = cand.lowercased()
            if seen.insert(key).inserted {
                out.append(cand)
            }
            if out.count >= 8 { break }
        }
        return out
    }

    public static func buildMultiSourceAIPrompt(papers: [Publication], selectedPassage: String? = nil) -> String {
        var lines: [String] = [
            "You are Scientifica, a grounded research assistant. Cite sources explicitly with [S1], [S2], or [p. N]."
        ]
        var idx = 1
        if let passage = selectedPassage?.trimmingCharacters(in: .whitespacesAndNewlines), !passage.isEmpty {
            lines.append("\n--- [S\(idx)] Selected Passage ---\n\(passage)")
            idx += 1
        }
        for p in papers {
            lines.append("\n--- [S\(idx)] \(p.citekey) (\(p.yearDisplay)) ---")
            lines.append("Title: \(p.title)")
            lines.append("Authors: \(p.allAuthorsDisplay)")
            if !p.venue.isEmpty { lines.append("Venue: \(p.venue)") }
            if let doi = p.doi, !doi.isEmpty { lines.append("DOI: \(doi)") }
            if !p.abstractText.isEmpty { lines.append("Abstract: \(p.abstractText)") }
            idx += 1
        }
        return lines.joined(separator: "\n")
    }
}
