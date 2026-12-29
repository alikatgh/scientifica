// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import ScientificaCore
import SwiftUI

struct NotesInspectorView: View {
    @Bindable var state: AppState
    @State private var selectedNoteID: UUID? = nil
    @State private var showPreview = false

    private var relevantNotes: [ResearchNote] {
        if let pub = state.primaryPublication {
            return state.notesFor(pub.id)
        }
        return state.notes.filter { $0.publicationID == nil }
    }

    private var currentNote: ResearchNote? {
        if let id = selectedNoteID, let found = relevantNotes.first(where: { $0.id == id }) {
            return found
        }
        return relevantNotes.first
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text(state.primaryPublication != nil ? "Paper Notes" : "Standalone Notes")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                Spacer()
                Button {
                    let note = ResearchNote(
                        publicationID: state.primaryPublication?.id,
                        title: "Research Note",
                        markdownBody: "## Key Findings\n\n- "
                    )
                    state.saveNote(note)
                    selectedNoteID = note.id
                } label: {
                    Label("New Note", systemImage: "square.and.pencil")
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
            }
            .padding(10)

            Divider()

            if relevantNotes.isEmpty {
                ContentUnavailableView(
                    "No Notes Yet",
                    systemImage: "note.text",
                    description: Text("Create structured Markdown notes with inline citations linked directly to this paper.")
                )
            } else {
                if relevantNotes.count > 1 {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 4) {
                            ForEach(relevantNotes) { note in
                                let active = currentNote?.id == note.id
                                Button {
                                    selectedNoteID = note.id
                                } label: {
                                    Text(note.derivedTitle)
                                        .font(.caption2.weight(active ? .semibold : .regular))
                                        .lineLimit(1)
                                        .padding(.horizontal, 8)
                                        .padding(.vertical, 4)
                                        .background(active ? ScientificaTheme.accentSoft : ScientificaTheme.secondarySurface)
                                        .foregroundStyle(active ? ScientificaTheme.accent : .primary)
                                        .clipShape(RoundedRectangle(cornerRadius: 5))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                    }
                    Divider()
                }

                if let note = currentNote {
                    VStack(spacing: 0) {
                        HStack(spacing: 6) {
                            TextField("Note Title", text: Binding(
                                get: { note.title },
                                set: { t in
                                    var copy = note; copy.title = t; state.saveNote(copy)
                                }
                            ))
                            .textFieldStyle(.plain)
                            .font(.system(size: 13, weight: .semibold))

                            Button {
                                showPreview.toggle()
                            } label: {
                                Image(systemName: showPreview ? "pencil" : "eye")
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.mini)
                            .help(showPreview ? "Edit Markdown" : "Preview Rendered Markdown")

                            Button {
                                if let pub = state.primaryPublication {
                                    var copy = note
                                    copy.markdownBody += " [@\(pub.citekey)]"
                                    state.saveNote(copy)
                                }
                            } label: {
                                Image(systemName: "quote.opening")
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.mini)
                            .help("Insert Inline Citekey")
                            .disabled(state.primaryPublication == nil)

                            Button {
                                state.stagedContext.append(StagedContextItem(
                                    kind: .researchNote,
                                    title: "Note: \(note.derivedTitle)",
                                    publicationID: note.publicationID,
                                    textContent: note.markdownBody,
                                    coverageNote: "Research note"
                                ))
                                state.activeInspectorTab = .chat
                            } label: {
                                Image(systemName: "bubble.left")
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.mini)
                            .help("Stage Note for AI Chat")

                            Button(role: .destructive) {
                                state.deleteNote(note)
                                selectedNoteID = nil
                            } label: {
                                Image(systemName: "trash")
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.mini)
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)

                        Divider()

                        if showPreview {
                            ScrollView {
                                Text((try? AttributedString(markdown: note.markdownBody, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(note.markdownBody))
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .textSelection(.enabled)
                                    .padding(12)
                            }
                        } else {
                            TextEditor(text: Binding(
                                get: { note.markdownBody },
                                set: { body in
                                    var copy = note; copy.markdownBody = body; state.saveNote(copy)
                                }
                            ))
                            .font(.system(size: 12.5))
                            .padding(8)
                        }
                    }
                }
            }
        }
    }
}
