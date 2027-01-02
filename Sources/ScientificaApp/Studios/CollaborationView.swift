// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import AppKit
import ScientificaCore
import SwiftUI

struct CollaborationView: View {
    @Bindable var state: AppState
    @State private var mode: CollabMode = .liveRooms
    @State private var selectedRoomID: String? = nil

    // Create / Join Room inputs
    @State private var serverURL: String = CollaborationService.defaultServerURL
    @State private var newRoomName: String = ""
    @State private var newRoomBlindScreening: Bool = true
    @State private var joinInviteCode: String = ""
    @State private var joinRole: CollabRole = .coAuthor

    // Comment composer
    @State private var selectedCommentPubID: UUID? = nil
    @State private var commentPageText: String = ""
    @State private var commentQuoteText: String = ""
    @State private var commentBodyText: String = ""

    // Git Pack
    @State private var gitProjectName: String = "my-lab-study"
    @State private var lastPackMessage: String? = nil

    // Personal Cross-Device Sync
    @State private var syncVaultName: String = "Personal Research Vault"
    @State private var syncPairingInput: String = ""

    enum CollabMode: String, CaseIterable, Identifiable {
        case liveRooms = "Live Lab Rooms"
        case gitPack = "Git-Native Research Pack"
        var id: String { rawValue }
    }

    private var activeRoom: LabRoom? {
        if let id = selectedRoomID, let found = state.labRooms.first(where: { $0.id == id }) {
            return found
        }
        return state.labRooms.first
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Scientific Collaboration")
                        .font(.headline)
                    Text("Dual-mode: Live Cloudflare Lab Rooms (blind PRISMA + PDF-anchored threads) or zero-cloud Git Research Packs")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                Picker("Mode", selection: $mode) {
                    ForEach(CollabMode.allCases) { m in
                        Text(m.rawValue).tag(m)
                    }
                }
                .pickerStyle(.segmented)
                .frame(width: 340)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(ScientificaTheme.surface)

            Divider()

            // Researcher Identity strip
            HStack(spacing: 12) {
                Text("Researcher Identity:")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                TextField("Full Name (e.g. Dr. Elena Vance)", text: Binding(
                    get: { state.activeReviewerName },
                    set: { state.saveReviewerIdentity(name: $0, orcid: state.activeReviewerORCID) }
                ))
                .textFieldStyle(.roundedBorder)
                .controlSize(.small)
                .frame(width: 210)
                TextField("ORCID (optional, e.g. 0000-0002-1825-0097)", text: Binding(
                    get: { state.activeReviewerORCID },
                    set: { state.saveReviewerIdentity(name: state.activeReviewerName, orcid: $0) }
                ))
                .textFieldStyle(.roundedBorder)
                .controlSize(.small)
                .frame(width: 250)
                Spacer()
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 7)
            .background(ScientificaTheme.secondarySurface.opacity(0.6))

            Divider()

            // Cross-Device Personal Workspace Sync strip (macOS <-> iOS, Android, Windows, Linux, Web)
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 10) {
                    Image(systemName: "arrow.triangle.2.circlepath.circle.fill")
                        .foregroundStyle(ScientificaTheme.accent)
                    if let cfg = state.syncVaultConfig {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Cross-Device Sync: \(cfg.vaultName) · rev \(cfg.lastRevision)")
                                .font(.caption.weight(.semibold))
                            Text("\(max(1, cfg.devices.count)) device(s) · Vault \(cfg.vaultId.prefix(12))… · \(cfg.serverURL)")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                        Spacer()
                        Button("Copy Pairing URI") {
                            let uri = WorkspaceSyncService.buildPairingURI(config: cfg)
                            NSPasteboard.general.clearContents()
                            NSPasteboard.general.setString(uri, forType: .string)
                            state.statusBanner = "Copied scientifica://sync pairing URI to clipboard."
                        }
                        .controlSize(.small)
                        Button(state.isSyncingVault ? "Syncing…" : "Sync Now") {
                            Task { await state.syncPersonalWorkspaceNow() }
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.small)
                        .disabled(state.isSyncingVault)
                        Button("Disconnect", role: .destructive) {
                            state.disconnectPersonalSyncVault()
                        }
                        .controlSize(.small)
                    } else {
                        Text("Cross-Device Sync (macOS · iOS · Android · Windows · Linux · Web):")
                            .font(.caption.weight(.semibold))
                        TextField("Vault name", text: $syncVaultName)
                            .textFieldStyle(.roundedBorder)
                            .controlSize(.small)
                            .frame(width: 170)
                        Button("Create Sync Vault") {
                            Task { await state.createPersonalSyncVault(name: syncVaultName, serverURL: serverURL) }
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.small)
                        .disabled(state.isSyncingVault)
                        TextField("or paste scientifica://sync URI", text: $syncPairingInput)
                            .textFieldStyle(.roundedBorder)
                            .controlSize(.small)
                            .frame(width: 210)
                        Button("Connect") {
                            let input = syncPairingInput
                            syncPairingInput = ""
                            Task { await state.connectPersonalSyncVault(pairingInput: input) }
                        }
                        .controlSize(.small)
                        .disabled(state.isSyncingVault || syncPairingInput.trimmingCharacters(in: .whitespaces).isEmpty)
                        Spacer()
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .background(ScientificaTheme.surface)

            Divider()

            if mode == .liveRooms {
                liveRoomsPane
            } else {
                gitResearchPackPane
            }
        }
        .onAppear {
            if selectedRoomID == nil { selectedRoomID = state.labRooms.first?.id }
            if selectedCommentPubID == nil { selectedCommentPubID = state.activePublications.first?.id }
        }
    }

    // MARK: - Live Cloudflare Lab Rooms

    private var liveRoomsPane: some View {
        HSplitView {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text("Joined Lab Rooms")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)

                    if state.labRooms.isEmpty {
                        Text("No rooms yet. Create a room below or join a colleague's invite code.")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    } else {
                        ForEach(state.labRooms) { room in
                            let isSelected = activeRoom?.id == room.id
                            Button {
                                selectedRoomID = room.id
                                Task { await state.refreshLabRoom(room) }
                            } label: {
                                VStack(alignment: .leading, spacing: 3) {
                                    HStack {
                                        Text(room.name)
                                            .font(.system(size: 13, weight: .semibold))
                                        Spacer()
                                        if room.blindScreeningEnabled {
                                            Text("Blind")
                                                .font(.caption2)
                                                .padding(.horizontal, 5)
                                                .padding(.vertical, 1)
                                                .background(ScientificaTheme.accentSoft)
                                                .clipShape(RoundedRectangle(cornerRadius: 4))
                                        }
                                    }
                                    Text("\(room.inviteCode) · \(room.role.rawValue)")
                                        .font(.system(size: 11, design: .monospaced))
                                        .foregroundStyle(.secondary)
                                }
                                .padding(8)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(isSelected ? ScientificaTheme.accentSoft : ScientificaTheme.secondarySurface)
                                .clipShape(RoundedRectangle(cornerRadius: 6))
                            }
                            .buttonStyle(.plain)
                            .contextMenu {
                                Button("Copy Invite Code") {
                                    NSPasteboard.general.clearContents()
                                    NSPasteboard.general.setString(room.inviteCode, forType: .string)
                                }
                                Button("Remove Room Locally", role: .destructive) {
                                    state.deleteLabRoom(room)
                                }
                            }
                        }
                    }

                    Divider()

                    VStack(alignment: .leading, spacing: 8) {
                        Text("Create New Lab Room")
                            .font(.caption.weight(.semibold))
                        TextField("Room name (e.g. Meta-Analysis 2026)", text: $newRoomName)
                            .textFieldStyle(.roundedBorder)
                        Toggle("Enforce blind dual-reviewer PRISMA voting", isOn: $newRoomBlindScreening)
                            .font(.caption)
                        TextField("Collab server URL (or self-hosted Worker)", text: $serverURL)
                            .textFieldStyle(.roundedBorder)
                            .font(.caption)
                        Button {
                            let name = newRoomName.trimmingCharacters(in: .whitespacesAndNewlines)
                            guard !name.isEmpty else { return }
                            Task {
                                await state.createLabRoom(name: name, serverURL: serverURL, blindScreening: newRoomBlindScreening)
                                selectedRoomID = state.labRooms.first?.id
                                newRoomName = ""
                            }
                        } label: {
                            Label("Create Room", systemImage: "plus.circle.fill")
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.small)
                        .disabled(state.isSyncingRoom)
                    }

                    Divider()

                    VStack(alignment: .leading, spacing: 8) {
                        Text("Join Existing Room")
                            .font(.caption.weight(.semibold))
                        TextField("Invite code (e.g. SCI-7K2M-9P4Q)", text: $joinInviteCode)
                            .textFieldStyle(.roundedBorder)
                            .font(.system(size: 12, design: .monospaced))
                        Picker("Role", selection: $joinRole) {
                            ForEach(CollabRole.allCases) { r in Text(r.rawValue).tag(r) }
                        }
                        .controlSize(.small)
                        Button("Join Room") {
                            let code = joinInviteCode.trimmingCharacters(in: .whitespacesAndNewlines)
                            guard !code.isEmpty else { return }
                            Task {
                                await state.joinLabRoom(inviteCode: code, serverURL: serverURL, role: joinRole)
                                selectedRoomID = state.labRooms.first?.id
                                joinInviteCode = ""
                            }
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .disabled(state.isSyncingRoom)
                    }
                }
                .padding(14)
            }
            .frame(minWidth: 260, idealWidth: 300, maxWidth: 360)

            // Active room feed
            if let room = activeRoom {
                roomDetailPane(for: room)
            } else {
                ContentUnavailableView(
                    "Start or Join a Lab Room",
                    systemImage: "person.2.wave.2",
                    description: Text("Sync bibliographic metadata, anchor page-level discussions, and run blind PRISMA screening over Cloudflare Edge — or switch to Git-Native Research Pack for offline/air-gapped labs.")
                )
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
    }

    @ViewBuilder
    private func roomDetailPane(for room: LabRoom) -> some View {
        let snap = state.activeRoomSnapshot?.roomId == room.id ? state.activeRoomSnapshot : nil
        let comments = snap?.comments ?? state.discussionComments.filter { $0.roomID == room.id }

        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(room.name)
                            .font(.title3.weight(.semibold))
                        HStack(spacing: 8) {
                            Text("Invite: \(room.inviteCode)")
                                .font(.system(size: 12, design: .monospaced))
                                .foregroundStyle(ScientificaTheme.accent)
                            Button("Copy") {
                                NSPasteboard.general.clearContents()
                                NSPasteboard.general.setString(room.inviteCode, forType: .string)
                                state.statusBanner = "Copied invite code \(room.inviteCode)."
                            }
                            .buttonStyle(.borderless)
                            .font(.caption)
                        }
                    }
                    Spacer()
                    Button {
                        Task { await state.syncPublicationsToRoom(room, publications: state.activePublications) }
                    } label: {
                        Label("Sync Library Metadata", systemImage: "arrow.triangle.2.circlepath")
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .disabled(state.isSyncingRoom)

                    Button {
                        Task { await state.refreshLabRoom(room) }
                    } label: {
                        Label("Refresh", systemImage: "arrow.clockwise")
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)
                    .disabled(state.isSyncingRoom)
                }

                // Snapshot summary
                HStack(spacing: 12) {
                    roomPill("Members", "\(snap?.members.count ?? 1)")
                    roomPill("Shared Papers", "\(snap?.publications.count ?? 0)")
                    roomPill("Visible PRISMA Votes", "\(snap?.prismaVotes.count ?? 0)")
                    roomPill("PRISMA Mode", room.blindScreeningEnabled ? "Blind (votes masked until you vote)" : "Open")
                }

                // Composer for PDF-page anchored discussion
                VStack(alignment: .leading, spacing: 8) {
                    Text("Post Paper-Anchored Discussion Note")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    HStack(spacing: 8) {
                        Picker("Paper", selection: $selectedCommentPubID) {
                            ForEach(state.activePublications) { pub in
                                Text("\(pub.citekey) — \(pub.title.prefix(40))").tag(UUID?.some(pub.id))
                            }
                        }
                        .labelsHidden()
                        TextField("Page #", text: $commentPageText)
                            .textFieldStyle(.roundedBorder)
                            .frame(width: 72)
                    }
                    TextField("Quoted passage from PDF (optional)…", text: $commentQuoteText)
                        .textFieldStyle(.roundedBorder)
                    TextField("Your methodological critique, replication note, or question…", text: $commentBodyText)
                        .textFieldStyle(.roundedBorder)
                    HStack {
                        Spacer()
                        Button("Post Comment") {
                            guard let pubID = selectedCommentPubID ?? state.activePublications.first?.id,
                                  let pub = state.activePublications.first(where: { $0.id == pubID }) else { return }
                            let pg = Int(commentPageText.trimmingCharacters(in: .whitespaces))
                            let quote = commentQuoteText
                            let body = commentBodyText
                            Task {
                                await state.postRoomComment(room: room, publication: pub, pageNumber: pg, quotedPassage: quote, body: body)
                                commentPageText = ""
                                commentQuoteText = ""
                                commentBodyText = ""
                            }
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.small)
                        .disabled(commentBodyText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || state.isSyncingRoom)
                    }
                }
                .padding(12)
                .background(ScientificaTheme.secondarySurface)
                .clipShape(RoundedRectangle(cornerRadius: 8))

                // Discussion feed
                Text("Lab Discussion Thread (\(comments.count))")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)

                ForEach(comments) { c in
                    VStack(alignment: .leading, spacing: 5) {
                        HStack {
                            Text(c.authorName)
                                .font(.caption.weight(.semibold))
                            if !c.authorORCID.isEmpty {
                                Text(c.authorORCID)
                                    .font(.caption2.monospaced())
                                    .foregroundStyle(.secondary)
                            }
                            Spacer()
                            Text(c.pageNumber.map { "\(c.publicationKey) · p. \($0)" } ?? c.publicationKey)
                                .font(.caption2.monospaced())
                                .foregroundStyle(ScientificaTheme.accent)
                        }
                        if !c.quotedPassage.isEmpty {
                            Text("“\(c.quotedPassage)”")
                                .font(.caption)
                                .italic()
                                .foregroundStyle(.secondary)
                                .padding(.leading, 8)
                        }
                        Text(c.body)
                            .font(.system(size: 12.5))
                    }
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(ScientificaTheme.surface)
                    .clipShape(RoundedRectangle(cornerRadius: 7))
                    .overlay(RoundedRectangle(cornerRadius: 7).stroke(ScientificaTheme.separator, lineWidth: 0.6))
                }
            }
            .padding(18)
        }
    }

    private func roomPill(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption2).foregroundStyle(.secondary)
            Text(value).font(.caption.weight(.semibold))
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background(ScientificaTheme.surface)
        .clipShape(RoundedRectangle(cornerRadius: 6))
        .overlay(RoundedRectangle(cornerRadius: 6).stroke(ScientificaTheme.separator, lineWidth: 0.5))
    }

    // MARK: - Git-Native Research Pack (Air-Gapped / GitHub / GitLab)

    private var gitResearchPackPane: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Git-Native Research Pack (.scientifica-pack)")
                        .font(.title3.weight(.semibold))
                    Text("Designed for computational labs, HIPAA/air-gapped groups, and reproducible GitHub/GitLab repositories. Exports one deterministic JSON file per paper (preventing binary SQLite merge conflicts), canonical references.bib, evidence-matrix.csv, PRISMA screening ledger, Markdown lab notebook entries, and reviewer rebuttals — strictly excluding Keychain API keys.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }

                HStack(spacing: 10) {
                    Text("Pack Folder Name:")
                        .font(.caption.weight(.semibold))
                    TextField("my-lab-study", text: $gitProjectName)
                        .textFieldStyle(.roundedBorder)
                        .frame(width: 240)

                    Button {
                        let panel = NSOpenPanel()
                        panel.canChooseFiles = false
                        panel.canChooseDirectories = true
                        panel.canCreateDirectories = true
                        panel.prompt = "Export Research Pack Here"
                        if panel.runModal() == .OK, let dir = panel.url {
                            do {
                                let summary = try state.exportGitResearchPack(projectName: gitProjectName, to: dir)
                                lastPackMessage = "Exported \(summary.publicationCount) papers, \(summary.screeningCount) PRISMA records, \(summary.labEntryCount) ELN entries, and \(summary.rebuttalCount) rebuttals to \(summary.directoryPath)"
                            } catch {
                                lastPackMessage = "Export failed: \(error.localizedDescription)"
                            }
                        }
                    } label: {
                        Label("Export .scientifica-pack…", systemImage: "folder.badge.plus")
                    }
                    .buttonStyle(.borderedProminent)

                    Button {
                        let panel = NSOpenPanel()
                        panel.canChooseFiles = false
                        panel.canChooseDirectories = true
                        panel.prompt = "Import Research Pack"
                        if panel.runModal() == .OK, let dir = panel.url {
                            do {
                                let summary = try state.importGitResearchPack(from: dir)
                                lastPackMessage = "Imported \(summary.publicationCount) papers, \(summary.screeningCount) PRISMA records, \(summary.labEntryCount) ELN entries, and \(summary.rebuttalCount) rebuttals."
                            } catch {
                                lastPackMessage = "Import failed: \(error.localizedDescription)"
                            }
                        }
                    } label: {
                        Label("Import .scientifica-pack…", systemImage: "square.and.arrow.down")
                    }
                    .buttonStyle(.bordered)
                }

                if let msg = lastPackMessage {
                    Text(msg)
                        .font(.caption)
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(ScientificaTheme.secondarySurface)
                        .clipShape(RoundedRectangle(cornerRadius: 6))
                }
            }
            .padding(20)
        }
    }
}
