// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

public enum CollabError: Error, LocalizedError, Sendable {
    case invalidEndpoint(String)
    case serverError(Int, String)
    case invalidResponse

    public var errorDescription: String? {
        switch self {
        case .invalidEndpoint(let u): return "Invalid collaboration server URL: \(u)"
        case .serverError(let code, let msg): return "Collaboration server returned HTTP \(code): \(msg)"
        case .invalidResponse: return "Unexpected response from collaboration server."
        }
    }
}

/// Dual-mode scientific collaboration engine:
/// 1. Live Cloudflare Lab Rooms (`https://collab.scientifica.aulenor.com` or self-hosted institutional Worker)
/// 2. Git-Native Research Packs (deterministic folder of JSON + BibTeX + Markdown + CSV for GitHub/GitLab/air-gapped labs)
public final class CollaborationService: Sendable {
    public static let defaultServerURL = "https://collab.scientifica.aulenor.com"
    private let session: URLSession

    public init(session: URLSession? = nil) {
        if let session {
            self.session = session
        } else {
            let cfg = URLSessionConfiguration.default
            cfg.timeoutIntervalForRequest = 20
            self.session = URLSession(configuration: cfg)
        }
    }

    private func makeEncoder() -> JSONEncoder {
        let enc = JSONEncoder()
        enc.dateEncodingStrategy = .iso8601
        enc.outputFormatting = [.prettyPrinted, .sortedKeys]
        return enc
    }

    private func makeDecoder() -> JSONDecoder {
        let dec = JSONDecoder()
        dec.dateDecodingStrategy = .iso8601
        return dec
    }

    // MARK: - Live Cloudflare Lab Rooms API

    public func createRoom(
        serverBaseURL: String = defaultServerURL,
        name: String,
        memberName: String,
        memberORCID: String = "",
        blindScreening: Bool = true
    ) async throws -> LabRoom {
        let base = serverBaseURL.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
        guard let url = URL(string: "\(base)/api/rooms") else { throw CollabError.invalidEndpoint(base) }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let body: [String: Any] = [
            "name": name,
            "memberName": memberName,
            "memberORCID": memberORCID,
            "blindScreening": blindScreening
        ]
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, resp) = try await session.data(for: req)
        try validateHTTP(resp, data: data)
        struct CreateResp: Decodable { let roomId: String; let name: String; let inviteCode: String; let blindScreening: Bool; let memberToken: String? }
        let parsed = try makeDecoder().decode(CreateResp.self, from: data)
        return LabRoom(
            id: parsed.roomId,
            name: parsed.name,
            inviteCode: parsed.inviteCode,
            serverBaseURL: base,
            memberName: memberName,
            memberORCID: memberORCID,
            role: .pi,
            blindScreeningEnabled: parsed.blindScreening,
            memberToken: parsed.memberToken,
            lastSyncedAt: Date()
        )
    }

    public func joinRoom(
        serverBaseURL: String = defaultServerURL,
        inviteCode: String,
        memberName: String,
        memberORCID: String = "",
        role: CollabRole = .coAuthor
    ) async throws -> LabRoom {
        let base = serverBaseURL.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
        guard let url = URL(string: "\(base)/api/rooms/join") else { throw CollabError.invalidEndpoint(base) }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let body: [String: Any] = [
            "inviteCode": inviteCode.trimmingCharacters(in: .whitespacesAndNewlines).uppercased(),
            "memberName": memberName,
            "memberORCID": memberORCID,
            "role": role.rawValue
        ]
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, resp) = try await session.data(for: req)
        try validateHTTP(resp, data: data)
        struct JoinResp: Decodable { let roomId: String; let name: String; let inviteCode: String; let blindScreening: Bool; let memberToken: String? }
        let parsed = try makeDecoder().decode(JoinResp.self, from: data)
        return LabRoom(
            id: parsed.roomId,
            name: parsed.name,
            inviteCode: parsed.inviteCode,
            serverBaseURL: base,
            memberName: memberName,
            memberORCID: memberORCID,
            role: role,
            blindScreeningEnabled: parsed.blindScreening,
            memberToken: parsed.memberToken,
            lastSyncedAt: Date()
        )
    }

    public func fetchSnapshot(room: LabRoom) async throws -> RemoteRoomSnapshot {
        let base = room.serverBaseURL.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
        var comps = URLComponents(string: "\(base)/api/rooms/\(room.id)/snapshot")
        comps?.queryItems = [
            URLQueryItem(name: "reviewer", value: room.memberName)
        ]
        guard let url = comps?.url else { throw CollabError.invalidEndpoint(base) }
        var req = URLRequest(url: url)
        req.setValue(room.inviteCode, forHTTPHeaderField: "X-Scientifica-Invite")
        if let token = room.memberToken, !token.isEmpty {
            req.setValue(token, forHTTPHeaderField: "X-Scientifica-Member-Token")
        }
        let (data, resp) = try await session.data(for: req)
        try validateHTTP(resp, data: data)
        return try makeDecoder().decode(RemoteRoomSnapshot.self, from: data)
    }

    public func syncPublications(room: LabRoom, publications: [Publication]) async throws {
        let base = room.serverBaseURL.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
        guard let url = URL(string: "\(base)/api/rooms/\(room.id)/sync") else { throw CollabError.invalidEndpoint(base) }
        struct SyncBody: Encodable {
            let inviteCode: String
            let memberName: String
            let publications: [Publication]
        }
        let enc = makeEncoder()
        // Chunk into batches of 50 to stay safely under Worker's 512 KiB HTTP 413 body limit
        let batchSize = 50
        var idx = 0
        while idx < publications.count {
            let end = min(idx + batchSize, publications.count)
            let chunk = Array(publications[idx..<end])
            var req = URLRequest(url: url)
            req.httpMethod = "POST"
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.setValue(room.inviteCode, forHTTPHeaderField: "X-Scientifica-Invite")
            if let token = room.memberToken, !token.isEmpty {
                req.setValue(token, forHTTPHeaderField: "X-Scientifica-Member-Token")
            }
            req.httpBody = try enc.encode(SyncBody(inviteCode: room.inviteCode, memberName: room.memberName, publications: chunk))
            let (data, resp) = try await session.data(for: req)
            try validateHTTP(resp, data: data)
            idx = end
        }
    }

    public func postComment(room: LabRoom, comment: PaperDiscussionComment) async throws {
        let base = room.serverBaseURL.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
        guard let url = URL(string: "\(base)/api/rooms/\(room.id)/comments") else { throw CollabError.invalidEndpoint(base) }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue(room.inviteCode, forHTTPHeaderField: "X-Scientifica-Invite")
        if let token = room.memberToken, !token.isEmpty {
            req.setValue(token, forHTTPHeaderField: "X-Scientifica-Member-Token")
        }
        struct CommentBody: Encodable {
            let inviteCode: String
            let comment: PaperDiscussionComment
        }
        req.httpBody = try makeEncoder().encode(CommentBody(inviteCode: room.inviteCode, comment: comment))
        let (data, resp) = try await session.data(for: req)
        try validateHTTP(resp, data: data)
    }

    public func submitPrismaVote(
        room: LabRoom,
        publicationKey: String,
        vote: ReviewerVote
    ) async throws {
        let base = room.serverBaseURL.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
        guard let url = URL(string: "\(base)/api/rooms/\(room.id)/prisma-vote") else { throw CollabError.invalidEndpoint(base) }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue(room.inviteCode, forHTTPHeaderField: "X-Scientifica-Invite")
        if let token = room.memberToken, !token.isEmpty {
            req.setValue(token, forHTTPHeaderField: "X-Scientifica-Member-Token")
        }
        let body: [String: Any] = [
            "inviteCode": room.inviteCode,
            "publicationKey": publicationKey,
            "reviewerName": vote.reviewerName,
            "decision": vote.decision.rawValue,
            "exclusionReason": vote.exclusionReason?.rawValue ?? "",
            "rationale": vote.rationale
        ]
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, resp) = try await session.data(for: req)
        try validateHTTP(resp, data: data)
    }

    private func validateHTTP(_ response: URLResponse, data: Data) throws {
        guard let http = response as? HTTPURLResponse else { throw CollabError.invalidResponse }
        guard (200...299).contains(http.statusCode) else {
            let text = String(data: data, encoding: .utf8) ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
            throw CollabError.serverError(http.statusCode, text)
        }
    }

    // MARK: - Git-Native Research Pack (Deterministic, Diff-Friendly Folder for Air-Gapped / GitHub Labs)

    public func exportGitResearchPack(
        to directoryURL: URL,
        projectName: String,
        publications: [Publication],
        screeningRecords: [ScreeningRecord],
        labEntries: [LabNotebookEntry],
        rebuttals: [RebuttalProject]
    ) throws -> GitResearchPackSummary {
        let fm = FileManager.default
        let packRoot = directoryURL.appendingPathComponent(
            ManagedFileVault.sanitizeFilename(projectName, defaultExtension: "scientifica-pack"),
            isDirectory: true
        )
        try fm.createDirectory(at: packRoot.appendingPathComponent("papers", isDirectory: true), withIntermediateDirectories: true)
        try fm.createDirectory(at: packRoot.appendingPathComponent("lab-notebook", isDirectory: true), withIntermediateDirectories: true)
        try fm.createDirectory(at: packRoot.appendingPathComponent("rebuttals", isDirectory: true), withIntermediateDirectories: true)

        // 1. Canonical BibTeX + Evidence Matrix CSV
        try BibTeXCodec.encode(publications).write(to: packRoot.appendingPathComponent("references.bib"), atomically: true, encoding: .utf8)
        try EvidenceMatrixExporter.toCSV(publications: publications).write(to: packRoot.appendingPathComponent("evidence-matrix.csv"), atomically: true, encoding: .utf8)

        let enc = makeEncoder()

        // 2. One deterministic JSON file per publication (path-traversal safe, zero merge conflicts in Git!)
        for pub in publications {
            let rawStem = "\(pub.citekey.isEmpty ? pub.id.uuidString : pub.citekey)-\(pub.id.uuidString.prefix(8))"
            let safeFilename = ManagedFileVault.sanitizeFilename(rawStem, defaultExtension: "json")
            let data = try enc.encode(pub)
            try data.write(to: packRoot.appendingPathComponent("papers", isDirectory: true).appendingPathComponent(safeFilename), options: .atomic)
        }

        // 3. PRISMA screening ledger
        let prismaData = try enc.encode(screeningRecords)
        try prismaData.write(to: packRoot.appendingPathComponent("prisma-screening.json"), options: .atomic)

        // 4. Lab Notebook entries (JSON + human-readable Markdown, sanitized stems)
        for entry in labEntries {
            let rawStem = "\(entry.projectCode)-\(entry.id.uuidString.prefix(8))"
            let jsonFile = ManagedFileVault.sanitizeFilename(rawStem, defaultExtension: "json")
            let mdFile = ManagedFileVault.sanitizeFilename(rawStem, defaultExtension: "md")
            let labDir = packRoot.appendingPathComponent("lab-notebook", isDirectory: true)
            try enc.encode(entry).write(to: labDir.appendingPathComponent(jsonFile), options: .atomic)
            let md = """
            # \(entry.projectCode): \(entry.title)
            - **Author:** \(entry.authorName)
            - **Hypothesis Status:** \(entry.hypothesisStatus.rawValue)
            - **SHA-256 Witness:** `\(entry.witnessSHA256 ?? "Unwitnessed")`

            ## Hypothesis
            \(entry.hypothesis)

            ## Protocol
            \(entry.protocolSteps)

            ## Observations
            \(entry.observations)
            """
            try md.write(to: labDir.appendingPathComponent(mdFile), atomically: true, encoding: .utf8)
        }

        // 5. Rebuttal projects
        for project in rebuttals {
            let stem = "rebuttal-\(project.id.uuidString.prefix(8))"
            try enc.encode(project).write(to: packRoot.appendingPathComponent("rebuttals/\(stem).json"), options: .atomic)
            try RebuttalExporter.toMarkdown(project).write(to: packRoot.appendingPathComponent("rebuttals/\(stem).md"), atomically: true, encoding: .utf8)
        }

        // 6. Manifest (strictly excludes any credentials or Keychain data)
        let manifest: [String: Any] = [
            "schemaVersion": 1,
            "projectName": projectName,
            "exportedAt": ISO8601DateFormatter().string(from: Date()),
            "publicationCount": publications.count,
            "screeningCount": screeningRecords.count,
            "labEntryCount": labEntries.count,
            "rebuttalCount": rebuttals.count,
            "containsCredentials": false
        ]
        let manifestData = try JSONSerialization.data(withJSONObject: manifest, options: [.prettyPrinted, .sortedKeys])
        try manifestData.write(to: packRoot.appendingPathComponent("manifest.json"), options: .atomic)

        return GitResearchPackSummary(
            publicationCount: publications.count,
            screeningCount: screeningRecords.count,
            labEntryCount: labEntries.count,
            rebuttalCount: rebuttals.count,
            directoryPath: packRoot.path
        )
    }

    public func importGitResearchPack(from packRoot: URL) throws -> (
        publications: [Publication],
        screeningRecords: [ScreeningRecord],
        labEntries: [LabNotebookEntry],
        rebuttals: [RebuttalProject]
    ) {
        let fm = FileManager.default
        let dec = makeDecoder()
        let manifestURL = packRoot.appendingPathComponent("manifest.json")
        guard fm.fileExists(atPath: manifestURL.path) else {
            throw CollabError.invalidEndpoint("Not a valid .scientifica-pack folder (missing manifest.json)")
        }
        var pubs: [Publication] = []
        let papersDir = packRoot.appendingPathComponent("papers", isDirectory: true)
        if fm.fileExists(atPath: papersDir.path) {
            let files = try fm.contentsOfDirectory(at: papersDir, includingPropertiesForKeys: nil)
            for f in files where f.pathExtension == "json" {
                let data = try Data(contentsOf: f)
                pubs.append(try dec.decode(Publication.self, from: data))
            }
        }

        var screening: [ScreeningRecord] = []
        let prismaURL = packRoot.appendingPathComponent("prisma-screening.json")
        if fm.fileExists(atPath: prismaURL.path) {
            let data = try Data(contentsOf: prismaURL)
            screening = try dec.decode([ScreeningRecord].self, from: data)
        }

        var labEntries: [LabNotebookEntry] = []
        let labDir = packRoot.appendingPathComponent("lab-notebook", isDirectory: true)
        if fm.fileExists(atPath: labDir.path) {
            let files = try fm.contentsOfDirectory(at: labDir, includingPropertiesForKeys: nil)
            for f in files where f.pathExtension == "json" {
                let data = try Data(contentsOf: f)
                labEntries.append(try dec.decode(LabNotebookEntry.self, from: data))
            }
        }

        var rebuttals: [RebuttalProject] = []
        let rebDir = packRoot.appendingPathComponent("rebuttals", isDirectory: true)
        if fm.fileExists(atPath: rebDir.path) {
            let files = try fm.contentsOfDirectory(at: rebDir, includingPropertiesForKeys: nil)
            for f in files where f.pathExtension == "json" {
                let data = try Data(contentsOf: f)
                rebuttals.append(try dec.decode(RebuttalProject.self, from: data))
            }
        }

        return (pubs, screening, labEntries, rebuttals)
    }
}
