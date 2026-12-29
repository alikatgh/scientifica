// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

public struct ResearchCollection: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID
    public var name: String
    public var parentID: UUID?
    public var iconName: String
    public var colorHex: String?
    public var isReferenceCollection: Bool
    public var sourcePublicationID: UUID?
    public var sortOrder: Int
    public var createdAt: Date
    public var deletedAt: Date?

    public init(
        id: UUID = UUID(),
        name: String,
        parentID: UUID? = nil,
        iconName: String = "folder",
        colorHex: String? = nil,
        isReferenceCollection: Bool = false,
        sourcePublicationID: UUID? = nil,
        sortOrder: Int = 0,
        createdAt: Date = Date(),
        deletedAt: Date? = nil
    ) {
        self.id = id
        self.name = name
        self.parentID = parentID
        self.iconName = iconName
        self.colorHex = colorHex
        self.isReferenceCollection = isReferenceCollection
        self.sourcePublicationID = sourcePublicationID
        self.sortOrder = sortOrder
        self.createdAt = createdAt
        self.deletedAt = deletedAt
    }

    public var isDeleted: Bool { deletedAt != nil }
}

public enum SearchField: String, Codable, CaseIterable, Identifiable, Sendable {
    case title
    case author
    case year
    case venue
    case doi
    case tag
    case abstractText
    case fullText
    case publicationType
    case readStatus
    case hasPDF

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .title: return "Title"
        case .author: return "Author"
        case .year: return "Year"
        case .venue: return "Journal / Venue"
        case .doi: return "DOI"
        case .tag: return "Tag"
        case .abstractText: return "Abstract"
        case .fullText: return "Full Text (PDF / Notes)"
        case .publicationType: return "Item Type"
        case .readStatus: return "Read Status"
        case .hasPDF: return "Has PDF"
        }
    }
}

public enum SearchOperator: String, Codable, CaseIterable, Identifiable, Sendable {
    case contains
    case doesNotContain
    case equals
    case greaterThanOrEqual
    case lessThanOrEqual

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .contains: return "contains"
        case .doesNotContain: return "does not contain"
        case .equals: return "is"
        case .greaterThanOrEqual: return "≥"
        case .lessThanOrEqual: return "≤"
        }
    }
}

public struct SearchCondition: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID
    public var field: SearchField
    public var op: SearchOperator
    public var value: String

    public init(
        id: UUID = UUID(),
        field: SearchField = .title,
        op: SearchOperator = .contains,
        value: String = ""
    ) {
        self.id = id
        self.field = field
        self.op = op
        self.value = value
    }
}

public struct SavedSearch: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID
    public var name: String
    public var matchAll: Bool
    public var conditions: [SearchCondition]
    public var createdAt: Date

    public init(
        id: UUID = UUID(),
        name: String,
        matchAll: Bool = true,
        conditions: [SearchCondition] = [SearchCondition()],
        createdAt: Date = Date()
    ) {
        self.id = id
        self.name = name
        self.matchAll = matchAll
        self.conditions = conditions
        self.createdAt = createdAt
    }

    public func matches(
        publication: Publication,
        hasPDF: Bool,
        fullTextBlob: String
    ) -> Bool {
        let active = conditions.filter { !$0.value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || $0.field == .hasPDF }
        guard !active.isEmpty else { return true }
        let evaluator: (SearchCondition) -> Bool = { cond in
            let needle = cond.value.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            switch cond.field {
            case .title:
                return Self.compareText(publication.title, op: cond.op, needle: needle)
            case .author:
                return Self.compareText(publication.allAuthorsDisplay, op: cond.op, needle: needle)
            case .venue:
                return Self.compareText(publication.venue, op: cond.op, needle: needle)
            case .doi:
                return Self.compareText(publication.doi ?? "", op: cond.op, needle: needle)
            case .tag:
                let joined = publication.tags.joined(separator: " ")
                return Self.compareText(joined, op: cond.op, needle: needle)
            case .abstractText:
                return Self.compareText(publication.abstractText, op: cond.op, needle: needle)
            case .fullText:
                return Self.compareText(fullTextBlob, op: cond.op, needle: needle)
            case .publicationType:
                return Self.compareText(publication.type.displayName, op: cond.op, needle: needle)
            case .readStatus:
                return Self.compareText(publication.readStatus.displayName, op: cond.op, needle: needle)
            case .hasPDF:
                let want = needle.isEmpty || needle == "true" || needle == "yes" || needle == "1"
                return cond.op == .doesNotContain ? (hasPDF != want) : (hasPDF == want)
            case .year:
                guard let target = Int(needle), let pubYear = publication.year else {
                    return Self.compareText(publication.yearDisplay, op: cond.op, needle: needle)
                }
                switch cond.op {
                case .equals, .contains: return pubYear == target
                case .doesNotContain: return pubYear != target
                case .greaterThanOrEqual: return pubYear >= target
                case .lessThanOrEqual: return pubYear <= target
                }
            }
        }
        return matchAll ? active.allSatisfy(evaluator) : active.contains(where: evaluator)
    }

    private static func compareText(_ haystack: String, op: SearchOperator, needle: String) -> Bool {
        let lower = haystack.lowercased()
        switch op {
        case .contains: return lower.contains(needle)
        case .doesNotContain: return !lower.contains(needle)
        case .equals: return lower == needle
        case .greaterThanOrEqual: return lower >= needle
        case .lessThanOrEqual: return lower <= needle
        }
    }
}

public struct TagMetadata: Codable, Identifiable, Hashable, Sendable {
    public var id: String { name }
    public var name: String
    public var colorHex: String?

    public init(name: String, colorHex: String? = nil) {
        self.name = name
        self.colorHex = colorHex
    }
}
