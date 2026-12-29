// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import ScientificaCore
import SwiftUI
import UniformTypeIdentifiers

struct PublicationTableView: View {
    @Bindable var state: AppState
    @State private var isDropTargeted = false

    var body: some View {
        if case .feed(let feedID) = state.sidebarDestination,
           let feed = state.feeds.first(where: { $0.id == feedID }) {
            FeedReaderListView(state: state, feed: feed)
        } else {
            libraryContent
        }
    }

    private var libraryContent: some View {
        VStack(spacing: 0) {
            toolbar
            Divider()

            if state.sidebarDestination == .trash && !state.trashedPublications.isEmpty {
                HStack {
                    Text("Items in Trash are excluded from citations and search.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    Spacer()
                    Button("Restore Selected") {
                        state.restoreFromTrash(ids: state.selectedPublicationIDs)
                    }
                    .disabled(state.selectedPublicationIDs.isEmpty)
                    Button("Empty Trash", role: .destructive) {
                        state.emptyTrash()
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(Color.orange.opacity(0.08))
                Divider()
            }

            if state.sidebarDestination == .duplicates && !state.duplicateGroups.isEmpty {
                HStack {
                    Text("\(state.duplicateGroups.count) duplicate group(s) detected by DOI, arXiv ID, or title.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    Spacer()
                    Button("Resolve & Merge…") {
                        state.activeSheet = .duplicatesMerge
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(ScientificaTheme.accentSoft)
                Divider()
            }

            if state.libraryDisplayMode == .evidenceMatrix {
                EvidenceMatrixView(state: state)
            } else {
            let rows = state.filteredPublications
            if rows.isEmpty {
                ContentUnavailableView {
                    Label(
                        state.quickSearchQuery.isEmpty ? "No Papers Here Yet" : "No Matching Papers",
                        systemImage: "doc.text.magnifyingglass"
                    )
                } description: {
                    Text("Drop PDF files directly onto this window, add by DOI/arXiv/PMID (⌘⇧I), or import BibTeX/RIS/SQLite.")
                } actions: {
                    HStack {
                        Button("Add by Identifier…") { state.activeSheet = .addByIdentifier }
                            .buttonStyle(.borderedProminent)
                        Button("Import Files…") { state.activeSheet = .importWizard }
                            .buttonStyle(.bordered)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                Table(rows, selection: $state.selectedPublicationIDs) {
                    TableColumn("") { pub in
                        HStack(spacing: 4) {
                            Image(systemName: pub.isFavorite ? "star.fill" : "circle.fill")
                                .font(.system(size: pub.isFavorite ? 10 : 6))
                                .foregroundStyle(pub.isFavorite ? Color.orange : (pub.readStatus == .unread ? ScientificaTheme.accent : Color.clear))
                            if state.attachmentsFor(pub.id).contains(where: { $0.kind.isPDF }) {
                                Image(systemName: "doc.richtext.fill")
                                    .font(.system(size: 11))
                                    .foregroundStyle(ScientificaTheme.accent)
                            }
                        }
                    }
                    .width(34)

                    TableColumn("Title") { pub in
                        HStack(spacing: 6) {
                            Text(pub.title)
                                .font(.system(size: rowFontSize, weight: pub.readStatus == .unread ? .semibold : .regular))
                                .lineLimit(1)
                            if pub.integrityStatus.isWarning {
                                Text(pub.integrityStatus == .retracted ? "Retracted" : "Concern")
                                    .font(.system(size: 9.5, weight: .semibold))
                                    .padding(.horizontal, 5)
                                    .padding(.vertical, 1)
                                    .background(Color.red.opacity(0.14))
                                    .foregroundStyle(.red)
                                    .clipShape(RoundedRectangle(cornerRadius: 4))
                            } else if pub.integrityStatus == .supersededByPublished {
                                Text("Published")
                                    .font(.system(size: 9.5, weight: .semibold))
                                    .padding(.horizontal, 5)
                                    .padding(.vertical, 1)
                                    .background(ScientificaTheme.accentSoft)
                                    .foregroundStyle(ScientificaTheme.accent)
                                    .clipShape(RoundedRectangle(cornerRadius: 4))
                            }
                            if !pub.artifacts.isEmpty {
                                Image(systemName: "chevron.left.forwardslash.chevron.right")
                                    .font(.system(size: 9.5))
                                    .foregroundStyle(.secondary)
                                    .help("\(pub.artifacts.count) code/data artifact(s)")
                            }
                        }
                    }
                    .width(min: 220, ideal: 340)

                    TableColumn("Authors") { pub in
                        Text(pub.primaryAuthorsDisplay)
                            .font(.system(size: rowFontSize - 0.5))
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                    .width(min: 110, ideal: 155)

                    TableColumn("Year") { pub in
                        Text(pub.yearDisplay)
                            .font(.system(size: rowFontSize - 0.5).monospacedDigit())
                            .foregroundStyle(.secondary)
                    }
                    .width(50)

                    TableColumn("Venue") { pub in
                        Text(pub.venue.isEmpty ? "—" : pub.venue)
                            .font(.system(size: rowFontSize - 0.5))
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                    .width(min: 95, ideal: 145)

                    TableColumn("Citations") { pub in
                        Text(pub.citationCount.map { NumberFormatter.localizedString(from: NSNumber(value: $0), number: .decimal) } ?? "—")
                            .font(.system(size: rowFontSize - 1).monospacedDigit())
                            .foregroundStyle(.secondary)
                    }
                    .width(68)
                }
                .contextMenu(forSelectionType: UUID.self) { ids in
                    let selected = state.publications.filter { ids.contains($0.id) }
                    if let first = selected.first {
                        Button("Open PDF Reader") {
                            state.openPrimaryPDFOrFirstAttachment(for: first)
                        }
                        Button("Fetch Open-Access PDF") {
                            Task { await state.fetchOpenAccessPDF(for: first) }
                        }
                        Button("Retrieve Paper References & PDFs") {
                            state.activeInspectorTab = .references
                            state.showInspector = true
                            state.loadAndRetrieveReferences(for: first)
                        }
                        Button("Stage Paper for AI Chat") {
                            state.stageWholePaper(first)
                        }
                        Button(first.inReadingQueue ? "Remove from Reading Queue" : "Add to Reading Queue") {
                            var copy = first
                            copy.inReadingQueue.toggle()
                            state.savePublication(copy)
                        }
                        Button("Check Integrity & Preprint Update") {
                            state.checkIntegrity(for: first)
                        }
                        Divider()
                    }
                    Button("Copy Cite Command (\(state.citeCommandFormat.rawValue))") {
                        state.copyCiteCommand(for: selected)
                    }
                    Button("Copy Formatted Citation") {
                        state.copyFormattedCitation(for: selected)
                    }
                    Button("Copy BibTeX") {
                        state.copyFormattedCitation(for: selected, format: .bibTeX)
                    }
                    Button("Create Bibliography…") {
                        state.activeSheet = .citations(Array(ids))
                    }
                    Button("Export Journal Club Brief…") {
                        state.exportJournalClubBrief(title: selected.first?.title ?? "Research Brief", publications: selected)
                    }
                    Menu("Add to Collection") {
                        ForEach(state.collections) { col in
                            Button(col.name) {
                                state.assignPublications(ids, to: col.id)
                            }
                        }
                    }
                    Divider()
                    if state.sidebarDestination == .trash {
                        Button("Restore to Library") { state.restoreFromTrash(ids: ids) }
                    } else {
                        Button("Move to Trash", role: .destructive) { state.moveToTrash(ids: ids) }
                    }
                } primaryAction: { ids in
                    if let id = ids.first, let pub = state.publications.first(where: { $0.id == id }) {
                        state.openPrimaryPDFOrFirstAttachment(for: pub)
                    }
                }
            }
            }
        }
        .overlay(
            RoundedRectangle(cornerRadius: 8)
                .stroke(ScientificaTheme.accent, style: StrokeStyle(lineWidth: 2, dash: [6]))
                .padding(6)
                .opacity(isDropTargeted ? 1 : 0)
        )
        .onDrop(of: [.fileURL], isTargeted: $isDropTargeted) { providers in
            for provider in providers {
                _ = provider.loadObject(ofClass: URL.self) { url, _ in
                    guard let url else { return }
                    Task { @MainActor in
                        if url.pathExtension.lowercased() == "pdf" {
                            state.importPDF(from: url)
                        } else if let summary = try? ExternalLibraryImporter.importFile(at: url) {
                            for col in summary.collections { try? state.store.saveCollection(col) }
                            for pub in summary.publications { try? state.store.savePublication(pub) }
                            for note in summary.notes { try? state.store.saveNote(note) }
                            state.loadAllData()
                            state.statusBanner = "Imported \(summary.publications.count) publications from \(url.lastPathComponent)."
                        }
                    }
                }
            }
            return true
        }
    }

    private var rowFontSize: CGFloat {
        switch state.density {
        case .compact: return 11.5
        case .balanced: return 12.5
        case .spacious: return 13.5
        }
    }

    private var toolbar: some View {
        HStack(spacing: 8) {
            Button {
                state.activeSheet = .newPublication
            } label: {
                Image(systemName: "plus")
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
            .help("New Publication (⌘N)")

            Button {
                state.activeSheet = .importWizard
            } label: {
                Image(systemName: "square.and.arrow.down")
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
            .help("Import PDFs, BibTeX, RIS, CSL-JSON, or SQLite (⌘I)")

            Button {
                let ids = state.selectedPublicationIDs.isEmpty
                    ? state.filteredPublications.map(\.id)
                    : Array(state.selectedPublicationIDs)
                state.activeSheet = .citations(ids)
            } label: {
                Image(systemName: "quote.closing")
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
            .help("Create Citation / Bibliography (⌘⇧B)")

            Button {
                state.activeSheet = .manuscriptScan
            } label: {
                Image(systemName: "doc.badge.gearshape")
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
            .help("Scan Manuscript Citations")

            Picker("View", selection: $state.libraryDisplayMode) {
                ForEach(LibraryDisplayMode.allCases) { mode in
                    Text(mode.rawValue).tag(mode)
                }
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .frame(width: 158)
            .controlSize(.small)
            .help("Switch between Paper List and Evidence Synthesis Matrix")

            Divider().frame(height: 16)

            Picker("Sort", selection: Binding(
                get: { state.activePreset.sortColumn },
                set: { state.activePreset.sortColumn = $0 }
            )) {
                ForEach(SortColumn.allCases) { col in
                    Text(col.displayName).tag(col)
                }
            }
            .labelsHidden()
            .frame(width: 96)
            .controlSize(.small)

            Button {
                state.activePreset.sortDirection = state.activePreset.sortDirection == .ascending ? .descending : .ascending
            } label: {
                Image(systemName: state.activePreset.sortDirection == .ascending ? "arrow.up" : "arrow.down")
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
            .help("Toggle Sort Direction")

            Spacer()

            HStack(spacing: 4) {
                Image(systemName: "magnifyingglass")
                    .foregroundStyle(.secondary)
                    .font(.caption)
                TextField("Search library…", text: $state.quickSearchQuery)
                    .textFieldStyle(.plain)
                    .font(.system(size: 12))
                    .frame(width: 170)
                    .onChange(of: state.quickSearchQuery) { _, _ in
                        state.refreshFTSSearch()
                    }
                if !state.quickSearchQuery.isEmpty {
                    Button {
                        state.quickSearchQuery = ""
                        state.ftsMatchIDs = []
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundStyle(.secondary)
                            .font(.caption)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 7)
            .padding(.vertical, 4)
            .background(ScientificaTheme.secondarySurface)
            .clipShape(RoundedRectangle(cornerRadius: 6))
            .overlay(RoundedRectangle(cornerRadius: 6).stroke(ScientificaTheme.separator, lineWidth: 0.5))

            Picker("Scope", selection: $state.searchScope) {
                ForEach(SearchScope.allCases) { scope in
                    Text(scope.rawValue).tag(scope)
                }
            }
            .labelsHidden()
            .frame(width: 150)
            .controlSize(.small)
            .onChange(of: state.searchScope) { _, _ in
                state.refreshFTSSearch()
            }

            Button {
                state.activeSheet = .advancedSearch(nil)
            } label: {
                Image(systemName: "line.3.horizontal.decrease.circle")
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
            .help("Advanced Search (⌘⇧F)")
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 7)
        .background(ScientificaTheme.surface)
    }
}

struct FeedReaderListView: View {
    @Bindable var state: AppState
    let feed: LiteratureFeed

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(feed.title)
                        .font(.headline)
                    Text(feed.feedURL)
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                Spacer()
                Button {
                    Task { await state.refreshFeed(feed) }
                } label: {
                    Label("Refresh Feed", systemImage: "arrow.clockwise")
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.small)
            }
            .padding(12)
            Divider()

            if feed.articles.isEmpty {
                ContentUnavailableView(
                    "No Feed Articles Loaded",
                    systemImage: "dot.radiowaves.up.forward",
                    description: Text("Click Refresh Feed to fetch the latest papers from this RSS / arXiv feed.")
                )
            } else {
                List(feed.articles) { article in
                    VStack(alignment: .leading, spacing: 6) {
                        HStack(alignment: .top) {
                            Text(article.title)
                                .font(.system(size: 13, weight: .semibold))
                            Spacer()
                            Button("Add to Library") {
                                let pub = Publication(
                                    type: article.arxivID != nil ? .preprint : .journalArticle,
                                    title: article.title,
                                    creators: article.authors.map { Creator.parse($0) },
                                    year: article.publishedAt.map { Calendar.current.component(.year, from: $0) },
                                    venue: article.arxivID != nil ? "arXiv" : feed.title,
                                    doi: article.doi,
                                    arxivID: article.arxivID,
                                    url: article.linkURL,
                                    abstractText: article.summary
                                )
                                let hit = DiscoveryHit(id: article.id, publication: pub, openAccessPDFURL: article.pdfURL, providerName: feed.title)
                                Task { await state.addPaperFromHit(hit, fetchPDF: true) }
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                        }
                        if !article.authors.isEmpty {
                            Text(article.authors.joined(separator: ", "))
                                .font(.caption)
                                .foregroundStyle(.secondary)
                                .lineLimit(1)
                        }
                        if !article.summary.isEmpty {
                            Text(article.summary)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                                .lineLimit(3)
                        }
                    }
                    .padding(.vertical, 4)
                }
            }
        }
    }
}
