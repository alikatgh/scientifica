// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

public enum PublicationType: String, Codable, CaseIterable, Identifiable, Sendable {
    case journalArticle
    case conferencePaper
    case preprint
    case book
    case bookChapter
    case thesis
    case report
    case dataset
    case patent
    case software
    case webpage
    case presentation

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .journalArticle: return "Journal Article"
        case .conferencePaper: return "Conference Paper"
        case .preprint: return "Preprint"
        case .book: return "Book"
        case .bookChapter: return "Book Chapter"
        case .thesis: return "Thesis"
        case .report: return "Report"
        case .dataset: return "Dataset"
        case .patent: return "Patent"
        case .software: return "Software"
        case .webpage: return "Webpage"
        case .presentation: return "Presentation"
        }
    }

    public var symbolName: String {
        switch self {
        case .journalArticle: return "doc.text"
        case .conferencePaper: return "person.2.wave.2"
        case .preprint: return "doc.badge.clock"
        case .book: return "book.closed"
        case .bookChapter: return "bookmark"
        case .thesis: return "graduationcap"
        case .report: return "chart.bar.doc.horizontal"
        case .dataset: return "tablecells"
        case .patent: return "seal"
        case .software: return "chevron.left.forwardslash.chevron.right"
        case .webpage: return "globe"
        case .presentation: return "rectangle.on.rectangle"
        }
    }

    public var bibTeXType: String {
        switch self {
        case .journalArticle: return "article"
        case .conferencePaper: return "inproceedings"
        case .preprint: return "misc"
        case .book: return "book"
        case .bookChapter: return "incollection"
        case .thesis: return "phdthesis"
        case .report: return "techreport"
        case .dataset, .software, .webpage, .presentation, .patent: return "misc"
        }
    }

    public var risType: String {
        switch self {
        case .journalArticle: return "JOUR"
        case .conferencePaper: return "CONF"
        case .preprint: return "UNPB"
        case .book: return "BOOK"
        case .bookChapter: return "CHAP"
        case .thesis: return "THES"
        case .report: return "RPRT"
        case .dataset: return "DATA"
        case .patent: return "PAT"
        case .software: return "COMP"
        case .webpage: return "ELEC"
        case .presentation: return "SLIDE"
        }
    }

    public var cslType: String {
        switch self {
        case .journalArticle: return "article-journal"
        case .conferencePaper: return "paper-conference"
        case .preprint: return "article"
        case .book: return "book"
        case .bookChapter: return "chapter"
        case .thesis: return "thesis"
        case .report: return "report"
        case .dataset: return "dataset"
        case .patent: return "patent"
        case .software: return "software"
        case .webpage: return "webpage"
        case .presentation: return "speech"
        }
    }

    /// Relevant type-specific fields used for field-loss warnings on type conversion.
    public var supportedDetailFields: Set<String> {
        switch self {
        case .journalArticle: return ["venue", "volume", "issue", "pages", "doi", "issn", "pmid", "pmcid"]
        case .conferencePaper: return ["venue", "volume", "pages", "publisher", "doi", "isbn"]
        case .preprint: return ["venue", "arxivID", "doi", "url"]
        case .book: return ["publisher", "edition", "isbn", "pages", "doi"]
        case .bookChapter: return ["venue", "publisher", "edition", "pages", "isbn", "doi"]
        case .thesis: return ["publisher", "pages", "url", "doi"]
        case .report: return ["publisher", "volume", "pages", "url", "doi"]
        case .dataset: return ["publisher", "version", "doi", "url"]
        case .patent: return ["publisher", "volume", "url"]
        case .software: return ["publisher", "version", "url", "doi"]
        case .webpage: return ["venue", "url"]
        case .presentation: return ["venue", "url"]
        }
    }
}

public enum CreatorRole: String, Codable, CaseIterable, Identifiable, Sendable {
    case author
    case editor
    case translator
    case contributor

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .author: return "Author"
        case .editor: return "Editor"
        case .translator: return "Translator"
        case .contributor: return "Contributor"
        }
    }
}

public struct Creator: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID
    public var firstName: String
    public var lastName: String
    public var isInstitution: Bool
    public var role: CreatorRole
    public var orcid: String?

    public init(
        id: UUID = UUID(),
        firstName: String = "",
        lastName: String,
        isInstitution: Bool = false,
        role: CreatorRole = .author,
        orcid: String? = nil
    ) {
        self.id = id
        self.firstName = firstName
        self.lastName = lastName
        self.isInstitution = isInstitution
        self.role = role
        self.orcid = orcid
    }

    public var fullName: String {
        if isInstitution || firstName.trimmingCharacters(in: .whitespaces).isEmpty {
            return lastName.trimmingCharacters(in: .whitespaces)
        }
        return "\(firstName.trimmingCharacters(in: .whitespaces)) \(lastName.trimmingCharacters(in: .whitespaces))"
    }

    public var familyGiven: String {
        if isInstitution || firstName.trimmingCharacters(in: .whitespaces).isEmpty {
            return lastName.trimmingCharacters(in: .whitespaces)
        }
        return "\(lastName.trimmingCharacters(in: .whitespaces)), \(firstName.trimmingCharacters(in: .whitespaces))"
    }

    public var initials: String {
        firstName
            .split(whereSeparator: { $0.isWhitespace || $0 == "-" })
            .compactMap { $0.first.map { "\($0.uppercased())." } }
            .joined(separator: " ")
    }

    /// Parses "Last, First" or "First Middle Last" into a structured Creator.
    public static func parse(_ raw: String, role: CreatorRole = .author) -> Creator {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.contains(",") {
            let parts = trimmed.split(separator: ",", maxSplits: 1).map {
                $0.trimmingCharacters(in: .whitespacesAndNewlines)
            }
            return Creator(firstName: parts.count > 1 ? parts[1] : "", lastName: parts[0], role: role)
        }
        let tokens = trimmed.split(whereSeparator: \.isWhitespace).map(String.init)
        guard tokens.count > 1 else {
            return Creator(firstName: "", lastName: trimmed, isInstitution: false, role: role)
        }
        let last = tokens.last ?? trimmed
        let first = tokens.dropLast().joined(separator: " ")
        return Creator(firstName: first, lastName: last, isInstitution: false, role: role)
    }
}

public enum ReadStatus: String, Codable, CaseIterable, Identifiable, Sendable {
    case unread
    case reading
    case read

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .unread: return "Unread"
        case .reading: return "Reading"
        case .read: return "Read"
        }
    }
}

public struct Publication: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID
    public var type: PublicationType
    public var title: String
    public var creators: [Creator]
    public var year: Int?
    public var dateString: String
    public var venue: String
    public var volume: String
    public var issue: String
    public var pages: String
    public var publisher: String
    public var edition: String
    public var version: String
    public var doi: String?
    public var arxivID: String?
    public var pmid: String?
    public var pmcid: String?
    public var isbn: String?
    public var issn: String?
    public var url: String?
    public var abstractText: String
    public var citekey: String
    public var tags: [String]
    public var collectionIDs: [UUID]
    public var relatedIDs: [UUID]
    public var citationCount: Int?
    public var readStatus: ReadStatus
    public var isFavorite: Bool
    public var inReadingQueue: Bool
    public var rating: Int
    public var integrityStatus: IntegrityStatus
    public var integrityNote: String?
    public var publishedUpgradeDOI: String?
    public var artifacts: [ReproducibilityArtifact]
    public var evidence: EvidenceMatrixRow
    public var estimatedReadingMinutes: Int?
    public var customFields: [String: String]
    public var createdAt: Date
    public var updatedAt: Date
    public var lastOpenedAt: Date?
    public var deletedAt: Date?

    public init(
        id: UUID = UUID(),
        type: PublicationType = .journalArticle,
        title: String,
        creators: [Creator] = [],
        year: Int? = nil,
        dateString: String = "",
        venue: String = "",
        volume: String = "",
        issue: String = "",
        pages: String = "",
        publisher: String = "",
        edition: String = "",
        version: String = "",
        doi: String? = nil,
        arxivID: String? = nil,
        pmid: String? = nil,
        pmcid: String? = nil,
        isbn: String? = nil,
        issn: String? = nil,
        url: String? = nil,
        abstractText: String = "",
        citekey: String = "",
        tags: [String] = [],
        collectionIDs: [UUID] = [],
        relatedIDs: [UUID] = [],
        citationCount: Int? = nil,
        readStatus: ReadStatus = .unread,
        isFavorite: Bool = false,
        inReadingQueue: Bool = false,
        rating: Int = 0,
        integrityStatus: IntegrityStatus = .unchecked,
        integrityNote: String? = nil,
        publishedUpgradeDOI: String? = nil,
        artifacts: [ReproducibilityArtifact] = [],
        evidence: EvidenceMatrixRow = EvidenceMatrixRow(),
        estimatedReadingMinutes: Int? = nil,
        customFields: [String: String] = [:],
        createdAt: Date = Date(),
        updatedAt: Date = Date(),
        lastOpenedAt: Date? = nil,
        deletedAt: Date? = nil
    ) {
        self.id = id
        self.type = type
        self.title = title
        self.creators = creators
        self.year = year
        self.dateString = dateString.isEmpty ? (year.map(String.init) ?? "") : dateString
        self.venue = venue
        self.volume = volume
        self.issue = issue
        self.pages = pages
        self.publisher = publisher
        self.edition = edition
        self.version = version
        self.doi = doi
        self.arxivID = arxivID
        self.pmid = pmid
        self.pmcid = pmcid
        self.isbn = isbn
        self.issn = issn
        self.url = url
        self.abstractText = abstractText
        self.citekey = citekey.isEmpty ? Self.generateCitekey(creators: creators, year: year, title: title) : citekey
        self.tags = tags
        self.collectionIDs = collectionIDs
        self.relatedIDs = relatedIDs
        self.citationCount = citationCount
        self.readStatus = readStatus
        self.isFavorite = isFavorite
        self.inReadingQueue = inReadingQueue
        self.rating = rating
        self.integrityStatus = integrityStatus
        self.integrityNote = integrityNote
        self.publishedUpgradeDOI = publishedUpgradeDOI
        self.artifacts = artifacts
        self.evidence = evidence
        self.estimatedReadingMinutes = estimatedReadingMinutes
        self.customFields = customFields
        self.createdAt = createdAt
        self.updatedAt = updatedAt
        self.lastOpenedAt = lastOpenedAt
        self.deletedAt = deletedAt
    }

    public var isDeleted: Bool { deletedAt != nil }

    public var primaryAuthorsDisplay: String {
        let authors = creators.filter { $0.role == .author }
        let list = authors.isEmpty ? creators : authors
        guard !list.isEmpty else { return "Unknown Author" }
        if list.count == 1 { return list[0].familyGiven }
        if list.count == 2 { return "\(list[0].lastName) & \(list[1].lastName)" }
        return "\(list[0].lastName) et al."
    }

    public var allAuthorsDisplay: String {
        creators.map(\.fullName).joined(separator: ", ")
    }

    public var yearDisplay: String {
        year.map(String.init) ?? (dateString.prefix(4).allSatisfy(\.isNumber) && dateString.count >= 4 ? String(dateString.prefix(4)) : "—")
    }

    /// Returns non-empty detail fields that would no longer be primary when switching type.
    public func fieldsLostOnTypeChange(to target: PublicationType) -> [String] {
        let allowed = target.supportedDetailFields
        var lost: [String] = []
        let checks: [(String, String?)] = [
            ("venue", venue.isEmpty ? nil : venue),
            ("volume", volume.isEmpty ? nil : volume),
            ("issue", issue.isEmpty ? nil : issue),
            ("pages", pages.isEmpty ? nil : pages),
            ("publisher", publisher.isEmpty ? nil : publisher),
            ("edition", edition.isEmpty ? nil : edition),
            ("version", version.isEmpty ? nil : version),
            ("doi", doi),
            ("arxivID", arxivID),
            ("pmid", pmid),
            ("pmcid", pmcid),
            ("isbn", isbn),
            ("issn", issn),
            ("url", url),
        ]
        for (field, value) in checks {
            if let v = value, !v.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, !allowed.contains(field) {
                lost.append(field)
            }
        }
        return lost
    }

    public static func generateCitekey(creators: [Creator], year: Int?, title: String) -> String {
        let authorToken: String = {
            guard let first = creators.first?.lastName, !first.isEmpty else { return "ref" }
            let cleaned = first.lowercased().unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) }
            let s = String(String.UnicodeScalarView(cleaned))
            return s.isEmpty ? "ref" : s
        }()
        let yearToken = year.map(String.init) ?? "nd"
        let stopWords: Set<String> = ["a", "an", "the", "of", "on", "in", "for", "to", "with", "by", "from", "and", "or", "at", "as", "is", "are", "via", "towards", "toward"]
        let titleToken: String = {
            let words = title.lowercased()
                .components(separatedBy: CharacterSet.alphanumerics.inverted)
                .filter { $0.count >= 3 && !stopWords.contains($0) }
            return words.first ?? "paper"
        }()
        return "\(authorToken)\(yearToken)\(titleToken)"
    }
}

public enum SearchScope: String, Codable, CaseIterable, Identifiable, Sendable {
    case titleCreatorYear = "Title, Authors & Year"
    case allFieldsAndTags = "All Fields & Tags"
    case everything = "Everything (incl. PDFs & Notes)"

    public var id: String { rawValue }
}

public enum SortColumn: String, Codable, CaseIterable, Identifiable, Sendable {
    case title
    case authors
    case year
    case venue
    case type
    case citationCount
    case dateAdded
    case readStatus

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .title: return "Title"
        case .authors: return "Authors"
        case .year: return "Year"
        case .venue: return "Venue"
        case .type: return "Type"
        case .citationCount: return "Citations"
        case .dateAdded: return "Added"
        case .readStatus: return "Status"
        }
    }
}

public enum SortDirection: String, Codable, Sendable {
    case ascending
    case descending
}
