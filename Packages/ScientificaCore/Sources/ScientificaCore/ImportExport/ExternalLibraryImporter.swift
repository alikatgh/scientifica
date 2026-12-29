// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation
import SQLite3

public struct LibraryImportSummary: Sendable {
    public var publications: [Publication]
    public var collections: [ResearchCollection]
    public var notes: [ResearchNote]
    public var warnings: [String]

    public init(
        publications: [Publication] = [],
        collections: [ResearchCollection] = [],
        notes: [ResearchNote] = [],
        warnings: [String] = []
    ) {
        self.publications = publications
        self.collections = collections
        self.notes = notes
        self.warnings = warnings
    }
}

/// Clean-room importer for BibTeX, RIS, CSL-JSON, and user-selected external reference SQLite databases.
/// External databases are copied to an isolated temporary snapshot and opened strictly read-only,
/// guaranteeing the user's original database and WAL/SHM sidecars are never modified.
public enum ExternalLibraryImporter {
    public static func importFile(at url: URL) throws -> LibraryImportSummary {
        let ext = url.pathExtension.lowercased()
        switch ext {
        case "bib", "bibtex":
            let text = try String(contentsOf: url, encoding: .utf8)
            return LibraryImportSummary(publications: BibTeXCodec.decode(text))
        case "ris":
            let text = try String(contentsOf: url, encoding: .utf8)
            return LibraryImportSummary(publications: RISCodec.decode(text))
        case "json":
            let text = try String(contentsOf: url, encoding: .utf8)
            return LibraryImportSummary(publications: try CSLJSONCodec.decode(text))
        case "sqlite", "db":
            return try importExternalReferenceSQLite(at: url)
        default:
            let text = try String(contentsOf: url, encoding: .utf8)
            if text.contains("@") && text.contains("{") {
                return LibraryImportSummary(publications: BibTeXCodec.decode(text))
            }
            if text.contains("TY  -") {
                return LibraryImportSummary(publications: RISCodec.decode(text))
            }
            return LibraryImportSummary(warnings: ["Unsupported file extension '.\(ext)'."])
        }
    }

    /// Reads an explicitly selected external reference SQLite database through a temporary read-only copy.
    public static func importExternalReferenceSQLite(at sourceURL: URL) throws -> LibraryImportSummary {
        let fm = FileManager.default
        let tempDir = fm.temporaryDirectory.appendingPathComponent("scientifica-import-\(UUID().uuidString)", isDirectory: true)
        try fm.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? fm.removeItem(at: tempDir) }

        let copyURL = tempDir.appendingPathComponent("snapshot.sqlite")
        try fm.copyItem(at: sourceURL, to: copyURL)
        for suffix in ["-wal", "-shm"] {
            let sidecar = URL(fileURLWithPath: sourceURL.path + suffix)
            if fm.fileExists(atPath: sidecar.path) {
                try? fm.copyItem(at: sidecar, to: URL(fileURLWithPath: copyURL.path + suffix))
            }
        }

        var db: OpaquePointer?
        guard sqlite3_open_v2(copyURL.path, &db, SQLITE_OPEN_READONLY, nil) == SQLITE_OK, let handle = db else {
            sqlite3_close(db)
            throw StoreError.openFailed("Could not open selected SQLite database in read-only mode.")
        }
        defer { sqlite3_close_v2(handle) }

        var warnings: [String] = []
        var colMap: [Int64: UUID] = [:]
        var collections: [ResearchCollection] = []

        // 1. Read collections if present
        if tableExists(handle, name: "collections") {
            let rows = queryRows(handle, sql: "SELECT collectionID, collectionName, parentCollectionID FROM collections;")
            var parentLinks: [(UUID, Int64)] = []
            for row in rows {
                guard let cid = Int64(row[0] ?? ""), let name = row[1], !name.isEmpty else { continue }
                let uuid = UUID()
                colMap[cid] = uuid
                collections.append(ResearchCollection(id: uuid, name: name))
                if let pidStr = row[2], let pid = Int64(pidStr) {
                    parentLinks.append((uuid, pid))
                }
            }
            for (childUUID, parentIntID) in parentLinks {
                if let parentUUID = colMap[parentIntID],
                   let idx = collections.firstIndex(where: { $0.id == childUUID }) {
                    collections[idx].parentID = parentUUID
                }
            }
        }

        // 2. Read bibliographic items if standard tables exist
        guard tableExists(handle, name: "items") && tableExists(handle, name: "itemData") else {
            warnings.append("Selected SQLite file does not contain standard bibliographic tables (items/itemData).")
            return LibraryImportSummary(collections: collections, warnings: warnings)
        }

        var itemCollections: [Int64: [UUID]] = [:]
        if tableExists(handle, name: "collectionItems") {
            for row in queryRows(handle, sql: "SELECT collectionID, itemID FROM collectionItems;") {
                if let cid = Int64(row[0] ?? ""), let iid = Int64(row[1] ?? ""), let uuid = colMap[cid] {
                    itemCollections[iid, default: []].append(uuid)
                }
            }
        }

        var itemTags: [Int64: [String]] = [:]
        if tableExists(handle, name: "itemTags") && tableExists(handle, name: "tags") {
            let sql = "SELECT it.itemID, t.name FROM itemTags it JOIN tags t ON it.tagID = t.tagID;"
            for row in queryRows(handle, sql: sql) {
                if let iid = Int64(row[0] ?? ""), let tag = row[1], !tag.isEmpty {
                    itemTags[iid, default: []].append(tag)
                }
            }
        }

        var itemCreators: [Int64: [Creator]] = [:]
        if tableExists(handle, name: "itemCreators") && tableExists(handle, name: "creators") {
            let sql = """
            SELECT ic.itemID, c.firstName, c.lastName, c.fieldMode
            FROM itemCreators ic
            JOIN creators c ON ic.creatorID = c.creatorID
            ORDER BY ic.itemID, ic.orderIndex;
            """
            for row in queryRows(handle, sql: sql) {
                if let iid = Int64(row[0] ?? "") {
                    let first = row[1] ?? ""
                    let last = row[2] ?? ""
                    let isInst = (row[3] ?? "0") == "1"
                    if !last.isEmpty || !first.isEmpty {
                        itemCreators[iid, default: []].append(Creator(firstName: first, lastName: last, isInstitution: isInst))
                    }
                }
            }
        }

        var itemFields: [Int64: [String: String]] = [:]
        if tableExists(handle, name: "fields") && tableExists(handle, name: "itemDataValues") {
            let sql = """
            SELECT id.itemID, f.fieldName, v.value
            FROM itemData id
            JOIN fields f ON id.fieldID = f.fieldID
            JOIN itemDataValues v ON id.valueID = v.valueID;
            """
            for row in queryRows(handle, sql: sql) {
                if let iid = Int64(row[0] ?? ""), let field = row[1], let val = row[2] {
                    itemFields[iid, default: [:]][field] = val
                }
            }
        }

        var deletedSet = Set<Int64>()
        if tableExists(handle, name: "deletedItems") {
            for row in queryRows(handle, sql: "SELECT itemID FROM deletedItems;") {
                if let iid = Int64(row[0] ?? "") { deletedSet.insert(iid) }
            }
        }

        var pubMap: [Int64: UUID] = [:]
        var publications: [Publication] = []
        let itemRows = queryRows(handle, sql: "SELECT i.itemID, t.typeName FROM items i JOIN itemTypes t ON i.itemTypeID = t.itemTypeID LIMIT 25000;")
        for row in itemRows {
            guard let iid = Int64(row[0] ?? ""), let typeName = row[1] else { continue }
            if deletedSet.contains(iid) || typeName == "attachment" || typeName == "note" || typeName == "annotation" {
                continue
            }
            let fields = itemFields[iid] ?? [:]
            guard let title = fields["title"], !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { continue }
            let pubID = UUID()
            pubMap[iid] = pubID
            let dateStr = fields["date"] ?? ""
            let yearMatch = dateStr.range(of: #"\b(19|20)\d{2}\b"#, options: .regularExpression).flatMap { Int(dateStr[$0]) }
            let pub = Publication(
                id: pubID,
                type: mapExternalType(typeName),
                title: title,
                creators: itemCreators[iid] ?? [],
                year: yearMatch,
                dateString: dateStr,
                venue: fields["publicationTitle"] ?? fields["proceedingsTitle"] ?? fields["bookTitle"] ?? "",
                volume: fields["volume"] ?? "",
                issue: fields["issue"] ?? "",
                pages: fields["pages"] ?? "",
                publisher: fields["publisher"] ?? fields["university"] ?? "",
                doi: fields["DOI"].flatMap(IdentifierNormalizer.normalizeDOI) ?? fields["DOI"],
                isbn: fields["ISBN"],
                issn: fields["ISSN"],
                url: fields["url"],
                abstractText: fields["abstractNote"] ?? "",
                tags: itemTags[iid] ?? [],
                collectionIDs: itemCollections[iid] ?? []
            )
            publications.append(pub)
        }

        var notes: [ResearchNote] = []
        if tableExists(handle, name: "itemNotes") {
            for row in queryRows(handle, sql: "SELECT itemID, parentItemID, note, title FROM itemNotes LIMIT 25000;") {
                guard let iid = Int64(row[0] ?? ""), !deletedSet.contains(iid) else { continue }
                let parentPubID = row[1].flatMap(Int64.init).flatMap { pubMap[$0] }
                let rawBody = stripBasicHTML(row[2] ?? "")
                let title = (row[3] ?? "").isEmpty ? "Imported Note" : (row[3] ?? "Imported Note")
                if !rawBody.isEmpty {
                    notes.append(ResearchNote(publicationID: parentPubID, title: title, markdownBody: rawBody))
                }
            }
        }

        return LibraryImportSummary(
            publications: publications,
            collections: collections,
            notes: notes,
            warnings: warnings
        )
    }

    private static func mapExternalType(_ name: String) -> PublicationType {
        switch name.lowercased() {
        case "journalarticle": return .journalArticle
        case "conferencepaper": return .conferencePaper
        case "preprint": return .preprint
        case "book": return .book
        case "booksection": return .bookChapter
        case "thesis": return .thesis
        case "report": return .report
        case "dataset": return .dataset
        case "patent": return .patent
        case "computerprogram": return .software
        case "webpage", "blogpost": return .webpage
        case "presentation": return .presentation
        default: return .journalArticle
        }
    }

    private static func tableExists(_ db: OpaquePointer, name: String) -> Bool {
        let rows = queryRows(db, sql: "SELECT name FROM sqlite_master WHERE type='table' AND name='\(name)';")
        return !rows.isEmpty
    }

    private static func queryRows(_ db: OpaquePointer, sql: String) -> [[String?]] {
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { return [] }
        defer { sqlite3_finalize(stmt) }
        let colCount = Int(sqlite3_column_count(stmt))
        var rows: [[String?]] = []
        while sqlite3_step(stmt) == SQLITE_ROW {
            var row: [String?] = []
            row.reserveCapacity(colCount)
            for c in 0..<colCount {
                if sqlite3_column_type(stmt, Int32(c)) == SQLITE_NULL {
                    row.append(nil)
                } else if let txt = sqlite3_column_text(stmt, Int32(c)) {
                    row.append(String(cString: txt))
                } else {
                    row.append(nil)
                }
            }
            rows.append(row)
        }
        return rows
    }

    private static func stripBasicHTML(_ html: String) -> String {
        html.replacingOccurrences(of: "<br\\s*/?>", with: "\n", options: .regularExpression)
            .replacingOccurrences(of: "</p>", with: "\n\n", options: .caseInsensitive)
            .replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
            .replacingOccurrences(of: "&amp;", with: "&")
            .replacingOccurrences(of: "&lt;", with: "<")
            .replacingOccurrences(of: "&gt;", with: ">")
            .replacingOccurrences(of: "&quot;", with: "\"")
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
