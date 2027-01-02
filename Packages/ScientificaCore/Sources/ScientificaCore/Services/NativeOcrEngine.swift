// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Native On-Device OCR for Scanned Scientific PDFs powered by Apple Vision.framework (macOS & iOS/iPadOS).
// Zero cloud uploads, zero third-party dependencies — runs 100% locally on Apple Silicon Neural Engine / CPU.

import CoreGraphics
import Foundation
import PDFKit
#if canImport(Vision)
import Vision
#endif

public struct OCRTextObservation: Codable, Hashable, Sendable {
    public var text: String
    public var confidence: Float
    /// Normalized bounding box in top-left origin [0..1] space (matching Scientifica PDF annotations).
    public var x: Double
    public var y: Double
    public var width: Double
    public var height: Double

    public init(text: String, confidence: Float, x: Double, y: Double, width: Double, height: Double) {
        self.text = text
        self.confidence = confidence
        self.x = x
        self.y = y
        self.width = width
        self.height = height
    }
}

public struct OCRPageResult: Codable, Hashable, Sendable {
    public var pageNumber: Int
    public var extractedText: String
    public var meanConfidence: Double
    public var wasScanned: Bool
    public var observations: [OCRTextObservation]

    public init(
        pageNumber: Int,
        extractedText: String,
        meanConfidence: Double,
        wasScanned: Bool,
        observations: [OCRTextObservation]
    ) {
        self.pageNumber = pageNumber
        self.extractedText = extractedText
        self.meanConfidence = meanConfidence
        self.wasScanned = wasScanned
        self.observations = observations
    }
}

public enum NativeOCREngine {
    /// Detects 1-indexed page numbers whose embedded text layer has fewer than `minChars` characters
    /// (indicating scanned image pages that benefit from local on-device OCR).
    public static func detectScannedPages(in pdfData: Data, minChars: Int = 20) -> [Int] {
        guard let doc = PDFDocument(data: pdfData) else { return [] }
        var scanned: [Int] = []
        for idx in 0..<doc.pageCount {
            let text = doc.page(at: idx)?.string?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            if text.count < minChars {
                scanned.append(idx + 1)
            }
        }
        return scanned
    }

    /// Runs local Apple Vision `VNRecognizeTextRequest` on a `CGImage` (top-left normalized boxes).
    public static func recognizeText(
        in cgImage: CGImage,
        languages: [String] = ["en-US"],
        fast: Bool = false
    ) throws -> (text: String, meanConfidence: Double, observations: [OCRTextObservation]) {
        #if canImport(Vision)
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = fast ? .fast : .accurate
        request.usesLanguageCorrection = true
        request.recognitionLanguages = languages

        let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
        try handler.perform([request])

        let vnObs = request.results ?? []
        var lines: [String] = []
        var obsOut: [OCRTextObservation] = []
        var confSum: Double = 0
        for item in vnObs {
            guard let top = item.topCandidates(1).first else { continue }
            lines.append(top.string)
            confSum += Double(top.confidence)
            let box = item.boundingBox // Vision bottom-left [0..1] -> convert to top-left [0..1]
            obsOut.append(
                OCRTextObservation(
                    text: top.string,
                    confidence: top.confidence,
                    x: Double(box.origin.x),
                    y: max(0.0, 1.0 - Double(box.origin.y + box.size.height)),
                    width: Double(box.size.width),
                    height: Double(box.size.height)
                )
            )
        }
        let meanConf = obsOut.isEmpty ? 0.0 : confSum / Double(obsOut.count)
        return (lines.joined(separator: "\n"), meanConf, obsOut)
        #else
        return ("", 0.0, [])
        #endif
    }

    /// Runs local on-device Vision OCR across requested (or auto-detected scanned) pages of a PDF.
    /// Enforces a hard pixel cap (12 MP per page) so oversized scans never cause OOM.
    public static func ocrScannedPDF(
        pdfData: Data,
        pages: [Int]? = nil,
        dpi: CGFloat = 180,
        languages: [String] = ["en-US"],
        fast: Bool = false
    ) throws -> [OCRPageResult] {
        guard let doc = PDFDocument(data: pdfData) else { return [] }
        let targetPages = pages ?? detectScannedPages(in: pdfData)
        var results: [OCRPageResult] = []
        let maxPixels: CGFloat = 12_000_000

        for pageNum in targetPages {
            let idx = pageNum - 1
            guard idx >= 0, idx < doc.pageCount, let page = doc.page(at: idx) else { continue }
            let media = page.bounds(for: .mediaBox)
            let scaleBase = max(1.0, min(dpi / 72.0, 3.0))
            let rawW = max(1.0, media.width * scaleBase)
            let rawH = max(1.0, media.height * scaleBase)
            let pixelFactor = (rawW * rawH > maxPixels) ? sqrt(maxPixels / (rawW * rawH)) : 1.0
            let width = max(1, Int((rawW * pixelFactor).rounded()))
            let height = max(1, Int((rawH * pixelFactor).rounded()))

            guard let ctx = CGContext(
                data: nil,
                width: width,
                height: height,
                bitsPerComponent: 8,
                bytesPerRow: 0,
                space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            ) else { continue }

            ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
            ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
            ctx.scaleBy(x: CGFloat(width) / max(1, media.width), y: CGFloat(height) / max(1, media.height))
            ctx.translateBy(x: -media.origin.x, y: -media.origin.y)
            page.draw(with: .mediaBox, to: ctx)

            guard let cgImage = ctx.makeImage() else { continue }
            let recognized = try recognizeText(in: cgImage, languages: languages, fast: fast)
            results.append(
                OCRPageResult(
                    pageNumber: pageNum,
                    extractedText: recognized.text,
                    meanConfidence: recognized.meanConfidence,
                    wasScanned: true,
                    observations: recognized.observations
                )
            )
        }
        return results
    }
}
