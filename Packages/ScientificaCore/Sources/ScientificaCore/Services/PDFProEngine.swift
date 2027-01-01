// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Native Apple Acrobat Pro & Scientific PDF Pro Engine (macOS 14+ & iOS/iPadOS 17+):
// Powered by Apple PDFKit + CoreGraphics + CoreText + ImageIO (zero third-party dependencies).
// - Canonical rotation-invariant geometry, CropBox mapping & Organize Pages remapping
// - Burn all 13 annotation kinds + ISO 32000 PDFAnnotation objects
// - True irreversible Forensic Rasterized Redaction (200 DPI) + Metadata Sanitization
// - Watermarks (diagonal & tiled), Headers/Footers & Sequential Bates Numbering
// - CropBox Margin Trimming, Interactive AcroForm Inspection/Filling/Flattening
// - Organize Pages (reorder, rotate, delete, duplicate, insert blank), Merge & 300-DPI Figure Snip
// - Scientific Table Extractor (CSV, Markdown, LaTeX booktabs), v1/v2 Text Diff & XFDF/Referee Export

import CoreGraphics
import CoreText
import Foundation
import ImageIO
import PDFKit
import UniformTypeIdentifiers

#if canImport(AppKit)
import AppKit
private typealias PlatformColor = NSColor
#elseif canImport(UIKit)
import UIKit
private typealias PlatformColor = UIColor
#endif

// MARK: - 1. Canonical PDF Coordinate Geometry

public struct PDFNormPoint: Codable, Hashable, Sendable {
    public var x: Double
    public var y: Double
    public init(x: Double, y: Double) {
        self.x = x
        self.y = y
    }
}

public struct PDFPageOperation: Codable, Hashable, Sendable {
    /// 1-indexed source page number, or 0 to insert a blank page
    public var sourcePage: Int
    /// Clockwise rotation delta in degrees (0, 90, 180, 270)
    public var rotateDelta: Int
    public init(sourcePage: Int, rotateDelta: Int = 0) {
        self.sourcePage = sourcePage
        self.rotateDelta = rotateDelta
    }
}

public enum PDFGeometry {
    public static func normalizeAngle(_ deg: Int) -> Int {
        let snapped = ((Int((Double(deg) / 90.0).rounded()) * 90) % 360 + 360) % 360
        return (snapped == 90 || snapped == 180 || snapped == 270) ? snapped : 0
    }

    public static func screenToCanonical(_ pt: PDFNormPoint, viewRotation: Int) -> PDFNormPoint {
        let r = normalizeAngle(viewRotation)
        let x = min(1, max(0, pt.x))
        let y = min(1, max(0, pt.y))
        switch r {
        case 90: return PDFNormPoint(x: y, y: 1 - x)
        case 180: return PDFNormPoint(x: 1 - x, y: 1 - y)
        case 270: return PDFNormPoint(x: 1 - y, y: x)
        default: return PDFNormPoint(x: x, y: y)
        }
    }

    public static func canonicalToScreen(_ pt: PDFNormPoint, viewRotation: Int) -> PDFNormPoint {
        let r = normalizeAngle(viewRotation)
        let x = min(1, max(0, pt.x))
        let y = min(1, max(0, pt.y))
        switch r {
        case 90: return PDFNormPoint(x: 1 - y, y: x)
        case 180: return PDFNormPoint(x: 1 - x, y: 1 - y)
        case 270: return PDFNormPoint(x: y, y: 1 - x)
        default: return PDFNormPoint(x: x, y: y)
        }
    }

    public static func canonicalToScreen(_ rect: NormalizedRect, viewRotation: Int) -> NormalizedRect {
        let p1 = canonicalToScreen(PDFNormPoint(x: rect.x, y: rect.y), viewRotation: viewRotation)
        let p2 = canonicalToScreen(PDFNormPoint(x: rect.x + rect.width, y: rect.y + rect.height), viewRotation: viewRotation)
        let x = min(p1.x, p2.x)
        let y = min(p1.y, p2.y)
        return NormalizedRect(x: x, y: y, width: max(0, max(p1.x, p2.x) - x), height: max(0, max(p1.y, p2.y) - y))
    }

    public static func canonicalToPDFUserPoint(_ pt: PDFNormPoint, cropBox: CGRect, intrinsicRotate: Int) -> CGPoint {
        let rawTL = screenToCanonical(pt, viewRotation: intrinsicRotate)
        return CGPoint(
            x: cropBox.origin.x + CGFloat(rawTL.x) * cropBox.width,
            y: cropBox.origin.y + CGFloat(1.0 - rawTL.y) * cropBox.height
        )
    }

    public static func canonicalToPDFUserRect(_ rect: NormalizedRect, cropBox: CGRect, intrinsicRotate: Int) -> CGRect {
        let p1 = canonicalToPDFUserPoint(PDFNormPoint(x: rect.x, y: rect.y), cropBox: cropBox, intrinsicRotate: intrinsicRotate)
        let p2 = canonicalToPDFUserPoint(PDFNormPoint(x: rect.x + rect.width, y: rect.y + rect.height), cropBox: cropBox, intrinsicRotate: intrinsicRotate)
        let x = min(p1.x, p2.x)
        let y = min(p1.y, p2.y)
        return CGRect(x: x, y: y, width: max(1, max(p1.x, p2.x) - x), height: max(1, max(p1.y, p2.y) - y))
    }

    public static func mergeSelectionRects(_ rects: [NormalizedRect]) -> [NormalizedRect] {
        let valid = rects.filter { $0.width > 0.002 && $0.height > 0.003 }
        if valid.count <= 1 { return valid }
        let sorted = valid.sorted { a, b in
            abs(a.y - b.y) > 0.008 ? a.y < b.y : a.x < b.x
        }
        var merged: [NormalizedRect] = []
        for r in sorted {
            if var prev = merged.last {
                let prevMid = prev.y + prev.height * 0.5
                let rMid = r.y + r.height * 0.5
                let sameLine = abs(prevMid - rMid) <= max(prev.height, r.height) * 0.55
                let horizClose = r.x <= prev.x + prev.width + 0.012 && r.x + r.width >= prev.x - 0.006
                if sameLine && horizClose {
                    let x1 = min(prev.x, r.x)
                    let y1 = min(prev.y, r.y)
                    let x2 = max(prev.x + prev.width, r.x + r.width)
                    let y2 = max(prev.y + prev.height, r.y + r.height)
                    prev = NormalizedRect(x: x1, y: y1, width: x2 - x1, height: y2 - y1)
                    merged[merged.count - 1] = prev
                    continue
                }
            }
            merged.append(r)
        }
        return merged
    }

    public static func parsePageRange(_ input: String, maxPages: Int) -> [Int] {
        guard maxPages > 0 else { return [] }
        let trimmed = input.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if trimmed.isEmpty || trimmed == "all" {
            return Array(1...maxPages)
        }
        var set = Set<Int>()
        let parts = trimmed.components(separatedBy: CharacterSet(charactersIn: ",; \t\n"))
        for part in parts where !part.isEmpty {
            let rangeParts = part.split(separator: "-", maxSplits: 1)
            if rangeParts.count == 2,
               let a = Int(rangeParts[0].trimmingCharacters(in: .whitespaces)),
               let b = Int(rangeParts[1].trimmingCharacters(in: .whitespaces)) {
                let lo = max(1, min(maxPages, min(a, b)))
                let hi = max(1, min(maxPages, max(a, b)))
                for p in lo...hi { set.insert(p) }
            } else if let p = Int(part), (1...maxPages).contains(p) {
                set.insert(p)
            }
        }
        return set.sorted()
    }

    public static func computeCalibratedDistance(
        start: PDFNormPoint,
        end: PDFNormPoint,
        pageWidthPt: Double,
        pageHeightPt: Double,
        unitsPerPt: Double
    ) -> Double {
        let dx = (end.x - start.x) * pageWidthPt
        let dy = (end.y - start.y) * pageHeightPt
        return hypot(dx, dy) * unitsPerPt
    }
}

// MARK: - 2. Scientific Table Extractor (CSV / Markdown / LaTeX booktabs)

public struct PDFTableGlyphBox: Codable, Hashable, Sendable {
    public var text: String
    public var x: Double
    public var y: Double
    public var w: Double
    public var h: Double
    public init(text: String, x: Double, y: Double, w: Double, h: Double) {
        self.text = text; self.x = x; self.y = y; self.w = w; self.h = h
    }
}

public struct PDFExtractedTable: Codable, Hashable, Sendable {
    public var rows: [[String]]
    public var csv: String
    public var markdown: String
    public var latex: String
}

public enum PDFTableExtractor {
    private static func escapeCSV(_ cell: String) -> String {
        if cell.contains(",") || cell.contains("\"") || cell.contains("\n") || cell.contains("\r") {
            return "\"\(cell.replacingOccurrences(of: "\"", with: "\"\""))\""
        }
        return cell
    }

    private static func escapeLaTeX(_ cell: String) -> String {
        var out = ""
        for ch in cell {
            switch ch {
            case "\\": out += "\\textbackslash{}"
            case "&", "%", "$", "#", "_", "{", "}": out += "\\\(ch)"
            case "~": out += "\\textasciitilde{}"
            case "^": out += "\\textasciicircum{}"
            default: out.append(ch)
            }
        }
        return out
    }

    public static func extract(boxes: [PDFTableGlyphBox], region: NormalizedRect) -> PDFExtractedTable {
        let rx2 = region.x + region.width
        let ry2 = region.y + region.height
        let inside = boxes.filter { b in
            guard !b.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return false }
            let cx = b.x + b.w * 0.5
            let cy = b.y + b.h * 0.5
            return cx >= region.x && cx <= rx2 && cy >= region.y && cy <= ry2
        }
        guard !inside.isEmpty else {
            return PDFExtractedTable(rows: [], csv: "", markdown: "", latex: "")
        }
        let sortedY = inside.sorted { $0.y != $1.y ? $0.y < $1.y : $0.x < $1.x }
        let medianH = max(0.008, sortedY[sortedY.count / 2].h)
        let rowTol = max(0.006, medianH * 0.65)

        var rowGroups: [[PDFTableGlyphBox]] = []
        for item in sortedY {
            let mid = item.y + item.h * 0.5
            if var last = rowGroups.last {
                let lastMid = last.reduce(0.0) { $0 + $1.y + $1.h * 0.5 } / Double(last.count)
                if abs(mid - lastMid) <= rowTol {
                    last.append(item)
                    rowGroups[rowGroups.count - 1] = last
                    continue
                }
            }
            rowGroups.append([item])
        }

        struct Span { var text: String; var x1: Double; var x2: Double }
        let wordGapTol = max(0.012, medianH * 1.15)
        let rowSpans: [[Span]] = rowGroups.map { row in
            let ordered = row.sorted { $0.x < $1.x }
            var spans: [Span] = []
            for item in ordered {
                let t = item.text.trimmingCharacters(in: .whitespacesAndNewlines)
                if var prev = spans.last, item.x - prev.x2 <= wordGapTol {
                    prev.text = "\(prev.text) \(t)"
                    prev.x2 = max(prev.x2, item.x + item.w)
                    spans[spans.count - 1] = prev
                } else {
                    spans.append(Span(text: t, x1: item.x, x2: item.x + item.w))
                }
            }
            return spans
        }

        let allLefts = rowSpans.flatMap { $0.map(\.x1) }.sorted()
        let colTol = max(0.025, region.width * 0.045)
        var anchors: [Double] = []
        for lx in allLefts {
            if !anchors.contains(where: { abs($0 - lx) <= colTol }) {
                anchors.append(lx)
            }
        }
        anchors.sort()
        let ncols = max(1, anchors.count)

        let grid: [[String]] = rowSpans.map { spans in
            var row = Array(repeating: "", count: ncols)
            for sp in spans {
                var bestC = 0
                var bestD = Double.infinity
                for (c, ax) in anchors.enumerated() {
                    let d = abs(sp.x1 - ax)
                    if d < bestD { bestD = d; bestC = c }
                }
                row[bestC] = row[bestC].isEmpty ? sp.text : "\(row[bestC]) \(sp.text)"
            }
            return row
        }

        let activeCols = (0..<ncols).filter { c in grid.contains { !$0[c].trimmingCharacters(in: .whitespaces).isEmpty } }
        let rows = grid.map { r in activeCols.map { r[$0] } }
        let csv = rows.map { $0.map(escapeCSV).joined(separator: ",") }.joined(separator: "\n")

        let header = rows.first ?? []
        var mdLines: [String] = []
        if !rows.isEmpty {
            mdLines.append("| \(header.map { $0.replacingOccurrences(of: "|", with: "\\|") }.joined(separator: " | ")) |")
            mdLines.append("| \(header.map { _ in "---" }.joined(separator: " | ")) |")
            for r in rows.dropFirst() {
                mdLines.append("| \(r.map { $0.replacingOccurrences(of: "|", with: "\\|") }.joined(separator: " | ")) |")
            }
        }
        let colSpec = header.enumerated().map { $0.offset == 0 ? "l" : "r" }.joined()
        var latexLines: [String] = []
        if !rows.isEmpty {
            latexLines.append("\\begin{tabular}{\(colSpec)}")
            latexLines.append("\\toprule")
            latexLines.append("\(header.map(escapeLaTeX).joined(separator: " & ")) \\\\")
            latexLines.append("\\midrule")
            for r in rows.dropFirst() {
                latexLines.append("\(r.map(escapeLaTeX).joined(separator: " & ")) \\\\")
            }
            latexLines.append("\\bottomrule")
            latexLines.append("\\end{tabular}")
        }
        return PDFExtractedTable(
            rows: rows,
            csv: csv,
            markdown: mdLines.joined(separator: "\n"),
            latex: latexLines.joined(separator: "\n")
        )
    }
}

// MARK: - 3. Manuscript Revision Diff Engine (v1 vs v2)

public enum PDFDiffOp: String, Codable, Sendable { case equal, insert, delete }

public struct PDFDiffToken: Codable, Hashable, Sendable {
    public var op: PDFDiffOp
    public var text: String
}

public struct PDFChangedNumber: Codable, Hashable, Sendable {
    public var before: String
    public var after: String
}

public struct PDFPageTextDiff: Codable, Hashable, Sendable {
    public var page: Int
    public var tokens: [PDFDiffToken]
    public var insertions: Int
    public var deletions: Int
    public var changedNumbers: [PDFChangedNumber]
}

public enum PDFDiffEngine {
    private static func lcs(_ a: [String], _ b: [String]) -> [PDFDiffToken] {
        let m = a.count, n = b.count
        if m == 0 { return b.map { PDFDiffToken(op: .insert, text: $0) } }
        if n == 0 { return a.map { PDFDiffToken(op: .delete, text: $0) } }
        let rowStride = n + 1
        var dp = Array(repeating: 0, count: (m + 1) * rowStride)
        for i in stride(from: m - 1, through: 0, by: -1) {
            for j in stride(from: n - 1, through: 0, by: -1) {
                if a[i] == b[j] {
                    dp[i * rowStride + j] = dp[(i + 1) * rowStride + (j + 1)] + 1
                } else {
                    dp[i * rowStride + j] = max(dp[(i + 1) * rowStride + j], dp[i * rowStride + (j + 1)])
                }
            }
        }
        var out: [PDFDiffToken] = []
        var i = 0, j = 0
        while i < m && j < n {
            if a[i] == b[j] {
                out.append(PDFDiffToken(op: .equal, text: a[i])); i += 1; j += 1
            } else if dp[(i + 1) * rowStride + j] >= dp[i * rowStride + (j + 1)] {
                out.append(PDFDiffToken(op: .delete, text: a[i])); i += 1
            } else {
                out.append(PDFDiffToken(op: .insert, text: b[j])); j += 1
            }
        }
        while i < m { out.append(PDFDiffToken(op: .delete, text: a[i])); i += 1 }
        while j < n { out.append(PDFDiffToken(op: .insert, text: b[j])); j += 1 }
        return out
    }

    private static func extractNumbers(_ s: String) -> [String] {
        let regex = try? NSRegularExpression(pattern: "\\d+(?:\\.\\d+)?%?")
        let ns = s as NSString
        let matches = regex?.matches(in: s, range: NSRange(location: 0, length: ns.length)) ?? []
        return matches.map { ns.substring(with: $0.range) }
    }

    public static func diffPageText(v1: String, v2: String, page: Int) -> PDFPageTextDiff {
        let a = v1.split(whereSeparator: \.isWhitespace).map(String.init)
        let b = v2.split(whereSeparator: \.isWhitespace).map(String.init)
        var raw: [PDFDiffToken] = []
        if a.count <= 450 && b.count <= 450 {
            raw = lcs(a, b)
        } else {
            let maxLen = max(a.count, b.count)
            var idx = 0
            while idx < maxLen {
                let sa = Array(a[min(idx, a.count)..<min(idx + 300, a.count)])
                let sb = Array(b[min(idx, b.count)..<min(idx + 300, b.count)])
                raw.append(contentsOf: lcs(sa, sb))
                idx += 300
            }
        }

        var tokens: [PDFDiffToken] = []
        var ins = 0, del = 0
        for t in raw {
            if t.op == .insert { ins += 1 } else if t.op == .delete { del += 1 }
            if var prev = tokens.last, prev.op == t.op {
                prev.text += " \(t.text)"
                tokens[tokens.count - 1] = prev
            } else {
                tokens.append(t)
            }
        }

        var changedNumbers: [PDFChangedNumber] = []
        if tokens.count >= 2 {
            for k in 0..<(tokens.count - 1) {
                if tokens[k].op == .delete && tokens[k + 1].op == .insert {
                    let na = extractNumbers(tokens[k].text)
                    let nb = extractNumbers(tokens[k + 1].text)
                    if !na.isEmpty && !nb.isEmpty && na != nb {
                        changedNumbers.append(PDFChangedNumber(
                            before: String(tokens[k].text.prefix(60)),
                            after: String(tokens[k + 1].text.prefix(60))
                        ))
                    }
                }
            }
        }

        return PDFPageTextDiff(page: page, tokens: tokens, insertions: ins, deletions: del, changedNumbers: changedNumbers)
    }

    public static func diffDocuments(v1Data: Data, v2Data: Data) -> [PDFPageTextDiff] {
        guard let d1 = PDFDocument(data: v1Data), let d2 = PDFDocument(data: v2Data) else { return [] }
        let total = max(d1.pageCount, d2.pageCount)
        return (0..<total).map { idx in
            let t1 = idx < d1.pageCount ? (d1.page(at: idx)?.string ?? "") : ""
            let t2 = idx < d2.pageCount ? (d2.page(at: idx)?.string ?? "") : ""
            return diffPageText(v1: t1, v2: t2, page: idx + 1)
        }
    }

    public static func exportSummaryMarkdown(nameA: String, nameB: String, diffs: [PDFPageTextDiff]) -> String {
        let changed = diffs.filter { $0.insertions > 0 || $0.deletions > 0 }
        var lines = [
            "# Manuscript Revision Diff Summary",
            "",
            "- **Baseline (v1):** \(nameA)",
            "- **Revised (v2):** \(nameB)",
            "- **Pages with text edits:** \(changed.count) / \(diffs.count)",
            ""
        ]
        for d in changed {
            lines.append("## Page \(d.page) (+\(d.insertions) / -\(d.deletions) words)")
            lines.append("")
            if !d.changedNumbers.isEmpty {
                lines.append("**Numeric / Statistical Edits:**")
                for n in d.changedNumbers.prefix(12) {
                    lines.append("- `\(n.before)` → `\(n.after)`")
                }
                lines.append("")
            }
        }
        return lines.joined(separator: "\n")
    }
}

// MARK: - 4. Native Apple Binary PDF Pro Engine (PDFKit + CoreGraphics)

public struct PDFMetadataFields: Codable, Hashable, Sendable {
    public var title: String
    public var author: String
    public var subject: String
    public var keywords: String
    public var creator: String
    public var producer: String
    public init(title: String = "", author: String = "", subject: String = "", keywords: String = "", creator: String = "", producer: String = "") {
        self.title = title; self.author = author; self.subject = subject
        self.keywords = keywords; self.creator = creator; self.producer = producer
    }
}

public struct PDFAcroFormFieldInfo: Codable, Hashable, Sendable {
    public var name: String
    public var type: String
    public var value: String
    public var isChecked: Bool
    public var isReadOnly: Bool
}

public struct PDFWatermarkOptions: Codable, Hashable, Sendable {
    public var text: String
    public var opacity: Double
    public var fontSize: Double
    public var angleDegrees: Double
    public var tiled: Bool
    public var pageRange: String
    public init(text: String, opacity: Double = 0.16, fontSize: Double = 46, angleDegrees: Double = 45, tiled: Bool = false, pageRange: String = "all") {
        self.text = text; self.opacity = opacity; self.fontSize = fontSize
        self.angleDegrees = angleDegrees; self.tiled = tiled; self.pageRange = pageRange
    }
}

public struct PDFHeaderFooterBatesOptions: Codable, Hashable, Sendable {
    public var headerLeft: String
    public var headerCenter: String
    public var headerRight: String
    public var footerLeft: String
    public var footerCenter: String
    public var footerRight: String
    public var batesPrefix: String
    public var batesStart: Int
    public var batesDigits: Int
    public var skipFirstPage: Bool
    public var documentTitle: String
    public var pageRange: String
    public init(
        headerLeft: String = "",
        headerCenter: String = "",
        headerRight: String = "",
        footerLeft: String = "",
        footerCenter: String = "Page {page} of {total}",
        footerRight: String = "",
        batesPrefix: String = "STUDY-",
        batesStart: Int = 1,
        batesDigits: Int = 4,
        skipFirstPage: Bool = false,
        documentTitle: String = "",
        pageRange: String = "all"
    ) {
        self.headerLeft = headerLeft; self.headerCenter = headerCenter; self.headerRight = headerRight
        self.footerLeft = footerLeft; self.footerCenter = footerCenter; self.footerRight = footerRight
        self.batesPrefix = batesPrefix; self.batesStart = batesStart; self.batesDigits = batesDigits
        self.skipFirstPage = skipFirstPage; self.documentTitle = documentTitle; self.pageRange = pageRange
    }
}

public struct PDFCropMarginsPct: Codable, Hashable, Sendable {
    public var top: Double
    public var right: Double
    public var bottom: Double
    public var left: Double
    public var pageRange: String
    public init(top: Double = 6, right: Double = 6, bottom: Double = 6, left: Double = 6, pageRange: String = "all") {
        self.top = top; self.right = right; self.bottom = bottom; self.left = left; self.pageRange = pageRange
    }
}

public enum PDFProError: Error, LocalizedError {
    case invalidPDF
    case emptyOutput
    case renderFailed

    public var errorDescription: String? {
        switch self {
        case .invalidPDF: return "Unable to parse PDF binary."
        case .emptyOutput: return "Operation would produce an empty PDF."
        case .renderFailed: return "Failed to render PDF output."
        }
    }
}

public enum PDFProEngine {
    private static func cgColor(for color: AnnotationColor, alpha: CGFloat = 1.0) -> CGColor {
        let (r, g, b): (CGFloat, CGFloat, CGFloat) = switch color {
        case .amber: (0.96, 0.62, 0.04)
        case .teal: (0.08, 0.72, 0.65)
        case .coral: (0.86, 0.15, 0.15)
        case .indigo: (0.11, 0.27, 0.49)
        case .sage: (0.06, 0.72, 0.51)
        }
        return CGColor(srgbRed: r, green: g, blue: b, alpha: alpha)
    }

    private static func platformColor(for color: AnnotationColor, alpha: CGFloat = 1.0) -> PlatformColor {
        let cg = cgColor(for: color, alpha: alpha)
        #if canImport(AppKit)
        return NSColor(cgColor: cg) ?? NSColor.systemYellow
        #else
        return UIColor(cgColor: cg)
        #endif
    }

    /// Generates a real multi-page PDF binary via CoreGraphics (useful for standalone reports and tests).
    public static func createMinimalPDF(title: String = "", author: String = "", pageTexts: [String]) throws -> Data {
        let texts = pageTexts.isEmpty ? [""] : pageTexts
        let data = NSMutableData()
        var mediaBox = CGRect(x: 0, y: 0, width: 612, height: 792)
        var aux: [CFString: Any] = [:]
        if !title.isEmpty { aux[kCGPDFContextTitle] = title }
        if !author.isEmpty { aux[kCGPDFContextAuthor] = author }
        aux[kCGPDFContextCreator] = "Scientifica"

        guard let consumer = CGDataConsumer(data: data as CFMutableData),
              let ctx = CGContext(consumer: consumer, mediaBox: &mediaBox, aux as CFDictionary) else {
            throw PDFProError.renderFailed
        }

        let font = CTFontCreateWithName("Helvetica" as CFString, 12, nil)
        for text in texts {
            ctx.beginPDFPage(nil)
            drawCTString(text, in: ctx, at: CGPoint(x: 54, y: 720), font: font, color: CGColor(gray: 0.08, alpha: 1))
            ctx.endPDFPage()
        }
        ctx.closePDF()
        return data as Data
    }

    private static func drawCTString(
        _ string: String,
        in ctx: CGContext,
        at point: CGPoint,
        font: CTFont,
        color: CGColor,
        angleDegrees: CGFloat = 0
    ) {
        let attrs: [CFString: Any] = [
            kCTFontAttributeName: font,
            kCTForegroundColorAttributeName: color
        ]
        let attrStr = CFAttributedStringCreate(nil, string as CFString, attrs as CFDictionary)!
        let line = CTLineCreateWithAttributedString(attrStr)
        ctx.saveGState()
        ctx.translateBy(x: point.x, y: point.y)
        if angleDegrees != 0 {
            ctx.rotate(by: angleDegrees * .pi / 180.0)
        }
        ctx.textPosition = .zero
        CTLineDraw(line, ctx)
        ctx.restoreGState()
    }

    private static func ctLineWidth(_ string: String, font: CTFont) -> CGFloat {
        let attrs: [CFString: Any] = [kCTFontAttributeName: font]
        let attrStr = CFAttributedStringCreate(nil, string as CFString, attrs as CFDictionary)!
        let line = CTLineCreateWithAttributedString(attrStr)
        return CGFloat(CTLineGetTypographicBounds(line, nil, nil, nil))
    }

    /// Burns all 13 Acrobat Pro / Scientific PDF Pro annotation kinds natively into a PDF binary.
    public static func exportAnnotatedPDF(data: Data, annotations: [PDFAnnotationRecord]) throws -> Data {
        guard let doc = PDFDocument(data: data) else { throw PDFProError.invalidPDF }
        for ann in annotations {
            guard let page = doc.page(at: ann.pageIndex) else { continue }
            let cropBox = page.bounds(for: .cropBox)
            let rot = page.rotation
            let color = platformColor(for: ann.color, alpha: 0.9)

            let targetRects = ann.rects.isEmpty
                ? [NormalizedRect(x: 0.1, y: 0.15, width: 0.25, height: 0.04)]
                : ann.rects

            for norm in targetRects {
                let bounds = PDFGeometry.canonicalToPDFUserRect(norm, cropBox: cropBox, intrinsicRotate: rot)
                let subtype: PDFAnnotationSubtype = switch ann.kind {
                case .highlight, .areaHighlight: .highlight
                case .underline, .squiggly: .underline
                case .strikethrough: .strikeOut
                case .ink: .ink
                case .line, .arrow, .measure: .line
                case .rect, .areaCrop: .square
                case .ellipse: .circle
                case .note: .text
                case .text: .freeText
                case .stamp: .stamp
                case .redaction: PDFAnnotationSubtype(rawValue: "Redact")
                case .signature: .stamp
                }
                let pdfAnn = PDFAnnotation(bounds: bounds, forType: subtype, withProperties: nil)
                pdfAnn.color = ann.kind == .redaction
                    ? platformColor(for: .coral, alpha: 1.0)
                    : color
                if !ann.comment.isEmpty {
                    pdfAnn.contents = ann.comment
                } else if !ann.quotedText.isEmpty {
                    pdfAnn.contents = ann.quotedText
                }
                if ann.kind == .text || ann.kind == .stamp {
                    pdfAnn.contents = ann.comment.isEmpty ? ann.quotedText : ann.comment
                }
                page.addAnnotation(pdfAnn)
            }
        }
        guard let out = doc.dataRepresentation() else { throw PDFProError.renderFailed }
        return out
    }

    /// True Irreversible Forensic Redaction:
    /// Rasterizes redacted pages at `dpi` (default 200 DPI), paints opaque black boxes directly
    /// over pixel data (destroying all underlying text operators), and strips PDF metadata.
    public static func applyForensicRedactions(
        data: Data,
        redactionsByPage: [Int: [NormalizedRect]],
        dpi: CGFloat = 200,
        stripMetadata: Bool = true
    ) throws -> Data {
        guard let provider = CGDataProvider(data: data as CFData),
              let cgDoc = CGPDFDocument(provider),
              cgDoc.numberOfPages > 0 else { throw PDFProError.invalidPDF }
        let outData = NSMutableData()
        guard let consumer = CGDataConsumer(data: outData as CFMutableData) else { throw PDFProError.renderFailed }

        var defaultBox = CGRect(x: 0, y: 0, width: 612, height: 792)
        guard let outCtx = CGContext(consumer: consumer, mediaBox: &defaultBox, nil) else {
            throw PDFProError.renderFailed
        }

        let scale = dpi / 72.0
        for p in 1...cgDoc.numberOfPages {
            guard let page = cgDoc.page(at: p) else { continue }
            let box = effectiveVisualBox(for: page)
            let boxes = redactionsByPage[p] ?? []
            var pageBox = CGRect(origin: .zero, size: box.size)
            let boxData = Data(bytes: &pageBox, count: MemoryLayout<CGRect>.size)
            outCtx.beginPDFPage([kCGPDFContextMediaBox: boxData] as CFDictionary)

            if boxes.isEmpty {
                drawUprightPDFPage(page, into: outCtx, targetRect: pageBox)
            } else {
                // Rasterize to flat RGB bitmap so ZERO text operators survive on redacted pages!
                let maxPixels: CGFloat = 16_000_000
                let rawPixels = (box.width * scale) * (box.height * scale)
                let effScale = rawPixels > maxPixels ? scale * sqrt(maxPixels / rawPixels) : scale
                let pxW = max(1, Int(box.width * effScale))
                let pxH = max(1, Int(box.height * effScale))
                guard let cs = CGColorSpace(name: CGColorSpace.sRGB),
                      let bmp = CGContext(
                        data: nil,
                        width: pxW,
                        height: pxH,
                        bitsPerComponent: 8,
                        bytesPerRow: 0,
                        space: cs,
                        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
                      ) else {
                    outCtx.endPDFPage()
                    outCtx.closePDF()
                    throw PDFProError.renderFailed
                }
                bmp.setFillColor(CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 1))
                bmp.fill(CGRect(x: 0, y: 0, width: pxW, height: pxH))
                drawUprightPDFPage(page, into: bmp, targetRect: CGRect(x: 0, y: 0, width: pxW, height: pxH))

                bmp.setFillColor(CGColor(srgbRed: 0.03, green: 0.03, blue: 0.04, alpha: 1))
                for nr in boxes {
                    let rx = CGFloat(nr.x) * CGFloat(pxW)
                    let ry = CGFloat(1.0 - nr.y - nr.height) * CGFloat(pxH)
                    let rw = max(4, CGFloat(nr.width) * CGFloat(pxW))
                    let rh = max(4, CGFloat(nr.height) * CGFloat(pxH))
                    bmp.fill(CGRect(x: rx, y: ry, width: rw, height: rh))
                }
                guard let img = bmp.makeImage() else {
                    outCtx.endPDFPage()
                    outCtx.closePDF()
                    throw PDFProError.renderFailed
                }
                outCtx.draw(img, in: pageBox)
            }
            outCtx.endPDFPage()
        }
        outCtx.closePDF()

        let raw = outData as Data
        if stripMetadata {
            return (try? updateMetadata(data: raw, fields: PDFMetadataFields(), sanitizeForDoubleBlind: true)) ?? raw
        }
        return raw
    }

    /// Stamps diagonal or tiled watermarks onto selected pages using CoreGraphics vector drawing.
    public static func applyWatermark(data: Data, options: PDFWatermarkOptions) throws -> Data {
        let clean = options.text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else { throw PDFProError.renderFailed }
        guard let provider = CGDataProvider(data: data as CFData),
              let cgDoc = CGPDFDocument(provider) else { throw PDFProError.invalidPDF }
        let targets = Set(PDFGeometry.parsePageRange(options.pageRange, maxPages: cgDoc.numberOfPages))

        let outData = NSMutableData()
        guard let consumer = CGDataConsumer(data: outData as CFMutableData) else { throw PDFProError.renderFailed }
        var defaultBox = CGRect(x: 0, y: 0, width: 612, height: 792)
        guard let ctx = CGContext(consumer: consumer, mediaBox: &defaultBox, nil) else { throw PDFProError.renderFailed }

        let font = CTFontCreateWithName("Helvetica-Bold" as CFString, CGFloat(max(14, min(96, options.fontSize))), nil)
        let tiledFont = CTFontCreateWithName("Helvetica-Bold" as CFString, CGFloat(max(10, min(64, options.fontSize * 0.65))), nil)
        let color = CGColor(srgbRed: 0.45, green: 0.12, blue: 0.12, alpha: CGFloat(max(0.05, min(0.8, options.opacity))))
        let angle = CGFloat(options.angleDegrees)
        guard cgDoc.numberOfPages > 0 else { throw PDFProError.invalidPDF }
        for p in 1...cgDoc.numberOfPages {
            guard let page = cgDoc.page(at: p) else { continue }
            let box = effectiveVisualBox(for: page)
            var pageBox = CGRect(origin: .zero, size: box.size)
            let boxData = Data(bytes: &pageBox, count: MemoryLayout<CGRect>.size)
            ctx.beginPDFPage([kCGPDFContextMediaBox: boxData] as CFDictionary)
            drawUprightPDFPage(page, into: ctx, targetRect: pageBox)

            if targets.contains(p) {
                if options.tiled {
                    let tw = ctLineWidth(clean, font: tiledFont)
                    let stepX = max(160, tw * 1.35)
                    let stepY = max(140, CGFloat(options.fontSize) * 3.2)
                    var x: CGFloat = 24
                    while x < box.width {
                        var y: CGFloat = 48
                        while y < box.height {
                            drawCTString(clean, in: ctx, at: CGPoint(x: x, y: y), font: tiledFont, color: color, angleDegrees: angle)
                            y += stepY
                        }
                        x += stepX
                    }
                } else {
                    let tw = ctLineWidth(clean, font: font)
                    let rad = angle * .pi / 180.0
                    let cx = box.width * 0.5
                    let cy = box.height * 0.5
                    let pt = CGPoint(x: cx - (tw * 0.5) * cos(rad), y: cy - (tw * 0.5) * sin(rad))
                    drawCTString(clean, in: ctx, at: pt, font: font, color: color, angleDegrees: angle)
                }
            }
            ctx.endPDFPage()
        }
        ctx.closePDF()
        return outData as Data
    }

    /// Stamps Headers, Footers, and sequential Bates Numbers (`STUDY-0001`) onto selected pages.
    public static func applyHeaderFooterAndBates(data: Data, options: PDFHeaderFooterBatesOptions) throws -> Data {
        guard let provider = CGDataProvider(data: data as CFData),
              let cgDoc = CGPDFDocument(provider) else { throw PDFProError.invalidPDF }
        let total = cgDoc.numberOfPages
        let targets = Set(PDFGeometry.parsePageRange(options.pageRange, maxPages: total))
        let outData = NSMutableData()
        guard let consumer = CGDataConsumer(data: outData as CFMutableData) else { throw PDFProError.renderFailed }
        var defaultBox = CGRect(x: 0, y: 0, width: 612, height: 792)
        guard let ctx = CGContext(consumer: consumer, mediaBox: &defaultBox, nil) else { throw PDFProError.renderFailed }

        let font = CTFontCreateWithName("Helvetica" as CFString, 9, nil)
        let color = CGColor(srgbRed: 0.22, green: 0.25, blue: 0.30, alpha: 1)
        let today = ISO8601DateFormatter().string(from: Date()).prefix(10)
        var batesCounter = options.batesStart

        func expand(_ tpl: String, pageNum: Int) -> String {
            tpl
                .replacingOccurrences(of: "{page}", with: "\(pageNum)")
                .replacingOccurrences(of: "{total}", with: "\(total)")
                .replacingOccurrences(of: "{date}", with: String(today))
                .replacingOccurrences(of: "{title}", with: options.documentTitle)
                .trimmingCharacters(in: .whitespaces)
        }

        guard total > 0 else { throw PDFProError.invalidPDF }
        for p in 1...total {
            guard let page = cgDoc.page(at: p) else { continue }
            let box = effectiveVisualBox(for: page)
            var pageBox = CGRect(origin: .zero, size: box.size)
            let boxData = Data(bytes: &pageBox, count: MemoryLayout<CGRect>.size)
            ctx.beginPDFPage([kCGPDFContextMediaBox: boxData] as CFDictionary)
            drawUprightPDFPage(page, into: ctx, targetRect: pageBox)

            if targets.contains(p) && !(options.skipFirstPage && p == 1) {
                let bates = options.batesPrefix.isEmpty
                    ? ""
                    : "\(options.batesPrefix)\(String(format: "%0\(max(1, options.batesDigits))d", batesCounter))"
                if !bates.isEmpty { batesCounter += 1 }

                let hL = expand(options.headerLeft, pageNum: p)
                let hC = expand(options.headerCenter, pageNum: p)
                let hR = expand(options.headerRight, pageNum: p)
                let fL = expand(options.footerLeft, pageNum: p)
                let fC = expand(options.footerCenter, pageNum: p)
                let baseFR = expand(options.footerRight, pageNum: p)
                let fR = bates.isEmpty ? baseFR : (baseFR.isEmpty ? bates : "\(baseFR)  \(bates)")

                let headerY = box.height - 22
                let footerY: CGFloat = 14
                let marginX: CGFloat = 32

                func draw(_ str: String, y: CGFloat, align: Int) {
                    guard !str.isEmpty else { return }
                    let w = ctLineWidth(str, font: font)
                    let x: CGFloat = align == 0 ? marginX : (align == 1 ? (box.width - w) * 0.5 : box.width - marginX - w)
                    drawCTString(str, in: ctx, at: CGPoint(x: x, y: y), font: font, color: color)
                }
                draw(hL, y: headerY, align: 0)
                draw(hC, y: headerY, align: 1)
                draw(hR, y: headerY, align: 2)
                draw(fL, y: footerY, align: 0)
                draw(fC, y: footerY, align: 1)
                draw(fR, y: footerY, align: 2)
            }
            ctx.endPDFPage()
        }
        ctx.closePDF()
        return outData as Data
    }

    /// Trims PDF page margins cleanly via standard PDFKit `.cropBox`.
    public static func cropMargins(data: Data, margins: PDFCropMarginsPct) throws -> Data {
        guard let doc = PDFDocument(data: data) else { throw PDFProError.invalidPDF }
        let targets = Set(PDFGeometry.parsePageRange(margins.pageRange, maxPages: doc.pageCount))
        let tf = CGFloat(min(35, max(0, margins.top)) / 100.0)
        let rf = CGFloat(min(35, max(0, margins.right)) / 100.0)
        let bf = CGFloat(min(35, max(0, margins.bottom)) / 100.0)
        let lf = CGFloat(min(35, max(0, margins.left)) / 100.0)

        for p in 1...doc.pageCount where targets.contains(p) {
            guard let page = doc.page(at: p - 1) else { continue }
            let cb = page.bounds(for: .cropBox)
            let nx = cb.origin.x + cb.width * lf
            let ny = cb.origin.y + cb.height * bf
            let nw = max(72, cb.width * (1 - lf - rf))
            let nh = max(72, cb.height * (1 - tf - bf))
            page.setBounds(CGRect(x: nx, y: ny, width: nw, height: nh), for: .cropBox)
        }
        guard let out = doc.dataRepresentation() else { throw PDFProError.renderFailed }
        return out
    }

    public static func readMetadata(data: Data) throws -> PDFMetadataFields {
        guard let doc = PDFDocument(data: data) else { throw PDFProError.invalidPDF }
        let attrs = doc.documentAttributes ?? [:]
        let kwList = (attrs[PDFDocumentAttribute.keywordsAttribute] as? [String])?.joined(separator: ", ")
            ?? (attrs[PDFDocumentAttribute.keywordsAttribute] as? String) ?? ""
        return PDFMetadataFields(
            title: (attrs[PDFDocumentAttribute.titleAttribute] as? String) ?? "",
            author: (attrs[PDFDocumentAttribute.authorAttribute] as? String) ?? "",
            subject: (attrs[PDFDocumentAttribute.subjectAttribute] as? String) ?? "",
            keywords: kwList,
            creator: (attrs[PDFDocumentAttribute.creatorAttribute] as? String) ?? "",
            producer: (attrs[PDFDocumentAttribute.producerAttribute] as? String) ?? ""
        )
    }

    public static func updateMetadata(
        data: Data,
        fields: PDFMetadataFields,
        sanitizeForDoubleBlind: Bool = false
    ) throws -> Data {
        guard let doc = PDFDocument(data: data) else { throw PDFProError.invalidPDF }
        if sanitizeForDoubleBlind {
            doc.documentAttributes = [
                PDFDocumentAttribute.titleAttribute: "",
                PDFDocumentAttribute.authorAttribute: "",
                PDFDocumentAttribute.subjectAttribute: "",
                PDFDocumentAttribute.keywordsAttribute: [String](),
                PDFDocumentAttribute.creatorAttribute: "",
                PDFDocumentAttribute.producerAttribute: ""
            ]
        } else {
            let kws = fields.keywords.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
            doc.documentAttributes = [
                PDFDocumentAttribute.titleAttribute: fields.title,
                PDFDocumentAttribute.authorAttribute: fields.author,
                PDFDocumentAttribute.subjectAttribute: fields.subject,
                PDFDocumentAttribute.keywordsAttribute: kws,
                PDFDocumentAttribute.creatorAttribute: fields.creator,
                PDFDocumentAttribute.producerAttribute: fields.producer
            ]
        }
        guard let out = doc.dataRepresentation() else { throw PDFProError.renderFailed }
        return out
    }

    public static func inspectAcroFormFields(data: Data) throws -> [PDFAcroFormFieldInfo] {
        guard let doc = PDFDocument(data: data) else { throw PDFProError.invalidPDF }
        var fields: [PDFAcroFormFieldInfo] = []
        for idx in 0..<doc.pageCount {
            guard let page = doc.page(at: idx) else { continue }
            for ann in page.annotations where ann.type == "Widget" {
                guard let name = ann.fieldName, !name.isEmpty else { continue }
                let subtype = ann.widgetFieldType
                let typeStr = subtype == .button ? "checkbox" : (subtype == .choice ? "dropdown" : "text")
                fields.append(PDFAcroFormFieldInfo(
                    name: name,
                    type: typeStr,
                    value: ann.widgetStringValue ?? "",
                    isChecked: ann.buttonWidgetState == .onState,
                    isReadOnly: ann.isReadOnly
                ))
            }
        }
        return fields
    }

    public static func fillAcroForm(data: Data, values: [String: String], checked: [String: Bool] = [:], flatten: Bool = false) throws -> Data {
        guard let doc = PDFDocument(data: data) else { throw PDFProError.invalidPDF }
        for idx in 0..<doc.pageCount {
            guard let page = doc.page(at: idx) else { continue }
            for ann in page.annotations where ann.type == "Widget" && !ann.isReadOnly {
                guard let name = ann.fieldName else { continue }
                if let val = values[name] {
                    ann.widgetStringValue = val
                }
                if let chk = checked[name] {
                    ann.buttonWidgetState = chk ? .onState : .offState
                }
                if flatten {
                    ann.isReadOnly = true
                }
            }
        }
        guard let out = doc.dataRepresentation() else { throw PDFProError.renderFailed }
        return out
    }

    /// Reorders, rotates, deletes, duplicates, or inserts blank pages (`sourcePage == 0`).
    public static func organizePages(data: Data, operations: [PDFPageOperation]) throws -> Data {
        guard !operations.isEmpty else { throw PDFProError.emptyOutput }
        guard let src = PDFDocument(data: data) else { throw PDFProError.invalidPDF }
        let out = PDFDocument()
        let blankPDFData = try createMinimalPDF(pageTexts: [""])
        let blankDoc = PDFDocument(data: blankPDFData)

        for op in operations {
            if op.sourcePage == 0 {
                if let blankPage = blankDoc?.page(at: 0)?.copy() as? PDFPage {
                    blankPage.rotation = PDFGeometry.normalizeAngle(op.rotateDelta)
                    out.insert(blankPage, at: out.pageCount)
                }
                continue
            }
            let idx = op.sourcePage - 1
            guard idx >= 0 && idx < src.pageCount,
                  let copied = src.page(at: idx)?.copy() as? PDFPage else { continue }
            let delta = PDFGeometry.normalizeAngle(op.rotateDelta)
            if delta != 0 {
                copied.rotation = PDFGeometry.normalizeAngle(copied.rotation + delta)
            }
            out.insert(copied, at: out.pageCount)
        }
        guard out.pageCount > 0, let result = out.dataRepresentation() else { throw PDFProError.renderFailed }
        return result
    }

    public static func mergePDFs(_ buffers: [Data]) throws -> Data {
        guard !buffers.isEmpty else { throw PDFProError.emptyOutput }
        let out = PDFDocument()
        for buf in buffers {
            guard let doc = PDFDocument(data: buf) else { throw PDFProError.invalidPDF }
            for i in 0..<doc.pageCount {
                if let page = doc.page(at: i)?.copy() as? PDFPage {
                    out.insert(page, at: out.pageCount)
                }
            }
        }
        guard out.pageCount > 0, let result = out.dataRepresentation() else { throw PDFProError.renderFailed }
        return result
    }

    /// Renders a cropped figure region from a PDF page at 300 DPI PNG via CoreGraphics + ImageIO.
    public static func renderHighDPISnipPNG(
        data: Data,
        pageIndex: Int,
        normalizedRect: NormalizedRect = NormalizedRect(x: 0, y: 0, width: 1, height: 1),
        dpi: CGFloat = 300
    ) throws -> Data {
        guard let provider = CGDataProvider(data: data as CFData),
              let cgDoc = CGPDFDocument(provider),
              let page = cgDoc.page(at: pageIndex + 1) else { throw PDFProError.invalidPDF }
        let box = effectiveVisualBox(for: page)
        let scale = dpi / 72.0
        let cropX = CGFloat(normalizedRect.x) * box.width
        let cropY = CGFloat(1.0 - normalizedRect.y - normalizedRect.height) * box.height
        let cropW = max(8, CGFloat(normalizedRect.width) * box.width)
        let cropH = max(8, CGFloat(normalizedRect.height) * box.height)
        let pxW = max(1, Int(cropW * scale))
        let pxH = max(1, Int(cropH * scale))

        guard let cs = CGColorSpace(name: CGColorSpace.sRGB),
              let ctx = CGContext(
                data: nil, width: pxW, height: pxH, bitsPerComponent: 8, bytesPerRow: 0,
                space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
              ) else { throw PDFProError.renderFailed }
        ctx.setFillColor(CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 1))
        ctx.fill(CGRect(x: 0, y: 0, width: pxW, height: pxH))
        let fullRect = CGRect(x: -cropX * scale, y: -cropY * scale, width: box.width * scale, height: box.height * scale)
        drawUprightPDFPage(page, into: ctx, targetRect: fullRect)

        guard let img = ctx.makeImage() else { throw PDFProError.renderFailed }
        let out = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(out as CFMutableData, UTType.png.identifier as CFString, 1, nil) else {
            throw PDFProError.renderFailed
        }
        CGImageDestinationAddImage(dest, img, nil)
        guard CGImageDestinationFinalize(dest) else { throw PDFProError.renderFailed }
        return out as Data
    }

    /// Embeds a transparent PNG signature image onto the chosen 0-indexed PDF page via CoreGraphics.
    public static func embedSignaturePNG(
        data: Data,
        pngData: Data,
        pageIndex: Int,
        normalizedRect: NormalizedRect = NormalizedRect(x: 0.58, y: 0.80, width: 0.26, height: 0.08)
    ) throws -> Data {
        guard let provider = CGDataProvider(data: data as CFData),
              let cgDoc = CGPDFDocument(provider),
              let imgSource = CGImageSourceCreateWithData(pngData as CFData, nil),
              let cgImg = CGImageSourceCreateImageAtIndex(imgSource, 0, nil) else {
            throw PDFProError.invalidPDF
        }
        let outData = NSMutableData()
        guard let consumer = CGDataConsumer(data: outData as CFMutableData) else { throw PDFProError.renderFailed }
        var defaultBox = CGRect(x: 0, y: 0, width: 612, height: 792)
        guard let ctx = CGContext(consumer: consumer, mediaBox: &defaultBox, nil) else { throw PDFProError.renderFailed }

        guard cgDoc.numberOfPages > 0 else { throw PDFProError.invalidPDF }
        for p in 1...cgDoc.numberOfPages {
            guard let page = cgDoc.page(at: p) else { continue }
            let box = effectiveVisualBox(for: page)
            var pageBox = CGRect(origin: .zero, size: box.size)
            let boxData = Data(bytes: &pageBox, count: MemoryLayout<CGRect>.size)
            ctx.beginPDFPage([kCGPDFContextMediaBox: boxData] as CFDictionary)
            drawUprightPDFPage(page, into: ctx, targetRect: pageBox)

            if p - 1 == pageIndex {
                let target = CGRect(
                    x: CGFloat(normalizedRect.x) * box.width,
                    y: CGFloat(1.0 - normalizedRect.y - normalizedRect.height) * box.height,
                    width: max(24, CGFloat(normalizedRect.width) * box.width),
                    height: max(12, CGFloat(normalizedRect.height) * box.height)
                )
                ctx.draw(cgImg, in: target)
            }
            ctx.endPDFPage()
        }
        ctx.closePDF()
        return outData as Data
    }

    /// Extracts plain text for every page (1-indexed) for live in-PDF statcheck & double-blind audit.
    public static func extractAllPagesText(data: Data) -> [(page: Int, text: String)] {
        guard let doc = PDFDocument(data: data) else { return [] }
        return (0..<doc.pageCount).map { idx in
            (page: idx + 1, text: doc.page(at: idx)?.string ?? "")
        }
    }

    /// Acrobat Pro Bulk Search & Redact: locates exact top-left canonical bounding rects across all pages
    /// for every occurrence of any search term, ready for `applyForensicRedactions`.
    public static func findMatchRedactionRects(data: Data, terms: [String]) -> [Int: [NormalizedRect]] {
        guard let doc = PDFDocument(data: data) else { return [:] }
        let clean = terms.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { $0.count >= 2 }
        guard !clean.isEmpty else { return [:] }
        var map: [Int: [NormalizedRect]] = [:]
        for term in clean {
            let matches = doc.findString(term, withOptions: [.caseInsensitive])
            for sel in matches {
                for page in sel.pages {
                    let pageIdx = doc.index(for: page)
                    guard pageIdx >= 0 else { continue }
                    let box = page.bounds(for: .cropBox)
                    guard box.width > 1, box.height > 1 else { continue }
                    let b = sel.bounds(for: page)
                    let x = max(0.0, min(0.99, Double((b.minX - box.minX) / box.width) - 0.003))
                    let y = max(0.0, min(0.99, Double((box.maxY - b.maxY) / box.height) - 0.002))
                    let w = min(1.0 - x, max(0.01, Double(b.width / box.width) + 0.006))
                    let h = min(1.0 - y, max(0.008, Double(b.height / box.height) + 0.005))
                    map[pageIdx + 1, default: []].append(NormalizedRect(x: x, y: y, width: w, height: h))
                }
            }
        }
        return map
    }

    /// Splits a PDF into standalone single-page PDF binaries (`(1BasedPage, Data)`).
    public static func splitPages(data: Data) throws -> [(page: Int, data: Data)] {
        guard let doc = PDFDocument(data: data), doc.pageCount > 0 else { throw PDFProError.invalidPDF }
        var out: [(page: Int, data: Data)] = []
        for p in 1...doc.pageCount {
            let single = try organizePages(data: data, operations: [PDFPageOperation(sourcePage: p, rotateDelta: 0)])
            out.append((page: p, data: single))
        }
        return out
    }

    /// Extracts tabular rows from a native `PDFPage` into CSV, Markdown & LaTeX `booktabs`.
    public static func extractTableFromPage(data: Data, pageIndex: Int) -> PDFExtractedTable {
        guard let doc = PDFDocument(data: data), let page = doc.page(at: pageIndex) else {
            return PDFExtractedTable(rows: [], csv: "", markdown: "", latex: "")
        }
        let box = page.bounds(for: .cropBox)
        guard box.width > 1, box.height > 1 else {
            return PDFExtractedTable(rows: [], csv: "", markdown: "", latex: "")
        }
        var glyphBoxes: [PDFTableGlyphBox] = []
        if let fullSel = page.selection(for: box) {
            for lineSel in fullSel.selectionsByLine() {
                guard let lineText = lineSel.string?.trimmingCharacters(in: .whitespacesAndNewlines), !lineText.isEmpty else { continue }
                let lb = lineSel.bounds(for: page)
                let yNorm = max(0, min(1, Double((box.maxY - lb.maxY) / box.height)))
                let hNorm = max(0.005, Double(lb.height / box.height))
                // Split columns on tabs or 2+ spaces
                let cols = lineText.components(separatedBy: "\t").flatMap { seg -> [String] in
                    let parts = seg.replacingOccurrences(of: "  ", with: "\u{1F}").components(separatedBy: "\u{1F}")
                    return parts.map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
                }
                let colCount = max(1, cols.count)
                for (cIdx, cell) in cols.enumerated() {
                    let xNorm = Double(cIdx) / Double(colCount) * 0.9 + 0.04
                    let wNorm = 0.85 / Double(colCount)
                    glyphBoxes.append(PDFTableGlyphBox(text: cell, x: xNorm, y: yNorm, w: wNorm, h: hNorm))
                }
            }
        }
        return PDFTableExtractor.extract(boxes: glyphBoxes, region: NormalizedRect(x: 0, y: 0, width: 1, height: 1))
    }

    /// Imports standard Adobe Acrobat / Zotero / Scientifica XFDF XML back into canonical `PDFAnnotationRecord`s.
    public static func importAnnotationsXFDF(
        xml: String,
        attachmentID: UUID,
        publicationID: UUID
    ) -> [PDFAnnotationRecord] {
        func unesc(_ s: String) -> String {
            s.replacingOccurrences(of: "&quot;", with: "\"")
                .replacingOccurrences(of: "&gt;", with: ">")
                .replacingOccurrences(of: "&lt;", with: "<")
                .replacingOccurrences(of: "&amp;", with: "&")
        }
        func attr(_ attrs: String, _ name: String) -> String? {
            guard let re = try? NSRegularExpression(pattern: "\\b\(name)=\"([^\"]*)\"", options: .caseInsensitive) else { return nil }
            let ns = attrs as NSString
            guard let m = re.firstMatch(in: attrs, range: NSRange(location: 0, length: ns.length)) else { return nil }
            return unesc(ns.substring(with: m.range(at: 1)))
        }
        func mapColor(_ hex: String?) -> AnnotationColor {
            let h = (hex ?? "").lowercased()
            if h.contains("059669") || h.contains("10b981") { return .sage }
            if h.contains("14b8a6") { return .teal }
            if h.contains("1c447c") || h.contains("3b82f6") || h.contains("6366f1") { return .indigo }
            if h.contains("b91c1c") || h.contains("ef4444") || h.contains("f43f5e") || h.contains("dc2626") { return .coral }
            return .amber
        }

        let pattern = "<(highlight|underline|squiggly|strikeout|text|freetext|square|circle|stamp|line)\\b([^>]*)>([\\s\\S]*?)</\\1>"
        guard let re = try? NSRegularExpression(pattern: pattern, options: .caseInsensitive) else { return [] }
        let ns = xml as NSString
        let matches = re.matches(in: xml, range: NSRange(location: 0, length: ns.length))
        let contentRe = try? NSRegularExpression(pattern: "<contents>([\\s\\S]*?)</contents>", options: .caseInsensitive)

        var out: [PDFAnnotationRecord] = []
        for m in matches {
            let tag = ns.substring(with: m.range(at: 1)).lowercased()
            let attrs = ns.substring(with: m.range(at: 2))
            let inner = ns.substring(with: m.range(at: 3))
            let innerNS = inner as NSString
            let contents: String
            if let cm = contentRe?.firstMatch(in: inner, range: NSRange(location: 0, length: innerNS.length)) {
                contents = unesc(innerNS.substring(with: cm.range(at: 1)).trimmingCharacters(in: .whitespacesAndNewlines))
            } else {
                contents = ""
            }
            let pageIdx = max(0, Int(attr(attrs, "page") ?? "0") ?? 0)
            let color = mapColor(attr(attrs, "color"))
            var norm = NormalizedRect(x: 0.1, y: 0.1, width: 0.2, height: 0.03)
            if let rs = attr(attrs, "rect") {
                let nums = rs.split(separator: ",").compactMap { Double($0.trimmingCharacters(in: .whitespaces)) }
                if nums.count == 4 {
                    let x1 = min(1, max(0, min(nums[0], nums[2]) / 612.0))
                    let x2 = min(1, max(0, max(nums[0], nums[2]) / 612.0))
                    let yTop = min(1, max(0, 1.0 - max(nums[1], nums[3]) / 792.0))
                    let yBot = min(1, max(0, 1.0 - min(nums[1], nums[3]) / 792.0))
                    norm = NormalizedRect(x: x1, y: yTop, width: max(0.01, x2 - x1), height: max(0.01, yBot - yTop))
                }
            }
            let kind: AnnotationKind = switch tag {
            case "highlight": .highlight
            case "underline": .underline
            case "squiggly": .squiggly
            case "strikeout": .strikethrough
            case "text": .note
            case "freetext": .text
            case "stamp": .stamp
            case "circle": .ellipse
            case "line": .line
            case "square": contents.contains("[REDACTED]") ? .redaction : .rect
            default: .highlight
            }
            out.append(PDFAnnotationRecord(
                attachmentID: attachmentID,
                publicationID: publicationID,
                pageIndex: pageIdx,
                kind: kind,
                color: color,
                rects: [norm],
                quotedText: contents,
                comment: (kind == .note || kind == .text) ? contents : ""
            ))
        }
        return out
    }

    /// Exports annotations as standard Adobe Acrobat XFDF XML.
    public static func exportAnnotationsXFDF(annotations: [PDFAnnotationRecord], fileName: String) -> String {
        func esc(_ s: String) -> String {
            s.replacingOccurrences(of: "&", with: "&amp;")
                .replacingOccurrences(of: "<", with: "&lt;")
                .replacingOccurrences(of: ">", with: "&gt;")
                .replacingOccurrences(of: "\"", with: "&quot;")
        }
        let iso = ISO8601DateFormatter()
        var rows: [String] = []
        for ann in annotations {
            let tag: String = switch ann.kind {
            case .highlight: "highlight"
            case .underline: "underline"
            case .squiggly: "squiggly"
            case .strikethrough: "strikeout"
            case .note: "text"
            case .text: "freetext"
            case .stamp, .signature: "stamp"
            case .line, .arrow, .measure: "line"
            case .ellipse: "circle"
            case .ink: "ink"
            default: "square"
            }
            let r = ann.rects.first ?? NormalizedRect(x: 0.1, y: 0.1, width: 0.15, height: 0.03)
            let rectStr = String(
                format: "%.1f,%.1f,%.1f,%.1f",
                r.x * 612, (1 - r.y - r.height) * 792, (r.x + r.width) * 612, (1 - r.y) * 792
            )
            let body = [ann.quotedText, ann.comment].filter { !$0.isEmpty }.joined(separator: " — ")
            rows.append("    <\(tag) page=\"\(ann.pageIndex)\" color=\"\(ann.color.rawValue)\" name=\"\(ann.id.uuidString)\" rect=\"\(rectStr)\" creationdate=\"\(esc(iso.string(from: ann.createdAt)))\"><contents>\(esc(body))</contents></\(tag)>")
        }
        return """
        <?xml version="1.0" encoding="UTF-8"?>
        <xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve">
          <f href="\(esc(fileName))" />
          <annots>
        \(rows.joined(separator: "\n"))
          </annots>
        </xfdf>
        """
    }

    /// Exports a structured Peer-Review Markdown summary grouped by page.
    public static func exportRefereeSummaryMarkdown(title: String, citekey: String, annotations: [PDFAnnotationRecord]) -> String {
        let sorted = annotations.sorted { $0.pageIndex != $1.pageIndex ? $0.pageIndex < $1.pageIndex : $0.createdAt < $1.createdAt }
        var lines = [
            "# Peer-Review & PDF Markup Summary",
            "",
            "- **Manuscript:** \(title)",
            "- **Citekey:** `\(citekey)`",
            "- **Total Marks:** \(sorted.count)",
            ""
        ]
        var curPage = -1
        for ann in sorted {
            if ann.pageIndex != curPage {
                curPage = ann.pageIndex
                lines.append("## Page \(curPage + 1)")
                lines.append("")
            }
            let body = !ann.quotedText.isEmpty ? "“\(ann.quotedText)”" : ann.comment
            lines.append("- **\(ann.kind.displayName.uppercased()) (\(ann.color.displayName))**: \(body)\(!ann.quotedText.isEmpty && !ann.comment.isEmpty ? "\n  - *Comment:* \(ann.comment)" : "")")
        }
        return lines.joined(separator: "\n")
    }

    // MARK: - PDF /Outlines Bookmarks, Optimizer & Journal Preflight (v4.0)

    public struct PDFOutlineEntry: Sendable, Equatable {
        public let title: String
        public let page: Int
        public init(title: String, page: Int) {
            self.title = title
            self.page = page
        }
    }

    public struct PDFOptimizeResult: Sendable {
        public let data: Data
        public let originalBytes: Int
        public let optimizedBytes: Int
        public let savedPercent: Double
    }

    public struct PDFPreflightCheck: Sendable, Equatable {
        public let code: String
        public let title: String
        public let severity: String // "pass" | "warn" | "fail"
        public let detail: String
    }

    public struct PDFPreflightReport: Sendable {
        public let profile: String
        public let passed: Bool
        public let failCount: Int
        public let warnCount: Int
        public let pageCount: Int
        public let fileBytes: Int
        public let checks: [PDFPreflightCheck]
    }

    /// Embeds structured bookmarks into the PDF's native ISO 32000 `/Outlines` TOC tree via PDFKit.
    public static func embedOutlines(data: Data, entries: [PDFOutlineEntry]) throws -> Data {
        guard let doc = PDFDocument(data: data), doc.pageCount > 0 else { throw PDFProError.invalidPDF }
        let root = PDFOutline()
        for (idx, entry) in entries.enumerated() {
            let pIdx = max(0, min(doc.pageCount - 1, entry.page - 1))
            guard let page = doc.page(at: pIdx) else { continue }
            let node = PDFOutline()
            node.label = entry.title
            let box = page.bounds(for: .cropBox)
            node.destination = PDFDestination(page: page, at: CGPoint(x: box.minX, y: box.maxY))
            root.insertChild(node, at: idx)
        }
        doc.outlineRoot = root
        guard let out = doc.dataRepresentation() else { throw PDFProError.renderFailed }
        return out
    }

    /// Reads top-level embedded PDF `/Outlines` bookmarks back as 1-indexed entries.
    public static func readOutlines(data: Data) -> [PDFOutlineEntry] {
        guard let doc = PDFDocument(data: data), let root = doc.outlineRoot else { return [] }
        var out: [PDFOutlineEntry] = []
        for i in 0..<root.numberOfChildren {
            guard let child = root.child(at: i) else { continue }
            let label = child.label ?? "Section \(i + 1)"
            let pNum: Int
            if let page = child.destination?.page {
                pNum = doc.index(for: page) + 1
            } else {
                pNum = 1
            }
            out.append(PDFOutlineEntry(title: label, page: max(1, pNum)))
        }
        return out
    }

    /// Rebuilds & compacts a PDF via CoreGraphics vector replay (flattening stale incremental bloat & optional metadata).
    public static func optimizePDF(data: Data, stripMetadata: Bool = false) throws -> PDFOptimizeResult {
        guard let provider = CGDataProvider(data: data as CFData),
              let cgDoc = CGPDFDocument(provider),
              cgDoc.numberOfPages > 0 else {
            throw PDFProError.invalidPDF
        }
        let outData = NSMutableData()
        guard let consumer = CGDataConsumer(data: outData as CFMutableData) else { throw PDFProError.renderFailed }
        var defaultBox = CGRect(x: 0, y: 0, width: 612, height: 792)
        let auxInfo: [CFString: Any] = stripMetadata
            ? [kCGPDFContextTitle: "", kCGPDFContextAuthor: "", kCGPDFContextCreator: ""]
            : [:]
        guard let ctx = CGContext(consumer: consumer, mediaBox: &defaultBox, auxInfo as CFDictionary) else {
            throw PDFProError.renderFailed
        }
        for p in 1...cgDoc.numberOfPages {
            guard let page = cgDoc.page(at: p) else { continue }
            let box = effectiveVisualBox(for: page)
            var pageBox = CGRect(origin: .zero, size: box.size)
            let boxData = Data(bytes: &pageBox, count: MemoryLayout<CGRect>.size)
            ctx.beginPDFPage([kCGPDFContextMediaBox: boxData] as CFDictionary)
            drawUprightPDFPage(page, into: ctx, targetRect: pageBox)
            ctx.endPDFPage()
        }
        ctx.closePDF()
        let finalBytes = outData as Data
        let saved = Double(data.count - finalBytes.count) / Double(max(1, data.count)) * 100.0
        return PDFOptimizeResult(data: finalBytes, originalBytes: data.count, optimizedBytes: finalBytes.count, savedPercent: saved)
    }

    private static func effectiveVisualBox(for page: CGPDFPage) -> CGRect {
        var box = page.getBoxRect(.cropBox)
        if box.isEmpty { box = page.getBoxRect(.mediaBox) }
        let rot = ((page.rotationAngle % 360) + 360) % 360
        if rot == 90 || rot == 270 {
            return CGRect(x: 0, y: 0, width: box.height, height: box.width)
        }
        return CGRect(x: 0, y: 0, width: box.width, height: box.height)
    }

    private static func drawUprightPDFPage(_ page: CGPDFPage, into ctx: CGContext, targetRect: CGRect) {
        ctx.saveGState()
        let transform = page.getDrawingTransform(.cropBox, rect: targetRect, rotate: 0, preserveAspectRatio: true)
        ctx.concatenate(transform)
        ctx.drawPDFPage(page)
        ctx.restoreGState()
    }

    /// Runs Journal Submission PDF Preflight (`ieee`, `nih`, `nature`, `blind`, `general`) natively via PDFKit + ResearchIntegrityEngine.
    public static func preflightPDF(data: Data, profile: String = "general") -> PDFPreflightReport {
        let prof = profile.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let activeProf = prof.isEmpty ? "general" : prof
        let doc = PDFDocument(data: data)
        let pageCount = doc?.pageCount ?? 0
        var checks: [PDFPreflightCheck] = []

        let lockedOrEncrypted = (doc?.isEncrypted ?? false) || (doc?.isLocked ?? false)
        checks.append(PDFPreflightCheck(
            code: "ENCRYPT",
            title: "No PDF Encryption / Password Lock",
            severity: lockedOrEncrypted ? "fail" : "pass",
            detail: lockedOrEncrypted ? "PDF is encrypted or password-protected." : "Unencrypted portal-ready PDF."
        ))

        let rawLatin = String(data: data.prefix(min(data.count, 512_000)), encoding: .isoLatin1) ?? ""
        let activeKws = ["/JavaScript", "/JS ", "/Launch", "/OpenAction", "/AA "]
        let activeHits = activeKws.filter { rawLatin.contains($0) }
        checks.append(PDFPreflightCheck(
            code: "ACTIVE_CONTENT",
            title: "No JavaScript / Launch / OpenAction",
            severity: activeHits.isEmpty ? "pass" : "fail",
            detail: activeHits.isEmpty ? "Zero active scripts or auto-actions detected." : "Disallowed active triggers: \(activeHits.joined(separator: ", "))"
        ))

        let forms = (try? inspectAcroFormFields(data: data)) ?? []
        let editable = forms.filter { !$0.isReadOnly }.count
        checks.append(PDFPreflightCheck(
            code: "ACROFORM_FLATTENED",
            title: "Interactive Forms Flattened",
            severity: editable == 0 ? "pass" : (activeProf == "nih" || activeProf == "ieee" ? "fail" : "warn"),
            detail: editable == 0 ? "No editable AcroForm fields." : "\(editable) editable field(s) should be flattened."
        ))

        var sizes = Set<String>()
        if let doc {
            for i in 0..<doc.pageCount {
                if let b = doc.page(at: i)?.bounds(for: .cropBox) {
                    sizes.insert("\(Int(b.width.rounded()))×\(Int(b.height.rounded()))")
                }
            }
        }
        checks.append(PDFPreflightCheck(
            code: "PAGE_GEOMETRY",
            title: "Consistent Page Geometry",
            severity: sizes.count <= 1 ? "pass" : "warn",
            detail: sizes.count <= 1 ? "\(pageCount) page(s), uniform \(sizes.first ?? "612×792") pt." : "\(sizes.count) distinct page sizes across \(pageCount) pages."
        ))

        let maxMB: Int = switch activeProf {
        case "nih": 10
        case "nature": 30
        case "ieee": 40
        default: 25
        }
        let sizeOK = data.count <= maxMB * 1024 * 1024
        checks.append(PDFPreflightCheck(
            code: "FILE_SIZE_BUDGET",
            title: "Portal File-Size Cap (≤ \(maxMB) MB)",
            severity: sizeOK ? "pass" : "fail",
            detail: String(format: "%.2f MB (%d bytes).", Double(data.count) / 1_048_576.0, data.count)
        ))

        let meta = (try? readMetadata(data: data)) ?? PDFMetadataFields()
        let pages = extractAllPagesText(data: data)
        let fullText = pages.map(\.text).joined(separator: "\n")
        let leaks = ResearchIntegrityEngine.auditDoubleBlind(text: fullText)
        let blindTotal = leaks.count + (meta.author.trimmingCharacters(in: .whitespaces).isEmpty ? 0 : 1)
        checks.append(PDFPreflightCheck(
            code: "DOUBLE_BLIND",
            title: "Double-Blind Metadata & Text Hygiene",
            severity: blindTotal == 0 ? "pass" : (activeProf == "blind" ? "fail" : "warn"),
            detail: blindTotal == 0 ? "0 author metadata or text identity leaks." : "\(leaks.count) text leak(s) · Author: \(meta.author.isEmpty ? "empty" : meta.author)"
        ))

        let statFindings = pages.flatMap { ResearchIntegrityEngine.runStatCheck(on: $0.text) }
        let decErrs = statFindings.filter { $0.status == .decisionError }.count
        checks.append(PDFPreflightCheck(
            code: "STATCHECK",
            title: "In-PDF Statistical Reporting (statcheck)",
            severity: decErrs == 0 ? "pass" : (activeProf == "nature" || activeProf == "blind" ? "fail" : "warn"),
            detail: "\(statFindings.count) test(s) audited, \(decErrs) gross decision error(s)."
        ))

        let fails = checks.filter { $0.severity == "fail" }.count
        let warns = checks.filter { $0.severity == "warn" }.count
        return PDFPreflightReport(
            profile: activeProf,
            passed: fails == 0,
            failCount: fails,
            warnCount: warns,
            pageCount: pageCount,
            fileBytes: data.count,
            checks: checks
        )
    }

    // MARK: - Ligature/De-Hyphenation Normalizer, Auto-TOC & Camera-Ready Report PDF (v4.1)

    /// Expands PDF Unicode ligatures (ﬁ, ﬂ, ﬀ, ﬃ, ﬄ), strips soft hyphens, and rejoins
    /// line-break hyphenated words (`algo-\nrithm` -> `algorithm`).
    public static func normalizePDFText(_ raw: String) -> String {
        var s = raw
            .replacingOccurrences(of: "\u{FB00}", with: "ff")
            .replacingOccurrences(of: "\u{FB01}", with: "fi")
            .replacingOccurrences(of: "\u{FB02}", with: "fl")
            .replacingOccurrences(of: "\u{FB03}", with: "ffi")
            .replacingOccurrences(of: "\u{FB04}", with: "ffl")
            .replacingOccurrences(of: "\u{FB05}", with: "ft")
            .replacingOccurrences(of: "\u{FB06}", with: "st")
            .replacingOccurrences(of: "\u{00AD}", with: "")
            .replacingOccurrences(of: "\u{00A0}", with: " ")
            .replacingOccurrences(of: "\r\n", with: "\n")
            .replacingOccurrences(of: "\r", with: "\n")
        if let re = try? NSRegularExpression(pattern: "([A-Za-z]{2,})-\\n[ \\t]*([a-z]{2,})") {
            let range = NSRange(s.startIndex..<s.endIndex, in: s)
            s = re.stringByReplacingMatches(in: s, range: range, withTemplate: "$1$2")
        }
        return s
    }

    private static let canonicalHeadings: Set<String> = [
        "abstract", "introduction", "background", "related work", "literature review",
        "methods", "methodology", "materials and methods", "experimental setup", "experiments",
        "results", "results and discussion", "discussion", "limitations",
        "conclusion", "conclusions", "ethics statement", "broader impact",
        "acknowledgments", "acknowledgements", "funding", "data availability",
        "code availability", "references", "bibliography", "appendix", "supplementary material"
    ]

    /// Auto-detects canonical and numbered scholarly headings across extracted PDF pages.
    public static func autoDetectHeadings(pages: [(page: Int, text: String)]) -> [PDFOutlineEntry] {
        var out: [PDFOutlineEntry] = []
        var seen = Set<String>()
        let numberedRe = try? NSRegularExpression(
            pattern: "^(?:\\d{1,2}(?:\\.\\d{1,2}){0,2}|[IVX]{1,4}|[A-Z]\\.\\d)\\.?\\s+[A-Z][A-Za-z0-9 ,:&/\\-()]{2,70}$"
        )
        for p in pages {
            let norm = normalizePDFText(p.text)
            for rawLine in norm.split(separator: "\n", omittingEmptySubsequences: true) {
                let line = rawLine.trimmingCharacters(in: .whitespaces)
                guard line.count >= 4, line.count <= 78 else { continue }
                if line.hasSuffix(".") || line.hasSuffix(",") || line.hasSuffix(";") { continue }
                let lower = line.lowercased()
                if lower.hasPrefix("fig.") || lower.hasPrefix("figure ") || lower.hasPrefix("table ") || lower.hasPrefix("tbl.") || lower.hasPrefix("eq.") {
                    continue
                }
                let stripped = lower.hasSuffix(":") ? String(lower.dropLast()).trimmingCharacters(in: .whitespaces) : lower
                let isCanonical = canonicalHeadings.contains(stripped)
                var isNumbered = false
                if !isCanonical, let re = numberedRe {
                    let nsRange = NSRange(line.startIndex..<line.endIndex, in: line)
                    if re.firstMatch(in: line, range: nsRange) != nil && line.split(separator: " ").count <= 11 {
                        isNumbered = true
                    }
                }
                if (isCanonical || isNumbered) && seen.insert(stripped).inserted {
                    let cleanTitle = line.hasSuffix(":") ? String(line.dropLast()) : line
                    out.append(PDFOutlineEntry(title: cleanTitle, page: p.page))
                    if out.count >= 48 { return out }
                }
            }
        }
        return out
    }

    /// Extracts text, auto-detects scholarly headings, and embeds clickable `/Outlines` TOC into the PDF.
    public static func autoBuildOutlines(data: Data) throws -> (data: Data, headings: [PDFOutlineEntry]) {
        let pages = extractAllPagesText(data: data)
        let headings = autoDetectHeadings(pages: pages)
        guard !headings.isEmpty else { throw PDFProError.emptyOutput }
        let out = try embedOutlines(data: data, entries: headings)
        return (out, headings)
    }

    /// Renders a clean multi-page standalone `%PDF-1.4` report (US Letter) for Witnessed ELN or Rebuttal exports.
    public static func renderFormattedReportPDF(
        title: String,
        subtitle: String,
        footer: String,
        sections: [(heading: String, body: String)]
    ) throws -> Data {
        func asciiSafe(_ s: String) -> String {
            let norm = normalizePDFText(s)
                .replacingOccurrences(of: "\u{201C}", with: "\"")
                .replacingOccurrences(of: "\u{201D}", with: "\"")
                .replacingOccurrences(of: "\u{2018}", with: "'")
                .replacingOccurrences(of: "\u{2019}", with: "'")
                .replacingOccurrences(of: "\u{2014}", with: "-")
                .replacingOccurrences(of: "\u{2013}", with: "-")
                .replacingOccurrences(of: "\u{2026}", with: "...")
            return String(norm.unicodeScalars.map { ($0.value >= 32 && $0.value <= 126) || $0 == "\n" ? Character($0) : "?" })
        }
        func esc(_ s: String) -> String {
            s.replacingOccurrences(of: "\\", with: "\\\\")
                .replacingOccurrences(of: "(", with: "\\(")
                .replacingOccurrences(of: ")", with: "\\)")
        }
        func wrap(_ s: String, maxChars: Int) -> [String] {
            var lines: [String] = []
            for para in asciiSafe(s).components(separatedBy: "\n") {
                let p = para.trimmingCharacters(in: .whitespaces)
                if p.isEmpty { lines.append(""); continue }
                var cur = ""
                for w in p.split(whereSeparator: { $0.isWhitespace }) {
                    let word = String(w)
                    if cur.isEmpty { cur = word }
                    else if cur.count + 1 + word.count <= maxChars { cur += " " + word }
                    else { lines.append(cur); cur = word }
                }
                if !cur.isEmpty { lines.append(cur) }
            }
            return lines
        }

        enum Kind { case title, subtitle, rule, heading, body, spacer }
        var flow: [(Kind, String)] = []
        for l in wrap(title, maxChars: 54) where !l.isEmpty { flow.append((.title, l)) }
        if !subtitle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            for l in wrap(subtitle, maxChars: 78) where !l.isEmpty { flow.append((.subtitle, l)) }
        }
        flow.append((.rule, ""))
        for sec in sections {
            if !sec.heading.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                flow.append((.spacer, ""))
                for hl in wrap(sec.heading, maxChars: 68) where !hl.isEmpty { flow.append((.heading, hl)) }
            }
            for bl in wrap(sec.body, maxChars: 84) {
                flow.append((bl.isEmpty ? .spacer : .body, bl))
            }
        }

        var pagesOps: [String] = []
        var cur = ""
        var y = 736.0
        for (k, txt) in flow {
            let need: Double = switch k {
            case .title: 22
            case .subtitle: 14
            case .rule: 14
            case .heading: 18
            case .body: 13.5
            case .spacer: 8
            }
            if y - need < 68 {
                pagesOps.append(cur); cur = ""; y = 736.0
            }
            switch k {
            case .title: cur += "BT /F2 16 Tf 0.08 0.09 0.11 rg 54 \(String(format: "%.1f", y)) Td (\(esc(txt))) Tj ET\n"
            case .subtitle: cur += "BT /F1 9.5 Tf 0.38 0.40 0.44 rg 54 \(String(format: "%.1f", y)) Td (\(esc(txt))) Tj ET\n"
            case .rule: cur += "q 0.78 0.80 0.84 RG 0.8 w 54 \(String(format: "%.1f", y + 4)) m 558 \(String(format: "%.1f", y + 4)) l S Q\n"
            case .heading: cur += "BT /F2 11.5 Tf 0.07 0.16 0.32 rg 54 \(String(format: "%.1f", y)) Td (\(esc(txt))) Tj ET\n"
            case .body: cur += "BT /F1 10 Tf 0.12 0.13 0.15 rg 54 \(String(format: "%.1f", y)) Td (\(esc(txt))) Tj ET\n"
            case .spacer: break
            }
            y -= need
        }
        if !cur.isEmpty || pagesOps.isEmpty { pagesOps.append(cur) }

        let total = pagesOps.count
        let safeFoot = String(asciiSafe(footer).prefix(78))
        var objs: [(Int, String)] = [
            (1, "<< /Type /Catalog /Pages 2 0 R >>"),
            (3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"),
            (4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"),
            (5, "<< /Title (\(esc(asciiSafe(title)))) /Producer (Scientifica Report Engine) >>")
        ]
        var pageIds: [Int] = []
        var nextId = 6
        for (idx, body) in pagesOps.enumerated() {
            var ops = body
            ops += "q 0.82 0.84 0.87 RG 0.5 w 54 46 m 558 46 l S Q\n"
            ops += "BT /F1 8 Tf 0.42 0.44 0.48 rg 54 32 Td (\(esc(safeFoot.isEmpty ? "Generated locally by Scientifica" : safeFoot))) Tj ET\n"
            ops += "BT /F1 8 Tf 0.42 0.44 0.48 rg 496 32 Td (Page \(idx + 1) of \(total)) Tj ET\n"
            let pid = nextId; let sid = nextId + 1; nextId += 2
            pageIds.append(pid)
            objs.append((pid, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents \(sid) 0 R >>"))
            objs.append((sid, "<< /Length \(ops.utf8.count) >>\nstream\n\(ops)\nendstream"))
        }
        let kids = pageIds.map { "\($0) 0 R" }.joined(separator: " ")
        objs.insert((2, "<< /Type /Pages /Kids [ \(kids) ] /Count \(pageIds.count) >>"), at: 1)
        objs.sort { $0.0 < $1.0 }

        var pdf = "%PDF-1.4\n"
        var offsets: [Int: Int] = [:]
        for (oid, body) in objs {
            offsets[oid] = pdf.utf8.count
            pdf += "\(oid) 0 obj\n\(body)\nendobj\n"
        }
        let maxId = objs.map(\.0).max() ?? 1
        let xrefPos = pdf.utf8.count
        pdf += "xref\n0 \(maxId + 1)\n0000000000 65535 f \n"
        for i in 1...maxId {
            if let off = offsets[i] {
                pdf += String(format: "%010d 00000 n \n", off)
            } else {
                pdf += "0000000000 65535 f \n"
            }
        }
        pdf += "trailer\n<< /Size \(maxId + 1) /Root 1 0 R /Info 5 0 R >>\nstartxref\n\(xrefPos)\n%%EOF\n"
        guard let data = pdf.data(using: .isoLatin1) else { throw PDFProError.renderFailed }
        return data
    }

    // MARK: - In-PDF Reference Extraction & Document Telemetry (v4.4)

    public struct ExtractedPDFReference: Identifiable, Sendable, Equatable {
        public let id: String
        public let index: Int?
        public let firstAuthorSurname: String?
        public let year: Int?
        public let titleGuess: String
        public let doi: String?
        public let arxiv: String?
        public let rawText: String
        public let page: Int
    }

    public struct PDFDocumentStats: Sendable, Equatable {
        public let pageCount: Int
        public let wordCount: Int
        public let estimatedReadMinutes: Int
        public let headingCount: Int
        public let figureCount: Int
        public let tableCount: Int
        public let referenceCount: Int
        public let doiCount: Int
        public let fileBytes: Int
    }

    private static func firstRegexMatch(_ pattern: String, in text: String, group: Int = 1) -> String? {
        guard let re = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]) else { return nil }
        let range = NSRange(text.startIndex..<text.endIndex, in: text)
        guard let m = re.firstMatch(in: text, range: range), m.numberOfRanges > group,
              let r = Range(m.range(at: group), in: text) else { return nil }
        return String(text[r])
    }

    public static func extractReferences(data: Data) -> [ExtractedPDFReference] {
        let pages = extractAllPagesText(data: data)
        guard !pages.isEmpty else { return [] }
        var refStartIdx: Int?
        for idx in stride(from: pages.count - 1, through: 0, by: -1) {
            let norm = normalizePDFText(pages[idx].text)
            let hit = norm.split(separator: "\n").contains { line in
                let t = line.trimmingCharacters(in: .whitespaces).lowercased()
                    .trimmingCharacters(in: CharacterSet(charactersIn: "0123456789.: "))
                return t == "references" || t == "bibliography" || t == "works cited" || t == "literature cited"
            }
            if hit { refStartIdx = idx; break }
        }
        guard let startI = refStartIdx else { return [] }

        var refs: [ExtractedPDFReference] = []
        var seen = Set<String>()
        for pi in startI..<pages.count {
            let pg = pages[pi]
            let norm = normalizePDFText(pg.text)
            var lines = norm.split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
            if pi == startI, let pos = lines.firstIndex(where: { line in
                let t = line.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "0123456789.: "))
                return t == "references" || t == "bibliography" || t == "works cited" || t == "literature cited"
            }) {
                lines = Array(lines.dropFirst(pos + 1))
            }

            var curIdx: Int?
            var buf: [String] = []
            func flush() {
                let raw = String(buf.joined(separator: " ").split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(420))
                let idxVal = curIdx
                curIdx = nil
                buf.removeAll()
                guard raw.count >= 16 else { return }
                let yr = firstRegexMatch("\\b(19\\d{2}|20\\d{2})\\b", in: raw).flatMap(Int.init)
                let surname = firstRegexMatch("^[^A-Za-z]*([A-Z][A-Za-z'\\-]{1,23})", in: raw)
                let key = idxVal.map { "n-\($0)" } ?? "ay-\((surname ?? "ref").lowercased())-\(yr ?? refs.count)"
                guard seen.insert(key).inserted else { return }
                let doi = firstRegexMatch("\\b(10\\.\\d{4,9}/[^\\s\"<>\\]}]+)", in: raw)?
                    .trimmingCharacters(in: CharacterSet(charactersIn: ".,;):"))
                let arxiv = firstRegexMatch("\\barXiv:\\s*(\\d{4}\\.\\d{4,5}(?:v\\d+)?)", in: raw)
                let afterYear = firstRegexMatch("\\(\\s*(?:19|20)\\d{2}[a-z]?\\s*\\)\\.?\\s+([^.]{10,180})", in: raw)
                let segs = raw.components(separatedBy: ". ")
                    .map { $0.trimmingCharacters(in: .whitespaces) }
                    .filter { s in
                        let low = s.lowercased()
                        return s.count >= 12 && !low.hasPrefix("doi") && !low.hasPrefix("arxiv") && !low.hasPrefix("http") && !low.hasPrefix("10.")
                    }
                let titleGuess = afterYear ?? segs.first(where: { !$0.contains(", ") }) ?? segs.first ?? String(raw.prefix(120))
                refs.append(ExtractedPDFReference(
                    id: key, index: idxVal, firstAuthorSurname: surname, year: yr,
                    titleGuess: titleGuess, doi: doi, arxiv: arxiv, rawText: raw, page: pg.page
                ))
            }

            for line in lines {
                if line.hasPrefix("["), let close = line.firstIndex(of: "]") {
                    let numStr = String(line[line.index(after: line.startIndex)..<close])
                    if let n = Int(numStr), numStr.count <= 3 {
                        flush()
                        curIdx = n
                        let rest = String(line[line.index(after: close)...]).trimmingCharacters(in: .whitespaces)
                        if !rest.isEmpty { buf.append(rest) }
                        continue
                    }
                }
                if let dot = line.range(of: ". ") {
                    let numStr = String(line[..<dot.lowerBound])
                    if let n = Int(numStr), numStr.count <= 3 {
                        flush()
                        curIdx = n
                        buf.append(String(line[dot.upperBound...]).trimmingCharacters(in: .whitespaces))
                        continue
                    }
                }
                if !buf.isEmpty && curIdx == nil && line.contains(", ") && (line.first?.isUppercase == true) && firstRegexMatch("\\b(19\\d{2}|20\\d{2})\\b", in: line) != nil {
                    flush()
                }
                buf.append(line)
            }
            flush()
        }
        return refs
    }

    public static func exportReferencesBibTeX(_ refs: [ExtractedPDFReference]) -> String {
        refs.enumerated().map { idx, r in
            let author = (r.firstAuthorSurname ?? "ref").lowercased()
            let yr = r.year.map(String.init) ?? "nd"
            let key = "\(author)\(yr)_\(r.index ?? (idx + 1))"
            var lines = ["@misc{\(key),"]
            if let a = r.firstAuthorSurname { lines.append("  author = {\(a)},") }
            lines.append("  title = {\(r.titleGuess.replacingOccurrences(of: "{", with: "").replacingOccurrences(of: "}", with: ""))},")
            if let y = r.year { lines.append("  year = {\(y)},") }
            if let d = r.doi { lines.append("  doi = {\(d)},") }
            if let ax = r.arxiv { lines.append("  eprint = {\(ax)},\n  archivePrefix = {arXiv},") }
            lines.append("  note = {\(r.rawText.replacingOccurrences(of: "{", with: "").replacingOccurrences(of: "}", with: ""))}")
            lines.append("}")
            return lines.joined(separator: "\n")
        }.joined(separator: "\n\n")
    }

    public static func computeDocumentStats(data: Data) -> PDFDocumentStats {
        let pages = extractAllPagesText(data: data)
        let headings = autoDetectHeadings(pages: pages)
        let refs = extractReferences(data: data)
        var words = 0
        var figs = Set<String>()
        var tables = Set<String>()
        var dois = Set<String>()
        for pg in pages {
            let norm = normalizePDFText(pg.text)
            words += norm.split(whereSeparator: \.isWhitespace).count
            for line in norm.split(separator: "\n") {
                let t = line.trimmingCharacters(in: .whitespaces)
                let low = t.lowercased()
                if low.hasPrefix("figure ") || low.hasPrefix("fig. ") || low.hasPrefix("fig ") {
                    let parts = t.split(whereSeparator: \.isWhitespace)
                    if parts.count >= 2 { figs.insert(String(parts[1]).trimmingCharacters(in: .punctuationCharacters)) }
                } else if low.hasPrefix("table ") || low.hasPrefix("tbl. ") {
                    let parts = t.split(whereSeparator: \.isWhitespace)
                    if parts.count >= 2 { tables.insert(String(parts[1]).trimmingCharacters(in: .punctuationCharacters)) }
                }
                if let d = firstRegexMatch("\\b(10\\.\\d{4,9}/[^\\s\"<>\\]}]+)", in: t) {
                    dois.insert(d.trimmingCharacters(in: CharacterSet(charactersIn: ".,;):")))
                }
            }
        }
        return PDFDocumentStats(
            pageCount: pages.count,
            wordCount: words,
            estimatedReadMinutes: max(1, (words + 219) / 220),
            headingCount: headings.count,
            figureCount: figs.count,
            tableCount: tables.count,
            referenceCount: refs.count,
            doiCount: dois.count,
            fileBytes: data.count
        )
    }
}
