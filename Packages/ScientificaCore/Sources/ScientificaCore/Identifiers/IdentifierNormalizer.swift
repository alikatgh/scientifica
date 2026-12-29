// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

public enum ParsedIdentifier: Equatable, Hashable, Sendable {
    case doi(String)
    case arxiv(String)
    case pmid(String)
    case pmcid(String)
    case isbn(String)
}

/// Clean-room identifier parser & normalizer for scholarly DOIs, arXiv IDs, PMIDs, PMCIDs, and ISBNs.
public enum IdentifierNormalizer {
    public static func parse(_ raw: String) -> ParsedIdentifier? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }

        if let doi = normalizeDOI(trimmed) { return .doi(doi) }
        if let arxiv = normalizeArxivID(trimmed) { return .arxiv(arxiv) }
        if let pmcid = normalizePMCID(trimmed) { return .pmcid(pmcid) }
        if let pmid = normalizePMID(trimmed) { return .pmid(pmid) }
        if let isbn = normalizeISBN(trimmed) { return .isbn(isbn) }
        return nil
    }

    public static func parseMultiple(_ block: String) -> [ParsedIdentifier] {
        var seen = Set<ParsedIdentifier>()
        var results: [ParsedIdentifier] = []
        let lines = block.components(separatedBy: CharacterSet(charactersIn: "\n\r,;"))
        for line in lines {
            if let parsed = parse(line), seen.insert(parsed).inserted {
                results.append(parsed)
            }
        }
        return results
    }

    public static func normalizeDOI(_ raw: String) -> String? {
        var text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return nil }
        if let decoded = text.removingPercentEncoding {
            text = decoded
        }
        let lower = text.lowercased()
        let prefixes = [
            "https://doi.org/", "http://doi.org/",
            "https://dx.doi.org/", "http://dx.doi.org/",
            "doi.org/", "dx.doi.org/",
            "doi:", "doi "
        ]
        for prefix in prefixes {
            if lower.hasPrefix(prefix) {
                text = String(text.dropFirst(prefix.count)).trimmingCharacters(in: .whitespacesAndNewlines)
                break
            }
        }
        guard let doi = extractFirstDOI(in: text) else { return nil }
        return doi
    }

    public static func extractFirstDOI(in text: String) -> String? {
        let pattern = #"10\.\d{4,9}/[^\s\"]+"#
        guard let regex = try? NSRegularExpression(pattern: pattern, options: []) else { return nil }
        let nsRange = NSRange(text.startIndex..<text.endIndex, in: text)
        guard let match = regex.firstMatch(in: text, options: [], range: nsRange),
              let range = Range(match.range, in: text) else {
            return nil
        }
        var candidate = String(text[range])
        // Strip unbalanced trailing punctuation while preserving balanced SICI parentheses/angle brackets.
        while let last = candidate.last {
            if ".,;:!?'\"".contains(last) {
                candidate.removeLast()
            } else if last == ")" && candidate.filter({ $0 == ")" }).count > candidate.filter({ $0 == "(" }).count {
                candidate.removeLast()
            } else if last == "]" && candidate.filter({ $0 == "]" }).count > candidate.filter({ $0 == "[" }).count {
                candidate.removeLast()
            } else if last == ">" && candidate.filter({ $0 == ">" }).count > candidate.filter({ $0 == "<" }).count {
                candidate.removeLast()
            } else {
                break
            }
        }
        guard candidate.contains("/"), candidate.split(separator: "/", maxSplits: 1).count == 2,
              !candidate.split(separator: "/", maxSplits: 1)[1].isEmpty else {
            return nil
        }
        return candidate
    }

    public static func normalizeArxivID(_ raw: String) -> String? {
        var text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let lower = text.lowercased()
        for prefix in [
            "https://arxiv.org/abs/", "http://arxiv.org/abs/",
            "https://arxiv.org/pdf/", "http://arxiv.org/pdf/",
            "arxiv.org/abs/", "arxiv.org/pdf/",
            "arxiv:"
        ] {
            if lower.hasPrefix(prefix) {
                text = String(text.dropFirst(prefix.count))
                break
            }
        }
        if text.lowercased().hasSuffix(".pdf") {
            text = String(text.dropLast(4))
        }
        text = text.trimmingCharacters(in: CharacterSet(charactersIn: " /.,;"))
        let modern = #"^\d{4}\.\d{4,5}(v\d+)?$"#
        let legacy = #"^[a-z\-]+(\.[A-Z]{2})?/\d{7}(v\d+)?$"#
        if text.range(of: modern, options: .regularExpression) != nil ||
           text.range(of: legacy, options: .regularExpression) != nil {
            return text
        }
        return nil
    }

    public static func extractFirstArxivID(in text: String) -> String? {
        let pattern = #"(?:arXiv:|arxiv\.org/(?:abs|pdf)/)(\d{4}\.\d{4,5}(?:v\d+)?|[a-z\-]+(?:\.[A-Z]{2})?/\d{7}(?:v\d+)?)"#
        guard let regex = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]) else { return nil }
        let nsRange = NSRange(text.startIndex..<text.endIndex, in: text)
        guard let match = regex.firstMatch(in: text, options: [], range: nsRange),
              match.numberOfRanges > 1,
              let range = Range(match.range(at: 1), in: text) else {
            return nil
        }
        return String(text[range])
    }

    public static func normalizePMCID(_ raw: String) -> String? {
        let cleaned = raw.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        if cleaned.range(of: #"^PMC\d{4,10}$"#, options: .regularExpression) != nil {
            return cleaned
        }
        if let regex = try? NSRegularExpression(pattern: #"PMC\d{4,10}"#, options: [.caseInsensitive]) {
            let ns = NSRange(cleaned.startIndex..<cleaned.endIndex, in: cleaned)
            if let m = regex.firstMatch(in: cleaned, range: ns), let r = Range(m.range, in: cleaned) {
                return String(cleaned[r])
            }
        }
        return nil
    }

    public static func normalizePMID(_ raw: String) -> String? {
        var text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let lower = text.lowercased()
        for prefix in ["pmid:", "pmid ", "https://pubmed.ncbi.nlm.nih.gov/", "http://pubmed.ncbi.nlm.nih.gov/"] {
            if lower.hasPrefix(prefix) {
                text = String(text.dropFirst(prefix.count))
                break
            }
        }
        text = text.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
        if text.range(of: #"^\d{5,9}$"#, options: .regularExpression) != nil {
            return text
        }
        return nil
    }

    public static func normalizeISBN(_ raw: String) -> String? {
        var text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let lower = text.lowercased()
        if lower.hasPrefix("isbn:") { text = String(text.dropFirst(5)) }
        if lower.hasPrefix("isbn ") { text = String(text.dropFirst(5)) }
        let digits = text.uppercased().filter { $0.isNumber || $0 == "X" }
        if digits.count == 13 && isValidISBN13(digits) { return digits }
        if digits.count == 10 && isValidISBN10(digits) { return digits }
        return nil
    }

    private static func isValidISBN10(_ s: String) -> Bool {
        let chars = Array(s)
        guard chars.count == 10 else { return false }
        var sum = 0
        for (i, ch) in chars.enumerated() {
            let val: Int
            if i == 9 && ch == "X" { val = 10 }
            else if let d = ch.wholeNumberValue { val = d }
            else { return false }
            sum += val * (10 - i)
        }
        return sum % 11 == 0
    }

    private static func isValidISBN13(_ s: String) -> Bool {
        let chars = Array(s)
        guard chars.count == 13 else { return false }
        var sum = 0
        for (i, ch) in chars.enumerated() {
            guard let d = ch.wholeNumberValue else { return false }
            sum += d * (i % 2 == 0 ? 1 : 3)
        }
        return sum % 10 == 0
    }
}
