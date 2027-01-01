// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import AppKit
import ScientificaCore
import SwiftUI
import UniformTypeIdentifiers

struct InfoInspectorView: View {
    @Bindable var state: AppState
    @State private var newTagText = ""
    @State private var newAuthorText = ""
    @State private var pendingTypeChange: PublicationType? = nil
    @State private var lostFieldsWarning: [String] = []

    var body: some View {
        if let pub = state.primaryPublication {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    // Header actions
                    HStack(spacing: 6) {
                        Button {
                            var copy = pub
                            copy.isFavorite.toggle()
                            state.savePublication(copy)
                        } label: {
                            Image(systemName: pub.isFavorite ? "star.fill" : "star")
                                .foregroundStyle(pub.isFavorite ? .orange : .secondary)
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .help("Toggle Favorite")

                        Button {
                            var copy = pub
                            copy.inReadingQueue.toggle()
                            state.savePublication(copy)
                        } label: {
                            Image(systemName: pub.inReadingQueue ? "bookmark.fill" : "bookmark")
                                .foregroundStyle(pub.inReadingQueue ? ScientificaTheme.accent : .secondary)
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .help("Toggle Reading Queue")

                        Picker("Status", selection: Binding(
                            get: { pub.readStatus },
                            set: { status in
                                var copy = pub
                                copy.readStatus = status
                                state.savePublication(copy)
                            }
                        )) {
                            ForEach(ReadStatus.allCases) { s in
                                Text(s.displayName).tag(s)
                            }
                        }
                        .labelsHidden()
                        .controlSize(.small)
                        .frame(width: 96)

                        Spacer()

                        Button {
                            state.stageWholePaper(pub)
                        } label: {
                            Label("Ask AI", systemImage: "bubble.left")
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)

                        Button {
                            state.copyFormattedCitation(for: [pub])
                        } label: {
                            Image(systemName: "quote.closing")
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .help("Copy Citation")
                    }

                    // 1-Click LaTeX / Quarto / Typst Quick-Cite Strip
                    HStack(spacing: 6) {
                        let key = pub.citekey.isEmpty ? pub.id.uuidString.prefix(8).lowercased() : pub.citekey
                        Button("\\cite{\(key)}") {
                            NSPasteboard.general.clearContents()
                            NSPasteboard.general.setString("\\cite{\(key)}", forType: .string)
                            state.statusBanner = "Copied \\cite{\(key)}"
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.mini)
                        .font(.system(size: 10.5, design: .monospaced))

                        Button("[@\(key)]") {
                            NSPasteboard.general.clearContents()
                            NSPasteboard.general.setString("[@\(key)]", forType: .string)
                            state.statusBanner = "Copied Quarto / Pandoc [@\(key)]"
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.mini)
                        .font(.system(size: 10.5, design: .monospaced))
                        .help("Copy Quarto / Pandoc citation")

                        Button("@\(key)") {
                            NSPasteboard.general.clearContents()
                            NSPasteboard.general.setString("@\(key)", forType: .string)
                            state.statusBanner = "Copied Typst @\(key)"
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.mini)
                        .font(.system(size: 10.5, design: .monospaced))
                        .help("Copy Typst citation")
                    }

                    // Integrity & Preprint-to-Published Status Strip
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Image(systemName: pub.integrityStatus.isWarning ? "exclamationmark.triangle.fill" : "checkmark.shield")
                                .foregroundStyle(pub.integrityStatus.isWarning ? .red : (pub.integrityStatus == .verified ? ScientificaTheme.accent : .secondary))
                                .font(.caption)
                            Text(pub.integrityStatus.displayName)
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(pub.integrityStatus.isWarning ? .red : .primary)
                            Spacer()
                            Button(state.isCheckingIntegrity ? "Checking…" : "Verify") {
                                state.checkIntegrity(for: pub)
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.mini)
                            .disabled(state.isCheckingIntegrity)
                        }
                        if let note = pub.integrityNote, !note.isEmpty {
                            Text(note)
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                        if pub.integrityStatus == .supersededByPublished, pub.publishedUpgradeDOI != nil {
                            Button("Upgrade Preprint → Published Record") {
                                state.upgradePreprintToPublished(for: pub)
                            }
                            .buttonStyle(.borderedProminent)
                            .controlSize(.mini)
                        }
                    }
                    .padding(8)
                    .background(pub.integrityStatus.isWarning ? Color.red.opacity(0.08) : ScientificaTheme.secondarySurface)
                    .clipShape(RoundedRectangle(cornerRadius: 6))

                    // Code, Dataset & Reproducibility Artifacts
                    if !pub.artifacts.isEmpty {
                        VStack(alignment: .leading, spacing: 5) {
                            Text("Code & Data Artifacts")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.secondary)
                            ForEach(pub.artifacts) { art in
                                Button {
                                    if let url = URL(string: art.url) { NSWorkspace.shared.open(url) }
                                } label: {
                                    HStack(spacing: 6) {
                                        Image(systemName: art.kind.symbolName)
                                            .foregroundStyle(ScientificaTheme.accent)
                                        Text(art.label)
                                            .font(.caption2)
                                            .lineLimit(1)
                                        Spacer()
                                        Image(systemName: "arrow.up.right")
                                            .font(.caption2)
                                            .foregroundStyle(.secondary)
                                    }
                                    .padding(.horizontal, 7)
                                    .padding(.vertical, 4)
                                    .background(ScientificaTheme.secondarySurface)
                                    .clipShape(RoundedRectangle(cornerRadius: 5))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }

                    // Item Type with Field-Loss Confirmation
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Item Type")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.secondary)
                        Picker("Item Type", selection: Binding(
                            get: { pub.type },
                            set: { target in
                                guard target != pub.type else { return }
                                let lost = pub.fieldsLostOnTypeChange(to: target)
                                if lost.isEmpty {
                                    var copy = pub
                                    copy.type = target
                                    state.savePublication(copy)
                                } else {
                                    pendingTypeChange = target
                                    lostFieldsWarning = lost
                                }
                            }
                        )) {
                            ForEach(PublicationType.allCases) { t in
                                Label(t.displayName, systemImage: t.symbolName).tag(t)
                            }
                        }
                        .labelsHidden()
                    }

                    // Title
                    editableField("Title", value: pub.title, multiline: true) { updated in
                        var copy = pub; copy.title = updated; state.savePublication(copy)
                    }

                    // Authors
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Creators")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.secondary)
                        ForEach(Array(pub.creators.enumerated()), id: \.element.id) { idx, creator in
                            HStack(spacing: 4) {
                                Text(creator.familyGiven)
                                    .font(.caption)
                                    .lineLimit(1)
                                Spacer()
                                Text(creator.role.displayName)
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                                Button {
                                    var copy = pub
                                    copy.creators.remove(at: idx)
                                    state.savePublication(copy)
                                } label: {
                                    Image(systemName: "minus.circle")
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                                .buttonStyle(.plain)
                            }
                            .padding(.horizontal, 6)
                            .padding(.vertical, 3)
                            .background(ScientificaTheme.secondarySurface)
                            .clipShape(RoundedRectangle(cornerRadius: 4))
                        }
                        HStack {
                            TextField("Add author (Last, First or First Last)…", text: $newAuthorText)
                                .textFieldStyle(.roundedBorder)
                                .controlSize(.small)
                                .onSubmit { addCreator(to: pub) }
                            Button("Add") { addCreator(to: pub) }
                                .controlSize(.small)
                                .disabled(newAuthorText.trimmingCharacters(in: .whitespaces).isEmpty)
                        }
                    }

                    // Core Metadata Grid
                    VStack(alignment: .leading, spacing: 8) {
                        editableField("Journal / Venue", value: pub.venue) { v in
                            var c = pub; c.venue = v; state.savePublication(c)
                        }
                        HStack(spacing: 8) {
                            editableField("Year", value: pub.year.map(String.init) ?? "") { v in
                                var c = pub; c.year = Int(v.trimmingCharacters(in: .whitespaces)); state.savePublication(c)
                            }
                            editableField("Volume", value: pub.volume) { v in
                                var c = pub; c.volume = v; state.savePublication(c)
                            }
                            editableField("Issue", value: pub.issue) { v in
                                var c = pub; c.issue = v; state.savePublication(c)
                            }
                            editableField("Pages", value: pub.pages) { v in
                                var c = pub; c.pages = v; state.savePublication(c)
                            }
                        }
                        editableField("DOI", value: pub.doi ?? "", monospaced: true) { v in
                            var c = pub
                            c.doi = v.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : (IdentifierNormalizer.normalizeDOI(v) ?? v)
                            state.savePublication(c)
                        }
                        HStack(spacing: 8) {
                            editableField("arXiv ID", value: pub.arxivID ?? "", monospaced: true) { v in
                                var c = pub; c.arxivID = v.isEmpty ? nil : v; state.savePublication(c)
                            }
                            editableField("Citekey", value: pub.citekey, monospaced: true) { v in
                                var c = pub; c.citekey = v; state.savePublication(c)
                            }
                        }
                    }

                    // Abstract
                    editableField("Abstract", value: pub.abstractText, multiline: true) { v in
                        var c = pub; c.abstractText = v; state.savePublication(c)
                    }

                    // Attachments Section
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text("Attachments & PDFs")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.secondary)
                            Spacer()
                            Button("Fetch OA PDF") {
                                Task { await state.fetchOpenAccessPDF(for: pub) }
                            }
                            .controlSize(.mini)
                            .buttonStyle(.bordered)

                            Button("Attach PDF…") {
                                pickAndAttachPDF(to: pub)
                            }
                            .controlSize(.mini)
                            .buttonStyle(.bordered)
                        }

                        let pubAttachments = state.attachmentsFor(pub.id)
                        if pubAttachments.isEmpty {
                            Text("No local PDF attached. Drop a PDF onto the library or click Fetch OA PDF.")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        } else {
                            ForEach(pubAttachments) { att in
                                HStack(spacing: 6) {
                                    Image(systemName: att.kind.isPDF ? "doc.richtext.fill" : "doc")
                                        .foregroundStyle(ScientificaTheme.accent)
                                    VStack(alignment: .leading, spacing: 1) {
                                        Text(att.filename)
                                            .font(.caption.weight(.medium))
                                            .lineLimit(1)
                                        Text("\(att.pageCount) pp. · \(att.fullTextIndexed ? "Full-Text Indexed" : "Unindexed")")
                                            .font(.caption2)
                                            .foregroundStyle(.secondary)
                                    }
                                    Spacer()
                                    Button("Open") {
                                        state.openAttachmentInTab(att)
                                    }
                                    .controlSize(.mini)
                                    .buttonStyle(.borderedProminent)
                                }
                                .padding(6)
                                .background(ScientificaTheme.secondarySurface)
                                .clipShape(RoundedRectangle(cornerRadius: 6))
                            }
                        }
                    }

                    // Tags Section
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Tags")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.secondary)
                        FlowLayoutChips(items: pub.tags) { tag in
                            var c = pub
                            c.tags.removeAll { $0 == tag }
                            state.savePublication(c)
                        }
                        HStack {
                            TextField("Add tag…", text: $newTagText)
                                .textFieldStyle(.roundedBorder)
                                .controlSize(.small)
                                .onSubmit { addTag(to: pub) }
                            Button("Add") { addTag(to: pub) }
                                .controlSize(.small)
                                .disabled(newTagText.trimmingCharacters(in: .whitespaces).isEmpty)
                        }
                    }

                    // Source Provenance Section (Day-1 Scientifica provenance audit)
                    let hasLocalPDF = state.attachments.contains { $0.publicationID == pub.id && $0.kind.isPDF }
                    let provenance = LegacyParityEngine.buildSourceProvenance(for: pub, hasLocalPDF: hasLocalPDF)
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Source Provenance")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.secondary)
                        Text(provenance.method)
                            .font(.caption2)
                        Text("Origin: \(provenance.origin)")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                        if !provenance.links.isEmpty {
                            HStack(spacing: 6) {
                                ForEach(provenance.links.prefix(3)) { link in
                                    Button(link.label) {
                                        NSWorkspace.shared.open(link.url)
                                    }
                                    .buttonStyle(.bordered)
                                    .controlSize(.mini)
                                }
                            }
                        }
                    }
                    .padding(8)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(ScientificaTheme.secondarySurface)
                    .clipShape(RoundedRectangle(cornerRadius: 6))
                }
                .padding(12)
            }
            .alert("Change Item Type?", isPresented: Binding(
                get: { pendingTypeChange != nil },
                set: { if !$0 { pendingTypeChange = nil } }
            )) {
                Button("Cancel", role: .cancel) { pendingTypeChange = nil }
                Button("Change Type") {
                    if let target = pendingTypeChange {
                        var copy = pub
                        copy.type = target
                        state.savePublication(copy)
                    }
                    pendingTypeChange = nil
                }
            } message: {
                Text("Switching to \(pendingTypeChange?.displayName ?? "") makes these fields secondary (values are retained safely): \(lostFieldsWarning.joined(separator: ", ")).")
            }
        } else {
            ContentUnavailableView(
                "No Paper Selected",
                systemImage: "doc.text",
                description: Text("Select a paper in your library to inspect or edit its metadata.")
            )
        }
    }

    private func addCreator(to pub: Publication) {
        let trimmed = newAuthorText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        var copy = pub
        copy.creators.append(Creator.parse(trimmed))
        state.savePublication(copy)
        newAuthorText = ""
    }

    private func addTag(to pub: Publication) {
        let trimmed = newTagText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !pub.tags.contains(trimmed) else { return }
        var copy = pub
        copy.tags.append(trimmed)
        state.savePublication(copy)
        newTagText = ""
    }

    private func pickAndAttachPDF(to pub: Publication) {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.pdf]
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        if panel.runModal() == .OK, let url = panel.url {
            state.importPDF(from: url, attachTo: pub.id)
        }
    }

    @ViewBuilder
    private func editableField(
        _ label: String,
        value: String,
        multiline: Bool = false,
        monospaced: Bool = false,
        onCommit: @escaping (String) -> Void
    ) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(label)
                .font(.caption2.weight(.semibold))
                .foregroundStyle(.secondary)
            if multiline {
                TextEditor(text: Binding(get: { value }, set: onCommit))
                    .font(monospaced ? .system(size: 11.5, design: .monospaced) : .system(size: 12))
                    .frame(minHeight: 54, maxHeight: 120)
                    .padding(4)
                    .background(ScientificaTheme.secondarySurface)
                    .clipShape(RoundedRectangle(cornerRadius: 6))
                    .overlay(RoundedRectangle(cornerRadius: 6).stroke(ScientificaTheme.separator, lineWidth: 0.5))
            } else {
                TextField(label, text: Binding(get: { value }, set: onCommit))
                    .textFieldStyle(.roundedBorder)
                    .controlSize(.small)
                    .font(monospaced ? .system(size: 11.5, design: .monospaced) : .system(size: 12))
            }
        }
    }
}

struct FlowLayoutChips: View {
    let items: [String]
    let onRemove: (String) -> Void

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 74), spacing: 4)], alignment: .leading, spacing: 4) {
            ForEach(items, id: \.self) { tag in
                HStack(spacing: 3) {
                    Text(tag)
                        .font(.caption2)
                        .lineLimit(1)
                    Button {
                        onRemove(tag)
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 8, weight: .bold))
                    }
                    .buttonStyle(.plain)
                }
                .padding(.horizontal, 6)
                .padding(.vertical, 3)
                .background(ScientificaTheme.accentSoft)
                .foregroundStyle(ScientificaTheme.accent)
                .clipShape(RoundedRectangle(cornerRadius: 4))
            }
        }
    }
}
