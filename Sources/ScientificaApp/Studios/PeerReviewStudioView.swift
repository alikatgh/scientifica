// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import AppKit
import ScientificaCore
import SwiftUI
import UniformTypeIdentifiers

struct PeerReviewStudioView: View {
    @Bindable var state: AppState
    @State private var selectedProjectID: UUID? = nil
    @State private var newProjectTitle: String = ""
    @State private var newProjectVenue: String = ""
    @State private var showNewProjectPopover: Bool = false
    @State private var filterStatus: RebuttalStatus? = nil

    private var selectedProject: RebuttalProject? {
        if let id = selectedProjectID, let found = state.rebuttalProjects.first(where: { $0.id == id }) {
            return found
        }
        return state.rebuttalProjects.first
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Peer Review & Reviewer Rebuttal Studio")
                        .font(.headline)
                    Text("Point-by-point referee tracking, linked supporting citekeys & clean LaTeX/Markdown export")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                Button {
                    showNewProjectPopover.toggle()
                } label: {
                    Label("New Revision", systemImage: "plus")
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .popover(isPresented: $showNewProjectPopover) {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("New Rebuttal Project").font(.headline)
                        TextField("Manuscript title", text: $newProjectTitle)
                            .textFieldStyle(.roundedBorder)
                            .frame(width: 260)
                        TextField("Target journal / conference", text: $newProjectVenue)
                            .textFieldStyle(.roundedBorder)
                            .frame(width: 260)
                        HStack {
                            Spacer()
                            Button("Create") {
                                let created = state.createRebuttalProject(title: newProjectTitle, targetJournal: newProjectVenue)
                                selectedProjectID = created.id
                                newProjectTitle = ""
                                newProjectVenue = ""
                                showNewProjectPopover = false
                            }
                            .buttonStyle(.borderedProminent)
                        }
                    }
                    .padding(14)
                }

                if let project = selectedProject {
                    Button {
                        var sections: [(heading: String, body: String)] = [
                            ("Cover Letter", project.coverLetterOpening.isEmpty ? "We thank the Editor and Reviewers for their constructive feedback." : project.coverLetterOpening)
                        ]
                        for c in project.comments {
                            let cites = c.evidenceCitekeys.isEmpty ? "" : "\n\nSupporting References: " + c.evidenceCitekeys.map { "[\($0)]" }.joined(separator: ", ")
                            sections.append((
                                "\(c.commentCode) (\(c.reviewerLabel) · \(c.severity.rawValue) · \(c.status.rawValue))",
                                "Reviewer Comment:\n\(c.reviewerComment)\n\nAuthor Response:\n\(c.authorResponse)\(cites)"
                            ))
                        }
                        if let data = try? PDFProEngine.renderFormattedReportPDF(
                            title: "Response to Reviewers — \(project.manuscriptTitle)",
                            subtitle: "\(project.targetJournal) · \(project.roundLabel) · \(project.comments.count) Comment(s)",
                            footer: "Scientifica Peer-Review Rebuttal · \(project.targetJournal)",
                            sections: sections
                        ) {
                            let panel = NSSavePanel()
                            panel.allowedContentTypes = [.pdf]
                            panel.nameFieldStringValue = "rebuttal-\(project.roundLabel.lowercased().replacingOccurrences(of: " ", with: "-")).pdf"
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
                        state.copyRebuttalLaTeX(project)
                    } label: {
                        Label("Copy LaTeX", systemImage: "doc.on.clipboard")
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)

                    Button {
                        state.exportRebuttalMarkdown(project)
                    } label: {
                        Label("Export Markdown", systemImage: "square.and.arrow.up")
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(ScientificaTheme.surface)

            Divider()

            HSplitView {
                List(state.rebuttalProjects, selection: $selectedProjectID) { project in
                    VStack(alignment: .leading, spacing: 4) {
                        Text(project.manuscriptTitle)
                            .font(.system(size: 13, weight: .medium))
                            .lineLimit(2)
                        HStack {
                            Text(project.targetJournal.isEmpty ? project.roundLabel : "\(project.targetJournal) · \(project.roundLabel)")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                            Spacer()
                            Text("\(project.resolvedCount)/\(project.comments.count)")
                                .font(.caption2.monospacedDigit())
                                .foregroundStyle(project.resolvedCount == project.comments.count && !project.comments.isEmpty ? .green : .secondary)
                        }
                    }
                    .padding(.vertical, 3)
                    .tag(project.id)
                    .contextMenu {
                        Button("Delete Project", role: .destructive) {
                            state.deleteRebuttalProject(project.id)
                            if selectedProjectID == project.id { selectedProjectID = state.rebuttalProjects.first?.id }
                        }
                    }
                }
                .frame(minWidth: 220, idealWidth: 260, maxWidth: 320)

                if let project = selectedProject {
                    rebuttalWorkspace(for: project)
                } else {
                    ContentUnavailableView(
                        "No Reviewer Rebuttal Yet",
                        systemImage: "text.bubble",
                        description: Text("Create a Revision project to map every referee comment to an author response, manuscript change, and cited evidence.")
                    )
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
        }
        .onAppear {
            if selectedProjectID == nil {
                selectedProjectID = state.rebuttalProjects.first?.id
            }
        }
    }

    @ViewBuilder
    private func rebuttalWorkspace(for project: RebuttalProject) -> some View {
        let projBinding = Binding<RebuttalProject>(
            get: { state.rebuttalProjects.first(where: { $0.id == project.id }) ?? project },
            set: { state.saveRebuttalProject($0) }
        )

        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 10) {
                    TextField("Manuscript Title", text: projBinding.manuscriptTitle)
                        .textFieldStyle(.roundedBorder)
                    TextField("Journal / Venue", text: projBinding.targetJournal)
                        .textFieldStyle(.roundedBorder)
                        .frame(width: 180)
                    TextField("Round", text: projBinding.roundLabel)
                        .textFieldStyle(.roundedBorder)
                        .frame(width: 110)
                }

                HStack {
                    Text("Resolved \(project.resolvedCount) of \(project.comments.count) comments")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    Spacer()
                    Picker("Status", selection: $filterStatus) {
                        Text("All").tag(RebuttalStatus?.none)
                        ForEach(RebuttalStatus.allCases) { st in
                            Text(st.rawValue).tag(RebuttalStatus?.some(st))
                        }
                    }
                    .pickerStyle(.segmented)
                    .frame(maxWidth: 420)

                    Button {
                        var updated = projBinding.wrappedValue
                        let nextNum = updated.comments.count + 1
                        updated.comments.append(ReviewerCommentItem(
                            reviewerLabel: "Reviewer 1",
                            commentCode: "R1.\(nextNum)",
                            severity: .major,
                            status: .open,
                            assignee: state.activeReviewerName
                        ))
                        projBinding.wrappedValue = updated
                    } label: {
                        Label("Add Comment", systemImage: "plus")
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)
                }

                ForEach(project.comments.filter { filterStatus == nil || $0.status == filterStatus }) { item in
                    commentCard(projectBinding: projBinding, commentID: item.id)
                }
            }
            .padding(18)
        }
    }

    @ViewBuilder
    private func commentCard(projectBinding: Binding<RebuttalProject>, commentID: UUID) -> some View {
        if let initial = projectBinding.wrappedValue.comments.first(where: { $0.id == commentID }) {
        let itemBinding = Binding<ReviewerCommentItem>(
            get: {
                projectBinding.wrappedValue.comments.first(where: { $0.id == commentID }) ?? initial
            },
            set: { newVal in
                var copy = projectBinding.wrappedValue
                if let idx = copy.comments.firstIndex(where: { $0.id == commentID }) {
                    copy.comments[idx] = newVal
                    projectBinding.wrappedValue = copy
                }
            }
        )
        let item = itemBinding.wrappedValue

        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                TextField("Reviewer", text: itemBinding.reviewerLabel)
                    .textFieldStyle(.roundedBorder)
                    .frame(width: 110)
                TextField("Code", text: itemBinding.commentCode)
                    .textFieldStyle(.roundedBorder)
                    .frame(width: 72)
                Picker("Severity", selection: itemBinding.severity) {
                    ForEach(RebuttalSeverity.allCases) { s in Text(s.rawValue).tag(s) }
                }
                .labelsHidden()
                .frame(width: 150)
                Picker("Status", selection: itemBinding.status) {
                    ForEach(RebuttalStatus.allCases) { st in Text(st.rawValue).tag(st) }
                }
                .labelsHidden()
                .frame(width: 150)
                TextField("Assignee", text: itemBinding.assignee)
                    .textFieldStyle(.roundedBorder)
                    .frame(width: 120)
                Spacer()
                Button {
                    var copy = projectBinding.wrappedValue
                    copy.comments.removeAll(where: { $0.id == commentID })
                    projectBinding.wrappedValue = copy
                } label: {
                    Image(systemName: "trash")
                        .font(.caption)
                }
                .buttonStyle(.plain)
                .foregroundStyle(.secondary)
            }

            VStack(alignment: .leading, spacing: 4) {
                Text("Reviewer Comment")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(.secondary)
                TextEditor(text: itemBinding.reviewerComment)
                    .font(.system(size: 12))
                    .frame(minHeight: 54)
                    .padding(5)
                    .background(ScientificaTheme.secondarySurface)
                    .clipShape(RoundedRectangle(cornerRadius: 5))
            }

            VStack(alignment: .leading, spacing: 4) {
                Text("Author Response")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(ScientificaTheme.accent)
                TextEditor(text: itemBinding.authorResponse)
                    .font(.system(size: 12))
                    .frame(minHeight: 64)
                    .padding(5)
                    .background(ScientificaTheme.secondarySurface)
                    .clipShape(RoundedRectangle(cornerRadius: 5))
            }

            HStack(spacing: 8) {
                TextField("Manuscript revision location (e.g. Section 3.2, p. 9, Table 2)…", text: itemBinding.manuscriptChange)
                    .textFieldStyle(.roundedBorder)

                Menu("Add Citekey") {
                    ForEach(state.activePublications) { pub in
                        Button("\(pub.citekey) — \(pub.title.prefix(38))") {
                            var updated = itemBinding.wrappedValue
                            if !updated.evidenceCitekeys.contains(pub.citekey) {
                                updated.evidenceCitekeys.append(pub.citekey)
                                itemBinding.wrappedValue = updated
                            }
                        }
                    }
                }
                .controlSize(.small)
            }

            if !item.evidenceCitekeys.isEmpty {
                HStack(spacing: 6) {
                    Text("Cited Evidence:")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                    ForEach(item.evidenceCitekeys, id: \.self) { key in
                        HStack(spacing: 4) {
                            Text("\\cite{\(key)}")
                                .font(.system(size: 10.5, design: .monospaced))
                            Button {
                                var updated = itemBinding.wrappedValue
                                updated.evidenceCitekeys.removeAll { $0 == key }
                                itemBinding.wrappedValue = updated
                            } label: {
                                Image(systemName: "xmark")
                                    .font(.system(size: 8))
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(ScientificaTheme.accentSoft)
                        .clipShape(RoundedRectangle(cornerRadius: 4))
                    }
                }
            }
        }
        .padding(14)
        .background(ScientificaTheme.surface)
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(ScientificaTheme.separator, lineWidth: 0.7))
        }
    }
}
