// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import CoreSpotlight
import Foundation
import Observation
import PDFKit
import ScientificaCore
import SwiftUI
import UIKit

@MainActor
@Observable
public final class MobileAppState {
    public let store: SQLiteStore
    public let vault: ManagedFileVault
    public let metadataService = ScholarlyMetadataService()
    public let collaborationService = CollaborationService()
    public let workspaceSyncService = WorkspaceSyncService()

    public var publications: [Publication] = []
    public var attachments: [Attachment] = []
    public var screeningRecords: [ScreeningRecord] = []
    public var labEntries: [LabNotebookEntry] = []
    public var labRooms: [LabRoom] = []
    public var activeSnapshot: RemoteRoomSnapshot? = nil
    public var syncVaultConfig: SyncVaultConfig? = nil
    public var reviewerName: String = "Mobile Researcher"
    public var statusMessage: String? = nil
    public var isBusy: Bool = false

    public init() {
        let fm = FileManager.default
        let docs = fm.urls(for: .documentDirectory, in: .userDomainMask).first ?? fm.temporaryDirectory
        let root = docs.appendingPathComponent("ScientificaMobile", isDirectory: true)
        try? fm.createDirectory(at: root, withIntermediateDirectories: true)
        let fallback = fm.temporaryDirectory.appendingPathComponent("ScientificaMobileFallback", isDirectory: true)
        try? fm.createDirectory(at: fallback, withIntermediateDirectories: true)
        if let openedStore = try? SQLiteStore(databaseURL: root.appendingPathComponent("library.sqlite")) {
            self.store = openedStore
        } else {
            self.store = try! SQLiteStore(databaseURL: fallback.appendingPathComponent("library-recovery.sqlite"))
            self.statusMessage = "Running in temporary recovery store (primary DB unavailable)."
        }
        if let openedVault = try? ManagedFileVault(vaultDirectory: root.appendingPathComponent("Vault", isDirectory: true)) {
            self.vault = openedVault
        } else {
            self.vault = try! ManagedFileVault(vaultDirectory: fallback.appendingPathComponent("Vault", isDirectory: true))
        }
        try? SampleLibrarySeeder.seedIfEmpty(store: store)
        reload()
    }

    public func reload() {
        publications = (try? store.fetchPublications(includeDeleted: false)) ?? []
        attachments = (try? store.fetchAttachments()) ?? []
        screeningRecords = (try? store.fetchScreeningRecords()) ?? []
        labEntries = (try? store.fetchLabEntries()) ?? []
        labRooms = (try? store.fetchLabRooms()) ?? []
        syncVaultConfig = workspaceSyncService.loadConfig(from: store)
        if let saved = try? store.loadSetting(String.self, forKey: "mobile_reviewer_name"), !saved.isEmpty {
            reviewerName = saved
        }
        ApplePlatformServices.indexPublicationsInSpotlight(publications)
    }

    public func resolveAndAdd(identifier: String) async {
        let trimmed = identifier.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        isBusy = true
        defer { isBusy = false }
        do {
            let hit = try await metadataService.resolve(identifier: trimmed)
            try store.savePublication(hit.publication)
            if let pdfURL = hit.openAccessPDFURL, let data = try? await metadataService.downloadPDF(from: pdfURL) {
                let (att, inspection) = try vault.storePDF(data: data, suggestedFilename: "\(hit.publication.citekey).pdf", publicationID: hit.publication.id)
                try store.saveAttachment(att)
                try store.indexPDFPages(attachmentID: att.id, publicationID: hit.publication.id, pages: inspection.pages)
            }
            reload()
            statusMessage = "Added '\(hit.publication.title.prefix(40))'"
        } catch {
            statusMessage = "Lookup failed: \(error.localizedDescription)"
        }
    }

    public func screeningRecord(for pubID: UUID) -> ScreeningRecord {
        screeningRecords.first(where: { $0.publicationID == pubID }) ?? ScreeningRecord(publicationID: pubID)
    }

    public func castPrismaVote(pubID: UUID, decision: ScreeningDecision, reason: ExclusionReason? = nil) {
        var rec = screeningRecord(for: pubID)
        rec.votes.removeAll { $0.reviewerName.caseInsensitiveCompare(reviewerName) == .orderedSame }
        rec.votes.append(ReviewerVote(reviewerName: reviewerName, decision: decision, exclusionReason: decision == .exclude ? (reason ?? .other) : nil))
        let distinctDecisions = Set(rec.votes.map(\.decision).filter { $0 != .undecided })
        if distinctDecisions.count == 1, let consensus = distinctDecisions.first {
            rec.finalDecision = consensus
            rec.finalExclusionReason = consensus == .exclude ? (reason ?? .other) : nil
            rec.stage = consensus == .include ? .included : (consensus == .exclude ? .excluded : .titleAbstract)
        } else {
            // Preserve dual-reviewer conflict for adjudication instead of silently clobbering
            rec.finalDecision = .undecided
            rec.stage = .titleAbstract
        }
        rec.updatedAt = Date()
        try? store.saveScreeningRecord(rec)
        reload()
    }

    public func createAndSaveLabEntry(title: String, hypothesis: String, observations: String, sealNow: Bool) {
        var entry = LabNotebookEntry(
            title: title.isEmpty ? "Bench Note \(labEntries.count + 1)" : title,
            projectCode: "MOB-\(String(format: "%03d", labEntries.count + 1))",
            authorName: reviewerName,
            hypothesis: hypothesis,
            observations: observations
        )
        if sealNow { entry.sealWitness() }
        try? store.saveLabEntry(entry)
        reload()
    }

    public func sealEntry(_ entry: LabNotebookEntry) {
        var copy = entry
        copy.sealWitness()
        try? store.saveLabEntry(copy)
        reload()
    }

    public func joinRoom(inviteCode: String) async {
        isBusy = true
        defer { isBusy = false }
        do {
            let room = try await collaborationService.joinRoom(inviteCode: inviteCode, memberName: reviewerName)
            try store.saveLabRoom(room)
            reload()
            activeSnapshot = try await collaborationService.fetchSnapshot(room: room)
            statusMessage = "Connected to '\(room.name)'"
        } catch {
            statusMessage = error.localizedDescription
        }
    }

    public func createPersonalSyncVault(name: String = "Personal Research Vault") async {
        isBusy = true
        defer { isBusy = false }
        do {
            let devName = UIDevice.current.name
            _ = try await workspaceSyncService.createVault(
                store: store,
                vaultName: name.isEmpty ? "Personal Research Vault" : name,
                platform: "ios",
                deviceName: devName
            )
            let out = try await workspaceSyncService.syncNow(store: store, platform: "ios")
            reload()
            statusMessage = "Created sync vault '\(out.vaultName)' · rev \(out.revision) (\(out.publicationsSynced) papers)"
        } catch {
            statusMessage = error.localizedDescription
        }
    }

    public func connectPersonalSyncVault(pairingInput: String) async {
        isBusy = true
        defer { isBusy = false }
        do {
            let devName = UIDevice.current.name
            _ = try workspaceSyncService.connectFromPairing(
                store: store,
                pairingInput: pairingInput,
                platform: "ios",
                deviceName: devName
            )
            let out = try await workspaceSyncService.syncNow(store: store, platform: "ios")
            reload()
            statusMessage = "Synced '\(out.vaultName)' · rev \(out.revision) (\(out.publicationsSynced) papers, \(out.deviceCount) devices)"
        } catch {
            statusMessage = error.localizedDescription
        }
    }

    public func syncPersonalWorkspaceNow() async {
        isBusy = true
        defer { isBusy = false }
        do {
            let out = try await workspaceSyncService.syncNow(store: store, platform: "ios")
            reload()
            statusMessage = "Synced '\(out.vaultName)' · rev \(out.revision) (\(out.publicationsSynced) papers, \(out.deviceCount) devices)"
        } catch {
            statusMessage = error.localizedDescription
        }
    }

    public func disconnectPersonalSyncVault() {
        workspaceSyncService.disconnect(store: store)
        reload()
        statusMessage = "Disconnected Cross-Device Sync on this device."
    }

    public func handleIncomingURL(_ url: URL) {
        if url.scheme?.lowercased() == "scientifica" {
            Task { await connectPersonalSyncVault(pairingInput: url.absoluteString) }
            return
        }
        let accessed = url.startAccessingSecurityScopedResource()
        defer { if accessed { url.stopAccessingSecurityScopedResource() } }
        let (ext, kind) = ScientificFileInspector.detectKind(for: url.lastPathComponent)
        if kind == .pdf {
            if let data = try? Data(contentsOf: url) {
                let title = url.deletingPathExtension().lastPathComponent
                let pub = Publication(title: title.isEmpty ? "Local PDF" : title, venue: "Local PDF")
                try? store.savePublication(pub)
                if let (att, inspection) = try? vault.storePDF(data: data, suggestedFilename: url.lastPathComponent, publicationID: pub.id) {
                    try? store.saveAttachment(att)
                    try? store.indexPDFPages(attachmentID: att.id, publicationID: pub.id, pages: inspection.pages)
                }
                reload()
                statusMessage = "Opened PDF '\(url.lastPathComponent)' locally."
            }
        } else if kind == .bibliography, let text = try? String(contentsOf: url, encoding: .utf8) {
            let pubs = ext == "ris" ? RISCodec.decode(text) : BibTeXCodec.decode(text)
            for p in pubs { try? store.savePublication(p) }
            reload()
            statusMessage = "Imported \(pubs.count) reference(s) from \(url.lastPathComponent)."
        } else if let summary = try? ScientificFileInspector.inspect(url: url) {
            statusMessage = summary.headline
        }
    }

    public func refreshRoom(_ room: LabRoom) async {
        isBusy = true
        defer { isBusy = false }
        do {
            activeSnapshot = try await collaborationService.fetchSnapshot(room: room)
            statusMessage = "Synced \(activeSnapshot?.publications.count ?? 0) papers"
        } catch {
            statusMessage = error.localizedDescription
        }
    }
}

@main
struct ScientificaMobileApp: App {
    @State private var state = MobileAppState()

    var body: some Scene {
        WindowGroup {
            MobileRootTabView(state: state)
                .tint(Color(uiColor: UIColor { traits in
                    traits.userInterfaceStyle == .dark
                        ? UIColor(red: 0.294, green: 0.612, blue: 0.961, alpha: 1.0)
                        : UIColor(red: 0.008, green: 0.396, blue: 0.863, alpha: 1.0)
                }))
                .onOpenURL { url in
                    state.handleIncomingURL(url)
                }
                .onContinueUserActivity(CSSearchableItemActionType) { activity in
                    if let pubID = ApplePlatformServices.extractPublicationID(from: activity),
                       let pub = state.publications.first(where: { $0.id == pubID }) {
                        state.statusMessage = "Spotlight: opened '\(pub.title.prefix(48))'"
                    }
                }
                .onContinueUserActivity(ApplePlatformServices.handoffActivityType) { activity in
                    if let pubID = ApplePlatformServices.extractPublicationID(from: activity),
                       let pub = state.publications.first(where: { $0.id == pubID }) {
                        state.statusMessage = "Handoff from Mac: '\(pub.title.prefix(48))'"
                    }
                }
        }
    }
}
