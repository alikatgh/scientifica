// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation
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
}
