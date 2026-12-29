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
}
