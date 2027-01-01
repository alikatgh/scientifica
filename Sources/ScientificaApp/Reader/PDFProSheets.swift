// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Full Native macOS Interactive PDF Pro Studio Sheets:
// 1. MacPDFOrganizeSheet (visual thumbnail grid: rotate, reorder, duplicate, blank page, range extract, merge)
// 2. MacPDFDocumentToolsSheet (5 tabs: Watermark, Headers/Footers/Bates, Crop Margins, Metadata & Double-Blind, AcroForm)
// 3. MacPDFSignatureSheet (Hi-DPI SwiftUI Canvas draw pad + Typed editorial script -> transparent PNG embed)

import AppKit
import PDFKit
import ScientificaCore
import SwiftUI
import UniformTypeIdentifiers

// MARK: - 1. Visual Organize Pages Studio (macOS)

struct OrganizePageItem: Identifiable {
    let id = UUID()
    var sourcePage: Int // 1-indexed, or 0 for blank page
    var rotateDelta: Int = 0
    var selected: Bool = false
}

struct MacPDFOrganizeSheet: View {
    let sourceData: Data
    let filename: String
    let onApply: (Data, String) -> Void
    @Environment(\.dismiss) private var dismiss

    @State private var items: [OrganizePageItem] = []
    @State private var rangeText: String = ""
    @State private var statusText: String? = nil
    @State private var cachedDoc: PDFDocument? = nil
    @State private var thumbCache: [Int: NSImage] = [:]

    private var selectedCount: Int { items.filter(\.selected).count }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Organize Pages · \(items.count) pages")
                        .font(.headline)
                    Text("Rotate, reorder, duplicate, insert blank pages, extract subsets, or merge another PDF locally.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                Button("+ Blank") { items.append(OrganizePageItem(sourcePage: 0)) }
                    .controlSize(.small)
                Button("Append PDF…") { mergeExtraPDF() }
                    .controlSize(.small)
                Button("Extract (\(selectedCount))") { exportSubset() }
                    .controlSize(.small)
                    .disabled(selectedCount == 0)
                Button("Apply & Export") { applyAll() }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)
                Button("Cancel") { dismiss() }
                    .controlSize(.small)
            }
            .padding(12)

            Divider()

            HStack(spacing: 6) {
                Text("Select:").font(.caption).foregroundStyle(.secondary)
                Button("All") { for i in items.indices { items[i].selected = true } }.controlSize(.mini)
                Button("None") { for i in items.indices { items[i].selected = false } }.controlSize(.mini)
                Button("Odd") { for i in items.indices { items[i].selected = (i % 2 == 0) } }.controlSize(.mini)
                Button("Even") { for i in items.indices { items[i].selected = (i % 2 == 1) } }.controlSize(.mini)
                TextField("Range e.g. 1-3, 5", text: $rangeText)
                    .textFieldStyle(.roundedBorder)
                    .controlSize(.mini)
                    .frame(width: 120)
                    .onSubmit { selectRange() }
                Button("Pick") { selectRange() }.controlSize(.mini)
                Spacer()
                if selectedCount > 0 {
                    Button("Rotate Selected") {
                        for i in items.indices where items[i].selected {
                            items[i].rotateDelta = (items[i].rotateDelta + 90) % 360
                        }
                    }.controlSize(.mini)
                }
                Button("Reverse") { items.reverse() }.controlSize(.mini)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .background(Color(nsColor: .controlBackgroundColor))

            if let st = statusText {
                Text(st).font(.caption).foregroundStyle(.orange).padding(.vertical, 4)
            }

            Divider()

            ScrollView {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12)], spacing: 12) {
                    ForEach(Array(items.enumerated()), id: \.element.id) { idx, card in
                        VStack(spacing: 6) {
                            HStack {
                                Toggle(isOn: Binding(
                                    get: { items[idx].selected },
                                    set: { items[idx].selected = $0 }
                                )) {
                                    Text(card.sourcePage == 0 ? "#\(idx + 1) (blank)" : "#\(idx + 1)")
                                        .font(.caption.monospacedDigit())
                                }
                                .toggleStyle(.checkbox)
                                Spacer()
                                if card.rotateDelta != 0 {
                                    Text("\(card.rotateDelta)°")
                                        .font(.caption2.monospaced())
                                        .foregroundStyle(Color.accentColor)
                                }
                            }

                            ZStack {
                                Color.white
                                if card.sourcePage > 0, let img = thumbCache[card.sourcePage] {
                                    Image(nsImage: img)
                                        .resizable()
                                        .aspectRatio(contentMode: .fit)
                                        .rotationEffect(.degrees(Double(card.rotateDelta)))
                                } else if card.sourcePage > 0 {
                                    Text("p.\(card.sourcePage)").font(.caption2).foregroundStyle(.secondary)
                                } else {
                                    Text("Blank Page").font(.caption2).foregroundStyle(.secondary)
                                }
                            }
                            .frame(height: 155)
                            .clipShape(RoundedRectangle(cornerRadius: 4))
                            .overlay(RoundedRectangle(cornerRadius: 4).stroke(card.selected ? Color.accentColor : Color.secondary.opacity(0.25), lineWidth: card.selected ? 2 : 1))

                            HStack(spacing: 4) {
                                Button { move(idx, -1) } label: { Image(systemName: "arrow.left") }
                                    .disabled(idx == 0)
                                Button { move(idx, 1) } label: { Image(systemName: "arrow.right") }
                                    .disabled(idx == items.count - 1)
                                Spacer()
                                Button {
                                    items.insert(OrganizePageItem(sourcePage: card.sourcePage, rotateDelta: card.rotateDelta), at: idx + 1)
                                } label: { Image(systemName: "plus.square.on.square") }
                                Button {
                                    items[idx].rotateDelta = (items[idx].rotateDelta + 90) % 360
                                } label: { Image(systemName: "rotate.right") }
                                Button {
                                    if items.count > 1 { items.remove(at: idx) }
                                } label: { Image(systemName: "trash") }
                                    .disabled(items.count <= 1)
                            }
                            .buttonStyle(.borderless)
                            .controlSize(.small)
                        }
                        .padding(8)
                        .background(Color(nsColor: .windowBackgroundColor))
                        .clipShape(RoundedRectangle(cornerRadius: 6))
                        .overlay(RoundedRectangle(cornerRadius: 6).stroke(Color.secondary.opacity(0.2)))
                    }
                }
                .padding(14)
            }
        }
        .frame(minWidth: 740, minHeight: 540)
        .onAppear {
            let doc = PDFDocument(data: sourceData)
            cachedDoc = doc
            let count = doc?.pageCount ?? 0
            items = (1...max(1, count)).map { OrganizePageItem(sourcePage: $0) }
            if let doc {
                var thumbs: [Int: NSImage] = [:]
                for p in 1...min(count, 120) {
                    if let page = doc.page(at: p - 1) {
                        thumbs[p] = page.thumbnail(of: NSSize(width: 130, height: 170), for: .cropBox)
                    }
                }
                thumbCache = thumbs
            }
        }
    }

    private func move(_ index: Int, _ delta: Int) {
        let target = index + delta
        guard target >= 0 && target < items.count else { return }
        let el = items.remove(at: index)
        items.insert(el, at: target)
    }

    private func selectRange() {
        let picked = Set(PDFGeometry.parsePageRange(rangeText, maxPages: items.count))
        guard !picked.isEmpty else { statusText = "Enter a valid range like 1-3, 5."; return }
        for i in items.indices { items[i].selected = picked.contains(i + 1) }
        statusText = nil
    }

    private func exportSubset() {
        let ops = items.filter(\.selected).map { PDFPageOperation(sourcePage: $0.sourcePage, rotateDelta: $0.rotateDelta) }
        do {
            let out = try PDFProEngine.organizePages(data: sourceData, operations: ops)
            onApply(out, "Extracted \(ops.count) page(s)")
            dismiss()
        } catch {
            statusText = error.localizedDescription
        }
    }

    private func applyAll() {
        let ops = items.map { PDFPageOperation(sourcePage: $0.sourcePage, rotateDelta: $0.rotateDelta) }
        do {
            let out = try PDFProEngine.organizePages(data: sourceData, operations: ops)
            onApply(out, "Organized \(ops.count) pages")
            dismiss()
        } catch {
            statusText = error.localizedDescription
        }
    }

    private func mergeExtraPDF() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.pdf]
        if panel.runModal() == .OK, let url = panel.url, let extra = try? Data(contentsOf: url) {
            do {
                let ops = items.map { PDFPageOperation(sourcePage: $0.sourcePage, rotateDelta: $0.rotateDelta) }
                let organized = try PDFProEngine.organizePages(data: sourceData, operations: ops)
                let merged = try PDFProEngine.mergePDFs([organized, extra])
                onApply(merged, "Merged \(url.lastPathComponent)")
                dismiss()
            } catch {
                statusText = error.localizedDescription
            }
        }
    }
}

// MARK: - 2. Unified 5-Tab PDF Document Tools Sheet (macOS)

enum MacDocToolTab: String, CaseIterable, Identifiable {
    case watermark = "Watermark"
    case bates = "Header / Bates"
    case crop = "Crop Margins"
    case metadata = "Metadata & Blind"
    case forms = "Forms"
    case preflight = "Preflight & Opt"
    var id: String { rawValue }
}

struct MacPDFDocumentToolsSheet: View {
    let sourceData: Data
    let filename: String
    let onProducedPDF: (Data, String, String) -> Void
    @Environment(\.dismiss) private var dismiss

    @State private var tab: MacDocToolTab = .watermark
    @State private var statusText: String? = nil

    // Watermark
    @State private var wmText = "CONFIDENTIAL — DRAFT"
    @State private var wmOpacity = 0.16
    @State private var wmSize = 46.0
    @State private var wmAngle = 45.0
    @State private var wmTiled = false
    @State private var wmPages = "all"

    // Header / Footer / Bates
    @State private var headerRight = "{date}"
    @State private var footerCenter = "Page {page} of {total}"
    @State private var batesPrefix = "STUDY-"
    @State private var batesStart = 1
    @State private var batesDigits = 4
    @State private var skipFirst = false
    @State private var batesPages = "all"

    // Crop
    @State private var cropTop = 6.0
    @State private var cropBottom = 6.0
    @State private var cropLeft = 7.0
    @State private var cropRight = 7.0
    @State private var cropPages = "all"

    // Metadata & Double-Blind
    @State private var meta = PDFMetadataFields()
    @State private var denyTerms = ""
    @State private var redactSearchTerms = ""
    @State private var blindLeaks: [ResearchIntegrityEngine.BlindLeakFinding] = []

    // AcroForm
    @State private var formFields: [PDFAcroFormFieldInfo] = []
    @State private var formTextVals: [String: String] = [:]
    @State private var formChecks: [String: Bool] = [:]
    @State private var flattenForm = false

    // Preflight & Optimizer
    @State private var preflightProfile = "ieee"
    @State private var preflightReport: PDFProEngine.PDFPreflightReport? = nil
    @State private var optimizeStripMeta = false

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("PDF Document Tools (100% Local)").font(.headline)
                    Text("Powered by native Apple PDFKit & CoreGraphics — zero cloud uploads.")
                        .font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                Button("Close") { dismiss() }.controlSize(.small)
            }
            .padding(12)

            Picker("", selection: $tab) {
                ForEach(MacDocToolTab.allCases) { t in Text(t.rawValue).tag(t) }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 12)
            .padding(.bottom, 10)

            Divider()

            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    switch tab {
                    case .watermark: watermarkTab
                    case .bates: batesTab
                    case .crop: cropTab
                    case .metadata: metadataTab
                    case .forms: formsTab
                    case .preflight: preflightTab
                    }

                    if let st = statusText {
                        Text(st).font(.caption).foregroundStyle(.red)
                    }
                }
                .padding(16)
            }
        }
        .frame(minWidth: 560, minHeight: 480)
        .onAppear {
            meta = (try? PDFProEngine.readMetadata(data: sourceData)) ?? PDFMetadataFields()
            formFields = (try? PDFProEngine.inspectAcroFormFields(data: sourceData)) ?? []
            for f in formFields {
                formTextVals[f.name] = f.value
                formChecks[f.name] = f.isChecked
            }
            refreshBlindScan()
            preflightReport = PDFProEngine.preflightPDF(data: sourceData, profile: preflightProfile)
        }
    }

    @ViewBuilder
    private var preflightTab: some View {
        HStack {
            Text("Journal Profile:").font(.caption.weight(.semibold))
            Picker("", selection: $preflightProfile) {
                Text("IEEE PDF eXpress").tag("ieee")
                Text("NIH eRA").tag("nih")
                Text("Nature / Science").tag("nature")
                Text("Double-Blind").tag("blind")
            }
            .pickerStyle(.segmented)
            .onChange(of: preflightProfile) { _, next in
                preflightReport = PDFProEngine.preflightPDF(data: sourceData, profile: next)
            }
        }
        if let rep = preflightReport {
            HStack {
                Text(rep.passed ? "PREFLIGHT PASS (\(rep.warnCount) warnings)" : "PREFLIGHT FAIL: \(rep.failCount) blockers, \(rep.warnCount) warnings")
                    .font(.caption.monospaced().weight(.semibold))
                    .foregroundStyle(rep.passed ? .green : .red)
                Spacer()
                Text("\(rep.pageCount) pp. · \(rep.fileBytes / 1024) KB").font(.caption2.monospaced()).foregroundStyle(.secondary)
            }
            ForEach(Array(rep.checks.enumerated()), id: \.offset) { _, c in
                HStack(alignment: .top, spacing: 8) {
                    Text(c.severity.uppercased())
                        .font(.caption2.monospaced().weight(.bold))
                        .foregroundStyle(c.severity == "fail" ? .red : (c.severity == "warn" ? .orange : .green))
                        .frame(width: 38, alignment: .leading)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(c.title).font(.caption.weight(.medium))
                        Text(c.detail).font(.caption2).foregroundStyle(.secondary)
                    }
                }
            }
        }
        Divider()
        Toggle("Strip Author/Creator metadata when optimizing", isOn: $optimizeStripMeta)
        Button("Optimize & Compact PDF Locally…") {
            do {
                let res = try PDFProEngine.optimizePDF(data: sourceData, stripMetadata: optimizeStripMeta)
                onProducedPDF(res.data, "optimized", String(format: "Optimized PDF: %d KB → %d KB (%.1f%%)", res.originalBytes / 1024, res.optimizedBytes / 1024, res.savedPercent))
                dismiss()
            } catch { statusText = error.localizedDescription }
        }.buttonStyle(.borderedProminent)
    }

    @ViewBuilder
    private var watermarkTab: some View {
        TextField("Watermark text", text: $wmText).textFieldStyle(.roundedBorder)
        TextField("Pages (e.g. all, 1-3, 5)", text: $wmPages).textFieldStyle(.roundedBorder)
        HStack {
            Text("Opacity \(Int(wmOpacity * 100))%").frame(width: 96, alignment: .leading)
            Slider(value: $wmOpacity, in: 0.05...0.6)
        }
        HStack {
            Text("Font \(Int(wmSize))pt").frame(width: 96, alignment: .leading)
            Slider(value: $wmSize, in: 18...84)
        }
        HStack {
            Text("Angle \(Int(wmAngle))°").frame(width: 96, alignment: .leading)
            Slider(value: $wmAngle, in: -60...60)
        }
        Toggle("Tile repeating pattern across page", isOn: $wmTiled)
        Button("Apply Watermark & Save…") {
            do {
                let out = try PDFProEngine.applyWatermark(
                    data: sourceData,
                    options: PDFWatermarkOptions(text: wmText, opacity: wmOpacity, fontSize: wmSize, angleDegrees: wmAngle, tiled: wmTiled, pageRange: wmPages)
                )
                onProducedPDF(out, "watermarked", "Applied watermark '\(wmText)'")
                dismiss()
            } catch { statusText = error.localizedDescription }
        }.buttonStyle(.borderedProminent)
    }

    @ViewBuilder
    private var batesTab: some View {
        Text("Tokens: {page}, {total}, {date}, {title}").font(.caption).foregroundStyle(.secondary)
        TextField("Header Right", text: $headerRight).textFieldStyle(.roundedBorder)
        TextField("Footer Center", text: $footerCenter).textFieldStyle(.roundedBorder)
        HStack {
            TextField("Bates Prefix", text: $batesPrefix).textFieldStyle(.roundedBorder)
            Stepper("Start: \(batesStart)", value: $batesStart, in: 0...99999)
            Stepper("Digits: \(batesDigits)", value: $batesDigits, in: 1...8)
        }
        TextField("Pages", text: $batesPages).textFieldStyle(.roundedBorder)
        Toggle("Skip Page 1 (cover page)", isOn: $skipFirst)
        Button("Stamp Headers & Bates…") {
            do {
                let out = try PDFProEngine.applyHeaderFooterAndBates(
                    data: sourceData,
                    options: PDFHeaderFooterBatesOptions(
                        headerRight: headerRight, footerCenter: footerCenter,
                        batesPrefix: batesPrefix, batesStart: batesStart, batesDigits: batesDigits,
                        skipFirstPage: skipFirst, documentTitle: meta.title, pageRange: batesPages
                    )
                )
                onProducedPDF(out, "bates", "Stamped Bates numbers & headers")
                dismiss()
            } catch { statusText = error.localizedDescription }
        }.buttonStyle(.borderedProminent)
    }

    @ViewBuilder
    private var cropTab: some View {
        HStack {
            Button("Journal Trim (6%/7%)") { cropTop = 6; cropBottom = 6; cropLeft = 7; cropRight = 7 }
            Button("Wide Proof (9%/11%)") { cropTop = 9; cropBottom = 9; cropLeft = 11; cropRight = 11 }
            Button("Reset") { cropTop = 0; cropBottom = 0; cropLeft = 0; cropRight = 0 }
        }.controlSize(.small)
        HStack { Text("Top \(Int(cropTop))%").frame(width: 84, alignment: .leading); Slider(value: $cropTop, in: 0...25) }
        HStack { Text("Bottom \(Int(cropBottom))%").frame(width: 84, alignment: .leading); Slider(value: $cropBottom, in: 0...25) }
        HStack { Text("Left \(Int(cropLeft))%").frame(width: 84, alignment: .leading); Slider(value: $cropLeft, in: 0...25) }
        HStack { Text("Right \(Int(cropRight))%").frame(width: 84, alignment: .leading); Slider(value: $cropRight, in: 0...25) }
        TextField("Pages", text: $cropPages).textFieldStyle(.roundedBorder)
        Button("Crop Margins & Save…") {
            do {
                let out = try PDFProEngine.cropMargins(
                    data: sourceData,
                    margins: PDFCropMarginsPct(top: cropTop, right: cropRight, bottom: cropBottom, left: cropLeft, pageRange: cropPages)
                )
                onProducedPDF(out, "cropped", "Cropped PDF margins")
                dismiss()
            } catch { statusText = error.localizedDescription }
        }.buttonStyle(.borderedProminent)
    }

    @ViewBuilder
    private var metadataTab: some View {
        GroupBox("Double-Blind Leak Scanner & Metadata Purger") {
            VStack(alignment: .leading, spacing: 8) {
                TextField("Optional custom deny terms (comma-separated)", text: $denyTerms)
                    .textFieldStyle(.roundedBorder)
                    .onChange(of: denyTerms) { _, _ in refreshBlindScan() }
                Text("Detected text leaks: \(blindLeaks.count) · Binary Author: \(meta.author.isEmpty ? "empty" : meta.author)")
                    .font(.caption.monospaced())
                    .foregroundStyle(blindLeaks.isEmpty ? .green : .red)
                ForEach(Array(blindLeaks.prefix(5).enumerated()), id: \.offset) { _, f in
                    Text("• [\(f.category)] \(f.matched)").font(.caption2).foregroundStyle(.red).lineLimit(1)
                }
                Button("Strip Metadata & Export Blinded PDF…") {
                    do {
                        let out = try PDFProEngine.updateMetadata(data: sourceData, fields: meta, sanitizeForDoubleBlind: true)
                        onProducedPDF(out, "blinded-sanitized", "Stripped all PDF Info metadata")
                        dismiss()
                    } catch { statusText = error.localizedDescription }
                }.buttonStyle(.borderedProminent)
                Divider()
                Text("Acrobat Pro Bulk Search & Forensic Redact (200 DPI)").font(.caption.weight(.semibold))
                HStack {
                    TextField("Comma-separated terms to redact across all pages…", text: $redactSearchTerms)
                        .textFieldStyle(.roundedBorder)
                    Button("Search & Burn Redactions…") {
                        let terms = redactSearchTerms.split(separator: ",").map { String($0) }
                        let rects = PDFProEngine.findMatchRedactionRects(data: sourceData, terms: terms)
                        if rects.isEmpty {
                            statusText = "No matching terms found in PDF text."
                            return
                        }
                        do {
                            let out = try PDFProEngine.applyForensicRedactions(data: sourceData, redactionsByPage: rects, dpi: 200, stripMetadata: true)
                            let hitCount = rects.values.reduce(0) { $0 + $1.count }
                            onProducedPDF(out, "bulk-redacted", "Forensically redacted \(hitCount) match(es) across \(rects.count) page(s)")
                            dismiss()
                        } catch { statusText = error.localizedDescription }
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(.red)
                    .disabled(redactSearchTerms.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }.padding(6)
        }
        TextField("Title", text: $meta.title).textFieldStyle(.roundedBorder)
        TextField("Author", text: $meta.author).textFieldStyle(.roundedBorder)
        TextField("Subject", text: $meta.subject).textFieldStyle(.roundedBorder)
        TextField("Keywords", text: $meta.keywords).textFieldStyle(.roundedBorder)
        Button("Save Updated Metadata…") {
            do {
                let out = try PDFProEngine.updateMetadata(data: sourceData, fields: meta, sanitizeForDoubleBlind: false)
                onProducedPDF(out, "metadata", "Updated PDF Info metadata")
                dismiss()
            } catch { statusText = error.localizedDescription }
        }
    }

    @ViewBuilder
    private var formsTab: some View {
        if formFields.isEmpty {
            Text("No interactive AcroForm fields detected in this PDF.")
                .font(.caption).foregroundStyle(.secondary)
        } else {
            ForEach(formFields, id: \.name) { f in
                HStack {
                    Text(f.name).font(.caption.monospaced()).frame(width: 160, alignment: .leading)
                    if f.type == "checkbox" {
                        Toggle("", isOn: Binding(
                            get: { formChecks[f.name] ?? f.isChecked },
                            set: { formChecks[f.name] = $0 }
                        ))
                    } else {
                        TextField(f.name, text: Binding(
                            get: { formTextVals[f.name] ?? f.value },
                            set: { formTextVals[f.name] = $0 }
                        )).textFieldStyle(.roundedBorder)
                    }
                }
            }
            Toggle("Lock / Flatten filled fields (read-only)", isOn: $flattenForm)
            Button("Save Filled AcroForm PDF…") {
                do {
                    let out = try PDFProEngine.fillAcroForm(data: sourceData, values: formTextVals, checked: formChecks, flatten: flattenForm)
                    onProducedPDF(out, "filled", "Saved filled AcroForm PDF")
                    dismiss()
                } catch { statusText = error.localizedDescription }
            }.buttonStyle(.borderedProminent)
        }
    }

    private func refreshBlindScan() {
        let pages = PDFProEngine.extractAllPagesText(data: sourceData)
        let full = pages.map(\.text).joined(separator: "\n")
        let custom = denyTerms.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        blindLeaks = ResearchIntegrityEngine.auditDoubleBlind(text: full, customDenyTerms: custom)
    }
}

// MARK: - 3. Fill & Sign Electronic Signature Pad (macOS)

struct MacPDFSignatureSheet: View {
    let onCommitSignaturePNG: (Data, String) -> Void
    @Environment(\.dismiss) private var dismiss

    @State private var mode: Int = 0 // 0 = Draw, 1 = Type
    @State private var strokes: [[CGPoint]] = []
    @State private var activeStroke: [CGPoint] = []
    @State private var typedName: String = "Dr. A. Researcher"
    @State private var useBlueInk: Bool = false

    private var inkNSColor: NSColor { useBlueInk ? NSColor(srgbRed: 0.11, green: 0.27, blue: 0.49, alpha: 1) : NSColor(srgbRed: 0.08, green: 0.09, blue: 0.11, alpha: 1) }

    var body: some View {
        VStack(spacing: 12) {
            HStack {
                Text("Fill & Sign Signature").font(.headline)
                Spacer()
                Toggle("Blue Ink", isOn: $useBlueInk).toggleStyle(.checkbox).controlSize(.small)
                Button("Cancel") { dismiss() }.controlSize(.small)
            }

            Picker("", selection: $mode) {
                Text("Draw").tag(0)
                Text("Type").tag(1)
            }.pickerStyle(.segmented)

            if mode == 0 {
                ZStack {
                    Color.white
                    Canvas { ctx, _ in
                        for s in strokes + (activeStroke.isEmpty ? [] : [activeStroke]) {
                            guard s.count > 1 else { continue }
                            var path = Path()
                            path.move(to: s[0])
                            for pt in s.dropFirst() { path.addLine(to: pt) }
                            ctx.stroke(path, with: .color(Color(nsColor: inkNSColor)), style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
                        }
                    }
                    .gesture(
                        DragGesture(minimumDistance: 0)
                            .onChanged { val in activeStroke.append(val.location) }
                            .onEnded { _ in
                                if !activeStroke.isEmpty { strokes.append(activeStroke) }
                                activeStroke = []
                            }
                    )
                }
                .frame(width: 440, height: 150)
                .clipShape(RoundedRectangle(cornerRadius: 6))
                .overlay(RoundedRectangle(cornerRadius: 6).stroke(Color.secondary.opacity(0.35)))

                HStack {
                    Button("Clear") { strokes = []; activeStroke = [] }
                    Spacer()
                    Button("Embed Drawn Signature") {
                        if let png = renderDrawnPNG() {
                            onCommitSignaturePNG(png, "Drawn Signature")
                            dismiss()
                        }
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(strokes.isEmpty)
                }
            } else {
                TextField("Your name or initials", text: $typedName).textFieldStyle(.roundedBorder)
                ZStack {
                    Color.white
                    Text(typedName.isEmpty ? "Signature" : typedName)
                        .font(.custom("Georgia-Italic", size: 34))
                        .foregroundStyle(Color(nsColor: inkNSColor))
                }
                .frame(width: 440, height: 110)
                .clipShape(RoundedRectangle(cornerRadius: 6))
                .overlay(RoundedRectangle(cornerRadius: 6).stroke(Color.secondary.opacity(0.35)))

                HStack {
                    Spacer()
                    Button("Embed Typed Signature") {
                        if let png = renderTypedPNG() {
                            onCommitSignaturePNG(png, typedName)
                            dismiss()
                        }
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(typedName.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
        .padding(16)
        .frame(width: 480)
    }

    private func renderDrawnPNG() -> Data? {
        let size = NSSize(width: 440, height: 150)
        guard let rep = NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: Int(size.width * 2), pixelsHigh: Int(size.height * 2),
            bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
            colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
        ) else { return nil }
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
        let ctx = NSGraphicsContext.current!.cgContext
        ctx.scaleBy(x: 2, y: 2)
        ctx.setStrokeColor(inkNSColor.cgColor)
        ctx.setLineWidth(2.6)
        ctx.setLineCap(.round)
        ctx.setLineJoin(.round)
        for s in strokes where s.count > 1 {
            ctx.move(to: CGPoint(x: s[0].x, y: size.height - s[0].y))
            for pt in s.dropFirst() {
                ctx.addLine(to: CGPoint(x: pt.x, y: size.height - pt.y))
            }
            ctx.strokePath()
        }
        NSGraphicsContext.restoreGraphicsState()
        return rep.representation(using: .png, properties: [:])
    }

    private func renderTypedPNG() -> Data? {
        let size = NSSize(width: 520, height: 140)
        guard let rep = NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: Int(size.width), pixelsHigh: Int(size.height),
            bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
            colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
        ) else { return nil }
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
        let font = NSFont(name: "Georgia-Italic", size: 44) ?? NSFont.systemFont(ofSize: 40)
        let attrs: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: inkNSColor]
        (typedName as NSString).draw(at: NSPoint(x: 20, y: 44), withAttributes: attrs)
        NSGraphicsContext.restoreGraphicsState()
        return rep.representation(using: .png, properties: [:])
    }
}
