// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Native Scientific File Extension Inspector for macOS & iOS/iPadOS (1:1 parity with Rust sci_files.rs).

import Foundation

public enum ScientificFileKind: String, Sendable, Codable, CaseIterable {
    case pdf
    case tabular
    case notebook
    case fasta
    case fastq
    case pdb
    case cif
    case chemistry
    case manuscript
    case bibliography
    case xfdf
    case pack
    case unknown
}

public struct ScientificFileSummary: Identifiable, Sendable, Hashable {
    public let id: UUID
    public let filename: String
    public let fileExtension: String
    public let kind: ScientificFileKind
    public let byteSize: Int
    public let headline: String
    public let metrics: [String]
    public let previewText: String

    public init(
        id: UUID = UUID(),
        filename: String,
        fileExtension: String,
        kind: ScientificFileKind,
        byteSize: Int,
        headline: String,
        metrics: [String],
        previewText: String
    ) {
        self.id = id
        self.filename = filename
        self.fileExtension = fileExtension
        self.kind = kind
        self.byteSize = byteSize
        self.headline = headline
        self.metrics = metrics
        self.previewText = previewText
    }
}

public enum ScientificFileInspector {
    public static func detectKind(for filename: String) -> (ext: String, kind: ScientificFileKind) {
        let ext = URL(fileURLWithPath: filename).pathExtension.lowercased()
        let kind: ScientificFileKind
        switch ext {
        case "pdf": kind = .pdf
        case "csv", "tsv": kind = .tabular
        case "ipynb": kind = .notebook
        case "fasta", "fa", "fna", "faa", "ffn": kind = .fasta
        case "fastq", "fq": kind = .fastq
        case "pdb", "ent": kind = .pdb
        case "cif", "mmcif": kind = .cif
        case "sdf", "mol": kind = .chemistry
        case "tex", "ltx", "qmd", "rmd", "typ", "md", "markdown": kind = .manuscript
        case "bib", "bibtex", "ris", "enw", "nbib": kind = .bibliography
        case "xfdf": kind = .xfdf
        case "scientifica-pack": kind = .pack
        default: kind = .unknown
        }
        return (ext, kind)
    }

    public static func inspect(url: URL) throws -> ScientificFileSummary {
        let data = try Data(contentsOf: url)
        return inspect(filename: url.lastPathComponent, data: data)
    }

    public static func inspect(filename: String, data: Data) -> ScientificFileSummary {
        let (ext, kind) = detectKind(for: filename)
        let text = String(data: data, encoding: .utf8) ?? String(decoding: data, as: UTF8.self)
        let preview = String(text.prefix(1200))

        switch kind {
        case .tabular:
            let lines = text.split(whereSeparator: \.isNewline).map(String.init).filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
            let delim: Character = ext == "tsv" ? "\t" : ","
            let headers = lines.first?.split(separator: delim).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) } ?? []
            let rowCount = max(0, lines.count - 1)
            return ScientificFileSummary(
                filename: filename,
                fileExtension: ext,
                kind: kind,
                byteSize: data.count,
                headline: "\(ext.uppercased()) · \(rowCount) rows × \(headers.count) cols",
                metrics: ["Rows: \(rowCount)", "Columns: \(headers.count)", "Headers: \(headers.prefix(6).joined(separator: ", "))"],
                previewText: preview
            )

        case .notebook:
            var codeCount = 0
            var mdCount = 0
            var kernel = "Python 3"
            if let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                if let meta = obj["metadata"] as? [String: Any],
                   let ks = meta["kernelspec"] as? [String: Any],
                   let name = (ks["display_name"] as? String) ?? (ks["name"] as? String) {
                    kernel = name
                }
                if let cells = obj["cells"] as? [[String: Any]] {
                    for c in cells {
                        let ct = c["cell_type"] as? String ?? "code"
                        if ct == "code" { codeCount += 1 }
                        else if ct == "markdown" { mdCount += 1 }
                    }
                }
            }
            return ScientificFileSummary(
                filename: filename,
                fileExtension: ext,
                kind: kind,
                byteSize: data.count,
                headline: "Jupyter (\(kernel)) · \(codeCount + mdCount) cells (\(codeCount) code, \(mdCount) markdown)",
                metrics: ["Kernel: \(kernel)", "Code cells: \(codeCount)", "Markdown cells: \(mdCount)"],
                previewText: preview
            )

        case .fasta, .fastq:
            let lines = text.split(whereSeparator: \.isNewline).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
            var records = 0
            var bases = 0
            var gc = 0
            if kind == .fasta {
                for l in lines {
                    if l.hasPrefix(">") { records += 1 }
                    else if !l.hasPrefix(";") {
                        let up = l.uppercased()
                        bases += up.count
                        gc += up.filter { $0 == "G" || $0 == "C" }.count
                    }
                }
            } else {
                var i = 0
                while i + 3 < lines.count {
                    if lines[i].hasPrefix("@") && lines[i + 2].hasPrefix("+") {
                        records += 1
                        let up = lines[i + 1].uppercased()
                        bases += up.count
                        gc += up.filter { $0 == "G" || $0 == "C" }.count
                        i += 4
                    } else {
                        i += 1
                    }
                }
            }
            let gcPct = bases > 0 ? String(format: "%.1f%%", Double(gc) / Double(bases) * 100.0) : "n/a"
            return ScientificFileSummary(
                filename: filename,
                fileExtension: ext,
                kind: kind,
                byteSize: data.count,
                headline: "\(ext.uppercased()) · \(records) record(s) · \(bases) bp/aa · GC \(gcPct)",
                metrics: ["Records: \(records)", "Total length: \(bases)", "GC%: \(gcPct)"],
                previewText: preview
            )

        case .pdb, .cif:
            let lines = text.split(whereSeparator: \.isNewline).map(String.init)
            var atoms = 0
            var helices = 0
            var sheets = 0
            var ligands = Set<String>()
            for l in lines {
                if l.hasPrefix("ATOM") { atoms += 1 }
                else if l.hasPrefix("HETATM") {
                    atoms += 1
                    if l.count >= 20 {
                        let start = l.index(l.startIndex, offsetBy: 17)
                        let end = l.index(l.startIndex, offsetBy: 20)
                        let lig = String(l[start..<end]).trimmingCharacters(in: .whitespaces)
                        if !lig.isEmpty && lig != "HOH" && lig != "WAT" { ligands.insert(lig) }
                    }
                } else if l.hasPrefix("HELIX") { helices += 1 }
                else if l.hasPrefix("SHEET") { sheets += 1 }
            }
            return ScientificFileSummary(
                filename: filename,
                fileExtension: ext,
                kind: kind,
                byteSize: data.count,
                headline: "\(ext.uppercased()) Structure · \(atoms) atoms · \(helices) helices · \(sheets) sheets",
                metrics: ["Atoms: \(atoms)", "Helices: \(helices)", "Sheets: \(sheets)", "Ligands: \(ligands.sorted().joined(separator: ", "))"],
                previewText: preview
            )

        case .chemistry:
            let blocks = text.components(separatedBy: "$$$$").filter { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
            return ScientificFileSummary(
                filename: filename,
                fileExtension: ext,
                kind: kind,
                byteSize: data.count,
                headline: "\(ext.uppercased()) · \(blocks.count) molecule(s)",
                metrics: ["Molecules: \(blocks.count)"],
                previewText: preview
            )

        case .manuscript:
            let words = text.split { $0.isWhitespace || $0.isNewline }.count
            let statFindings = ResearchIntegrityEngine.runStatCheck(on: text)
            let leaks = ResearchIntegrityEngine.auditDoubleBlind(text: text, customDenyTerms: [])
            return ScientificFileSummary(
                filename: filename,
                fileExtension: ext,
                kind: kind,
                byteSize: data.count,
                headline: "\(ext.uppercased()) Manuscript · \(words) words · \(statFindings.count) statcheck · \(leaks.count) blind alerts",
                metrics: ["Words: \(words)", "statcheck findings: \(statFindings.count)", "Double-blind leaks: \(leaks.count)"],
                previewText: preview
            )

        default:
            return ScientificFileSummary(
                filename: filename,
                fileExtension: ext,
                kind: kind,
                byteSize: data.count,
                headline: "\(filename) (\(data.count) bytes)",
                metrics: ["Size: \(data.count) bytes"],
                previewText: preview
            )
        }
    }
}
