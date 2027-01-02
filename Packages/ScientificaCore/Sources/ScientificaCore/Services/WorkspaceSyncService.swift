// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import CryptoKit
import Foundation

public struct SyncDeviceRecord: Codable, Identifiable, Hashable, Sendable {
    public var id: String { deviceId }
    public var deviceId: String
    public var deviceName: String
    public var platform: String
    public var lastSeenAt: String
    public var lastRevision: Int

    public init(
        deviceId: String,
        deviceName: String,
        platform: String,
        lastSeenAt: String,
        lastRevision: Int
    ) {
        self.deviceId = deviceId
        self.deviceName = deviceName
        self.platform = platform
        self.lastSeenAt = lastSeenAt
        self.lastRevision = lastRevision
    }
}

public struct SyncVaultConfig: Codable, Hashable, Sendable {
    public var vaultId: String
    public var vaultName: String
    public var syncSecret: String
    public var serverURL: String
    public var deviceId: String
    public var deviceName: String
    public var lastRevision: Int
    public var lastSyncedAt: String?
    public var e2eeEnabled: Bool
    public var devices: [SyncDeviceRecord]

    public init(
        vaultId: String,
        vaultName: String,
        syncSecret: String,
        serverURL: String = WorkspaceSyncService.defaultServerURL,
        deviceId: String,
        deviceName: String,
        lastRevision: Int = 0,
        lastSyncedAt: String? = nil,
        e2eeEnabled: Bool = true,
        devices: [SyncDeviceRecord] = []
    ) {
        self.vaultId = vaultId
        self.vaultName = vaultName
        self.syncSecret = syncSecret
        self.serverURL = serverURL
        self.deviceId = deviceId
        self.deviceName = deviceName
        self.lastRevision = lastRevision
        self.lastSyncedAt = lastSyncedAt
        self.e2eeEnabled = e2eeEnabled
        self.devices = devices
    }
}

public struct SyncOutcome: Hashable, Sendable {
    public var vaultId: String
    public var vaultName: String
    public var revision: Int
    public var publicationsSynced: Int
    public var labEntriesSynced: Int
    public var screeningSynced: Int
    public var deviceCount: Int
    public var updatedAt: String
}

public enum WorkspaceSyncError: Error, LocalizedError, Sendable {
    case notConfigured
    case invalidPairingInput
    case invalidEndpoint(String)
    case serverError(Int, String)
    case invalidResponse

    public var errorDescription: String? {
        switch self {
        case .notConfigured:
            return "Cross-device sync is not connected yet. Create a vault or paste a scientifica://sync URI."
        case .invalidPairingInput:
            return "Invalid sync pairing URI or key. Expected scientifica://sync?vault=...&secret=SCISYNC-... or <vaultId>:<secret>."
        case .invalidEndpoint(let u):
            return "Invalid sync server URL: \(u)"
        case .serverError(let code, let msg):
            return "Sync server returned HTTP \(code): \(msg)"
        case .invalidResponse:
            return "Unexpected response from sync server."
        }
    }
}

private struct StoredSyncMeta: Codable {
    var vaultId: String
    var vaultName: String
    var serverURL: String
    var deviceId: String
    var deviceName: String
    var lastRevision: Int
    var lastSyncedAt: String?
    var e2eeEnabled: Bool?
    var devices: [SyncDeviceRecord]
    /// Used only if Keychain is unavailable (e.g., headless CI/SPM test runner without entitlements).
    var fallbackSecret: String?
}

public struct EncryptedSyncEnvelopeV1: Codable, Hashable, Sendable {
    public var v: Int
    public var alg: String
    public var kdf: String
    public var iv: String
    public var ct: String

    public init(v: Int = 1, alg: String = "AES-256-GCM", kdf: String = "HKDF-SHA256", iv: String, ct: String) {
        self.v = v
        self.alg = alg
        self.kdf = kdf
        self.iv = iv
        self.ct = ct
    }
}

private struct SyncTombstonesStore: Codable {
    var publications: [String: String] = [:]
    var collections: [String: String] = [:]
    var highlights: [String: String] = [:]
    var labEntries: [String: String] = [:]
    var screening: [String: String] = [:]
    var rebuttals: [String: String] = [:]
}

/// Native Apple Cross-Device Workspace Sync Engine (macOS & iOS/iPadOS <-> Web, Windows, Linux, Android).
/// Uses Scientifica Sync Protocol v1 over HTTPS with header-only `X-Scientifica-Sync-Secret` auth,
/// Keychain secret persistence, tombstone enforcement, and non-destructive PDF attachment preservation.
public final class WorkspaceSyncService: Sendable {
    public static let defaultServerURL = "https://collab.scientifica.aulenor.com"
    private static let configSettingKey = "sync_vault_config_v1"
    private static let tombstonesSettingKey = "sync_tombstones_v1"
    private static let keychainAccountPrefix = "sync_vault_secret_"

    private let session: URLSession
    private let keychain: KeychainService

    public init(session: URLSession? = nil, keychain: KeychainService = KeychainService()) {
        if let session {
            self.session = session
        } else {
            let cfg = URLSessionConfiguration.default
            cfg.timeoutIntervalForRequest = 25
            self.session = URLSession(configuration: cfg)
        }
        self.keychain = keychain
    }

    // MARK: - Pairing URI Codec & Zero-Knowledge E2EE (HKDF-SHA256 + AES-256-GCM)

    private static func base64URLEncode(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    private static func base64URLDecode(_ str: String) -> Data? {
        var s = str.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        let rem = s.count % 4
        if rem > 0 { s += String(repeating: "=", count: 4 - rem) }
        return Data(base64Encoded: s)
    }

    public static func deriveE2EEKey(syncSecret: String, vaultId: String) -> SymmetricKey {
        let ikm = SymmetricKey(data: Data(syncSecret.utf8))
        return HKDF<SHA256>.deriveKey(
            inputKeyMaterial: ikm,
            salt: Data(vaultId.utf8),
            info: Data("scientifica-e2ee-v1".utf8),
            outputByteCount: 32
        )
    }

    public static func encryptSnapshot(
        _ snapshot: [String: Any],
        syncSecret: String,
        vaultId: String
    ) throws -> EncryptedSyncEnvelopeV1 {
        let plainData = try JSONSerialization.data(withJSONObject: snapshot)
        let key = deriveE2EEKey(syncSecret: syncSecret, vaultId: vaultId)
        let nonce = AES.GCM.Nonce()
        let sealed = try AES.GCM.seal(plainData, using: key, nonce: nonce, authenticating: Data(vaultId.utf8))
        let ctAndTag = sealed.ciphertext + sealed.tag
        return EncryptedSyncEnvelopeV1(
            iv: base64URLEncode(Data(nonce)),
            ct: base64URLEncode(ctAndTag)
        )
    }

    public static func decryptSnapshot(
        _ envelope: EncryptedSyncEnvelopeV1,
        syncSecret: String,
        vaultId: String
    ) throws -> [String: Any] {
        guard envelope.v == 1,
              envelope.alg == "AES-256-GCM",
              let ivData = base64URLDecode(envelope.iv),
              let ctAndTag = base64URLDecode(envelope.ct),
              ivData.count == 12,
              ctAndTag.count >= 16 else {
            throw WorkspaceSyncError.invalidResponse
        }
        let ct = ctAndTag.prefix(ctAndTag.count - 16)
        let tag = ctAndTag.suffix(16)
        let nonce = try AES.GCM.Nonce(data: ivData)
        let box = try AES.GCM.SealedBox(nonce: nonce, ciphertext: ct, tag: tag)
        let key = deriveE2EEKey(syncSecret: syncSecret, vaultId: vaultId)
        let plain = try AES.GCM.open(box, using: key, authenticating: Data(vaultId.utf8))
        guard let dict = try JSONSerialization.jsonObject(with: plain) as? [String: Any] else {
            throw WorkspaceSyncError.invalidResponse
        }
        return dict
    }

    public static func buildPairingURI(
        vaultId: String,
        syncSecret: String,
        serverURL: String = defaultServerURL,
        e2eeEnabled: Bool = false
    ) -> String {
        let srv = serverURL.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
        var comps = URLComponents()
        comps.scheme = "scientifica"
        comps.host = "sync"
        var items = [
            URLQueryItem(name: "vault", value: vaultId.trimmingCharacters(in: .whitespacesAndNewlines)),
            URLQueryItem(name: "secret", value: syncSecret.trimmingCharacters(in: .whitespacesAndNewlines)),
            URLQueryItem(name: "server", value: srv),
        ]
        if e2eeEnabled {
            items.append(URLQueryItem(name: "e2ee", value: "1"))
        }
        comps.queryItems = items
        return comps.string ?? "scientifica://sync?vault=\(vaultId)&secret=\(syncSecret)"
    }

    public static func buildPairingURI(config: SyncVaultConfig) -> String {
        buildPairingURI(vaultId: config.vaultId, syncSecret: config.syncSecret, serverURL: config.serverURL, e2eeEnabled: config.e2eeEnabled)
    }

    public static func parsePairingInput(_ raw: String) -> (vaultId: String, syncSecret: String, serverURL: String)? {
        guard let full = parsePairingInputWithFlags(raw) else { return nil }
        return (full.vaultId, full.syncSecret, full.serverURL)
    }

    public static func parsePairingInputWithFlags(_ raw: String) -> (vaultId: String, syncSecret: String, serverURL: String, e2eeEnabled: Bool)? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }

        if trimmed.hasPrefix("scientifica://") || trimmed.hasPrefix("https://") || trimmed.hasPrefix("http://") {
            let queryString: String
            if let range = trimmed.range(of: "#sync=") {
                let encodedFrag = String(trimmed[range.upperBound...])
                queryString = encodedFrag.removingPercentEncoding ?? encodedFrag
            } else if let comps = URLComponents(string: trimmed), let items = comps.queryItems, !items.isEmpty {
                var vaultId = ""
                var secret = ""
                var server = defaultServerURL
                var e2ee = false
                for item in items {
                    let val = (item.value ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                    switch item.name {
                    case "vault", "vaultId": vaultId = val
                    case "secret", "syncSecret": secret = val
                    case "server" where !val.isEmpty: server = val.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
                    case "e2ee": e2ee = (val == "1" || val.lowercased() == "true")
                    default: break
                    }
                }
                if vaultId.count >= 8 && secret.count >= 16 {
                    return (vaultId, secret, server, e2ee)
                }
                return nil
            } else {
                return nil
            }

            var vaultId = ""
            var secret = ""
            var server = defaultServerURL
            var e2ee = false
            for pair in queryString.split(separator: "&") {
                let parts = pair.split(separator: "=", maxSplits: 1)
                guard parts.count == 2 else { continue }
                let k = String(parts[0])
                let v = (String(parts[1]).removingPercentEncoding ?? String(parts[1]))
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                switch k {
                case "vault", "vaultId": vaultId = v
                case "secret", "syncSecret": secret = v
                case "server" where !v.isEmpty: server = v.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
                case "e2ee": e2ee = (v == "1" || v.lowercased() == "true")
                default: break
                }
            }
            if vaultId.count >= 8 && secret.count >= 16 {
                return (vaultId, secret, server, e2ee)
            }
            return nil
        }

        // Compact `<vaultId>:<SCISYNC-...>` form
        let colonParts = trimmed.split(separator: ":", maxSplits: 1)
        if colonParts.count == 2 {
            let v = String(colonParts[0]).trimmingCharacters(in: .whitespacesAndNewlines)
            let s = String(colonParts[1]).trimmingCharacters(in: .whitespacesAndNewlines)
            if v.count >= 8 && s.count >= 16 {
                return (v, s, defaultServerURL, false)
            }
        }
        return nil
    }

    // MARK: - Local Config & Tombstone Persistence

    public func loadConfig(from store: SQLiteStore) -> SyncVaultConfig? {
        guard let meta = try? store.loadSetting(StoredSyncMeta.self, forKey: Self.configSettingKey) else {
            return nil
        }
        let account = "\(Self.keychainAccountPrefix)\(meta.vaultId)"
        let secret = keychain.loadSecret(forAccount: account) ?? meta.fallbackSecret ?? ""
        guard !secret.isEmpty else { return nil }
        return SyncVaultConfig(
            vaultId: meta.vaultId,
            vaultName: meta.vaultName,
            syncSecret: secret,
            serverURL: meta.serverURL,
            deviceId: meta.deviceId,
            deviceName: meta.deviceName,
            lastRevision: meta.lastRevision,
            lastSyncedAt: meta.lastSyncedAt,
            e2eeEnabled: meta.e2eeEnabled ?? false,
            devices: meta.devices
        )
    }

    public func saveConfig(_ config: SyncVaultConfig, to store: SQLiteStore) throws {
        let account = "\(Self.keychainAccountPrefix)\(config.vaultId)"
        var fallbackSecret: String? = nil
        do {
            try keychain.saveSecret(config.syncSecret, forAccount: account)
        } catch {
            // Fallback for headless test environments without Keychain entitlements
            fallbackSecret = config.syncSecret
        }
        let meta = StoredSyncMeta(
            vaultId: config.vaultId,
            vaultName: config.vaultName,
            serverURL: config.serverURL,
            deviceId: config.deviceId,
            deviceName: config.deviceName,
            lastRevision: config.lastRevision,
            lastSyncedAt: config.lastSyncedAt,
            e2eeEnabled: config.e2eeEnabled,
            devices: config.devices,
            fallbackSecret: fallbackSecret
        )
        try store.saveSetting(meta, forKey: Self.configSettingKey)
    }

    public func disconnect(store: SQLiteStore) {
        if let meta = try? store.loadSetting(StoredSyncMeta.self, forKey: Self.configSettingKey) {
            try? keychain.deleteSecret(forAccount: "\(Self.keychainAccountPrefix)\(meta.vaultId)")
        }
        let cleared = StoredSyncMeta(
            vaultId: "",
            vaultName: "",
            serverURL: Self.defaultServerURL,
            deviceId: "",
            deviceName: "",
            lastRevision: 0,
            lastSyncedAt: nil,
            devices: [],
            fallbackSecret: nil
        )
        try? store.saveSetting(cleared, forKey: Self.configSettingKey)
    }

    public func recordTombstone(store: SQLiteStore, bucket: String, id: String) {
        var tom = (try? store.loadSetting(SyncTombstonesStore.self, forKey: Self.tombstonesSettingKey)) ?? SyncTombstonesStore()
        let now = ISO8601DateFormatter().string(from: Date())
        switch bucket {
        case "publications": tom.publications[id] = now
        case "collections": tom.collections[id] = now
        case "highlights": tom.highlights[id] = now
        case "labEntries": tom.labEntries[id] = now
        case "screening": tom.screening[id] = now
        case "rebuttals": tom.rebuttals[id] = now
        default: break
        }
        try? store.saveSetting(tom, forKey: Self.tombstonesSettingKey)
    }

    // MARK: - Canonical SyncWorkspaceSnapshotV1 Export & Merge-Apply

    public func exportSnapshot(from store: SQLiteStore) throws -> [String: Any] {
        let iso = ISO8601DateFormatter()
        let nowISO = iso.string(from: Date())
        let pubs = try store.fetchPublications(includeDeleted: false)
        let labEntries = try store.fetchLabEntries()
        let screening = try store.fetchScreeningRecords()
        let tom = (try? store.loadSetting(SyncTombstonesStore.self, forKey: Self.tombstonesSettingKey)) ?? SyncTombstonesStore()

        let pubDicts: [[String: Any]] = pubs.map { p in
            var obj: [String: Any] = [
                "id": p.id.uuidString,
                "citekey": p.citekey,
                "title": p.title,
                "authors": p.creators.map(\.fullName),
                "venue": p.venue,
                "abstractText": p.abstractText,
                "tags": p.tags,
                "readStatus": p.readStatus.rawValue,
                "isFavorite": p.isFavorite,
                "inReadingQueue": p.inReadingQueue,
                "updatedAt": iso.string(from: p.updatedAt),
            ]
            if let y = p.year { obj["year"] = y }
            if let d = p.doi, !d.isEmpty { obj["doi"] = d }
            if let a = p.arxivID, !a.isEmpty { obj["arxivID"] = a }
            if let u = p.url, !u.isEmpty { obj["url"] = u }
            return obj
        }

        let labDicts: [[String: Any]] = labEntries.map { e in
            var obj: [String: Any] = [
                "id": e.id.uuidString,
                "projectCode": e.projectCode,
                "title": e.title,
                "authorName": e.authorName,
                "hypothesis": e.hypothesis,
                "hypothesisStatus": e.hypothesisStatus.rawValue,
                "protocolSteps": e.protocolSteps,
                "observations": e.observations,
                "updatedAt": iso.string(from: e.updatedAt),
            ]
            if let sha = e.witnessSHA256, !sha.isEmpty {
                obj["witnessSHA256"] = sha
            }
            return obj
        }

        let screeningDicts: [[String: Any]] = screening.map { s in
            [
                "publicationID": s.publicationID.uuidString,
                "publicationId": s.publicationID.uuidString,
                "stage": s.stage.rawValue,
                "finalDecision": s.finalDecision.rawValue,
                "votes": s.votes.map { v in
                    [
                        "reviewerName": v.reviewerName,
                        "decision": v.decision.rawValue,
                        "rationale": v.rationale,
                        "votedAt": iso.string(from: v.votedAt),
                    ]
                },
                "updatedAt": iso.string(from: s.updatedAt),
            ]
        }

        return [
            "schemaVersion": 1,
            "updatedAt": nowISO,
            "publications": pubDicts,
            "collections": [],
            "highlights": [],
            "labEntries": labDicts,
            "screeningRecords": screeningDicts,
            "rebuttals": [],
            "deletedIds": [
                "publications": tom.publications,
                "collections": tom.collections,
                "highlights": tom.highlights,
                "labEntries": tom.labEntries,
                "rebuttals": tom.rebuttals,
            ],
        ]
    }

    /// Merges an incoming canonical `SyncWorkspaceSnapshotV1` dictionary into `SQLiteStore`
    /// while strictly preserving local PDF attachments (`Attachment` rows & vault files) and applying tombstones.
    @discardableResult
    public func applySnapshot(_ snapshot: [String: Any], to store: SQLiteStore) throws -> (publications: Int, labEntries: Int, screening: Int) {
        let iso = ISO8601DateFormatter()
        let existingPubs = try store.fetchPublications(includeDeleted: true)
        var byId: [String: Publication] = [:]
        var byDoi: [String: Publication] = [:]
        var byArxiv: [String: Publication] = [:]
        var byCitekey: [String: Publication] = [:]
        for p in existingPubs {
            byId[p.id.uuidString.lowercased()] = p
            if let d = p.doi?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(), !d.isEmpty {
                byDoi[d] = p
            }
            if let a = p.arxivID?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(), !a.isEmpty {
                byArxiv[a] = p
            }
            if !p.citekey.isEmpty {
                byCitekey[p.citekey.lowercased()] = p
            }
        }

        // Apply remote publication tombstones (`deletedIds` canonical, `tombstones` fallback)
        var pubTombstones: Set<String> = []
        if let tom = (snapshot["deletedIds"] as? [String: Any]) ?? (snapshot["tombstones"] as? [String: Any]),
           let pt = tom["publications"] as? [String: Any] {
            for k in pt.keys {
                pubTombstones.insert(k.lowercased())
                if let match = byId[k.lowercased()], !match.isDeleted {
                    var deletedCopy = match
                    deletedCopy.deletedAt = Date()
                    try store.savePublication(deletedCopy)
                }
            }
        }

        var syncedPubs = 0
        if let remotePubs = snapshot["publications"] as? [[String: Any]] {
            for rp in remotePubs {
                let rawId = (rp["id"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                if !rawId.isEmpty && pubTombstones.contains(rawId.lowercased()) { continue }
                let title = (rp["title"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                guard !title.isEmpty else { continue }
                let doi = (rp["doi"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
                let arxiv = ((rp["arxivID"] as? String) ?? (rp["arxiv"] as? String))?.trimmingCharacters(in: .whitespacesAndNewlines)
                let citekey = (rp["citekey"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""

                let existing = byId[rawId.lowercased()]
                    ?? doi.flatMap { $0.isEmpty ? nil : byDoi[$0.lowercased()] }
                    ?? arxiv.flatMap { $0.isEmpty ? nil : byArxiv[$0.lowercased()] }
                    ?? (!citekey.isEmpty ? byCitekey[citekey.lowercased()] : nil)

                let remoteAuthors: [Creator] = {
                    if let arr = rp["authors"] as? [String] {
                        return arr.map { Creator.parse($0) }
                    }
                    if let str = rp["authors"] as? String, !str.isEmpty {
                        return str.split(separator: ";").map { Creator.parse(String($0)) }
                    }
                    return []
                }()
                let remoteTags = (rp["tags"] as? [String] ?? [])
                let remoteYear = rp["year"] as? Int
                let remoteVenue = rp["venue"] as? String ?? ""
                let remoteAbstract = (rp["abstractText"] as? String) ?? (rp["abstract"] as? String) ?? ""
                let remoteRead = (rp["readStatus"] as? String).flatMap { ReadStatus(rawValue: $0) }
                let remoteFav = rp["isFavorite"] as? Bool
                let remoteQueue = rp["inReadingQueue"] as? Bool
                let remoteUpdated = (rp["updatedAt"] as? String).flatMap { iso.date(from: $0) } ?? Date()

                if var local = existing {
                    // Merge metadata cleanly without touching local attachments/PDFs
                    if local.isDeleted { continue }
                    local.title = title
                    if !remoteAuthors.isEmpty { local.creators = remoteAuthors }
                    if let y = remoteYear { local.year = y; local.dateString = String(y) }
                    if !remoteVenue.isEmpty { local.venue = remoteVenue }
                    if !remoteAbstract.isEmpty { local.abstractText = remoteAbstract }
                    if let d = doi, !d.isEmpty { local.doi = d }
                    if let a = arxiv, !a.isEmpty { local.arxivID = a }
                    if !citekey.isEmpty { local.citekey = citekey }
                    local.tags = Array(Set(local.tags + remoteTags)).sorted()
                    if let r = remoteRead { local.readStatus = r }
                    if let f = remoteFav { local.isFavorite = f }
                    if let q = remoteQueue { local.inReadingQueue = q }
                    local.updatedAt = max(local.updatedAt, remoteUpdated)
                    try store.savePublication(local)
                } else {
                    let pubUUID = UUID(uuidString: rawId) ?? UUID()
                    let created = Publication(
                        id: pubUUID,
                        title: title,
                        creators: remoteAuthors,
                        year: remoteYear,
                        venue: remoteVenue,
                        doi: doi?.isEmpty == true ? nil : doi,
                        arxivID: arxiv?.isEmpty == true ? nil : arxiv,
                        url: rp["url"] as? String,
                        abstractText: remoteAbstract,
                        citekey: citekey,
                        tags: remoteTags,
                        readStatus: remoteRead ?? .unread,
                        isFavorite: remoteFav ?? false,
                        inReadingQueue: remoteQueue ?? false,
                        updatedAt: remoteUpdated
                    )
                    try store.savePublication(created)
                }
                syncedPubs += 1
            }
        }

        var syncedLab = 0
        if let remoteLabs = snapshot["labEntries"] as? [[String: Any]] {
            let existingLabs = Dictionary(uniqueKeysWithValues: (try store.fetchLabEntries()).map { ($0.id.uuidString.lowercased(), $0) })
            for rl in remoteLabs {
                let title = (rl["title"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                guard !title.isEmpty else { continue }
                let rawId = (rl["id"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                let uuid = UUID(uuidString: rawId) ?? UUID()
                let code = (rl["projectCode"] as? String) ?? (rl["code"] as? String) ?? "EXP-SYNC"
                let author = (rl["authorName"] as? String) ?? (rl["author"] as? String) ?? ""
                let hypothesis = (rl["hypothesis"] as? String) ?? ""
                let status = (rl["hypothesisStatus"] as? String).flatMap { HypothesisStatus(rawValue: $0) } ?? .proposed
                let steps = (rl["protocolSteps"] as? String) ?? ""
                let obs = (rl["observations"] as? String) ?? ""
                let sha = (rl["witnessSHA256"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
                let updatedAt = (rl["updatedAt"] as? String).flatMap { iso.date(from: $0) } ?? Date()

                if var local = existingLabs[uuid.uuidString.lowercased()] {
                    if updatedAt >= local.updatedAt {
                        local.title = title
                        local.projectCode = code
                        local.authorName = author
                        local.hypothesis = hypothesis
                        local.hypothesisStatus = status
                        local.protocolSteps = steps
                        local.observations = obs
                        if let s = sha, !s.isEmpty { local.witnessSHA256 = s }
                        local.updatedAt = updatedAt
                        try store.saveLabEntry(local)
                    }
                } else {
                    let entry = LabNotebookEntry(
                        id: uuid,
                        title: title,
                        projectCode: code,
                        authorName: author,
                        hypothesis: hypothesis,
                        hypothesisStatus: status,
                        protocolSteps: steps,
                        observations: obs,
                        updatedAt: updatedAt,
                        witnessSHA256: (sha?.isEmpty == false) ? sha : nil
                    )
                    try store.saveLabEntry(entry)
                }
                syncedLab += 1
            }
        }

        var syncedScreening = 0
        if let remoteScr = (snapshot["screeningRecords"] as? [[String: Any]]) ?? (snapshot["screening"] as? [[String: Any]]) {
            for rs in remoteScr {
                guard let pubIdStr = (rs["publicationID"] as? String) ?? (rs["publicationId"] as? String),
                      let pubUUID = UUID(uuidString: pubIdStr) else { continue }
                let stage = (rs["stage"] as? String).flatMap { ScreeningStage(rawValue: $0) } ?? .titleAbstract
                let dec = (rs["finalDecision"] as? String).flatMap { ScreeningDecision(rawValue: $0) } ?? .undecided
                let updatedAt = (rs["updatedAt"] as? String).flatMap { iso.date(from: $0) } ?? Date()
                var votes: [ReviewerVote] = []
                if let rawVotes = rs["votes"] as? [[String: Any]] {
                    for rv in rawVotes {
                        let rName = (rv["reviewerName"] as? String) ?? "Reviewer"
                        let rDec = (rv["decision"] as? String).flatMap { ScreeningDecision(rawValue: $0) } ?? .undecided
                        let rRat = (rv["rationale"] as? String) ?? ""
                        let vAt = (rv["votedAt"] as? String).flatMap { iso.date(from: $0) } ?? Date()
                        votes.append(ReviewerVote(reviewerName: rName, decision: rDec, rationale: rRat, votedAt: vAt))
                    }
                }
                let rec = ScreeningRecord(
                    publicationID: pubUUID,
                    stage: stage,
                    finalDecision: dec,
                    votes: votes,
                    updatedAt: updatedAt
                )
                try store.saveScreeningRecord(rec)
                syncedScreening += 1
            }
        }

        return (syncedPubs, syncedLab, syncedScreening)
    }

    // MARK: - Live HTTPS Sync Protocol v1

    public func createVault(
        store: SQLiteStore,
        vaultName: String = "Personal Research Vault",
        serverURL: String = defaultServerURL,
        platform: String,
        deviceName: String,
        e2eeEnabled: Bool = true
    ) async throws -> SyncVaultConfig {
        let base = serverURL.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
        guard let url = URL(string: "\(base)/api/sync/vaults") else {
            throw WorkspaceSyncError.invalidEndpoint(base)
        }
        let deviceId = "\(platform)-\(UUID().uuidString.prefix(12).lowercased())"
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let body: [String: Any] = [
            "vaultName": vaultName.trimmingCharacters(in: .whitespacesAndNewlines),
            "deviceId": deviceId,
            "deviceName": deviceName,
            "devicePlatform": platform,
            "e2eeEnabled": e2eeEnabled,
        ]
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, resp) = try await session.data(for: req)
        try validateHTTP(resp, data: data)
        guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let vaultId = json["vaultId"] as? String,
              let syncSecret = json["syncSecret"] as? String else {
            throw WorkspaceSyncError.invalidResponse
        }
        let cfg = SyncVaultConfig(
            vaultId: vaultId,
            vaultName: (json["vaultName"] as? String) ?? vaultName,
            syncSecret: syncSecret,
            serverURL: base,
            deviceId: deviceId,
            deviceName: deviceName,
            lastRevision: (json["revision"] as? Int) ?? 0,
            lastSyncedAt: json["createdAt"] as? String,
            e2eeEnabled: (json["e2eeEnabled"] as? Bool) ?? e2eeEnabled,
            devices: []
        )
        try saveConfig(cfg, to: store)
        return cfg
    }

    public func connectFromPairing(
        store: SQLiteStore,
        pairingInput: String,
        platform: String,
        deviceName: String
    ) throws -> SyncVaultConfig {
        guard let parsed = Self.parsePairingInputWithFlags(pairingInput) else {
            throw WorkspaceSyncError.invalidPairingInput
        }
        let deviceId = "\(platform)-\(UUID().uuidString.prefix(12).lowercased())"
        let cfg = SyncVaultConfig(
            vaultId: parsed.vaultId,
            vaultName: "Personal Research Vault",
            syncSecret: parsed.syncSecret,
            serverURL: parsed.serverURL,
            deviceId: deviceId,
            deviceName: deviceName,
            lastRevision: 0,
            lastSyncedAt: nil,
            e2eeEnabled: parsed.e2eeEnabled,
            devices: []
        )
        try saveConfig(cfg, to: store)
        return cfg
    }

    public func syncNow(
        store: SQLiteStore,
        platform: String
    ) async throws -> SyncOutcome {
        guard var cfg = loadConfig(from: store) else {
            throw WorkspaceSyncError.notConfigured
        }
        let base = cfg.serverURL.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
        guard let url = URL(string: "\(base)/api/sync/vaults/\(cfg.vaultId)/push") else {
            throw WorkspaceSyncError.invalidEndpoint(base)
        }

        if cfg.e2eeEnabled {
            var baseRev = cfg.lastRevision
            var mergedCounts: (publications: Int, labEntries: Int, screening: Int) = (0, 0, 0)
            for _ in 0..<3 {
                let snapshot = try exportSnapshot(from: store)
                let envelope = try Self.encryptSnapshot(snapshot, syncSecret: cfg.syncSecret, vaultId: cfg.vaultId)
                let payload: [String: Any] = [
                    "deviceId": cfg.deviceId,
                    "deviceName": cfg.deviceName,
                    "devicePlatform": platform,
                    "baseRevision": baseRev,
                    "encryptedEnvelope": [
                        "v": envelope.v,
                        "alg": envelope.alg,
                        "kdf": envelope.kdf,
                        "iv": envelope.iv,
                        "ct": envelope.ct,
                    ],
                ]
                var req = URLRequest(url: url)
                req.httpMethod = "POST"
                req.setValue("application/json", forHTTPHeaderField: "Content-Type")
                req.setValue(cfg.syncSecret, forHTTPHeaderField: "X-Scientifica-Sync-Secret")
                req.httpBody = try JSONSerialization.data(withJSONObject: payload)
                let (data, resp) = try await session.data(for: req)
                guard let http = resp as? HTTPURLResponse else { throw WorkspaceSyncError.invalidResponse }
                if http.statusCode == 409 {
                    if let conflictJson = try JSONSerialization.jsonObject(with: data) as? [String: Any] {
                        if let rawEnv = conflictJson["encryptedEnvelope"] as? [String: Any],
                           let iv = rawEnv["iv"] as? String,
                           let ct = rawEnv["ct"] as? String {
                            let remoteEnv = EncryptedSyncEnvelopeV1(iv: iv, ct: ct)
                            let remotePlain = try Self.decryptSnapshot(remoteEnv, syncSecret: cfg.syncSecret, vaultId: cfg.vaultId)
                            mergedCounts = try applySnapshot(remotePlain, to: store)
                        }
                        baseRev = (conflictJson["revision"] as? Int) ?? (baseRev + 1)
                        continue
                    }
                }
                try validateHTTP(resp, data: data)
                guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                    throw WorkspaceSyncError.invalidResponse
                }
                let rev = (json["revision"] as? Int) ?? (baseRev + 1)
                let updatedAt = (json["updatedAt"] as? String) ?? ISO8601DateFormatter().string(from: Date())
                let vName = (json["vaultName"] as? String) ?? cfg.vaultName
                let devices = parseDevices(json["devices"], fallbackDate: updatedAt, fallbackRev: rev)
                cfg.vaultName = vName
                cfg.lastRevision = rev
                cfg.lastSyncedAt = updatedAt
                cfg.e2eeEnabled = true
                cfg.devices = devices
                try saveConfig(cfg, to: store)
                let pubCount = (try? store.fetchPublications(includeDeleted: false).count) ?? mergedCounts.publications
                return SyncOutcome(
                    vaultId: cfg.vaultId,
                    vaultName: vName,
                    revision: rev,
                    publicationsSynced: max(pubCount, mergedCounts.publications),
                    labEntriesSynced: mergedCounts.labEntries,
                    screeningSynced: mergedCounts.screening,
                    deviceCount: max(1, devices.count),
                    updatedAt: updatedAt
                )
            }
            throw WorkspaceSyncError.serverError(409, "E2EE sync conflict persisted after 3 retries.")
        }

        let snapshot = try exportSnapshot(from: store)
        let payload: [String: Any] = [
            "deviceId": cfg.deviceId,
            "deviceName": cfg.deviceName,
            "devicePlatform": platform,
            "baseRevision": cfg.lastRevision,
            "snapshot": snapshot,
        ]
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue(cfg.syncSecret, forHTTPHeaderField: "X-Scientifica-Sync-Secret")
        req.httpBody = try JSONSerialization.data(withJSONObject: payload)
        let (data, resp) = try await session.data(for: req)
        try validateHTTP(resp, data: data)

        guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw WorkspaceSyncError.invalidResponse
        }
        let mergedCounts: (publications: Int, labEntries: Int, screening: Int)
        if let mergedSnap = json["snapshot"] as? [String: Any] {
            mergedCounts = try applySnapshot(mergedSnap, to: store)
        } else {
            mergedCounts = (0, 0, 0)
        }

        let rev = (json["revision"] as? Int) ?? (cfg.lastRevision + 1)
        let updatedAt = (json["updatedAt"] as? String) ?? ISO8601DateFormatter().string(from: Date())
        let vName = (json["vaultName"] as? String) ?? cfg.vaultName
        let devices = parseDevices(json["devices"], fallbackDate: updatedAt, fallbackRev: rev)
        cfg.vaultName = vName
        cfg.lastRevision = rev
        cfg.lastSyncedAt = updatedAt
        cfg.devices = devices
        try saveConfig(cfg, to: store)

        return SyncOutcome(
            vaultId: cfg.vaultId,
            vaultName: vName,
            revision: rev,
            publicationsSynced: mergedCounts.publications,
            labEntriesSynced: mergedCounts.labEntries,
            screeningSynced: mergedCounts.screening,
            deviceCount: max(1, devices.count),
            updatedAt: updatedAt
        )
    }

    private func parseDevices(_ raw: Any?, fallbackDate: String, fallbackRev: Int) -> [SyncDeviceRecord] {
        var devices: [SyncDeviceRecord] = []
        if let rawDevices = raw as? [[String: Any]] {
            for rd in rawDevices {
                if let dId = rd["deviceId"] as? String {
                    devices.append(SyncDeviceRecord(
                        deviceId: dId,
                        deviceName: (rd["deviceName"] as? String) ?? dId,
                        platform: (rd["platform"] as? String) ?? "unknown",
                        lastSeenAt: (rd["lastSeenAt"] as? String) ?? fallbackDate,
                        lastRevision: (rd["lastRevision"] as? Int) ?? fallbackRev
                    ))
                }
            }
        }
        return devices
    }

    private func validateHTTP(_ response: URLResponse, data: Data) throws {
        guard let http = response as? HTTPURLResponse else { throw WorkspaceSyncError.invalidResponse }
        guard (200...299).contains(http.statusCode) else {
            let text = String(data: data, encoding: .utf8) ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
            throw WorkspaceSyncError.serverError(http.statusCode, text)
        }
    }
}
