// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import ScientificaCore
import SwiftUI

struct LibrarySidebarView: View {
    @Bindable var state: AppState
    @State private var tagFilterText: String = ""

    var body: some View {
        VStack(spacing: 0) {
            List(selection: Binding(
                get: { state.sidebarDestination },
                set: { newVal in
                    state.sidebarDestination = newVal
                    state.activeTabID = nil
                }
            )) {
                Section("Library") {
                    sidebarRow("All Papers", symbol: "books.vertical", count: state.activePublications.count)
                        .tag(SidebarDestination.allPapers)
                    sidebarRow("Favorites", symbol: "star", count: state.activePublications.filter(\.isFavorite).count)
                        .tag(SidebarDestination.favorites)
                    sidebarRow("Reading Queue", symbol: "bookmark.circle", count: state.activePublications.filter(\.inReadingQueue).count)
                        .tag(SidebarDestination.readingQueue)
                    sidebarRow("Recently Read", symbol: "clock", count: state.activePublications.filter { $0.lastOpenedAt != nil }.count)
                        .tag(SidebarDestination.recentlyRead)
                    sidebarRow("Unfiled", symbol: "tray", count: state.activePublications.filter { $0.collectionIDs.isEmpty }.count)
                        .tag(SidebarDestination.unfiled)
                    sidebarRow("Duplicates", symbol: "doc.on.doc", count: state.duplicateGroups.count)
                        .tag(SidebarDestination.duplicates)
                    sidebarRow("Trash", symbol: "trash", count: state.trashedPublications.count)
                        .tag(SidebarDestination.trash)
                }

                Section("Research Studio") {
                    sidebarRow("PRISMA Review", symbol: "checklist", count: state.prismaFlowCounts.conflictCount)
                        .tag(SidebarDestination.prismaReview)
                    sidebarRow("Lab Notebook", symbol: "flask", count: state.labEntries.count)
                        .tag(SidebarDestination.labNotebook)
                    sidebarRow("Biostatistics", symbol: "chart.bar.xaxis", count: 0)
                        .tag(SidebarDestination.statsWorkbench)
                    sidebarRow("Peer Review", symbol: "text.bubble", count: state.rebuttalProjects.count)
                        .tag(SidebarDestination.peerReview)
                    sidebarRow("Collaboration", symbol: "person.2.wave.2", count: state.labRooms.count)
                        .tag(SidebarDestination.collaboration)
                    sidebarRow("Toolkit (⌘K)", symbol: "wrench.and.screwdriver", count: 0)
                        .tag(SidebarDestination.scientificToolkit)
                }

                Section {
                    ForEach(rootCollections) { col in
                        collectionTreeRows(collection: col, depth: 0)
                    }
                } header: {
                    HStack {
                        Text("Collections")
                        Spacer()
                        Button {
                            state.activeSheet = .newCollection(parentID: nil)
                        } label: {
                            Image(systemName: "folder.badge.plus")
                                .font(.caption)
                        }
                        .buttonStyle(.plain)
                        .help("New Collection")
                    }
                }

                if !state.savedSearches.isEmpty {
                    Section("Saved Searches") {
                        ForEach(state.savedSearches) { search in
                            Label(search.name, systemImage: "magnifyingglass")
                                .tag(SidebarDestination.savedSearch(search.id))
                                .contextMenu {
                                    Button("Edit Search…") {
                                        state.activeSheet = .advancedSearch(search)
                                    }
                                    Button("Delete", role: .destructive) {
                                        try? state.store.deleteSavedSearch(id: search.id)
                                        state.savedSearches.removeAll { $0.id == search.id }
                                    }
                                }
                        }
                    }
                }

                Section {
                    ForEach(state.feeds) { feed in
                        HStack {
                            Label(feed.title, systemImage: "dot.radiowaves.up.forward")
                                .lineLimit(1)
                            Spacer()
                            if !feed.articles.isEmpty {
                                Text("\(feed.articles.count)")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                                    .monospacedDigit()
                            }
                        }
                        .tag(SidebarDestination.feed(feed.id))
                        .contextMenu {
                            Button("Refresh Feed") {
                                Task { await state.refreshFeed(feed) }
                            }
                            Button("Remove Feed", role: .destructive) {
                                try? state.store.deleteFeed(id: feed.id)
                                state.feeds.removeAll { $0.id == feed.id }
                            }
                        }
                    }
                } header: {
                    HStack {
                        Text("Feeds")
                        Spacer()
                        Button {
                            state.activeSheet = .feedManager
                        } label: {
                            Image(systemName: "plus")
                                .font(.caption)
                        }
                        .buttonStyle(.plain)
                        .help("Add arXiv / RSS Feed")
                    }
                }
            }
            .listStyle(.sidebar)

            if state.showTagBar {
                Divider()
                tagSelectorPane
            }
        }
    }

    private var rootCollections: [ResearchCollection] {
        state.collections.filter { $0.parentID == nil }
    }

    private func childCollections(of parentID: UUID) -> [ResearchCollection] {
        state.collections.filter { $0.parentID == parentID }
    }

    @ViewBuilder
    private func collectionTreeRows(collection: ResearchCollection, depth: Int) -> some View {
        let count = state.activePublications.filter {
            !state.collectDescendantCollectionIDs(root: collection.id).isDisjoint(with: $0.collectionIDs)
        }.count
        HStack(spacing: 6) {
            if depth > 0 {
                Spacer().frame(width: CGFloat(depth) * 12)
            }
            Image(systemName: collection.isReferenceCollection ? "books.vertical.fill" : collection.iconName)
                .font(.system(size: 12))
                .foregroundStyle(collection.isReferenceCollection ? ScientificaTheme.accent : .secondary)
            Text(collection.name)
                .lineLimit(1)
            Spacer()
            if count > 0 {
                Text("\(count)")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
            }
        }
        .tag(SidebarDestination.collection(collection.id))
        .contextMenu {
            Button("New Subcollection…") {
                state.activeSheet = .newCollection(parentID: collection.id)
            }
            Button("Export Collection Bibliography…") {
                let ids = state.activePublications.filter { $0.collectionIDs.contains(collection.id) }.map(\.id)
                state.activeSheet = .citations(ids)
            }
            Divider()
            Button("Delete Collection", role: .destructive) {
                state.deleteCollection(collection)
            }
        }

        ForEach(childCollections(of: collection.id)) { child in
            AnyView(collectionTreeRows(collection: child, depth: depth + 1))
        }
    }

    private func sidebarRow(_ title: String, symbol: String, count: Int) -> some View {
        HStack {
            Label(title, systemImage: symbol)
            Spacer()
            if count > 0 {
                Text("\(count)")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
            }
        }
    }

    private var tagSelectorPane: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text("Tags")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                Spacer()
                if state.selectedTag != nil {
                    Button("Clear") {
                        state.selectedTag = nil
                    }
                    .font(.caption2)
                    .buttonStyle(.plain)
                    .foregroundStyle(ScientificaTheme.accent)
                }
            }

            TextField("Filter tags…", text: $tagFilterText)
                .textFieldStyle(.roundedBorder)
                .controlSize(.small)

            ScrollView {
                let filtered = state.allTags.filter {
                    tagFilterText.isEmpty || $0.name.localizedCaseInsensitiveContains(tagFilterText)
                }
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 72), spacing: 4)], alignment: .leading, spacing: 4) {
                    ForEach(filtered, id: \.name) { item in
                        let selected = state.selectedTag == item.name
                        Button {
                            state.selectedTag = selected ? nil : item.name
                        } label: {
                            Text("\(item.name) (\(item.count))")
                                .font(.system(size: 10.5, weight: selected ? .semibold : .regular))
                                .lineLimit(1)
                                .padding(.horizontal, 6)
                                .padding(.vertical, 3)
                                .background(selected ? ScientificaTheme.accent : ScientificaTheme.secondarySurface)
                                .foregroundStyle(selected ? Color.white : ScientificaTheme.textPrimary)
                                .clipShape(RoundedRectangle(cornerRadius: 4))
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .frame(height: 92)
        }
        .padding(8)
        .background(ScientificaTheme.surface)
    }
}
