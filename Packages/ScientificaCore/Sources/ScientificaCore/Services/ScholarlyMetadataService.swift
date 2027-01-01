// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

public struct DiscoveryHit: Identifiable, Hashable, Sendable {
    public var id: String
    public var publication: Publication
    public var openAccessPDFURL: String?
    public var providerName: String
    public var rawReferences: [ReferenceEntry]

    public init(
        id: String,
        publication: Publication,
        openAccessPDFURL: String? = nil,
        providerName: String,
        rawReferences: [ReferenceEntry] = []
    ) {
        self.id = id
        self.publication = publication
        self.openAccessPDFURL = openAccessPDFURL
        self.providerName = providerName
        self.rawReferences = rawReferences
    }
}

public enum MetadataError: Error, LocalizedError, Sendable {
    case invalidIdentifier(String)
    case networkFailure(String)
    case notFound(String)

    public var errorDescription: String? {
        switch self {
        case .invalidIdentifier(let s): return "Could not recognize scholarly identifier: \(s)"
        case .networkFailure(let s): return "Network request failed: \(s)"
        case .notFound(let s): return "No scholarly record found for \(s)."
        }
    }
}

/// Live scholarly metadata, reference list, open-access PDF, and RSS/arXiv feed client.
/// Queries public scholarly APIs (Crossref, OpenAlex, arXiv, Europe PMC, Semantic Scholar, Unpaywall)
/// cleanly over HTTPS inside Apple App Sandbox (`com.apple.security.network.client`).
public final class ScholarlyMetadataService: @unchecked Sendable {
    private let session: URLSession
    private let politeMailto: String

    public init(session: URLSession? = nil, politeMailto: String = "scientifica@aulenor.com") {
        if let session {
            self.session = session
        } else {
            let config = URLSessionConfiguration.default
            config.timeoutIntervalForRequest = 20
            config.timeoutIntervalForResource = 45
            config.httpAdditionalHeaders = [
                "User-Agent": "Scientifica/1.0 (https://scientifica.aulenor.com; mailto:\(politeMailto))"
            ]
            self.session = URLSession(configuration: config)
        }
        self.politeMailto = politeMailto
    }

    // MARK: - Resolve Any Identifier (DOI, arXiv, PMID, PMCID, ISBN)

    public func resolve(identifier raw: String) async throws -> DiscoveryHit {
        guard let parsed = IdentifierNormalizer.parse(raw) else {
            throw MetadataError.invalidIdentifier(raw)
        }
        switch parsed {
        case .doi(let doi):
            return try await lookupDOI(doi)
        case .arxiv(let arxivID):
            return try await lookupArxiv(arxivID)
        case .pmid(let pmid):
            return try await lookupEuropePMC(query: "EXT_ID:\(pmid) AND SRC:MED")
        case .pmcid(let pmcid):
            return try await lookupEuropePMC(query: "PMCID:\(pmcid)")
        case .isbn(let isbn):
            return try await lookupISBN(isbn)
        }
    }

    // MARK: - Multi-Source Literature Search

    public func searchLiterature(query: String, limit: Int = 15) async -> [DiscoveryHit] {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return [] }

        async let openAlexHits = (try? searchOpenAlex(query: trimmed, limit: limit)) ?? []
        async let arxivHits = (try? searchArxiv(query: trimmed, limit: min(10, limit))) ?? []
        async let europePMCHits = (try? searchEuropePMC(query: trimmed, limit: min(10, limit))) ?? []

        let combined = await openAlexHits + arxivHits + europePMCHits
        // Deduplicate by DOI or normalized title
        var seenKeys = Set<String>()
        var deduped: [DiscoveryHit] = []
        for hit in combined {
            let key = hit.publication.doi?.lowercased()
                ?? hit.publication.arxivID?.lowercased()
                ?? DuplicateDetector.normalizeTitle(hit.publication.title)
            if !key.isEmpty && seenKeys.insert(key).inserted {
                deduped.append(hit)
            }
        }
        return Array(deduped.prefix(limit * 2))
    }

    // MARK: - Crossref + OpenAlex + Unpaywall DOI Lookup

    public func lookupDOI(_ doi: String) async throws -> DiscoveryHit {
        let trimmed = doi.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              let encoded = trimmed.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed),
              let crossrefURL = URL(string: "https://api.crossref.org/works/\(encoded)?mailto=\(politeMailto)") else {
            throw MetadataError.notFound(doi)
        }
        let (data, response) = try await session.data(from: crossrefURL)
        guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
            // Fallback to OpenAlex
            return try await lookupOpenAlexByDOI(doi)
        }
        guard let root = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let msg = root["message"] as? [String: Any] else {
            throw MetadataError.notFound(doi)
        }
        let pubID = UUID()
        let titles = msg["title"] as? [String] ?? []
        let title = titles.first ?? doi
        let containers = msg["container-title"] as? [String] ?? []
        let venue = containers.first ?? ""
        let authorsRaw = msg["author"] as? [[String: Any]] ?? []
        let creators = authorsRaw.compactMap { a -> Creator? in
            if let name = a["name"] as? String, !name.isEmpty {
                return Creator(firstName: "", lastName: name, isInstitution: true)
            }
            let family = a["family"] as? String ?? ""
            let given = a["given"] as? String ?? ""
            guard !family.isEmpty || !given.isEmpty else { return nil }
            return Creator(firstName: given, lastName: family)
        }
        let year = extractCrossrefYear(msg)
        let abstractRaw = (msg["abstract"] as? String ?? "")
            .replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)

        let pub = Publication(
            id: pubID,
            type: mapCrossrefType(msg["type"] as? String ?? ""),
            title: title,
            creators: creators,
            year: year,
            venue: venue,
            volume: msg["volume"] as? String ?? "",
            issue: msg["issue"] as? String ?? "",
            pages: msg["page"] as? String ?? "",
            publisher: msg["publisher"] as? String ?? "",
            doi: doi,
            url: (msg["URL"] as? String) ?? "https://doi.org/\(doi)",
            abstractText: abstractRaw,
            citationCount: msg["is-referenced-by-count"] as? Int
        )

        // Parse deposited references
        let refsRaw = msg["reference"] as? [[String: Any]] ?? []
        let refs: [ReferenceEntry] = refsRaw.enumerated().map { idx, r in
            let refDOI = (r["DOI"] as? String).flatMap(IdentifierNormalizer.normalizeDOI)
            let refTitle = (r["article-title"] as? String) ?? (r["volume-title"] as? String) ?? ""
            let refAuthor = (r["author"] as? String) ?? ""
            let refYear = (r["year"] as? String).flatMap { Int($0.prefix(4)) }
            let refVenue = (r["journal-title"] as? String) ?? ""
            let unstructured = (r["unstructured"] as? String) ?? [refAuthor, refTitle, refVenue].filter { !$0.isEmpty }.joined(separator: ". ")
            return ReferenceEntry(
                sourcePublicationID: pubID,
                ordinal: idx + 1,
                rawCitation: unstructured,
                title: refTitle,
                authors: refAuthor,
                year: refYear,
                venue: refVenue,
                doi: refDOI,
                landingPageURL: refDOI.map { "https://doi.org/\($0)" }
            )
        }

        let oaPDF = await discoverOpenAccessPDF(doi: doi, arxivID: nil)
        return DiscoveryHit(
            id: "crossref:\(doi)",
            publication: pub,
            openAccessPDFURL: oaPDF,
            providerName: "Crossref",
            rawReferences: refs
        )
    }

    public func discoverOpenAccessPDF(doi: String?, arxivID: String?) async -> String? {
        if let arxivID, !arxivID.isEmpty {
            return "https://arxiv.org/pdf/\(arxivID).pdf"
        }
        guard let doi, !doi.isEmpty else { return nil }
        let encoded = doi.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? doi

        // 1. Try OpenAlex OA location
        if let oaURL = URL(string: "https://api.openalex.org/works/https://doi.org/\(encoded)?mailto=\(politeMailto)"),
           let (data, resp) = try? await session.data(from: oaURL),
           let http = resp as? HTTPURLResponse, (200...299).contains(http.statusCode),
           let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            if let best = json["best_oa_location"] as? [String: Any],
               let pdf = best["pdf_url"] as? String, !pdf.isEmpty {
                return pdf
            }
            if let oa = json["open_access"] as? [String: Any],
               let url = oa["oa_url"] as? String, url.lowercased().contains(".pdf") {
                return url
            }
        }

        // 2. Try Unpaywall legal OA index
        if let upURL = URL(string: "https://api.unpaywall.org/v2/\(encoded)?email=\(politeMailto)"),
           let (data, resp) = try? await session.data(from: upURL),
           let http = resp as? HTTPURLResponse, (200...299).contains(http.statusCode),
           let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let best = json["best_oa_location"] as? [String: Any],
           let pdf = best["url_for_pdf"] as? String, !pdf.isEmpty {
            return pdf
        }

        // 3. Try Europe PMC OA PDF
        if let epmcHit = try? await lookupEuropePMC(query: "DOI:\"\(doi)\""),
           let pdf = epmcHit.openAccessPDFURL {
            return pdf
        }

        return nil
    }

    // MARK: - OpenAlex

    private func lookupOpenAlexByDOI(_ doi: String) async throws -> DiscoveryHit {
        let trimmed = doi.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              let encoded = trimmed.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed),
              let url = URL(string: "https://api.openalex.org/works/https://doi.org/\(encoded)?mailto=\(politeMailto)") else {
            throw MetadataError.notFound(doi)
        }
        let (data, response) = try await session.data(from: url)
        guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode),
              let work = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let hit = parseOpenAlexWork(work) else {
            throw MetadataError.notFound(doi)
        }
        return hit
    }

    public func searchOpenAlex(query: String, limit: Int = 15) async throws -> [DiscoveryHit] {
        var comps = URLComponents(string: "https://api.openalex.org/works")!
        comps.queryItems = [
            URLQueryItem(name: "search", value: query),
            URLQueryItem(name: "per-page", value: String(limit)),
            URLQueryItem(name: "mailto", value: politeMailto)
        ]
        let (data, response) = try await session.data(from: comps.url!)
        guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode),
              let root = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let results = root["results"] as? [[String: Any]] else {
            return []
        }
        return results.compactMap(parseOpenAlexWork)
    }

    private func parseOpenAlexWork(_ work: [String: Any]) -> DiscoveryHit? {
        guard let title = work["title"] as? String, !title.isEmpty else { return nil }
        let oaID = work["id"] as? String ?? UUID().uuidString
        let doi = (work["doi"] as? String).flatMap(IdentifierNormalizer.normalizeDOI)
        let year = work["publication_year"] as? Int
        let citedBy = work["cited_by_count"] as? Int
        let authorships = work["authorships"] as? [[String: Any]] ?? []
        let creators: [Creator] = authorships.compactMap { a in
            guard let author = a["author"] as? [String: Any],
                  let display = author["display_name"] as? String, !display.isEmpty else { return nil }
            return Creator.parse(display)
        }
        let primaryLoc = work["primary_location"] as? [String: Any]
        let source = primaryLoc?["source"] as? [String: Any]
        let venue = source?["display_name"] as? String ?? ""
        let bestOA = work["best_oa_location"] as? [String: Any]
        let pdfURL = (bestOA?["pdf_url"] as? String) ?? (primaryLoc?["pdf_url"] as? String)
        let abstractText = reconstructOpenAlexAbstract(work["abstract_inverted_index"] as? [String: [Int]])

        let pub = Publication(
            type: .journalArticle,
            title: title,
            creators: creators,
            year: year,
            venue: venue,
            doi: doi,
            url: (primaryLoc?["landing_page_url"] as? String) ?? doi.map { "https://doi.org/\($0)" },
            abstractText: abstractText,
            citationCount: citedBy
        )
        return DiscoveryHit(id: "openalex:\(oaID)", publication: pub, openAccessPDFURL: pdfURL, providerName: "OpenAlex")
    }

    public func reconstructOpenAlexAbstract(_ inverted: [String: [Int]]?) -> String {
        guard let inverted, !inverted.isEmpty else { return "" }
        var maxPos = 0
        for positions in inverted.values {
            for p in positions where p > maxPos { maxPos = p }
        }
        guard maxPos < 10_000 else { return "" }
        var words = Array(repeating: "", count: maxPos + 1)
        for (word, positions) in inverted {
            for p in positions where p >= 0 && p <= maxPos {
                words[p] = word
            }
        }
        return words.filter { !$0.isEmpty }.joined(separator: " ")
    }

    // MARK: - arXiv API (Atom XML)

    public func lookupArxiv(_ arxivID: String) async throws -> DiscoveryHit {
        let clean = IdentifierNormalizer.normalizeArxivID(arxivID) ?? arxivID.trimmingCharacters(in: .whitespacesAndNewlines)
        var comps = URLComponents(string: "https://export.arxiv.org/api/query")
        comps?.queryItems = [URLQueryItem(name: "id_list", value: clean)]
        guard !clean.isEmpty, let url = comps?.url else {
            throw MetadataError.notFound(arxivID)
        }
        let (data, _) = try await session.data(from: url)
        let hits = parseArxivAtom(data: data)
        guard let first = hits.first else { throw MetadataError.notFound(arxivID) }
        return first
    }

    public func searchArxiv(query: String, limit: Int = 10) async throws -> [DiscoveryHit] {
        var comps = URLComponents(string: "https://export.arxiv.org/api/query")!
        comps.queryItems = [
            URLQueryItem(name: "search_query", value: "all:\(query)"),
            URLQueryItem(name: "start", value: "0"),
            URLQueryItem(name: "max_results", value: String(limit))
        ]
        let (data, _) = try await session.data(from: comps.url!)
        return parseArxivAtom(data: data)
    }

    public func parseArxivAtom(data: Data) -> [DiscoveryHit] {
        let articles = RSSAtomFeedParser.parse(data: data)
        return articles.compactMap { article -> DiscoveryHit? in
            let arxiv = article.arxivID ?? IdentifierNormalizer.normalizeArxivID(article.linkURL)
            let pdf = article.pdfURL ?? arxiv.map { "https://arxiv.org/pdf/\($0).pdf" }
            let year = article.publishedAt.map { Calendar.current.component(.year, from: $0) }
            let pub = Publication(
                type: .preprint,
                title: article.title,
                creators: article.authors.map { Creator.parse($0) },
                year: year,
                venue: "arXiv",
                doi: article.doi,
                arxivID: arxiv,
                url: article.linkURL,
                abstractText: article.summary
            )
            return DiscoveryHit(id: "arxiv:\(arxiv ?? article.id)", publication: pub, openAccessPDFURL: pdf, providerName: "arXiv")
        }
    }

    // MARK: - Europe PMC / PubMed

    public func lookupEuropePMC(query: String) async throws -> DiscoveryHit {
        let hits = try await searchEuropePMC(query: query, limit: 1)
        guard let first = hits.first else { throw MetadataError.notFound(query) }
        return first
    }

    public func searchEuropePMC(query: String, limit: Int = 10) async throws -> [DiscoveryHit] {
        var comps = URLComponents(string: "https://www.ebi.ac.uk/europepmc/webservices/rest/search")!
        comps.queryItems = [
            URLQueryItem(name: "query", value: query),
            URLQueryItem(name: "format", value: "json"),
            URLQueryItem(name: "resultType", value: "core"),
            URLQueryItem(name: "pageSize", value: String(limit))
        ]
        let (data, response) = try await session.data(from: comps.url!)
        guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode),
              let root = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let list = (root["resultList"] as? [String: Any])?["result"] as? [[String: Any]] else {
            return []
        }
        return list.compactMap { item -> DiscoveryHit? in
            guard let title = item["title"] as? String, !title.isEmpty else { return nil }
            let doi = (item["doi"] as? String).flatMap(IdentifierNormalizer.normalizeDOI)
            let pmid = item["pmid"] as? String
            let pmcid = item["pmcid"] as? String
            let year = (item["pubYear"] as? String).flatMap(Int.init)
            let venue = (item["journalTitle"] as? String) ?? ""
            let abstractText = (item["abstractText"] as? String ?? "")
                .replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
            let authorsRaw = (item["authorList"] as? [String: Any])?["author"] as? [[String: Any]] ?? []
            let creators = authorsRaw.compactMap { a -> Creator? in
                let last = a["lastName"] as? String ?? ""
                let first = a["firstName"] as? String ?? ""
                guard !last.isEmpty else { return nil }
                return Creator(firstName: first, lastName: last)
            }
            var pdfURL: String?
            if let urls = (item["fullTextUrlList"] as? [String: Any])?["fullTextUrl"] as? [[String: Any]] {
                pdfURL = urls.first(where: { ($0["documentStyle"] as? String)?.lowercased() == "pdf" })?["url"] as? String
            }
            if pdfURL == nil, let pmcid, !pmcid.isEmpty {
                pdfURL = "https://europepmc.org/backend/ptpmcrender.fcgi?accid=\(pmcid)&blobtype=pdf"
            }
            let pub = Publication(
                type: .journalArticle,
                title: title,
                creators: creators,
                year: year,
                venue: venue,
                volume: item["journalVolume"] as? String ?? "",
                issue: item["issue"] as? String ?? "",
                pages: item["pageInfo"] as? String ?? "",
                doi: doi,
                pmid: pmid,
                pmcid: pmcid,
                url: doi.map { "https://doi.org/\($0)" } ?? pmid.map { "https://pubmed.ncbi.nlm.nih.gov/\($0)/" },
                abstractText: abstractText,
                citationCount: item["citedByCount"] as? Int
            )
            return DiscoveryHit(id: "epmc:\(pmid ?? pmcid ?? doi ?? title)", publication: pub, openAccessPDFURL: pdfURL, providerName: "Europe PMC")
        }
    }

    // MARK: - ISBN via Open Library

    private func lookupISBN(_ isbn: String) async throws -> DiscoveryHit {
        let clean = isbn.trimmingCharacters(in: .whitespacesAndNewlines)
        var comps = URLComponents(string: "https://openlibrary.org/api/books")
        comps?.queryItems = [
            URLQueryItem(name: "bibkeys", value: "ISBN:\(clean)"),
            URLQueryItem(name: "format", value: "json"),
            URLQueryItem(name: "jscmd", value: "data")
        ]
        guard !clean.isEmpty, let url = comps?.url else {
            throw MetadataError.notFound("ISBN \(isbn)")
        }
        let (data, _) = try await session.data(from: url)
        guard let root = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let book = root["ISBN:\(isbn)"] as? [String: Any],
              let title = book["title"] as? String else {
            throw MetadataError.notFound("ISBN \(isbn)")
        }
        let authors = (book["authors"] as? [[String: Any]] ?? []).compactMap { $0["name"] as? String }.map { Creator.parse($0) }
        let publishers = (book["publishers"] as? [[String: Any]] ?? []).compactMap { $0["name"] as? String }
        let pubDate = book["publish_date"] as? String ?? ""
        let year = pubDate.range(of: #"\b(18|19|20)\d{2}\b"#, options: .regularExpression).flatMap { Int(pubDate[$0]) }
        let pub = Publication(
            type: .book,
            title: title,
            creators: authors,
            year: year,
            dateString: pubDate,
            publisher: publishers.first ?? "",
            isbn: isbn,
            url: book["url"] as? String
        )
        return DiscoveryHit(id: "isbn:\(isbn)", publication: pub, providerName: "Open Library")
    }

    // MARK: - Citation Integrity (Retraction / Preprint -> Published) & Forward Citations ("Cited By")

    /// Checks Crossref and OpenAlex for retraction flags, expressions of concern,
    /// or a published journal version superseding an arXiv preprint.
    public func checkIntegrityAndPreprintUpgrade(for publication: Publication) async -> IntegrityCheckResult {
        var verifiedByAuthority = false

        // 1. Check OpenAlex by DOI (or title for arXiv preprints)
        if let doi = publication.doi, !doi.isEmpty {
            let encoded = doi.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? doi
            if let url = URL(string: "https://api.openalex.org/works/https://doi.org/\(encoded)?mailto=\(politeMailto)"),
               let (data, resp) = try? await session.data(from: url),
               let http = resp as? HTTPURLResponse, (200...299).contains(http.statusCode),
               let work = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                verifiedByAuthority = true
                if (work["is_retracted"] as? Bool) == true {
                    return IntegrityCheckResult(
                        status: .retracted,
                        detail: "Flagged as retracted in OpenAlex scholarly index."
                    )
                }
            }
            // Also check Crossref update-to / retraction metadata
            if let crURL = URL(string: "https://api.crossref.org/works/\(encoded)?mailto=\(politeMailto)"),
               let (data, resp) = try? await session.data(from: crURL),
               let http = resp as? HTTPURLResponse, (200...299).contains(http.statusCode),
               let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               let msg = root["message"] as? [String: Any] {
                verifiedByAuthority = true
                if let relation = msg["relation"] as? [String: Any],
                   let isRetracted = relation["is-retracted-by"] as? [[String: Any]], !isRetracted.isEmpty {
                    let noticeDOI = isRetracted.first?["id"] as? String
                    return IntegrityCheckResult(
                        status: .retracted,
                        detail: "Crossref retraction notice\(noticeDOI.map { " (\($0))" } ?? "")."
                    )
                }
                if let updates = msg["update-to"] as? [[String: Any]],
                   let retraction = updates.first(where: { ($0["type"] as? String)?.lowercased().contains("retraction") == true }) {
                    return IntegrityCheckResult(
                        status: .retracted,
                        detail: (retraction["label"] as? String) ?? "Retraction notice recorded in Crossref."
                    )
                }
                if let updates = msg["update-to"] as? [[String: Any]],
                   updates.contains(where: { ($0["type"] as? String)?.lowercased().contains("concern") == true }) {
                    return IntegrityCheckResult(
                        status: .expressionOfConcern,
                        detail: "Expression of concern recorded in Crossref."
                    )
                }
            }
        }

        // 2. If this is a preprint (or has an arXiv DOI), check if a peer-reviewed published version exists
        let isPreprintRecord = publication.type == .preprint || (publication.doi?.lowercased().hasPrefix("10.48550/arxiv.") ?? false)
        if isPreprintRecord {
            if let candidates = try? await searchOpenAlex(query: publication.title, limit: 5) {
                verifiedByAuthority = true
                let expectedNorm = DuplicateDetector.normalizeTitle(publication.title)
                for hit in candidates {
                    guard let hitDOI = hit.publication.doi,
                          !hitDOI.lowercased().hasPrefix("10.48550/arxiv."),
                          !hit.publication.venue.isEmpty,
                          hit.publication.venue.lowercased() != "arxiv" else { continue }
                    if DuplicateDetector.normalizeTitle(hit.publication.title) == expectedNorm {
                        return IntegrityCheckResult(
                            status: .supersededByPublished,
                            detail: "Peer-reviewed version published in \(hit.publication.venue)\(hit.publication.year.map { " (\($0))" } ?? "").",
                            publishedDOI: hitDOI,
                            publishedVenue: hit.publication.venue,
                            publishedYear: hit.publication.year
                        )
                    }
                }
            }
        }

        guard verifiedByAuthority else {
            return IntegrityCheckResult(
                status: .unchecked,
                detail: "Offline or upstream Crossref/OpenAlex APIs unavailable — retraction status not verified."
            )
        }

        return IntegrityCheckResult(
            status: .verified,
            detail: "No retraction or erratum flags found in Crossref/OpenAlex."
        )
    }

    /// Fetches highest-impact forward citations ("Who cited this paper?") via OpenAlex.
    public func fetchCitedBy(for publication: Publication, limit: Int = 15) async throws -> [DiscoveryHit] {
        var openAlexID: String?
        if let doi = publication.doi?.trimmingCharacters(in: .whitespacesAndNewlines), !doi.isEmpty,
           let encoded = doi.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed),
           let url = URL(string: "https://api.openalex.org/works/https://doi.org/\(encoded)?select=id&mailto=\(politeMailto)") {
            if let (data, resp) = try? await session.data(from: url),
               let http = resp as? HTTPURLResponse, (200...299).contains(http.statusCode),
               let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               let rawID = json["id"] as? String {
                openAlexID = rawID.components(separatedBy: "/").last
            }
        }
        if openAlexID == nil {
            let found = try await searchOpenAlex(query: publication.title, limit: 1)
            if let first = found.first {
                openAlexID = first.id.replacingOccurrences(of: "openalex:", with: "").components(separatedBy: "/").last
            }
        }
        guard let workID = openAlexID, !workID.isEmpty else { return [] }

        var comps = URLComponents(string: "https://api.openalex.org/works")!
        comps.queryItems = [
            URLQueryItem(name: "filter", value: "cites:\(workID)"),
            URLQueryItem(name: "sort", value: "cited_by_count:desc"),
            URLQueryItem(name: "per-page", value: String(limit)),
            URLQueryItem(name: "mailto", value: politeMailto)
        ]
        let (data, response) = try await session.data(from: comps.url!)
        guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode),
              let root = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let results = root["results"] as? [[String: Any]] else {
            return []
        }
        return results.compactMap(parseOpenAlexWork)
    }

    // MARK: - Feeds & PDF Download

    public func fetchFeedArticles(from feedURLString: String) async throws -> [FeedArticle] {
        guard let url = URL(string: feedURLString) else {
            throw MetadataError.invalidIdentifier(feedURLString)
        }
        let (data, response) = try await session.data(from: url)
        guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
            throw MetadataError.networkFailure("Feed returned non-200 status.")
        }
        return RSSAtomFeedParser.parse(data: data)
    }

    public func downloadPDF(from urlString: String) async throws -> Data {
        guard let url = URL(string: urlString) else {
            throw MetadataError.invalidIdentifier(urlString)
        }
        let (data, response) = try await session.data(from: url)
        guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
            throw MetadataError.networkFailure("Server refused PDF download.")
        }
        guard data.count <= ManagedFileVault.maxPDFBytes,
              data.prefix(5) == Data("%PDF-".utf8) else {
            throw VaultError.invalidPDF
        }
        return data
    }

    // MARK: - Helpers

    private func extractCrossrefYear(_ msg: [String: Any]) -> Int? {
        for key in ["published-print", "published-online", "issued", "created"] {
            if let dateObj = msg[key] as? [String: Any],
               let parts = dateObj["date-parts"] as? [[Int]],
               let y = parts.first?.first {
                return y
            }
        }
        return nil
    }

    private func mapCrossrefType(_ raw: String) -> PublicationType {
        switch raw {
        case "journal-article": return .journalArticle
        case "proceedings-article": return .conferencePaper
        case "posted-content": return .preprint
        case "book", "monograph", "edited-book": return .book
        case "book-chapter": return .bookChapter
        case "dissertation": return .thesis
        case "report": return .report
        case "dataset": return .dataset
        default: return .journalArticle
        }
    }
}

/// Clean-room pure-Swift XML parser for RSS 2.0 and Atom (including arXiv) scholarly feeds.
public final class RSSAtomFeedParser: NSObject, XMLParserDelegate {
    private var articles: [FeedArticle] = []
    private var inEntry = false
    private var currentElement = ""
    private var currentText = ""
    private var title = ""
    private var summary = ""
    private var link = ""
    private var pdfLink: String?
    private var id = ""
    private var published = ""
    private var authors: [String] = []
    private var inAuthor = false

    public static func parse(data: Data) -> [FeedArticle] {
        let parserDelegate = RSSAtomFeedParser()
        let xml = XMLParser(data: data)
        xml.delegate = parserDelegate
        xml.parse()
        return parserDelegate.articles
    }

    public func parser(_ parser: XMLParser, didStartElement elementName: String, namespaceURI: String?, qualifiedName qName: String?, attributes attributeDict: [String: String] = [:]) {
        let lower = elementName.lowercased()
        currentElement = lower
        currentText = ""
        if lower == "entry" || lower == "item" {
            inEntry = true
            title = ""
            summary = ""
            link = ""
            pdfLink = nil
            id = ""
            published = ""
            authors = []
        } else if inEntry && lower == "author" {
            inAuthor = true
        } else if inEntry && lower == "link" {
            if let href = attributeDict["href"] {
                if attributeDict["title"]?.lowercased() == "pdf" || attributeDict["type"] == "application/pdf" {
                    pdfLink = href
                } else if link.isEmpty {
                    link = href
                }
            }
        }
    }

    public func parser(_ parser: XMLParser, foundCharacters string: String) {
        currentText += string
    }

    public func parser(_ parser: XMLParser, didEndElement elementName: String, namespaceURI: String?, qualifiedName qName: String?) {
        let lower = elementName.lowercased()
        let trimmed = currentText.trimmingCharacters(in: .whitespacesAndNewlines)
        if inEntry {
            switch lower {
            case "title":
                if title.isEmpty {
                    title = trimmed.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
                }
            case "summary", "description":
                if summary.isEmpty {
                    summary = trimmed
                        .replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
                        .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
                }
            case "link":
                if link.isEmpty && !trimmed.isEmpty { link = trimmed }
            case "id", "guid":
                if id.isEmpty { id = trimmed }
            case "published", "pubdate", "updated", "dc:date":
                if published.isEmpty { published = trimmed }
            case "name":
                if inAuthor && !trimmed.isEmpty { authors.append(trimmed) }
            case "dc:creator":
                if !trimmed.isEmpty { authors.append(trimmed) }
            case "author":
                if inAuthor && authors.isEmpty && !trimmed.isEmpty { authors.append(trimmed) }
                inAuthor = false
            case "entry", "item":
                let arxiv = IdentifierNormalizer.normalizeArxivID(id) ?? IdentifierNormalizer.normalizeArxivID(link)
                let doi = IdentifierNormalizer.extractFirstDOI(in: "\(link) \(summary)")
                let parsedDate = parseDate(published)
                if !title.isEmpty {
                    articles.append(FeedArticle(
                        id: id.isEmpty ? (link.isEmpty ? UUID().uuidString : link) : id,
                        title: title,
                        authors: authors,
                        summary: summary,
                        publishedAt: parsedDate,
                        linkURL: link.isEmpty ? id : link,
                        doi: doi,
                        arxivID: arxiv,
                        pdfURL: pdfLink ?? arxiv.map { "https://arxiv.org/pdf/\($0).pdf" },
                        isRead: false,
                        isImported: false
                    ))
                }
                inEntry = false
            default: break
            }
        }
        currentText = ""
    }

    private func parseDate(_ raw: String) -> Date? {
        let iso = ISO8601DateFormatter()
        if let d = iso.date(from: raw) { return d }
        let rfc = DateFormatter()
        rfc.locale = Locale(identifier: "en_US_POSIX")
        rfc.dateFormat = "EEE, dd MMM yyyy HH:mm:ss Z"
        return rfc.date(from: raw)
    }
}
