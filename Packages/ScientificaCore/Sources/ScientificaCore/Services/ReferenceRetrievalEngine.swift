// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

public struct ReferenceRetrievalProgress: Sendable {
    public var total: Int
    public var processed: Int
    public var pdfsRetrieved: Int
    public var needsReview: Int
    public var paywalled: Int
    public var currentEntry: ReferenceEntry

    public init(
        total: Int,
        processed: Int,
        pdfsRetrieved: Int,
        needsReview: Int,
        paywalled: Int,
        currentEntry: ReferenceEntry
    ) {
        self.total = total
        self.processed = processed
        self.pdfsRetrieved = pdfsRetrieved
        self.needsReview = needsReview
        self.paywalled = paywalled
        self.currentEntry = currentEntry
    }
}

/// Scientifica's signature automatic reference PDF retrieval engine.
/// Resolves a paper's bibliography entries serially, finds legal open-access PDFs
/// (arXiv, OpenAlex OA, Unpaywall, Europe PMC), verifies PDF bytes, and organizes
/// retrieved papers into a per-paper reference collection.
public final class ReferenceRetrievalEngine: @unchecked Sendable {
    private let metadataService: ScholarlyMetadataService
    private let store: SQLiteStore
    private let vault: ManagedFileVault

    public init(metadataService: ScholarlyMetadataService, store: SQLiteStore, vault: ManagedFileVault) {
        self.metadataService = metadataService
        self.store = store
        self.vault = vault
    }

    /// Loads or extracts a paper's reference list (deposited DOI references first, PDF bibliography fallback).
    public func extractOrLoadReferences(for publication: Publication) async throws -> [ReferenceEntry] {
        let existing = try store.fetchReferences(sourcePublicationID: publication.id)
        if !existing.isEmpty { return existing }

        var entries: [ReferenceEntry] = []
        if let doi = publication.doi, !doi.isEmpty {
            if let hit = try? await metadataService.lookupDOI(doi), !hit.rawReferences.isEmpty {
                entries = hit.rawReferences.map { ref in
                    var copy = ref
                    copy.sourcePublicationID = publication.id
                    return copy
                }
            }
        }

        // Fallback: parse trailing References section from attached PDF if deposited list unavailable
        if entries.isEmpty {
            let attachments = try store.fetchAttachments(publicationID: publication.id).filter { $0.kind.isPDF }
            if let firstAtt = attachments.first,
               let url = vault.resolveURL(for: firstAtt),
               let data = try? Data(contentsOf: url),
               let inspected = ManagedFileVault.inspectPDF(data: data),
               !inspected.rawReferenceLines.isEmpty {
                entries = inspected.rawReferenceLines.enumerated().map { idx, line in
                    let doi = IdentifierNormalizer.extractFirstDOI(in: line)
                    let arxiv = IdentifierNormalizer.extractFirstArxivID(in: line)
                    let yr = line.range(of: #"\b(19|20)\d{2}\b"#, options: .regularExpression).flatMap { Int(line[$0]) }
                    return ReferenceEntry(
                        sourcePublicationID: publication.id,
                        ordinal: idx + 1,
                        rawCitation: line,
                        title: String(line.prefix(160)),
                        year: yr,
                        doi: doi,
                        arxivID: arxiv,
                        landingPageURL: doi.map { "https://doi.org/\($0)" }
                    )
                }
            }
        }

        if !entries.isEmpty {
            try store.replaceReferences(entries, for: publication.id)
        }
        return entries
    }

    /// Retrieves open-access PDFs for references serially, saving ready copies into a per-paper reference collection.
    public func retrieveReferences(
        for sourcePublication: Publication,
        entries: [ReferenceEntry],
        maxItems: Int = 40,
        onProgress: @Sendable (ReferenceRetrievalProgress) async -> Void
    ) async throws -> (collection: ResearchCollection, updatedEntries: [ReferenceEntry]) {
        let collection = try ensureReferenceCollection(for: sourcePublication)
        var updated = entries
        let total = min(entries.count, maxItems)
        var pdfsRetrieved = 0
        var needsReview = 0
        var paywalled = 0

        for idx in 0..<total {
            if Task.isCancelled { break }
            var entry = updated[idx]
            if entry.status == .pdfReady {
                pdfsRetrieved += 1
                continue
            }
            entry.status = .resolving
            updated[idx] = entry
            await onProgress(ReferenceRetrievalProgress(
                total: total, processed: idx, pdfsRetrieved: pdfsRetrieved,
                needsReview: needsReview, paywalled: paywalled, currentEntry: entry
            ))

            do {
                let resolved = try await resolveSingle(entry: entry, collectionID: collection.id)
                updated[idx] = resolved
                switch resolved.status {
                case .pdfReady: pdfsRetrieved += 1
                case .needsReview: needsReview += 1
                case .paywalled: paywalled += 1
                default: break
                }
            } catch {
                entry.status = .failed
                entry.statusDetail = error.localizedDescription
                updated[idx] = entry
            }

            try? store.saveReferences([updated[idx]], for: sourcePublication.id)
            await onProgress(ReferenceRetrievalProgress(
                total: total, processed: idx + 1, pdfsRetrieved: pdfsRetrieved,
                needsReview: needsReview, paywalled: paywalled, currentEntry: updated[idx]
            ))
        }

        return (collection, updated)
    }

    private func resolveSingle(entry original: ReferenceEntry, collectionID: UUID) async throws -> ReferenceEntry {
        var entry = original
        var resolvedHit: DiscoveryHit?

        if let doi = entry.doi, !doi.isEmpty {
            resolvedHit = try? await metadataService.lookupDOI(doi)
        } else if let arxiv = entry.arxivID, !arxiv.isEmpty {
            resolvedHit = try? await metadataService.lookupArxiv(arxiv)
        } else {
            let query = entry.title.isEmpty ? String(entry.rawCitation.prefix(120)) : entry.title
            let hits = await metadataService.searchLiterature(query: query, limit: 3)
            if let top = hits.first {
                // Require strong title overlap for auto-promotion; otherwise surface Needs Review
                let score = titleOverlapScore(expected: query, candidate: top.publication.title)
                if score >= 0.65 {
                    resolvedHit = top
                } else {
                    entry.status = .needsReview
                    entry.statusDetail = "Uncertain match (\(Int(score * 100))% overlap). Confirm candidate before downloading."
                    entry.candidates = hits.prefix(3).map { h in
                        ReferenceCandidate(
                            title: h.publication.title,
                            authors: h.publication.creators.map(\.fullName),
                            year: h.publication.year,
                            venue: h.publication.venue,
                            doi: h.publication.doi,
                            arxivID: h.publication.arxivID,
                            openAccessPDFURL: h.openAccessPDFURL,
                            landingPageURL: h.publication.url,
                            sourceProvider: h.providerName,
                            confidenceScore: titleOverlapScore(expected: query, candidate: h.publication.title)
                        )
                    }
                    return entry
                }
            }
        }

        guard let hit = resolvedHit else {
            entry.status = .needsReview
            entry.statusDetail = "No automated match found. Search manually or attach a local PDF."
            return entry
        }

        var pub = hit.publication
        if !pub.collectionIDs.contains(collectionID) {
            pub.collectionIDs.append(collectionID)
        }
        entry.title = pub.title
        entry.authors = pub.primaryAuthorsDisplay
        entry.year = pub.year
        entry.venue = pub.venue
        entry.doi = pub.doi ?? entry.doi
        entry.arxivID = pub.arxivID ?? entry.arxivID
        entry.landingPageURL = pub.url ?? entry.landingPageURL
        entry.openAccessPDFURL = hit.openAccessPDFURL

        guard let pdfURL = hit.openAccessPDFURL else {
            try store.savePublication(pub)
            entry.linkedPublicationID = pub.id
            entry.status = .paywalled
            entry.statusDetail = "No public open-access PDF found. Open publisher page or attach your copy."
            return entry
        }

        do {
            let pdfData = try await metadataService.downloadPDF(from: pdfURL)
            let (attachment, inspection) = try vault.storePDF(
                data: pdfData,
                suggestedFilename: "\(pub.citekey).pdf",
                publicationID: pub.id
            )
            try store.savePublication(pub)
            try store.saveAttachment(attachment)
            try store.indexPDFPages(attachmentID: attachment.id, publicationID: pub.id, pages: inspection.pages)

            entry.linkedPublicationID = pub.id
            entry.linkedAttachmentID = attachment.id
            entry.status = .pdfReady
            entry.statusDetail = "Saved \(inspection.pageCount)-page PDF (\(hit.providerName))"
            return entry
        } catch {
            try store.savePublication(pub)
            entry.linkedPublicationID = pub.id
            entry.status = .paywalled
            entry.statusDetail = "Download blocked or unavailable (\(error.localizedDescription)). Attach a local copy."
            return entry
        }
    }

    private func ensureReferenceCollection(for source: Publication) throws -> ResearchCollection {
        let existing = try store.fetchCollections()
        if let found = existing.first(where: { $0.sourcePublicationID == source.id && $0.isReferenceCollection }) {
            return found
        }
        let shortTitle = String(source.title.prefix(38))
        let col = ResearchCollection(
            name: "Refs: \(shortTitle)",
            iconName: "books.vertical",
            isReferenceCollection: true,
            sourcePublicationID: source.id
        )
        try store.saveCollection(col)
        return col
    }

    private func titleOverlapScore(expected: String, candidate: String) -> Double {
        let a = Set(DuplicateDetector.normalizeTitle(expected).split(separator: " ").filter { $0.count >= 3 })
        let b = Set(DuplicateDetector.normalizeTitle(candidate).split(separator: " ").filter { $0.count >= 3 })
        guard !a.isEmpty && !b.isEmpty else { return 0 }
        let inter = a.intersection(b).count
        return Double(inter) / Double(min(a.count, b.count))
    }
}
