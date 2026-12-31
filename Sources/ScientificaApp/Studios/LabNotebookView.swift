// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import AppKit
import ScientificaCore
import SwiftUI
import UniformTypeIdentifiers

struct LabNotebookView: View {
    @Bindable var state: AppState
    @State private var selectedEntryID: UUID? = nil
    @State private var newParamKey: String = ""
    @State private var newParamValue: String = ""
    @State private var newParamUnit: String = ""
    @State private var selectedSupportPubID: UUID? = nil
    @State private var selectedContraPubID: UUID? = nil

    private var selectedIndex: Int? {
        guard let id = selectedEntryID else { return state.labEntries.isEmpty ? nil : 0 }
        return state.labEntries.firstIndex(where: { $0.id == id })
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Electronic Lab Notebook (ELN)")
                        .font(.headline)
                    Text("Hypotheses, protocols, experimental parameters, linked literature & SHA-256 tamper-evident witness seals")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                Button {
                    let created = state.createLabEntry(
                        title: "Experiment \(state.labEntries.count + 1)",
                        projectCode: "EXP-\(String(format: "%03d", state.labEntries.count + 1))"
                    )
                    selectedEntryID = created.id
                } label: {
                    Label("New Entry", systemImage: "plus")
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.small)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(ScientificaTheme.surface)

            Divider()

            HSplitView {
                // Left list of entries
                List(state.labEntries, selection: $selectedEntryID) { entry in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(entry.projectCode)
                                .font(.caption.weight(.semibold).monospaced())
                                .foregroundStyle(ScientificaTheme.accent)
                            Spacer()
                            witnessBadge(for: entry)
                        }
                        Text(entry.title)
                            .font(.system(size: 13, weight: .medium))
                            .lineLimit(1)
                        Text("\(entry.hypothesisStatus.rawValue) · \(entry.parameters.count) param(s)")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                    .padding(.vertical, 3)
                    .tag(entry.id)
                    .contextMenu {
                        Button("Seal SHA-256 Witness") {
                            state.sealLabEntry(entry.id)
                        }
                        Button("Delete Entry", role: .destructive) {
                            state.deleteLabEntry(entry.id)
                            if selectedEntryID == entry.id { selectedEntryID = state.labEntries.first?.id }
                        }
                    }
                }
                .frame(minWidth: 230, idealWidth: 270, maxWidth: 340)

                // Right editor
                if let idx = selectedIndex, idx < state.labEntries.count {
                    editorPane(for: state.labEntries[idx])
                } else {
                    ContentUnavailableView(
                        "No Lab Entry Selected",
                        systemImage: "flask",
                        description: Text("Create a structured experiment entry to track hypotheses, protocols, parameters, and SHA-256 provenance seals.")
                    )
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
        }
        .onAppear {
            if selectedEntryID == nil {
                selectedEntryID = state.labEntries.first?.id
            }
        }
    }

    @ViewBuilder
    private func editorPane(for entry: LabNotebookEntry) -> some View {
        let binding = Binding<LabNotebookEntry>(
            get: { state.labEntries.first(where: { $0.id == entry.id }) ?? entry },
            set: { state.saveLabEntry($0) }
        )

        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                // Witness status strip
                HStack(spacing: 10) {
                    if let hash = entry.witnessSHA256 {
                        let valid = entry.verifyWitnessIntegrity()
                        Image(systemName: valid ? "checkmark.seal.fill" : "exclamationmark.shield.fill")
                            .foregroundStyle(valid ? .green : .orange)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(valid ? "Witnessed & Cryptographically Verified" : "Modified After Witness Seal — Re-seal Required")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(valid ? .green : .orange)
                            Text("SHA-256: \(hash)")
                                .font(.system(size: 10.5, design: .monospaced))
                                .foregroundStyle(.secondary)
                                .textSelection(.enabled)
                        }
                    } else {
                        Image(systemName: "seal")
                            .foregroundStyle(.secondary)
                        Text("Draft entry — seal a SHA-256 content hash when protocol & observations are finalized.")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    Spacer()
                    Button {
                        let sections: [(heading: String, body: String)] = [
                            ("1. Provenance", "Experiment: \(entry.projectCode)\nInvestigator: \(entry.authorName)\nStatus: \(entry.hypothesisStatus.rawValue)\nSHA-256 Witness: \(entry.witnessSHA256 ?? "Unsealed Draft")"),
                            ("2. Hypothesis", entry.hypothesis.isEmpty ? "Not recorded." : entry.hypothesis),
                            ("3. Protocol & Methods", entry.protocolSteps.isEmpty ? "Not recorded." : entry.protocolSteps),
                            ("4. Observations & Results", entry.observations.isEmpty ? "Not recorded." : entry.observations)
                        ]
                        let footer = entry.witnessSHA256.map { "SHA-256 Witness: \($0.prefix(40))..." } ?? "UNSEALED DRAFT — Scientifica ELN"
                        if let data = try? PDFProEngine.renderFormattedReportPDF(
                            title: "\(entry.projectCode): \(entry.title)",
                            subtitle: "Electronic Lab Notebook · \(entry.authorName) · \(entry.hypothesisStatus.rawValue)",
                            footer: footer,
                            sections: sections
                        ) {
                            let panel = NSSavePanel()
                            panel.allowedContentTypes = [.pdf]
                            panel.nameFieldStringValue = "\(entry.projectCode.lowercased())-witnessed.pdf"
                            if panel.runModal() == .OK, let dest = panel.url {
                                try? data.write(to: dest, options: .atomic)
                            }
                        }
                    } label: {
                        Label("Export PDF…", systemImage: "doc.richtext")
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    Button {
                        state.sealLabEntry(entry.id)
                    } label: {
                        Label(entry.isWitnessed ? "Re-Seal Witness" : "Seal SHA-256 Witness", systemImage: "lock.shield")
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)
                }
                .padding(10)
                .background(ScientificaTheme.secondarySurface)
                .clipShape(RoundedRectangle(cornerRadius: 7))

                // Core metadata
                HStack(spacing: 10) {
                    TextField("Project Code", text: binding.projectCode)
                        .textFieldStyle(.roundedBorder)
                        .frame(width: 120)
                    TextField("Experiment Title", text: binding.title)
                        .textFieldStyle(.roundedBorder)
                    Picker("Status", selection: binding.hypothesisStatus) {
                        ForEach(HypothesisStatus.allCases) { s in
                            Text(s.rawValue).tag(s)
                        }
                    }
                    .frame(width: 185)
                }

                HStack(spacing: 10) {
                    Text("Investigator:")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    TextField("Author name", text: binding.authorName)
                        .textFieldStyle(.roundedBorder)
                        .frame(maxWidth: 240)
                }

                // Hypothesis
                sectionEditor(title: "Hypothesis", text: binding.hypothesis, minHeight: 68)

                // Protocol
                sectionEditor(title: "Protocol & Methods", text: binding.protocolSteps, minHeight: 96)

                // Parameters
                VStack(alignment: .leading, spacing: 8) {
                    Text("Experimental Parameters")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    ForEach(entry.parameters) { param in
                        HStack {
                            Text(param.key)
                                .font(.system(size: 12, weight: .medium))
                                .frame(width: 160, alignment: .leading)
                            Text(param.value)
                                .font(.system(size: 12, design: .monospaced))
                            if !param.unit.isEmpty {
                                Text(param.unit)
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            Spacer()
                            Button {
                                var updated = binding.wrappedValue
                                updated.parameters.removeAll { $0.id == param.id }
                                binding.wrappedValue = updated
                            } label: {
                                Image(systemName: "trash")
                                    .font(.caption)
                            }
                            .buttonStyle(.plain)
                            .foregroundStyle(.secondary)
                        }
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(ScientificaTheme.secondarySurface)
                        .clipShape(RoundedRectangle(cornerRadius: 5))
                    }

                    HStack(spacing: 8) {
                        TextField("Parameter (e.g. Learning Rate)", text: $newParamKey)
                            .textFieldStyle(.roundedBorder)
                        TextField("Value (e.g. 3e-4)", text: $newParamValue)
                            .textFieldStyle(.roundedBorder)
                            .frame(width: 120)
                        TextField("Unit (optional)", text: $newParamUnit)
                            .textFieldStyle(.roundedBorder)
                            .frame(width: 100)
                        Button("Add") {
                            let k = newParamKey.trimmingCharacters(in: .whitespacesAndNewlines)
                            let v = newParamValue.trimmingCharacters(in: .whitespacesAndNewlines)
                            guard !k.isEmpty, !v.isEmpty else { return }
                            var updated = binding.wrappedValue
                            updated.parameters.append(ExperimentParameter(key: k, value: v, unit: newParamUnit.trimmingCharacters(in: .whitespacesAndNewlines)))
                            binding.wrappedValue = updated
                            newParamKey = ""
                            newParamValue = ""
                            newParamUnit = ""
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                    }
                }

                // Observations
                sectionEditor(title: "Observations & Results", text: binding.observations, minHeight: 96)

                // Linked Literature (Supporting vs. Contradicting)
                HStack(alignment: .top, spacing: 14) {
                    linkedPaperColumn(
                        title: "Supporting Papers",
                        accent: .green,
                        linkedIDs: entry.supportingPublicationIDs,
                        pickerSelection: $selectedSupportPubID,
                        onAdd: { id in
                            var updated = binding.wrappedValue
                            if !updated.supportingPublicationIDs.contains(id) {
                                updated.supportingPublicationIDs.append(id)
                                binding.wrappedValue = updated
                            }
                        },
                        onRemove: { id in
                            var updated = binding.wrappedValue
                            updated.supportingPublicationIDs.removeAll { $0 == id }
                            binding.wrappedValue = updated
                        }
                    )

                    linkedPaperColumn(
                        title: "Contradicting Papers",
                        accent: .red,
                        linkedIDs: entry.contradictingPublicationIDs,
                        pickerSelection: $selectedContraPubID,
                        onAdd: { id in
                            var updated = binding.wrappedValue
                            if !updated.contradictingPublicationIDs.contains(id) {
                                updated.contradictingPublicationIDs.append(id)
                                binding.wrappedValue = updated
                            }
                        },
                        onRemove: { id in
                            var updated = binding.wrappedValue
                            updated.contradictingPublicationIDs.removeAll { $0 == id }
                            binding.wrappedValue = updated
                        }
                    )
                }
            }
            .padding(18)
        }
    }

    private func sectionEditor(title: String, text: Binding<String>, minHeight: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(title)
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)
            TextEditor(text: text)
                .font(.system(size: 12.5))
                .frame(minHeight: minHeight)
                .padding(6)
                .background(ScientificaTheme.secondarySurface)
                .clipShape(RoundedRectangle(cornerRadius: 6))
                .overlay(RoundedRectangle(cornerRadius: 6).stroke(ScientificaTheme.separator, lineWidth: 0.6))
        }
    }

    @ViewBuilder
    private func linkedPaperColumn(
        title: String,
        accent: Color,
        linkedIDs: [UUID],
        pickerSelection: Binding<UUID?>,
        onAdd: @escaping (UUID) -> Void,
        onRemove: @escaping (UUID) -> Void
    ) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title)
                .font(.caption.weight(.semibold))
                .foregroundStyle(accent)

            HStack {
                Picker("Paper", selection: pickerSelection) {
                    Text("Select paper…").tag(UUID?.none)
                    ForEach(state.activePublications) { pub in
                        Text("\(pub.citekey) — \(pub.title.prefix(34))").tag(UUID?.some(pub.id))
                    }
                }
                .labelsHidden()
                Button("Link") {
                    if let id = pickerSelection.wrappedValue {
                        onAdd(id)
                    }
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
            }

            ForEach(linkedIDs, id: \.self) { id in
                if let pub = state.publications.first(where: { $0.id == id }) {
                    HStack {
                        Text("\(pub.citekey): \(pub.title)")
                            .font(.caption)
                            .lineLimit(1)
                        Spacer()
                        Button {
                            onRemove(id)
                        } label: {
                            Image(systemName: "xmark")
                                .font(.caption2)
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(6)
                    .background(accent.opacity(0.08))
                    .clipShape(RoundedRectangle(cornerRadius: 5))
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private func witnessBadge(for entry: LabNotebookEntry) -> some View {
        if entry.isWitnessed {
            let valid = entry.verifyWitnessIntegrity()
            Image(systemName: valid ? "checkmark.seal.fill" : "exclamationmark.triangle.fill")
                .font(.caption)
                .foregroundStyle(valid ? .green : .orange)
                .help(valid ? "SHA-256 Witness Verified" : "Edited since last seal")
        } else {
            Text("Draft")
                .font(.caption2)
                .foregroundStyle(.secondary)
        }
    }
}
