// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import CryptoKit
import Foundation
import PDFKit

public enum VaultError: Error, LocalizedError, Sendable {
    case invalidPDF
    case fileTooLarge(Int)
    case destinationAlreadyExists(String)
    case unreadableFile(String)

    public var errorDescription: String? {
        switch self {
        case .invalidPDF: return "The selected file is not a valid readable PDF document."
        case .fileTooLarge(let mb): return "File exceeds the \(mb) MB safety limit."
        case .destinationAlreadyExists(let name): return "Refusing to overwrite existing file '\(name)'."
        case .unreadableFile(let path): return "Could not read file at \(path)."
        }
    }
}

public struct PDFInspectionResult: Sendable {
    public var pageCount: Int
    public var pages: [String]
    public var extractedTitle: String?
    public var extractedAuthors: [String]
    public var extractedDOI: String?
    public var extractedArxivID: String?
    public var rawReferenceLines: [String]
    public var extractedArtifacts: [ReproducibilityArtifact]
    public var estimatedReadingMinutes: Int

    public init(
        pageCount: Int,
        pages: [String],
        extractedTitle: String? = nil,
        extractedAuthors: [String] = [],
        extractedDOI: String? = nil,
        extractedArxivID: String? = nil,
        rawReferenceLines: [String] = [],
        extractedArtifacts: [ReproducibilityArtifact] = [],
        estimatedReadingMinutes: Int = 5
    ) {
        self.pageCount = pageCount
        self.pages = pages
        self.extractedTitle = extractedTitle
        self.extractedAuthors = extractedAuthors
        self.extractedDOI = extractedDOI
        self.extractedArxivID = extractedArxivID
        self.rawReferenceLines = rawReferenceLines
        self.extractedArtifacts = extractedArtifacts
        self.estimatedReadingMinutes = estimatedReadingMinutes
    }
}

/// Manages sandboxed attachment storage, PDFKit text extraction, and atomic no-overwrite exports.
public final class ManagedFileVault: @unchecked Sendable {
    public static let maxPDFBytes: Int = 100 * 1024 * 1024
    public let vaultDirectory: URL

    public init(vaultDirectory: URL) throws {
        self.vaultDirectory = vaultDirectory
        try FileManager.default.createDirectory(at: vaultDirectory, withIntermediateDirectories: true)
    }

    public static func sha256Hex(of data: Data) -> String {
        let digest = SHA256.hash(data: data)
        return digest.map { String(format: "%02x", $0) }.joined()
    }

    /// Stores validated PDF bytes in the managed vault without modifying any source file.
    public func storePDF(
        data: Data,
        suggestedFilename: String,
        publicationID: UUID
    ) throws -> (attachment: Attachment, inspection: PDFInspectionResult) {
        guard data.count <= Self.maxPDFBytes else {
            throw VaultError.fileTooLarge(Self.maxPDFBytes / (1024 * 1024))
        }
        guard data.prefix(5) == Data("%PDF-".utf8) || PDFDocument(data: data) != nil else {
            throw VaultError.invalidPDF
        }
        guard let inspection = Self.inspectPDF(data: data) else {
            throw VaultError.invalidPDF
        }

        let hash = Self.sha256Hex(of: data)
        let safeName = Self.sanitizeFilename(suggestedFilename, defaultExtension: "pdf")
        let subDir = vaultDirectory.appendingPathComponent(String(hash.prefix(2)), isDirectory: true)
        try FileManager.default.createDirectory(at: subDir, withIntermediateDirectories: true)
        let relativePath = "\(hash.prefix(2))/\(hash.prefix(16))-\(safeName)"
        let targetURL = vaultDirectory.appendingPathComponent(relativePath)
        if !FileManager.default.fileExists(atPath: targetURL.path) {
            try data.write(to: targetURL, options: .atomic)
        }

        let attachment = Attachment(
            publicationID: publicationID,
            kind: .managedPDF,
            title: (safeName as NSString).deletingPathExtension,
            filename: safeName,
            relativePath: relativePath,
            sha256: hash,
            fileSizeBytes: Int64(data.count),
            pageCount: inspection.pageCount,
            fullTextIndexed: true
        )
        return (attachment, inspection)
    }

    /// Stores a generic managed attachment (HTML snapshot, EPUB, supplemental file).
    public func storeManagedFile(
        data: Data,
        kind: AttachmentKind,
        suggestedFilename: String,
        publicationID: UUID
    ) throws -> Attachment {
        let hash = Self.sha256Hex(of: data)
        let ext: String = {
            switch kind {
            case .htmlSnapshot: return "html"
            case .epub: return "epub"
            case .managedPDF, .linkedPDF: return "pdf"
            default: return "dat"
            }
        }()
        let safeName = Self.sanitizeFilename(suggestedFilename, defaultExtension: ext)
        let subDir = vaultDirectory.appendingPathComponent(String(hash.prefix(2)), isDirectory: true)
        try FileManager.default.createDirectory(at: subDir, withIntermediateDirectories: true)
        let relativePath = "\(hash.prefix(2))/\(hash.prefix(16))-\(safeName)"
        let targetURL = vaultDirectory.appendingPathComponent(relativePath)
        if !FileManager.default.fileExists(atPath: targetURL.path) {
            try data.write(to: targetURL, options: .atomic)
        }
        return Attachment(
            publicationID: publicationID,
            kind: kind,
            title: (safeName as NSString).deletingPathExtension,
            filename: safeName,
            relativePath: relativePath,
            sha256: hash,
            fileSizeBytes: Int64(data.count),
            pageCount: 0,
            fullTextIndexed: false
        )
    }

    /// Resolves a managed or security-scoped linked attachment to a readable local file URL.
    public func resolveURL(for attachment: Attachment) -> URL? {
        if let bookmark = attachment.bookmarkData {
            var stale = false
            #if os(macOS)
            let options: URL.BookmarkResolutionOptions = [.withSecurityScope]
            #else
            let options: URL.BookmarkResolutionOptions = []
            #endif
            if let resolved = try? URL(
                resolvingBookmarkData: bookmark,
                options: options,
                relativeTo: nil,
                bookmarkDataIsStale: &stale
            ) {
                return resolved
            }
        }
        if let rel = attachment.relativePath {
            if rel.hasPrefix("/") {
                return URL(fileURLWithPath: rel)
            }
            return vaultDirectory.appendingPathComponent(rel)
        }
        return nil
    }

    /// Create-only atomic export that refuses to replace any existing path.
    public static func writeCreateOnly(data: Data, to destinationURL: URL) throws {
        let fm = FileManager.default
        if fm.fileExists(atPath: destinationURL.path) {
            throw VaultError.destinationAlreadyExists(destinationURL.lastPathComponent)
        }
        let fd = open(destinationURL.path, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0o600)
        guard fd >= 0 else {
            if errno == EEXIST {
                throw VaultError.destinationAlreadyExists(destinationURL.lastPathComponent)
            }
            throw VaultError.unreadableFile(destinationURL.path)
        }
        defer { close(fd) }
        try data.withUnsafeBytes { rawBuffer in
            guard let base = rawBuffer.baseAddress else { return }
            var remaining = rawBuffer.count
            var offset = 0
            while remaining > 0 {
                let written = write(fd, base.advanced(by: offset), remaining)
                if written < 0 {
                    throw VaultError.unreadableFile(destinationURL.path)
                }
                offset += written
                remaining -= written
            }
        }
        fsync(fd)
    }

    /// Extracts page-by-page text, embedded metadata, DOI/arXiv ID, and trailing bibliography lines using Apple PDFKit.
    public static func inspectPDF(data: Data, maxPagesToExtract: Int = 200) -> PDFInspectionResult? {
        guard let doc = PDFDocument(data: data) else { return nil }
        let pageCount = doc.pageCount
        let limit = min(pageCount, maxPagesToExtract)
        var pages: [String] = []
        pages.reserveCapacity(limit)
        for i in 0..<limit {
            let text = doc.page(at: i)?.string ?? ""
            pages.append(text)
        }

        let attrs = doc.documentAttributes ?? [:]
        var title = (attrs[PDFDocumentAttribute.titleAttribute] as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        if let t = title, t.isEmpty || t.lowercased().hasSuffix(".pdf") || t.lowercased() == "untitled" {
            title = nil
        }
        var authors: [String] = []
        if let authorStr = attrs[PDFDocumentAttribute.authorAttribute] as? String,
           !authorStr.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            authors = authorStr
                .components(separatedBy: CharacterSet(charactersIn: ";,"))
                .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                .filter { !$0.isEmpty }
        }

        let firstTwoPages = pages.prefix(2).joined(separator: "\n")
        let doi = IdentifierNormalizer.extractFirstDOI(in: firstTwoPages)
        let arxiv = IdentifierNormalizer.extractFirstArxivID(in: firstTwoPages)

        if title == nil, let firstPage = pages.first {
            let candidateLines = firstPage
                .components(separatedBy: .newlines)
                .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                .filter { $0.count >= 12 && $0.count <= 220 && !$0.lowercased().hasPrefix("arxiv:") && !$0.lowercased().hasPrefix("http") }
            title = candidateLines.first
        }

        let refLines = extractReferencesSection(from: pages)
        let combinedText = pages.joined(separator: "\n")
        let artifacts = ArtifactExtractor.extract(from: combinedText)
        let wordCount = combinedText.split(whereSeparator: \.isWhitespace).count
        let readingMinutes = ReadingTimeEstimator.estimateMinutes(wordCount: wordCount, pageCount: pageCount)
        return PDFInspectionResult(
            pageCount: pageCount,
            pages: pages,
            extractedTitle: title,
            extractedAuthors: authors,
            extractedDOI: doi,
            extractedArxivID: arxiv,
            rawReferenceLines: refLines,
            extractedArtifacts: artifacts,
            estimatedReadingMinutes: readingMinutes
        )
    }

    private static func extractReferencesSection(from pages: [String]) -> [String] {
        guard !pages.isEmpty else { return [] }
        let tail = pages.suffix(min(6, pages.count)).joined(separator: "\n")
        let lines = tail.components(separatedBy: .newlines)
        guard let headerIdx = lines.lastIndex(where: { line in
            let cleaned = line.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            return cleaned == "references" || cleaned == "bibliography" || cleaned == "works cited" || cleaned == "literature cited"
        }) else {
            return []
        }
        var entries: [String] = []
        var current = ""
        for raw in lines[(headerIdx + 1)...] {
            let line = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if line.isEmpty { continue }
            let startsNumbered = line.range(of: #"^(\[\d+\]|\d+\.\s)"#, options: .regularExpression) != nil
            if startsNumbered {
                if !current.isEmpty { entries.append(current) }
                current = line
            } else if current.isEmpty {
                current = line
            } else {
                current += " " + line
            }
            if entries.count >= 150 { break }
        }
        if !current.isEmpty && entries.count < 150 {
            entries.append(current)
        }
        return entries.filter { $0.count >= 20 }
    }

    public static func sanitizeFilename(_ raw: String, defaultExtension: String) -> String {
        let base = (raw as NSString).lastPathComponent
        let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "._- "))
        let filtered = base.unicodeScalars.map { allowed.contains($0) ? Character($0) : "-" }
        var cleaned = String(filtered).trimmingCharacters(in: CharacterSet(charactersIn: ". -"))
        if cleaned.isEmpty { cleaned = "document" }
        if !cleaned.lowercased().hasSuffix(".\(defaultExtension.lowercased())") {
            cleaned += ".\(defaultExtension)"
        }
        return String(cleaned.prefix(120))
    }
}
