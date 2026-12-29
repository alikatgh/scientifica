// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import AppKit
import ScientificaCore
import SwiftUI

/// Calm, keyboard-first Scientific Command Palette (`⌘K`):
/// Keeps the main interface quiet and uncluttered while placing 500+ verified scientific tools,
/// inline dimensional unit conversions, formula molar mass, GRIM checks, CODATA 2022 constants,
/// periodic table elements, codons, buffers, checklists, and library papers one keystroke away.
struct CommandPaletteOverlay: View {
    @Bindable var state: AppState
    @FocusState private var queryFocused: Bool
    @State private var query: String = ""
    @State private var selectedIndex: Int = 0

    private var results: [OmniSearchResult] {
        OmniCommandCatalog.search(query: query, publications: state.activePublications, limit: 24)
    }

    var body: some View {
        ZStack {
            Color.black.opacity(0.28)
                .ignoresSafeArea()
                .onTapGesture {
                    state.showCommandPalette = false
                }

            VStack(spacing: 0) {
                HStack(spacing: 10) {
                    Image(systemName: "magnifyingglass")
                        .font(.system(size: 15, weight: .medium))
                        .foregroundStyle(ScientificaTheme.accent)
                    TextField(
                        "Try: 532 nm to eV · MW C6H12O6 · grim 3.45 18 · codon AUG · hbar · ANOVA · paper title…",
                        text: $query
                    )
                    .textFieldStyle(.plain)
                    .font(.system(size: 14.5))
                    .focused($queryFocused)
                    .onChange(of: query) { _, _ in
                        selectedIndex = 0
                    }
                    .onKeyPress(.downArrow) {
                        if !results.isEmpty {
                            selectedIndex = (selectedIndex + 1) % results.count
                        }
                        return .handled
                    }
                    .onKeyPress(.upArrow) {
                        if !results.isEmpty {
                            selectedIndex = (selectedIndex - 1 + results.count) % results.count
                        }
                        return .handled
                    }
                    .onSubmit {
                        if !results.isEmpty {
                            let idx = min(selectedIndex, results.count - 1)
                            execute(results[idx])
                        }
                    }

                    if !query.isEmpty {
                        Button {
                            query = ""
                            selectedIndex = 0
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .foregroundStyle(.secondary)
                        }
                        .buttonStyle(.plain)
                    }

                    Text("\(OmniCommandCatalog.totalIndexedCapabilitiesCount)+ tools")
                        .font(.caption2.monospacedDigit())
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(ScientificaTheme.secondarySurface)
                        .clipShape(RoundedRectangle(cornerRadius: 4))
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 13)

                Divider()

                ScrollView {
                    LazyVStack(spacing: 2) {
                        ForEach(Array(results.enumerated()), id: \.element.id) { idx, item in
                            Button {
                                execute(item)
                            } label: {
                                HStack(spacing: 10) {
                                    Image(systemName: icon(for: item))
                                        .font(.system(size: 13))
                                        .foregroundStyle(item.kind == .inlineAnswer ? ScientificaTheme.accent : .secondary)
                                        .frame(width: 20)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(item.title)
                                            .font(.system(size: 13, weight: item.kind == .inlineAnswer ? .semibold : .medium))
                                            .foregroundStyle(.primary)
                                            .lineLimit(1)
                                        Text(item.subtitle)
                                            .font(.caption)
                                            .foregroundStyle(.secondary)
                                            .lineLimit(1)
                                    }
                                    Spacer()
                                    Text(item.category)
                                        .font(.caption2)
                                        .foregroundStyle(.secondary)
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 2)
                                        .background(ScientificaTheme.secondarySurface)
                                        .clipShape(RoundedRectangle(cornerRadius: 4))
                                }
                                .padding(.horizontal, 12)
                                .padding(.vertical, 8)
                                .background(idx == selectedIndex ? ScientificaTheme.accentSoft : Color.clear)
                                .clipShape(RoundedRectangle(cornerRadius: 6))
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .onHover { hovering in
                                if hovering { selectedIndex = idx }
                            }
                        }
                    }
                    .padding(8)
                }
                .frame(maxHeight: 380)

                Divider()

                HStack {
                    Text("↵ Execute or Copy · Esc Close · Everything runs 100% offline")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                    Spacer()
                    Button("Open Full Toolkit") {
                        state.showCommandPalette = false
                        state.sidebarDestination = .scientificToolkit
                        state.activeTabID = nil
                    }
                    .buttonStyle(.borderless)
                    .font(.caption)
                    .foregroundStyle(ScientificaTheme.accent)
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
                .background(ScientificaTheme.secondarySurface.opacity(0.6))
            }
            .frame(width: 660)
            .background(ScientificaTheme.surface)
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(ScientificaTheme.separator, lineWidth: 1))
            .shadow(color: Color.black.opacity(0.22), radius: 24, y: 10)
            .padding(.top, -60)
        }
        .onAppear {
            queryFocused = true
            selectedIndex = 0
        }
        .onExitCommand {
            state.showCommandPalette = false
        }
    }

    private func execute(_ item: OmniSearchResult) {
        switch item.kind {
        case .inlineAnswer, .referenceItem:
            let toCopy = item.copyValue ?? item.title
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(toCopy, forType: .string)
            state.statusBanner = "Copied: \(item.title)"
        case .openStudio:
            state.activeTabID = nil
            switch item.targetKey {
            case "prisma": state.sidebarDestination = .prismaReview
            case "eln": state.sidebarDestination = .labNotebook
            case "stats": state.sidebarDestination = .statsWorkbench
            case "rebuttal": state.sidebarDestination = .peerReview
            case "collab": state.sidebarDestination = .collaboration
            default: break
            }
        case .openToolkitTab:
            state.activeTabID = nil
            state.selectedToolkitTab = item.targetKey ?? "chemistry"
            state.sidebarDestination = .scientificToolkit
        case .openPaper:
            if let key = item.targetKey, let uuid = UUID(uuidString: key),
               let pub = state.activePublications.first(where: { $0.id == uuid }) {
                state.sidebarDestination = .allPapers
                state.selectedPublicationIDs = [pub.id]
                state.openPrimaryPDFOrFirstAttachment(for: pub)
            }
        }
        state.showCommandPalette = false
    }

    private func icon(for item: OmniSearchResult) -> String {
        switch item.kind {
        case .inlineAnswer: return "equal.circle.fill"
        case .openStudio: return "square.grid.2x2"
        case .openToolkitTab: return "wrench.and.screwdriver"
        case .openPaper: return "doc.text"
        case .referenceItem: return "book.closed"
        }
    }
}
