// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

// MARK: - 1. Citation Integrity & Preprint-to-Published Status

public enum IntegrityStatus: String, Codable, CaseIterable, Sendable {
    case unchecked
    case verified
    case supersededByPublished
    case expressionOfConcern
    case retracted

    public var displayName: String {
        switch self {
        case .unchecked: return "Not Checked"
        case .verified: return "Verified"
        case .supersededByPublished: return "Published Version Available"
        case .expressionOfConcern: return "Expression of Concern"
        case .retracted: return "Retracted"
        }
    }

    public var isWarning: Bool {
        self == .retracted || self == .expressionOfConcern
    }
}

public struct IntegrityCheckResult: Sendable, Equatable {
    public var status: IntegrityStatus
    public var detail: String
    public var publishedDOI: String?
    public var publishedVenue: String?
    public var publishedYear: Int?
    public var checkedAt: Date

    public init(
        status: IntegrityStatus,
        detail: String,
        publishedDOI: String? = nil,
        publishedVenue: String? = nil,
        publishedYear: Int? = nil,
        checkedAt: Date = Date()
    ) {
        self.status = status
        self.detail = detail
        self.publishedDOI = publishedDOI
        self.publishedVenue = publishedVenue
        self.publishedYear = publishedYear
        self.checkedAt = checkedAt
    }
}

// MARK: - 2. Reproducibility & Open-Science Artifacts (Code, Data, Weights, Trials)

public enum ArtifactKind: String, Codable, CaseIterable, Identifiable, Sendable {
    case githubRepo = "GitHub"
    case gitlabRepo = "GitLab"
    case huggingFace = "Hugging Face"
    case zenodoDataset = "Zenodo"
    case osfProject = "OSF"
    case dryadDataset = "Dryad"
    case clinicalTrial = "ClinicalTrials"
    case otherCodeOrData = "Artifact"

    public var id: String { rawValue }

    public var symbolName: String {
        switch self {
        case .githubRepo, .gitlabRepo: return "chevron.left.forwardslash.chevron.right"
        case .huggingFace: return "cpu"
        case .zenodoDataset, .dryadDataset, .osfProject: return "cylinder.split.1x2"
        case .clinicalTrial: return "cross.case"
        case .otherCodeOrData: return "link"
        }
    }
}

public struct ReproducibilityArtifact: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID
    public var kind: ArtifactKind
    public var label: String
    public var url: String

    public init(id: UUID = UUID(), kind: ArtifactKind, label: String, url: String) {
        self.id = id
        self.kind = kind
        self.label = label
        self.url = url
    }
}

/// Deterministically extracts code repositories, datasets, model weights, and clinical trial IDs
/// from paper abstracts and extracted PDF full text.
public enum ArtifactExtractor {
    public static func extract(from text: String) -> [ReproducibilityArtifact] {
        guard !text.isEmpty else { return [] }
        var seenURLs = Set<String>()
        var results: [ReproducibilityArtifact] = []

        let patterns: [(ArtifactKind, String)] = [
            (.githubRepo, #"https?://github\.com/[A-Za-z0-9_.\-]+/[A-Za-z0-9_.\-]+"#),
            (.gitlabRepo, #"https?://gitlab\.com/[A-Za-z0-9_.\-]+/[A-Za-z0-9_.\-]+"#),
            (.huggingFace, #"https?://huggingface\.co/(?:datasets/|spaces/)?[A-Za-z0-9_.\-]+/[A-Za-z0-9_.\-]+"#),
            (.zenodoDataset, #"https?://(?:doi\.org/10\.5281/zenodo\.\d+|zenodo\.org/(?:record|records)/\d+)"#),
            (.osfProject, #"https?://osf\.io/[A-Za-z0-9]{4,10}"#),
            (.dryadDataset, #"https?://datadryad\.org/stash/dataset/[^\s\)\],]+"#),
        ]

        let nsRange = NSRange(text.startIndex..<text.endIndex, in: text)
        for (kind, pattern) in patterns {
            guard let regex = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]) else { continue }
            for match in regex.matches(in: text, range: nsRange) {
                guard let range = Range(match.range, in: text) else { continue }
                var url = String(text[range]).trimmingCharacters(in: CharacterSet(charactersIn: ".,;:)"))
                if url.hasSuffix(".git") { url = String(url.dropLast(4)) }
                let canonical = url.lowercased()
                guard seenURLs.insert(canonical).inserted else { continue }
                let label = url
                    .replacingOccurrences(of: "https://", with: "")
                    .replacingOccurrences(of: "http://", with: "")
                results.append(ReproducibilityArtifact(kind: kind, label: label, url: url))
                if results.count >= 24 { return results }
            }
        }

        // ClinicalTrials.gov NCT identifiers (e.g., NCT04280705)
        if let nctRegex = try? NSRegularExpression(pattern: #"\bNCT\d{8}\b"#) {
            for match in nctRegex.matches(in: text, range: nsRange) {
                guard let range = Range(match.range, in: text) else { continue }
                let nct = String(text[range]).uppercased()
                let url = "https://clinicaltrials.gov/study/\(nct)"
                if seenURLs.insert(url.lowercased()).inserted {
                    results.append(ReproducibilityArtifact(kind: .clinicalTrial, label: nct, url: url))
                }
            }
        }

        return results
    }
}

// MARK: - 3. Structured Evidence Synthesis Matrix (Related Work & Systematic Review)

public struct EvidenceMatrixRow: Codable, Hashable, Sendable {
    public var researchQuestion: String
    public var method: String
    public var datasetOrCohort: String
    public var keyResult: String
    public var limitations: String

    public init(
        researchQuestion: String = "",
        method: String = "",
        datasetOrCohort: String = "",
        keyResult: String = "",
        limitations: String = ""
    ) {
        self.researchQuestion = researchQuestion
        self.method = method
        self.datasetOrCohort = datasetOrCohort
        self.keyResult = keyResult
        self.limitations = limitations
    }

    public var isEmpty: Bool {
        researchQuestion.isEmpty && method.isEmpty && datasetOrCohort.isEmpty && keyResult.isEmpty && limitations.isEmpty
    }
}

public enum EvidenceMatrixExporter {
    public static func toMarkdown(publications: [Publication]) -> String {
        var lines: [String] = [
            "| Paper | Year | Research Question | Method | Dataset / Cohort | Key Result | Limitations | Code / Data |",
            "| --- | --- | --- | --- | --- | --- | --- | --- |"
        ]
        for pub in publications {
            let cells = [
                "\(pub.primaryAuthorsDisplay) — \(pub.title)",
                pub.yearDisplay,
                pub.evidence.researchQuestion,
                pub.evidence.method,
                pub.evidence.datasetOrCohort,
                pub.evidence.keyResult,
                pub.evidence.limitations,
                pub.artifacts.map(\.kind.rawValue).joined(separator: ", ")
            ].map { $0.replacingOccurrences(of: "|", with: "\\|").replacingOccurrences(of: "\n", with: " ") }
            lines.append("| " + cells.joined(separator: " | ") + " |")
        }
        return lines.joined(separator: "\n")
    }

    public static func toLaTeX(publications: [Publication], caption: String = "Literature Evidence Synthesis") -> String {
        var lines: [String] = [
            "\\begin{table*}[t]",
            "\\centering",
            "\\caption{\(escLaTeX(caption))}",
            "\\begin{tabular}{llllll}",
            "\\toprule",
            "Paper & Year & Method & Dataset / Cohort & Key Result & Limitations \\\\",
            "\\midrule"
        ]
        for pub in publications {
            let cite = "\\cite{\(pub.citekey)}"
            let row = [
                "\(escLaTeX(pub.primaryAuthorsDisplay)) \(cite)",
                escLaTeX(pub.yearDisplay),
                escLaTeX(pub.evidence.method.isEmpty ? "—" : pub.evidence.method),
                escLaTeX(pub.evidence.datasetOrCohort.isEmpty ? "—" : pub.evidence.datasetOrCohort),
                escLaTeX(pub.evidence.keyResult.isEmpty ? "—" : pub.evidence.keyResult),
                escLaTeX(pub.evidence.limitations.isEmpty ? "—" : pub.evidence.limitations)
            ]
            lines.append(row.joined(separator: " & ") + " \\\\")
        }
        lines.append("\\bottomrule")
        lines.append("\\end{tabular}")
        lines.append("\\end{table*}")
        return lines.joined(separator: "\n")
    }

    public static func toCSV(publications: [Publication]) -> String {
        var lines: [String] = ["Citekey,Title,Authors,Year,Venue,Research Question,Method,Dataset / Cohort,Key Result,Limitations,Artifacts"]
        for pub in publications {
            let cols = [
                pub.citekey,
                pub.title,
                pub.allAuthorsDisplay,
                pub.yearDisplay,
                pub.venue,
                pub.evidence.researchQuestion,
                pub.evidence.method,
                pub.evidence.datasetOrCohort,
                pub.evidence.keyResult,
                pub.evidence.limitations,
                pub.artifacts.map(\.url).joined(separator: "; ")
            ].map { csvEscape($0) }
            lines.append(cols.joined(separator: ","))
        }
        return lines.joined(separator: "\n")
    }

    private static func escLaTeX(_ s: String) -> String {
        s.replacingOccurrences(of: "\\", with: "\\textbackslash{}")
            .replacingOccurrences(of: "&", with: "\\&")
            .replacingOccurrences(of: "%", with: "\\%")
            .replacingOccurrences(of: "_", with: "\\_")
            .replacingOccurrences(of: "#", with: "\\#")
            .replacingOccurrences(of: "\n", with: " ")
    }

    private static func csvEscape(_ s: String) -> String {
        let escaped = s.replacingOccurrences(of: "\"", with: "\"\"")
        return "\"\(escaped)\""
    }
}

// MARK: - 4. Citation Lineage Graph Model

public enum CitationNodeRole: String, Sendable {
    case focal
    case reference
    case citedBy
}

public struct CitationGraphNode: Identifiable, Hashable, Sendable {
    public var id: String
    public var title: String
    public var authors: String
    public var year: Int?
    public var citationCount: Int
    public var role: CitationNodeRole
    public var inLibrary: Bool
    public var hasPDF: Bool
    public var doi: String?
    public var openAccessPDFURL: String?

    public init(
        id: String,
        title: String,
        authors: String,
        year: Int? = nil,
        citationCount: Int = 0,
        role: CitationNodeRole,
        inLibrary: Bool = false,
        hasPDF: Bool = false,
        doi: String? = nil,
        openAccessPDFURL: String? = nil
    ) {
        self.id = id
        self.title = title
        self.authors = authors
        self.year = year
        self.citationCount = citationCount
        self.role = role
        self.inLibrary = inLibrary
        self.hasPDF = hasPDF
        self.doi = doi
        self.openAccessPDFURL = openAccessPDFURL
    }
}

// MARK: - 5. Quick Cite Command Formats (LaTeX / Typst / Pandoc)

public enum CiteCommandFormat: String, Codable, CaseIterable, Identifiable, Sendable {
    case latexCite = "LaTeX (\\cite{key})"
    case latexParencite = "BibLaTeX (\\parencite{key})"
    case typst = "Typst (@key)"
    case pandoc = "Pandoc / Quarto ([@key])"

    public var id: String { rawValue }

    public func format(publications: [Publication]) -> String {
        let keys = publications.map(\.citekey).filter { !$0.isEmpty }
        guard !keys.isEmpty else { return "" }
        switch self {
        case .latexCite: return "\\cite{\(keys.joined(separator: ", "))}"
        case .latexParencite: return "\\parencite{\(keys.joined(separator: ", "))}"
        case .typst: return keys.map { "@\($0)" }.joined(separator: " ")
        case .pandoc: return "[\(keys.map { "@\($0)" }.joined(separator: "; "))]"
        }
    }
}

// MARK: - 6. Reading Time Estimation

public enum ReadingTimeEstimator {
    /// Estimates dense scholarly reading minutes (~180 academic words/min, or ~2.2 min/page fallback).
    public static func estimateMinutes(wordCount: Int, pageCount: Int) -> Int {
        if wordCount > 100 {
            return max(1, Int(ceil(Double(wordCount) / 180.0)))
        }
        return max(1, Int(ceil(Double(max(1, pageCount)) * 2.2)))
    }

    public static func remainingMinutes(totalMinutes: Int, currentPage: Int, totalPages: Int) -> Int {
        guard totalPages > 1 else { return totalMinutes }
        let ratio = max(0.0, min(1.0, Double(totalPages - currentPage + 1) / Double(totalPages)))
        return max(1, Int(ceil(Double(totalMinutes) * ratio)))
    }
}

// MARK: - 7. Journal Club & Lab Research Brief Exporter

public enum JournalClubBriefExporter {
    public static func exportMarkdown(
        title: String,
        publications: [Publication],
        notesByPub: [UUID: [ResearchNote]],
        annotationsByPub: [UUID: [PDFAnnotationRecord]],
        style: CitationStyle
    ) -> String {
        var md: [String] = ["# \(title)", "", "*Generated with Scientifica — \(ISO8601DateFormatter().string(from: Date()))*", ""]

        let retracted = publications.filter { $0.integrityStatus.isWarning }
        if !retracted.isEmpty {
            md.append("> **Integrity Notice:** \(retracted.count) paper(s) in this brief carry a retraction or expression-of-concern flag.")
            md.append("")
        }

        if publications.contains(where: { !$0.evidence.isEmpty }) {
            md.append("## Evidence Synthesis Matrix")
            md.append("")
            md.append(EvidenceMatrixExporter.toMarkdown(publications: publications))
            md.append("")
        }

        md.append("## Papers & Notes")
        md.append("")
        for pub in publications {
            md.append("### \(pub.title)")
            md.append("- **Authors:** \(pub.allAuthorsDisplay) (\(pub.yearDisplay))")
            if !pub.venue.isEmpty { md.append("- **Venue:** \(pub.venue)") }
            if let doi = pub.doi { md.append("- **DOI:** https://doi.org/\(doi)") }
            if pub.integrityStatus != .unchecked {
                md.append("- **Integrity:** \(pub.integrityStatus.displayName)\(pub.integrityNote.map { " — \($0)" } ?? "")")
            }
            if !pub.artifacts.isEmpty {
                let links = pub.artifacts.map { "[\($0.kind.rawValue): \($0.label)](\($0.url))" }.joined(separator: " · ")
                md.append("- **Code & Data:** \(links)")
            }
            if !pub.abstractText.isEmpty {
                md.append("")
                md.append(pub.abstractText)
            }
            if let anns = annotationsByPub[pub.id], !anns.isEmpty {
                md.append("")
                md.append("#### Highlighted Excerpts")
                for ann in anns {
                    if !ann.quotedText.isEmpty {
                        md.append("- **p. \(ann.pageIndex + 1):** \"\(ann.quotedText)\"\(ann.comment.isEmpty ? "" : " — *\(ann.comment)*")")
                    }
                }
            }
            if let notes = notesByPub[pub.id], !notes.isEmpty {
                md.append("")
                md.append("#### Research Notes")
                for note in notes {
                    md.append("**\(note.derivedTitle)**")
                    md.append(note.markdownBody)
                }
            }
            md.append("")
        }

        md.append("## Formatted References (\(style.rawValue))")
        md.append("")
        md.append(CitationFormatter.bibliography(for: publications, style: style).plainText)
        return md.joined(separator: "\n")
    }
}
