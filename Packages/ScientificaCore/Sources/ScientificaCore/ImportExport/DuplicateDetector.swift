// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

public struct DuplicateGroup: Identifiable, Hashable, Sendable {
    public var id: String
    public var reason: String
    public var publicationIDs: [UUID]

    public init(id: String, reason: String, publicationIDs: [UUID]) {
        self.id = id
        self.reason = reason
        self.publicationIDs = publicationIDs
    }
}

/// Detects duplicate publications by normalized DOI, arXiv ID, or normalized title+year,
/// and performs lossless merges combining tags, collections, and richest metadata.
public enum DuplicateDetector {
    public static func findDuplicates(in publications: [Publication]) -> [DuplicateGroup] {
        let active = publications.filter { !$0.isDeleted }
        var byDOI: [String: [UUID]] = [:]
        var byArxiv: [String: [UUID]] = [:]
        var byTitleYear: [String: [UUID]] = [:]

        for pub in active {
            if let doi = pub.doi.flatMap(IdentifierNormalizer.normalizeDOI)?.lowercased() {
                byDOI[doi, default: []].append(pub.id)
            }
            if let arxiv = pub.arxivID.flatMap(IdentifierNormalizer.normalizeArxivID)?.lowercased() {
                let base = arxiv.replacingOccurrences(of: #"v\d+$"#, with: "", options: .regularExpression)
                byArxiv[base, default: []].append(pub.id)
            }
            let normTitle = normalizeTitle(pub.title)
            if normTitle.count >= 10 {
                let key = "\(normTitle)::\(pub.year ?? 0)"
                byTitleYear[key, default: []].append(pub.id)
            }
        }

        var groups: [DuplicateGroup] = []
        var covered = Set<UUID>()

        for (doi, ids) in byDOI where ids.count > 1 {
            groups.append(DuplicateGroup(id: "doi:\(doi)", reason: "Matching DOI (\(doi))", publicationIDs: ids))
            covered.formUnion(ids)
        }
        for (arxiv, ids) in byArxiv where ids.count > 1 {
            let remaining = ids.filter { !covered.contains($0) }
            if remaining.count > 1 {
                groups.append(DuplicateGroup(id: "arxiv:\(arxiv)", reason: "Matching arXiv ID (\(arxiv))", publicationIDs: remaining))
                covered.formUnion(remaining)
            }
        }
        for (key, ids) in byTitleYear where ids.count > 1 {
            let remaining = ids.filter { !covered.contains($0) }
            if remaining.count > 1 {
                groups.append(DuplicateGroup(id: "title:\(key)", reason: "Matching Title & Year", publicationIDs: remaining))
                covered.formUnion(remaining)
            }
        }
        return groups.sorted { $0.id < $1.id }
    }

    /// Merges secondary publications into the primary publication without losing tags, collections,
    /// related links, identifiers, or custom fields.
    public static func merge(primary: Publication, others: [Publication]) -> Publication {
        var merged = primary
        for other in others where other.id != primary.id {
            if merged.abstractText.isEmpty && !other.abstractText.isEmpty { merged.abstractText = other.abstractText }
            if merged.creators.isEmpty && !other.creators.isEmpty { merged.creators = other.creators }
            if merged.year == nil { merged.year = other.year }
            if merged.venue.isEmpty { merged.venue = other.venue }
            if merged.volume.isEmpty { merged.volume = other.volume }
            if merged.issue.isEmpty { merged.issue = other.issue }
            if merged.pages.isEmpty { merged.pages = other.pages }
            if merged.publisher.isEmpty { merged.publisher = other.publisher }
            if merged.doi == nil { merged.doi = other.doi }
            if merged.arxivID == nil { merged.arxivID = other.arxivID }
            if merged.pmid == nil { merged.pmid = other.pmid }
            if merged.pmcid == nil { merged.pmcid = other.pmcid }
            if merged.isbn == nil { merged.isbn = other.isbn }
            if merged.issn == nil { merged.issn = other.issn }
            if merged.url == nil { merged.url = other.url }
            if let otherCount = other.citationCount {
                merged.citationCount = max(merged.citationCount ?? 0, otherCount)
            }
            merged.isFavorite = merged.isFavorite || other.isFavorite
            merged.rating = max(merged.rating, other.rating)
            for tag in other.tags where !merged.tags.contains(tag) { merged.tags.append(tag) }
            for col in other.collectionIDs where !merged.collectionIDs.contains(col) { merged.collectionIDs.append(col) }
            for rel in other.relatedIDs where rel != merged.id && !merged.relatedIDs.contains(rel) { merged.relatedIDs.append(rel) }
            for (k, v) in other.customFields where merged.customFields[k] == nil { merged.customFields[k] = v }
        }
        merged.updatedAt = Date()
        return merged
    }

    public static func normalizeTitle(_ title: String) -> String {
        let lower = title.lowercased()
        let scalars = lower.unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) || CharacterSet.whitespaces.contains($0) }
        return String(String.UnicodeScalarView(scalars))
            .components(separatedBy: .whitespacesAndNewlines)
            .filter { !$0.isEmpty }
            .joined(separator: " ")
    }
}
