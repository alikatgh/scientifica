// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import AppKit
import ScientificaCore
import SwiftUI

struct ScientificaSettingsView: View {
    @Bindable var state: AppState
    @State private var backupMessage: String? = nil

    var body: some View {
        TabView {
            generalTab
                .tabItem { Label("General", systemImage: "gearshape") }

            readerTab
                .tabItem { Label("Reader", systemImage: "doc.richtext") }

            citationsTab
                .tabItem { Label("Citations", systemImage: "quote.closing") }

            storageTab
                .tabItem { Label("Storage & Index", systemImage: "internaldrive") }
        }
        .padding(16)
        .frame(width: 520, height: 340)
    }

    private var generalTab: some View {
        Form {
            Picker("Table Density", selection: $state.density) {
                ForEach(DensityMode.allCases) { d in
                    Text(d.rawValue).tag(d)
                }
            }
            Toggle("Show Collections Sidebar", isOn: $state.showSidebar)
            Toggle("Show Tag Filter Bar", isOn: $state.showTagBar)
            Toggle("Show Research Inspector", isOn: $state.showInspector)
            Section("About Scientifica") {
                LabeledContent(
                    "Version",
                    value: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "6.5.0"
                )
                LabeledContent("Publisher", value: "Aulenor LLC")
                LabeledContent("Privacy", value: "Local-first SQLite · Zero Telemetry")
            }
        }
        .formStyle(.grouped)
    }

    private var readerTab: some View {
        Form {
            Picker("Default PDF Flow", selection: $state.readerFlowMode) {
                ForEach(ReaderFlowMode.allCases) { mode in
                    Text(mode.rawValue).tag(mode)
                }
            }
            Picker("Default PDF Zoom", selection: $state.readerZoomMode) {
                ForEach(ReaderZoomMode.allCases) { zoom in
                    Text(zoom.rawValue).tag(zoom)
                }
            }
            Toggle("Split Side-by-Side Comparison", isOn: $state.splitComparisonEnabled)
        }
        .formStyle(.grouped)
    }

    private var citationsTab: some View {
        Form {
            Picker("Default Citation Style", selection: Binding(
                get: { state.defaultCitationStyle },
                set: { s in
                    state.defaultCitationStyle = s
                    try? state.store.saveSetting(s, forKey: "default_citation_style")
                }
            )) {
                ForEach(CitationStyle.allCases) { style in
                    Text(style.rawValue).tag(style)
                }
            }
            Picker("Quick Cite Command (⌘⌥C)", selection: Binding(
                get: { state.citeCommandFormat },
                set: { fmt in
                    state.citeCommandFormat = fmt
                    try? state.store.saveSetting(fmt, forKey: "cite_command_format")
                }
            )) {
                ForEach(CiteCommandFormat.allCases) { f in
                    Text(f.rawValue).tag(f)
                }
            }

            Section("Live Auto-Sync .bib (LaTeX / Overleaf / Typst / Quarto)") {
                if let name = state.liveBibSyncPathDisplay, !name.isEmpty {
                    HStack {
                        Label("Syncing automatically to \(name)", systemImage: "arrow.triangle.2.circlepath.circle.fill")
                            .font(.caption)
                            .foregroundStyle(ScientificaTheme.accent)
                        Spacer()
                        Button("Disconnect") { state.disableLiveBibTeXSync() }
                            .controlSize(.small)
                    }
                } else {
                    Button("Choose Auto-Synced references.bib File…") {
                        let panel = NSSavePanel()
                        panel.nameFieldStringValue = "references.bib"
                        if panel.runModal() == .OK, let url = panel.url {
                            state.configureLiveBibTeXSync(url: url)
                        }
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)
                }
            }
            Text("Used for Quick Copy (⌘⇧C), Quick Cite (⌘⌥C), Bibliography export (⌘⇧B), and Manuscript Scanning.")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .formStyle(.grouped)
    }

    private var storageTab: some View {
        Form {
            Section("Full-Text Index (SQLite FTS5)") {
                LabeledContent("Publications", value: "\(state.indexStats.totalPublications)")
                LabeledContent("Indexed PDFs", value: "\(state.indexStats.indexedPDFCount)")
                LabeledContent("Indexed PDF Pages", value: "\(state.indexStats.totalIndexedPages)")
                LabeledContent("Indexed Notes", value: "\(state.indexStats.indexedNoteCount)")
            }
            Section("Database Location & Safe Backups") {
                LabeledContent("Database", value: state.store.databaseURL.lastPathComponent)
                HStack {
                    Button("Create SQLite Backup Snapshot…") {
                        let panel = NSSavePanel()
                        panel.nameFieldStringValue = "scientifica-backup-\(Int(Date().timeIntervalSince1970)).sqlite"
                        if panel.runModal() == .OK, let url = panel.url {
                            do {
                                try state.store.createBackupSnapshot(to: url)
                                backupMessage = "Backup created safely at \(url.lastPathComponent)."
                            } catch {
                                backupMessage = error.localizedDescription
                            }
                        }
                    }
                    .buttonStyle(.borderedProminent)
                }
                if let backupMessage {
                    Text(backupMessage)
                        .font(.caption)
                        .foregroundStyle(ScientificaTheme.accent)
                }
            }
        }
        .formStyle(.grouped)
    }
}
