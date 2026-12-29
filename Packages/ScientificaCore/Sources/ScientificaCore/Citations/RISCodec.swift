// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

/// Clean-room RIS (Research Information Systems) parser and serializer.
public enum RISCodec {
    public static func encode(_ publications: [Publication]) -> String {
        publications.map(encodeSingle).joined(separator: "\n\n")
    }

    public static func encodeSingle(_ pub: Publication) -> String {
        var lines: [String] = []
        lines.append("TY  - \(pub.type.risType)")
        lines.append("TI  - \(pub.title)")
        for creator in pub.creators {
            lines.append("AU  - \(creator.familyGiven)")
        }
        if let year = pub.year { lines.append("PY  - \(year)") }
        if !pub.venue.isEmpty { lines.append("JO  - \(pub.venue)") }
        if !pub.volume.isEmpty { lines.append("VL  - \(pub.volume)") }
        if !pub.issue.isEmpty { lines.append("IS  - \(pub.issue)") }
        if !pub.pages.isEmpty {
            let parts = pub.pages.components(separatedBy: CharacterSet(charactersIn: "-–"))
            if parts.count >= 2 {
                lines.append("SP  - \(parts[0].trimmingCharacters(in: .whitespaces))")
                lines.append("EP  - \(parts[1].trimmingCharacters(in: .whitespaces))")
            } else {
                lines.append("SP  - \(pub.pages)")
            }
        }
        if !pub.publisher.isEmpty { lines.append("PB  - \(pub.publisher)") }
        if let doi = pub.doi, !doi.isEmpty { lines.append("DO  - \(doi)") }
        if let url = pub.url, !url.isEmpty { lines.append("UR  - \(url)") }
        if !pub.abstractText.isEmpty { lines.append("AB  - \(pub.abstractText.replacingOccurrences(of: "\n", with: " "))") }
        for tag in pub.tags { lines.append("KW  - \(tag)") }
        lines.append("ER  - ")
        return lines.joined(separator: "\n")
    }

    public static func decode(_ source: String) -> [Publication] {
        var results: [Publication] = []
        var type: PublicationType = .journalArticle
        var title = ""
        var creators: [Creator] = []
        var year: Int?
        var venue = ""
        var volume = ""
        var issue = ""
        var sp = ""
        var ep = ""
        var publisher = ""
        var doi: String?
        var url: String?
        var abstractText = ""
        var tags: [String] = []
        var inRecord = false

        func flush() {
            guard inRecord, !title.isEmpty else { return }
            let pages = ep.isEmpty ? sp : "\(sp)-\(ep)"
            results.append(Publication(
                type: type,
                title: title,
                creators: creators,
                year: year,
                venue: venue,
                volume: volume,
                issue: issue,
                pages: pages,
                publisher: publisher,
                doi: doi.flatMap(IdentifierNormalizer.normalizeDOI) ?? doi,
                url: url,
                abstractText: abstractText,
                tags: tags
            ))
            type = .journalArticle
            title = ""
            creators = []
            year = nil
            venue = ""
            volume = ""
            issue = ""
            sp = ""
            ep = ""
            publisher = ""
            doi = nil
            url = nil
            abstractText = ""
            tags = []
            inRecord = false
        }

        for rawLine in source.components(separatedBy: .newlines) {
            let line = rawLine.trimmingCharacters(in: .whitespaces)
            guard line.count >= 5, line.dropFirst(2).hasPrefix("  -") || line.dropFirst(2).hasPrefix(" -") else {
                continue
            }
            let tag = String(line.prefix(2)).uppercased()
            let val = line.components(separatedBy: "-").dropFirst().joined(separator: "-").trimmingCharacters(in: .whitespaces)
            switch tag {
            case "TY":
                inRecord = true
                switch val.uppercased() {
                case "JOUR", "EJOUR": type = .journalArticle
                case "CONF", "CPAPER": type = .conferencePaper
                case "BOOK": type = .book
                case "CHAP": type = .bookChapter
                case "THES": type = .thesis
                case "RPRT": type = .report
                case "DATA": type = .dataset
                case "PAT": type = .patent
                case "COMP": type = .software
                case "ELEC": type = .webpage
                case "UNPB": type = .preprint
                default: type = .journalArticle
                }
            case "TI", "T1":
                if title.isEmpty { title = val }
            case "AU", "A1":
                if !val.isEmpty { creators.append(Creator.parse(val)) }
            case "PY", "Y1":
                if year == nil { year = Int(val.prefix(4)) }
            case "JO", "JF", "T2":
                if venue.isEmpty { venue = val }
            case "VL": volume = val
            case "IS": issue = val
            case "SP": sp = val
            case "EP": ep = val
            case "PB": publisher = val
            case "DO": doi = val
            case "UR": url = val
            case "AB", "N2": abstractText = abstractText.isEmpty ? val : "\(abstractText)\n\(val)"
            case "KW": if !val.isEmpty { tags.append(val) }
            case "ER": flush()
            default: break
            }
        }
        flush()
        return results
    }
}
