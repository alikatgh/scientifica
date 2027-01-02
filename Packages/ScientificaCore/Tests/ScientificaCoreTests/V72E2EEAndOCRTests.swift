// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation
import PDFKit
import XCTest
@testable import ScientificaCore

final class V72E2EEAndOCRTests: XCTestCase {
    func testZeroKnowledgeE2EEHKDFAndAESGCMRoundTripAndTamperRejection() throws {
        let secret = "SCISYNC-0123456789abcdef0123456789abcdef"
        let vaultId = "vault-apple-e2ee-001"
        let snap: [String: Any] = [
            "schemaVersion": 1,
            "updatedAt": "2027-01-02T12:00:00Z",
            "publications": [
                ["id": "p1", "title": "Confidential Apple Preprint", "doi": "10.1000/apple1"]
            ],
        ]
        let env1 = try WorkspaceSyncService.encryptSnapshot(snap, syncSecret: secret, vaultId: vaultId)
        let env2 = try WorkspaceSyncService.encryptSnapshot(snap, syncSecret: secret, vaultId: vaultId)
        XCTAssertEqual(env1.v, 1)
        XCTAssertEqual(env1.alg, "AES-256-GCM")
        XCTAssertEqual(env1.kdf, "HKDF-SHA256")
        XCTAssertNotEqual(env1.iv, env2.iv)
        XCTAssertFalse(env1.ct.contains("Confidential"))

        let dec = try WorkspaceSyncService.decryptSnapshot(env1, syncSecret: secret, vaultId: vaultId)
        let pubs = dec["publications"] as? [[String: Any]]
        XCTAssertEqual(pubs?.first?["title"] as? String, "Confidential Apple Preprint")

        // Wrong secret & wrong vaultId (AAD mismatch) must fail decryption
        XCTAssertThrowsError(try WorkspaceSyncService.decryptSnapshot(env1, syncSecret: "SCISYNC-wrong-secret-0000000", vaultId: vaultId))
        XCTAssertThrowsError(try WorkspaceSyncService.decryptSnapshot(env1, syncSecret: secret, vaultId: "other-vault-id"))
    }

    func testPairingURIE2EEFlagRoundTrip() {
        let uri = WorkspaceSyncService.buildPairingURI(
            vaultId: "12345678-abcd-efgh",
            syncSecret: "SCISYNC-abcdefghijklmnopqrstuv",
            serverURL: "https://collab.scientifica.aulenor.com",
            e2eeEnabled: true
        )
        XCTAssertTrue(uri.contains("e2ee=1"))
        let parsed = WorkspaceSyncService.parsePairingInputWithFlags(uri)
        XCTAssertEqual(parsed?.vaultId, "12345678-abcd-efgh")
        XCTAssertEqual(parsed?.e2eeEnabled, true)
    }

    func testNativeOCREngineDetectsScannedBlankPage() throws {
        // Create a minimal 1-page blank PDF via CoreGraphics (0 embedded text -> detected as scanned page 1)
        let data = NSMutableData()
        var mediaBox = CGRect(x: 0, y: 0, width: 612, height: 792)
        guard let consumer = CGDataConsumer(data: data as CFMutableData),
              let ctx = CGContext(consumer: consumer, mediaBox: &mediaBox, nil) else {
            XCTFail("Could not create CGContext for PDF")
            return
        }
        ctx.beginPDFPage(nil)
        ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
        ctx.fill(mediaBox)
        ctx.endPDFPage()
        ctx.closePDF()

        let scanned = NativeOCREngine.detectScannedPages(in: data as Data, minChars: 20)
        XCTAssertEqual(scanned, [1])
    }

    func testApplePlatformSpotlightAndHandoffActivityRoundTrip() {
        let pub = Publication(
            title: "Attention Is All You Need",
            creators: [Creator(firstName: "Ashish", lastName: "Vaswani")],
            year: 2017,
            venue: "NeurIPS",
            doi: "10.48550/arXiv.1706.03762",
            citekey: "vaswani2017"
        )
        let activity = NSUserActivity(activityType: ApplePlatformServices.handoffActivityType)
        ApplePlatformServices.configureHandoffActivity(activity, for: pub)
        XCTAssertTrue(activity.isEligibleForHandoff)
        XCTAssertEqual(activity.title, pub.title)
        XCTAssertEqual(ApplePlatformServices.extractPublicationID(from: activity), pub.id)
    }
}
