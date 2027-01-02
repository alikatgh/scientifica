// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import AppKit
import Foundation
import Observation
import PDFKit
import ScientificaCore
import SwiftUI

public enum SidebarDestination: Hashable, Sendable {
    case allPapers
    case favorites
    case readingQueue
    case recentlyRead
    case unfiled
    case duplicates
    case trash
    case collection(UUID)
    case savedSearch(UUID)
    case feed(UUID)
    case prismaReview
    case labNotebook
    case statsWorkbench
    case peerReview
    case collaboration
    case scientificToolkit

    public var isResearchStudio: Bool {
        switch self {
        case .prismaReview, .labNotebook, .statsWorkbench, .peerReview, .collaboration, .scientificToolkit:
            return true
        default:
            return false
        }
    }
}

public enum LibraryDisplayMode: String, CaseIterable, Identifiable, Sendable {
    case table = "List"
    case evidenceMatrix = "Evidence Matrix"
    public var id: String { rawValue }
}

public struct OpenDocumentTab: Identifiable, Hashable, Sendable {
    public var id: UUID
    public var publicationID: UUID
    public var attachmentID: UUID
    public var title: String
    public var kind: AttachmentKind
    public var isPinned: Bool

    public init(
        id: UUID = UUID(),
        publicationID: UUID,
        attachmentID: UUID,
        title: String,
        kind: AttachmentKind,
        isPinned: Bool = false
    ) {
        self.id = id
        self.publicationID = publicationID
        self.attachmentID = attachmentID
        self.title = title
        self.kind = kind
        self.isPinned = isPinned
    }
}

public enum ActiveSheet: Identifiable, Hashable {
    case addByIdentifier
    case newPublication
    case advancedSearch(SavedSearch?)
    case citations([UUID])
    case duplicatesMerge
    case manuscriptScan
    case workspaceManager
    case importWizard
    case feedManager
    case newCollection(parentID: UUID?)

    public var id: String {
        switch self {
        case .addByIdentifier: return "addByIdentifier"
        case .newPublication: return "newPublication"
        case .advancedSearch(let s): return "advancedSearch-\(s?.id.uuidString ?? "new")"
        case .citations: return "citations"
        case .duplicatesMerge: return "duplicatesMerge"
        case .manuscriptScan: return "manuscriptScan"
        case .workspaceManager: return "workspaceManager"
        case .importWizard: return "importWizard"
        case .feedManager: return "feedManager"
        case .newCollection(let p): return "newCollection-\(p?.uuidString ?? "root")"
        }
    }
}

public struct PDFJumpTarget: Equatable, Sendable {
    public var token: UUID = UUID()
    public var attachmentID: UUID
    public var pageIndex: Int
}

@MainActor
@Observable
public final class AppState {
    // Core Services
    public let store: SQLiteStore
    public let vault: ManagedFileVault
    public let metadataService: ScholarlyMetadataService
    public let referenceEngine: ReferenceRetrievalEngine
    public let aiService: AIChatService
    public let keychain: KeychainService
    public let collaborationService: CollaborationService
    public let workspaceSyncService: WorkspaceSyncService

    // Domain Data
    public var publications: [Publication] = []
    public var collections: [ResearchCollection] = []
    public var savedSearches: [SavedSearch] = []
    public var attachments: [Attachment] = []
    public var annotationsByAttachment: [UUID: [PDFAnnotationRecord]] = [:]
    public var notes: [ResearchNote] = []
    public var referencesByPub: [UUID: [ReferenceEntry]] = [:]
    public var feeds: [LiteratureFeed] = []
    public var workspacePresets: [WorkspacePreset] = []
    public var activePreset: WorkspacePreset = WorkspacePreset.builtInPresets[0]
    public var chatSessions: [ChatSession] = []
    public var usageLedger: [UsageLedgerEntry] = []
    public var indexStats: FullTextIndexStats = FullTextIndexStats()

    // Research Studio & Collaboration State (v1.1)
    public var screeningRecords: [ScreeningRecord] = []
    public var labEntries: [LabNotebookEntry] = []
    public var rebuttalProjects: [RebuttalProject] = []
    public var labRooms: [LabRoom] = []
    public var discussionComments: [PaperDiscussionComment] = []
    public var activeRoomSnapshot: RemoteRoomSnapshot? = nil
    public var isSyncingRoom: Bool = false
    public var syncVaultConfig: SyncVaultConfig? = nil
    public var isSyncingVault: Bool = false
    public var activeReviewerName: String = {
        let full = NSFullUserName().trimmingCharacters(in: .whitespacesAndNewlines)
        return full.isEmpty ? "Reviewer 1" : full
    }()
    public var activeReviewerORCID: String = ""

    // Navigation & Selection
    public var sidebarDestination: SidebarDestination = .allPapers
    public var selectedTag: String? = nil
    public var quickSearchQuery: String = ""
    public var searchScope: SearchScope = .allFieldsAndTags
    public var ftsMatchIDs: Set<UUID> = []
    public var selectedPublicationIDs: Set<UUID> = []
    public var activeInspectorTab: InspectorPaneTab = .info
    public var showSidebar: Bool = true
    public var showInspector: Bool = true
    public var showTagBar: Bool = true
    public var readerFlowMode: ReaderFlowMode = .verticalContinuous
    public var readerZoomMode: ReaderZoomMode = .fitWidth
    public var splitComparisonEnabled: Bool = false
    public var density: DensityMode = .balanced
    public var defaultCitationStyle: CitationStyle = .apa7
    public var citeCommandFormat: CiteCommandFormat = .latexCite
    public var libraryDisplayMode: LibraryDisplayMode = .table
    public var citedByByPub: [UUID: [DiscoveryHit]] = [:]
    public var isLoadingCitedBy: Bool = false
    public var isCheckingIntegrity: Bool = false
    public var liveBibSyncPathDisplay: String? = nil
    private var liveBibSyncBookmark: Data? = nil

    // Multi-Tab Document State
    public var openTabs: [OpenDocumentTab] = []
    /// nil means the Library tab is active.
    public var activeTabID: UUID? = nil
    public var secondaryTabID: UUID? = nil
    public var pendingPDFJump: PDFJumpTarget? = nil
    public var activePDFSelectedText: String = ""
    public var activePDFCurrentPage: Int = 1

    // Reference Retrieval State
    public var isRetrievingReferences: Bool = false
    public var referenceProgress: ReferenceRetrievalProgress? = nil
    private var retrievalTask: Task<Void, Never>?

    // AI Chat & Connections State
    public var aiConfig: AIProviderConfiguration = AIProviderConfiguration(provider: .anthropic)
    public var availableModels: [AIModelOption] = AIProviderKind.anthropic.defaultModels
    public var stagedContext: [StagedContextItem] = []
    public var activeChatSessionID: UUID? = nil
    public var chatDraft: String = ""
    public var streamingReply: String = ""
    public var isAskingAI: Bool = false
    public var aiError: String? = nil
    private var askTask: Task<Void, Never>?

    // Discovery State
    public var discoveryQuery: String = ""
    public var discoveryHits: [DiscoveryHit] = []
    public var isSearchingDiscovery: Bool = false

    // UI Status & Sheets
    public var activeSheet: ActiveSheet? = nil
    public var showCommandPalette: Bool = false
    public var selectedToolkitTab: String = "chemistry"
    public var statusBanner: String? = nil

    public init(baseDirectory: URL? = nil) {
        let fm = FileManager.default
        let rootDir: URL = {
            if let baseDirectory { return baseDirectory }
            let appSupport = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
                ?? fm.temporaryDirectory
            return appSupport.appendingPathComponent("Scientifica", isDirectory: true)
        }()
        try? fm.createDirectory(at: rootDir, withIntermediateDirectories: true)

        let fallbackRoot = fm.temporaryDirectory.appendingPathComponent("ScientificaFallback", isDirectory: true)
        try? fm.createDirectory(at: fallbackRoot, withIntermediateDirectories: true)

        if let openedStore = try? SQLiteStore(databaseURL: rootDir.appendingPathComponent("library.sqlite")) {
            self.store = openedStore
        } else {
            self.store = try! SQLiteStore(databaseURL: fallbackRoot.appendingPathComponent("library-recovery.sqlite"))
            self.statusBanner = "Primary library database could not be opened — running in temporary recovery store."
        }
        if let openedVault = try? ManagedFileVault(vaultDirectory: rootDir.appendingPathComponent("Vault", isDirectory: true)) {
            self.vault = openedVault
        } else {
            self.vault = try! ManagedFileVault(vaultDirectory: fallbackRoot.appendingPathComponent("Vault", isDirectory: true))
        }
        self.metadataService = ScholarlyMetadataService()
        self.referenceEngine = ReferenceRetrievalEngine(metadataService: metadataService, store: store, vault: vault)
        self.aiService = AIChatService()
        self.keychain = KeychainService()
        self.collaborationService = CollaborationService()
        self.workspaceSyncService = WorkspaceSyncService(keychain: self.keychain)

        try? SampleLibrarySeeder.seedIfEmpty(store: store)
        loadAllData()
    }

    public func loadAllData() {
        do {
            publications = try store.fetchPublications(includeDeleted: true)
            collections = try store.fetchCollections(includeDeleted: false)
            savedSearches = try store.fetchSavedSearches()
            attachments = try store.fetchAttachments()
            notes = try store.fetchNotes()
            feeds = try store.fetchFeeds()
            chatSessions = try store.fetchChatSessions()
            usageLedger = try store.fetchUsageLedger()
            indexStats = try store.fullTextStats()
            screeningRecords = try store.fetchScreeningRecords()
            labEntries = try store.fetchLabEntries()
            syncVaultConfig = workspaceSyncService.loadConfig(from: store)
            rebuttalProjects = try store.fetchRebuttalProjects()
            labRooms = try store.fetchLabRooms()
            discussionComments = try store.fetchDiscussionComments()
            if let savedReviewer = try store.loadSetting(String.self, forKey: "active_reviewer_name"), !savedReviewer.isEmpty {
                activeReviewerName = savedReviewer
            }
            if let savedORCID = try store.loadSetting(String.self, forKey: "active_reviewer_orcid") {
                activeReviewerORCID = savedORCID
            }

            let customPresets = try store.fetchWorkspacePresets()
            workspacePresets = WorkspacePreset.builtInPresets + customPresets.filter { !$0.isBuiltIn }
            if let savedConfig = try store.loadSetting(AIProviderConfiguration.self, forKey: "ai_provider_config") {
                aiConfig = savedConfig
                availableModels = savedConfig.provider.defaultModels
            }
            if let savedStyle = try store.loadSetting(CitationStyle.self, forKey: "default_citation_style") {
                defaultCitationStyle = savedStyle
            }
            if let savedCiteFmt = try store.loadSetting(CiteCommandFormat.self, forKey: "cite_command_format") {
                citeCommandFormat = savedCiteFmt
            }
            if let bibBookmark = try store.loadSetting(Data.self, forKey: "live_bib_sync_bookmark") {
                liveBibSyncBookmark = bibBookmark
                liveBibSyncPathDisplay = try store.loadSetting(String.self, forKey: "live_bib_sync_name")
            }
            if let savedPresetID = try store.loadSetting(UUID.self, forKey: "active_workspace_preset_id"),
               let found = workspacePresets.first(where: { $0.id == savedPresetID }) {
                applyWorkspacePreset(found, persist: false)
            }
            if selectedPublicationIDs.isEmpty, let first = activePublications.first {
                selectedPublicationIDs = [first.id]
            }
            if activeChatSessionID == nil, let firstChat = chatSessions.first {
                activeChatSessionID = firstChat.id
            }
        } catch {
            statusBanner = "Error loading library: \(error.localizedDescription)"
        }
    }

    // MARK: - Computed Views

    public var activePublications: [Publication] {
        publications.filter { !$0.isDeleted }
    }

    public var trashedPublications: [Publication] {
        publications.filter(\.isDeleted)
    }

    public var duplicateGroups: [DuplicateGroup] {
        DuplicateDetector.findDuplicates(in: publications)
    }

    public var allTags: [(name: String, count: Int)] {
        var counts: [String: Int] = [:]
        for pub in activePublications {
            for tag in pub.tags {
                counts[tag, default: 0] += 1
            }
        }
        return counts.map { ($0.key, $0.value) }.sorted { $0.0.localizedCaseInsensitiveCompare($1.0) == .orderedAscending }
    }

    public var primaryPublication: Publication? {
        if let activeTab = activeTab,
           let pub = publications.first(where: { $0.id == activeTab.publicationID }) {
            return pub
        }
        guard let id = selectedPublicationIDs.first else { return nil }
        return publications.first(where: { $0.id == id })
    }

    public var activeTab: OpenDocumentTab? {
        guard let activeTabID else { return nil }
        return openTabs.first(where: { $0.id == activeTabID })
    }

    public var secondaryTab: OpenDocumentTab? {
        guard let secondaryTabID else { return nil }
        return openTabs.first(where: { $0.id == secondaryTabID })
    }

    public var filteredPublications: [Publication] {
        var base: [Publication]
        switch sidebarDestination {
        case .allPapers:
            base = activePublications
        case .favorites:
            base = activePublications.filter(\.isFavorite)
        case .readingQueue:
            base = activePublications.filter(\.inReadingQueue)
        case .recentlyRead:
            base = activePublications.filter { $0.lastOpenedAt != nil }
                .sorted { ($0.lastOpenedAt ?? .distantPast) > ($1.lastOpenedAt ?? .distantPast) }
        case .unfiled:
            base = activePublications.filter { $0.collectionIDs.isEmpty }
        case .duplicates:
            let dupIDs = Set(duplicateGroups.flatMap(\.publicationIDs))
            base = activePublications.filter { dupIDs.contains($0.id) }
        case .trash:
            base = trashedPublications
        case .collection(let cid):
            let descendantIDs = collectDescendantCollectionIDs(root: cid)
            base = activePublications.filter { !descendantIDs.isDisjoint(with: $0.collectionIDs) }
        case .savedSearch(let sid):
            if let search = savedSearches.first(where: { $0.id == sid }) {
                base = activePublications.filter { pub in
                    let hasPDF = attachmentsFor(pub.id).contains { $0.kind.isPDF }
                    let blob = (try? store.fullTextBlob(for: pub.id)) ?? ""
                    return search.matches(publication: pub, hasPDF: hasPDF, fullTextBlob: blob)
                }
            } else {
                base = activePublications
            }
        case .feed:
            base = activePublications
        case .prismaReview, .labNotebook, .statsWorkbench, .peerReview, .collaboration, .scientificToolkit:
            base = activePublications
        }

        if let tag = selectedTag {
            base = base.filter { $0.tags.contains(tag) }
        }

        let q = quickSearchQuery.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if !q.isEmpty {
            switch searchScope {
            case .titleCreatorYear:
                base = base.filter {
                    $0.title.lowercased().contains(q)
                        || $0.allAuthorsDisplay.lowercased().contains(q)
                        || $0.yearDisplay.contains(q)
                }
            case .allFieldsAndTags:
                base = base.filter {
                    $0.title.lowercased().contains(q)
                        || $0.allAuthorsDisplay.lowercased().contains(q)
                        || $0.venue.lowercased().contains(q)
                        || $0.abstractText.lowercased().contains(q)
                        || ($0.doi?.lowercased().contains(q) ?? false)
                        || $0.tags.contains(where: { $0.lowercased().contains(q) })
                }
            case .everything:
                if !ftsMatchIDs.isEmpty {
                    base = base.filter { ftsMatchIDs.contains($0.id) }
                } else {
                    base = base.filter {
                        $0.title.lowercased().contains(q)
                            || $0.allAuthorsDisplay.lowercased().contains(q)
                            || $0.abstractText.lowercased().contains(q)
                    }
                }
            }
        }

        return sortPublications(base)
    }

    public func refreshFTSSearch() {
        let q = quickSearchQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        guard searchScope == .everything, !q.isEmpty else {
            ftsMatchIDs = []
            return
        }
        ftsMatchIDs = Set((try? store.searchFTS(query: q)) ?? [])
    }

    private func sortPublications(_ list: [Publication]) -> [Publication] {
        let asc = activePreset.sortDirection == .ascending
        return list.sorted { lhs, rhs in
            let ordered: Bool
            switch activePreset.sortColumn {
            case .title: ordered = lhs.title.localizedCaseInsensitiveCompare(rhs.title) == .orderedAscending
            case .authors: ordered = lhs.primaryAuthorsDisplay.localizedCaseInsensitiveCompare(rhs.primaryAuthorsDisplay) == .orderedAscending
            case .year: ordered = (lhs.year ?? 0) < (rhs.year ?? 0)
            case .venue: ordered = lhs.venue.localizedCaseInsensitiveCompare(rhs.venue) == .orderedAscending
            case .type: ordered = lhs.type.displayName < rhs.type.displayName
            case .citationCount: ordered = (lhs.citationCount ?? 0) < (rhs.citationCount ?? 0)
            case .dateAdded: ordered = lhs.createdAt < rhs.createdAt
            case .readStatus: ordered = lhs.readStatus.rawValue < rhs.readStatus.rawValue
            }
            return asc ? ordered : !ordered
        }
    }

    public func attachmentsFor(_ publicationID: UUID) -> [Attachment] {
        attachments.filter { $0.publicationID == publicationID }
    }

    public func notesFor(_ publicationID: UUID) -> [ResearchNote] {
        notes.filter { $0.publicationID == publicationID }
    }

    public func annotationsFor(_ attachmentID: UUID) -> [PDFAnnotationRecord] {
        if let cached = annotationsByAttachment[attachmentID] { return cached }
        let loaded = (try? store.fetchAnnotations(attachmentID: attachmentID)) ?? []
        annotationsByAttachment[attachmentID] = loaded
        return loaded
    }

    public func collectDescendantCollectionIDs(root: UUID) -> Set<UUID> {
        var result: Set<UUID> = [root]
        var queue = [root]
        while let current = queue.first {
            queue.removeFirst()
            for child in collections where child.parentID == current {
                if result.insert(child.id).inserted {
                    queue.append(child.id)
                }
            }
        }
        return result
    }

    // MARK: - Publication & Collection Mutations

    public func savePublication(_ pub: Publication) {
        do {
            try store.savePublication(pub)
            if let idx = publications.firstIndex(where: { $0.id == pub.id }) {
                publications[idx] = pub
            } else {
                publications.insert(pub, at: 0)
            }
            indexStats = (try? store.fullTextStats()) ?? indexStats
            syncLiveBibTeXIfConfigured()
        } catch {
            statusBanner = error.localizedDescription
        }
    }

    public func moveToTrash(ids: Set<UUID>) {
        let now = Date()
        for id in ids {
            if var pub = publications.first(where: { $0.id == id }) {
                pub.deletedAt = now
                savePublication(pub)
            }
        }
        selectedPublicationIDs.subtract(ids)
        statusBanner = "Moved \(ids.count) item(s) to Trash."
    }

    public func restoreFromTrash(ids: Set<UUID>) {
        for id in ids {
            if var pub = publications.first(where: { $0.id == id }) {
                pub.deletedAt = nil
                savePublication(pub)
            }
        }
        statusBanner = "Restored \(ids.count) item(s) to Library."
    }

    public func emptyTrash() {
        for pub in trashedPublications {
            try? store.deletePublicationPermanently(id: pub.id)
        }
        loadAllData()
        statusBanner = "Trash emptied."
    }

    public func createCollection(name: String, parentID: UUID? = nil) {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        let col = ResearchCollection(name: trimmed, parentID: parentID)
        do {
            try store.saveCollection(col)
            collections.append(col)
            sidebarDestination = .collection(col.id)
        } catch {
            statusBanner = error.localizedDescription
        }
    }

    public func deleteCollection(_ col: ResearchCollection) {
        do {
            try store.deleteCollectionPermanently(id: col.id)
            collections.removeAll { $0.id == col.id }
            for idx in publications.indices {
                if publications[idx].collectionIDs.contains(col.id) {
                    publications[idx].collectionIDs.removeAll { $0 == col.id }
                    try? store.savePublication(publications[idx])
                }
            }
            if case .collection(col.id) = sidebarDestination {
                sidebarDestination = .allPapers
            }
        } catch {
            statusBanner = error.localizedDescription
        }
    }

    public func assignPublications(_ pubIDs: Set<UUID>, to collectionID: UUID) {
        for id in pubIDs {
            if var pub = publications.first(where: { $0.id == id }),
               !pub.collectionIDs.contains(collectionID) {
                pub.collectionIDs.append(collectionID)
                savePublication(pub)
            }
        }
    }

    public func mergeDuplicateGroup(_ group: DuplicateGroup, primaryID: UUID) {
        let groupPubs = group.publicationIDs.compactMap { id in publications.first(where: { $0.id == id }) }
        guard let primary = groupPubs.first(where: { $0.id == primaryID }) else { return }
        let others = groupPubs.filter { $0.id != primaryID }
        let merged = DuplicateDetector.merge(primary: primary, others: others)
        savePublication(merged)
        // Reassign attachments and notes from merged secondaries to primary
        for other in others {
            for var att in attachmentsFor(other.id) {
                att.publicationID = merged.id
                try? store.saveAttachment(att)
            }
            for var note in notesFor(other.id) {
                note.publicationID = merged.id
                try? store.saveNote(note)
            }
            try? store.deletePublicationPermanently(id: other.id)
        }
        loadAllData()
        selectedPublicationIDs = [merged.id]
        statusBanner = "Merged \(others.count + 1) duplicate records losslessly."
    }

    // MARK: - Attachments, PDF Drop, Reader Tabs & Annotations

    public func importPDF(from fileURL: URL, attachTo existingPubID: UUID? = nil) {
        let accessed = fileURL.startAccessingSecurityScopedResource()
        defer { if accessed { fileURL.stopAccessingSecurityScopedResource() } }
        do {
            let data = try Data(contentsOf: fileURL)
            let pubID: UUID
            if let existingPubID {
                pubID = existingPubID
            } else {
                guard let inspected = ManagedFileVault.inspectPDF(data: data) else {
                    statusBanner = "Could not read PDF file '\(fileURL.lastPathComponent)'."
                    return
                }
                let fallbackTitle = (fileURL.lastPathComponent as NSString).deletingPathExtension
                var newPub = Publication(
                    title: inspected.extractedTitle ?? fallbackTitle,
                    creators: inspected.extractedAuthors.map { Creator.parse($0) },
                    doi: inspected.extractedDOI,
                    arxivID: inspected.extractedArxivID
                )
                if case .collection(let cid) = sidebarDestination {
                    newPub.collectionIDs = [cid]
                }
                try store.savePublication(newPub)
                publications.insert(newPub, at: 0)
                pubID = newPub.id
                selectedPublicationIDs = [pubID]

                // Enrich asynchronously if DOI or arXiv ID was found inside the PDF
                if let idToResolve = inspected.extractedDOI ?? inspected.extractedArxivID {
                    Task {
                        if let hit = try? await metadataService.resolve(identifier: idToResolve) {
                            if var current = self.publications.first(where: { $0.id == pubID }) {
                                current.title = hit.publication.title
                                current.creators = hit.publication.creators
                                current.year = hit.publication.year
                                current.venue = hit.publication.venue
                                current.volume = hit.publication.volume
                                current.issue = hit.publication.issue
                                current.pages = hit.publication.pages
                                current.abstractText = hit.publication.abstractText
                                current.doi = hit.publication.doi ?? current.doi
                                current.arxivID = hit.publication.arxivID ?? current.arxivID
                                current.citationCount = hit.publication.citationCount
                                self.savePublication(current)
                            }
                        }
                    }
                }
            }
            let (attachment, inspection) = try vault.storePDF(
                data: data,
                suggestedFilename: fileURL.lastPathComponent,
                publicationID: pubID
            )
            try store.saveAttachment(attachment)
            try store.indexPDFPages(attachmentID: attachment.id, publicationID: pubID, pages: inspection.pages)
            attachments.insert(attachment, at: 0)
            if var updatedPub = publications.first(where: { $0.id == pubID }) {
                updatedPub.estimatedReadingMinutes = inspection.estimatedReadingMinutes
                for art in inspection.extractedArtifacts where !updatedPub.artifacts.contains(where: { $0.url.lowercased() == art.url.lowercased() }) {
                    updatedPub.artifacts.append(art)
                }
                savePublication(updatedPub)
            }
            indexStats = (try? store.fullTextStats()) ?? indexStats
            statusBanner = "Imported & indexed \(attachment.filename) (\(inspection.pageCount) pages)."
            openAttachmentInTab(attachment)
        } catch {
            statusBanner = "PDF import failed: \(error.localizedDescription)"
        }
    }

    public func openPrimaryPDFOrFirstAttachment(for pub: Publication) {
        if let pdf = attachmentsFor(pub.id).first(where: { $0.kind.isReadableInApp }) {
            openAttachmentInTab(pdf)
        } else {
            statusBanner = "No local PDF attached yet. Use Info → Fetch Open-Access PDF or Attach PDF."
        }
    }

    public func openAttachmentInTab(_ attachment: Attachment, asSecondary: Bool = false) {
        if var pub = publications.first(where: { $0.id == attachment.publicationID }) {
            pub.lastOpenedAt = Date()
            savePublication(pub)
        }
        if let existing = openTabs.first(where: { $0.attachmentID == attachment.id }) {
            if asSecondary {
                secondaryTabID = existing.id
                splitComparisonEnabled = true
            } else {
                activeTabID = existing.id
            }
            return
        }
        let pubTitle = publications.first(where: { $0.id == attachment.publicationID })?.title ?? attachment.title
        let tab = OpenDocumentTab(
            publicationID: attachment.publicationID,
            attachmentID: attachment.id,
            title: String(pubTitle.prefix(40)),
            kind: attachment.kind
        )
        openTabs.append(tab)
        if asSecondary {
            secondaryTabID = tab.id
            splitComparisonEnabled = true
        } else {
            activeTabID = tab.id
        }
    }

    public func closeTab(_ tabID: UUID) {
        openTabs.removeAll { $0.id == tabID }
        if activeTabID == tabID {
            activeTabID = openTabs.last?.id
        }
        if secondaryTabID == tabID {
            secondaryTabID = nil
            splitComparisonEnabled = false
        }
    }

    public func jumpToCitation(_ citation: PageCitationRef) {
        if let attID = citation.attachmentID,
           let att = attachments.first(where: { $0.id == attID }) {
            openAttachmentInTab(att)
            if let page = citation.pageNumber {
                pendingPDFJump = PDFJumpTarget(attachmentID: att.id, pageIndex: max(0, page - 1))
            }
        } else if let tab = activeTab, let page = citation.pageNumber {
            pendingPDFJump = PDFJumpTarget(attachmentID: tab.attachmentID, pageIndex: max(0, page - 1))
        }
    }

    public func saveAnnotation(_ record: PDFAnnotationRecord) {
        do {
            try store.saveAnnotation(record)
            var list = annotationsFor(record.attachmentID)
            if let idx = list.firstIndex(where: { $0.id == record.id }) {
                list[idx] = record
            } else {
                list.append(record)
            }
            annotationsByAttachment[record.attachmentID] = list.sorted { ($0.pageIndex, $0.createdAt) < ($1.pageIndex, $1.createdAt) }
        } catch {
            statusBanner = error.localizedDescription
        }
    }

    public func deleteAnnotation(_ record: PDFAnnotationRecord) {
        try? store.deleteAnnotation(id: record.id)
        annotationsByAttachment[record.attachmentID]?.removeAll { $0.id == record.id }
    }

    public func createNoteFromAnnotations(attachment: Attachment) {
        let anns = annotationsFor(attachment.id)
        guard !anns.isEmpty else {
            statusBanner = "No annotations to export on this document."
            return
        }
        let pubTitle = publications.first(where: { $0.id == attachment.publicationID })?.title ?? attachment.title
        var md = "# Annotations: \(pubTitle)\n\n"
        for ann in anns {
            md += "- **Page \(ann.pageIndex + 1)** (\(ann.kind.displayName))"
            if !ann.quotedText.isEmpty {
                md += "\n  > \(ann.quotedText)"
            }
            if !ann.comment.isEmpty {
                md += "\n  \(ann.comment)"
            }
            md += "\n\n"
        }
        let note = ResearchNote(publicationID: attachment.publicationID, title: "Annotations — \(String(pubTitle.prefix(40)))", markdownBody: md, tags: ["annotations"])
        saveNote(note)
        activeInspectorTab = .notes
        showInspector = true
        statusBanner = "Created research note from \(anns.count) annotations."
    }

    // MARK: - Notes

    public func saveNote(_ note: ResearchNote) {
        do {
            try store.saveNote(note)
            if let idx = notes.firstIndex(where: { $0.id == note.id }) {
                notes[idx] = note
            } else {
                notes.insert(note, at: 0)
            }
            indexStats = (try? store.fullTextStats()) ?? indexStats
            syncLiveBibTeXIfConfigured()
        } catch {
            statusBanner = error.localizedDescription
        }
    }

    public func deleteNote(_ note: ResearchNote) {
        try? store.deleteNote(id: note.id)
        notes.removeAll { $0.id == note.id }
    }

    // MARK: - Scholarly Lookup, Reference Retrieval & Feeds

    public func addPaperFromHit(_ hit: DiscoveryHit, fetchPDF: Bool = true) async {
        var pub = hit.publication
        let extracted = ArtifactExtractor.extract(from: pub.abstractText)
        for art in extracted where !pub.artifacts.contains(where: { $0.url.lowercased() == art.url.lowercased() }) {
            pub.artifacts.append(art)
        }
        if case .collection(let cid) = sidebarDestination {
            pub.collectionIDs.append(cid)
        }
        savePublication(pub)
        selectedPublicationIDs = [pub.id]
        if !hit.rawReferences.isEmpty {
            let mapped = hit.rawReferences.map { r -> ReferenceEntry in
                var copy = r
                copy.sourcePublicationID = pub.id
                return copy
            }
            try? store.replaceReferences(mapped, for: pub.id)
            referencesByPub[pub.id] = mapped
        }
        if fetchPDF, let pdfURL = hit.openAccessPDFURL {
            statusBanner = "Downloading open-access PDF for '\(pub.title.prefix(40))'…"
            do {
                let data = try await metadataService.downloadPDF(from: pdfURL)
                let (att, inspection) = try vault.storePDF(data: data, suggestedFilename: "\(pub.citekey).pdf", publicationID: pub.id)
                try store.saveAttachment(att)
                try store.indexPDFPages(attachmentID: att.id, publicationID: pub.id, pages: inspection.pages)
                attachments.insert(att, at: 0)
                indexStats = (try? store.fullTextStats()) ?? indexStats
                statusBanner = "Added paper & saved \(inspection.pageCount)-page open-access PDF."
            } catch {
                statusBanner = "Added metadata; open-access PDF unavailable (\(error.localizedDescription))."
            }
        } else {
            statusBanner = "Added '\(pub.title.prefix(50))' to Library."
        }
    }

    public func fetchOpenAccessPDF(for pub: Publication) async {
        statusBanner = "Searching legal open-access repositories for '\(pub.title.prefix(36))'…"
        guard let pdfURL = await metadataService.discoverOpenAccessPDF(doi: pub.doi, arxivID: pub.arxivID) else {
            statusBanner = "No public open-access PDF found. Open publisher page or attach your local copy."
            return
        }
        do {
            let data = try await metadataService.downloadPDF(from: pdfURL)
            let (att, inspection) = try vault.storePDF(data: data, suggestedFilename: "\(pub.citekey).pdf", publicationID: pub.id)
            try store.saveAttachment(att)
            try store.indexPDFPages(attachmentID: att.id, publicationID: pub.id, pages: inspection.pages)
            attachments.insert(att, at: 0)
            indexStats = (try? store.fullTextStats()) ?? indexStats
            statusBanner = "Downloaded & indexed \(inspection.pageCount)-page PDF."
            openAttachmentInTab(att)
        } catch {
            statusBanner = "Could not download PDF: \(error.localizedDescription)"
        }
    }

    public func loadAndRetrieveReferences(for pub: Publication) {
        retrievalTask?.cancel()
        isRetrievingReferences = true
        statusBanner = "Loading bibliography for '\(pub.title.prefix(40))'…"
        retrievalTask = Task {
            do {
                let entries = try await referenceEngine.extractOrLoadReferences(for: pub)
                self.referencesByPub[pub.id] = entries
                guard !entries.isEmpty else {
                    self.isRetrievingReferences = false
                    self.statusBanner = "No deposited DOI references or PDF bibliography found for this item."
                    return
                }
                let (col, updated) = try await referenceEngine.retrieveReferences(for: pub, entries: entries) { progress in
                    await MainActor.run {
                        self.referenceProgress = progress
                        var list = self.referencesByPub[pub.id] ?? entries
                        if let idx = list.firstIndex(where: { $0.id == progress.currentEntry.id }) {
                            list[idx] = progress.currentEntry
                            self.referencesByPub[pub.id] = list
                        }
                    }
                }
                self.referencesByPub[pub.id] = updated
                self.loadAllData()
                let ready = updated.filter { $0.status == .pdfReady }.count
                self.statusBanner = "Retrieved \(ready) of \(updated.count) reference PDFs into '\(col.name)'."
            } catch {
                self.statusBanner = "Reference retrieval failed: \(error.localizedDescription)"
            }
            self.isRetrievingReferences = false
        }
    }

    public func cancelReferenceRetrieval() {
        retrievalTask?.cancel()
        isRetrievingReferences = false
        statusBanner = "Reference retrieval stopped."
    }

    public func runDiscoverySearch() {
        let q = discoveryQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return }
        isSearchingDiscovery = true
        Task {
            let hits = await metadataService.searchLiterature(query: q, limit: 15)
            self.discoveryHits = hits
            self.isSearchingDiscovery = false
        }
    }

    public func refreshFeed(_ feed: LiteratureFeed) async {
        do {
            let articles = try await metadataService.fetchFeedArticles(from: feed.feedURL)
            var updated = feed
            updated.articles = articles
            updated.lastFetchedAt = Date()
            try store.saveFeed(updated)
            if let idx = feeds.firstIndex(where: { $0.id == feed.id }) {
                feeds[idx] = updated
            }
            statusBanner = "Refreshed '\(feed.title)': \(articles.count) articles."
        } catch {
            statusBanner = "Feed refresh failed: \(error.localizedDescription)"
        }
    }

    // MARK: - AI Chat (Strict Zero Auto-Send — Explicit Ask Only)

    public func stageWholePaper(_ pub: Publication) {
        let pdfs = attachmentsFor(pub.id).filter { $0.kind.isPDF }
        var textParts: [String] = ["Title: \(pub.title)\nAuthors: \(pub.allAuthorsDisplay)\nYear: \(pub.yearDisplay)\nVenue: \(pub.venue)"]
        var coverage = "Metadata & abstract only"
        var attID: UUID? = nil
        if let firstPDF = pdfs.first {
            attID = firstPDF.id
            if let pages = try? store.fetchIndexedPages(attachmentID: firstPDF.id), !pages.isEmpty {
                let joined = pages.prefix(40).map { "[Page \($0.pageIndex + 1)]\n\($0.text)" }.joined(separator: "\n\n")
                textParts.append(joined)
                coverage = "Full PDF text (\(min(pages.count, 40)) of \(firstPDF.pageCount) pages)"
            } else if !pub.abstractText.isEmpty {
                textParts.append("Abstract:\n\(pub.abstractText)")
            }
        } else if !pub.abstractText.isEmpty {
            textParts.append("Abstract:\n\(pub.abstractText)")
        }
        let item = StagedContextItem(
            kind: .wholePaper,
            title: pub.title,
            publicationID: pub.id,
            attachmentID: attID,
            textContent: textParts.joined(separator: "\n\n"),
            coverageNote: coverage
        )
        if !stagedContext.contains(where: { $0.publicationID == pub.id && $0.kind == .wholePaper }) {
            stagedContext.append(item)
        }
        activeInspectorTab = .chat
        showInspector = true
        statusBanner = "Staged '\(pub.title.prefix(36))' for Chat. Press Ask to send."
    }

    public func stagePDFPassage(text: String, pageNumber: Int, attachment: Attachment) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        let pubTitle = publications.first(where: { $0.id == attachment.publicationID })?.title ?? attachment.title
        stagedContext.append(StagedContextItem(
            kind: .pdfPassage,
            title: "\(String(pubTitle.prefix(28))) · p. \(pageNumber)",
            publicationID: attachment.publicationID,
            attachmentID: attachment.id,
            pageNumber: pageNumber,
            textContent: trimmed,
            coverageNote: "Selected passage from Page \(pageNumber)"
        ))
        activeInspectorTab = .chat
        showInspector = true
        statusBanner = "Staged passage from page \(pageNumber). Nothing was sent—press Ask when ready."
    }

    public func stageFigureCrop(pngData: Data, pageNumber: Int, attachment: Attachment) {
        let pubTitle = publications.first(where: { $0.id == attachment.publicationID })?.title ?? attachment.title
        stagedContext.append(StagedContextItem(
            kind: .figureCrop,
            title: "Figure · \(String(pubTitle.prefix(24))) p. \(pageNumber)",
            publicationID: attachment.publicationID,
            attachmentID: attachment.id,
            pageNumber: pageNumber,
            textContent: "Cropped visual figure from \(pubTitle), page \(pageNumber).",
            coverageNote: "PNG image crop (requires vision-capable model)",
            imagePNGData: pngData
        ))
        activeInspectorTab = .chat
        showInspector = true
        statusBanner = "Staged figure crop from page \(pageNumber). Press Ask to send."
    }

    public var activeChatSession: ChatSession {
        if let id = activeChatSessionID, let found = chatSessions.first(where: { $0.id == id }) {
            return found
        }
        return ChatSession(title: "New Research Chat")
    }

    public func createNewChatSession() {
        let session = ChatSession(
            title: primaryPublication.map { String($0.title.prefix(32)) } ?? "Research Chat",
            publicationID: primaryPublication?.id
        )
        chatSessions.insert(session, at: 0)
        activeChatSessionID = session.id
        try? store.saveChatSession(session)
    }

    /// Sends an explicit user question to the configured AI provider. Never triggered automatically.
    public func submitExplicitAsk() {
        let question = chatDraft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !question.isEmpty, !isAskingAI else { return }
        aiError = nil

        var session = activeChatSession
        if !chatSessions.contains(where: { $0.id == session.id }) {
            chatSessions.insert(session, at: 0)
            activeChatSessionID = session.id
        }
        let history = session.messages
        let userMsg = ChatMessage(role: .user, content: question)
        session.messages.append(userMsg)
        if session.messages.count == 1 {
            session.title = String(question.prefix(36))
        }
        updateChatSession(session)
        chatDraft = ""
        streamingReply = ""
        isAskingAI = true

        let payload = AskPayload(
            question: question,
            explicitAsk: true,
            history: history,
            stagedSources: stagedContext,
            configuration: aiConfig
        )
        let apiKey = keychain.loadAPIKey(for: aiConfig.provider)

        askTask = Task {
            do {
                let completion = try await aiService.streamAsk(payload: payload, apiKey: apiKey) { delta in
                    await MainActor.run {
                        self.streamingReply += delta
                    }
                }
                var updated = self.activeChatSession
                let assistantMsg = ChatMessage(
                    role: .assistant,
                    content: completion.text,
                    citations: completion.citations,
                    modelID: self.aiConfig.selectedModelID,
                    inputTokens: completion.inputTokens,
                    outputTokens: completion.outputTokens
                )
                updated.messages.append(assistantMsg)
                self.updateChatSession(updated)
                let usage = UsageLedgerEntry(
                    provider: self.aiConfig.provider,
                    modelID: self.aiConfig.selectedModelID,
                    inputTokens: completion.inputTokens,
                    outputTokens: completion.outputTokens
                )
                try? self.store.recordUsage(usage)
                self.usageLedger.insert(usage, at: 0)
                self.streamingReply = ""
                self.isAskingAI = false
            } catch {
                self.aiError = error.localizedDescription
                self.streamingReply = ""
                self.isAskingAI = false
            }
        }
    }

    public func stopStreamingAI() {
        askTask?.cancel()
        isAskingAI = false
        if !streamingReply.isEmpty {
            var updated = activeChatSession
            updated.messages.append(ChatMessage(role: .assistant, content: streamingReply + "\n\n*(Stopped)*", modelID: aiConfig.selectedModelID))
            updateChatSession(updated)
            streamingReply = ""
        }
    }

    private func updateChatSession(_ session: ChatSession) {
        if let idx = chatSessions.firstIndex(where: { $0.id == session.id }) {
            chatSessions[idx] = session
        } else {
            chatSessions.insert(session, at: 0)
        }
        try? store.saveChatSession(session)
    }

    public func saveAIConfiguration(_ config: AIProviderConfiguration) {
        aiConfig = config
        try? store.saveSetting(config, forKey: "ai_provider_config")
    }

    // MARK: - Bloomberg-Style Named Workspaces

    public func applyWorkspacePreset(_ preset: WorkspacePreset, persist: Bool = true) {
        activePreset = preset
        showSidebar = preset.showSidebar
        showInspector = preset.showInspector
        showTagBar = preset.showTagBar
        activeInspectorTab = preset.activeInspectorTab
        readerFlowMode = preset.readerFlowMode
        readerZoomMode = preset.readerZoomMode
        splitComparisonEnabled = preset.splitComparisonEnabled
        density = preset.density
        if persist {
            try? store.saveSetting(preset.id, forKey: "active_workspace_preset_id")
        }
    }

    public func saveCurrentLayoutAsPreset(name: String) {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        let preset = WorkspacePreset(
            name: trimmed,
            isBuiltIn: false,
            showSidebar: showSidebar,
            showInspector: showInspector,
            showTagBar: showTagBar,
            sidebarWidth: activePreset.sidebarWidth,
            inspectorWidth: activePreset.inspectorWidth,
            activeInspectorTab: activeInspectorTab,
            visibleColumns: activePreset.visibleColumns,
            sortColumn: activePreset.sortColumn,
            sortDirection: activePreset.sortDirection,
            readerFlowMode: readerFlowMode,
            readerZoomMode: readerZoomMode,
            splitComparisonEnabled: splitComparisonEnabled,
            density: density,
            fontScale: activePreset.fontScale
        )
        try? store.saveWorkspacePreset(preset)
        workspacePresets.append(preset)
        applyWorkspacePreset(preset)
        statusBanner = "Saved workspace preset '\(trimmed)'."
    }

    public func deleteWorkspacePreset(_ preset: WorkspacePreset) {
        guard !preset.isBuiltIn else { return }
        try? store.deleteWorkspacePreset(id: preset.id)
        workspacePresets.removeAll { $0.id == preset.id }
        if activePreset.id == preset.id {
            applyWorkspacePreset(WorkspacePreset.builtInPresets[0])
        }
    }

    // MARK: - Clipboard Helpers

    public func copyFormattedCitation(for pubs: [Publication], format: CitationOutputFormat? = nil) {
        guard !pubs.isEmpty else { return }
        let pb = NSPasteboard.general
        pb.clearContents()
        let chosenFormat = format ?? .plainText
        if chosenFormat == .plainText || chosenFormat == .html || chosenFormat == .rtf {
            let formatted = CitationFormatter.bibliography(for: pubs, style: defaultCitationStyle)
            pb.setString(formatted.plainText, forType: .string)
            if let htmlData = formatted.html.data(using: .utf8) {
                pb.setData(htmlData, forType: .html)
            }
            if let rtfData = formatted.rtf.data(using: .utf8) {
                pb.setData(rtfData, forType: .rtf)
            }
        } else {
            let text = CitationFormatter.export(publications: pubs, style: defaultCitationStyle, format: chosenFormat)
            pb.setString(text, forType: .string)
        }
        statusBanner = "Copied \(pubs.count) citation(s) (\(defaultCitationStyle.rawValue))."
    }

    // MARK: - Scientific Community Superpowers (Integrity, Cited By, Graph, Live .bib, Brief)

    public func copyCiteCommand(for pubs: [Publication]) {
        let formatted = citeCommandFormat.format(publications: pubs)
        guard !formatted.isEmpty else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(formatted, forType: .string)
        statusBanner = "Copied \(formatted)"
    }

    public func checkIntegrity(for pub: Publication) {
        isCheckingIntegrity = true
        statusBanner = "Checking retraction & published status for '\(pub.title.prefix(38))'…"
        Task {
            let result = await metadataService.checkIntegrityAndPreprintUpgrade(for: pub)
            if var current = publications.first(where: { $0.id == pub.id }) {
                current.integrityStatus = result.status
                current.integrityNote = result.detail
                current.publishedUpgradeDOI = result.publishedDOI
                savePublication(current)
            }
            isCheckingIntegrity = false
            statusBanner = "\(result.status.displayName): \(result.detail)"
        }
    }

    public func upgradePreprintToPublished(for pub: Publication) {
        guard let publishedDOI = pub.publishedUpgradeDOI else { return }
        statusBanner = "Upgrading preprint to published DOI \(publishedDOI)…"
        Task {
            do {
                let hit = try await metadataService.resolve(identifier: publishedDOI)
                if var current = publications.first(where: { $0.id == pub.id }) {
                    current.type = hit.publication.type
                    current.venue = hit.publication.venue
                    current.volume = hit.publication.volume
                    current.issue = hit.publication.issue
                    current.pages = hit.publication.pages
                    current.year = hit.publication.year ?? current.year
                    current.doi = hit.publication.doi ?? publishedDOI
                    current.integrityStatus = .verified
                    current.integrityNote = "Upgraded from preprint to published version (\(hit.publication.venue))."
                    current.publishedUpgradeDOI = nil
                    savePublication(current)
                    statusBanner = "Upgraded to published record in \(hit.publication.venue) (notes & annotations preserved)."
                }
            } catch {
                statusBanner = "Upgrade failed: \(error.localizedDescription)"
            }
        }
    }

    public func loadCitedBy(for pub: Publication) {
        isLoadingCitedBy = true
        Task {
            do {
                let hits = try await metadataService.fetchCitedBy(for: pub, limit: 15)
                citedByByPub[pub.id] = hits
            } catch {
                statusBanner = "Could not load forward citations: \(error.localizedDescription)"
            }
            isLoadingCitedBy = false
        }
    }

    public func citationGraphNodes(for focal: Publication) -> [CitationGraphNode] {
        var nodes: [CitationGraphNode] = [
            CitationGraphNode(
                id: "focal:\(focal.id.uuidString)",
                title: focal.title,
                authors: focal.primaryAuthorsDisplay,
                year: focal.year,
                citationCount: focal.citationCount ?? 100,
                role: .focal,
                inLibrary: true,
                hasPDF: attachmentsFor(focal.id).contains { $0.kind.isPDF },
                doi: focal.doi
            )
        ]
        let libraryDOIs = Set(activePublications.compactMap { $0.doi?.lowercased() })
        let refs = (referencesByPub[focal.id] ?? ((try? store.fetchReferences(sourcePublicationID: focal.id)) ?? [])).prefix(8)
        for ref in refs {
            nodes.append(CitationGraphNode(
                id: "ref:\(ref.id.uuidString)",
                title: ref.displayTitle,
                authors: ref.authors,
                year: ref.year,
                citationCount: 40,
                role: .reference,
                inLibrary: ref.linkedPublicationID != nil || ref.doi.map { libraryDOIs.contains($0.lowercased()) } == true,
                hasPDF: ref.status == .pdfReady,
                doi: ref.doi,
                openAccessPDFURL: ref.openAccessPDFURL
            ))
        }
        let citing = (citedByByPub[focal.id] ?? []).prefix(8)
        for hit in citing {
            nodes.append(CitationGraphNode(
                id: "cited:\(hit.id)",
                title: hit.publication.title,
                authors: hit.publication.primaryAuthorsDisplay,
                year: hit.publication.year,
                citationCount: hit.publication.citationCount ?? 10,
                role: .citedBy,
                inLibrary: hit.publication.doi.map { libraryDOIs.contains($0.lowercased()) } == true,
                hasPDF: false,
                doi: hit.publication.doi,
                openAccessPDFURL: hit.openAccessPDFURL
            ))
        }
        return nodes
    }

    public func configureLiveBibTeXSync(url: URL) {
        do {
            // Ensure file exists on disk BEFORE creating security-scoped bookmark (avoids NSCocoaErrorDomain 260 on new NSSavePanel paths)
            let bib = BibTeXCodec.encode(activePublications)
            try bib.write(to: url, atomically: true, encoding: .utf8)
            let bookmark = try url.bookmarkData(options: .withSecurityScope, includingResourceValuesForKeys: nil, relativeTo: nil)
            liveBibSyncBookmark = bookmark
            liveBibSyncPathDisplay = url.lastPathComponent
            try store.saveSetting(bookmark, forKey: "live_bib_sync_bookmark")
            try store.saveSetting(url.lastPathComponent, forKey: "live_bib_sync_name")
            statusBanner = "Live Auto-Sync enabled for \(url.lastPathComponent)."
        } catch {
            statusBanner = "Could not enable Live BibTeX Sync: \(error.localizedDescription)"
        }
    }

    public func disableLiveBibTeXSync() {
        liveBibSyncBookmark = nil
        liveBibSyncPathDisplay = nil
        try? store.saveSetting(Data(), forKey: "live_bib_sync_bookmark")
        try? store.saveSetting("", forKey: "live_bib_sync_name")
        statusBanner = "Disabled Live BibTeX Sync."
    }

    public func syncLiveBibTeXIfConfigured() {
        guard let bookmark = liveBibSyncBookmark, !bookmark.isEmpty else { return }
        var stale = false
        guard let url = try? URL(resolvingBookmarkData: bookmark, options: .withSecurityScope, relativeTo: nil, bookmarkDataIsStale: &stale) else { return }
        let accessed = url.startAccessingSecurityScopedResource()
        defer { if accessed { url.stopAccessingSecurityScopedResource() } }
        let bib = BibTeXCodec.encode(activePublications)
        try? Data(bib.utf8).write(to: url, options: .atomic)
    }

    public func exportJournalClubBrief(title: String, publications: [Publication]) {
        guard !publications.isEmpty else { return }
        var notesMap: [UUID: [ResearchNote]] = [:]
        var annsMap: [UUID: [PDFAnnotationRecord]] = [:]
        for pub in publications {
            notesMap[pub.id] = notesFor(pub.id)
            annsMap[pub.id] = attachmentsFor(pub.id).flatMap { annotationsFor($0.id) }
        }
        let markdown = JournalClubBriefExporter.exportMarkdown(
            title: title,
            publications: publications,
            notesByPub: notesMap,
            annotationsByPub: annsMap,
            style: defaultCitationStyle
        )
        let panel = NSSavePanel()
        panel.nameFieldStringValue = "scientifica-journal-club-brief.md"
        if panel.runModal() == .OK, let url = panel.url {
            do {
                try ManagedFileVault.writeCreateOnly(data: Data(markdown.utf8), to: url)
                statusBanner = "Exported Journal Club Brief to \(url.lastPathComponent)."
            } catch {
                statusBanner = error.localizedDescription
            }
        }
    }

    // MARK: - PRISMA 2020 Systematic Review & Dual-Reviewer Screening

    public func saveReviewerIdentity(name: String, orcid: String) {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty {
            activeReviewerName = trimmed
            try? store.saveSetting(trimmed, forKey: "active_reviewer_name")
        }
        let cleanORCID = orcid.trimmingCharacters(in: .whitespacesAndNewlines)
        activeReviewerORCID = cleanORCID
        try? store.saveSetting(cleanORCID, forKey: "active_reviewer_orcid")
    }

    public func screeningRecord(for publicationID: UUID) -> ScreeningRecord {
        if let existing = screeningRecords.first(where: { $0.publicationID == publicationID }) {
            return existing
        }
        return ScreeningRecord(publicationID: publicationID)
    }

    public var prismaFlowCounts: PrismaFlowCounts {
        let dupExcess = duplicateGroups.reduce(0) { $0 + max(0, $1.publicationIDs.count - 1) }
        return PrismaEngine.computeFlowCounts(
            totalPublications: activePublications.count,
            duplicateGroupExcess: dupExcess,
            records: screeningRecords
        )
    }

    public func recordPrismaVote(
        publicationID: UUID,
        reviewerName: String,
        decision: ScreeningDecision,
        exclusionReason: ExclusionReason?,
        rationale: String,
        stage: ScreeningStage
    ) {
        var record = screeningRecord(for: publicationID)
        let reviewer = reviewerName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? activeReviewerName : reviewerName.trimmingCharacters(in: .whitespacesAndNewlines)
        let vote = ReviewerVote(
            reviewerName: reviewer,
            decision: decision,
            exclusionReason: decision == .exclude ? (exclusionReason ?? .other) : nil,
            rationale: rationale.trimmingCharacters(in: .whitespacesAndNewlines)
        )
        record.votes.removeAll { $0.reviewerName.caseInsensitiveCompare(reviewer) == .orderedSame }
        record.votes.append(vote)
        record.stage = stage
        record.updatedAt = Date()

        // If all substantive votes agree (and there is no conflict), reflect consensus automatically
        let substantive = Set(record.votes.map(\.decision).filter { $0 == .include || $0 == .exclude })
        if substantive.count == 1, let consensus = substantive.first {
            record.finalDecision = consensus
            record.finalExclusionReason = consensus == .exclude ? vote.exclusionReason : nil
            if consensus == .include && stage == .fullText {
                record.stage = .included
            } else if consensus == .exclude && stage == .titleAbstract {
                record.stage = .excluded
            }
        } else if substantive.count > 1 {
            record.finalDecision = .undecided
        }

        saveScreeningRecord(record)
        statusBanner = "Recorded \(reviewer)'s PRISMA vote (\(decision.rawValue))."
    }

    public func resolvePrismaDecision(
        publicationID: UUID,
        finalDecision: ScreeningDecision,
        exclusionReason: ExclusionReason?,
        stage: ScreeningStage
    ) {
        var record = screeningRecord(for: publicationID)
        record.finalDecision = finalDecision
        record.finalExclusionReason = finalDecision == .exclude ? (exclusionReason ?? .other) : nil
        record.stage = finalDecision == .include ? .included : (finalDecision == .exclude ? .excluded : stage)
        record.updatedAt = Date()
        saveScreeningRecord(record)
        statusBanner = "Adjudicated PRISMA decision: \(finalDecision.rawValue)."
    }

    private func saveScreeningRecord(_ record: ScreeningRecord) {
        do {
            try store.saveScreeningRecord(record)
            if let idx = screeningRecords.firstIndex(where: { $0.publicationID == record.publicationID }) {
                screeningRecords[idx] = record
            } else {
                screeningRecords.append(record)
            }
        } catch {
            statusBanner = "Failed to save PRISMA record: \(error.localizedDescription)"
        }
    }

    public func exportPrismaSVG(title: String = "PRISMA 2020 Flow Diagram") {
        let svg = PrismaEngine.exportPRISMASVG(counts: prismaFlowCounts, title: title)
        let panel = NSSavePanel()
        panel.nameFieldStringValue = "prisma-2020-flow.svg"
        if panel.runModal() == .OK, let url = panel.url {
            do {
                try ManagedFileVault.writeCreateOnly(data: Data(svg.utf8), to: url)
                statusBanner = "Exported PRISMA 2020 SVG diagram to \(url.lastPathComponent)."
            } catch {
                statusBanner = error.localizedDescription
            }
        }
    }

    // MARK: - Reproducible Electronic Lab Notebook (ELN)

    @discardableResult
    public func createLabEntry(title: String, projectCode: String) -> LabNotebookEntry {
        let entry = LabNotebookEntry(
            title: title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "Untitled Experiment" : title.trimmingCharacters(in: .whitespacesAndNewlines),
            projectCode: projectCode.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "EXP-\(String(format: "%03d", labEntries.count + 1))" : projectCode.trimmingCharacters(in: .whitespacesAndNewlines),
            authorName: activeReviewerName
        )
        saveLabEntry(entry)
        return entry
    }

    public func saveLabEntry(_ entry: LabNotebookEntry) {
        var copy = entry
        copy.updatedAt = Date()
        do {
            try store.saveLabEntry(copy)
            if let idx = labEntries.firstIndex(where: { $0.id == copy.id }) {
                labEntries[idx] = copy
            } else {
                labEntries.insert(copy, at: 0)
            }
        } catch {
            statusBanner = "Failed to save lab entry: \(error.localizedDescription)"
        }
    }

    public func sealLabEntry(_ id: UUID) {
        guard var entry = labEntries.first(where: { $0.id == id }) else { return }
        entry.sealWitness()
        saveLabEntry(entry)
        statusBanner = "Sealed SHA-256 witness for \(entry.projectCode): \(String((entry.witnessSHA256 ?? "").prefix(16)))…"
    }

    public func deleteLabEntry(_ id: UUID) {
        try? store.deleteLabEntry(id: id)
        labEntries.removeAll { $0.id == id }
    }

    // MARK: - Peer Review & Point-by-Point Reviewer Rebuttal Studio

    @discardableResult
    public func createRebuttalProject(title: String, targetJournal: String, roundLabel: String = "Revision 1") -> RebuttalProject {
        let project = RebuttalProject(
            manuscriptTitle: title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "Untitled Manuscript" : title.trimmingCharacters(in: .whitespacesAndNewlines),
            targetJournal: targetJournal.trimmingCharacters(in: .whitespacesAndNewlines),
            roundLabel: roundLabel,
            comments: [
                ReviewerCommentItem(
                    reviewerLabel: "Reviewer 1",
                    commentCode: "R1.1",
                    severity: .major,
                    status: .open,
                    reviewerComment: "Please clarify the statistical power analysis and sensitivity checks for the primary outcome."
                )
            ]
        )
        saveRebuttalProject(project)
        return project
    }

    public func saveRebuttalProject(_ project: RebuttalProject) {
        var copy = project
        copy.updatedAt = Date()
        do {
            try store.saveRebuttalProject(copy)
            if let idx = rebuttalProjects.firstIndex(where: { $0.id == copy.id }) {
                rebuttalProjects[idx] = copy
            } else {
                rebuttalProjects.insert(copy, at: 0)
            }
        } catch {
            statusBanner = "Failed to save rebuttal project: \(error.localizedDescription)"
        }
    }

    public func deleteRebuttalProject(_ id: UUID) {
        try? store.deleteRebuttalProject(id: id)
        rebuttalProjects.removeAll { $0.id == id }
    }

    public func copyRebuttalLaTeX(_ project: RebuttalProject) {
        let tex = RebuttalExporter.toLaTeX(project)
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(tex, forType: .string)
        statusBanner = "Copied LaTeX rebuttal for '\(project.manuscriptTitle.prefix(36))'."
    }

    public func exportRebuttalMarkdown(_ project: RebuttalProject) {
        let md = RebuttalExporter.toMarkdown(project)
        let panel = NSSavePanel()
        panel.nameFieldStringValue = "response-to-reviewers.md"
        if panel.runModal() == .OK, let url = panel.url {
            do {
                try ManagedFileVault.writeCreateOnly(data: Data(md.utf8), to: url)
                statusBanner = "Exported Markdown rebuttal to \(url.lastPathComponent)."
            } catch {
                statusBanner = error.localizedDescription
            }
        }
    }

    // MARK: - Dual-Mode Collaboration (Live Lab Rooms + Git-Native Research Packs)

    public func createLabRoom(name: String, serverURL: String = CollaborationService.defaultServerURL, blindScreening: Bool = true) async {
        isSyncingRoom = true
        defer { isSyncingRoom = false }
        do {
            let room = try await collaborationService.createRoom(
                serverBaseURL: serverURL,
                name: name,
                memberName: activeReviewerName,
                memberORCID: activeReviewerORCID,
                blindScreening: blindScreening
            )
            try store.saveLabRoom(room)
            labRooms.insert(room, at: 0)
            statusBanner = "Created Lab Room '\(room.name)' (Invite: \(room.inviteCode))."
            await refreshLabRoom(room)
        } catch {
            statusBanner = "Create Lab Room failed: \(error.localizedDescription)"
        }
    }

    public func joinLabRoom(inviteCode: String, serverURL: String = CollaborationService.defaultServerURL, role: CollabRole = .coAuthor) async {
        isSyncingRoom = true
        defer { isSyncingRoom = false }
        do {
            let room = try await collaborationService.joinRoom(
                serverBaseURL: serverURL,
                inviteCode: inviteCode,
                memberName: activeReviewerName,
                memberORCID: activeReviewerORCID,
                role: role
            )
            try store.saveLabRoom(room)
            if let idx = labRooms.firstIndex(where: { $0.id == room.id }) {
                labRooms[idx] = room
            } else {
                labRooms.insert(room, at: 0)
            }
            statusBanner = "Joined Lab Room '\(room.name)'."
            await refreshLabRoom(room)
        } catch {
            statusBanner = "Join Lab Room failed: \(error.localizedDescription)"
        }
    }

    public func refreshLabRoom(_ room: LabRoom) async {
        isSyncingRoom = true
        defer { isSyncingRoom = false }
        do {
            let snap = try await collaborationService.fetchSnapshot(room: room)
            activeRoomSnapshot = snap
            var updated = room
            updated.lastSyncedAt = Date()
            try? store.saveLabRoom(updated)
            if let idx = labRooms.firstIndex(where: { $0.id == room.id }) {
                labRooms[idx] = updated
            }
            for comment in snap.comments {
                try? store.saveDiscussionComment(comment)
                if !discussionComments.contains(where: { $0.id == comment.id }) {
                    discussionComments.insert(comment, at: 0)
                }
            }
            statusBanner = "Synced '\(snap.roomName)': \(snap.members.count) member(s), \(snap.publications.count) paper(s), \(snap.comments.count) comment(s)."
        } catch {
            statusBanner = "Room sync failed: \(error.localizedDescription)"
        }
    }

    public func syncPublicationsToRoom(_ room: LabRoom, publications pubs: [Publication]) async {
        guard !pubs.isEmpty else { return }
        isSyncingRoom = true
        defer { isSyncingRoom = false }
        do {
            try await collaborationService.syncPublications(room: room, publications: Array(pubs.prefix(200)))
            statusBanner = "Synced \(min(pubs.count, 200)) paper(s) to '\(room.name)'."
            await refreshLabRoom(room)
        } catch {
            statusBanner = "Failed to sync papers: \(error.localizedDescription)"
        }
    }

    public func postRoomComment(
        room: LabRoom,
        publication: Publication,
        pageNumber: Int?,
        quotedPassage: String,
        body: String
    ) async {
        let trimmed = body.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        let comment = PaperDiscussionComment(
            roomID: room.id,
            publicationKey: publication.doi ?? publication.citekey,
            publicationTitle: publication.title,
            pageNumber: pageNumber,
            quotedPassage: quotedPassage.trimmingCharacters(in: .whitespacesAndNewlines),
            authorName: activeReviewerName,
            authorORCID: activeReviewerORCID,
            body: trimmed
        )
        isSyncingRoom = true
        defer { isSyncingRoom = false }
        do {
            try await collaborationService.postComment(room: room, comment: comment)
            try? store.saveDiscussionComment(comment)
            discussionComments.insert(comment, at: 0)
            await refreshLabRoom(room)
        } catch {
            statusBanner = "Failed to post comment: \(error.localizedDescription)"
        }
    }

    public func submitRemotePrismaVote(room: LabRoom, publication: Publication, vote: ReviewerVote) async {
        let key = publication.doi ?? publication.id.uuidString
        do {
            try await collaborationService.submitPrismaVote(room: room, publicationKey: key, vote: vote)
            await refreshLabRoom(room)
        } catch {
            statusBanner = "Failed to push PRISMA vote: \(error.localizedDescription)"
        }
    }

    public func deleteLabRoom(_ room: LabRoom) {
        try? store.deleteLabRoom(id: room.id)
        labRooms.removeAll { $0.id == room.id }
        if activeRoomSnapshot?.roomId == room.id {
            activeRoomSnapshot = nil
        }
    }

    public var inspectedScientificFile: ScientificFileSummary? = nil

    public func createPersonalSyncVault(name: String = "Personal Research Vault", serverURL: String = WorkspaceSyncService.defaultServerURL) async {
        isSyncingVault = true
        defer { isSyncingVault = false }
        do {
            let deviceName = Host.current().localizedName ?? "Scientifica macOS"
            let cfg = try await workspaceSyncService.createVault(
                store: store,
                vaultName: name.isEmpty ? "Personal Research Vault" : name,
                serverURL: serverURL,
                platform: "macos",
                deviceName: deviceName
            )
            syncVaultConfig = cfg
            let outcome = try await workspaceSyncService.syncNow(store: store, platform: "macos")
            loadAllData()
            statusBanner = "Created Cross-Device Sync Vault '\(outcome.vaultName)' · rev \(outcome.revision) (\(outcome.publicationsSynced) papers)."
        } catch {
            statusBanner = "Cross-Device Sync setup failed: \(error.localizedDescription)"
        }
    }

    public func connectPersonalSyncVault(pairingInput: String) async {
        isSyncingVault = true
        defer { isSyncingVault = false }
        do {
            let deviceName = Host.current().localizedName ?? "Scientifica macOS"
            _ = try workspaceSyncService.connectFromPairing(
                store: store,
                pairingInput: pairingInput,
                platform: "macos",
                deviceName: deviceName
            )
            let outcome = try await workspaceSyncService.syncNow(store: store, platform: "macos")
            loadAllData()
            statusBanner = "Synced '\(outcome.vaultName)' · rev \(outcome.revision) (\(outcome.publicationsSynced) papers, \(outcome.deviceCount) devices)."
        } catch {
            statusBanner = "Cross-Device Sync connect failed: \(error.localizedDescription)"
        }
    }

    public func syncPersonalWorkspaceNow() async {
        isSyncingVault = true
        defer { isSyncingVault = false }
        do {
            let outcome = try await workspaceSyncService.syncNow(store: store, platform: "macos")
            loadAllData()
            statusBanner = "Synced '\(outcome.vaultName)' · rev \(outcome.revision) (\(outcome.publicationsSynced) papers, \(outcome.labEntriesSynced) lab notes, \(outcome.deviceCount) devices)."
        } catch {
            statusBanner = "Sync failed: \(error.localizedDescription)"
        }
    }

    public func disconnectPersonalSyncVault() {
        workspaceSyncService.disconnect(store: store)
        syncVaultConfig = nil
        statusBanner = "Disconnected Cross-Device Sync on this Mac. Local library & PDFs remain intact."
    }

    public func handleIncomingFileURL(_ url: URL) {
        if url.scheme?.lowercased() == "scientifica" {
            sidebarDestination = .collaboration
            Task { await connectPersonalSyncVault(pairingInput: url.absoluteString) }
            return
        }
        let accessed = url.startAccessingSecurityScopedResource()
        defer { if accessed { url.stopAccessingSecurityScopedResource() } }
        let (ext, kind) = ScientificFileInspector.detectKind(for: url.lastPathComponent)
        switch kind {
        case .pdf:
            do {
                let data = try Data(contentsOf: url)
                let baseTitle = url.deletingPathExtension().lastPathComponent
                    .replacingOccurrences(of: "_", with: " ")
                    .replacingOccurrences(of: "-", with: " ")
                let pub = Publication(
                    title: baseTitle.isEmpty ? "Local PDF" : baseTitle,
                    creators: [Creator(firstName: "Local", lastName: "Document")],
                    year: Calendar.current.component(.year, from: Date()),
                    venue: "Local PDF",
                    tags: ["local-pdf"]
                )
                try store.savePublication(pub)
                let (att, inspection) = try vault.storePDF(data: data, suggestedFilename: url.lastPathComponent, publicationID: pub.id)
                try store.saveAttachment(att)
                try store.indexPDFPages(attachmentID: att.id, publicationID: pub.id, pages: inspection.pages)
                loadAllData()
                selectedPublicationIDs = [pub.id]
                openAttachmentInTab(att)
                statusBanner = "Opened PDF '\(url.lastPathComponent)' natively in PDF Studio (\(inspection.pageCount) pages)."
            } catch {
                statusBanner = "Failed to open PDF '\(url.lastPathComponent)': \(error.localizedDescription)"
            }
        case .bibliography:
            do {
                let text = try String(contentsOf: url, encoding: .utf8)
                let imported = ext == "ris" ? RISCodec.decode(text) : BibTeXCodec.decode(text)
                for pub in imported { savePublication(pub) }
                statusBanner = "Imported \(imported.count) reference(s) from \(url.lastPathComponent)."
            } catch {
                statusBanner = "Bibliography import failed: \(error.localizedDescription)"
            }
        case .pack:
            do {
                _ = try importGitResearchPack(from: url)
            } catch {
                statusBanner = "Research pack import failed: \(error.localizedDescription)"
            }
        default:
            if let summary = try? ScientificFileInspector.inspect(url: url) {
                inspectedScientificFile = summary
                statusBanner = summary.headline
            } else {
                statusBanner = "Opened \(url.lastPathComponent)."
            }
        }
    }

    @discardableResult
    public func exportGitResearchPack(projectName: String, to parentFolderURL: URL) throws -> GitResearchPackSummary {
        let summary = try collaborationService.exportGitResearchPack(
            to: parentFolderURL,
            projectName: projectName,
            publications: activePublications,
            screeningRecords: screeningRecords,
            labEntries: labEntries,
            rebuttals: rebuttalProjects
        )
        statusBanner = "Exported Git Research Pack (\(summary.publicationCount) papers, \(summary.labEntryCount) lab entries, \(summary.rebuttalCount) rebuttals)."
        return summary
    }

    @discardableResult
    public func importGitResearchPack(from packURL: URL) throws -> GitResearchPackSummary {
        let imported = try collaborationService.importGitResearchPack(from: packURL)
        for pub in imported.publications {
            savePublication(pub)
        }
        for rec in imported.screeningRecords {
            saveScreeningRecord(rec)
        }
        for entry in imported.labEntries {
            saveLabEntry(entry)
        }
        for reb in imported.rebuttals {
            saveRebuttalProject(reb)
        }
        let summary = GitResearchPackSummary(
            publicationCount: imported.publications.count,
            screeningCount: imported.screeningRecords.count,
            labEntryCount: imported.labEntries.count,
            rebuttalCount: imported.rebuttals.count,
            directoryPath: packURL.path
        )
        statusBanner = "Imported Git Research Pack: \(summary.publicationCount) papers, \(summary.screeningCount) PRISMA records, \(summary.labEntryCount) lab entries."
        return summary
    }
}
