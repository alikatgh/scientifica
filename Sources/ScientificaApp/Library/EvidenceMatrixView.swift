// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import AppKit
import ScientificaCore
import SwiftUI

/// Structured Evidence Synthesis Matrix for Related Work sections, Systematic Reviews, and Grant Proposals.
struct EvidenceMatrixView: View {
    @Bindable var state: AppState

    private var rows: [Publication] { state.filteredPublications }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Text("Evidence Synthesis Matrix · \(rows.count) paper(s)")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                Spacer()
                Button {
                    let latex = EvidenceMatrixExporter.toLaTeX(publications: rows)
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(latex, forType: .string)
                    state.statusBanner = "Copied LaTeX \\begin{tabular} matrix for \(rows.count) paper(s)."
                } label: {
                    Label("Copy LaTeX Table", systemImage: "doc.plaintext")
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .disabled(rows.isEmpty)

                Button {
                    let md = EvidenceMatrixExporter.toMarkdown(publications: rows)
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(md, forType: .string)
                    state.statusBanner = "Copied Markdown synthesis table."
                } label: {
                    Label("Copy Markdown", systemImage: "tablecells")
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .disabled(rows.isEmpty)

                Button {
                    exportCSV()
                } label: {
                    Label("Export CSV…", systemImage: "square.and.arrow.up")
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .disabled(rows.isEmpty)

                Button {
                    state.exportJournalClubBrief(title: "Research Synthesis Brief", publications: rows)
                } label: {
                    Label("Journal Club Brief…", systemImage: "doc.text.magnifyingglass")
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.small)
                .disabled(rows.isEmpty)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(ScientificaTheme.secondarySurface.opacity(0.6))

            Divider()

            if rows.isEmpty {
                ContentUnavailableView(
                    "No Papers in View",
                    systemImage: "tablecells",
                    description: Text("Select a collection or add papers to compare methods, datasets, results, and limitations side by side.")
                )
            } else {
                ScrollView([.horizontal, .vertical]) {
                    LazyVStack(alignment: .leading, spacing: 0, pinnedViews: [.sectionHeaders]) {
                        Section {
                            ForEach(rows) { pub in
                                evidenceRow(pub)
                                Divider()
                            }
                        } header: {
                            matrixHeader
                        }
                    }
                    .frame(minWidth: 1120, alignment: .leading)
                }
            }
        }
    }

    private var matrixHeader: some View {
        HStack(spacing: 0) {
            headerCell("Paper", width: 220)
            headerCell("Research Question", width: 190)
            headerCell("Method / Model", width: 190)
            headerCell("Dataset / Cohort", width: 170)
            headerCell("Key Result", width: 190)
            headerCell("Limitations", width: 170)
            headerCell("Artifacts", width: 110)
        }
        .background(ScientificaTheme.secondarySurface)
        .overlay(alignment: .bottom) { Divider() }
    }

    private func headerCell(_ title: String, width: CGFloat) -> some View {
        Text(title)
            .font(.caption.weight(.semibold))
            .foregroundStyle(.secondary)
            .frame(width: width, alignment: .leading)
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
    }

    private func evidenceRow(_ pub: Publication) -> some View {
        let isSelected = state.selectedPublicationIDs.contains(pub.id)
        return HStack(alignment: .top, spacing: 0) {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 4) {
                    Text(pub.title)
                        .font(.caption.weight(.semibold))
                        .lineLimit(2)
                }
                Text("\(pub.primaryAuthorsDisplay) (\(pub.yearDisplay))")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                if pub.integrityStatus.isWarning {
                    Text(pub.integrityStatus.displayName)
                        .font(.system(size: 9.5, weight: .semibold))
                        .foregroundStyle(.red)
                }
            }
            .frame(width: 220, alignment: .leading)
            .padding(8)
            .contentShape(Rectangle())
            .onTapGesture { state.selectedPublicationIDs = [pub.id] }

            matrixEditor(value: pub.evidence.researchQuestion, placeholder: "Question…", width: 190) { val in
                var copy = pub; copy.evidence.researchQuestion = val; state.savePublication(copy)
            }
            matrixEditor(value: pub.evidence.method, placeholder: "Method…", width: 190) { val in
                var copy = pub; copy.evidence.method = val; state.savePublication(copy)
            }
            matrixEditor(value: pub.evidence.datasetOrCohort, placeholder: "Dataset / n=…", width: 170) { val in
                var copy = pub; copy.evidence.datasetOrCohort = val; state.savePublication(copy)
            }
            matrixEditor(value: pub.evidence.keyResult, placeholder: "Quantitative finding…", width: 190) { val in
                var copy = pub; copy.evidence.keyResult = val; state.savePublication(copy)
            }
            matrixEditor(value: pub.evidence.limitations, placeholder: "Caveats…", width: 170) { val in
                var copy = pub; copy.evidence.limitations = val; state.savePublication(copy)
            }

            VStack(alignment: .leading, spacing: 4) {
                if pub.artifacts.isEmpty {
                    Text("—").font(.caption2).foregroundStyle(.tertiary)
                } else {
                    ForEach(pub.artifacts.prefix(3)) { art in
                        Button {
                            if let url = URL(string: art.url) { NSWorkspace.shared.open(url) }
                        } label: {
                            Label(art.kind.rawValue, systemImage: art.kind.symbolName)
                                .font(.caption2)
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.mini)
                    }
                }
            }
            .frame(width: 110, alignment: .leading)
            .padding(8)
        }
        .background(isSelected ? ScientificaTheme.accentSoft.opacity(0.45) : Color.clear)
    }

    private func matrixEditor(value: String, placeholder: String, width: CGFloat, onChange: @escaping (String) -> Void) -> some View {
        TextField(placeholder, text: Binding(get: { value }, set: onChange), axis: .vertical)
            .textFieldStyle(.plain)
            .font(.caption)
            .lineLimit(2...5)
            .frame(width: width - 16, alignment: .leading)
            .padding(8)
    }

    private func exportCSV() {
        let csv = EvidenceMatrixExporter.toCSV(publications: rows)
        let panel = NSSavePanel()
        panel.nameFieldStringValue = "scientifica-evidence-matrix.csv"
        if panel.runModal() == .OK, let url = panel.url {
            do {
                try ManagedFileVault.writeCreateOnly(data: Data(csv.utf8), to: url)
                state.statusBanner = "Exported evidence matrix to \(url.lastPathComponent)."
            } catch {
                state.statusBanner = error.localizedDescription
            }
        }
    }
}
