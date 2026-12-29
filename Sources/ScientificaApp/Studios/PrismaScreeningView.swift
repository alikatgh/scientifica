// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import ScientificaCore
import SwiftUI

struct PrismaScreeningView: View {
    @Bindable var state: AppState
    @State private var filterMode: PrismaFilter = .all
    @State private var selectedPubID: UUID? = nil
    @State private var selectedStage: ScreeningStage = .titleAbstract
    @State private var selectedExclusionReason: ExclusionReason = .wrongStudyDesign
    @State private var rationaleDraft: String = ""
    @State private var reviewerA: String = ""
    @State private var reviewerB: String = ""

    enum PrismaFilter: String, CaseIterable, Identifiable {
        case all = "All"
        case undecided = "Undecided"
        case conflicts = "Conflicts"
        case included = "Included"
        case excluded = "Excluded"
        var id: String { rawValue }
    }

    private var filteredPubs: [Publication] {
        state.activePublications.filter { pub in
            let rec = state.screeningRecord(for: pub.id)
            switch filterMode {
            case .all: return true
            case .undecided: return rec.finalDecision == .undecided
            case .conflicts: return rec.hasReviewerConflict
            case .included: return rec.finalDecision == .include || rec.stage == .included
            case .excluded: return rec.finalDecision == .exclude || rec.stage == .excluded
            }
        }
    }

    private var allReviewerNames: [String] {
        let names = Set(state.screeningRecords.flatMap { $0.votes.map(\.reviewerName) })
        return names.sorted()
    }

    var body: some View {
        VStack(spacing: 0) {
            headerBar
            Divider()
            prismaFlowBar
            Divider()

            HSplitView {
                // Left queue
                VStack(spacing: 0) {
                    Picker("Filter", selection: $filterMode) {
                        ForEach(PrismaFilter.allCases) { f in
                            Text(f.rawValue).tag(f)
                        }
                    }
                    .pickerStyle(.segmented)
                    .padding(10)

                    Divider()

                    List(filteredPubs, selection: $selectedPubID) { pub in
                        let rec = state.screeningRecord(for: pub.id)
                        VStack(alignment: .leading, spacing: 4) {
                            HStack(spacing: 6) {
                                Text(pub.title)
                                    .font(.system(size: 12.5, weight: .medium))
                                    .lineLimit(2)
                                Spacer()
                                decisionBadge(for: rec)
                            }
                            HStack(spacing: 8) {
                                Text(pub.primaryAuthorsDisplay)
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(1)
                                if let yr = pub.year {
                                    Text(String(yr))
                                        .font(.caption.monospacedDigit())
                                        .foregroundStyle(.secondary)
                                }
                                Spacer()
                                if !rec.votes.isEmpty {
                                    Text("\(rec.votes.count) vote\(rec.votes.count == 1 ? "" : "s")")
                                        .font(.caption2)
                                        .foregroundStyle(.secondary)
                                }
                            }
                        }
                        .padding(.vertical, 3)
                        .tag(pub.id)
                    }
                }
                .frame(minWidth: 280, idealWidth: 330, maxWidth: 420)

                // Right screening & kappa workspace
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        if let pub = selectedPublication {
                            screeningDetailCard(for: pub)
                        } else {
                            ContentUnavailableView(
                                "Select a Paper to Screen",
                                systemImage: "checklist",
                                description: Text("Choose a record on the left to record independent reviewer votes, resolve conflicts, and update your PRISMA 2020 flow counts.")
                            )
                            .frame(minHeight: 240)
                        }

                        interRaterCard
                    }
                    .padding(18)
                }
                .frame(minWidth: 360, maxWidth: .infinity)
            }
        }
        .onAppear {
            if selectedPubID == nil {
                selectedPubID = filteredPubs.first?.id
            }
            if reviewerA.isEmpty { reviewerA = allReviewerNames.first ?? state.activeReviewerName }
            if reviewerB.isEmpty { reviewerB = allReviewerNames.dropFirst().first ?? "Reviewer 2" }
        }
    }

    private var selectedPublication: Publication? {
        if let id = selectedPubID, let found = state.activePublications.first(where: { $0.id == id }) {
            return found
        }
        return filteredPubs.first
    }

    private var headerBar: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text("PRISMA 2020 Systematic Review")
                    .font(.headline)
                Text("Dual-reviewer screening, exclusion taxonomy, conflict adjudication & Cohen's κ")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Spacer()
            HStack(spacing: 6) {
                Text("Screening as:")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                TextField("Reviewer name", text: Binding(
                    get: { state.activeReviewerName },
                    set: { state.saveReviewerIdentity(name: $0, orcid: state.activeReviewerORCID) }
                ))
                .textFieldStyle(.roundedBorder)
                .controlSize(.small)
                .frame(width: 150)
            }
            Button {
                state.exportPrismaSVG()
            } label: {
                Label("Export PRISMA SVG", systemImage: "square.and.arrow.up")
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.small)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(ScientificaTheme.surface)
    }

    private var prismaFlowBar: some View {
        let c = state.prismaFlowCounts
        return HStack(spacing: 12) {
            flowStat("Identified", value: c.identified, tint: .primary)
            flowStat("Duplicates", value: c.duplicatesRemoved, tint: .orange)
            flowStat("Screened", value: c.screened, tint: ScientificaTheme.accent)
            flowStat("Excluded", value: c.excludedAtScreening + c.excludedAtFullText, tint: .red)
            flowStat("Full-Text", value: c.fullTextAssessed, tint: .blue)
            flowStat("Included", value: c.included, tint: .green)
            Spacer()
            if c.conflictCount > 0 {
                Label("\(c.conflictCount) Conflict\(c.conflictCount == 1 ? "" : "s")", systemImage: "exclamationmark.triangle.fill")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.orange)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(Color.orange.opacity(0.14))
                    .clipShape(RoundedRectangle(cornerRadius: 6))
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(ScientificaTheme.secondarySurface.opacity(0.5))
    }

    private func flowStat(_ label: String, value: Int, tint: Color) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(label)
                .font(.caption2)
                .foregroundStyle(.secondary)
            Text("\(value)")
                .font(.system(size: 15, weight: .semibold).monospacedDigit())
                .foregroundStyle(tint)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 4)
        .background(ScientificaTheme.surface)
        .clipShape(RoundedRectangle(cornerRadius: 6))
        .overlay(RoundedRectangle(cornerRadius: 6).stroke(ScientificaTheme.separator, lineWidth: 0.5))
    }

    @ViewBuilder
    private func screeningDetailCard(for pub: Publication) -> some View {
        let rec = state.screeningRecord(for: pub.id)
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(pub.title)
                        .font(.title3.weight(.semibold))
                    Text("\(pub.allAuthorsDisplay) · \(pub.venue.isEmpty ? "Unspecified venue" : pub.venue) (\(pub.yearDisplay))")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                decisionBadge(for: rec)
            }

            if !pub.abstractText.isEmpty {
                Text(pub.abstractText)
                    .font(.system(size: 12.5))
                    .foregroundStyle(.primary)
                    .textSelection(.enabled)
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(ScientificaTheme.secondarySurface)
                    .clipShape(RoundedRectangle(cornerRadius: 6))
            } else {
                Text("No abstract stored for this record. Attach a PDF or resolve via DOI to inspect full text.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            Divider()

            HStack(spacing: 12) {
                Picker("Stage", selection: $selectedStage) {
                    Text("Title & Abstract").tag(ScreeningStage.titleAbstract)
                    Text("Full-Text Eligibility").tag(ScreeningStage.fullText)
                }
                .pickerStyle(.segmented)
                .frame(width: 280)

                Picker("Exclusion Reason", selection: $selectedExclusionReason) {
                    ForEach(ExclusionReason.allCases) { r in
                        Text(r.rawValue).tag(r)
                    }
                }
                .frame(maxWidth: 260)
            }

            TextField("Screening rationale / PICO notes (optional)…", text: $rationaleDraft)
                .textFieldStyle(.roundedBorder)

            HStack(spacing: 10) {
                Button {
                    state.recordPrismaVote(
                        publicationID: pub.id,
                        reviewerName: state.activeReviewerName,
                        decision: .include,
                        exclusionReason: nil,
                        rationale: rationaleDraft,
                        stage: selectedStage
                    )
                    rationaleDraft = ""
                    advanceSelection(after: pub.id)
                } label: {
                    Label("Include", systemImage: "checkmark.circle.fill")
                }
                .buttonStyle(.borderedProminent)
                .tint(.green)

                Button {
                    state.recordPrismaVote(
                        publicationID: pub.id,
                        reviewerName: state.activeReviewerName,
                        decision: .maybe,
                        exclusionReason: nil,
                        rationale: rationaleDraft,
                        stage: selectedStage
                    )
                    rationaleDraft = ""
                } label: {
                    Label("Maybe", systemImage: "questionmark.circle")
                }
                .buttonStyle(.bordered)

                Button {
                    state.recordPrismaVote(
                        publicationID: pub.id,
                        reviewerName: state.activeReviewerName,
                        decision: .exclude,
                        exclusionReason: selectedExclusionReason,
                        rationale: rationaleDraft,
                        stage: selectedStage
                    )
                    rationaleDraft = ""
                    advanceSelection(after: pub.id)
                } label: {
                    Label("Exclude", systemImage: "xmark.circle.fill")
                }
                .buttonStyle(.borderedProminent)
                .tint(.red)

                Spacer()

                Button("Open PDF") {
                    state.openPrimaryPDFOrFirstAttachment(for: pub)
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
            }

            if !rec.votes.isEmpty {
                Divider()
                Text("Recorded Reviewer Votes")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                ForEach(rec.votes) { vote in
                    HStack(spacing: 8) {
                        Text(vote.reviewerName)
                            .font(.caption.weight(.semibold))
                        Text(vote.decision.rawValue)
                            .font(.caption2.weight(.semibold))
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(voteColor(vote.decision).opacity(0.15))
                            .foregroundStyle(voteColor(vote.decision))
                            .clipShape(RoundedRectangle(cornerRadius: 4))
                        if let reason = vote.exclusionReason {
                            Text(reason.rawValue)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        if !vote.rationale.isEmpty {
                            Text("— \(vote.rationale)")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                                .lineLimit(2)
                        }
                        Spacer()
                    }
                }
            }

            if rec.hasReviewerConflict {
                HStack(spacing: 10) {
                    Image(systemName: "exclamationmark.triangle.fill")
                        .foregroundStyle(.orange)
                    Text("Reviewer conflict detected. Adjudicate final consensus:")
                        .font(.caption.weight(.semibold))
                    Spacer()
                    Button("Adjudicate Include") {
                        state.resolvePrismaDecision(publicationID: pub.id, finalDecision: .include, exclusionReason: nil, stage: .included)
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)
                    .tint(.green)
                    Button("Adjudicate Exclude") {
                        state.resolvePrismaDecision(publicationID: pub.id, finalDecision: .exclude, exclusionReason: selectedExclusionReason, stage: .excluded)
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                }
                .padding(10)
                .background(Color.orange.opacity(0.1))
                .clipShape(RoundedRectangle(cornerRadius: 6))
            }
        }
        .padding(16)
        .background(ScientificaTheme.surface)
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(ScientificaTheme.separator, lineWidth: 0.7))
    }

    private var interRaterCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Inter-Rater Reliability (Cohen's κ)")
                .font(.subheadline.weight(.semibold))

            HStack(spacing: 10) {
                TextField("Reviewer A", text: $reviewerA)
                    .textFieldStyle(.roundedBorder)
                    .frame(maxWidth: 180)
                Text("vs.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                TextField("Reviewer B", text: $reviewerB)
                    .textFieldStyle(.roundedBorder)
                    .frame(maxWidth: 180)
                Spacer()
            }

            if let reliability = PrismaEngine.cohensKappa(records: state.screeningRecords, reviewerA: reviewerA, reviewerB: reviewerB) {
                HStack(spacing: 18) {
                    metricPill("Cohen's κ", String(format: "%.3f", reliability.cohensKappa))
                    metricPill("Observed Po", String(format: "%.1f%%", reliability.observedAgreement * 100))
                    metricPill("Paired Papers", "\(reliability.pairedItems)")
                    metricPill("Landis & Koch", reliability.interpretation)
                }
            } else {
                Text("Record Include/Exclude votes from two different reviewer names on at least one shared paper to compute exact Cohen's κ.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(14)
        .background(ScientificaTheme.surface)
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(ScientificaTheme.separator, lineWidth: 0.7))
    }

    private func metricPill(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label)
                .font(.caption2)
                .foregroundStyle(.secondary)
            Text(value)
                .font(.system(size: 13, weight: .semibold).monospacedDigit())
        }
    }

    private func advanceSelection(after currentID: UUID) {
        let list = filteredPubs
        if let idx = list.firstIndex(where: { $0.id == currentID }), idx + 1 < list.count {
            selectedPubID = list[idx + 1].id
        }
    }

    @ViewBuilder
    private func decisionBadge(for rec: ScreeningRecord) -> some View {
        if rec.hasReviewerConflict {
            Text("Conflict")
                .font(.caption2.weight(.semibold))
                .padding(.horizontal, 6)
                .padding(.vertical, 2)
                .background(Color.orange.opacity(0.18))
                .foregroundStyle(.orange)
                .clipShape(RoundedRectangle(cornerRadius: 4))
        } else {
            Text(rec.finalDecision.rawValue)
                .font(.caption2.weight(.semibold))
                .padding(.horizontal, 6)
                .padding(.vertical, 2)
                .background(voteColor(rec.finalDecision).opacity(0.14))
                .foregroundStyle(voteColor(rec.finalDecision))
                .clipShape(RoundedRectangle(cornerRadius: 4))
        }
    }

    private func voteColor(_ decision: ScreeningDecision) -> Color {
        switch decision {
        case .include: return .green
        case .exclude: return .red
        case .maybe: return .orange
        case .undecided: return .secondary
        }
    }
}
