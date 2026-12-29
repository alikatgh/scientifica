// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

/// Clean-room BibTeX parser and serializer with nested brace handling and unknown field preservation.
public enum BibTeXCodec {
    public static func encode(_ publications: [Publication]) -> String {
        publications.map(encodeSingle).joined(separator: "\n\n")
    }

    public static func encodeSingle(_ pub: Publication) -> String {
        var lines: [String] = []
        let key = pub.citekey.isEmpty ? Publication.generateCitekey(creators: pub.creators, year: pub.year, title: pub.title) : pub.citekey
        lines.append("@\(pub.type.bibTeXType){\(key),")
        lines.append("  title = {\(escape(pub.title))},")
        if !pub.creators.isEmpty {
            let authorStr = pub.creators.map(\.familyGiven).joined(separator: " and ")
            lines.append("  author = {\(escape(authorStr))},")
        }
        if let year = pub.year {
            lines.append("  year = {\(year)},")
        }
        if !pub.venue.isEmpty {
            let field = pub.type == .conferencePaper || pub.type == .bookChapter ? "booktitle" : "journal"
            lines.append("  \(field) = {\(escape(pub.venue))},")
        }
        if !pub.volume.isEmpty { lines.append("  volume = {\(escape(pub.volume))},") }
        if !pub.issue.isEmpty { lines.append("  number = {\(escape(pub.issue))},") }
        if !pub.pages.isEmpty { lines.append("  pages = {\(escape(pub.pages))},") }
        if !pub.publisher.isEmpty { lines.append("  publisher = {\(escape(pub.publisher))},") }
        if let doi = pub.doi, !doi.isEmpty { lines.append("  doi = {\(doi)},") }
        if let arxiv = pub.arxivID, !arxiv.isEmpty {
            lines.append("  eprint = {\(arxiv)},")
            lines.append("  archivePrefix = {arXiv},")
        }
        if let isbn = pub.isbn, !isbn.isEmpty { lines.append("  isbn = {\(isbn)},") }
        if let issn = pub.issn, !issn.isEmpty { lines.append("  issn = {\(issn)},") }
        if let url = pub.url, !url.isEmpty { lines.append("  url = {\(url)},") }
        if !pub.abstractText.isEmpty { lines.append("  abstract = {\(escape(pub.abstractText))},") }
        if !pub.tags.isEmpty { lines.append("  keywords = {\(escape(pub.tags.joined(separator: ", ")))},") }
        for (k, v) in pub.customFields.sorted(by: { $0.key < $1.key }) where !v.isEmpty {
            lines.append("  \(k) = {\(escape(v))},")
        }
        lines.append("}")
        return lines.joined(separator: "\n")
    }

    public static func decode(_ source: String) -> [Publication] {
        var publications: [Publication] = []
        let chars = Array(source)
        var i = 0

        while i < chars.count {
            guard chars[i] == "@" else { i += 1; continue }
            i += 1
            let typeStart = i
            while i < chars.count && (chars[i].isLetter || chars[i].isNumber) { i += 1 }
            let entryType = String(chars[typeStart..<i]).lowercased()
            skipWhitespace(chars, &i)
            guard i < chars.count && (chars[i] == "{" || chars[i] == "(") else { continue }
            let closeChar: Character = chars[i] == "{" ? "}" : ")"
            i += 1

            if entryType == "comment" || entryType == "preamble" || entryType == "string" {
                skipBalanced(chars, &i, open: closeChar == "}" ? "{" : "(", close: closeChar)
                continue
            }

            skipWhitespace(chars, &i)
            let keyStart = i
            while i < chars.count && chars[i] != "," && chars[i] != closeChar { i += 1 }
            let citekey = String(chars[keyStart..<i]).trimmingCharacters(in: .whitespacesAndNewlines)
            if i < chars.count && chars[i] == "," { i += 1 }

            var fields: [String: String] = [:]
            while i < chars.count {
                skipWhitespace(chars, &i)
                if i >= chars.count || chars[i] == closeChar {
                    i += 1
                    break
                }
                let nameStart = i
                while i < chars.count && (chars[i].isLetter || chars[i].isNumber || chars[i] == "_" || chars[i] == "-") {
                    i += 1
                }
                let fieldName = String(chars[nameStart..<i]).lowercased()
                skipWhitespace(chars, &i)
                guard i < chars.count && chars[i] == "=" else {
                    while i < chars.count && chars[i] != "," && chars[i] != closeChar { i += 1 }
                    if i < chars.count && chars[i] == "," { i += 1 }
                    continue
                }
                i += 1
                skipWhitespace(chars, &i)
                let val = readValue(chars, &i)
                if !fieldName.isEmpty {
                    fields[fieldName] = unescape(val)
                }
                skipWhitespace(chars, &i)
                if i < chars.count && chars[i] == "," { i += 1 }
            }

            let pub = buildPublication(entryType: entryType, citekey: citekey, fields: fields)
            if !pub.title.isEmpty {
                publications.append(pub)
            }
        }
        return publications
    }

    private static func buildPublication(entryType: String, citekey: String, fields: [String: String]) -> Publication {
        let pubType: PublicationType = {
            switch entryType {
            case "article": return .journalArticle
            case "inproceedings", "conference": return .conferencePaper
            case "book": return .book
            case "incollection", "inbook": return .bookChapter
            case "phdthesis", "mastersthesis": return .thesis
            case "techreport": return .report
            default:
                if fields["archiveprefix"]?.lowercased() == "arxiv" || fields["eprint"] != nil {
                    return .preprint
                }
                return .journalArticle
            }
        }()
        let creators: [Creator] = (fields["author"] ?? fields["editor"] ?? "")
            .components(separatedBy: " and ")
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
            .map { Creator.parse($0) }

        let year = fields["year"].flatMap { Int($0.filter(\.isNumber).prefix(4)) }
        let tags = (fields["keywords"] ?? "")
            .components(separatedBy: CharacterSet(charactersIn: ",;"))
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }

        let known: Set<String> = [
            "title", "author", "editor", "year", "journal", "booktitle", "volume", "number",
            "pages", "publisher", "doi", "eprint", "archiveprefix", "isbn", "issn", "url",
            "abstract", "keywords"
        ]
        let custom = fields.filter { !known.contains($0.key) }

        return Publication(
            type: pubType,
            title: fields["title"] ?? "",
            creators: creators,
            year: year,
            venue: fields["journal"] ?? fields["booktitle"] ?? "",
            volume: fields["volume"] ?? "",
            issue: fields["number"] ?? "",
            pages: fields["pages"] ?? "",
            publisher: fields["publisher"] ?? "",
            doi: fields["doi"].flatMap(IdentifierNormalizer.normalizeDOI) ?? fields["doi"],
            arxivID: fields["eprint"].flatMap(IdentifierNormalizer.normalizeArxivID) ?? (fields["archiveprefix"]?.lowercased() == "arxiv" ? fields["eprint"] : nil),
            isbn: fields["isbn"],
            issn: fields["issn"],
            url: fields["url"],
            abstractText: fields["abstract"] ?? "",
            citekey: citekey,
            tags: tags,
            customFields: custom
        )
    }

    private static func skipWhitespace(_ chars: [Character], _ i: inout Int) {
        while i < chars.count && chars[i].isWhitespace { i += 1 }
    }

    private static func skipBalanced(_ chars: [Character], _ i: inout Int, open: Character, close: Character) {
        var depth = 1
        while i < chars.count && depth > 0 {
            if chars[i] == open { depth += 1 }
            else if chars[i] == close { depth -= 1 }
            i += 1
        }
    }

    private static func readValue(_ chars: [Character], _ i: inout Int) -> String {
        guard i < chars.count else { return "" }
        if chars[i] == "{" {
            i += 1
            let start = i
            var depth = 1
            while i < chars.count && depth > 0 {
                if chars[i] == "{" { depth += 1 }
                else if chars[i] == "}" { depth -= 1 }
                if depth > 0 { i += 1 }
            }
            let result = String(chars[start..<i])
            if i < chars.count { i += 1 }
            return result
        } else if chars[i] == "\"" {
            i += 1
            let start = i
            var escaped = false
            while i < chars.count {
                if escaped {
                    escaped = false
                } else if chars[i] == "\\" {
                    escaped = true
                } else if chars[i] == "\"" {
                    break
                }
                i += 1
            }
            let result = String(chars[start..<i])
            if i < chars.count { i += 1 }
            return result
        } else {
            let start = i
            while i < chars.count && chars[i] != "," && chars[i] != "}" && chars[i] != ")" {
                i += 1
            }
            return String(chars[start..<i]).trimmingCharacters(in: .whitespacesAndNewlines)
        }
    }

    private static func escape(_ s: String) -> String {
        s.replacingOccurrences(of: "\n", with: " ")
    }

    private static func unescape(_ s: String) -> String {
        s.replacingOccurrences(of: "{", with: "")
            .replacingOccurrences(of: "}", with: "")
            .replacingOccurrences(of: "\\&", with: "&")
            .replacingOccurrences(of: "\\%", with: "%")
            .replacingOccurrences(of: "--", with: "–")
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
