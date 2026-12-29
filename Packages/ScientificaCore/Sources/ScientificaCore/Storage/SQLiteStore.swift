// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation
import SQLite3

private let SQLITE_TRANSIENT = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

public enum StoreError: Error, LocalizedError, Sendable {
    case openFailed(String)
    case sqlFailed(String)
    case encodingFailed(String)
    case notFound(String)

    public var errorDescription: String? {
        switch self {
        case .openFailed(let m): return "Could not open library database: \(m)"
        case .sqlFailed(let m): return "Database error: \(m)"
        case .encodingFailed(let m): return "Serialization error: \(m)"
        case .notFound(let m): return "Record not found: \(m)"
        }
    }
}

public struct FullTextIndexStats: Sendable, Equatable {
    public var totalPublications: Int
    public var indexedPDFCount: Int
    public var unindexedPDFCount: Int
    public var indexedNoteCount: Int
    public var totalIndexedPages: Int

    public init(
        totalPublications: Int = 0,
        indexedPDFCount: Int = 0,
        unindexedPDFCount: Int = 0,
        indexedNoteCount: Int = 0,
        totalIndexedPages: Int = 0
    ) {
        self.totalPublications = totalPublications
        self.indexedPDFCount = indexedPDFCount
        self.unindexedPDFCount = unindexedPDFCount
        self.indexedNoteCount = indexedNoteCount
        self.totalIndexedPages = totalIndexedPages
    }
}

/// Thread-safe local SQLite3 database with WAL journaling and FTS5 full-text search.
public final class SQLiteStore: @unchecked Sendable {
    public let databaseURL: URL
    private var db: OpaquePointer?
    private let lock = NSRecursiveLock()
    private let encoder: JSONEncoder
    private let decoder: JSONDecoder

    public init(databaseURL: URL) throws {
        self.databaseURL = databaseURL
        self.encoder = JSONEncoder()
        self.encoder.dateEncodingStrategy = .iso8601
        self.decoder = JSONDecoder()
        self.decoder.dateDecodingStrategy = .iso8601

        let dir = databaseURL.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)

        var handle: OpaquePointer?
        let flags = SQLITE_OPEN_CREATE | SQLITE_OPEN_READWRITE | SQLITE_OPEN_FULLMUTEX
        if sqlite3_open_v2(databaseURL.path, &handle, flags, nil) != SQLITE_OK {
            let msg = handle.flatMap { String(cString: sqlite3_errmsg($0)) } ?? "Unknown SQLite open error"
            sqlite3_close(handle)
            throw StoreError.openFailed(msg)
        }
        self.db = handle
        try migrate()
    }

    deinit {
        lock.lock()
        defer { lock.unlock() }
        if let db {
            sqlite3_close_v2(db)
        }
    }

    private func migrate() throws {
        try exec("""
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
        PRAGMA busy_timeout = 5000;

        CREATE TABLE IF NOT EXISTS records (
            kind TEXT NOT NULL,
            id TEXT NOT NULL,
            parent_id TEXT,
            updated_at REAL NOT NULL,
            deleted INTEGER NOT NULL DEFAULT 0,
            payload BLOB NOT NULL,
            PRIMARY KEY (kind, id)
        );
        CREATE INDEX IF NOT EXISTS idx_records_kind_parent ON records(kind, parent_id);
        CREATE INDEX IF NOT EXISTS idx_records_kind_deleted ON records(kind, deleted);

        CREATE TABLE IF NOT EXISTS fulltext_pages (
            attachment_id TEXT NOT NULL,
            publication_id TEXT NOT NULL,
            page_index INTEGER NOT NULL,
            content TEXT NOT NULL,
            PRIMARY KEY (attachment_id, page_index)
        );
        CREATE INDEX IF NOT EXISTS idx_fulltext_pub ON fulltext_pages(publication_id);

        CREATE VIRTUAL TABLE IF NOT EXISTS library_fts USING fts5(
            publication_id UNINDEXED,
            title,
            authors,
            venue,
            abstract_text,
            tags,
            notes_text,
            pdf_text,
            tokenize = 'unicode61 remove_diacritics 2'
        );

        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value BLOB NOT NULL
        );
        """)
    }

    private func exec(_ sql: String) throws {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { throw StoreError.openFailed("Database closed") }
        var errMsg: UnsafeMutablePointer<CChar>?
        if sqlite3_exec(db, sql, nil, nil, &errMsg) != SQLITE_OK {
            let msg = errMsg.map { String(cString: $0) } ?? "SQL execution failed"
            sqlite3_free(errMsg)
            throw StoreError.sqlFailed(msg)
        }
    }

    // MARK: - Generic JSON Record Operations

    private func upsertRecord<T: Encodable>(
        kind: String,
        id: String,
        parentID: String? = nil,
        updatedAt: Date = Date(),
        deleted: Bool = false,
        value: T
    ) throws {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { throw StoreError.openFailed("Database closed") }
        let data = try encoder.encode(value)
        let sql = """
        INSERT INTO records (kind, id, parent_id, updated_at, deleted, payload)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6)
        ON CONFLICT(kind, id) DO UPDATE SET
            parent_id = excluded.parent_id,
            updated_at = excluded.updated_at,
            deleted = excluded.deleted,
            payload = excluded.payload;
        """
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else {
            throw StoreError.sqlFailed(String(cString: sqlite3_errmsg(db)))
        }
        defer { sqlite3_finalize(stmt) }
        sqlite3_bind_text(stmt, 1, kind, -1, SQLITE_TRANSIENT)
        sqlite3_bind_text(stmt, 2, id, -1, SQLITE_TRANSIENT)
        if let parentID {
            sqlite3_bind_text(stmt, 3, parentID, -1, SQLITE_TRANSIENT)
        } else {
            sqlite3_bind_null(stmt, 3)
        }
        sqlite3_bind_double(stmt, 4, updatedAt.timeIntervalSince1970)
        sqlite3_bind_int(stmt, 5, deleted ? 1 : 0)
        _ = data.withUnsafeBytes { bytes in
            sqlite3_bind_blob(stmt, 6, bytes.baseAddress, Int32(data.count), SQLITE_TRANSIENT)
        }
        guard sqlite3_step(stmt) == SQLITE_DONE else {
            throw StoreError.sqlFailed(String(cString: sqlite3_errmsg(db)))
        }
    }

    private func fetchRecords<T: Decodable>(kind: String, parentID: String? = nil, includeDeleted: Bool = true) throws -> [T] {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { throw StoreError.openFailed("Database closed") }
        var sql = "SELECT payload FROM records WHERE kind = ?1"
        if parentID != nil { sql += " AND parent_id = ?2" }
        if !includeDeleted { sql += " AND deleted = 0" }
        sql += " ORDER BY updated_at DESC;"

        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else {
            throw StoreError.sqlFailed(String(cString: sqlite3_errmsg(db)))
        }
        defer { sqlite3_finalize(stmt) }
        sqlite3_bind_text(stmt, 1, kind, -1, SQLITE_TRANSIENT)
        if let parentID {
            sqlite3_bind_text(stmt, 2, parentID, -1, SQLITE_TRANSIENT)
        }
        var results: [T] = []
        while sqlite3_step(stmt) == SQLITE_ROW {
            if let blob = sqlite3_column_blob(stmt, 0) {
                let count = Int(sqlite3_column_bytes(stmt, 0))
                let data = Data(bytes: blob, count: count)
                results.append(try decoder.decode(T.self, from: data))
            }
        }
        return results
    }

    private func deleteRecord(kind: String, id: String) throws {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { throw StoreError.openFailed("Database closed") }
        let sql = "DELETE FROM records WHERE kind = ?1 AND id = ?2;"
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else {
            throw StoreError.sqlFailed(String(cString: sqlite3_errmsg(db)))
        }
        defer { sqlite3_finalize(stmt) }
        sqlite3_bind_text(stmt, 1, kind, -1, SQLITE_TRANSIENT)
        sqlite3_bind_text(stmt, 2, id, -1, SQLITE_TRANSIENT)
        guard sqlite3_step(stmt) == SQLITE_DONE else {
            throw StoreError.sqlFailed(String(cString: sqlite3_errmsg(db)))
        }
    }

    // MARK: - Publications

    public func savePublication(_ pub: Publication) throws {
        var copy = pub
        copy.updatedAt = Date()
        try upsertRecord(
            kind: "publication",
            id: copy.id.uuidString,
            updatedAt: copy.updatedAt,
            deleted: copy.isDeleted,
            value: copy
        )
        try rebuildFTS(for: copy.id)
    }

    public func fetchPublications(includeDeleted: Bool = true) throws -> [Publication] {
        try fetchRecords(kind: "publication", includeDeleted: includeDeleted)
    }

    public func deletePublicationPermanently(id: UUID) throws {
        lock.lock()
        defer { lock.unlock() }
        try deleteRecord(kind: "publication", id: id.uuidString)
        // Clean child rows
        for att in try fetchAttachments(publicationID: id) {
            try deleteAttachment(id: att.id)
        }
        for note in try fetchNotes(publicationID: id) {
            try deleteNote(id: note.id)
        }
        for ref in try fetchReferences(sourcePublicationID: id) {
            try deleteRecord(kind: "reference", id: ref.id.uuidString)
        }
        try deleteFTSRow(publicationID: id)
    }

    // MARK: - Collections

    public func saveCollection(_ col: ResearchCollection) throws {
        try upsertRecord(
            kind: "collection",
            id: col.id.uuidString,
            parentID: col.parentID?.uuidString,
            updatedAt: col.createdAt,
            deleted: col.isDeleted,
            value: col
        )
    }

    public func fetchCollections(includeDeleted: Bool = false) throws -> [ResearchCollection] {
        let items: [ResearchCollection] = try fetchRecords(kind: "collection", includeDeleted: includeDeleted)
        return items.sorted { ($0.sortOrder, $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending ? 0 : 1) < ($1.sortOrder, 1) }
    }

    public func deleteCollectionPermanently(id: UUID) throws {
        try deleteRecord(kind: "collection", id: id.uuidString)
    }

    // MARK: - Saved Searches & Tags

    public func saveSavedSearch(_ search: SavedSearch) throws {
        try upsertRecord(kind: "saved_search", id: search.id.uuidString, updatedAt: search.createdAt, value: search)
    }

    public func fetchSavedSearches() throws -> [SavedSearch] {
        try fetchRecords(kind: "saved_search")
    }

    public func deleteSavedSearch(id: UUID) throws {
        try deleteRecord(kind: "saved_search", id: id.uuidString)
    }

    public func saveTagMetadata(_ tag: TagMetadata) throws {
        try upsertRecord(kind: "tag", id: tag.name, value: tag)
    }

    public func fetchTagMetadata() throws -> [TagMetadata] {
        try fetchRecords(kind: "tag")
    }

    public func deleteTagMetadata(name: String) throws {
        try deleteRecord(kind: "tag", id: name)
    }

    // MARK: - Attachments & Annotations

    public func saveAttachment(_ attachment: Attachment) throws {
        try upsertRecord(
            kind: "attachment",
            id: attachment.id.uuidString,
            parentID: attachment.publicationID.uuidString,
            updatedAt: attachment.createdAt,
            value: attachment
        )
    }

    public func fetchAttachments(publicationID: UUID? = nil) throws -> [Attachment] {
        try fetchRecords(kind: "attachment", parentID: publicationID?.uuidString)
    }

    public func deleteAttachment(id: UUID) throws {
        lock.lock()
        defer { lock.unlock() }
        let existing = try fetchAttachments().first(where: { $0.id == id })
        try deleteRecord(kind: "attachment", id: id.uuidString)
        guard let db else { return }
        var stmt: OpaquePointer?
        if sqlite3_prepare_v2(db, "DELETE FROM fulltext_pages WHERE attachment_id = ?1;", -1, &stmt, nil) == SQLITE_OK {
            sqlite3_bind_text(stmt, 1, id.uuidString, -1, SQLITE_TRANSIENT)
            sqlite3_step(stmt)
        }
        sqlite3_finalize(stmt)
        if let pubID = existing?.publicationID {
            try? rebuildFTS(for: pubID)
        }
    }

    public func saveAnnotation(_ annotation: PDFAnnotationRecord) throws {
        var copy = annotation
        copy.updatedAt = Date()
        try upsertRecord(
            kind: "annotation",
            id: copy.id.uuidString,
            parentID: copy.attachmentID.uuidString,
            updatedAt: copy.updatedAt,
            value: copy
        )
    }

    public func fetchAnnotations(attachmentID: UUID? = nil) throws -> [PDFAnnotationRecord] {
        let items: [PDFAnnotationRecord] = try fetchRecords(kind: "annotation", parentID: attachmentID?.uuidString)
        return items.sorted { ($0.pageIndex, $0.createdAt) < ($1.pageIndex, $1.createdAt) }
    }

    public func deleteAnnotation(id: UUID) throws {
        try deleteRecord(kind: "annotation", id: id.uuidString)
    }

    // MARK: - Notes

    public func saveNote(_ note: ResearchNote) throws {
        var copy = note
        copy.updatedAt = Date()
        try upsertRecord(
            kind: "note",
            id: copy.id.uuidString,
            parentID: copy.publicationID?.uuidString,
            updatedAt: copy.updatedAt,
            value: copy
        )
        if let pubID = copy.publicationID {
            try rebuildFTS(for: pubID)
        }
    }

    public func fetchNotes(publicationID: UUID? = nil) throws -> [ResearchNote] {
        try fetchRecords(kind: "note", parentID: publicationID?.uuidString)
    }

    public func deleteNote(id: UUID) throws {
        let existing = try fetchNotes().first(where: { $0.id == id })
        try deleteRecord(kind: "note", id: id.uuidString)
        if let pubID = existing?.publicationID {
            try? rebuildFTS(for: pubID)
        }
    }

    // MARK: - Reference Entries

    public func saveReferences(_ entries: [ReferenceEntry], for sourcePublicationID: UUID) throws {
        lock.lock()
        defer { lock.unlock() }
        for entry in entries {
            try upsertRecord(
                kind: "reference",
                id: entry.id.uuidString,
                parentID: sourcePublicationID.uuidString,
                value: entry
            )
        }
    }

    public func fetchReferences(sourcePublicationID: UUID) throws -> [ReferenceEntry] {
        let items: [ReferenceEntry] = try fetchRecords(kind: "reference", parentID: sourcePublicationID.uuidString)
        return items.sorted { $0.ordinal < $1.ordinal }
    }

    public func replaceReferences(_ entries: [ReferenceEntry], for sourcePublicationID: UUID) throws {
        lock.lock()
        defer { lock.unlock() }
        let old = try fetchReferences(sourcePublicationID: sourcePublicationID)
        for item in old {
            try deleteRecord(kind: "reference", id: item.id.uuidString)
        }
        try saveReferences(entries, for: sourcePublicationID)
    }

    // MARK: - Workspaces, Chat, Usage & Feeds

    public func saveWorkspacePreset(_ preset: WorkspacePreset) throws {
        try upsertRecord(kind: "workspace_preset", id: preset.id.uuidString, value: preset)
    }

    public func fetchWorkspacePresets() throws -> [WorkspacePreset] {
        try fetchRecords(kind: "workspace_preset")
    }

    public func deleteWorkspacePreset(id: UUID) throws {
        try deleteRecord(kind: "workspace_preset", id: id.uuidString)
    }

    public func saveChatSession(_ session: ChatSession) throws {
        var copy = session
        copy.updatedAt = Date()
        try upsertRecord(
            kind: "chat_session",
            id: copy.id.uuidString,
            parentID: copy.publicationID?.uuidString,
            updatedAt: copy.updatedAt,
            value: copy
        )
    }

    public func fetchChatSessions(publicationID: UUID? = nil) throws -> [ChatSession] {
        try fetchRecords(kind: "chat_session", parentID: publicationID?.uuidString)
    }

    public func deleteChatSession(id: UUID) throws {
        try deleteRecord(kind: "chat_session", id: id.uuidString)
    }

    public func recordUsage(_ entry: UsageLedgerEntry) throws {
        try upsertRecord(kind: "usage_ledger", id: entry.id.uuidString, updatedAt: entry.timestamp, value: entry)
    }

    public func fetchUsageLedger() throws -> [UsageLedgerEntry] {
        try fetchRecords(kind: "usage_ledger")
    }

    public func saveFeed(_ feed: LiteratureFeed) throws {
        try upsertRecord(kind: "feed", id: feed.id.uuidString, updatedAt: feed.lastFetchedAt ?? Date(), value: feed)
    }

    public func fetchFeeds() throws -> [LiteratureFeed] {
        try fetchRecords(kind: "feed")
    }

    public func deleteFeed(id: UUID) throws {
        try deleteRecord(kind: "feed", id: id.uuidString)
    }

    // MARK: - PRISMA Screening, Lab Notebook (ELN), Peer Review Rebuttals & Lab Rooms

    public func saveScreeningRecord(_ record: ScreeningRecord) throws {
        try upsertRecord(kind: "prisma_screening", id: record.publicationID.uuidString, updatedAt: record.updatedAt, value: record)
    }

    public func fetchScreeningRecords() throws -> [ScreeningRecord] {
        try fetchRecords(kind: "prisma_screening")
    }

    public func saveLabEntry(_ entry: LabNotebookEntry) throws {
        try upsertRecord(kind: "lab_entry", id: entry.id.uuidString, updatedAt: entry.updatedAt, value: entry)
    }

    public func fetchLabEntries() throws -> [LabNotebookEntry] {
        try fetchRecords(kind: "lab_entry")
    }

    public func deleteLabEntry(id: UUID) throws {
        try deleteRecord(kind: "lab_entry", id: id.uuidString)
    }

    public func saveRebuttalProject(_ project: RebuttalProject) throws {
        try upsertRecord(kind: "rebuttal_project", id: project.id.uuidString, updatedAt: project.updatedAt, value: project)
    }

    public func fetchRebuttalProjects() throws -> [RebuttalProject] {
        try fetchRecords(kind: "rebuttal_project")
    }

    public func deleteRebuttalProject(id: UUID) throws {
        try deleteRecord(kind: "rebuttal_project", id: id.uuidString)
    }

    public func saveLabRoom(_ room: LabRoom) throws {
        try upsertRecord(kind: "lab_room", id: room.id, updatedAt: room.lastSyncedAt ?? Date(), value: room)
    }

    public func fetchLabRooms() throws -> [LabRoom] {
        try fetchRecords(kind: "lab_room")
    }

    public func deleteLabRoom(id: String) throws {
        try deleteRecord(kind: "lab_room", id: id)
    }

    public func saveDiscussionComment(_ comment: PaperDiscussionComment) throws {
        try upsertRecord(kind: "discussion_comment", id: comment.id, parentID: comment.roomID, updatedAt: comment.createdAt, value: comment)
    }

    public func fetchDiscussionComments(roomID: String? = nil) throws -> [PaperDiscussionComment] {
        try fetchRecords(kind: "discussion_comment", parentID: roomID)
    }

    // MARK: - Key-Value Settings

    public func saveSetting<T: Encodable>(_ value: T, forKey key: String) throws {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { throw StoreError.openFailed("Database closed") }
        let data = try encoder.encode(value)
        let sql = "INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value;"
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else {
            throw StoreError.sqlFailed(String(cString: sqlite3_errmsg(db)))
        }
        defer { sqlite3_finalize(stmt) }
        sqlite3_bind_text(stmt, 1, key, -1, SQLITE_TRANSIENT)
        _ = data.withUnsafeBytes { bytes in
            sqlite3_bind_blob(stmt, 2, bytes.baseAddress, Int32(data.count), SQLITE_TRANSIENT)
        }
        guard sqlite3_step(stmt) == SQLITE_DONE else {
            throw StoreError.sqlFailed(String(cString: sqlite3_errmsg(db)))
        }
    }

    public func loadSetting<T: Decodable>(_ type: T.Type, forKey key: String) throws -> T? {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { throw StoreError.openFailed("Database closed") }
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, "SELECT value FROM settings WHERE key = ?1;", -1, &stmt, nil) == SQLITE_OK else {
            throw StoreError.sqlFailed(String(cString: sqlite3_errmsg(db)))
        }
        defer { sqlite3_finalize(stmt) }
        sqlite3_bind_text(stmt, 1, key, -1, SQLITE_TRANSIENT)
        guard sqlite3_step(stmt) == SQLITE_ROW, let blob = sqlite3_column_blob(stmt, 0) else {
            return nil
        }
        let count = Int(sqlite3_column_bytes(stmt, 0))
        return try decoder.decode(T.self, from: Data(bytes: blob, count: count))
    }

    // MARK: - Full-Text PDF Page Indexing & FTS5 Search

    public func indexPDFPages(attachmentID: UUID, publicationID: UUID, pages: [String]) throws {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { throw StoreError.openFailed("Database closed") }
        try exec("BEGIN IMMEDIATE TRANSACTION;")
        do {
            var delStmt: OpaquePointer?
            guard sqlite3_prepare_v2(db, "DELETE FROM fulltext_pages WHERE attachment_id = ?1;", -1, &delStmt, nil) == SQLITE_OK else {
                throw StoreError.sqlFailed(String(cString: sqlite3_errmsg(db)))
            }
            sqlite3_bind_text(delStmt, 1, attachmentID.uuidString, -1, SQLITE_TRANSIENT)
            sqlite3_step(delStmt)
            sqlite3_finalize(delStmt)

            let insertSQL = "INSERT INTO fulltext_pages (attachment_id, publication_id, page_index, content) VALUES (?1, ?2, ?3, ?4);"
            var insStmt: OpaquePointer?
            guard sqlite3_prepare_v2(db, insertSQL, -1, &insStmt, nil) == SQLITE_OK else {
                throw StoreError.sqlFailed(String(cString: sqlite3_errmsg(db)))
            }
            defer { sqlite3_finalize(insStmt) }
            for (idx, text) in pages.enumerated() {
                sqlite3_reset(insStmt)
                sqlite3_clear_bindings(insStmt)
                sqlite3_bind_text(insStmt, 1, attachmentID.uuidString, -1, SQLITE_TRANSIENT)
                sqlite3_bind_text(insStmt, 2, publicationID.uuidString, -1, SQLITE_TRANSIENT)
                sqlite3_bind_int(insStmt, 3, Int32(idx))
                sqlite3_bind_text(insStmt, 4, text, -1, SQLITE_TRANSIENT)
                guard sqlite3_step(insStmt) == SQLITE_DONE else {
                    throw StoreError.sqlFailed(String(cString: sqlite3_errmsg(db)))
                }
            }
            try exec("COMMIT;")
        } catch {
            try? exec("ROLLBACK;")
            throw error
        }
        try rebuildFTS(for: publicationID)
    }

    public func fetchIndexedPages(attachmentID: UUID) throws -> [(pageIndex: Int, text: String)] {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { throw StoreError.openFailed("Database closed") }
        var stmt: OpaquePointer?
        let sql = "SELECT page_index, content FROM fulltext_pages WHERE attachment_id = ?1 ORDER BY page_index ASC;"
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else {
            throw StoreError.sqlFailed(String(cString: sqlite3_errmsg(db)))
        }
        defer { sqlite3_finalize(stmt) }
        sqlite3_bind_text(stmt, 1, attachmentID.uuidString, -1, SQLITE_TRANSIENT)
        var out: [(Int, String)] = []
        while sqlite3_step(stmt) == SQLITE_ROW {
            let idx = Int(sqlite3_column_int(stmt, 0))
            let txt = sqlite3_column_text(stmt, 1).map { String(cString: $0) } ?? ""
            out.append((idx, txt))
        }
        return out
    }

    public func fullTextBlob(for publicationID: UUID) throws -> String {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { throw StoreError.openFailed("Database closed") }
        var parts: [String] = []
        let notes = try fetchNotes(publicationID: publicationID)
        for note in notes {
            parts.append(note.title)
            parts.append(note.markdownBody)
        }
        var stmt: OpaquePointer?
        let sql = "SELECT content FROM fulltext_pages WHERE publication_id = ?1 ORDER BY page_index ASC;"
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else {
            throw StoreError.sqlFailed(String(cString: sqlite3_errmsg(db)))
        }
        defer { sqlite3_finalize(stmt) }
        sqlite3_bind_text(stmt, 1, publicationID.uuidString, -1, SQLITE_TRANSIENT)
        while sqlite3_step(stmt) == SQLITE_ROW {
            if let cStr = sqlite3_column_text(stmt, 0) {
                parts.append(String(cString: cStr))
            }
        }
        return parts.joined(separator: "\n")
    }

    private func deleteFTSRow(publicationID: UUID) throws {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { return }
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, "DELETE FROM library_fts WHERE publication_id = ?1;", -1, &stmt, nil) == SQLITE_OK else {
            throw StoreError.sqlFailed(String(cString: sqlite3_errmsg(db)))
        }
        defer { sqlite3_finalize(stmt) }
        sqlite3_bind_text(stmt, 1, publicationID.uuidString, -1, SQLITE_TRANSIENT)
        sqlite3_step(stmt)
    }

    public func rebuildFTS(for publicationID: UUID) throws {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { throw StoreError.openFailed("Database closed") }
        try deleteFTSRow(publicationID: publicationID)

        // O(1) single-row lookup instead of deserializing the entire library on every edit
        var fetchStmt: OpaquePointer?
        var foundPub: Publication?
        if sqlite3_prepare_v2(db, "SELECT payload FROM records WHERE kind = 'publication' AND id = ?1 LIMIT 1;", -1, &fetchStmt, nil) == SQLITE_OK {
            sqlite3_bind_text(fetchStmt, 1, publicationID.uuidString, -1, SQLITE_TRANSIENT)
            if sqlite3_step(fetchStmt) == SQLITE_ROW, let bytes = sqlite3_column_blob(fetchStmt, 0) {
                let len = Int(sqlite3_column_bytes(fetchStmt, 0))
                let data = Data(bytes: bytes, count: len)
                foundPub = try? decoder.decode(Publication.self, from: data)
            }
        }
        sqlite3_finalize(fetchStmt)
        guard let pub = foundPub, !pub.isDeleted else { return }

        let notes = try fetchNotes(publicationID: publicationID)
        let notesBlob = notes.map { "\($0.title)\n\($0.markdownBody)" }.joined(separator: "\n")

        var pdfParts: [String] = []
        var pageStmt: OpaquePointer?
        if sqlite3_prepare_v2(db, "SELECT content FROM fulltext_pages WHERE publication_id = ?1 ORDER BY page_index ASC;", -1, &pageStmt, nil) == SQLITE_OK {
            sqlite3_bind_text(pageStmt, 1, publicationID.uuidString, -1, SQLITE_TRANSIENT)
            while sqlite3_step(pageStmt) == SQLITE_ROW {
                if let cStr = sqlite3_column_text(pageStmt, 0) {
                    pdfParts.append(String(cString: cStr))
                }
            }
        }
        sqlite3_finalize(pageStmt)

        let sql = """
        INSERT INTO library_fts (publication_id, title, authors, venue, abstract_text, tags, notes_text, pdf_text)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8);
        """
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else {
            throw StoreError.sqlFailed(String(cString: sqlite3_errmsg(db)))
        }
        defer { sqlite3_finalize(stmt) }
        sqlite3_bind_text(stmt, 1, pub.id.uuidString, -1, SQLITE_TRANSIENT)
        sqlite3_bind_text(stmt, 2, pub.title, -1, SQLITE_TRANSIENT)
        sqlite3_bind_text(stmt, 3, pub.allAuthorsDisplay, -1, SQLITE_TRANSIENT)
        sqlite3_bind_text(stmt, 4, pub.venue, -1, SQLITE_TRANSIENT)
        sqlite3_bind_text(stmt, 5, pub.abstractText, -1, SQLITE_TRANSIENT)
        sqlite3_bind_text(stmt, 6, pub.tags.joined(separator: " "), -1, SQLITE_TRANSIENT)
        sqlite3_bind_text(stmt, 7, notesBlob, -1, SQLITE_TRANSIENT)
        sqlite3_bind_text(stmt, 8, pdfParts.joined(separator: "\n"), -1, SQLITE_TRANSIENT)
        guard sqlite3_step(stmt) == SQLITE_DONE else {
            throw StoreError.sqlFailed(String(cString: sqlite3_errmsg(db)))
        }
    }

    /// Runs an FTS5 prefix/term query across the indexed library and returns matching Publication IDs ranked by BM25.
    public func searchFTS(query: String, limit: Int = 200) throws -> [UUID] {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { throw StoreError.openFailed("Database closed") }
        let tokens = query
            .components(separatedBy: CharacterSet.alphanumerics.inverted)
            .filter { !$0.isEmpty }
        guard !tokens.isEmpty else { return [] }
        let ftsQuery = tokens.map { "\"\($0)\"*" }.joined(separator: " AND ")

        let sql = "SELECT publication_id FROM library_fts WHERE library_fts MATCH ?1 ORDER BY bm25(library_fts) LIMIT ?2;"
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else {
            throw StoreError.sqlFailed(String(cString: sqlite3_errmsg(db)))
        }
        defer { sqlite3_finalize(stmt) }
        sqlite3_bind_text(stmt, 1, ftsQuery, -1, SQLITE_TRANSIENT)
        sqlite3_bind_int(stmt, 2, Int32(limit))
        var results: [UUID] = []
        while sqlite3_step(stmt) == SQLITE_ROW {
            if let cStr = sqlite3_column_text(stmt, 0), let uuid = UUID(uuidString: String(cString: cStr)) {
                results.append(uuid)
            }
        }
        return results
    }

    public func fullTextStats() throws -> FullTextIndexStats {
        lock.lock()
        defer { lock.unlock() }
        let pubs = try fetchPublications(includeDeleted: false)
        let attachments = try fetchAttachments().filter { $0.kind.isPDF }
        let notes = try fetchNotes()
        var totalPages = 0
        if let db {
            var stmt: OpaquePointer?
            if sqlite3_prepare_v2(db, "SELECT COUNT(*) FROM fulltext_pages;", -1, &stmt, nil) == SQLITE_OK,
               sqlite3_step(stmt) == SQLITE_ROW {
                totalPages = Int(sqlite3_column_int(stmt, 0))
            }
            sqlite3_finalize(stmt)
        }
        return FullTextIndexStats(
            totalPublications: pubs.count,
            indexedPDFCount: attachments.filter(\.fullTextIndexed).count,
            unindexedPDFCount: attachments.filter { !$0.fullTextIndexed }.count,
            indexedNoteCount: notes.count,
            totalIndexedPages: totalPages
        )
    }

    /// Creates a consistent SQLite backup snapshot at a new destination URL (refuses to overwrite existing file).
    public func createBackupSnapshot(to destinationURL: URL) throws {
        lock.lock()
        defer { lock.unlock() }
        guard !FileManager.default.fileExists(atPath: destinationURL.path) else {
            throw StoreError.sqlFailed("Backup destination already exists: \(destinationURL.lastPathComponent)")
        }
        guard let sourceDB = db else { throw StoreError.openFailed("Database closed") }
        var destDB: OpaquePointer?
        guard sqlite3_open_v2(destinationURL.path, &destDB, SQLITE_OPEN_CREATE | SQLITE_OPEN_READWRITE, nil) == SQLITE_OK,
              let target = destDB else {
            sqlite3_close(destDB)
            throw StoreError.openFailed("Could not create backup database")
        }
        defer { sqlite3_close(target) }
        guard let backup = sqlite3_backup_init(target, "main", sourceDB, "main") else {
            throw StoreError.sqlFailed(String(cString: sqlite3_errmsg(target)))
        }
        sqlite3_backup_step(backup, -1)
        let rc = sqlite3_backup_finish(backup)
        if rc != SQLITE_OK {
            throw StoreError.sqlFailed("SQLite backup failed with code \(rc)")
        }
    }
}
