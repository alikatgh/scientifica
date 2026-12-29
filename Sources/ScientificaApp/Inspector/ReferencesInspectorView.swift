// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import AppKit
import ScientificaCore
import SwiftUI
import UniformTypeIdentifiers

enum ReferenceViewMode: String, CaseIterable, Identifiable {
    case references = "References"
    case citedBy = "Cited By"
    case graph = "Graph"
    var id: String { rawValue }
}

enum ReferenceFilterTab: String, CaseIterable, Identifiable {
    case all = "All"
    case ready = "PDF Ready"
    case review = "Review"
    case missing = "Missing"
    var id: String { rawValue }
}

struct ReferencesInspectorView: View {
    @Bindable var state: AppState
    @State private var mode: ReferenceViewMode = .references
    @State private var filter: ReferenceFilterTab = .all

    var body: some View {
        if let pub = state.primaryPublication {
            VStack(spacing: 0) {
                VStack(alignment: .leading, spacing: 8) {
                    Text(pub.title)
                        .font(.caption.weight(.semibold))
                        .lineLimit(2)

                    Picker("Lineage Mode", selection: $mode) {
                        ForEach(ReferenceViewMode.allCases) { m in
                            Text(m.rawValue).tag(m)
                        }
                    }
                    .pickerStyle(.segmented)
                    .controlSize(.small)
                    .onChange(of: mode) { _, newMode in
                        if (newMode == .citedBy || newMode == .graph),
                           (state.citedByByPub[pub.id] ?? []).isEmpty {
                            state.loadCitedBy(for: pub)
                        }
                    }
                }
                .padding(10)

                Divider()

                switch mode {
                case .references:
                    referencesListView(for: pub)
                case .citedBy:
                    citedByListView(for: pub)
                case .graph:
                    CitationGraphView(state: state, focal: pub)
                }
            }
        } else {
            ContentUnavailableView(
                "Select a Paper",
                systemImage: "books.vertical",
                description: Text("Choose any paper to trace its references, forward citations, and lineage graph.")
            )
        }
    }

    @ViewBuilder
    private func referencesListView(for pub: Publication) -> some View {
        let entries = state.referencesByPub[pub.id] ?? ((try? state.store.fetchReferences(sourcePublicationID: pub.id)) ?? [])
        VStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    if state.isRetrievingReferences {
                        Button(role: .destructive) {
                            state.cancelReferenceRetrieval()
                        } label: {
                            Label("Stop", systemImage: "stop.fill")
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                    } else {
                        Button {
                            state.loadAndRetrieveReferences(for: pub)
                        } label: {
                            Label("Fetch References & PDFs", systemImage: "arrow.down.circle.fill")
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.small)
                    }
                    Spacer()
                    let readyCount = entries.filter { $0.status == .pdfReady }.count
                    Text("\(readyCount)/\(entries.count) PDFs")
                        .font(.caption2.monospacedDigit())
                        .foregroundStyle(.secondary)
                }

                if state.isRetrievingReferences, let prog = state.referenceProgress {
                    ProgressView(value: Double(prog.processed), total: Double(max(1, prog.total)))
                    Text("Checking \(prog.processed)/\(prog.total) · \(prog.pdfsRetrieved) PDFs saved")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }

                Picker("Filter", selection: $filter) {
                    ForEach(ReferenceFilterTab.allCases) { f in
                        Text(f.rawValue).tag(f)
                    }
                }
                .pickerStyle(.segmented)
                .controlSize(.small)
            }
            .padding(10)

            Divider()

            let filtered = entries.filter { entry in
                switch filter {
                case .all: return true
                case .ready: return entry.status == .pdfReady
                case .review: return entry.status == .needsReview
                case .missing: return entry.status == .paywalled || entry.status == .failed || entry.status == .pending
                }
            }

            if filtered.isEmpty {
                ContentUnavailableView(
                    entries.isEmpty ? "No References Loaded" : "No Matching References",
                    systemImage: "books.vertical",
                    description: Text("Click 'Fetch References & PDFs' to resolve deposited DOI citations and download legal open-access PDFs.")
                )
            } else {
                List(filtered) { entry in
                    VStack(alignment: .leading, spacing: 5) {
                        HStack(alignment: .top, spacing: 6) {
                            Text("#\(entry.ordinal)")
                                .font(.caption2.monospacedDigit())
                                .foregroundStyle(.secondary)
                                .frame(width: 26, alignment: .leading)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(entry.displayTitle)
                                    .font(.caption.weight(.medium))
                                    .lineLimit(2)
                                if !entry.authors.isEmpty || entry.year != nil {
                                    Text([entry.authors, entry.year.map(String.init) ?? "", entry.venue].filter { !$0.isEmpty }.joined(separator: " · "))
                                        .font(.caption2)
                                        .foregroundStyle(.secondary)
                                        .lineLimit(1)
                                }
                            }
                        }

                        HStack(spacing: 6) {
                            statusBadge(for: entry.status)
                            Spacer()
                            if entry.status == .pdfReady, let attID = entry.linkedAttachmentID,
                               let att = state.attachments.first(where: { $0.id == attID }) {
                                Button("Open PDF") {
                                    state.openAttachmentInTab(att)
                                }
                                .buttonStyle(.borderedProminent)
                                .controlSize(.mini)
                            } else {
                                if let urlStr = entry.landingPageURL, let url = URL(string: urlStr) {
                                    Button("Publisher") {
                                        NSWorkspace.shared.open(url)
                                    }
                                    .buttonStyle(.bordered)
                                    .controlSize(.mini)
                                }
                                if let linkedPubID = entry.linkedPublicationID {
                                    Button("Attach PDF…") {
                                        let panel = NSOpenPanel()
                                        panel.allowedContentTypes = [.pdf]
                                        if panel.runModal() == .OK, let fileURL = panel.url {
                                            state.importPDF(from: fileURL, attachTo: linkedPubID)
                                        }
                                    }
                                    .buttonStyle(.bordered)
                                    .controlSize(.mini)
                                }
                            }
                        }

                        if let detail = entry.statusDetail, !detail.isEmpty {
                            Text(detail)
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                    }
                    .padding(.vertical, 3)
                }
            }
        }
    }

    @ViewBuilder
    private func citedByListView(for pub: Publication) -> some View {
        let hits = state.citedByByPub[pub.id] ?? []
        VStack(spacing: 0) {
            HStack {
                Text("Highest-impact follow-up papers (OpenAlex)")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                Spacer()
                Button {
                    state.loadCitedBy(for: pub)
                } label: {
                    Image(systemName: "arrow.clockwise")
                }
                .buttonStyle(.bordered)
                .controlSize(.mini)
                .disabled(state.isLoadingCitedBy)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            Divider()

            if state.isLoadingCitedBy {
                ProgressView("Loading forward citations…")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if hits.isEmpty {
                ContentUnavailableView(
                    "No Forward Citations Loaded",
                    systemImage: "arrow.up.right.square",
                    description: Text("Click refresh to query OpenAlex for the highest-impact papers citing this work.")
                )
            } else {
                List(hits) { hit in
                    VStack(alignment: .leading, spacing: 4) {
                        Text(hit.publication.title)
                            .font(.caption.weight(.semibold))
                            .lineLimit(2)
                        HStack {
                            Text([hit.publication.primaryAuthorsDisplay, hit.publication.yearDisplay, hit.publication.citationCount.map { "\($0) cit." } ?? ""].filter { !$0.isEmpty }.joined(separator: " · "))
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                                .lineLimit(1)
                            Spacer()
                            Button(hit.openAccessPDFURL != nil ? "Add + PDF" : "Add") {
                                Task { await state.addPaperFromHit(hit, fetchPDF: true) }
                            }
                            .buttonStyle(.borderedProminent)
                            .controlSize(.mini)
                        }
                    }
                    .padding(.vertical, 3)
                }
            }
        }
    }

    @ViewBuilder
    private func statusBadge(for status: ReferenceResolutionStatus) -> some View {
        let color: Color = {
            switch status {
            case .pdfReady: return ScientificaTheme.accent
            case .needsReview: return .orange
            case .resolving: return .blue
            case .paywalled, .failed: return .secondary
            case .pending: return .secondary
            }
        }()
        Text(status.displayName)
            .font(.system(size: 10, weight: .semibold))
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .background(color.opacity(0.14))
            .foregroundStyle(color)
            .clipShape(RoundedRectangle(cornerRadius: 4))
    }
}
