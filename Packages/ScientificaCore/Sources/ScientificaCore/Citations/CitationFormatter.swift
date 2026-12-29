// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

public enum CitationStyle: String, Codable, CaseIterable, Identifiable, Sendable {
    case apa7 = "APA 7th Edition"
    case ieee = "IEEE"
    case nature = "Nature"
    case chicagoAuthorDate = "Chicago (Author-Date)"
    case chicagoNotes = "Chicago (Notes & Bibliography)"
    case mla9 = "MLA 9th Edition"
    case vancouver = "Vancouver"
    case harvard = "Harvard"

    public var id: String { rawValue }

    public var isNumericStyle: Bool {
        self == .ieee || self == .nature || self == .vancouver
    }
}

public enum CitationOutputFormat: String, Codable, CaseIterable, Identifiable, Sendable {
    case plainText = "Plain Text"
    case html = "Rich HTML"
    case rtf = "RTF (Word / Pages)"
    case bibTeX = "BibTeX"
    case ris = "RIS"
    case cslJSON = "CSL-JSON"

    public var id: String { rawValue }

    public var fileExtension: String {
        switch self {
        case .plainText: return "txt"
        case .html: return "html"
        case .rtf: return "rtf"
        case .bibTeX: return "bib"
        case .ris: return "ris"
        case .cslJSON: return "json"
        }
    }
}

public struct FormattedCitationOutput: Sendable {
    public var plainText: String
    public var html: String
    public var rtf: String

    public init(plainText: String, html: String, rtf: String) {
        self.plainText = plainText
        self.html = html
        self.rtf = rtf
    }
}

/// Clean-room scholarly citation and bibliography formatter supporting 8 major styles
/// and Plain Text, Rich HTML, and RTF outputs.
public enum CitationFormatter {
    public static func inlineCitation(
        for pub: Publication,
        style: CitationStyle,
        numericIndex: Int = 1,
        locator: String? = nil
    ) -> String {
        let locSuffix = locator.flatMap { $0.isEmpty ? nil : ", \($0)" } ?? ""
        switch style {
        case .ieee:
            return locator.flatMap { $0.isEmpty ? nil : "[\(numericIndex), \($0)]" } ?? "[\(numericIndex)]"
        case .nature:
            return "\(numericIndex)"
        case .vancouver:
            return "(\(numericIndex))"
        case .apa7, .harvard:
            let auth = inlineAuthor(pub, ampersand: style == .apa7)
            let yr = pub.year.map(String.init) ?? "n.d."
            return "(\(auth), \(yr)\(locSuffix))"
        case .chicagoAuthorDate:
            let auth = inlineAuthor(pub, ampersand: false)
            let yr = pub.year.map(String.init) ?? "n.d."
            return "(\(auth) \(yr)\(locSuffix))"
        case .mla9:
            let auth = inlineAuthor(pub, ampersand: false)
            if let locator, !locator.isEmpty {
                return "(\(auth) \(locator))"
            }
            return "(\(auth))"
        case .chicagoNotes:
            return bibliographyEntry(for: pub, style: .chicagoNotes, index: numericIndex).plainText
        }
    }

    public static func bibliography(
        for publications: [Publication],
        style: CitationStyle
    ) -> FormattedCitationOutput {
        let ordered: [Publication] = style.isNumericStyle ? publications : publications.sorted { lhs, rhs in
            let lKey = (lhs.creators.first?.lastName ?? lhs.title).lowercased()
            let rKey = (rhs.creators.first?.lastName ?? rhs.title).lowercased()
            if lKey != rKey { return lKey < rKey }
            return (lhs.year ?? 0) < (rhs.year ?? 0)
        }
        var plainLines: [String] = []
        var htmlLines: [String] = []
        var rtfLines: [String] = []
        for (idx, pub) in ordered.enumerated() {
            let entry = bibliographyEntry(for: pub, style: style, index: idx + 1)
            plainLines.append(entry.plainText)
            htmlLines.append("  <p class=\"csl-entry\" style=\"margin:0 0 0.65em 0;padding-left:2em;text-indent:-2em;\">\(entry.html)</p>")
            rtfLines.append(entry.rtf)
        }
        let plain = plainLines.joined(separator: "\n\n")
        let html = """
        <!DOCTYPE html>
        <html lang="en">
        <head><meta charset="utf-8"><title>Bibliography</title></head>
        <body style="font-family:-apple-system,Georgia,serif;font-size:11pt;line-height:1.5;">
        \(htmlLines.joined(separator: "\n"))
        </body>
        </html>
        """
        let rtf = """
        {\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Times New Roman;}}\\f0\\fs24
        \(rtfLines.joined(separator: "\\par\\par\n"))
        }
        """
        return FormattedCitationOutput(plainText: plain, html: html, rtf: rtf)
    }

    public static func bibliographyEntry(
        for pub: Publication,
        style: CitationStyle,
        index: Int = 1
    ) -> FormattedCitationOutput {
        let yr = pub.year.map(String.init) ?? "n.d."
        let doiURL = pub.doi.map { "https://doi.org/\($0)" }
        let venue = pub.venue.trimmingCharacters(in: .whitespacesAndNewlines)
        let vol = pub.volume.trimmingCharacters(in: .whitespacesAndNewlines)
        let iss = pub.issue.trimmingCharacters(in: .whitespacesAndNewlines)
        let pgs = pub.pages.trimmingCharacters(in: .whitespacesAndNewlines)

        switch style {
        case .apa7:
            let authors = formatAuthorsAPA(pub.creators)
            var plain = "\(authors) (\(yr)). \(pub.title)."
            var html = "\(escHTML(authors)) (\(yr)). \(escHTML(pub.title))."
            var rtf = "\(escRTF(authors)) (\(yr)). \(escRTF(pub.title))."
            if !venue.isEmpty {
                plain += " \(venue)"
                html += " <i>\(escHTML(venue))</i>"
                rtf += " {\\i \(escRTF(venue))}"
                if !vol.isEmpty {
                    plain += ", \(vol)"
                    html += ", <i>\(escHTML(vol))</i>"
                    rtf += ", {\\i \(escRTF(vol))}"
                    if !iss.isEmpty {
                        plain += "(\(iss))"
                        html += "(\(escHTML(iss)))"
                        rtf += "(\(escRTF(iss)))"
                    }
                }
                if !pgs.isEmpty {
                    plain += ", \(pgs)"
                    html += ", \(escHTML(pgs))"
                    rtf += ", \(escRTF(pgs))"
                }
                plain += "."
                html += "."
                rtf += "."
            }
            if let doiURL {
                plain += " \(doiURL)"
                html += " <a href=\"\(escHTML(doiURL))\">\(escHTML(doiURL))</a>"
                rtf += " \(escRTF(doiURL))"
            }
            return FormattedCitationOutput(plainText: plain, html: html, rtf: rtf)

        case .ieee:
            let authors = formatAuthorsIEEE(pub.creators)
            var plain = "[\(index)] \(authors), \"\(pub.title),\""
            var html = "[\(index)] \(escHTML(authors)), &ldquo;\(escHTML(pub.title)),&rdquo;"
            var rtf = "[\(index)] \(escRTF(authors)), \"\(escRTF(pub.title)),\""
            if !venue.isEmpty {
                plain += " \(venue)"
                html += " <i>\(escHTML(venue))</i>"
                rtf += " {\\i \(escRTF(venue))}"
            }
            if !vol.isEmpty {
                plain += ", vol. \(vol)"
                html += ", vol. \(escHTML(vol))"
                rtf += ", vol. \(escRTF(vol))"
            }
            if !iss.isEmpty {
                plain += ", no. \(iss)"
                html += ", no. \(escHTML(iss))"
                rtf += ", no. \(escRTF(iss))"
            }
            if !pgs.isEmpty {
                plain += ", pp. \(pgs)"
                html += ", pp. \(escHTML(pgs))"
                rtf += ", pp. \(escRTF(pgs))"
            }
            plain += ", \(yr)."
            html += ", \(yr)."
            rtf += ", \(yr)."
            if let doi = pub.doi {
                plain += " doi: \(doi)."
                html += " doi: \(escHTML(doi))."
                rtf += " doi: \(escRTF(doi))."
            }
            return FormattedCitationOutput(plainText: plain, html: html, rtf: rtf)

        case .nature:
            let authors = formatAuthorsNature(pub.creators)
            var plain = "\(index). \(authors) \(pub.title)."
            var html = "\(index). \(escHTML(authors)) \(escHTML(pub.title))."
            var rtf = "\(index). \(escRTF(authors)) \(escRTF(pub.title))."
            if !venue.isEmpty {
                plain += " \(venue)"
                html += " <i>\(escHTML(venue))</i>"
                rtf += " {\\i \(escRTF(venue))}"
            }
            if !vol.isEmpty {
                plain += " \(vol),"
                html += " <b>\(escHTML(vol))</b>,"
                rtf += " {\\b \(escRTF(vol))},"
            }
            if !pgs.isEmpty {
                plain += " \(pgs)"
                html += " \(escHTML(pgs))"
                rtf += " \(escRTF(pgs))"
            }
            plain += " (\(yr))."
            html += " (\(yr))."
            rtf += " (\(yr))."
            if let doiURL {
                plain += " \(doiURL)"
                html += " \(escHTML(doiURL))"
                rtf += " \(escRTF(doiURL))"
            }
            return FormattedCitationOutput(plainText: plain, html: html, rtf: rtf)

        case .chicagoAuthorDate, .harvard:
            let authors = formatAuthorsChicago(pub.creators)
            var plain = "\(authors). \(yr). \"\(pub.title).\""
            var html = "\(escHTML(authors)). \(yr). &ldquo;\(escHTML(pub.title)).&rdquo;"
            var rtf = "\(escRTF(authors)). \(yr). \"\(escRTF(pub.title)).\""
            if !venue.isEmpty {
                plain += " \(venue)"
                html += " <i>\(escHTML(venue))</i>"
                rtf += " {\\i \(escRTF(venue))}"
                if !vol.isEmpty {
                    plain += " \(vol)"
                    html += " \(escHTML(vol))"
                    rtf += " \(escRTF(vol))"
                    if !iss.isEmpty {
                        plain += ", no. \(iss)"
                        html += ", no. \(escHTML(iss))"
                        rtf += ", no. \(escRTF(iss))"
                    }
                }
                if !pgs.isEmpty {
                    plain += ": \(pgs)"
                    html += ": \(escHTML(pgs))"
                    rtf += ": \(escRTF(pgs))"
                }
                plain += "."
                html += "."
                rtf += "."
            }
            if let doiURL {
                plain += " \(doiURL)."
                html += " \(escHTML(doiURL))."
                rtf += " \(escRTF(doiURL))."
            }
            return FormattedCitationOutput(plainText: plain, html: html, rtf: rtf)

        case .chicagoNotes:
            let authors = formatAuthorsChicago(pub.creators)
            var plain = "\(authors). \"\(pub.title).\""
            var html = "\(escHTML(authors)). &ldquo;\(escHTML(pub.title)).&rdquo;"
            var rtf = "\(escRTF(authors)). \"\(escRTF(pub.title)).\""
            if !venue.isEmpty {
                plain += " \(venue)"
                html += " <i>\(escHTML(venue))</i>"
                rtf += " {\\i \(escRTF(venue))}"
                if !vol.isEmpty {
                    plain += " \(vol)"
                    html += " \(escHTML(vol))"
                    rtf += " \(escRTF(vol))"
                }
                if !iss.isEmpty {
                    plain += ", no. \(iss)"
                    html += ", no. \(escHTML(iss))"
                    rtf += ", no. \(escRTF(iss))"
                }
                plain += " (\(yr))"
                html += " (\(yr))"
                rtf += " (\(yr))"
                if !pgs.isEmpty {
                    plain += ": \(pgs)"
                    html += ": \(escHTML(pgs))"
                    rtf += ": \(escRTF(pgs))"
                }
                plain += "."
                html += "."
                rtf += "."
            } else {
                plain += " (\(yr))."
                html += " (\(yr))."
                rtf += " (\(yr))."
            }
            if let doiURL {
                plain += " \(doiURL)."
                html += " \(escHTML(doiURL))."
                rtf += " \(escRTF(doiURL))."
            }
            return FormattedCitationOutput(plainText: plain, html: html, rtf: rtf)

        case .mla9:
            let authors = formatAuthorsMLA(pub.creators)
            var plain = "\(authors). \"\(pub.title).\""
            var html = "\(escHTML(authors)). &ldquo;\(escHTML(pub.title)).&rdquo;"
            var rtf = "\(escRTF(authors)). \"\(escRTF(pub.title)).\""
            if !venue.isEmpty {
                plain += " \(venue),"
                html += " <i>\(escHTML(venue))</i>,"
                rtf += " {\\i \(escRTF(venue))},"
            }
            if !vol.isEmpty {
                plain += " vol. \(vol),"
                html += " vol. \(escHTML(vol)),"
                rtf += " vol. \(escRTF(vol)),"
            }
            if !iss.isEmpty {
                plain += " no. \(iss),"
                html += " no. \(escHTML(iss)),"
                rtf += " no. \(escRTF(iss)),"
            }
            plain += " \(yr)"
            html += " \(yr)"
            rtf += " \(yr)"
            if !pgs.isEmpty {
                plain += ", pp. \(pgs)"
                html += ", pp. \(escHTML(pgs))"
                rtf += ", pp. \(escRTF(pgs))"
            }
            plain += "."
            html += "."
            rtf += "."
            return FormattedCitationOutput(plainText: plain, html: html, rtf: rtf)

        case .vancouver:
            let authors = formatAuthorsVancouver(pub.creators)
            var plain = "\(index). \(authors). \(pub.title)."
            var html = "\(index). \(escHTML(authors)). \(escHTML(pub.title))."
            var rtf = "\(index). \(escRTF(authors)). \(escRTF(pub.title))."
            if !venue.isEmpty {
                plain += " \(venue). \(yr)"
                html += " \(escHTML(venue)). \(yr)"
                rtf += " \(escRTF(venue)). \(yr)"
                if !vol.isEmpty {
                    plain += ";\(vol)"
                    html += ";\(escHTML(vol))"
                    rtf += ";\(escRTF(vol))"
                    if !iss.isEmpty {
                        plain += "(\(iss))"
                        html += "(\(escHTML(iss)))"
                        rtf += "(\(escRTF(iss)))"
                    }
                }
                if !pgs.isEmpty {
                    plain += ":\(pgs)"
                    html += ":\(escHTML(pgs))"
                    rtf += ":\(escRTF(pgs))"
                }
                plain += "."
                html += "."
                rtf += "."
            }
            if let doi = pub.doi {
                plain += " doi:\(doi)"
                html += " doi:\(escHTML(doi))"
                rtf += " doi:\(escRTF(doi))"
            }
            return FormattedCitationOutput(plainText: plain, html: html, rtf: rtf)
        }
    }

    public static func export(
        publications: [Publication],
        style: CitationStyle,
        format: CitationOutputFormat
    ) -> String {
        switch format {
        case .plainText:
            return bibliography(for: publications, style: style).plainText
        case .html:
            return bibliography(for: publications, style: style).html
        case .rtf:
            return bibliography(for: publications, style: style).rtf
        case .bibTeX:
            return BibTeXCodec.encode(publications)
        case .ris:
            return RISCodec.encode(publications)
        case .cslJSON:
            return (try? CSLJSONCodec.encode(publications)) ?? "[]"
        }
    }

    // MARK: - Author Formatting Helpers

    private static func inlineAuthor(_ pub: Publication, ampersand: Bool) -> String {
        let list = pub.creators.isEmpty ? [] : pub.creators
        guard !list.isEmpty else { return String(pub.title.prefix(24)) }
        if list.count == 1 { return list[0].lastName }
        if list.count == 2 { return "\(list[0].lastName) \(ampersand ? "&" : "and") \(list[1].lastName)" }
        return "\(list[0].lastName) et al."
    }

    private static func formatAuthorsAPA(_ creators: [Creator]) -> String {
        guard !creators.isEmpty else { return "Anonymous" }
        let formatted = creators.map { c -> String in
            if c.isInstitution || c.initials.isEmpty { return c.lastName }
            return "\(c.lastName), \(c.initials)"
        }
        if formatted.count == 1 { return formatted[0] }
        if formatted.count <= 20 {
            return formatted.dropLast().joined(separator: ", ") + ", & " + formatted.last!
        }
        return formatted.prefix(19).joined(separator: ", ") + ", ... " + formatted.last!
    }

    private static func formatAuthorsIEEE(_ creators: [Creator]) -> String {
        guard !creators.isEmpty else { return "Anonymous" }
        let formatted = creators.map { c -> String in
            if c.isInstitution || c.initials.isEmpty { return c.lastName }
            return "\(c.initials) \(c.lastName)"
        }
        if formatted.count == 1 { return formatted[0] }
        if formatted.count == 2 { return "\(formatted[0]) and \(formatted[1])" }
        if formatted.count > 6 { return "\(formatted[0]) et al." }
        return formatted.dropLast().joined(separator: ", ") + ", and " + formatted.last!
    }

    private static func formatAuthorsNature(_ creators: [Creator]) -> String {
        guard !creators.isEmpty else { return "Anonymous." }
        let formatted = creators.map { c -> String in
            if c.isInstitution || c.initials.isEmpty { return c.lastName }
            return "\(c.lastName), \(c.initials)"
        }
        if formatted.count > 5 { return "\(formatted[0]) et al." }
        if formatted.count == 1 { return formatted[0] }
        return formatted.dropLast().joined(separator: ", ") + " & " + formatted.last!
    }

    private static func formatAuthorsChicago(_ creators: [Creator]) -> String {
        guard !creators.isEmpty else { return "Anonymous" }
        if creators.count == 1 { return creators[0].familyGiven }
        let first = creators[0].familyGiven
        let rest = creators.dropFirst().map(\.fullName)
        if rest.count == 1 { return "\(first), and \(rest[0])" }
        return "\(first), \(rest.dropLast().joined(separator: ", ")), and \(rest.last!)"
    }

    private static func formatAuthorsMLA(_ creators: [Creator]) -> String {
        guard !creators.isEmpty else { return "Anonymous" }
        if creators.count == 1 { return creators[0].familyGiven }
        if creators.count == 2 { return "\(creators[0].familyGiven), and \(creators[1].fullName)" }
        return "\(creators[0].familyGiven), et al."
    }

    private static func formatAuthorsVancouver(_ creators: [Creator]) -> String {
        guard !creators.isEmpty else { return "Anonymous" }
        let formatted = creators.map { c -> String in
            let compactInitials = c.initials.replacingOccurrences(of: ".", with: "").replacingOccurrences(of: " ", with: "")
            return compactInitials.isEmpty ? c.lastName : "\(c.lastName) \(compactInitials)"
        }
        if formatted.count > 6 {
            return formatted.prefix(6).joined(separator: ", ") + ", et al"
        }
        return formatted.joined(separator: ", ")
    }

    private static func escHTML(_ s: String) -> String {
        s.replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
            .replacingOccurrences(of: "\"", with: "&quot;")
    }

    private static func escRTF(_ s: String) -> String {
        var out = ""
        for scalar in s.unicodeScalars {
            switch scalar {
            case "\\": out += "\\\\"
            case "{": out += "\\{"
            case "}": out += "\\}"
            default:
                if scalar.value > 127 {
                    let signed = Int16(bitPattern: UInt16(truncatingIfNeeded: scalar.value))
                    out += "\\u\(signed)?"
                } else {
                    out.unicodeScalars.append(scalar)
                }
            }
        }
        return out
    }
}
