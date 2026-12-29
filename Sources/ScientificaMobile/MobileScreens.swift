// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import PDFKit
import ScientificaCore
import SwiftUI
import UIKit

struct MobileRootTabView: View {
    @Bindable var state: MobileAppState

    var body: some View {
        TabView {
            MobileLibraryTab(state: state)
                .tabItem { Label("Library", systemImage: "books.vertical") }

            MobilePrismaTab(state: state)
                .tabItem { Label("PRISMA", systemImage: "checklist") }

            MobileNotebookTab(state: state)
                .tabItem { Label("Notebook", systemImage: "flask") }

            MobileToolkitTab(state: state)
                .tabItem { Label("Toolkit", systemImage: "wrench.and.screwdriver") }

            MobileCollabTab(state: state)
                .tabItem { Label("Lab Rooms", systemImage: "person.2.wave.2") }
        }
    }
}

struct MobileLibraryTab: View {
    @Bindable var state: MobileAppState
    @State private var searchText: String = ""
    @State private var showAddDOI: Bool = false
    @State private var doiInput: String = ""

    private var filtered: [Publication] {
        guard !searchText.isEmpty else { return state.publications }
        let q = searchText.lowercased()
        return state.publications.filter {
            $0.title.lowercased().contains(q) || $0.allAuthorsDisplay.lowercased().contains(q) || $0.citekey.lowercased().contains(q)
        }
    }

    var body: some View {
        NavigationStack {
            List(filtered) { pub in
                NavigationLink {
                    MobilePublicationDetailView(state: state, publication: pub)
                } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(pub.title)
                            .font(.subheadline.weight(.semibold))
                            .lineLimit(2)
                        Text("\(pub.primaryAuthorsDisplay) · \(pub.yearDisplay)")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    .padding(.vertical, 2)
                }
            }
            .searchable(text: $searchText, prompt: "Search papers, authors, citekeys")
            .navigationTitle("Scientifica")
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button { showAddDOI = true } label: { Image(systemName: "plus") }
                }
            }
            .alert("Add by DOI / arXiv / PMID", isPresented: $showAddDOI) {
                TextField("e.g. 10.1038/s41586-021-03819-2", text: $doiInput)
                Button("Add") {
                    let id = doiInput
                    doiInput = ""
                    Task { await state.resolveAndAdd(identifier: id) }
                }
                Button("Cancel", role: .cancel) {}
            }
        }
    }
}

struct MobilePublicationDetailView: View {
    @Bindable var state: MobileAppState
    let publication: Publication

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text(publication.title)
                    .font(.title3.weight(.semibold))
                Text("\(publication.allAuthorsDisplay)\n\(publication.venue) (\(publication.yearDisplay))")
                    .font(.caption)
                    .foregroundStyle(.secondary)

                if let att = state.attachments.first(where: { $0.publicationID == publication.id && $0.kind.isPDF }),
                   let url = state.vault.resolveURL(for: att) {
                    NavigationLink {
                        MobilePDFKitView(url: url)
                            .navigationTitle(publication.citekey)
                            .navigationBarTitleDisplayMode(.inline)
                    } label: {
                        Label("Read Native PDF (\(att.pageCount) pp.)", systemImage: "doc.richtext")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                }

                Button {
                    let cite = CitationFormatter.bibliography(for: [publication], style: .apa7).plainText
                    UIPasteboard.general.string = cite
                } label: {
                    Label("Copy APA 7 Citation", systemImage: "doc.on.doc")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)

                if !publication.abstractText.isEmpty {
                    Text("Abstract")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    Text(publication.abstractText)
                        .font(.subheadline)
                }
            }
            .padding()
        }
        .navigationTitle(publication.citekey)
        .navigationBarTitleDisplayMode(.inline)
    }
}

struct MobilePDFKitView: UIViewRepresentable {
    let url: URL
    func makeUIView(context: Context) -> PDFView {
        let v = PDFView()
        v.autoScales = true
        v.displayMode = .singlePageContinuous
        v.document = PDFDocument(url: url)
        return v
    }
    func updateUIView(_ uiView: PDFView, context: Context) {}
}

struct MobilePrismaTab: View {
    @Bindable var state: MobileAppState
    @State private var exclusionReason: ExclusionReason = .wrongStudyDesign

    var body: some View {
        NavigationStack {
            List(state.publications) { pub in
                let rec = state.screeningRecord(for: pub.id)
                VStack(alignment: .leading, spacing: 8) {
                    Text(pub.title)
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(2)
                    Text("Current: \(rec.finalDecision.rawValue)")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    HStack(spacing: 10) {
                        Button("Include") { state.castPrismaVote(pubID: pub.id, decision: .include) }
                            .buttonStyle(.borderedProminent)
                            .tint(.green)
                            .controlSize(.small)
                        Button("Maybe") { state.castPrismaVote(pubID: pub.id, decision: .maybe) }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                        Button("Exclude") { state.castPrismaVote(pubID: pub.id, decision: .exclude, reason: exclusionReason) }
                            .buttonStyle(.borderedProminent)
                            .tint(.red)
                            .controlSize(.small)
                    }
                }
                .padding(.vertical, 4)
            }
            .navigationTitle("PRISMA Screening")
        }
    }
}

struct MobileNotebookTab: View {
    @Bindable var state: MobileAppState
    @State private var showNew: Bool = false
    @State private var title: String = ""
    @State private var hypothesis: String = ""
    @State private var observations: String = ""

    var body: some View {
        NavigationStack {
            List(state.labEntries) { entry in
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text(entry.projectCode).font(.caption.monospaced()).foregroundStyle(.teal)
                        Spacer()
                        if entry.isWitnessed {
                            Label(entry.verifyWitnessIntegrity() ? "Verified" : "Modified", systemImage: "checkmark.seal.fill")
                                .font(.caption2)
                                .foregroundStyle(entry.verifyWitnessIntegrity() ? .green : .orange)
                        }
                    }
                    Text(entry.title).font(.subheadline.weight(.semibold))
                    if !entry.observations.isEmpty {
                        Text(entry.observations).font(.caption).foregroundStyle(.secondary).lineLimit(2)
                    }
                    if !entry.isWitnessed {
                        Button("Seal SHA-256 Witness") { state.sealEntry(entry) }
                            .buttonStyle(.bordered)
                            .controlSize(.mini)
                    }
                }
            }
            .navigationTitle("Lab Notebook")
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button { showNew = true } label: { Image(systemName: "plus") }
                }
            }
            .sheet(isPresented: $showNew) {
                NavigationStack {
                    Form {
                        TextField("Experiment Title", text: $title)
                        TextField("Hypothesis", text: $hypothesis, axis: .vertical)
                        TextField("Bench Observations", text: $observations, axis: .vertical)
                    }
                    .navigationTitle("New Bench Entry")
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { showNew = false } }
                        ToolbarItem(placement: .confirmationAction) {
                            Button("Save & Seal") {
                                state.createAndSaveLabEntry(title: title, hypothesis: hypothesis, observations: observations, sealNow: true)
                                title = ""; hypothesis = ""; observations = ""
                                showNew = false
                            }
                        }
                    }
                }
            }
        }
    }
}

struct MobileToolkitTab: View {
    @Bindable var state: MobileAppState
    @State private var query: String = ""

    private var results: [OmniSearchResult] {
        OmniCommandCatalog.search(query: query, publications: state.publications, limit: 30)
    }

    var body: some View {
        NavigationStack {
            List(results) { item in
                Button {
                    UIPasteboard.general.string = item.copyValue ?? item.title
                } label: {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(item.title)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.primary)
                        Text(item.subtitle)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
            }
            .searchable(text: $query, prompt: "532 nm to eV · MW C6H12O6 · grim 3.45 18 · EcoRI")
            .navigationTitle("500+ Scientific Tools")
        }
    }
}

struct MobileCollabTab: View {
    @Bindable var state: MobileAppState
    @State private var inviteCode: String = ""

    var body: some View {
        NavigationStack {
            Form {
                Section("Join Lab Room (Sync with macOS Brain)") {
                    TextField("Invite Code (SCI-XXXX-XXXX)", text: $inviteCode)
                        .textInputAutocapitalization(.characters)
                    Button("Join Room") {
                        let code = inviteCode
                        inviteCode = ""
                        Task { await state.joinRoom(inviteCode: code) }
                    }
                    .disabled(inviteCode.trimmingCharacters(in: .whitespaces).isEmpty || state.isBusy)
                }

                Section("Connected Rooms") {
                    ForEach(state.labRooms) { room in
                        Button {
                            Task { await state.refreshRoom(room) }
                        } label: {
                            HStack {
                                VStack(alignment: .leading) {
                                    Text(room.name).font(.subheadline.weight(.semibold))
                                    Text(room.inviteCode).font(.caption.monospaced()).foregroundStyle(.secondary)
                                }
                                Spacer()
                                Image(systemName: "arrow.clockwise")
                            }
                        }
                    }
                }

                if let snap = state.activeSnapshot {
                    Section("Synced Snapshot: \(snap.roomName)") {
                        Text("Members: \(snap.members.count) · Papers: \(snap.publications.count) · Comments: \(snap.comments.count)")
                            .font(.caption)
                    }
                }
            }
            .navigationTitle("Lab Rooms")
        }
    }
}
