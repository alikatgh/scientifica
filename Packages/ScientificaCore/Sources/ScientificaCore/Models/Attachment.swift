// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

public enum AttachmentKind: String, Codable, CaseIterable, Sendable {
    case managedPDF
    case linkedPDF
    case htmlSnapshot
    case epub
    case webLink
    case supplementalFile

    public var isReadableInApp: Bool {
        switch self {
        case .managedPDF, .linkedPDF, .htmlSnapshot, .epub: return true
        case .webLink, .supplementalFile: return false
        }
    }

    public var isPDF: Bool {
        self == .managedPDF || self == .linkedPDF
    }
}

public struct Attachment: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID
    public var publicationID: UUID
    public var kind: AttachmentKind
    public var title: String
    public var filename: String
    /// Relative path inside the managed vault (for managed files) or original path display (for linked files).
    public var relativePath: String?
    /// Security-scoped bookmark data for sandboxed access to linked external files.
    public var bookmarkData: Data?
    public var remoteURL: String?
    public var sha256: String?
    public var fileSizeBytes: Int64
    public var pageCount: Int
    public var fullTextIndexed: Bool
    public var lastPageIndex: Int
    public var createdAt: Date

    public init(
        id: UUID = UUID(),
        publicationID: UUID,
        kind: AttachmentKind,
        title: String,
        filename: String,
        relativePath: String? = nil,
        bookmarkData: Data? = nil,
        remoteURL: String? = nil,
        sha256: String? = nil,
        fileSizeBytes: Int64 = 0,
        pageCount: Int = 0,
        fullTextIndexed: Bool = false,
        lastPageIndex: Int = 0,
        createdAt: Date = Date()
    ) {
        self.id = id
        self.publicationID = publicationID
        self.kind = kind
        self.title = title
        self.filename = filename
        self.relativePath = relativePath
        self.bookmarkData = bookmarkData
        self.remoteURL = remoteURL
        self.sha256 = sha256
        self.fileSizeBytes = fileSizeBytes
        self.pageCount = pageCount
        self.fullTextIndexed = fullTextIndexed
        self.lastPageIndex = lastPageIndex
        self.createdAt = createdAt
    }
}

public enum AnnotationKind: String, Codable, CaseIterable, Identifiable, Sendable {
    case highlight
    case underline
    case strikethrough
    case note
    case areaCrop

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .highlight: return "Highlight"
        case .underline: return "Underline"
        case .strikethrough: return "Strikethrough"
        case .note: return "Sticky Note"
        case .areaCrop: return "Figure / Area"
        }
    }

    public var symbolName: String {
        switch self {
        case .highlight: return "highlighter"
        case .underline: return "underline"
        case .strikethrough: return "strikethrough"
        case .note: return "note.text"
        case .areaCrop: return "crop"
        }
    }
}

public enum AnnotationColor: String, Codable, CaseIterable, Identifiable, Sendable {
    case amber = "#F59E0B"
    case teal = "#14B8A6"
    case coral = "#F43F5E"
    case indigo = "#6366F1"
    case sage = "#10B981"

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .amber: return "Amber"
        case .teal: return "Teal"
        case .coral: return "Coral"
        case .indigo: return "Indigo"
        case .sage: return "Sage"
        }
    }
}

/// Page-space coordinates normalized to [0, 1] relative to the page media/crop box.
public struct NormalizedRect: Codable, Hashable, Sendable {
    public var x: Double
    public var y: Double
    public var width: Double
    public var height: Double

    public init(x: Double, y: Double, width: Double, height: Double) {
        self.x = x
        self.y = y
        self.width = width
        self.height = height
    }
}

public struct PDFAnnotationRecord: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID
    public var attachmentID: UUID
    public var publicationID: UUID
    public var pageIndex: Int
    public var kind: AnnotationKind
    public var color: AnnotationColor
    public var rects: [NormalizedRect]
    public var quotedText: String
    public var comment: String
    public var tags: [String]
    /// Optional PNG snapshot for area/figure crops that can be attached directly to Vision AI Chat.
    public var imagePNGData: Data?
    public var createdAt: Date
    public var updatedAt: Date

    public init(
        id: UUID = UUID(),
        attachmentID: UUID,
        publicationID: UUID,
        pageIndex: Int,
        kind: AnnotationKind,
        color: AnnotationColor = .amber,
        rects: [NormalizedRect] = [],
        quotedText: String = "",
        comment: String = "",
        tags: [String] = [],
        imagePNGData: Data? = nil,
        createdAt: Date = Date(),
        updatedAt: Date = Date()
    ) {
        self.id = id
        self.attachmentID = attachmentID
        self.publicationID = publicationID
        self.pageIndex = pageIndex
        self.kind = kind
        self.color = color
        self.rects = rects
        self.quotedText = quotedText
        self.comment = comment
        self.tags = tags
        self.imagePNGData = imagePNGData
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }
}
