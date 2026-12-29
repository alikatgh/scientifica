// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import AppKit
import ScientificaCore
import SwiftUI
import UniformTypeIdentifiers

struct AddByIdentifierSheet: View {
    @Bindable var state: AppState
    @Environment(\.dismiss) private var dismiss
    @State private var inputText = ""
    @State private var fetchPDFAutomatically = true
    @State private var isResolving = false
    @State private var logLines: [String] = []

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Add Papers by Identifier")
                .font(.title3.weight(.semibold))
            Text("Paste one or more DOIs, arXiv IDs (e.g. 1706.03762), PMIDs, PMCIDs, or ISBNs—one per line.")
                .font(.caption)
                .foregroundStyle(.secondary)

            TextEditor(text: $inputText)
                .font(.system(size: 12.5, design: .monospaced))
                .frame(height: 110)
                .padding(6)
                .background(ScientificaTheme.secondarySurface)
                .clipShape(RoundedRectangle(cornerRadius: 6))
                .overlay(RoundedRectangle(cornerRadius: 6).stroke(ScientificaTheme.separator, lineWidth: 0.5))

            Toggle("Automatically download legal open-access PDFs when available", isOn: $fetchPDFAutomatically)
                .font(.callout)

            if !logLines.isEmpty {
                ScrollView {
                    VStack(alignment: .leading, spacing: 4) {
                        ForEach(logLines, id: \.self) { line in
                            Text(line)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .frame(maxHeight: 90)
            }

            HStack {
                Button("Try Sample DOI (HH-suite3)") {
                    inputText = "10.1186/s12859-019-3019-7"
                }
                .buttonStyle(.bordered)
                .controlSize(.small)

                Spacer()
                Button("Cancel") { dismiss() }
                    .keyboardShortcut(.cancelAction)
                Button(isResolving ? "Resolving…" : "Resolve & Add") {
                    resolveAll()
                }
                .buttonStyle(.borderedProminent)
                .disabled(isResolving || inputText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .padding(20)
        .frame(width: 520)
    }

    private func resolveAll() {
        let lines = inputText
            .components(separatedBy: CharacterSet(charactersIn: "\n\r,;"))
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        guard !lines.isEmpty else { return }
        isResolving = true
        logLines = []
        Task {
            var addedCount = 0
            for raw in lines {
                do {
                    let hit = try await state.metadataService.resolve(identifier: raw)
                    await state.addPaperFromHit(hit, fetchPDF: fetchPDFAutomatically)
                    logLines.append("Added: \(hit.publication.title)")
                    addedCount += 1
                } catch {
                    logLines.append("Failed (\(raw)): \(error.localizedDescription)")
                }
            }
            isResolving = false
            if addedCount > 0 && logLines.allSatisfy({ $0.hasPrefix("Added:") }) {
                dismiss()
            }
        }
    }
}

struct NewPublicationSheet: View {
    @Bindable var state: AppState
    @Environment(\.dismiss) private var dismiss
    @State private var type: PublicationType = .journalArticle
    @State private var title = ""
    @State private var authorsRaw = ""
    @State private var yearText = ""
    @State private var venue = ""
    @State private var doi = ""
    @State private var abstractText = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("New Publication")
                .font(.title3.weight(.semibold))

            Form {
                Picker("Type", selection: $type) {
                    ForEach(PublicationType.allCases) { t in
                        Text(t.displayName).tag(t)
                    }
                }
                TextField("Title", text: $title)
                TextField("Authors (separated by semicolons)", text: $authorsRaw)
                HStack {
                    TextField("Year", text: $yearText)
                        .frame(width: 90)
                    TextField("Journal / Venue", text: $venue)
                }
                TextField("DOI (optional)", text: $doi)
                VStack(alignment: .leading) {
                    Text("Abstract")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    TextEditor(text: $abstractText)
                        .frame(height: 80)
                }
            }
            .formStyle(.grouped)

            HStack {
                Spacer()
                Button("Cancel") { dismiss() }
                    .keyboardShortcut(.cancelAction)
                Button("Add Paper") {
                    let creators = authorsRaw
                        .components(separatedBy: ";")
                        .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                        .filter { !$0.isEmpty }
                        .map { Creator.parse($0) }
                    var pub = Publication(
                        type: type,
                        title: title.trimmingCharacters(in: .whitespacesAndNewlines),
                        creators: creators,
                        year: Int(yearText.trimmingCharacters(in: .whitespaces)),
                        venue: venue,
                        doi: doi.isEmpty ? nil : (IdentifierNormalizer.normalizeDOI(doi) ?? doi),
                        abstractText: abstractText
                    )
                    if case .collection(let cid) = state.sidebarDestination {
                        pub.collectionIDs = [cid]
                    }
                    state.savePublication(pub)
                    state.selectedPublicationIDs = [pub.id]
                    dismiss()
                }
                .buttonStyle(.borderedProminent)
                .disabled(title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .padding(20)
        .frame(width: 520, height: 440)
    }
}

struct NewCollectionSheet: View {
    @Bindable var state: AppState
    let parentID: UUID?
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(parentID == nil ? "New Collection" : "New Subcollection")
                .font(.title3.weight(.semibold))
            TextField("Collection name", text: $name)
                .textFieldStyle(.roundedBorder)
                .onSubmit { create() }
            HStack {
                Spacer()
                Button("Cancel") { dismiss() }
                    .keyboardShortcut(.cancelAction)
                Button("Create") { create() }
                    .buttonStyle(.borderedProminent)
                    .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .padding(20)
        .frame(width: 360)
    }

    private func create() {
        state.createCollection(name: name, parentID: parentID)
        dismiss()
    }
}

struct FeedManagerSheet: View {
    @Bindable var state: AppState
    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var url = ""

    private let presets: [(String, String)] = [
        ("arXiv — Artificial Intelligence (cs.AI)", "https://export.arxiv.org/api/query?search_query=cat:cs.AI&sortBy=submittedDate&sortOrder=descending&max_results=15"),
        ("arXiv — Machine Learning (cs.LG)", "https://export.arxiv.org/api/query?search_query=cat:cs.LG&sortBy=submittedDate&sortOrder=descending&max_results=15"),
        ("arXiv — Quantitative Biology (q-bio)", "https://export.arxiv.org/api/query?search_query=cat:q-bio&sortBy=submittedDate&sortOrder=descending&max_results=15"),
        ("arXiv — Quantum Physics (quant-ph)", "https://export.arxiv.org/api/query?search_query=cat:quant-ph&sortBy=submittedDate&sortOrder=descending&max_results=15"),
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Subscribe to Scholarly Feeds")
                .font(.title3.weight(.semibold))
            Text("Follow arXiv categories or journal RSS/Atom feeds and add papers to your library in one click.")
                .font(.caption)
                .foregroundStyle(.secondary)

            VStack(alignment: .leading, spacing: 6) {
                Text("Quick arXiv Presets")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                ForEach(presets, id: \.0) { preset in
                    HStack {
                        Text(preset.0).font(.caption)
                        Spacer()
                        Button("Add") {
                            let feed = LiteratureFeed(title: preset.0, feedURL: preset.1)
                            try? state.store.saveFeed(feed)
                            state.feeds.append(feed)
                            Task { await state.refreshFeed(feed) }
                            dismiss()
                        }
                        .controlSize(.mini)
                        .buttonStyle(.bordered)
                    }
                }
            }

            Divider()

            TextField("Custom Feed Title", text: $title)
                .textFieldStyle(.roundedBorder)
            TextField("RSS or Atom Feed URL", text: $url)
                .textFieldStyle(.roundedBorder)

            HStack {
                Spacer()
                Button("Close") { dismiss() }
                Button("Subscribe") {
                    let feed = LiteratureFeed(title: title.isEmpty ? "Scholarly Feed" : title, feedURL: url)
                    try? state.store.saveFeed(feed)
                    state.feeds.append(feed)
                    Task { await state.refreshFeed(feed) }
                    dismiss()
                }
                .buttonStyle(.borderedProminent)
                .disabled(url.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .padding(20)
        .frame(width: 480)
    }
}

struct ImportWizardSheet: View {
    @Bindable var state: AppState
    @Environment(\.dismiss) private var dismiss
    @State private var resultSummary: String? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Import Library, References, or PDFs")
                .font(.title3.weight(.semibold))
            Text("Original files and external SQLite databases are always opened read-only and never modified.")
                .font(.caption)
                .foregroundStyle(.secondary)

            VStack(spacing: 10) {
                importRow(
                    title: "Import PDF Files",
                    subtitle: "Extracts titles, DOIs, arXiv IDs, and indexes full text into FTS5 automatically.",
                    symbol: "doc.richtext",
                    buttonLabel: "Choose PDFs…"
                ) { pickPDFs() }

                importRow(
                    title: "Import BibTeX (.bib), RIS (.ris), or CSL-JSON (.json)",
                    subtitle: "Imports full metadata, abstracts, keywords, and preserves custom fields.",
                    symbol: "text.book.closed",
                    buttonLabel: "Choose File…"
                ) { pickStructuredBibliography() }

                importRow(
                    title: "Migrate External SQLite Reference Database (Read-Only)",
                    subtitle: "Select an existing reference manager .sqlite database to copy items, collections, tags, and notes safely without touching the original file.",
                    symbol: "cylinder.split.1x2",
                    buttonLabel: "Choose .sqlite…"
                ) { pickExternalSQLite() }
            }

            if let summary = resultSummary {
                Text(summary)
                    .font(.caption)
                    .foregroundStyle(ScientificaTheme.accent)
            }

            HStack {
                Spacer()
                Button("Done") { dismiss() }
                    .buttonStyle(.borderedProminent)
            }
        }
        .padding(20)
        .frame(width: 520)
    }

    private func importRow(title: String, subtitle: String, symbol: String, buttonLabel: String, action: @escaping () -> Void) -> some View {
        HStack(spacing: 12) {
            Image(systemName: symbol)
                .font(.title2)
                .foregroundStyle(ScientificaTheme.accent)
                .frame(width: 32)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.callout.weight(.semibold))
                Text(subtitle).font(.caption).foregroundStyle(.secondary)
            }
            Spacer()
            Button(buttonLabel, action: action)
                .buttonStyle(.bordered)
        }
        .padding(10)
        .background(ScientificaTheme.secondarySurface)
        .clipShape(RoundedRectangle(cornerRadius: 8))
    }

    private func pickPDFs() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.pdf]
        panel.allowsMultipleSelection = true
        if panel.runModal() == .OK {
            for url in panel.urls {
                state.importPDF(from: url)
            }
            resultSummary = "Imported \(panel.urls.count) PDF file(s)."
        }
    }

    private func pickStructuredBibliography() {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = false
        if panel.runModal() == .OK, let url = panel.url {
            let accessed = url.startAccessingSecurityScopedResource()
            defer { if accessed { url.stopAccessingSecurityScopedResource() } }
            do {
                let summary = try ExternalLibraryImporter.importFile(at: url)
                for col in summary.collections { try? state.store.saveCollection(col) }
                for pub in summary.publications { try? state.store.savePublication(pub) }
                for note in summary.notes { try? state.store.saveNote(note) }
                state.loadAllData()
                resultSummary = "Imported \(summary.publications.count) publications, \(summary.collections.count) collections, and \(summary.notes.count) notes."
            } catch {
                resultSummary = "Import failed: \(error.localizedDescription)"
            }
        }
    }

    private func pickExternalSQLite() {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = false
        if panel.runModal() == .OK, let url = panel.url {
            let accessed = url.startAccessingSecurityScopedResource()
            defer { if accessed { url.stopAccessingSecurityScopedResource() } }
            do {
                let summary = try ExternalLibraryImporter.importExternalReferenceSQLite(at: url)
                for col in summary.collections { try? state.store.saveCollection(col) }
                for pub in summary.publications { try? state.store.savePublication(pub) }
                for note in summary.notes { try? state.store.saveNote(note) }
                state.loadAllData()
                resultSummary = "Migrated \(summary.publications.count) papers, \(summary.collections.count) collections, and \(summary.notes.count) notes (source file untouched)."
            } catch {
                resultSummary = "SQLite migration failed: \(error.localizedDescription)"
            }
        }
    }
}
