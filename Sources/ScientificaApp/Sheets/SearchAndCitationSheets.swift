// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import AppKit
import ScientificaCore
import SwiftUI

struct AdvancedSearchSheet: View {
    @Bindable var state: AppState
    let editing: SavedSearch?
    @Environment(\.dismiss) private var dismiss

    @State private var name: String = ""
    @State private var matchAll: Bool = true
    @State private var conditions: [SearchCondition] = [SearchCondition()]

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(editing == nil ? "Advanced & Saved Search" : "Edit Saved Search")
                .font(.title3.weight(.semibold))

            HStack {
                TextField("Saved search name…", text: $name)
                    .textFieldStyle(.roundedBorder)
                Picker("Match", selection: $matchAll) {
                    Text("Match ALL rules").tag(true)
                    Text("Match ANY rule").tag(false)
                }
                .labelsHidden()
                .frame(width: 150)
            }

            List {
                ForEach($conditions) { $cond in
                    HStack(spacing: 8) {
                        Picker("", selection: $cond.field) {
                            ForEach(SearchField.allCases) { f in Text(f.displayName).tag(f) }
                        }
                        .labelsHidden()
                        .frame(width: 155)

                        Picker("", selection: $cond.op) {
                            ForEach(SearchOperator.allCases) { op in Text(op.displayName).tag(op) }
                        }
                        .labelsHidden()
                        .frame(width: 130)

                        TextField("Value…", text: $cond.value)
                            .textFieldStyle(.roundedBorder)

                        Button {
                            if conditions.count > 1 {
                                conditions.removeAll { $0.id == cond.id }
                            }
                        } label: {
                            Image(systemName: "minus.circle")
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .frame(height: 170)

            HStack {
                Button {
                    conditions.append(SearchCondition())
                } label: {
                    Label("Add Rule", systemImage: "plus")
                }
                .buttonStyle(.bordered)

                Spacer()
                Button("Cancel") { dismiss() }
                    .keyboardShortcut(.cancelAction)
                Button("Save Search") {
                    let search = SavedSearch(
                        id: editing?.id ?? UUID(),
                        name: name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "Untitled Search" : name,
                        matchAll: matchAll,
                        conditions: conditions
                    )
                    try? state.store.saveSavedSearch(search)
                    if let idx = state.savedSearches.firstIndex(where: { $0.id == search.id }) {
                        state.savedSearches[idx] = search
                    } else {
                        state.savedSearches.append(search)
                    }
                    state.sidebarDestination = .savedSearch(search.id)
                    dismiss()
                }
                .buttonStyle(.borderedProminent)
            }
        }
        .padding(20)
        .frame(width: 620)
        .onAppear {
            if let editing {
                name = editing.name
                matchAll = editing.matchAll
                conditions = editing.conditions
            }
        }
    }
}

struct CitationDialogSheet: View {
    @Bindable var state: AppState
    let publicationIDs: [UUID]
    @Environment(\.dismiss) private var dismiss

    @State private var style: CitationStyle = .apa7
    @State private var format: CitationOutputFormat = .plainText
    @State private var exportStatus: String? = nil

    private var targetPublications: [Publication] {
        let set = Set(publicationIDs)
        return state.publications.filter { set.contains($0.id) && !$0.isDeleted }
    }

    private var previewText: String {
        CitationFormatter.export(publications: targetPublications, style: style, format: format)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Create Bibliography & Export (\(targetPublications.count) items)")
                .font(.title3.weight(.semibold))

            HStack(spacing: 12) {
                Picker("Style", selection: $style) {
                    ForEach(CitationStyle.allCases) { s in
                        Text(s.rawValue).tag(s)
                    }
                }
                .frame(width: 260)

                Picker("Format", selection: $format) {
                    ForEach(CitationOutputFormat.allCases) { f in
                        Text(f.rawValue).tag(f)
                    }
                }
                .frame(width: 210)
            }

            ScrollView {
                Text(previewText)
                    .font(.system(size: 12, design: (format == .bibTeX || format == .ris || format == .cslJSON) ? .monospaced : .serif))
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .textSelection(.enabled)
                    .padding(10)
            }
            .frame(height: 260)
            .background(ScientificaTheme.secondarySurface)
            .clipShape(RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).stroke(ScientificaTheme.separator, lineWidth: 0.5))

            if let exportStatus {
                Text(exportStatus)
                    .font(.caption)
                    .foregroundStyle(ScientificaTheme.accent)
            }

            HStack {
                Button("Save As New File…") {
                    saveToFile()
                }
                .buttonStyle(.bordered)

                Spacer()
                Button("Close") { dismiss() }
                Button("Copy to Clipboard") {
                    state.defaultCitationStyle = style
                    try? state.store.saveSetting(style, forKey: "default_citation_style")
                    state.copyFormattedCitation(for: targetPublications, format: format)
                    exportStatus = "Copied to clipboard."
                }
                .buttonStyle(.borderedProminent)
            }
        }
        .padding(20)
        .frame(width: 640)
        .onAppear { style = state.defaultCitationStyle }
    }

    private func saveToFile() {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = "scientifica-export.\(format.fileExtension)"
        if panel.runModal() == .OK, let url = panel.url {
            do {
                try ManagedFileVault.writeCreateOnly(data: Data(previewText.utf8), to: url)
                exportStatus = "Exported cleanly to \(url.lastPathComponent)."
            } catch {
                exportStatus = error.localizedDescription
            }
        }
    }
}

struct DuplicatesMergeSheet: View {
    @Bindable var state: AppState
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Find & Merge Duplicates")
                .font(.title3.weight(.semibold))
            Text("Merging preserves all tags, collections, attachments, notes, and richest metadata from every duplicate.")
                .font(.caption)
                .foregroundStyle(.secondary)

            if state.duplicateGroups.isEmpty {
                ContentUnavailableView("No Duplicates Found", systemImage: "checkmark.seal")
                    .frame(height: 220)
            } else {
                List(state.duplicateGroups) { group in
                    VStack(alignment: .leading, spacing: 6) {
                        Text(group.reason)
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(ScientificaTheme.accent)
                        let pubs = group.publicationIDs.compactMap { id in state.publications.first(where: { $0.id == id }) }
                        ForEach(pubs) { pub in
                            HStack {
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(pub.title).font(.callout).lineLimit(1)
                                    Text("\(pub.primaryAuthorsDisplay) · \(pub.yearDisplay) · \(pub.venue)")
                                        .font(.caption2).foregroundStyle(.secondary)
                                }
                                Spacer()
                                Button("Keep as Primary & Merge") {
                                    state.mergeDuplicateGroup(group, primaryID: pub.id)
                                }
                                .buttonStyle(.borderedProminent)
                                .controlSize(.small)
                            }
                        }
                    }
                    .padding(.vertical, 4)
                }
                .frame(height: 280)
            }

            HStack {
                Spacer()
                Button("Done") { dismiss() }
            }
        }
        .padding(20)
        .frame(width: 600)
    }
}

struct ManuscriptScanSheet: View {
    @Bindable var state: AppState
    @Environment(\.dismiss) private var dismiss
    @State private var draftInput = "Recent transformer architectures [@vaswani2017attention, p. 3] and protein folding methods [@jumper2021alphafold] accelerated computational biology."
    @State private var style: CitationStyle = .apa7
    @State private var scanResult: ManuscriptScanResult? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Manuscript Citation Scanner (Markdown / RTF / LaTeX)")
                .font(.title3.weight(.semibold))
            Text("Replaces [@citekey] or {Author, Year} markers with formatted in-text citations and generates a complete bibliography.")
                .font(.caption)
                .foregroundStyle(.secondary)

            HStack {
                Picker("Style", selection: $style) {
                    ForEach(CitationStyle.allCases) { s in Text(s.rawValue).tag(s) }
                }
                .frame(width: 240)
                Spacer()
                Button("Load Text File…") {
                    let panel = NSOpenPanel()
                    if panel.runModal() == .OK, let url = panel.url,
                       let text = try? String(contentsOf: url, encoding: .utf8) {
                        draftInput = text
                    }
                }
                .buttonStyle(.bordered)
                Button("Scan & Format") {
                    scanResult = ManuscriptScanner.scan(manuscript: draftInput, library: state.activePublications, style: style)
                }
                .buttonStyle(.borderedProminent)
            }

            HSplitView {
                VStack(alignment: .leading) {
                    Text("Source Draft").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                    TextEditor(text: $draftInput)
                        .font(.system(size: 12, design: .monospaced))
                }
                VStack(alignment: .leading) {
                    Text("Formatted Output").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                    ScrollView {
                        Text(scanResult?.resolvedDocument ?? "Press 'Scan & Format' to preview resolved citations and bibliography.")
                            .font(.system(size: 12, design: .serif))
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .textSelection(.enabled)
                            .padding(8)
                    }
                    .background(ScientificaTheme.secondarySurface)
                    .clipShape(RoundedRectangle(cornerRadius: 6))
                }
            }
            .frame(height: 280)

            if let res = scanResult, !res.integrityWarnings.isEmpty {
                VStack(alignment: .leading, spacing: 3) {
                    ForEach(res.integrityWarnings, id: \.self) { warning in
                        Label(warning, systemImage: "exclamationmark.triangle.fill")
                            .font(.caption)
                            .foregroundStyle(.red)
                    }
                }
                .padding(8)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.red.opacity(0.08))
                .clipShape(RoundedRectangle(cornerRadius: 6))
            }

            if let res = scanResult, !res.unresolvedTokens.isEmpty {
                Text("Unresolved markers: \(res.unresolvedTokens.joined(separator: ", "))")
                    .font(.caption)
                    .foregroundStyle(.orange)
            }

            HStack {
                Spacer()
                Button("Close") { dismiss() }
                if let res = scanResult {
                    Button("Copy Formatted Document") {
                        NSPasteboard.general.clearContents()
                        NSPasteboard.general.setString(res.resolvedDocument, forType: .string)
                    }
                    .buttonStyle(.borderedProminent)
                }
            }
        }
        .padding(20)
        .frame(width: 720)
    }
}

struct WorkspaceManagerSheet: View {
    @Bindable var state: AppState
    @Environment(\.dismiss) private var dismiss
    @State private var newPresetName = ""
    @State private var transferNotice: String? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Research Workspaces")
                .font(.title3.weight(.semibold))
            Text("Save and switch pane layouts, inspector views, reader flow, and column setups independently of your library content or credentials.")
                .font(.caption)
                .foregroundStyle(.secondary)

            HStack {
                TextField("Save current layout as…", text: $newPresetName)
                    .textFieldStyle(.roundedBorder)
                Button("Save Layout") {
                    state.saveCurrentLayoutAsPreset(name: newPresetName)
                    newPresetName = ""
                }
                .buttonStyle(.borderedProminent)
                .disabled(newPresetName.trimmingCharacters(in: .whitespaces).isEmpty)
            }

            List(state.workspacePresets) { preset in
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 6) {
                            Text(preset.name).font(.callout.weight(.medium))
                            if preset.isBuiltIn {
                                Text("Built-in")
                                    .font(.caption2)
                                    .padding(.horizontal, 5)
                                    .padding(.vertical, 1)
                                    .background(ScientificaTheme.secondarySurface)
                                    .clipShape(RoundedRectangle(cornerRadius: 4))
                            }
                        }
                        Text("\(preset.activeInspectorTab.rawValue) inspector · \(preset.readerFlowMode.rawValue) PDF · \(preset.density.rawValue)")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                    Spacer()
                    Button(state.activePreset.id == preset.id ? "Active" : "Activate") {
                        state.applyWorkspacePreset(preset)
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .disabled(state.activePreset.id == preset.id)

                    if !preset.isBuiltIn {
                        Button(role: .destructive) {
                            state.deleteWorkspacePreset(preset)
                        } label: {
                            Image(systemName: "trash")
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .frame(height: 220)

            if let transferNotice {
                Text(transferNotice)
                    .font(.caption)
                    .foregroundStyle(ScientificaTheme.accent)
            }

            HStack {
                Button("Export Workspaces JSON…") { exportWorkspaces() }
                    .buttonStyle(.bordered)
                Button("Import Workspaces JSON…") { importWorkspaces() }
                    .buttonStyle(.bordered)
                Spacer()
                Button("Done") { dismiss() }
            }
        }
        .padding(20)
        .frame(width: 560)
    }

    private func exportWorkspaces() {
        let pkg = WorkspaceTransferPackage(presets: state.workspacePresets.filter { !$0.isBuiltIn })
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        encoder.dateEncodingStrategy = .iso8601
        guard let data = try? encoder.encode(pkg) else { return }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = "scientifica-workspaces.json"
        if panel.runModal() == .OK, let url = panel.url {
            do {
                try ManagedFileVault.writeCreateOnly(data: data, to: url)
                transferNotice = "Exported \(pkg.presets.count) custom workspace(s) with zero library or key data."
            } catch {
                transferNotice = error.localizedDescription
            }
        }
    }

    private func importWorkspaces() {
        let panel = NSOpenPanel()
        if panel.runModal() == .OK, let url = panel.url, let data = try? Data(contentsOf: url) {
            let decoder = JSONDecoder()
            decoder.dateDecodingStrategy = .iso8601
            if let pkg = try? decoder.decode(WorkspaceTransferPackage.self, from: data) {
                for var p in pkg.presets {
                    p.isBuiltIn = false
                    try? state.store.saveWorkspacePreset(p)
                }
                state.loadAllData()
                transferNotice = "Imported \(pkg.presets.count) workspace preset(s)."
            } else {
                transferNotice = "Invalid workspace configuration JSON."
            }
        }
    }
}
