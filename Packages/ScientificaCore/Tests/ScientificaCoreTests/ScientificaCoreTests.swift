// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation
import PDFKit
import SQLite3
import XCTest
@testable import ScientificaCore

final class ScientificaCoreTests: XCTestCase {
    private func makeTempDir() throws -> URL {
        let dir = FileManager.default.temporaryDirectory
            .appendingPathComponent("scientifica-test-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: dir) }
        return dir
    }

    // MARK: - Identifier Normalizer

    func testIdentifierNormalizationCoversDOIArxivPMIDPMCIDISBN() {
        XCTAssertEqual(
            IdentifierNormalizer.parse("https://doi.org/10.1038/s41586-021-03819-2."),
            .doi("10.1038/s41586-021-03819-2")
        )
        XCTAssertEqual(
            IdentifierNormalizer.normalizeDOI("doi:10.1002/(SICI)1097-0258(19980815)17:15<1661::AID-SIM968>3.0.CO;2-2)"),
            "10.1002/(SICI)1097-0258(19980815)17:15<1661::AID-SIM968>3.0.CO;2-2"
        )
        XCTAssertEqual(
            IdentifierNormalizer.parse("https://arxiv.org/pdf/1706.03762v7.pdf"),
            .arxiv("1706.03762v7")
        )
        XCTAssertEqual(
            IdentifierNormalizer.parse("arXiv:hep-th/9901001"),
            .arxiv("hep-th/9901001")
        )
        XCTAssertEqual(
            IdentifierNormalizer.parse("PMC6743123"),
            .pmcid("PMC6743123")
        )
        XCTAssertEqual(
            IdentifierNormalizer.parse("PMID: 31521110"),
            .pmid("31521110")
        )
        XCTAssertEqual(
            IdentifierNormalizer.parse("ISBN 978-0-262-03384-8"),
            .isbn("9780262033848")
        )
        XCTAssertNil(IdentifierNormalizer.normalizeISBN("978-0-262-03384-9"))
    }

    // MARK: - Native Scientific File Inspector (.csv, .ipynb, .fasta, .pdb, .sdf, .tex)

    func testScientificFileInspectorCoversCoreExtensions() {
        let csv = Data("sample,conc\nA,10\nB,20\n".utf8)
        let rCsv = ScientificFileInspector.inspect(filename: "assay.csv", data: csv)
        XCTAssertEqual(rCsv.kind, .tabular)
        XCTAssertTrue(rCsv.headline.contains("2 rows"))

        let nb = Data(##"{"cells":[{"cell_type":"markdown","source":["# Test"]},{"cell_type":"code","source":["1+1"]}]}"##.utf8)
        let rNb = ScientificFileInspector.inspect(filename: "exp.ipynb", data: nb)
        XCTAssertEqual(rNb.kind, .notebook)
        XCTAssertTrue(rNb.headline.contains("2 cells"))

        let fasta = Data(">BRCA1\nACGTACGTGCGC\n".utf8)
        let rFa = ScientificFileInspector.inspect(filename: "gene.fasta", data: fasta)
        XCTAssertEqual(rFa.kind, .fasta)
        XCTAssertTrue(rFa.headline.contains("12 bp/aa"))

        let pdb = Data("HELIX    1   1 GLY A 1\nATOM      1  CA  GLY A   1      10.0  10.0  10.0\n".utf8)
        let rPdb = ScientificFileInspector.inspect(filename: "1ins.pdb", data: pdb)
        XCTAssertEqual(rPdb.kind, .pdb)
        XCTAssertTrue(rPdb.headline.contains("1 atoms"))

        let tex = Data("\\section{Results}\nt(28) = 2.45, p = 0.021\n".utf8)
        let rTex = ScientificFileInspector.inspect(filename: "draft.tex", data: tex)
        XCTAssertEqual(rTex.kind, .manuscript)
        XCTAssertTrue(rTex.headline.contains("1 statcheck"))
    }

    // MARK: - SQLite WAL + FTS5 Full-Text Search & Backup

    func testSQLiteStoreCRUDAndFTS5PDFSearch() throws {
        let dir = try makeTempDir()
        let store = try SQLiteStore(databaseURL: dir.appendingPathComponent("library.sqlite"))
        let pub = Publication(
            title: "Profile Hidden Markov Models for Remote Homology",
            creators: [Creator(firstName: "Martin", lastName: "Steinegger")],
            year: 2019,
            venue: "BMC Bioinformatics",
            doi: "10.1186/s12859-019-3019-7",
            tags: ["proteomics"]
        )
        try store.savePublication(pub)

        let att = Attachment(publicationID: pub.id, kind: .managedPDF, title: "paper", filename: "paper.pdf", pageCount: 2, fullTextIndexed: true)
        try store.saveAttachment(att)
        try store.indexPDFPages(
            attachmentID: att.id,
            publicationID: pub.id,
            pages: [
                "Introduction to SIMD-accelerated sequence alignment.",
                "Benchmark results show 32x speedup on AVX2 clusters."
            ]
        )

        let hits = try store.searchFTS(query: "AVX2 speedup")
        XCTAssertEqual(hits, [pub.id])

        let stats = try store.fullTextStats()
        XCTAssertEqual(stats.totalPublications, 1)
        XCTAssertEqual(stats.indexedPDFCount, 1)
        XCTAssertEqual(stats.totalIndexedPages, 2)

        // Backup snapshot must succeed once and refuse overwriting an existing destination
        let backupURL = dir.appendingPathComponent("backup.sqlite")
        try store.createBackupSnapshot(to: backupURL)
        XCTAssertTrue(FileManager.default.fileExists(atPath: backupURL.path))
        XCTAssertThrowsError(try store.createBackupSnapshot(to: backupURL))
    }

    // MARK: - Create-Only Atomic Export Safety

    func testWriteCreateOnlyRefusesOverwrite() throws {
        let dir = try makeTempDir()
        let target = dir.appendingPathComponent("export.bib")
        try ManagedFileVault.writeCreateOnly(data: Data("original".utf8), to: target)
        XCTAssertThrowsError(try ManagedFileVault.writeCreateOnly(data: Data("mutated".utf8), to: target))
        XCTAssertEqual(try String(contentsOf: target, encoding: .utf8), "original")
    }

    // MARK: - Citations (All 8 Styles + Plain/HTML/RTF) & Codecs

    func testCitationFormatterAllStylesAndFormats() throws {
        let pub = Publication(
            title: "Attention Is All You Need",
            creators: [
                Creator(firstName: "Ashish", lastName: "Vaswani"),
                Creator(firstName: "Noam", lastName: "Shazeer"),
                Creator(firstName: "Niki", lastName: "Parmar"),
            ],
            year: 2017,
            venue: "NeurIPS",
            volume: "30",
            pages: "5998-6008",
            doi: "10.48550/arXiv.1706.03762",
            citekey: "vaswani2017attention"
        )
        for style in CitationStyle.allCases {
            let output = CitationFormatter.bibliography(for: [pub], style: style)
            XCTAssertTrue(output.plainText.contains("Attention Is All You Need"), "Missing title for \(style)")
            XCTAssertTrue(output.html.contains("<!DOCTYPE html>"))
            XCTAssertTrue(output.rtf.hasPrefix("{\\rtf1"))
            let inline = CitationFormatter.inlineCitation(for: pub, style: style, numericIndex: 1, locator: "p. 4")
            XCTAssertFalse(inline.isEmpty)
        }
        XCTAssertEqual(
            CitationFormatter.inlineCitation(for: pub, style: .apa7, locator: "p. 4"),
            "(Vaswani et al., 2017, p. 4)"
        )
        XCTAssertEqual(
            CitationFormatter.inlineCitation(for: pub, style: .ieee, numericIndex: 3),
            "[3]"
        )
    }

    func testBibTeXRISAndCSLJSONRoundTrips() throws {
        let pub = Publication(
            type: .journalArticle,
            title: "AlphaFold Protein Folding",
            creators: [Creator(firstName: "John", lastName: "Jumper"), Creator(firstName: "Demis", lastName: "Hassabis")],
            year: 2021,
            venue: "Nature",
            volume: "596",
            pages: "583-589",
            doi: "10.1038/s41586-021-03819-2",
            abstractText: "Atomic accuracy structure prediction.",
            citekey: "jumper2021alphafold",
            tags: ["biology", "ai"],
            customFields: ["note": "Landmark paper"]
        )

        let bib = BibTeXCodec.encode([pub])
        let decodedBib = BibTeXCodec.decode(bib)
        XCTAssertEqual(decodedBib.count, 1)
        XCTAssertEqual(decodedBib[0].title, pub.title)
        XCTAssertEqual(decodedBib[0].doi, pub.doi)
        XCTAssertEqual(decodedBib[0].customFields["note"], "Landmark paper")

        let ris = RISCodec.encode([pub])
        let decodedRIS = RISCodec.decode(ris)
        XCTAssertEqual(decodedRIS.count, 1)
        XCTAssertEqual(decodedRIS[0].year, 2021)
        XCTAssertEqual(decodedRIS[0].doi, pub.doi)

        let csl = try CSLJSONCodec.encode([pub])
        let decodedCSL = try CSLJSONCodec.decode(csl)
        XCTAssertEqual(decodedCSL.count, 1)
        XCTAssertEqual(decodedCSL[0].citekey, "jumper2021alphafold")
    }

    // MARK: - Manuscript Scanner

    func testManuscriptScannerResolvesCitekeysAndAuthorYear() {
        let p1 = Publication(
            title: "Attention Is All You Need",
            creators: [Creator(firstName: "Ashish", lastName: "Vaswani")],
            year: 2017,
            venue: "NeurIPS",
            citekey: "vaswani2017attention"
        )
        let draft = "Transformers [@vaswani2017attention, p. 3] changed sequence modeling {Vaswani, 2017} while [@missing2099] is unresolved."
        let result = ManuscriptScanner.scan(manuscript: draft, library: [p1], style: .apa7)
        XCTAssertTrue(result.resolvedDocument.contains("(Vaswani, 2017, p. 3)"))
        XCTAssertTrue(result.resolvedDocument.contains("References"))
        XCTAssertEqual(result.citedPublications.count, 1)
        XCTAssertEqual(result.unresolvedTokens, ["[@missing2099]"])
    }

    // MARK: - Duplicate Detection & Lossless Merge

    func testDuplicateDetectionAndLosslessMerge() {
        let c1 = UUID()
        let c2 = UUID()
        let p1 = Publication(
            title: "Highly accurate protein structure prediction with AlphaFold",
            creators: [Creator(firstName: "John", lastName: "Jumper")],
            year: 2021,
            doi: "10.1038/s41586-021-03819-2",
            tags: ["biology"],
            collectionIDs: [c1]
        )
        let p2 = Publication(
            title: "Highly accurate protein structure prediction with AlphaFold!",
            creators: [Creator(firstName: "John", lastName: "Jumper")],
            year: 2021,
            venue: "Nature",
            doi: "https://doi.org/10.1038/s41586-021-03819-2",
            abstractText: "Full abstract preserved",
            tags: ["ml"],
            collectionIDs: [c2]
        )
        let groups = DuplicateDetector.findDuplicates(in: [p1, p2])
        XCTAssertEqual(groups.count, 1)
        let merged = DuplicateDetector.merge(primary: p1, others: [p2])
        XCTAssertEqual(merged.venue, "Nature")
        XCTAssertEqual(merged.abstractText, "Full abstract preserved")
        XCTAssertEqual(Set(merged.tags), ["biology", "ml"])
        XCTAssertEqual(Set(merged.collectionIDs), [c1, c2])
    }

    // MARK: - Read-Only External SQLite Importer

    func testReadOnlyExternalSQLiteImporterPreservesOriginalBytes() throws {
        let dir = try makeTempDir()
        let dbURL = dir.appendingPathComponent("external.sqlite")
        var db: OpaquePointer?
        XCTAssertEqual(sqlite3_open(dbURL.path, &db), SQLITE_OK)
        let schema = """
        CREATE TABLE collections (collectionID INTEGER PRIMARY KEY, collectionName TEXT, parentCollectionID INTEGER);
        CREATE TABLE itemTypes (itemTypeID INTEGER PRIMARY KEY, typeName TEXT);
        CREATE TABLE items (itemID INTEGER PRIMARY KEY, itemTypeID INTEGER);
        CREATE TABLE fields (fieldID INTEGER PRIMARY KEY, fieldName TEXT);
        CREATE TABLE itemDataValues (valueID INTEGER PRIMARY KEY, value TEXT);
        CREATE TABLE itemData (itemID INTEGER, fieldID INTEGER, valueID INTEGER);
        CREATE TABLE creators (creatorID INTEGER PRIMARY KEY, firstName TEXT, lastName TEXT, fieldMode INTEGER);
        CREATE TABLE itemCreators (itemID INTEGER, creatorID INTEGER, orderIndex INTEGER);
        CREATE TABLE collectionItems (collectionID INTEGER, itemID INTEGER);
        CREATE TABLE tags (tagID INTEGER PRIMARY KEY, name TEXT);
        CREATE TABLE itemTags (itemID INTEGER, tagID INTEGER);
        CREATE TABLE itemNotes (itemID INTEGER PRIMARY KEY, parentItemID INTEGER, note TEXT, title TEXT);
        INSERT INTO collections VALUES (1, 'Imported Lab', NULL);
        INSERT INTO itemTypes VALUES (1, 'journalArticle');
        INSERT INTO items VALUES (10, 1);
        INSERT INTO fields VALUES (1, 'title'), (2, 'date'), (3, 'DOI');
        INSERT INTO itemDataValues VALUES (1, 'Quantum Error Correction'), (2, '2024-05-01'), (3, '10.1038/example-qec');
        INSERT INTO itemData VALUES (10, 1, 1), (10, 2, 2), (10, 3, 3);
        INSERT INTO creators VALUES (1, 'Alice', 'Lovelace', 0);
        INSERT INTO itemCreators VALUES (10, 1, 0);
        INSERT INTO collectionItems VALUES (1, 10);
        INSERT INTO tags VALUES (1, 'quantum');
        INSERT INTO itemTags VALUES (10, 1);
        INSERT INTO itemNotes VALUES (20, 10, '<p>Surface code threshold note.</p>', 'Threshold');
        """
        XCTAssertEqual(sqlite3_exec(db, schema, nil, nil, nil), SQLITE_OK)
        sqlite3_close(db)

        let beforeHash = ManagedFileVault.sha256Hex(of: try Data(contentsOf: dbURL))
        let summary = try ExternalLibraryImporter.importExternalReferenceSQLite(at: dbURL)
        let afterHash = ManagedFileVault.sha256Hex(of: try Data(contentsOf: dbURL))

        XCTAssertEqual(beforeHash, afterHash, "Original SQLite database bytes must remain unchanged")
        XCTAssertEqual(summary.collections.count, 1)
        XCTAssertEqual(summary.publications.count, 1)
        XCTAssertEqual(summary.publications[0].title, "Quantum Error Correction")
        XCTAssertEqual(summary.publications[0].year, 2024)
        XCTAssertEqual(summary.publications[0].tags, ["quantum"])
        XCTAssertEqual(summary.notes.count, 1)
        XCTAssertTrue(summary.notes[0].markdownBody.contains("Surface code threshold"))
    }

    // MARK: - AI Chat Zero-Auto-Send Invariant & Clickable Citation Extraction

    func testAIChatEnforcesExplicitAskAndParsesPageCitations() throws {
        let config = AIProviderConfiguration(provider: .anthropic)
        let implicitPayload = AskPayload(question: "Summarize", explicitAsk: false, configuration: config)
        XCTAssertThrowsError(try AIChatService.validate(implicitPayload, apiKey: "sk-test"))

        let attID = UUID()
        let src = StagedContextItem(kind: .wholePaper, title: "AlphaFold", attachmentID: attID, pageNumber: 1, textContent: "Page 1 content")
        let explicitPayload = AskPayload(question: "What is the TM-score?", explicitAsk: true, stagedSources: [src], configuration: config)
        let tagged = try AIChatService.validate(explicitPayload, apiKey: "sk-test")
        XCTAssertEqual(tagged[0].sourceTag, "S1")

        let answer = "AlphaFold achieves median backbone accuracy of 0.96 Å [p. 3](cite:S1:3) and outperforms prior pipelines [p. 5](cite:S1:5)."
        let refs = AIChatService.extractCitations(from: answer, taggedSources: tagged)
        XCTAssertEqual(refs.count, 2)
        XCTAssertEqual(refs[0].pageNumber, 3)
        XCTAssertEqual(refs[0].attachmentID, attID)
        XCTAssertEqual(refs[1].pageNumber, 5)
    }

    // MARK: - RSS / arXiv Atom XML Parser

    func testRSSAtomFeedParserParsesArxivEntry() {
        let xml = """
        <?xml version="1.0" encoding="UTF-8"?>
        <feed xmlns="http://www.w3.org/2005/Atom">
          <entry>
            <id>http://arxiv.org/abs/2401.12345v1</id>
            <published>2024-01-22T18:00:00Z</published>
            <title>Sparse Scientific Transformers</title>
            <summary>We introduce sparse attention for scientific documents.</summary>
            <author><name>Ada Researcher</name></author>
            <link href="http://arxiv.org/abs/2401.12345v1" rel="alternate" type="text/html"/>
            <link title="pdf" href="http://arxiv.org/pdf/2401.12345v1" rel="related" type="application/pdf"/>
          </entry>
        </feed>
        """
        let items = RSSAtomFeedParser.parse(data: Data(xml.utf8))
        XCTAssertEqual(items.count, 1)
        XCTAssertEqual(items[0].arxivID, "2401.12345v1")
        XCTAssertEqual(items[0].authors, ["Ada Researcher"])
        XCTAssertEqual(items[0].pdfURL, "http://arxiv.org/pdf/2401.12345v1")
    }

    // MARK: - Saved Boolean Search, Field-Loss Warning, Workspace Transfer & Real PDF Vault

    func testSavedSearchBooleanAndOrEvaluation() {
        let p1 = Publication(title: "Graph Neural Networks", creators: [Creator(firstName: "Jane", lastName: "Doe")], year: 2023, venue: "ICML", tags: ["gnn"])
        let p2 = Publication(title: "Classical Mechanics", creators: [Creator(firstName: "Isaac", lastName: "Newton")], year: 1998, venue: "Physics", tags: ["physics"])

        let recentGNN = SavedSearch(
            name: "Recent GNN",
            matchAll: true,
            conditions: [
                SearchCondition(field: .year, op: .greaterThanOrEqual, value: "2020"),
                SearchCondition(field: .tag, op: .contains, value: "gnn"),
                SearchCondition(field: .hasPDF, op: .equals, value: "true")
            ]
        )
        XCTAssertTrue(recentGNN.matches(publication: p1, hasPDF: true, fullTextBlob: ""))
        XCTAssertFalse(recentGNN.matches(publication: p1, hasPDF: false, fullTextBlob: ""))
        XCTAssertFalse(recentGNN.matches(publication: p2, hasPDF: true, fullTextBlob: ""))

        let anyMatch = SavedSearch(
            name: "Either",
            matchAll: false,
            conditions: [
                SearchCondition(field: .venue, op: .contains, value: "icml"),
                SearchCondition(field: .fullText, op: .contains, value: "lagrangian")
            ]
        )
        XCTAssertTrue(anyMatch.matches(publication: p1, hasPDF: false, fullTextBlob: ""))
        XCTAssertTrue(anyMatch.matches(publication: p2, hasPDF: false, fullTextBlob: "Euler-Lagrangian dynamics"))
    }

    func testPublicationFieldLossWarningAndWorkspaceTransferExcludesSecrets() throws {
        let article = Publication(
            type: .journalArticle,
            title: "Example",
            venue: "Nature",
            volume: "600",
            issue: "4",
            doi: "10.1038/example",
            issn: "0028-0836"
        )
        let lost = article.fieldsLostOnTypeChange(to: .webpage)
        XCTAssertTrue(lost.contains("volume"))
        XCTAssertTrue(lost.contains("issue"))
        XCTAssertTrue(lost.contains("issn"))

        let preset = WorkspacePreset(name: "Reviewer", extraConfig: ["futurePane": "enabled"])
        let pkg = WorkspaceTransferPackage(presets: [preset])
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        let data = try encoder.encode(pkg)
        let text = String(data: data, encoding: .utf8) ?? ""
        XCTAssertFalse(text.contains("apiKey"))
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        let roundTrip = try decoder.decode(WorkspaceTransferPackage.self, from: data)
        XCTAssertEqual(roundTrip.presets[0].extraConfig["futurePane"], "enabled")
    }

    func testManagedVaultStoresRealPDFAndExtractsDOIAndPages() throws {
        let dir = try makeTempDir()
        let vault = try ManagedFileVault(vaultDirectory: dir.appendingPathComponent("Vault", isDirectory: true))
        let pdfData = makeSyntheticPDF(text: "Synthetic Research Paper\nDOI: 10.1038/s41586-021-03819-2\nSparse protein folding benchmark.")
        let pubID = UUID()
        let (attachment, inspection) = try vault.storePDF(data: pdfData, suggestedFilename: "protein.pdf", publicationID: pubID)
        XCTAssertEqual(attachment.kind, .managedPDF)
        XCTAssertEqual(inspection.pageCount, 1)
        XCTAssertEqual(inspection.extractedDOI, "10.1038/s41586-021-03819-2")
        XCTAssertNotNil(vault.resolveURL(for: attachment))
    }

    func testScientificIntelligenceArtifactsEvidenceMatrixBriefAndRetractionScan() {
        let blob = """
        Code is available at https://github.com/aulenor/protein-bench and weights on
        https://huggingface.co/aulenor/fold-7b. Data archived at https://zenodo.org/records/1234567
        and registered under clinical trial NCT04280705.
        """
        let artifacts = ArtifactExtractor.extract(from: blob)
        XCTAssertEqual(artifacts.count, 4)
        XCTAssertTrue(artifacts.contains(where: { $0.kind == .githubRepo }))
        XCTAssertTrue(artifacts.contains(where: { $0.kind == .huggingFace }))
        XCTAssertTrue(artifacts.contains(where: { $0.kind == .zenodoDataset }))
        XCTAssertTrue(artifacts.contains(where: { $0.kind == .clinicalTrial && $0.label == "NCT04280705" }))

        let retractedPaper = Publication(
            title: "Retracted Benchmark Study",
            creators: [Creator(firstName: "Alex", lastName: "Smith")],
            year: 2022,
            venue: "Journal of Tests",
            citekey: "smith2022retracted",
            integrityStatus: .retracted,
            integrityNote: "Data fabrication notice",
            artifacts: artifacts,
            evidence: EvidenceMatrixRow(
                researchQuestion: "Does X beat Y?",
                method: "Controlled trial",
                datasetOrCohort: "n=200",
                keyResult: "Invalidated",
                limitations: "Retracted"
            )
        )

        let scan = ManuscriptScanner.scan(manuscript: "Prior work [@smith2022retracted] claimed gains.", library: [retractedPaper], style: .apa7)
        XCTAssertEqual(scan.integrityWarnings.count, 1)
        XCTAssertTrue(scan.integrityWarnings[0].contains("RETRACTED"))

        let latex = EvidenceMatrixExporter.toLaTeX(publications: [retractedPaper])
        XCTAssertTrue(latex.contains("\\begin{tabular}"))
        XCTAssertTrue(latex.contains("\\cite{smith2022retracted}"))

        let md = EvidenceMatrixExporter.toMarkdown(publications: [retractedPaper])
        XCTAssertTrue(md.contains("Controlled trial"))

        let csv = EvidenceMatrixExporter.toCSV(publications: [retractedPaper])
        XCTAssertTrue(csv.contains("\"smith2022retracted\""))

        let brief = JournalClubBriefExporter.exportMarkdown(
            title: "Weekly Lab Journal Club",
            publications: [retractedPaper],
            notesByPub: [:],
            annotationsByPub: [:],
            style: .nature
        )
        XCTAssertTrue(brief.contains("Integrity Notice"))
        XCTAssertTrue(brief.contains("Formatted References (Nature)"))
        XCTAssertEqual(CiteCommandFormat.latexCite.format(publications: [retractedPaper]), "\\cite{smith2022retracted}")
        XCTAssertEqual(CiteCommandFormat.typst.format(publications: [retractedPaper]), "@smith2022retracted")
        XCTAssertEqual(ReadingTimeEstimator.remainingMinutes(totalMinutes: 20, currentPage: 11, totalPages: 20), 10)
    }

    // MARK: - PRISMA 2020 + Exact Cohen's Kappa, ELN SHA-256 Witness, Biostatistics, Rebuttal & Git Pack

    func testPrismaScreeningFlowAndCohensKappa() {
        let ids = (0..<10).map { _ in UUID() }
        var records: [ScreeningRecord] = []
        // 8 agreements (5 include/include, 3 exclude/exclude), 2 disagreements (1 inc/exc, 1 exc/inc)
        // po = 0.80, pAInc = 0.6, pBInc = 0.6 -> pe = 0.36 + 0.16 = 0.52 -> kappa = (0.80 - 0.52) / 0.48 = 0.583333...
        let pairs: [(ScreeningDecision, ScreeningDecision)] = [
            (.include, .include), (.include, .include), (.include, .include), (.include, .include), (.include, .include),
            (.exclude, .exclude), (.exclude, .exclude), (.exclude, .exclude),
            (.include, .exclude), (.exclude, .include)
        ]
        for (idx, pair) in pairs.enumerated() {
            let finalDec: ScreeningDecision = pair.0 == pair.1 ? pair.0 : .undecided
            let stage: ScreeningStage = finalDec == .include ? .included : (finalDec == .exclude ? .excluded : .titleAbstract)
            records.append(ScreeningRecord(
                publicationID: ids[idx],
                stage: stage,
                finalDecision: finalDec,
                finalExclusionReason: finalDec == .exclude ? .wrongStudyDesign : nil,
                votes: [
                    ReviewerVote(reviewerName: "Dr. Ada", decision: pair.0),
                    ReviewerVote(reviewerName: "Dr. Lin", decision: pair.1)
                ]
            ))
        }

        let kappa = PrismaEngine.cohensKappa(records: records, reviewerA: "Dr. Ada", reviewerB: "Dr. Lin")
        XCTAssertNotNil(kappa)
        XCTAssertEqual(kappa!.pairedItems, 10)
        XCTAssertEqual(kappa!.observedAgreement, 0.80, accuracy: 1e-6)
        XCTAssertEqual(kappa!.cohensKappa, 0.5833333, accuracy: 1e-4)

        let flow = PrismaEngine.computeFlowCounts(totalPublications: 12, duplicateGroupExcess: 2, records: records)
        XCTAssertEqual(flow.screened, 10)
        XCTAssertEqual(flow.included, 5)
        XCTAssertEqual(flow.conflictCount, 2)
        XCTAssertTrue(PrismaEngine.exportPRISMASVG(counts: flow).contains("n = 5"))
    }

    func testLabNotebookSHA256WitnessDetectsTampering() {
        var entry = LabNotebookEntry(
            title: "CRISPR Off-Target Assay #12",
            projectCode: "BIO-012",
            authorName: "Dr. Curie",
            hypothesis: "Guide RNA v3 reduces off-target cleavage >50%.",
            hypothesisStatus: .supported,
            protocolSteps: "1. Transfect HEK293T. 2. Run GUIDE-seq.",
            observations: "Off-target count dropped from 18 to 3."
        )
        XCTAssertFalse(entry.isWitnessed)
        entry.sealWitness()
        XCTAssertTrue(entry.isWitnessed)
        XCTAssertTrue(entry.verifyWitnessIntegrity())

        entry.observations = "Tampered post-hoc observation."
        XCTAssertFalse(entry.verifyWitnessIntegrity(), "Modifying witnessed ELN entry must invalidate SHA-256 seal")
    }

    func testBiostatisticsWelchTTestFDRPowerAndDerSimonianLairdMetaAnalysis() {
        let welch = StatsWorkbench.welchTTest(
            groupA: [12.1, 13.4, 11.8, 12.9, 13.1, 12.5],
            groupB: [9.4, 10.1, 9.8, 10.5, 9.2, 10.0]
        )
        XCTAssertNotNil(welch)
        XCTAssertGreaterThan(welch!.welchT, 8.0)
        XCTAssertLessThan(welch!.twoTailedPValue, 0.0001)
        XCTAssertGreaterThan(welch!.hedgesG, 3.0)
        XCTAssertLessThan(welch!.hedgesG, welch!.cohensD)

        let adj = StatsWorkbench.adjustPValues([
            ("Gene A", 0.001),
            ("Gene B", 0.02),
            ("Gene C", 0.04),
            ("Gene D", 0.50)
        ])
        XCTAssertEqual(adj[0].bonferroniP, 0.004, accuracy: 1e-6)
        XCTAssertEqual(adj[0].bhFDRQ, 0.004, accuracy: 1e-6)
        XCTAssertEqual(adj[1].bhFDRQ, 0.04, accuracy: 1e-6)
        XCTAssertEqual(adj[2].bhFDRQ, 0.053333, accuracy: 1e-4)

        let power = StatsWorkbench.requiredSampleSizeTwoSample(effectSizeD: 0.5, alpha: 0.05, power: 0.80)
        XCTAssertNotNil(power)
        XCTAssertEqual(power!.requiredPerGroup, 63)

        let meta = StatsWorkbench.randomEffectsMetaAnalysis([
            MetaStudyInput(studyLabel: "Trial A (2021)", effectSize: 0.45, standardError: 0.12),
            MetaStudyInput(studyLabel: "Trial B (2022)", effectSize: 0.62, standardError: 0.15),
            MetaStudyInput(studyLabel: "Trial C (2024)", effectSize: 0.30, standardError: 0.10),
        ])
        XCTAssertNotNil(meta)
        XCTAssertGreaterThan(meta!.randomEffect, 0.35)
        XCTAssertLessThan(meta!.randomEffect, 0.55)
        XCTAssertLessThan(meta!.twoTailedPValue, 0.01)
        XCTAssertEqual(StatsWorkbench.dilutionStockVolume(stockConc: 10.0, targetConc: 0.5, targetVolume: 100.0) ?? 0, 5.0, accuracy: 1e-6)
        XCTAssertEqual(StatsWorkbench.molarityMassGrams(molarityM: 0.5, volumeLiters: 0.25, molecularWeightGPerMol: 58.44) ?? 0, 7.305, accuracy: 1e-6)
    }

    func testRebuttalExporterAndGitResearchPackRoundTrip() throws {
        let dir = try makeTempDir()
        let pub = Publication(title: "Sparse Protein Attention", creators: [Creator(firstName: "A.", lastName: "Turing")], year: 2025, citekey: "turing2025sparse")
        var lab = LabNotebookEntry(title: "Ablation Run 1", projectCode: "ML-001", authorName: "A. Turing")
        lab.sealWitness()
        let rebuttal = RebuttalProject(
            manuscriptTitle: "Sparse Protein Attention",
            targetJournal: "Nature Methods",
            comments: [
                ReviewerCommentItem(
                    reviewerLabel: "Reviewer 1",
                    commentCode: "R1.1",
                    severity: .statistical,
                    status: .resolved,
                    reviewerComment: "Please report Benjamini-Hochberg FDR q-values.",
                    authorResponse: "We added BH-FDR correction in Table 2.",
                    manuscriptChange: "Added q-value column on page 7.",
                    evidenceCitekeys: ["turing2025sparse"]
                )
            ]
        )
        XCTAssertTrue(RebuttalExporter.toLaTeX(rebuttal).contains("\\cite{turing2025sparse}"))
        XCTAssertTrue(RebuttalExporter.toMarkdown(rebuttal).contains("Table 2"))

        let collab = CollaborationService()
        let summary = try collab.exportGitResearchPack(
            to: dir,
            projectName: "lab-study",
            publications: [pub],
            screeningRecords: [ScreeningRecord(publicationID: pub.id, stage: .included, finalDecision: .include)],
            labEntries: [lab],
            rebuttals: [rebuttal]
        )
        XCTAssertEqual(summary.publicationCount, 1)
        XCTAssertEqual(summary.labEntryCount, 1)

        let imported = try collab.importGitResearchPack(from: URL(fileURLWithPath: summary.directoryPath))
        XCTAssertEqual(imported.publications.count, 1)
        XCTAssertEqual(imported.screeningRecords.count, 1)
        XCTAssertEqual(imported.labEntries.count, 1)
        XCTAssertTrue(imported.labEntries[0].verifyWitnessIntegrity())
        XCTAssertEqual(imported.rebuttals.count, 1)
    }

    private func makeSyntheticPDF(text: String) -> Data {
        let escaped = text
            .replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "(", with: "\\(")
            .replacingOccurrences(of: ")", with: "\\)")
            .replacingOccurrences(of: "\n", with: ") Tj T* (")
        let stream = "BT /F1 12 Tf 50 720 Td 16 TL (\(escaped)) Tj ET"
        let objects: [String] = [
            "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
            "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
            "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj\n",
            "4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
            "5 0 obj << /Length \(stream.utf8.count) >> stream\n\(stream)\nendstream endobj\n"
        ]
        var pdf = "%PDF-1.4\n"
        var offsets: [Int] = []
        for obj in objects {
            offsets.append(pdf.utf8.count)
            pdf += obj
        }
        let xrefPos = pdf.utf8.count
        pdf += "xref\n0 \(objects.count + 1)\n0000000000 65535 f \n"
        for off in offsets {
            pdf += String(format: "%010d 00000 n \n", off)
        }
        pdf += "trailer << /Size \(objects.count + 1) /Root 1 0 R >>\nstartxref\n\(xrefPos)\n%%EOF\n"
        return Data(pdf.utf8)
    }

    // MARK: - v2.0 500+ Scientific Capabilities Engine Tests

    func testChemistryPeriodicTableFormulaParserAndBenchCalculators() throws {
        XCTAssertEqual(ChemistryEngine.elements.count, 118)
        XCTAssertEqual(ChemistryEngine.lookupElement("Au")?.atomicNumber, 79)
        XCTAssertEqual(ChemistryEngine.lookupElement("118")?.symbol, "Og")

        // Glucose C6H12O6 ≈ 180.156 g/mol
        let glucose = try XCTUnwrap(ChemistryEngine.analyzeFormula("C6H12O6"))
        XCTAssertEqual(glucose.molarMassGPerMol, 180.156, accuracy: 0.05)
        XCTAssertEqual(glucose.atomCounts["C"], 6)

        // Hydrate + parentheses: CuSO4·5H2O ≈ 249.68 g/mol, Ca(OH)2 ≈ 74.093 g/mol
        let hydrate = try XCTUnwrap(ChemistryEngine.analyzeFormula("CuSO4·5H2O"))
        XCTAssertEqual(hydrate.molarMassGPerMol, 249.68, accuracy: 0.1)
        let caoh2 = try XCTUnwrap(ChemistryEngine.analyzeFormula("Ca(OH)2"))
        XCTAssertEqual(caoh2.molarMassGPerMol, 74.093, accuracy: 0.05)

        let ph = try XCTUnwrap(ChemistryEngine.hendersonHasselbalchPH(pKa: 7.21, baseConcentration: 0.1, acidConcentration: 0.1))
        XCTAssertEqual(ph, 7.21, accuracy: 1e-6)
        XCTAssertEqual(ChemistryEngine.rpmToRCF(rpm: 10_000, radiusCm: 10.0), 11_180.0, accuracy: 1.0)
        XCTAssertEqual(try XCTUnwrap(ChemistryEngine.radioactiveDecay(initialAmount: 100, halfLife: 5, elapsedTime: 10)), 25.0, accuracy: 1e-6)
    }

    func testPhysicsCODATAUnitsAndInlineConversions() throws {
        XCTAssertGreaterThanOrEqual(PhysicsAndUnitsEngine.codata2022Constants.count, 45)
        XCTAssertGreaterThanOrEqual(PhysicsAndUnitsEngine.allUnits.count, 100)

        let temp = try XCTUnwrap(PhysicsAndUnitsEngine.evaluateInlineConversion("37 C to K"))
        XCTAssertEqual(temp.result, 310.15, accuracy: 1e-6)

        let photon = try XCTUnwrap(PhysicsAndUnitsEngine.evaluateInlineConversion("532 nm to eV"))
        XCTAssertEqual(photon.result, 2.33053, accuracy: 0.001)

        let gamma = try XCTUnwrap(PhysicsAndUnitsEngine.lorentzFactor(betaFractionOfC: 0.8))
        XCTAssertEqual(gamma, 1.6666667, accuracy: 1e-4)
        XCTAssertEqual(try XCTUnwrap(PhysicsAndUnitsEngine.wienPeakWavelengthNm(temperatureK: 5778.0)), 501.5, accuracy: 1.0)
    }

    func testBioinformaticsGenomicsProteinAndNeedlemanWunsch() throws {
        XCTAssertEqual(BioinformaticsEngine.standardCodonTable.count, 64)
        XCTAssertEqual(BioinformaticsEngine.aminoAcids.count, 20)

        let dna = try XCTUnwrap(BioinformaticsEngine.analyzeDNA(">seq1\nATGGCCATTGTAATGGGCCGCTGAAAGGGTGCCCGATAG"))
        XCTAssertEqual(dna.length, 39)
        XCTAssertTrue(dna.translationFrame1.hasPrefix("MAIVMGR*"))
        XCTAssertEqual(BioinformaticsEngine.reverseComplement("ATGC"), "GCAT")

        let prot = try XCTUnwrap(BioinformaticsEngine.analyzeProtein("MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQAPILSRVGDGTQDNLSGAEKAVQVKVKALPDAQFEVVHSLAKWKRQQIAAALEHHHHHH"))
        XCTAssertGreaterThan(prot.molecularWeightDa, 9000)
        XCTAssertGreaterThan(prot.isoelectricPoint, 6.0)
        XCTAssertGreaterThan(prot.extinctionCoeffReduced, 5000)

        let aln = try XCTUnwrap(BioinformaticsEngine.needlemanWunsch(seqA: "GATTACA", seqB: "GCATGCU"))
        XCTAssertEqual(aln.alignedA.count, aln.alignedB.count)
        XCTAssertGreaterThan(aln.identityPercent, 40.0)

        let qpcr = BioinformaticsEngine.qpcrFoldChange(targetCtTreated: 20, referenceCtTreated: 18, targetCtControl: 22, referenceCtControl: 18)
        XCTAssertEqual(qpcr.foldChange, 4.0, accuracy: 1e-6)
    }

    func testAdvancedBiostatisticsAnovaFisherEpidemiologyAndBayes() throws {
        let anova = try XCTUnwrap(AdvancedBiostatisticsEngine.oneWayANOVA([
            [10.0, 11.0, 12.0, 10.5],
            [15.0, 16.0, 15.5, 16.5],
            [20.0, 21.0, 19.5, 20.5]
        ]))
        XCTAssertGreaterThan(anova.fStatistic, 100.0)
        XCTAssertLessThan(anova.pValue, 0.0001)
        XCTAssertGreaterThan(anova.etaSquared, 0.90)

        let corr = try XCTUnwrap(AdvancedBiostatisticsEngine.correlationAndRegression(x: [1, 2, 3, 4, 5], y: [2, 4, 6, 8, 10]))
        XCTAssertEqual(corr.pearsonR, 1.0, accuracy: 1e-6)
        XCTAssertEqual(corr.slope, 2.0, accuracy: 1e-6)

        // Classic Fisher's Tea Tasting table: [[3,1],[1,3]] -> two-tailed p = 0.485714...
        let diag = try XCTUnwrap(AdvancedBiostatisticsEngine.analyze2x2(tp: 3, fp: 1, fn: 1, tn: 3))
        XCTAssertEqual(diag.fisherExactTwoTailedP, 0.485714, accuracy: 0.001)
        XCTAssertEqual(diag.sensitivity, 0.75, accuracy: 1e-6)

        let post = try XCTUnwrap(AdvancedBiostatisticsEngine.bayesPostTestProbability(prevalence: 0.01, sensitivity: 0.99, specificity: 0.95, testPositive: true))
        XCTAssertEqual(post, 0.16667, accuracy: 0.002)

        let events = try XCTUnwrap(AdvancedBiostatisticsEngine.schoenfeldRequiredEvents(hazardRatio: 0.70, alpha: 0.05, power: 0.80))
        XCTAssertGreaterThan(events, 200)
    }

    func testMLInformationTheoryVRAMAndIntegrityGRIMCatalog() throws {
        let info = try XCTUnwrap(MLAndInfoTheoryEngine.analyzeDistributions(p: [0.5, 0.5], q: [0.25, 0.75]))
        XCTAssertEqual(info.entropyPBits, 1.0, accuracy: 1e-6)
        XCTAssertGreaterThan(info.klDivergenceBits, 0.2)

        let vram = try XCTUnwrap(MLAndInfoTheoryEngine.estimateTransformerVRAM(parametersBillions: 14.0, bytesPerWeight: 2.0, contextLength: 8192))
        XCTAssertGreaterThan(vram.weightsGB, 25.0)
        XCTAssertGreaterThan(vram.fullAdamWTrainingGB, 200.0)

        // Classic GRIM fail: mean = 3.45 with n = 18 (18 * 3.45 = 62.1 -> 62/18 = 3.444, 63/18 = 3.500; 3.45 is impossible!)
        let grimFail = try XCTUnwrap(ResearchIntegrityEngine.grimTest(reportedMean: 3.45, sampleSize: 18, decimalPlaces: 2))
        XCTAssertFalse(grimFail.isPossible)
        let grimPass = try XCTUnwrap(ResearchIntegrityEngine.grimTest(reportedMean: 3.44, sampleSize: 18, decimalPlaces: 2))
        XCTAssertTrue(grimPass.isPossible)

        let cff = ResearchIntegrityEngine.generateCitationCFF(
            title: "Scientifica",
            version: "2.0.0",
            authors: [(given: "Albert", family: "Researcher", orcid: "0000-0002-1825-0097")],
            repositoryURL: "https://github.com/alikatgh/scientifica"
        )
        XCTAssertTrue(cff.contains("cff-version: 1.2.0"))
        XCTAssertGreaterThanOrEqual(OmniCommandCatalog.totalIndexedCapabilitiesCount, 500)
        XCTAssertFalse(OmniCommandCatalog.search(query: "MW H2SO4").isEmpty)
        XCTAssertFalse(OmniCommandCatalog.search(query: "grim 3.45 18").isEmpty)
        XCTAssertFalse(OmniCommandCatalog.search(query: "37 C to K").isEmpty)
    }

    // MARK: - Native Apple PDF Pro Suite (v3.2.0 Parity)

    func testPDFProGeometryTableExtractorAndRevisionDiff() {
        let pt = PDFNormPoint(x: 0.22, y: 0.68)
        for rot in [0, 90, 180, 270] {
            let screen = PDFGeometry.canonicalToScreen(pt, viewRotation: rot)
            let back = PDFGeometry.screenToCanonical(screen, viewRotation: rot)
            XCTAssertEqual(back.x, pt.x, accuracy: 1e-6)
            XCTAssertEqual(back.y, pt.y, accuracy: 1e-6)
        }
        XCTAssertEqual(PDFGeometry.parsePageRange("1-3, 5, 8-7", maxPages: 10), [1, 2, 3, 5, 7, 8])
        let dist = PDFGeometry.computeCalibratedDistance(
            start: PDFNormPoint(x: 0.1, y: 0.5),
            end: PDFNormPoint(x: 0.1 + 72.0 / 612.0, y: 0.5),
            pageWidthPt: 612,
            pageHeightPt: 792,
            unitsPerPt: 100.0 / 72.0
        )
        XCTAssertEqual(dist, 100.0, accuracy: 1e-3)

        let boxes = [
            PDFTableGlyphBox(text: "Model", x: 0.1, y: 0.2, w: 0.08, h: 0.015),
            PDFTableGlyphBox(text: "F1", x: 0.35, y: 0.2, w: 0.04, h: 0.015),
            PDFTableGlyphBox(text: "A & B", x: 0.1, y: 0.25, w: 0.08, h: 0.015),
            PDFTableGlyphBox(text: "93.1%", x: 0.35, y: 0.25, w: 0.06, h: 0.015)
        ]
        let tbl = PDFTableExtractor.extract(boxes: boxes, region: NormalizedRect(x: 0, y: 0.1, width: 0.8, height: 0.3))
        XCTAssertEqual(tbl.rows.count, 2)
        XCTAssertTrue(tbl.latex.contains("A \\& B"))
        XCTAssertTrue(tbl.latex.contains("93.1\\%"))

        let diff = PDFDiffEngine.diffPageText(v1: "Cohort n = 48 p = 0.042", v2: "Cohort n = 64 p = 0.008", page: 1)
        XCTAssertGreaterThan(diff.insertions, 0)
        XCTAssertGreaterThan(diff.deletions, 0)
        XCTAssertFalse(diff.changedNumbers.isEmpty)
    }

    func testPDFProBinaryWatermarkBatesCropRedactionSanitizeOrganizeMergeAndSnip() throws {
        let base = try PDFProEngine.createMinimalPDF(
            title: "Confidential Study",
            author: "Dr. Jane Doe",
            pageTexts: ["Page 1 secret finding n = 48", "Page 2 methods"]
        )
        let meta = try PDFProEngine.readMetadata(data: base)
        XCTAssertEqual(meta.author, "Dr. Jane Doe")

        let sanitized = try PDFProEngine.updateMetadata(data: base, fields: meta, sanitizeForDoubleBlind: true)
        let cleanMeta = try PDFProEngine.readMetadata(data: sanitized)
        XCTAssertTrue(cleanMeta.author.isEmpty)
        XCTAssertTrue(cleanMeta.title.isEmpty)

        let wm = try PDFProEngine.applyWatermark(data: sanitized, options: PDFWatermarkOptions(text: "CONFIDENTIAL", tiled: true))
        XCTAssertEqual(PDFDocument(data: wm)?.pageCount, 2)

        let bates = try PDFProEngine.applyHeaderFooterAndBates(data: wm, options: PDFHeaderFooterBatesOptions(batesPrefix: "IRB-", batesStart: 1))
        XCTAssertEqual(PDFDocument(data: bates)?.pageCount, 2)

        let cropped = try PDFProEngine.cropMargins(data: bates, margins: PDFCropMarginsPct(top: 10, right: 10, bottom: 10, left: 10, pageRange: "1"))
        let croppedDoc = try XCTUnwrap(PDFDocument(data: cropped))
        XCTAssertEqual(croppedDoc.page(at: 0)?.bounds(for: .cropBox).width ?? 0, 612 * 0.8, accuracy: 2.0)

        let ann = PDFAnnotationRecord(
            attachmentID: UUID(),
            publicationID: UUID(),
            pageIndex: 0,
            kind: .stamp,
            color: .coral,
            rects: [NormalizedRect(x: 0.1, y: 0.1, width: 0.3, height: 0.08)],
            quotedText: "PEER REVIEW"
        )
        let burned = try PDFProEngine.exportAnnotatedPDF(data: cropped, annotations: [ann])
        XCTAssertGreaterThan(PDFDocument(data: burned)?.page(at: 0)?.annotations.count ?? 0, 0)

        let xfdf = PDFProEngine.exportAnnotationsXFDF(annotations: [ann], fileName: "study.pdf")
        XCTAssertTrue(xfdf.contains("<xfdf xmlns=\"http://ns.adobe.com/xfdf/\""))
        let reimported = PDFProEngine.importAnnotationsXFDF(xml: xfdf, attachmentID: ann.attachmentID, publicationID: ann.publicationID)
        XCTAssertEqual(reimported.count, 1)
        XCTAssertEqual(reimported[0].kind, .stamp)
        XCTAssertEqual(reimported[0].quotedText, "PEER REVIEW")

        let refMd = PDFProEngine.exportRefereeSummaryMarkdown(title: "Study", citekey: "doe2026", annotations: [ann])
        XCTAssertTrue(refMd.contains("PEER REVIEW"))

        let tinyPng = try XCTUnwrap(Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="))
        let signed = try PDFProEngine.embedSignaturePNG(data: base, pngData: tinyPng, pageIndex: 0)
        XCTAssertEqual(PDFDocument(data: signed)?.pageCount, 2)
        XCTAssertEqual(PDFProEngine.extractAllPagesText(data: base).count, 2)

        let redacted = try PDFProEngine.applyForensicRedactions(
            data: base,
            redactionsByPage: [1: [NormalizedRect(x: 0.05, y: 0.05, width: 0.8, height: 0.15)]],
            dpi: 150,
            stripMetadata: true
        )
        let redactedDoc = try XCTUnwrap(PDFDocument(data: redacted))
        XCTAssertEqual(redactedDoc.pageCount, 2)
        // Page 1 was rasterized to flat pixels so zero underlying text survives!
        XCTAssertTrue((redactedDoc.page(at: 0)?.string ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)

        let organized = try PDFProEngine.organizePages(data: base, operations: [
            PDFPageOperation(sourcePage: 0, rotateDelta: 0),
            PDFPageOperation(sourcePage: 2, rotateDelta: 90),
            PDFPageOperation(sourcePage: 1, rotateDelta: 0)
        ])
        let orgDoc = try XCTUnwrap(PDFDocument(data: organized))
        XCTAssertEqual(orgDoc.pageCount, 3)
        XCTAssertEqual(orgDoc.page(at: 1)?.rotation, 90)

        let merged = try PDFProEngine.mergePDFs([organized, base])
        XCTAssertEqual(PDFDocument(data: merged)?.pageCount, 5)

        let snipPng = try PDFProEngine.renderHighDPISnipPNG(data: base, pageIndex: 0, normalizedRect: NormalizedRect(x: 0.1, y: 0.1, width: 0.4, height: 0.3), dpi: 150)
        // Verify valid PNG magic header (\x89PNG)
        XCTAssertEqual(Array(snipPng.prefix(4)), [0x89, 0x50, 0x4E, 0x47])

        // Verify Acrobat Pro Bulk Search & Redact + Split Pages + Table Extraction
        let matchRects = PDFProEngine.findMatchRedactionRects(data: base, terms: ["secret"])
        XCTAssertFalse(matchRects.isEmpty)
        let bulkRedacted = try PDFProEngine.applyForensicRedactions(data: base, redactionsByPage: matchRects, dpi: 150, stripMetadata: true)
        let bulkDoc = try XCTUnwrap(PDFDocument(data: bulkRedacted))
        XCTAssertTrue((bulkDoc.page(at: 0)?.string ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)

        let splitList = try PDFProEngine.splitPages(data: base)
        XCTAssertEqual(splitList.count, 2)
        XCTAssertEqual(PDFDocument(data: splitList[1].data)?.pageCount, 1)

        let tblPdf = try PDFProEngine.createMinimalPDF(pageTexts: ["Model  F1\nOurs  94.2%"])
        let extractedTbl = PDFProEngine.extractTableFromPage(data: tblPdf, pageIndex: 0)
        XCTAssertFalse(extractedTbl.rows.isEmpty)

        // Verify PDF /Outlines round-trip, Optimizer & Journal Preflight
        let outlined = try PDFProEngine.embedOutlines(data: base, entries: [
            PDFProEngine.PDFOutlineEntry(title: "1. Introduction", page: 1),
            PDFProEngine.PDFOutlineEntry(title: "2. Methods", page: 2)
        ])
        let readToc = PDFProEngine.readOutlines(data: outlined)
        XCTAssertEqual(readToc.count, 2)
        XCTAssertEqual(readToc[0].title, "1. Introduction")
        XCTAssertEqual(readToc[1].page, 2)

        let opt = try PDFProEngine.optimizePDF(data: outlined, stripMetadata: true)
        XCTAssertEqual(PDFDocument(data: opt.data)?.pageCount, 2)

        let preBlindFail = PDFProEngine.preflightPDF(data: base, profile: "blind")
        XCTAssertFalse(preBlindFail.passed) // has Dr. Jane Doe author metadata
        let preBlindPass = PDFProEngine.preflightPDF(data: sanitized, profile: "blind")
        XCTAssertTrue(preBlindPass.passed)

        // Verify v4.1 ligature/de-hyphenation normalizer, camera-ready report PDF & Auto-TOC
        XCTAssertEqual(PDFProEngine.normalizePDFText("ef\u{FB01}cient algo-\nrithm \u{FB02}ow"), "efficient algorithm flow")
        let reportPDF = try PDFProEngine.renderFormattedReportPDF(
            title: "EXP-042: Catalytic Assay",
            subtitle: "Witnessed Electronic Lab Notebook",
            footer: "SHA-256 Witness: 9f86d081884c7d65",
            sections: [
                ("Abstract", "We evaluate a clean-room catalytic protocol."),
                ("1. Introduction", "Background context and hypothesis."),
                ("2. Methods", "Buffers at pH 7.4 and 37 C."),
                ("References", "[1] Doe et al., 2026.")
            ]
        )
        let (autoTocPDF, detected) = try PDFProEngine.autoBuildOutlines(data: reportPDF)
        XCTAssertTrue(detected.contains(where: { $0.title == "Abstract" }))
        XCTAssertTrue(detected.contains(where: { $0.title == "1. Introduction" }))
        XCTAssertEqual(PDFProEngine.readOutlines(data: autoTocPDF).count, detected.count)

        // Verify v4.1 ROC-AUC & Kaplan-Meier Survival + Log-Rank
        let roc = try XCTUnwrap(AdvancedBiostatisticsEngine.computeROCAUC(scoresAndLabels: [
            (0.95, true), (0.88, true), (0.72, true), (0.61, false),
            (0.55, true), (0.42, false), (0.30, false), (0.12, false)
        ]))
        XCTAssertEqual(roc.auc, 0.9375, accuracy: 1e-6)
        XCTAssertGreaterThanOrEqual(roc.optimalYoudenJ, 0.74)

        let km = try XCTUnwrap(AdvancedBiostatisticsEngine.kaplanMeierLogRank([
            .init(time: 2, event: true, group: 0), .init(time: 3, event: true, group: 0),
            .init(time: 5, event: true, group: 0), .init(time: 6, event: false, group: 0),
            .init(time: 7, event: true, group: 0),
            .init(time: 12, event: true, group: 1), .init(time: 15, event: false, group: 1),
            .init(time: 18, event: true, group: 1), .init(time: 22, event: false, group: 1),
            .init(time: 25, event: true, group: 1)
        ]))
        XCTAssertEqual(km.groupA.medianSurvival, 5.0)
        XCTAssertLessThan(try XCTUnwrap(km.logRankP), 0.025)
    }

    func testEggerBiasTieCorrectedMannWhitneyRegressionCIAndAnovaTukey() throws {
        let studies = [
            MetaStudyInput(studyLabel: "S1", effectSize: 0.42, standardError: 0.14),
            MetaStudyInput(studyLabel: "S2", effectSize: 0.58, standardError: 0.18),
            MetaStudyInput(studyLabel: "S3", effectSize: 0.25, standardError: 0.12),
            MetaStudyInput(studyLabel: "S4", effectSize: 0.61, standardError: 0.16)
        ]
        let egger = try XCTUnwrap(AdvancedBiostatisticsEngine.eggerBiasTest(studies))
        XCTAssertEqual(egger.df, 2.0, accuracy: 1e-9)
        XCTAssertGreaterThan(egger.se, 0)

        let mw = try XCTUnwrap(AdvancedBiostatisticsEngine.mannWhitneyU(groupA: [12, 14, 14, 18, 21], groupB: [7, 9, 10, 14, 11]))
        XCTAssertLessThanOrEqual(mw.uStatistic, 3.0)
        XCTAssertLessThan(mw.twoTailedPValue, 0.05)
        XCTAssertLessThan(mw.tieCorrection, 1.0)
        XCTAssertGreaterThan(mw.rankBiserialR, 0.7)

        let reg = try XCTUnwrap(AdvancedBiostatisticsEngine.correlationAndRegression(
            x: [1, 2, 3, 4, 5, 6],
            y: [2.1, 3.9, 6.2, 8.1, 9.8, 12.2]
        ))
        XCTAssertGreaterThan(reg.pearsonR, 0.998)
        XCTAssertEqual(reg.slope, 2.0, accuracy: 0.08)
        XCTAssertLessThan(reg.slopeCI95Low, reg.slope)
        XCTAssertGreaterThan(reg.slopeCI95High, reg.slope)
        XCTAssertEqual(reg.spearmanRho, 1.0, accuracy: 1e-9)

        let anova = try XCTUnwrap(AdvancedBiostatisticsEngine.oneWayANOVATukey([
            ("Control", [10.0, 10.5, 9.8, 10.2]),
            ("LowDose", [12.1, 12.5, 11.9, 12.3]),
            ("HighDose", [16.2, 15.8, 16.5, 16.0])
        ]))
        XCTAssertGreaterThan(anova.fStatistic, 200.0)
        XCTAssertLessThan(anova.pValue, 1e-6)
        XCTAssertEqual(anova.pairwise.count, 3)
        XCTAssertTrue(anova.pairwise.allSatisfy { $0.holmP < 0.001 })
    }

    func testPdfReferenceExtractionBibTeXAndDocumentStats() throws {
        let paperPDF = try PDFProEngine.renderFormattedReportPDF(
            title: "Clean-Room Evaluation",
            subtitle: "Methods Paper",
            footer: "Scientifica",
            sections: [
                ("Abstract", "Figure 1 shows latency. Table 1 summarizes F1 scores."),
                ("1. Introduction", "See [1] and [2] for prior transformers."),
                ("References", "[1] Vaswani, A. et al. (2017). Attention Is All You Need. NeurIPS. doi:10.48550/arXiv.1706.03762 arXiv:1706.03762\n[2] Jumper, J. et al. (2021). Highly accurate protein structure prediction with AlphaFold. Nature. 10.1038/s41586-021-03819-2")
            ]
        )
        let refs = PDFProEngine.extractReferences(data: paperPDF)
        XCTAssertEqual(refs.count, 2)
        XCTAssertEqual(refs[0].year, 2017)
        XCTAssertEqual(refs[0].arxiv, "1706.03762")
        XCTAssertEqual(refs[1].doi, "10.1038/s41586-021-03819-2")
        let bib = PDFProEngine.exportReferencesBibTeX(refs)
        XCTAssertTrue(bib.contains("@misc{vaswani2017_1"))
        XCTAssertTrue(bib.contains("10.1038/s41586-021-03819-2"))

        let stats = PDFProEngine.computeDocumentStats(data: paperPDF)
        XCTAssertEqual(stats.referenceCount, 2)
        XCTAssertGreaterThanOrEqual(stats.wordCount, 20)
        XCTAssertGreaterThanOrEqual(stats.headingCount, 3)
        XCTAssertGreaterThanOrEqual(stats.doiCount, 2)
    }

    func testLegacyParityIdentityProvenanceAndQuotedTitles() {
        XCTAssertEqual(
            LegacyParityEngine.verifyPDFIdentity(
                firstPagesText: "Nature 2021 doi: 10.1038/s41586-021-03819-2 Highly accurate protein structure prediction with AlphaFold",
                expectedDOI: "10.1038/s41586-021-03819-2",
                expectedTitle: "Highly accurate protein structure prediction with AlphaFold"
            ),
            .matched
        )
        XCTAssertEqual(
            LegacyParityEngine.verifyPDFIdentity(
                firstPagesText: "Completely unrelated paper 10.1126/science.9999999",
                expectedDOI: "10.1038/s41586-021-03819-2",
                expectedTitle: "Highly accurate protein structure prediction with AlphaFold"
            ),
            .mismatch
        )
        XCTAssertEqual(LegacyParityEngine.scoreTitleSimilarity("Attention Is All You Need", "Attention is all you need"), 1.0, accuracy: 1e-9)

        let titles = LegacyParityEngine.extractQuotedPaperTitles(
            from: #"Compare "Attention Is All You Need" [p. 2] with “Highly Accurate Protein Structure Prediction with AlphaFold”."#
        )
        XCTAssertEqual(titles, [
            "Attention Is All You Need",
            "Highly Accurate Protein Structure Prediction with AlphaFold"
        ])

        let pub = Publication(
            title: "Attention Is All You Need",
            creators: [Creator(firstName: "Ashish", lastName: "Vaswani")],
            year: 2017,
            venue: "NeurIPS",
            doi: "10.48550/arXiv.1706.03762",
            arxivID: "1706.03762",
            citekey: "vaswani2017attention",
            tags: ["cited-by:jumper2021"]
        )
        let prov = LegacyParityEngine.buildSourceProvenance(for: pub, hasLocalPDF: true)
        XCTAssertTrue(prov.links.contains(where: { $0.label == "DOI Record" }))
        XCTAssertTrue(prov.links.contains(where: { $0.label == "arXiv PDF" }))
        let prompt = LegacyParityEngine.buildMultiSourceAIPrompt(papers: [pub], selectedPassage: "Scaled dot-product attention.")
        XCTAssertTrue(prompt.contains("[S1]"))
        XCTAssertTrue(prompt.contains("[S2]"))
    }

    func testWorkspaceSyncPairingURIAndSnapshotMergePreservesAttachmentsAndTombstones() throws {
        let uri = WorkspaceSyncService.buildPairingURI(
            vaultId: "vault_apple_test_01",
            syncSecret: "SCISYNC-0123456789ABCDEF0123456789ABCDEF",
            serverURL: "https://collab.scientifica.aulenor.com/"
        )
        XCTAssertTrue(uri.hasPrefix("scientifica://sync?"))
        let parsed = WorkspaceSyncService.parsePairingInput(uri)
        XCTAssertEqual(parsed?.vaultId, "vault_apple_test_01")
        XCTAssertEqual(parsed?.syncSecret, "SCISYNC-0123456789ABCDEF0123456789ABCDEF")
        XCTAssertEqual(parsed?.serverURL, "https://collab.scientifica.aulenor.com")

        let compact = WorkspaceSyncService.parsePairingInput("vault_apple_test_01:SCISYNC-0123456789ABCDEF0123456789ABCDEF")
        XCTAssertEqual(compact?.vaultId, "vault_apple_test_01")
        XCTAssertNil(WorkspaceSyncService.parsePairingInput("invalid-key"))

        let dir = try makeTempDir()
        let store = try SQLiteStore(databaseURL: dir.appendingPathComponent("sync.sqlite"))
        let svc = WorkspaceSyncService()

        let localPub = Publication(
            title: "Attention Is All You Need",
            creators: [Creator(firstName: "Ashish", lastName: "Vaswani")],
            year: 2017,
            venue: "NeurIPS",
            doi: "10.48550/arXiv.1706.03762",
            citekey: "vaswani2017attention",
            tags: ["local-tag"]
        )
        let doomedPub = Publication(
            title: "Paper To Remove Via Tombstone",
            creators: [Creator(firstName: "Jane", lastName: "Doe")],
            year: 2024,
            citekey: "doe2024remove"
        )
        try store.savePublication(localPub)
        try store.savePublication(doomedPub)
        let localAtt = Attachment(
            publicationID: localPub.id,
            kind: .managedPDF,
            title: "vaswani2017attention.pdf",
            filename: "vaswani2017attention.pdf",
            relativePath: "vaswani2017attention.pdf"
        )
        try store.saveAttachment(localAtt)

        let exported = try svc.exportSnapshot(from: store)
        XCTAssertEqual(exported["schemaVersion"] as? Int, 1)
        XCTAssertEqual((exported["publications"] as? [[String: Any]])?.count, 2)

        // Incoming snapshot from another OS updates tags on existing DOI, adds a new paper, and tombstones doomedPub
        let incoming: [String: Any] = [
            "schemaVersion": 1,
            "updatedAt": "2027-01-02T05:00:00Z",
            "publications": [
                [
                    "id": UUID().uuidString,
                    "citekey": "vaswani2017attention",
                    "title": "Attention Is All You Need",
                    "authors": ["Ashish Vaswani"],
                    "year": 2017,
                    "venue": "NeurIPS",
                    "doi": "10.48550/arXiv.1706.03762",
                    "tags": ["synced-from-android"],
                    "isFavorite": true,
                    "updatedAt": "2027-01-02T05:00:00Z"
                ],
                [
                    "id": UUID().uuidString,
                    "citekey": "jumper2021alphafold",
                    "title": "Highly accurate protein structure prediction with AlphaFold",
                    "authors": ["John Jumper"],
                    "year": 2021,
                    "venue": "Nature",
                    "doi": "10.1038/s41586-021-03819-2",
                    "tags": ["protein-folding"],
                    "updatedAt": "2027-01-02T05:00:00Z"
                ]
            ],
            "labEntries": [
                [
                    "id": UUID().uuidString,
                    "code": "SYNC-001",
                    "title": "Cross-Device Bench Note",
                    "author": "Linux Workstation",
                    "hypothesis": "Reproducible across 6 OSes",
                    "observations": "Verified",
                    "updatedAt": "2027-01-02T05:00:00Z"
                ]
            ],
            "deletedIds": [
                "publications": [
                    doomedPub.id.uuidString: "2027-01-02T05:00:00Z"
                ]
            ]
        ]

        let counts = try svc.applySnapshot(incoming, to: store)
        XCTAssertEqual(counts.publications, 2)
        XCTAssertEqual(counts.labEntries, 1)

        let activePubs = try store.fetchPublications(includeDeleted: false)
        XCTAssertEqual(activePubs.count, 2, "Doomed paper must be soft-deleted by tombstone and AlphaFold added")
        let mergedVaswani = try XCTUnwrap(activePubs.first(where: { $0.id == localPub.id }))
        XCTAssertTrue(mergedVaswani.tags.contains("local-tag"))
        XCTAssertTrue(mergedVaswani.tags.contains("synced-from-android"))
        XCTAssertTrue(mergedVaswani.isFavorite)
        let preservedAtts = try store.fetchAttachments(publicationID: localPub.id)
        XCTAssertEqual(preservedAtts.count, 1, "Local PDF attachment must be preserved across sync merge")
    }
}
