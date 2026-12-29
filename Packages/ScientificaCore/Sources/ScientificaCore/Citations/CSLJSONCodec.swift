// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

/// Clean-room CSL-JSON importer and exporter for universal academic tool interoperability.
public enum CSLJSONCodec {
    public struct CSLAuthor: Codable, Sendable {
        public var family: String?
        public var given: String?
        public var literal: String?
    }

    public struct CSLDate: Codable, Sendable {
        public var dateParts: [[Int]]?

        enum CodingKeys: String, CodingKey {
            case dateParts = "date-parts"
        }
    }

    public struct CSLItem: Codable, Sendable {
        public var id: String
        public var type: String
        public var title: String?
        public var author: [CSLAuthor]?
        public var issued: CSLDate?
        public var containerTitle: String?
        public var volume: String?
        public var issue: String?
        public var page: String?
        public var publisher: String?
        public var DOI: String?
        public var ISBN: String?
        public var ISSN: String?
        public var PMID: String?
        public var PMCID: String?
        public var URL: String?
        public var abstract: String?

        enum CodingKeys: String, CodingKey {
            case id, type, title, author, issued, volume, issue, page, publisher, DOI, ISBN, ISSN, PMID, PMCID, URL, abstract
            case containerTitle = "container-title"
        }
    }

    public static func encode(_ publications: [Publication]) throws -> String {
        let items = publications.map { pub -> CSLItem in
            let authors = pub.creators.map { c in
                c.isInstitution
                    ? CSLAuthor(family: nil, given: nil, literal: c.lastName)
                    : CSLAuthor(family: c.lastName, given: c.firstName.isEmpty ? nil : c.firstName, literal: nil)
            }
            return CSLItem(
                id: pub.citekey.isEmpty ? pub.id.uuidString : pub.citekey,
                type: pub.type.cslType,
                title: pub.title,
                author: authors.isEmpty ? nil : authors,
                issued: pub.year.map { CSLDate(dateParts: [[$0]]) },
                containerTitle: pub.venue.isEmpty ? nil : pub.venue,
                volume: pub.volume.isEmpty ? nil : pub.volume,
                issue: pub.issue.isEmpty ? nil : pub.issue,
                page: pub.pages.isEmpty ? nil : pub.pages,
                publisher: pub.publisher.isEmpty ? nil : pub.publisher,
                DOI: pub.doi,
                ISBN: pub.isbn,
                ISSN: pub.issn,
                PMID: pub.pmid,
                PMCID: pub.pmcid,
                URL: pub.url,
                abstract: pub.abstractText.isEmpty ? nil : pub.abstractText
            )
        }
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        let data = try encoder.encode(items)
        return String(data: data, encoding: .utf8) ?? "[]"
    }

    public static func decode(_ json: String) throws -> [Publication] {
        guard let data = json.data(using: .utf8) else { return [] }
        let items = try JSONDecoder().decode([CSLItem].self, from: data)
        return items.compactMap { item -> Publication? in
            guard let title = item.title, !title.isEmpty else { return nil }
            let pubType: PublicationType = {
                switch item.type {
                case "article-journal": return .journalArticle
                case "paper-conference": return .conferencePaper
                case "book": return .book
                case "chapter": return .bookChapter
                case "thesis": return .thesis
                case "report": return .report
                case "dataset": return .dataset
                case "patent": return .patent
                case "software": return .software
                case "webpage": return .webpage
                default: return .journalArticle
                }
            }()
            let creators = (item.author ?? []).map { a -> Creator in
                if let literal = a.literal, !literal.isEmpty {
                    return Creator(firstName: "", lastName: literal, isInstitution: true)
                }
                return Creator(firstName: a.given ?? "", lastName: a.family ?? "")
            }
            let year = item.issued?.dateParts?.first?.first
            return Publication(
                type: pubType,
                title: title,
                creators: creators,
                year: year,
                venue: item.containerTitle ?? "",
                volume: item.volume ?? "",
                issue: item.issue ?? "",
                pages: item.page ?? "",
                publisher: item.publisher ?? "",
                doi: item.DOI.flatMap(IdentifierNormalizer.normalizeDOI) ?? item.DOI,
                pmid: item.PMID,
                pmcid: item.PMCID,
                isbn: item.ISBN,
                issn: item.ISSN,
                url: item.URL,
                abstractText: item.abstract ?? "",
                citekey: item.id
            )
        }
    }
}
