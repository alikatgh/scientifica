// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

public struct ResearchNote: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID
    public var publicationID: UUID?
    public var title: String
    public var markdownBody: String
    public var tags: [String]
    public var createdAt: Date
    public var updatedAt: Date

    public init(
        id: UUID = UUID(),
        publicationID: UUID? = nil,
        title: String = "Untitled Note",
        markdownBody: String = "",
        tags: [String] = [],
        createdAt: Date = Date(),
        updatedAt: Date = Date()
    ) {
        self.id = id
        self.publicationID = publicationID
        self.title = title
        self.markdownBody = markdownBody
        self.tags = tags
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }

    public var derivedTitle: String {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty && trimmed != "Untitled Note" { return trimmed }
        if let firstLine = markdownBody
            .split(separator: "\n", omittingEmptySubsequences: true)
            .first?
            .trimmingCharacters(in: CharacterSet(charactersIn: "#* >-` "))
            .trimmingCharacters(in: .whitespacesAndNewlines),
           !firstLine.isEmpty {
            return String(firstLine.prefix(80))
        }
        return "Untitled Note"
    }
}

public enum ReferenceResolutionStatus: String, Codable, CaseIterable, Sendable {
    case pending
    case resolving
    case pdfReady
    case needsReview
    case paywalled
    case failed

    public var displayName: String {
        switch self {
        case .pending: return "Pending"
        case .resolving: return "Checking…"
        case .pdfReady: return "PDF Ready"
        case .needsReview: return "Needs Review"
        case .paywalled: return "Manual Copy Needed"
        case .failed: return "Failed"
        }
    }
}

public struct ReferenceCandidate: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID
    public var title: String
    public var authors: [String]
    public var year: Int?
    public var venue: String
    public var doi: String?
    public var arxivID: String?
    public var openAccessPDFURL: String?
    public var landingPageURL: String?
    public var sourceProvider: String
    public var confidenceScore: Double

    public init(
        id: UUID = UUID(),
        title: String,
        authors: [String] = [],
        year: Int? = nil,
        venue: String = "",
        doi: String? = nil,
        arxivID: String? = nil,
        openAccessPDFURL: String? = nil,
        landingPageURL: String? = nil,
        sourceProvider: String,
        confidenceScore: Double = 0.0
    ) {
        self.id = id
        self.title = title
        self.authors = authors
        self.year = year
        self.venue = venue
        self.doi = doi
        self.arxivID = arxivID
        self.openAccessPDFURL = openAccessPDFURL
        self.landingPageURL = landingPageURL
        self.sourceProvider = sourceProvider
        self.confidenceScore = confidenceScore
    }
}

public struct ReferenceEntry: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID
    public var sourcePublicationID: UUID
    public var ordinal: Int
    public var rawCitation: String
    public var title: String
    public var authors: String
    public var year: Int?
    public var venue: String
    public var doi: String?
    public var arxivID: String?
    public var openAccessPDFURL: String?
    public var landingPageURL: String?
    public var status: ReferenceResolutionStatus
    public var statusDetail: String?
    public var linkedPublicationID: UUID?
    public var linkedAttachmentID: UUID?
    public var candidates: [ReferenceCandidate]

    public init(
        id: UUID = UUID(),
        sourcePublicationID: UUID,
        ordinal: Int,
        rawCitation: String,
        title: String = "",
        authors: String = "",
        year: Int? = nil,
        venue: String = "",
        doi: String? = nil,
        arxivID: String? = nil,
        openAccessPDFURL: String? = nil,
        landingPageURL: String? = nil,
        status: ReferenceResolutionStatus = .pending,
        statusDetail: String? = nil,
        linkedPublicationID: UUID? = nil,
        linkedAttachmentID: UUID? = nil,
        candidates: [ReferenceCandidate] = []
    ) {
        self.id = id
        self.sourcePublicationID = sourcePublicationID
        self.ordinal = ordinal
        self.rawCitation = rawCitation
        self.title = title
        self.authors = authors
        self.year = year
        self.venue = venue
        self.doi = doi
        self.arxivID = arxivID
        self.openAccessPDFURL = openAccessPDFURL
        self.landingPageURL = landingPageURL
        self.status = status
        self.statusDetail = statusDetail
        self.linkedPublicationID = linkedPublicationID
        self.linkedAttachmentID = linkedAttachmentID
        self.candidates = candidates
    }

    public var displayTitle: String {
        let t = title.trimmingCharacters(in: .whitespacesAndNewlines)
        if !t.isEmpty { return t }
        let raw = rawCitation.trimmingCharacters(in: .whitespacesAndNewlines)
        if !raw.isEmpty { return String(raw.prefix(140)) }
        if let doi { return "DOI: \(doi)" }
        return "Reference #\(ordinal)"
    }
}
