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
                        MobilePDFStudioView(url: url, title: publication.title, citekey: publication.citekey)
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

struct MobilePDFStudioView: View {
    let url: URL
    let title: String
    let citekey: String

    @State private var documentData: Data? = nil
    @State private var annotations: [PDFAnnotationRecord] = []
    @State private var showToolsSheet = false
    @State private var statusBanner: String? = nil
    @State private var currentPageIndex: Int = 0
    @State private var exportedURL: URL? = nil

    var body: some View {
        VStack(spacing: 0) {
            if let status = statusBanner {
                HStack {
                    Text(status).font(.caption).lineLimit(2)
                    Spacer()
                    if let exp = exportedURL {
                        ShareLink(item: exp) {
                            Label("Share", systemImage: "square.and.arrow.up").font(.caption.weight(.semibold))
                        }
                    }
                    Button { statusBanner = nil } label: { Image(systemName: "xmark") }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(Color.accentColor.opacity(0.12))
            }

            MobilePDFKitView(data: documentData, fallbackURL: url, currentPageIndex: $currentPageIndex)
        }
        .onAppear {
            if documentData == nil {
                documentData = try? Data(contentsOf: url)
            }
        }
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button {
                    let rec = PDFAnnotationRecord(
                        attachmentID: UUID(),
                        publicationID: UUID(),
                        pageIndex: currentPageIndex,
                        kind: .note,
                        color: .amber,
                        rects: [NormalizedRect(x: 0.7, y: 0.1, width: 0.22, height: 0.05)],
                        quotedText: "Mobile study note on p.\(currentPageIndex + 1)"
                    )
                    annotations.append(rec)
                    statusBanner = "Pinned note on p.\(currentPageIndex + 1) (\(annotations.count) total)."
                } label: {
                    Image(systemName: "note.text.badge.plus")
                }

                Button { showToolsSheet = true } label: {
                    Image(systemName: "wand.and.stars")
                }
            }
        }
        .sheet(isPresented: $showToolsSheet) {
            NavigationStack {
                List {
                    Section("Acrobat Pro Document Engineering (100% Local)") {
                        Button("Rotate Current Page 90° CW") { applyTool("rotate") }
                        Button("Watermark (CONFIDENTIAL — DRAFT)") { applyTool("watermark") }
                        Button("Stamp Headers & Bates (STUDY-0001)") { applyTool("bates") }
                        Button("Crop Journal Margins (6%)") { applyTool("crop") }
                        Button("Double-Blind Metadata Sanitizer") { applyTool("blind") }
                    }
                    Section("Export & Share") {
                        Button("Burn \(annotations.count) Marks into Annotated PDF") { applyTool("annotated") }
                        Button("Export Current Page as 300-DPI PNG") { applyTool("snip300") }
                        Button("Copy Adobe XFDF (.xfdf)") {
                            let xml = PDFProEngine.exportAnnotationsXFDF(annotations: annotations, fileName: "\(citekey).pdf")
                            UIPasteboard.general.string = xml
                            statusBanner = "Copied XFDF XML (\(annotations.count) marks)."
                            showToolsSheet = false
                        }
                        Button("Copy Referee Summary (.md)") {
                            let md = PDFProEngine.exportRefereeSummaryMarkdown(title: title, citekey: citekey, annotations: annotations)
                            UIPasteboard.general.string = md
                            statusBanner = "Copied Referee Summary Markdown."
                            showToolsSheet = false
                        }
                    }
                }
                .navigationTitle("PDF Pro Tools")
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Done") { showToolsSheet = false } }
                }
            }
        }
    }

    private func applyTool(_ mode: String) {
        guard let src = documentData ?? (try? Data(contentsOf: url)) else { return }
        do {
            let out: Data
            let filename: String
            switch mode {
            case "rotate":
                let count = PDFDocument(data: src)?.pageCount ?? 1
                let ops = (1...max(1, count)).map { p in PDFPageOperation(sourcePage: p, rotateDelta: p == currentPageIndex + 1 ? 90 : 0) }
                out = try PDFProEngine.organizePages(data: src, operations: ops)
                documentData = out
                filename = "\(citekey)-rotated.pdf"
            case "watermark":
                out = try PDFProEngine.applyWatermark(data: src, options: PDFWatermarkOptions(text: "CONFIDENTIAL — DRAFT"))
                documentData = out
                filename = "\(citekey)-watermarked.pdf"
            case "bates":
                out = try PDFProEngine.applyHeaderFooterAndBates(data: src, options: PDFHeaderFooterBatesOptions(batesPrefix: "STUDY-", batesStart: 1))
                documentData = out
                filename = "\(citekey)-bates.pdf"
            case "crop":
                out = try PDFProEngine.cropMargins(data: src, margins: PDFCropMarginsPct(top: 6, right: 6, bottom: 6, left: 6))
                documentData = out
                filename = "\(citekey)-cropped.pdf"
            case "blind":
                out = try PDFProEngine.updateMetadata(data: src, fields: PDFMetadataFields(), sanitizeForDoubleBlind: true)
                filename = "\(citekey)-blinded.pdf"
            case "annotated":
                out = try PDFProEngine.exportAnnotatedPDF(data: src, annotations: annotations)
                filename = "\(citekey)-annotated.pdf"
            case "snip300":
                out = try PDFProEngine.renderHighDPISnipPNG(data: src, pageIndex: currentPageIndex, dpi: 300)
                filename = "\(citekey)-p\(currentPageIndex + 1)-300dpi.png"
            default:
                return
            }
            let tmp = FileManager.default.temporaryDirectory.appendingPathComponent(filename)
            try out.write(to: tmp, options: .atomic)
            exportedURL = tmp
            statusBanner = "Ready: \(filename) (\(out.count / 1024) KB)"
            showToolsSheet = false
        } catch {
            statusBanner = "PDF Pro error: \(error.localizedDescription)"
            showToolsSheet = false
        }
    }
}

struct MobilePDFKitView: UIViewRepresentable {
    let data: Data?
    let fallbackURL: URL
    @Binding var currentPageIndex: Int

    func makeCoordinator() -> Coordinator { Coordinator(currentPageIndex: $currentPageIndex) }

    func makeUIView(context: Context) -> PDFView {
        let v = PDFView()
        v.autoScales = true
        v.displayMode = .singlePageContinuous
        v.document = data.flatMap { PDFDocument(data: $0) } ?? PDFDocument(url: fallbackURL)
        NotificationCenter.default.addObserver(
            context.coordinator,
            selector: #selector(Coordinator.pageChanged(_:)),
            name: .PDFViewPageChanged,
            object: v
        )
        return v
    }

    func updateUIView(_ uiView: PDFView, context: Context) {
        if let data, context.coordinator.lastByteCount != data.count {
            context.coordinator.lastByteCount = data.count
            uiView.document = PDFDocument(data: data)
        }
    }

    final class Coordinator: NSObject {
        @Binding var currentPageIndex: Int
        var lastByteCount: Int = 0
        init(currentPageIndex: Binding<Int>) { _currentPageIndex = currentPageIndex }
        @objc func pageChanged(_ note: Notification) {
            guard let v = note.object as? PDFView, let page = v.currentPage, let doc = v.document else { return }
            currentPageIndex = doc.index(for: page)
        }
    }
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
