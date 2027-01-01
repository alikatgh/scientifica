// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import ScientificaCore
import SwiftUI

struct MainWorkbenchView: View {
    @Bindable var state: AppState

    var body: some View {
        VStack(spacing: 0) {
            DocumentTabStripView(state: state)
            Divider()

            HSplitView {
                if state.showSidebar {
                    LibrarySidebarView(state: state)
                        .frame(minWidth: 205, idealWidth: CGFloat(state.activePreset.sidebarWidth), maxWidth: 320)
                }

                centerPane
                    .frame(minWidth: 460, maxWidth: .infinity, maxHeight: .infinity)

                if state.showInspector {
                    InspectorSidebarView(state: state)
                        .frame(minWidth: 320, idealWidth: CGFloat(state.activePreset.inspectorWidth), maxWidth: 480)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)

            if let status = state.statusBanner {
                Divider()
                HStack(spacing: 8) {
                    Circle()
                        .fill(ScientificaTheme.accent)
                        .frame(width: 7, height: 7)
                    Text(status)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                    Spacer()
                    Button {
                        state.statusBanner = nil
                    } label: {
                        Image(systemName: "xmark")
                            .font(.caption2)
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(.secondary)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 5)
                .background(ScientificaTheme.secondarySurface)
            }
        }
        .sheet(item: $state.activeSheet) { sheet in
            sheetView(for: sheet)
        }
        .sheet(item: $state.inspectedScientificFile) { summary in
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(summary.filename).font(.headline)
                        Text(summary.headline).font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Button("Done") { state.inspectedScientificFile = nil }
                        .buttonStyle(.borderedProminent)
                }
                Divider()
                HStack(spacing: 8) {
                    ForEach(summary.metrics, id: \.self) { m in
                        Text(m)
                            .font(.caption.monospaced())
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(ScientificaTheme.secondarySurface)
                            .clipShape(RoundedRectangle(cornerRadius: 4))
                    }
                }
                ScrollView {
                    Text(summary.previewText)
                        .font(.system(.caption, design: .monospaced))
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(10)
                        .background(ScientificaTheme.secondarySurface)
                        .clipShape(RoundedRectangle(cornerRadius: 6))
                }
            }
            .padding(18)
            .frame(minWidth: 560, minHeight: 420)
        }
        .overlay {
            if state.showCommandPalette {
                CommandPaletteOverlay(state: state)
                    .transition(.opacity)
            }
        }
    }

    @ViewBuilder
    private var centerPane: some View {
        if let activeTab = state.activeTab,
           let attachment = state.attachments.first(where: { $0.id == activeTab.attachmentID }) {
            if state.splitComparisonEnabled {
                HSplitView {
                    readerView(for: attachment)
                    if let secondary = state.secondaryTab,
                       let secondAtt = state.attachments.first(where: { $0.id == secondary.attachmentID }) {
                        readerView(for: secondAtt)
                    } else {
                        SplitComparisonPickerView(state: state)
                    }
                }
            } else {
                readerView(for: attachment)
            }
        } else {
            switch state.sidebarDestination {
            case .prismaReview:
                PrismaScreeningView(state: state)
            case .labNotebook:
                LabNotebookView(state: state)
            case .statsWorkbench:
                StatsWorkbenchView(state: state)
            case .peerReview:
                PeerReviewStudioView(state: state)
            case .collaboration:
                CollaborationView(state: state)
            case .scientificToolkit:
                ScientificToolkitView(state: state)
            default:
                PublicationTableView(state: state)
            }
        }
    }

    @ViewBuilder
    private func readerView(for attachment: Attachment) -> some View {
        switch attachment.kind {
        case .managedPDF, .linkedPDF:
            PDFReaderView(state: state, attachment: attachment)
        case .htmlSnapshot, .epub:
            SnapshotWebReaderView(state: state, attachment: attachment)
        case .webLink, .supplementalFile:
            ContentUnavailableView(
                attachment.filename,
                systemImage: "doc",
                description: Text("Open this attachment in its default macOS application.")
            )
        }
    }

    @ViewBuilder
    private func sheetView(for sheet: ActiveSheet) -> some View {
        switch sheet {
        case .addByIdentifier:
            AddByIdentifierSheet(state: state)
        case .newPublication:
            NewPublicationSheet(state: state)
        case .advancedSearch(let existing):
            AdvancedSearchSheet(state: state, editing: existing)
        case .citations(let ids):
            CitationDialogSheet(state: state, publicationIDs: ids)
        case .duplicatesMerge:
            DuplicatesMergeSheet(state: state)
        case .manuscriptScan:
            ManuscriptScanSheet(state: state)
        case .workspaceManager:
            WorkspaceManagerSheet(state: state)
        case .importWizard:
            ImportWizardSheet(state: state)
        case .feedManager:
            FeedManagerSheet(state: state)
        case .newCollection(let parentID):
            NewCollectionSheet(state: state, parentID: parentID)
        }
    }
}

struct DocumentTabStripView: View {
    @Bindable var state: AppState

    var body: some View {
        HStack(spacing: 4) {
            Button {
                state.showSidebar.toggle()
            } label: {
                Image(systemName: "sidebar.left")
                    .font(.system(size: 13))
                    .frame(width: 26, height: 24)
            }
            .buttonStyle(.borderless)
            .help("Toggle Collections Sidebar (⌘\\)")

            // Permanent Library Tab
            tabButton(
                title: "Library",
                symbol: "books.vertical",
                isActive: state.activeTabID == nil,
                onSelect: { state.activeTabID = nil },
                onClose: nil
            )

            // Open Document Tabs
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 4) {
                    ForEach(state.openTabs) { tab in
                        tabButton(
                            title: tab.title,
                            symbol: tab.kind.isPDF ? "doc.richtext" : "safari",
                            isActive: state.activeTabID == tab.id,
                            onSelect: { state.activeTabID = tab.id },
                            onClose: { state.closeTab(tab.id) }
                        )
                    }
                }
            }

            Spacer(minLength: 8)

            Button {
                state.showCommandPalette.toggle()
            } label: {
                HStack(spacing: 4) {
                    Image(systemName: "magnifyingglass")
                        .font(.system(size: 11))
                    Text("Tools & Constants")
                        .font(.system(size: 11))
                    Text("⌘K")
                        .font(.system(size: 10, weight: .medium, design: .monospaced))
                        .foregroundStyle(.secondary)
                }
                .padding(.horizontal, 8)
                .padding(.vertical, 4)
                .background(ScientificaTheme.secondarySurface)
                .clipShape(RoundedRectangle(cornerRadius: 6))
                .overlay(RoundedRectangle(cornerRadius: 6).stroke(ScientificaTheme.separator, lineWidth: 0.5))
            }
            .buttonStyle(.plain)
            .help("Open Scientific Command Palette — 500+ Offline Tools, Constants & Units (⌘K)")

            // Bloomberg-style Workspace Preset Switcher
            Menu {
                ForEach(state.workspacePresets) { preset in
                    Button {
                        state.applyWorkspacePreset(preset)
                    } label: {
                        HStack {
                            Text(preset.name)
                            if state.activePreset.id == preset.id {
                                Image(systemName: "checkmark")
                            }
                        }
                    }
                }
                Divider()
                Button("Manage & Export Workspaces…") {
                    state.activeSheet = .workspaceManager
                }
            } label: {
                HStack(spacing: 4) {
                    Image(systemName: "rectangle.3.group")
                        .font(.system(size: 11))
                    Text(state.activePreset.name)
                        .font(.system(size: 11, weight: .medium))
                        .lineLimit(1)
                }
                .padding(.horizontal, 8)
                .padding(.vertical, 4)
                .background(ScientificaTheme.secondarySurface)
                .clipShape(RoundedRectangle(cornerRadius: 6))
                .overlay(RoundedRectangle(cornerRadius: 6).stroke(ScientificaTheme.separator, lineWidth: 0.5))
            }
            .menuStyle(.borderlessButton)
            .fixedSize()
            .help("Switch Research Workspace Layout")

            Button {
                state.activeSheet = .addByIdentifier
            } label: {
                Label("Add DOI", systemImage: "wand.and.stars")
                    .font(.system(size: 11, weight: .medium))
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.small)
            .help("Add Paper by DOI, arXiv, PMID, PMCID, or ISBN (⌘⇧I)")

            Button {
                state.showInspector.toggle()
            } label: {
                Image(systemName: "sidebar.right")
                    .font(.system(size: 13))
                    .frame(width: 26, height: 24)
            }
            .buttonStyle(.borderless)
            .help("Toggle Research Inspector (⌘⌥I)")
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background(ScientificaTheme.surface)
    }

    private func tabButton(
        title: String,
        symbol: String,
        isActive: Bool,
        onSelect: @escaping () -> Void,
        onClose: (() -> Void)?
    ) -> some View {
        HStack(spacing: 5) {
            Image(systemName: symbol)
                .font(.system(size: 11))
                .foregroundStyle(isActive ? ScientificaTheme.accent : .secondary)
            Text(title)
                .font(.system(size: 12, weight: isActive ? .semibold : .regular))
                .lineLimit(1)
                .frame(maxWidth: 170, alignment: .leading)
            if let onClose {
                Button(action: onClose) {
                    Image(systemName: "xmark")
                        .font(.system(size: 9, weight: .semibold))
                        .foregroundStyle(.secondary)
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(isActive ? ScientificaTheme.accentSoft : Color.clear)
        .clipShape(RoundedRectangle(cornerRadius: 6))
        .overlay(
            RoundedRectangle(cornerRadius: 6)
                .stroke(isActive ? ScientificaTheme.accent.opacity(0.35) : Color.clear, lineWidth: 1)
        )
        .contentShape(Rectangle())
        .onTapGesture(perform: onSelect)
    }
}

struct SplitComparisonPickerView: View {
    @Bindable var state: AppState

    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: "rectangle.split.2x1")
                .font(.system(size: 28))
                .foregroundStyle(.secondary)
            Text("Side-by-Side Comparison")
                .font(.headline)
            Text("Choose a second PDF from your library to compare beside the open article.")
                .font(.caption)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .frame(maxWidth: 260)

            let pdfs = state.attachments.filter { $0.kind.isPDF }
            if pdfs.isEmpty {
                Text("Import or download a second PDF to compare.")
                    .font(.caption)
                    .foregroundStyle(.tertiary)
            } else {
                List(pdfs) { att in
                    Button {
                        state.openAttachmentInTab(att, asSecondary: true)
                    } label: {
                        HStack {
                            Image(systemName: "doc.richtext")
                                .foregroundStyle(ScientificaTheme.accent)
                            Text(att.title)
                                .lineLimit(1)
                            Spacer()
                            Text("\(att.pageCount) pp.")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                    }
                    .buttonStyle(.plain)
                }
                .frame(maxWidth: 340, maxHeight: 240)
            }

            Button("Close Split View") {
                state.splitComparisonEnabled = false
            }
            .buttonStyle(.bordered)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(ScientificaTheme.secondarySurface.opacity(0.4))
    }
}
