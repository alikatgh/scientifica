// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import AppKit
import CoreSpotlight
import ScientificaCore
import SwiftUI
import UniformTypeIdentifiers

@main
struct ScientificaApp: App {
    @State private var appState = AppState()

    var body: some Scene {
        WindowGroup("Scientifica") {
            MainWorkbenchView(state: appState)
                .frame(minWidth: 1020, minHeight: 640)
                .tint(ScientificaTheme.accent)
                .onOpenURL { url in
                    appState.handleIncomingFileURL(url)
                }
                .onAppear {
                    ApplePlatformServices.indexPublicationsInSpotlight(appState.publications)
                }
                .onChange(of: appState.publications.count) { _, _ in
                    ApplePlatformServices.indexPublicationsInSpotlight(appState.publications)
                }
                .userActivity(ApplePlatformServices.handoffActivityType, element: appState.primaryPublication) { pub, activity in
                    ApplePlatformServices.configureHandoffActivity(activity, for: pub)
                }
                .onContinueUserActivity(CSSearchableItemActionType) { activity in
                    if let pubID = ApplePlatformServices.extractPublicationID(from: activity) {
                        appState.selectedPublicationIDs = [pubID]
                    }
                }
                .onContinueUserActivity(ApplePlatformServices.handoffActivityType) { activity in
                    if let pubID = ApplePlatformServices.extractPublicationID(from: activity) {
                        appState.selectedPublicationIDs = [pubID]
                    }
                }
        }
        .defaultSize(width: 1360, height: 860)
        .commands {
            CommandGroup(replacing: .newItem) {
                Button("Add by Identifier (DOI / arXiv / PMID / ISBN)…") {
                    appState.activeSheet = .addByIdentifier
                }
                .keyboardShortcut("i", modifiers: [.command, .shift])

                Button("New Publication Manually…") {
                    appState.activeSheet = .newPublication
                }
                .keyboardShortcut("n", modifiers: [.command])

                Button("New Collection…") {
                    appState.activeSheet = .newCollection(parentID: nil)
                }
                .keyboardShortcut("n", modifiers: [.command, .shift])

                Divider()

                Button("Open PDF or Scientific File…") {
                    let panel = NSOpenPanel()
                    panel.canChooseFiles = true
                    panel.canChooseDirectories = false
                    panel.allowsMultipleSelection = true
                    panel.message = "Open PDFs (.pdf) or scientific files (.ipynb, .csv, .tsv, .fasta, .fastq, .pdb, .cif, .sdf, .tex, .bib, .ris, .xfdf)"
                    if panel.runModal() == .OK {
                        for url in panel.urls {
                            appState.handleIncomingFileURL(url)
                        }
                    }
                }
                .keyboardShortcut("o", modifiers: [.command])

                Button("Import Library or PDFs…") {
                    appState.activeSheet = .importWizard
                }
                .keyboardShortcut("i", modifiers: [.command])

                Button("Scan Manuscript Citations (RTF / Markdown / LaTeX)…") {
                    appState.activeSheet = .manuscriptScan
                }
            }

            CommandMenu("Library") {
                Button("Scientific Command Palette (500+ Tools)…") {
                    appState.showCommandPalette.toggle()
                }
                .keyboardShortcut("k", modifiers: [.command])

                Divider()

                Button("Advanced Search…") {
                    appState.activeSheet = .advancedSearch(nil)
                }
                .keyboardShortcut("f", modifiers: [.command, .shift])

                Button("Find & Merge Duplicates…") {
                    appState.activeSheet = .duplicatesMerge
                }

                Button("Manage arXiv & Journal Feeds…") {
                    appState.activeSheet = .feedManager
                }

                Divider()

                Button("Retrieve Reference PDFs for Selected Paper") {
                    if let pub = appState.primaryPublication {
                        appState.activeInspectorTab = .references
                        appState.showInspector = true
                        appState.loadAndRetrieveReferences(for: pub)
                    }
                }
                .disabled(appState.primaryPublication == nil)

                Button("Fetch Open-Access PDF for Selected Paper") {
                    if let pub = appState.primaryPublication {
                        Task { await appState.fetchOpenAccessPDF(for: pub) }
                    }
                }
                .disabled(appState.primaryPublication == nil)

                Divider()

                Button("Copy Cite Command (\(appState.citeCommandFormat.rawValue))") {
                    appState.copyCiteCommand(for: selectedPublications())
                }
                .keyboardShortcut("c", modifiers: [.command, .option])
                .disabled(selectedPublications().isEmpty)

                Button("Copy Formatted Citation") {
                    let pubs = selectedPublications()
                    appState.copyFormattedCitation(for: pubs)
                }
                .keyboardShortcut("c", modifiers: [.command, .shift])
                .disabled(selectedPublications().isEmpty)

                Button("Create Bibliography / Export…") {
                    let ids = appState.selectedPublicationIDs.isEmpty
                        ? appState.filteredPublications.map(\.id)
                        : Array(appState.selectedPublicationIDs)
                    appState.activeSheet = .citations(ids)
                }
                .keyboardShortcut("b", modifiers: [.command, .shift])
            }

            CommandMenu("Workspaces") {
                ForEach(Array(appState.workspacePresets.enumerated()), id: \.element.id) { idx, preset in
                    Button {
                        appState.applyWorkspacePreset(preset)
                    } label: {
                        HStack {
                            Text(preset.name)
                            if appState.activePreset.id == preset.id {
                                Image(systemName: "checkmark")
                            }
                        }
                    }
                }

                Divider()

                Button("Manage Workspaces…") {
                    appState.activeSheet = .workspaceManager
                }

                Divider()

                Button(appState.showSidebar ? "Hide Collections Sidebar" : "Show Collections Sidebar") {
                    appState.showSidebar.toggle()
                }
                .keyboardShortcut("\\", modifiers: [.command])

                Button(appState.showInspector ? "Hide Research Inspector" : "Show Research Inspector") {
                    appState.showInspector.toggle()
                }
                .keyboardShortcut("i", modifiers: [.command, .option])

                Button(appState.splitComparisonEnabled ? "Disable Split Comparison" : "Enable Split Comparison") {
                    appState.splitComparisonEnabled.toggle()
                }
                .keyboardShortcut("d", modifiers: [.command, .shift])
            }
        }

        Settings {
            ScientificaSettingsView(state: appState)
        }

        // Native macOS Menu Bar Quick-Capture & Offline Scientific Companion
        MenuBarExtra("Scientifica", systemImage: "books.vertical") {
            ScientificaMenuBarCompanion(state: appState)
        }
        .menuBarExtraStyle(.window)
    }

    private func selectedPublications() -> [Publication] {
        let ids = appState.selectedPublicationIDs
        let selected = appState.publications.filter { ids.contains($0.id) }
        if !selected.isEmpty { return selected }
        if let primary = appState.primaryPublication { return [primary] }
        return []
    }
}

private struct ScientificaMenuBarCompanion: View {
    @Bindable var state: AppState
    @State private var quickInput: String = ""
    @State private var quickResult: String = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label("Scientifica Quick Capture", systemImage: "books.vertical")
                    .font(.headline)
                Spacer()
                Text("\(state.publications.count) papers")
                    .font(.caption.monospaced())
                    .foregroundStyle(.secondary)
            }

            HStack(spacing: 6) {
                TextField("DOI, arXiv ID, or formula (e.g. 532nm to eV)…", text: $quickInput)
                    .textFieldStyle(.roundedBorder)
                    .onSubmit { runQuickAction() }
                Button("Go") { runQuickAction() }
                    .buttonStyle(.borderedProminent)
                    .disabled(quickInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }

            if !quickResult.isEmpty {
                Text(quickResult)
                    .font(.caption.monospaced())
                    .padding(8)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color.secondary.opacity(0.1), in: RoundedRectangle(cornerRadius: 6))
                    .textSelection(.enabled)
            }

            Divider()

            HStack(spacing: 8) {
                Button {
                    if let clip = NSPasteboard.general.string(forType: .string), !clip.isEmpty {
                        let checks = ResearchIntegrityEngine.runStatCheck(on: clip)
                        if checks.isEmpty {
                            quickResult = "Clipboard statcheck: no APA test statistics detected."
                        } else {
                            let errs = checks.filter { $0.status != .consistent }.count
                            quickResult = "Clipboard statcheck: \(checks.count) test(s), \(errs) inconsistency(s)."
                        }
                    } else {
                        quickResult = "Clipboard is empty."
                    }
                } label: {
                    Label("statcheck Clipboard", systemImage: "checkmark.shield")
                }
                .buttonStyle(.bordered)
                .controlSize(.small)

                Button {
                    NSApp.activate(ignoringOtherApps: true)
                    state.showCommandPalette = true
                } label: {
                    Label("⌘K Palette", systemImage: "magnifyingglass")
                }
                .buttonStyle(.bordered)
                .controlSize(.small)

                Spacer()

                Button("Open Window") {
                    NSApp.activate(ignoringOtherApps: true)
                }
                .buttonStyle(.borderless)
                .controlSize(.small)
            }
        }
        .padding(14)
        .frame(width: 360)
    }

    private func runQuickAction() {
        let q = quickInput.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return }
        if let ans = OmniCommandCatalog.search(query: q, publications: [], limit: 1).first,
           ans.kind == .copyValue {
            quickResult = "\(ans.title): \(ans.copyValue ?? ans.subtitle)\n\(ans.subtitle)"
            return
        }
        quickResult = "Resolving scholarly identifier '\(q)'…"
        Task {
            do {
                let hit = try await state.metadataService.resolve(identifier: q)
                state.savePublication(hit.publication)
                state.selectedPublicationIDs = [hit.publication.id]
                quickResult = "Added: \(hit.publication.title)"
            } catch {
                quickResult = "Lookup failed: \(error.localizedDescription)"
            }
        }
    }
}
