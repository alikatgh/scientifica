// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import ScientificaCore
import SwiftUI

struct ResearchDiscoveryView: View {
    @Bindable var state: AppState

    var body: some View {
        VStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 6) {
                Text("Public Literature Search")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                Text("Searches OpenAlex, arXiv, and Europe PMC simultaneously.")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                HStack {
                    TextField("Search papers, topics, authors…", text: $state.discoveryQuery)
                        .textFieldStyle(.roundedBorder)
                        .controlSize(.small)
                        .onSubmit { state.runDiscoverySearch() }
                    Button("Search") {
                        state.runDiscoverySearch()
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)
                    .disabled(state.isSearchingDiscovery || state.discoveryQuery.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
            .padding(10)

            Divider()

            if state.isSearchingDiscovery {
                ProgressView("Querying OpenAlex, arXiv & Europe PMC…")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if state.discoveryHits.isEmpty {
                ContentUnavailableView(
                    "Discover Papers",
                    systemImage: "magnifyingglass.circle",
                    description: Text("Search across open scholarly indexes, add papers with one click, or stage abstracts directly for AI Chat.")
                )
            } else {
                List(state.discoveryHits) { hit in
                    VStack(alignment: .leading, spacing: 5) {
                        HStack(alignment: .top) {
                            Text(hit.publication.title)
                                .font(.caption.weight(.semibold))
                                .lineLimit(2)
                            Spacer()
                            Text(hit.providerName)
                                .font(.system(size: 9.5, weight: .medium))
                                .padding(.horizontal, 5)
                                .padding(.vertical, 2)
                                .background(ScientificaTheme.secondarySurface)
                                .clipShape(RoundedRectangle(cornerRadius: 4))
                        }

                        Text([hit.publication.primaryAuthorsDisplay, hit.publication.yearDisplay, hit.publication.venue].filter { !$0.isEmpty }.joined(separator: " · "))
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)

                        if !hit.publication.abstractText.isEmpty {
                            Text(hit.publication.abstractText)
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                                .lineLimit(3)
                        }

                        HStack(spacing: 6) {
                            Button(hit.openAccessPDFURL != nil ? "Add + PDF" : "Add to Library") {
                                Task { await state.addPaperFromHit(hit, fetchPDF: true) }
                            }
                            .buttonStyle(.borderedProminent)
                            .controlSize(.mini)

                            if !hit.publication.abstractText.isEmpty {
                                Button("Stage Abstract") {
                                    state.stagedContext.append(StagedContextItem(
                                        kind: .abstractExcerpt,
                                        title: hit.publication.title,
                                        textContent: "\(hit.publication.title)\n\n\(hit.publication.abstractText)",
                                        coverageNote: "Abstract from \(hit.providerName) (full PDF not included)"
                                    ))
                                    state.activeInspectorTab = .chat
                                }
                                .buttonStyle(.bordered)
                                .controlSize(.mini)
                            }
                        }
                    }
                    .padding(.vertical, 4)
                }
            }
        }
    }
}
