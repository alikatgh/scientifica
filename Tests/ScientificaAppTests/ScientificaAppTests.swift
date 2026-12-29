// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation
import ScientificaCore
import XCTest
@testable import Scientifica

@MainActor
final class ScientificaAppTests: XCTestCase {
    private func makeIsolatedState() throws -> AppState {
        let dir = FileManager.default.temporaryDirectory
            .appendingPathComponent("scientifica-app-test-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: dir) }
        return AppState(baseDirectory: dir)
    }

    func testAppStateSeedsStarterLibraryAndSwitchesWorkspacePresets() throws {
        let state = try makeIsolatedState()
        XCTAssertEqual(state.activePublications.count, 3)
        XCTAssertFalse(state.collections.isEmpty)
        XCTAssertEqual(state.workspacePresets.count, 4)

        let deepReading = WorkspacePreset.builtInPresets[1]
        state.applyWorkspacePreset(deepReading)
        XCTAssertFalse(state.showSidebar)
        XCTAssertEqual(state.activeInspectorTab, .chat)
        XCTAssertEqual(state.readerFlowMode, .horizontalContinuous)

        state.saveCurrentLayoutAsPreset(name: "Grant Review")
        XCTAssertTrue(state.workspacePresets.contains(where: { $0.name == "Grant Review" }))
    }

    func testStagingContextDoesNotAutoSendAIRequest() throws {
        let state = try makeIsolatedState()
        guard let first = state.activePublications.first else {
            return XCTFail("Expected starter publication")
        }
        state.stageWholePaper(first)
        XCTAssertEqual(state.stagedContext.count, 1)
        XCTAssertFalse(state.isAskingAI)
        XCTAssertTrue(state.activeChatSession.messages.isEmpty)
    }

    func testTrashAndRestorePreservesPublicationData() throws {
        let state = try makeIsolatedState()
        let first = try XCTUnwrap(state.activePublications.first)
        state.moveToTrash(ids: [first.id])
        XCTAssertEqual(state.trashedPublications.count, 1)
        XCTAssertEqual(state.activePublications.count, 2)

        state.restoreFromTrash(ids: [first.id])
        XCTAssertEqual(state.trashedPublications.count, 0)
        XCTAssertEqual(state.activePublications.count, 3)
    }

    func testAnnotationExportCreatesLinkedMarkdownResearchNote() throws {
        let state = try makeIsolatedState()
        let pub = try XCTUnwrap(state.activePublications.first)
        let att = Attachment(publicationID: pub.id, kind: .managedPDF, title: "paper", filename: "paper.pdf", pageCount: 5)
        try state.store.saveAttachment(att)
        state.attachments.append(att)

        let ann = PDFAnnotationRecord(
            attachmentID: att.id,
            publicationID: pub.id,
            pageIndex: 2,
            kind: .highlight,
            color: .teal,
            quotedText: "Profile HMM comparison achieves 32x speedup.",
            comment: "Key performance claim"
        )
        state.saveAnnotation(ann)
        let beforeNotes = state.notesFor(pub.id).count
        state.createNoteFromAnnotations(attachment: att)
        let afterNotes = state.notesFor(pub.id)
        XCTAssertEqual(afterNotes.count, beforeNotes + 1)
        XCTAssertTrue(afterNotes.contains(where: { $0.markdownBody.contains("Profile HMM comparison achieves 32x speedup.") }))
    }

    func testPrismaDualReviewerConflictAndAdjudicationPersists() throws {
        let state = try makeIsolatedState()
        let pub = try XCTUnwrap(state.activePublications.first)
        state.recordPrismaVote(
            publicationID: pub.id,
            reviewerName: "Dr. Alice",
            decision: .include,
            exclusionReason: nil,
            rationale: "Meets PICO",
            stage: .titleAbstract
        )
        state.recordPrismaVote(
            publicationID: pub.id,
            reviewerName: "Dr. Bob",
            decision: .exclude,
            exclusionReason: .wrongPopulation,
            rationale: "Pediatric cohort",
            stage: .titleAbstract
        )
        let rec = state.screeningRecord(for: pub.id)
        XCTAssertTrue(rec.hasReviewerConflict)
        XCTAssertEqual(state.prismaFlowCounts.conflictCount, 1)

        state.resolvePrismaDecision(publicationID: pub.id, finalDecision: .include, exclusionReason: nil, stage: .included)
        XCTAssertFalse(state.screeningRecord(for: pub.id).hasReviewerConflict)
        XCTAssertEqual(state.prismaFlowCounts.included, 1)
    }

    func testLabNotebookSealTamperDetectionRebuttalAndGitPackRoundTrip() throws {
        let state = try makeIsolatedState()
        var entry = state.createLabEntry(title: "CRISPR Off-Target Screen", projectCode: "EXP-042")
        entry.hypothesis = "High-fidelity Cas9 reduces off-target indels below 0.1%."
        entry.parameters = [ExperimentParameter(key: "Temperature", value: "37", unit: "°C")]
        state.saveLabEntry(entry)
        state.sealLabEntry(entry.id)

        let sealed = try XCTUnwrap(state.labEntries.first(where: { $0.id == entry.id }))
        XCTAssertTrue(sealed.verifyWitnessIntegrity())

        var tampered = sealed
        tampered.observations = "Edited after sealing"
        XCTAssertFalse(tampered.verifyWitnessIntegrity())

        let rebuttal = state.createRebuttalProject(title: "Scaling Genomic Models", targetJournal: "Nature Methods")
        XCTAssertEqual(state.rebuttalProjects.count, 1)
        XCTAssertFalse(rebuttal.comments.isEmpty)

        let exportDir = FileManager.default.temporaryDirectory.appendingPathComponent("scientifica-pack-test-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: exportDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: exportDir) }

        let summary = try state.exportGitResearchPack(projectName: "genomics-study", to: exportDir)
        XCTAssertEqual(summary.publicationCount, 3)
        XCTAssertEqual(summary.labEntryCount, 1)
        XCTAssertEqual(summary.rebuttalCount, 1)

        let freshState = try makeIsolatedState()
        let imported = try freshState.importGitResearchPack(from: URL(fileURLWithPath: summary.directoryPath))
        XCTAssertEqual(imported.labEntryCount, 1)
        XCTAssertEqual(imported.rebuttalCount, 1)
    }
}
