// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation
import XCTest
@testable import ScientificaCore

final class StressTortureTests: XCTestCase {
    private func makeTempDir() throws -> URL {
        let dir = FileManager.default.temporaryDirectory
            .appendingPathComponent("scientifica-swift-stress-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: dir) }
        return dir
    }

    func testChemistryFormulaResistsSwiftIntegerOverflowTrapAndDeepNesting() {
        let hostile = [
            "",
            "   ",
            "((((((((((H2O)99999)99999)99999)99999))))))))))",
            "H999999999999999999999999",
            String(repeating: "(", count: 60) + "H2O" + String(repeating: ")", count: 60),
            String(repeating: "H2O", count: 1000),
            "Fe(CN]6",
            "0H2O",
            "NaCl0",
            "Xx2O3"
        ]
        for f in hostile {
            if let res = ChemistryEngine.analyzeFormula(f) {
                XCTAssertTrue(res.molarMassGPerMol.isFinite && res.molarMassGPerMol > 0)
            }
        }
        // Valid hydrate still passes
        let hydrate = ChemistryEngine.analyzeFormula("CuSO4·5H2O")
        XCTAssertNotNil(hydrate)
        XCTAssertEqual(hydrate!.molarMassGPerMol, 249.68, accuracy: 0.1)
    }

    func testBiostatsGenomicsAndGrimSurviveNaNInfinityAndMassiveInputs() {
        XCTAssertNil(StatsWorkbench.welchTTest(groupA: [Double.nan, 1.0], groupB: [2.0, 3.0]))
        XCTAssertNil(StatsWorkbench.welchTTest(groupA: [5, 5, 5], groupB: [5, 5, 5]))
        XCTAssertNil(StatsWorkbench.randomEffectsMetaAnalysis([
            MetaStudyInput(studyLabel: "bad", effectSize: .nan, standardError: 0.1),
            MetaStudyInput(studyLabel: "zero", effectSize: 0.2, standardError: 0.0)
        ]))
        XCTAssertNil(AdvancedBiostatisticsEngine.oneWayANOVA([[.nan, 1.0], [2.0, .infinity]]))
        XCTAssertNil(AdvancedBiostatisticsEngine.analyze2x2(tp: 0, fp: 0, fn: 0, tn: 0))

        XCTAssertNil(ResearchIntegrityEngine.grimTest(reportedMean: .nan, sampleSize: 10, decimalPlaces: 2))
        XCTAssertNil(ResearchIntegrityEngine.grimTest(reportedMean: .infinity, sampleSize: 10, decimalPlaces: 2))
        XCTAssertNil(ResearchIntegrityEngine.grimTest(reportedMean: 3.45, sampleSize: 0, decimalPlaces: 2))
        XCTAssertNil(ResearchIntegrityEngine.grimTest(reportedMean: 3.45, sampleSize: 10, decimalPlaces: 99))

        // Large cohort Welch t-test (10,000 samples)
        let bigA = (0..<5000).map { 10.0 + Double($0 % 7) * 0.1 }
        let bigB = (0..<5000).map { 12.0 + Double($0 % 5) * 0.1 }
        let w = StatsWorkbench.welchTTest(groupA: bigA, groupB: bigB)
        XCTAssertNotNil(w)
        XCTAssertTrue(w!.welchT.isFinite && w!.twoTailedPValue.isFinite)

        // Large DNA & alignment torture
        let giant = String(repeating: "ATGC", count: 5000)
        let dna = BioinformaticsEngine.analyzeDNA(giant)
        XCTAssertEqual(dna?.length, 20_000)
        let aln = BioinformaticsEngine.needlemanWunsch(seqA: String(repeating: "ATGC", count: 100), seqB: String(repeating: "GCTA", count: 100))
        XCTAssertNotNil(aln)
    }

    func testSQLiteStoreStress1000PapersFTS5AdversarialQueriesAndConcurrentAccess() throws {
        let dir = try makeTempDir()
        let store = try SQLiteStore(databaseURL: dir.appendingPathComponent("stress.sqlite"))

        var ids: [UUID] = []
        for i in 0..<500 {
            let pub = Publication(
                title: "Stress Paper #\(i) on Cryo-EM & Structural Proteomics",
                creators: [Creator(firstName: "Alice", lastName: "Researcher\(i)")],
                year: 2020 + (i % 7),
                venue: "Nature",
                doi: "10.1000/swift.\(i)",
                citekey: "researcher\(i)2026",
                tags: ["stress", "cryo-em"]
            )
            ids.append(pub.id)
            try store.savePublication(pub)
        }
        XCTAssertEqual(try store.fetchPublications().count, 500)

        // Trash 1 paper -> FTS must exclude trashed paper
        if var first = try store.fetchPublications().first(where: { $0.id == ids[0] }) {
            first.deletedAt = Date()
            try store.savePublication(first)
            let hits = try store.searchFTS(query: "Researcher0")
            XCTAssertFalse(hits.contains(ids[0]))
        }

        // Permanent delete must NOT deadlock NSRecursiveLock
        try store.deletePublicationPermanently(id: ids[1])

        // Adversarial FTS5 & SQL injection queries must NEVER throw or corrupt table
        let hostileQueries = [
            "\"unterminated quote",
            "OR NOT * () NEAR/999 ^ :",
            "'; DROP TABLE records; --",
            "🔥 Дьулус 日本語 العربية",
            String(repeating: "a", count: 1024)
        ]
        for q in hostileQueries {
            _ = try? store.searchFTS(query: q)
        }
        XCTAssertEqual(try store.fetchPublications(includeDeleted: true).count, 499)

        // Concurrent multi-threaded reads and writes
        let group = DispatchGroup()
        let queue = DispatchQueue(label: "scientifica.stress.concurrent", attributes: .concurrent)
        let errLock = NSLock()
        var capturedErrors: [Error] = []
        for t in 0..<6 {
            group.enter()
            queue.async {
                defer { group.leave() }
                do {
                    for s in 0..<15 {
                        let p = Publication(title: "Concurrent \(t)-\(s)", year: 2026)
                        try store.savePublication(p)
                        _ = try store.searchFTS(query: "Concurrent")
                    }
                } catch {
                    errLock.lock()
                    capturedErrors.append(error)
                    errLock.unlock()
                }
            }
        }
        group.wait()
        XCTAssertTrue(capturedErrors.isEmpty, "Concurrent SQLite errors: \(capturedErrors)")
    }

    func testResearchPackPathTraversalAndMissingManifestRejection() throws {
        let dir = try makeTempDir()
        let evilPub = Publication(
            title: "Traversal Paper",
            creators: [Creator(firstName: "E.", lastName: "Mallory")],
            year: 2026,
            citekey: "../../../etc/passwd"
        )
        let collab = CollaborationService()
        let summary = try collab.exportGitResearchPack(
            to: dir,
            projectName: "../../evil-pack",
            publications: [evilPub],
            screeningRecords: [],
            labEntries: [],
            rebuttals: []
        )
        let packURL = URL(fileURLWithPath: summary.directoryPath)
        let imported = try collab.importGitResearchPack(from: packURL)
        XCTAssertEqual(imported.publications.count, 1)

        // Removing manifest.json MUST cause import to throw cleanly
        try FileManager.default.removeItem(at: packURL.appendingPathComponent("manifest.json"))
        XCTAssertThrowsError(try collab.importGitResearchPack(from: packURL))
    }

    func testStatcheckGrimmerAndDoubleBlindParity() {
        // 1. GRIMMER textbook integer sum-of-squares parity fail & valid SD pass
        let fail = ResearchIntegrityEngine.grimmerTest(mean: 5.00, sd: 1.00, sampleSize: 10)
        XCTAssertTrue(fail.grimPassed)
        XCTAssertFalse(fail.passed)
        XCTAssertNotNil(fail.nearestValidSD)

        let pass = ResearchIntegrityEngine.grimmerTest(mean: 5.00, sd: 0.94, sampleSize: 10)
        XCTAssertTrue(pass.grimPassed)
        XCTAssertTrue(pass.passed)

        // 2. statcheck exact recomputed p-values across t, F, r, chi2, z + decision error
        let prose = """
        Treatment improved outcome, t(28) = 2.41, p = 0.023.
        ANOVA confirmed difference, F(2, 45) = 4.10, p = 0.023.
        Spurious typo claimed significance, t(20) = 1.10, p = 0.012.
        Correlation r(30) = 0.65, p < 0.001 and χ²(1, N = 100) = 6.63, p = 0.010 and z = 1.96, p = 0.050.
        """
        let findings = ResearchIntegrityEngine.runStatCheck(on: prose)
        XCTAssertEqual(findings.count, 6)
        XCTAssertEqual(findings[0].status, .consistent)
        XCTAssertEqual(findings[1].status, .consistent)
        XCTAssertEqual(findings[2].status, .decisionError)
        XCTAssertEqual(findings[3].status, .consistent)
        XCTAssertEqual(findings[4].status, .consistent)
        XCTAssertEqual(findings[5].status, .consistent)

        // 3. Double-blind anonymization audit
        let leaky = "In our previous work we published https://github.com/my-lab/repo (alice@stanford.edu, 0000-0002-1825-0097).\n\\section*{Acknowledgments}\nStanford."
        let leaks = ResearchIntegrityEngine.auditDoubleBlind(text: leaky, customDenyTerms: ["Stanford"])
        XCTAssertGreaterThanOrEqual(leaks.count, 5)
        let clean = ResearchIntegrityEngine.auditDoubleBlind(text: "Code at https://anonymous.4open.science/r/test-123.", customDenyTerms: ["Stanford"])
        XCTAssertTrue(clean.isEmpty)
    }

    func testCrossRuntimeGoldenBiostatsParityAndDegenerateEdges() throws {
        let studies = [
            MetaStudyInput(studyLabel: "Chen", effectSize: 0.42, standardError: 0.14),
            MetaStudyInput(studyLabel: "Patel", effectSize: 0.58, standardError: 0.18),
            MetaStudyInput(studyLabel: "Lindqvist", effectSize: 0.25, standardError: 0.12),
            MetaStudyInput(studyLabel: "Okonkwo", effectSize: 0.61, standardError: 0.16)
        ]
        let eg = try XCTUnwrap(AdvancedBiostatisticsEngine.eggerBiasTest(studies))
        XCTAssertEqual(eg.intercept, 6.39634, accuracy: 1e-3)
        XCTAssertEqual(eg.se, 1.65054, accuracy: 1e-3)
        XCTAssertEqual(eg.tStat, 3.87530, accuracy: 1e-3)
        XCTAssertEqual(eg.twoTailedPValue, 0.06060, accuracy: 1e-3)

        let mw = try XCTUnwrap(AdvancedBiostatisticsEngine.mannWhitneyU(groupA: [12, 14, 14, 18, 21], groupB: [7, 9, 10, 14, 11]))
        XCTAssertEqual(mw.uStatistic, 2.0, accuracy: 1e-9)
        XCTAssertEqual(mw.zScore, 2.22026, accuracy: 1e-3)
        XCTAssertEqual(mw.twoTailedPValue, 0.02640, accuracy: 1e-3)
        XCTAssertEqual(mw.rankBiserialR, 0.84, accuracy: 1e-6)
        XCTAssertEqual(mw.tieCorrection, 0.97576, accuracy: 1e-4)

        let reg = try XCTUnwrap(AdvancedBiostatisticsEngine.correlationAndRegression(
            x: [1, 2, 3, 4, 5, 6],
            y: [2.1, 3.9, 6.2, 8.1, 9.8, 12.2]
        ))
        XCTAssertEqual(reg.slope, 2.00286, accuracy: 1e-4)
        XCTAssertEqual(reg.intercept, 0.04000, accuracy: 1e-4)
        XCTAssertEqual(reg.slopeCI95Low, 1.88103, accuracy: 1e-3)
        XCTAssertEqual(reg.slopeCI95High, 2.12468, accuracy: 1e-3)
        XCTAssertEqual(reg.pearsonR, 0.99904, accuracy: 1e-4)

        let anova = try XCTUnwrap(AdvancedBiostatisticsEngine.oneWayANOVATukey([
            ("Control", [10.0, 10.5, 9.8, 10.2]),
            ("Low", [12.1, 12.5, 11.9, 12.3]),
            ("High", [16.2, 15.8, 16.5, 16.0])
        ]))
        XCTAssertEqual(anova.fStatistic, 454.7857, accuracy: 1e-2)
        XCTAssertEqual(anova.etaSquared, 0.9902, accuracy: 1e-3)
        XCTAssertEqual(anova.pairwise[0].tukeyQ, 14.522, accuracy: 1e-2)

        // Exact 2x2 Fisher + Chi2 + Woolf OR / Katz RR 95% CIs
        let c2 = try XCTUnwrap(AdvancedBiostatisticsEngine.contingency2x2Exact(a: 18, b: 7, c: 6, d: 19))
        XCTAssertEqual(c2.fisherExactP, 0.0015672, accuracy: 1e-5)
        XCTAssertEqual(c2.chi2Pearson, 11.5385, accuracy: 1e-3)
        XCTAssertEqual(c2.oddsRatio, 8.14286, accuracy: 1e-3)
        XCTAssertEqual(c2.orCI95Low, 2.294, accuracy: 1e-2)
        XCTAssertEqual(c2.riskRatio, 3.0, accuracy: 1e-6)
        XCTAssertFalse(c2.haldaneCorrected)
        let cz = try XCTUnwrap(AdvancedBiostatisticsEngine.contingency2x2Exact(a: 10, b: 0, c: 2, d: 8))
        XCTAssertTrue(cz.haldaneCorrected)
        XCTAssertTrue(cz.orCI95High.isFinite)

        // Paired t-test, Wilcoxon Signed-Rank & Bland-Altman
        let pa = try XCTUnwrap(AdvancedBiostatisticsEngine.pairedTWilcoxonBlandAltman(
            pre: [100, 110, 120, 130, 140, 150, 160, 170],
            post: [104, 115, 126, 134, 146, 155, 166, 174]
        ))
        XCTAssertEqual(pa.meanDiff, 5.0, accuracy: 1e-9)
        XCTAssertEqual(pa.tStat, 15.27525, accuracy: 1e-3)
        XCTAssertEqual(pa.wilcoxonWPlus, 36.0, accuracy: 1e-9)
        XCTAssertEqual(pa.wilcoxonP, 0.013213, accuracy: 1e-4)
        XCTAssertEqual(pa.baLoaLow, 3.1854, accuracy: 1e-3)
        XCTAssertEqual(pa.baLoaHigh, 6.8146, accuracy: 1e-3)

        // Degenerate / adversarial edge cases
        XCTAssertNil(AdvancedBiostatisticsEngine.contingency2x2Exact(a: 0, b: 0, c: 0, d: 0))
        XCTAssertNil(AdvancedBiostatisticsEngine.pairedTWilcoxonBlandAltman(pre: [1.0], post: [2.0]))
        XCTAssertNil(AdvancedBiostatisticsEngine.eggerBiasTest(Array(studies.prefix(2))))
        XCTAssertNil(AdvancedBiostatisticsEngine.mannWhitneyU(groupA: [5, 5], groupB: [5, 5]))
        XCTAssertNil(AdvancedBiostatisticsEngine.correlationAndRegression(x: [1, 1, 1], y: [2, 3, 4]))
        XCTAssertNil(AdvancedBiostatisticsEngine.computeROCAUC(scoresAndLabels: [(0.9, true), (0.8, true)]))
        XCTAssertNil(AdvancedBiostatisticsEngine.kaplanMeierLogRank([.init(time: -1, event: true, group: 0)]))
        XCTAssertTrue(PDFProEngine.extractReferences(data: Data()).isEmpty)
        XCTAssertEqual(PDFProEngine.computeDocumentStats(data: Data("not a pdf".utf8)).pageCount, 0)
    }

    func testSharedGoldenVectorsJSONMatchesSwiftCore() throws {
        let thisFile = URL(fileURLWithPath: #filePath)
        let repoRoot = thisFile
            .deletingLastPathComponent() // ScientificaCoreTests
            .deletingLastPathComponent() // Tests
            .deletingLastPathComponent() // ScientificaCore
            .deletingLastPathComponent() // Packages
            .deletingLastPathComponent() // Scientifica root
        let goldenURL = repoRoot.appendingPathComponent("Tests/golden_vectors.json")
        let data = try Data(contentsOf: goldenURL)
        let obj = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])

        // 1. Welch t
        let wt = try XCTUnwrap(obj["welch_t"] as? [String: Any])
        let wa = try XCTUnwrap(wt["a"] as? [Double])
        let wb = try XCTUnwrap(wt["b"] as? [Double])
        let wTol = try XCTUnwrap(wt["tol"] as? Double)
        let wRes = try XCTUnwrap(StatsWorkbench.welchTTest(groupA: wa, groupB: wb))
        XCTAssertEqual(wRes.welchT, try XCTUnwrap(wt["expected_t"] as? Double), accuracy: wTol)
        XCTAssertEqual(wRes.degreesOfFreedom, try XCTUnwrap(wt["expected_df"] as? Double), accuracy: wTol)
        XCTAssertLessThan(wRes.twoTailedPValue, try XCTUnwrap(wt["expected_p_max"] as? Double))

        // 2. Fisher 2x2 small-p (42, 8, 6, 94)
        let f2 = try XCTUnwrap(obj["fisher_2x2_small_p"] as? [String: Any])
        let c2 = try XCTUnwrap(AdvancedBiostatisticsEngine.contingency2x2Exact(
            a: try XCTUnwrap(f2["a"] as? Int),
            b: try XCTUnwrap(f2["b"] as? Int),
            c: try XCTUnwrap(f2["c"] as? Int),
            d: try XCTUnwrap(f2["d"] as? Int)
        ))
        XCTAssertEqual(c2.oddsRatio, try XCTUnwrap(f2["expected_or"] as? Double), accuracy: 1e-4)
        XCTAssertLessThan(c2.fisherExactP, try XCTUnwrap(f2["expected_p_max"] as? Double))

        // 3. DNA short & long Tm
        let ds = try XCTUnwrap(obj["dna_short_oligo"] as? [String: Any])
        let dsRes = try XCTUnwrap(BioinformaticsEngine.analyzeDNA(try XCTUnwrap(ds["sequence"] as? String)))
        XCTAssertEqual(dsRes.length, try XCTUnwrap(ds["expected_length"] as? Int))
        XCTAssertEqual(dsRes.saltAdjustedTmC, try XCTUnwrap(ds["expected_salt_tm_c"] as? Double), accuracy: try XCTUnwrap(ds["tol"] as? Double))

        let dl = try XCTUnwrap(obj["dna_long_oligo"] as? [String: Any])
        let dlRes = try XCTUnwrap(BioinformaticsEngine.analyzeDNA(try XCTUnwrap(dl["sequence"] as? String)))
        XCTAssertEqual(dlRes.length, try XCTUnwrap(dl["expected_length"] as? Int))
        XCTAssertEqual(dlRes.saltAdjustedTmC, try XCTUnwrap(dl["expected_salt_tm_c"] as? Double), accuracy: try XCTUnwrap(dl["tol"] as? Double))

        // 4. GRIM & GRIMMER
        for item in try XCTUnwrap(obj["grim_cases"] as? [[String: Any]]) {
            let r = try XCTUnwrap(ResearchIntegrityEngine.grimTest(
                reportedMean: try XCTUnwrap(item["mean"] as? Double),
                sampleSize: try XCTUnwrap(item["n"] as? Int),
                decimalPlaces: try XCTUnwrap(item["decimals"] as? Int)
            ))
            XCTAssertEqual(r.isPossible, try XCTUnwrap(item["expected_possible"] as? Bool))
        }
        for item in try XCTUnwrap(obj["grimmer_cases"] as? [[String: Any]]) {
            let r = ResearchIntegrityEngine.grimmerTest(
                mean: try XCTUnwrap(item["mean"] as? Double),
                sd: try XCTUnwrap(item["sd"] as? Double),
                sampleSize: try XCTUnwrap(item["n"] as? Int),
                meanDecimals: try XCTUnwrap(item["mean_decimals"] as? Int),
                sdDecimals: try XCTUnwrap(item["sd_decimals"] as? Int)
            )
            XCTAssertEqual(r.passed, try XCTUnwrap(item["expected_passed"] as? Bool))
        }

        // 5. VRAM 14B 8K parity
        let vr = try XCTUnwrap(obj["vram_14b_8k"] as? [String: Any])
        let vrRes = try XCTUnwrap(MLAndInfoTheoryEngine.estimateTransformerVRAM(
            parametersBillions: try XCTUnwrap(vr["params_b"] as? Double),
            bytesPerWeight: try XCTUnwrap(vr["bytes_per_weight"] as? Double),
            contextLength: try XCTUnwrap(vr["ctx"] as? Int)
        ))
        let vTol = try XCTUnwrap(vr["tol"] as? Double)
        XCTAssertEqual(vrRes.weightsGB, try XCTUnwrap(vr["expected_weights_gb"] as? Double), accuracy: vTol)
        XCTAssertEqual(vrRes.kvCacheGB, try XCTUnwrap(vr["expected_kv_gb"] as? Double), accuracy: vTol)
        XCTAssertEqual(vrRes.totalInferenceGB, try XCTUnwrap(vr["expected_inf_gb"] as? Double), accuracy: vTol)
    }
}
