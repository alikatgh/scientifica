// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import AVFoundation
import PDFKit
import PencilKit
import ScientificaCore
import SwiftUI
import UIKit

enum MobileSection: String, CaseIterable, Identifiable {
    case library = "Library"
    case prisma = "PRISMA"
    case notebook = "Notebook"
    case toolkit = "Toolkit"
    case collab = "Lab Rooms"

    var id: String { rawValue }
    var symbol: String {
        switch self {
        case .library: return "books.vertical"
        case .prisma: return "checklist"
        case .notebook: return "flask"
        case .toolkit: return "wrench.and.screwdriver"
        case .collab: return "person.2.wave.2"
        }
    }
}

struct MobileRootTabView: View {
    @Bindable var state: MobileAppState
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @State private var selectedSection: MobileSection? = .library

    var body: some View {
        ZStack(alignment: .top) {
            if horizontalSizeClass == .regular {
                // Native iPadOS 2-column NavigationSplitView workstation layout
                NavigationSplitView {
                    List(MobileSection.allCases, selection: $selectedSection) { section in
                        Label(section.rawValue, systemImage: section.symbol)
                            .tag(section)
                    }
                    .navigationTitle("Scientifica")
                } detail: {
                    switch selectedSection ?? .library {
                    case .library: MobileLibraryTab(state: state)
                    case .prisma: MobilePrismaTab(state: state)
                    case .notebook: MobileNotebookTab(state: state)
                    case .toolkit: MobileToolkitTab(state: state)
                    case .collab: MobileCollabTab(state: state)
                    }
                }
            } else {
                // Native iPhone reachable TabView layout
                TabView {
                    MobileLibraryTab(state: state)
                        .tabItem { Label("Library", systemImage: "books.vertical") }

                    MobilePrismaTab(state: state)
                        .tabItem { Label("PRISMA", systemImage: "checklist") }

                    MobileNotebookTab(state: state)
                        .tabItem { Label("Notebook", systemImage: "flask") }

                    MobileToolkitTab(state: state)
                        .tabItem { Label("Toolkit", systemImage: "wrench.and.screwdriver") }

                    MobileCollabTab(state: state)
                        .tabItem { Label("Lab Rooms", systemImage: "person.2.wave.2") }
                }
            }

            if let msg = state.statusMessage, !msg.isEmpty {
                HStack(spacing: 8) {
                    Image(systemName: "info.circle.fill")
                        .foregroundStyle(.teal)
                    Text(msg)
                        .font(.caption.weight(.medium))
                        .lineLimit(2)
                    Spacer(minLength: 4)
                    Button {
                        state.statusMessage = nil
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundStyle(.secondary)
                    }
                    .buttonStyle(.plain)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(.secondary.opacity(0.25), lineWidth: 0.5))
                .padding(.horizontal, 12)
                .padding(.top, 8)
                .transition(.move(edge: .top).combined(with: .opacity))
            }
        }
    }
}

struct MobileLibraryTab: View {
    @Bindable var state: MobileAppState
    @State private var searchText: String = ""
    @State private var showAddDOI: Bool = false
    @State private var doiInput: String = ""

    private var filtered: [Publication] {
        guard !searchText.isEmpty else { return state.publications }
        let q = searchText.lowercased()
        return state.publications.filter {
            $0.title.lowercased().contains(q) || $0.allAuthorsDisplay.lowercased().contains(q) || $0.citekey.lowercased().contains(q)
        }
    }

    var body: some View {
        NavigationStack {
            List(filtered) { pub in
                NavigationLink {
                    MobilePublicationDetailView(state: state, publication: pub)
                } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(pub.title)
                            .font(.subheadline.weight(.semibold))
                            .lineLimit(2)
                        Text("\(pub.primaryAuthorsDisplay) · \(pub.yearDisplay)")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    .padding(.vertical, 2)
                }
            }
            .searchable(text: $searchText, prompt: "Search papers, authors, citekeys")
            .navigationTitle("Scientifica")
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button { showAddDOI = true } label: { Image(systemName: "plus") }
                }
            }
            .alert("Add by DOI / arXiv / PMID", isPresented: $showAddDOI) {
                TextField("e.g. 10.1038/s41586-021-03819-2", text: $doiInput)
                Button("Add") {
                    let id = doiInput
                    doiInput = ""
                    Task { await state.resolveAndAdd(identifier: id) }
                }
                Button("Cancel", role: .cancel) {}
            }
        }
    }
}

struct MobilePublicationDetailView: View {
    @Bindable var state: MobileAppState
    let publication: Publication
    @State private var showingPencilSheet = false
    @State private var ocrSummary: String? = nil
    @State private var ocrRunning = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text(publication.title)
                    .font(.title3.weight(.semibold))
                Text("\(publication.allAuthorsDisplay)\n\(publication.venue) (\(publication.yearDisplay))")
                    .font(.caption)
                    .foregroundStyle(.secondary)

                if let att = state.attachments.first(where: { $0.publicationID == publication.id && $0.kind.isPDF }),
                   let url = state.vault.resolveURL(for: att) {
                    NavigationLink {
                        MobilePDFStudioView(url: url, title: publication.title, citekey: publication.citekey)
                            .navigationTitle(publication.citekey)
                            .navigationBarTitleDisplayMode(.inline)
                    } label: {
                        Label("Read Native PDF (\(att.pageCount) pp.)", systemImage: "doc.richtext")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)

                    HStack(spacing: 8) {
                        Button {
                            showingPencilSheet = true
                        } label: {
                            Label("Apple Pencil Notes", systemImage: "pencil.tip.crop.circle")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.bordered)

                        Button {
                            ocrRunning = true
                            ocrSummary = nil
                            Task {
                                defer { ocrRunning = false }
                                if let data = try? Data(contentsOf: url) {
                                    let scanned = NativeOCREngine.detectScannedPages(in: data)
                                    if scanned.isEmpty {
                                        ocrSummary = "All pages already have searchable text."
                                    } else if let res = try? NativeOCREngine.ocrScannedPDF(pdfData: data, pages: Array(scanned.prefix(10))) {
                                        let chars = res.reduce(0) { $0 + $1.extractedText.count }
                                        ocrSummary = "Vision OCR indexed \(chars) chars across \(res.count) scanned page(s)."
                                    } else {
                                        ocrSummary = "Vision OCR could not process scanned pages."
                                    }
                                }
                            }
                        } label: {
                            Label(ocrRunning ? "Running OCR…" : "Vision OCR", systemImage: "text.viewfinder")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.bordered)
                        .disabled(ocrRunning)
                    }

                    if let ocrMsg = ocrSummary {
                        Text(ocrMsg)
                            .font(.caption.monospaced())
                            .foregroundStyle(.secondary)
                    }
                }

                Button {
                    let cite = CitationFormatter.bibliography(for: [publication], style: .apa7).plainText
                    UIPasteboard.general.string = cite
                } label: {
                    Label("Copy APA 7 Citation", systemImage: "doc.on.doc")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)

                Button {
                    let bundle = LegacyParityEngine.buildMultiSourceAIPrompt(papers: [publication])
                    UIPasteboard.general.string = bundle
                } label: {
                    Label("Copy Grounded AI Context [S1]", systemImage: "sparkles")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)

                let hasPDF = state.attachments.contains { $0.publicationID == publication.id && $0.kind.isPDF }
                let prov = LegacyParityEngine.buildSourceProvenance(for: publication, hasLocalPDF: hasPDF)
                VStack(alignment: .leading, spacing: 6) {
                    Text("Source Provenance")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    Text("\(prov.method) · \(prov.origin)")
                        .font(.caption)
                    if !prov.links.isEmpty {
                        HStack(spacing: 8) {
                            ForEach(prov.links.prefix(3)) { link in
                                Link(link.label, destination: link.url)
                                    .font(.caption.weight(.medium))
                            }
                        }
                    }
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.secondary.opacity(0.08))
                .clipShape(RoundedRectangle(cornerRadius: 8))

                if !publication.abstractText.isEmpty {
                    Text("Abstract")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    Text(publication.abstractText)
                        .font(.subheadline)
                }
            }
            .padding()
        }
        .userActivity(ApplePlatformServices.handoffActivityType) { activity in
            ApplePlatformServices.configureHandoffActivity(activity, for: publication)
        }
        .sheet(isPresented: $showingPencilSheet) {
            MobilePencilScratchpadSheet(title: publication.citekey) {
                showingPencilSheet = false
            }
        }
        .navigationTitle(publication.citekey)
        .navigationBarTitleDisplayMode(.inline)
    }
}

struct MobilePDFStudioView: View {
    let url: URL
    let title: String
    let citekey: String

    @State private var documentData: Data? = nil
    @State private var annotations: [PDFAnnotationRecord] = []
    @State private var showToolsSheet = false
    @State private var showSignSheet = false
    @State private var showAuditSheet = false
    @State private var customWatermark = "CONFIDENTIAL — DRAFT"
    @State private var customBatesPrefix = "STUDY-"
    @State private var customCropPct: Double = 6.0
    @State private var redactSearchTerms = ""
    @State private var isLockedPDF = false
    @State private var unlockPassword = ""
    @State private var statusBanner: String? = nil
    @State private var currentPageIndex: Int = 0
    @State private var exportedURL: URL? = nil
    @State private var signStrokes: [[CGPoint]] = []
    @State private var activeSignStroke: [CGPoint] = []

    var body: some View {
        VStack(spacing: 0) {
            if let status = statusBanner {
                HStack {
                    Text(status).font(.caption).lineLimit(2)
                    Spacer()
                    if let exp = exportedURL {
                        ShareLink(item: exp) {
                            Label("Share", systemImage: "square.and.arrow.up").font(.caption.weight(.semibold))
                        }
                    }
                    Button { statusBanner = nil } label: { Image(systemName: "xmark") }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(Color.accentColor.opacity(0.12))
            }

            if isLockedPDF {
                VStack(spacing: 12) {
                    Image(systemName: "lock.doc.fill").font(.largeTitle).foregroundStyle(Color.accentColor)
                    Text("Password-Protected PDF").font(.headline)
                    SecureField("Enter PDF Password", text: $unlockPassword)
                        .textFieldStyle(.roundedBorder)
                        .frame(maxWidth: 280)
                    Button("Unlock Locally") {
                        if let raw = documentData ?? (try? Data(contentsOf: url)),
                           let doc = PDFDocument(data: raw),
                           doc.unlock(withPassword: unlockPassword),
                           let unlocked = doc.dataRepresentation() {
                            documentData = unlocked
                            isLockedPDF = false
                            unlockPassword = ""
                            statusBanner = "Unlocked PDF (\(doc.pageCount) pages)."
                        } else {
                            statusBanner = "Incorrect PDF password."
                        }
                    }.buttonStyle(.borderedProminent)
                }
                .padding()
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                MobilePDFKitView(data: documentData, fallbackURL: url, currentPageIndex: $currentPageIndex)
            }
        }
        .onAppear {
            if documentData == nil {
                let raw = try? Data(contentsOf: url)
                documentData = raw
                if let raw, let doc = PDFDocument(data: raw) {
                    isLockedPDF = doc.isLocked
                }
            }
        }
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button {
                    let rec = PDFAnnotationRecord(
                        attachmentID: UUID(),
                        publicationID: UUID(),
                        pageIndex: currentPageIndex,
                        kind: .note,
                        color: .amber,
                        rects: [NormalizedRect(x: 0.7, y: 0.1, width: 0.22, height: 0.05)],
                        quotedText: "Mobile study note on p.\(currentPageIndex + 1)"
                    )
                    annotations.append(rec)
                    statusBanner = "Pinned note on p.\(currentPageIndex + 1) (\(annotations.count) total)."
                } label: {
                    Image(systemName: "note.text.badge.plus")
                }

                Button { showSignSheet = true } label: {
                    Image(systemName: "signature")
                }

                Button { showAuditSheet = true } label: {
                    Image(systemName: "checkmark.shield")
                }

                Button { showToolsSheet = true } label: {
                    Image(systemName: "wand.and.stars")
                }
            }
        }
        .sheet(isPresented: $showSignSheet) {
            NavigationStack {
                VStack(spacing: 16) {
                    Text("Draw your signature with finger or Apple Pencil, then embed onto page \(currentPageIndex + 1).")
                        .font(.caption).foregroundStyle(.secondary).multilineTextAlignment(.center)
                    ZStack {
                        Color.white
                        Canvas { ctx, _ in
                            for s in signStrokes + (activeSignStroke.isEmpty ? [] : [activeSignStroke]) {
                                guard s.count > 1 else { continue }
                                var path = Path()
                                path.move(to: s[0])
                                for pt in s.dropFirst() { path.addLine(to: pt) }
                                ctx.stroke(path, with: .color(.black), style: StrokeStyle(lineWidth: 2.6, lineCap: .round, lineJoin: .round))
                            }
                        }
                        .gesture(
                            DragGesture(minimumDistance: 0)
                                .onChanged { activeSignStroke.append($0.location) }
                                .onEnded { _ in
                                    if !activeSignStroke.isEmpty { signStrokes.append(activeSignStroke) }
                                    activeSignStroke = []
                                }
                        )
                    }
                    .frame(height: 180)
                    .clipShape(RoundedRectangle(cornerRadius: 10))
                    .overlay(RoundedRectangle(cornerRadius: 10).stroke(Color.secondary.opacity(0.35)))
                    HStack {
                        Button("Clear") { signStrokes = []; activeSignStroke = [] }.buttonStyle(.bordered)
                        Spacer()
                        Button("Embed on p.\(currentPageIndex + 1)") { embedMobileSignature() }
                            .buttonStyle(.borderedProminent)
                            .disabled(signStrokes.isEmpty)
                    }
                    Spacer()
                }
                .padding()
                .navigationTitle("Fill & Sign")
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { showSignSheet = false } } }
            }
        }
        .sheet(isPresented: $showAuditSheet) {
            let src = documentData ?? (try? Data(contentsOf: url)) ?? Data()
            let pages = PDFProEngine.extractAllPagesText(data: src)
            let stats = pages.flatMap { p in ResearchIntegrityEngine.runStatCheck(on: p.text).map { (p.page, $0) } }
            let leaks = ResearchIntegrityEngine.auditDoubleBlind(text: pages.map(\.text).joined(separator: "\n"))
            NavigationStack {
                List {
                    Section("In-PDF statcheck (\(stats.count))") {
                        if stats.isEmpty {
                            Text("No inline t/F/r/χ²/z statistics detected.").font(.caption).foregroundStyle(.secondary)
                        } else {
                            ForEach(Array(stats.enumerated()), id: \.offset) { _, item in
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("p.\(item.0) · \(item.1.status.rawValue)").font(.caption.weight(.semibold))
                                    Text(item.1.rawExcerpt).font(.caption2.monospaced())
                                }
                            }
                        }
                    }
                    Section("Double-Blind Leak Scan (\(leaks.count))") {
                        if leaks.isEmpty {
                            Text("0 identity leaks detected in PDF text.").font(.caption).foregroundStyle(.green)
                        } else {
                            ForEach(Array(leaks.prefix(20).enumerated()), id: \.offset) { _, l in
                                Text("[\(l.category)] \(l.matched)").font(.caption2).foregroundStyle(.red)
                            }
                        }
                    }
                }
                .navigationTitle("In-PDF Audit")
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Done") { showAuditSheet = false } } }
            }
        }
        .sheet(isPresented: $showToolsSheet) {
            NavigationStack {
                List {
                    Section("Configurable Parameters") {
                        TextField("Watermark Text", text: $customWatermark)
                        TextField("Bates Prefix", text: $customBatesPrefix)
                        HStack {
                            Text("Crop Margin: \(Int(customCropPct))%")
                            Slider(value: $customCropPct, in: 0...20, step: 1)
                        }
                    }
                    Section("Acrobat Pro Document Engineering (100% Local)") {
                        Button("Run Journal Preflight (IEEE / Blind)") {
                            guard let src = documentData ?? (try? Data(contentsOf: url)) else { return }
                            let rep = PDFProEngine.preflightPDF(data: src, profile: "ieee")
                            statusBanner = "IEEE Preflight (\(rep.pageCount) pp.): \(rep.failCount) FAIL · \(rep.warnCount) WARN"
                            showToolsSheet = false
                        }
                        Button("Optimize & Compact PDF") { applyTool("optimize") }
                        Button("Auto-Detect Headings → PDF /Outlines TOC") { applyTool("autoToc") }
                        Button("Extract Bibliography (.bib) & Document Stats") {
                            guard let src = documentData ?? (try? Data(contentsOf: url)) else { return }
                            let refs = PDFProEngine.extractReferences(data: src)
                            let st = PDFProEngine.computeDocumentStats(data: src)
                            if !refs.isEmpty {
                                UIPasteboard.general.string = PDFProEngine.exportReferencesBibTeX(refs)
                            }
                            statusBanner = "\(st.wordCount) words (~\(st.estimatedReadMinutes)m) · \(st.headingCount) headings · \(refs.count) refs\(refs.isEmpty ? "" : " (BibTeX copied)")"
                            showToolsSheet = false
                        }
                        Button("Rotate Current Page 90° CW") { applyTool("rotate") }
                        Button("Insert Blank Cover Page") { applyTool("blankCover") }
                        Button("Apply Watermark (“\(customWatermark)”)") { applyTool("watermark") }
                        Button("Stamp Headers & Bates (“\(customBatesPrefix)0001”)") { applyTool("bates") }
                        Button("Crop Margins (\(Int(customCropPct))%)") { applyTool("crop") }
                        Button("Double-Blind Metadata Sanitizer") { applyTool("blind") }
                        TextField("Bulk Search & Redact terms (comma-separated)", text: $redactSearchTerms)
                        Button("Search & Burn 200-DPI Redactions") { applyTool("bulkRedact") }
                            .disabled(redactSearchTerms.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                    Section("Export & Share") {
                        Button("Burn \(annotations.count) Marks into Annotated PDF") { applyTool("annotated") }
                        Button("Export Current Page as 300-DPI PNG") { applyTool("snip300") }
                        Button("Copy Adobe XFDF (.xfdf)") {
                            let xml = PDFProEngine.exportAnnotationsXFDF(annotations: annotations, fileName: "\(citekey).pdf")
                            UIPasteboard.general.string = xml
                            statusBanner = "Copied XFDF XML (\(annotations.count) marks)."
                            showToolsSheet = false
                        }
                        Button("Copy Referee Summary (.md)") {
                            let md = PDFProEngine.exportRefereeSummaryMarkdown(title: title, citekey: citekey, annotations: annotations)
                            UIPasteboard.general.string = md
                            statusBanner = "Copied Referee Summary Markdown."
                            showToolsSheet = false
                        }
                    }
                }
                .navigationTitle("PDF Pro Tools")
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Done") { showToolsSheet = false } }
                }
            }
        }
    }

    private func applyTool(_ mode: String) {
        guard let src = documentData ?? (try? Data(contentsOf: url)) else { return }
        do {
            let out: Data
            let filename: String
            switch mode {
            case "rotate":
                let count = PDFDocument(data: src)?.pageCount ?? 1
                let ops = (1...max(1, count)).map { p in PDFPageOperation(sourcePage: p, rotateDelta: p == currentPageIndex + 1 ? 90 : 0) }
                out = try PDFProEngine.organizePages(data: src, operations: ops)
                documentData = out
                filename = "\(citekey)-rotated.pdf"
            case "blankCover":
                let count = PDFDocument(data: src)?.pageCount ?? 1
                let ops = [PDFPageOperation(sourcePage: 0)] + (1...max(1, count)).map { PDFPageOperation(sourcePage: $0) }
                out = try PDFProEngine.organizePages(data: src, operations: ops)
                documentData = out
                filename = "\(citekey)-with-cover.pdf"
            case "watermark":
                out = try PDFProEngine.applyWatermark(data: src, options: PDFWatermarkOptions(text: customWatermark))
                documentData = out
                filename = "\(citekey)-watermarked.pdf"
            case "bates":
                out = try PDFProEngine.applyHeaderFooterAndBates(data: src, options: PDFHeaderFooterBatesOptions(batesPrefix: customBatesPrefix, batesStart: 1))
                documentData = out
                filename = "\(citekey)-bates.pdf"
            case "crop":
                out = try PDFProEngine.cropMargins(data: src, margins: PDFCropMarginsPct(top: customCropPct, right: customCropPct, bottom: customCropPct, left: customCropPct))
                documentData = out
                filename = "\(citekey)-cropped.pdf"
            case "blind":
                out = try PDFProEngine.updateMetadata(data: src, fields: PDFMetadataFields(), sanitizeForDoubleBlind: true)
                filename = "\(citekey)-blinded.pdf"
            case "optimize":
                let res = try PDFProEngine.optimizePDF(data: src, stripMetadata: false)
                out = res.data
                documentData = out
                filename = "\(citekey)-optimized.pdf"
            case "autoToc":
                let res = try PDFProEngine.autoBuildOutlines(data: src)
                out = res.data
                documentData = out
                filename = "\(citekey)-auto-toc.pdf"
            case "bulkRedact":
                let terms = redactSearchTerms.split(separator: ",").map { String($0) }
                let rects = PDFProEngine.findMatchRedactionRects(data: src, terms: terms)
                guard !rects.isEmpty else {
                    statusBanner = "No matches found for bulk redaction."
                    showToolsSheet = false
                    return
                }
                out = try PDFProEngine.applyForensicRedactions(data: src, redactionsByPage: rects, dpi: 200, stripMetadata: true)
                documentData = out
                filename = "\(citekey)-bulk-redacted.pdf"
            case "annotated":
                out = try PDFProEngine.exportAnnotatedPDF(data: src, annotations: annotations)
                filename = "\(citekey)-annotated.pdf"
            case "snip300":
                out = try PDFProEngine.renderHighDPISnipPNG(data: src, pageIndex: currentPageIndex, dpi: 300)
                filename = "\(citekey)-p\(currentPageIndex + 1)-300dpi.png"
            default:
                return
            }
            let tmp = FileManager.default.temporaryDirectory.appendingPathComponent(filename)
            try out.write(to: tmp, options: .atomic)
            exportedURL = tmp
            statusBanner = "Ready: \(filename) (\(out.count / 1024) KB)"
            showToolsSheet = false
        } catch {
            statusBanner = "PDF Pro error: \(error.localizedDescription)"
            showToolsSheet = false
        }
    }

    private func embedMobileSignature() {
        guard let src = documentData ?? (try? Data(contentsOf: url)), !signStrokes.isEmpty else { return }
        let allPts = signStrokes.flatMap { $0 }
        let minX = allPts.map(\.x).min() ?? 0
        let maxX = allPts.map(\.x).max() ?? 480
        let minY = allPts.map(\.y).min() ?? 0
        let maxY = allPts.map(\.y).max() ?? 180
        let spanX = max(1, maxX - minX)
        let spanY = max(1, maxY - minY)
        let pad: CGFloat = 14
        let outW: CGFloat = 480, outH: CGFloat = 180
        let scale = min((outW - pad * 2) / spanX, (outH - pad * 2) / spanY)
        let offsetX = (outW - spanX * scale) * 0.5 - minX * scale
        let offsetY = (outH - spanY * scale) * 0.5 - minY * scale

        let renderer = UIGraphicsImageRenderer(size: CGSize(width: outW, height: outH))
        let img = renderer.image { ctx in
            let cg = ctx.cgContext
            cg.setStrokeColor(UIColor.black.cgColor)
            cg.setLineWidth(3.0)
            cg.setLineCap(.round)
            cg.setLineJoin(.round)
            for s in signStrokes where s.count > 1 {
                let mapPt: (CGPoint) -> CGPoint = { CGPoint(x: $0.x * scale + offsetX, y: $0.y * scale + offsetY) }
                cg.move(to: mapPt(s[0]))
                for pt in s.dropFirst() { cg.addLine(to: mapPt(pt)) }
                cg.strokePath()
            }
        }
        guard let png = img.pngData() else { return }
        do {
            let out = try PDFProEngine.embedSignaturePNG(data: src, pngData: png, pageIndex: currentPageIndex)
            documentData = out
            let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("\(citekey)-signed.pdf")
            try out.write(to: tmp, options: .atomic)
            exportedURL = tmp
            statusBanner = "Embedded signature on p.\(currentPageIndex + 1)."
            signStrokes = []
            showSignSheet = false
        } catch {
            statusBanner = "Signature embed error: \(error.localizedDescription)"
            showSignSheet = false
        }
    }
}

struct MobilePDFKitView: UIViewRepresentable {
    let data: Data?
    let fallbackURL: URL
    @Binding var currentPageIndex: Int

    func makeCoordinator() -> Coordinator { Coordinator(currentPageIndex: $currentPageIndex) }

    func makeUIView(context: Context) -> PDFView {
        let v = PDFView()
        v.autoScales = true
        v.displayMode = .singlePageContinuous
        v.document = data.flatMap { PDFDocument(data: $0) } ?? PDFDocument(url: fallbackURL)
        NotificationCenter.default.addObserver(
            context.coordinator,
            selector: #selector(Coordinator.pageChanged(_:)),
            name: .PDFViewPageChanged,
            object: v
        )
        return v
    }

    func updateUIView(_ uiView: PDFView, context: Context) {
        if let data {
            let h = data.hashValue
            if context.coordinator.lastDataHash != h || context.coordinator.lastByteCount != data.count {
                context.coordinator.lastDataHash = h
                context.coordinator.lastByteCount = data.count
                uiView.document = PDFDocument(data: data)
            }
        }
    }

    static func dismantleUIView(_ uiView: PDFView, coordinator: Coordinator) {
        NotificationCenter.default.removeObserver(coordinator, name: .PDFViewPageChanged, object: uiView)
    }

    final class Coordinator: NSObject {
        @Binding var currentPageIndex: Int
        var lastByteCount: Int = 0
        var lastDataHash: Int = 0
        init(currentPageIndex: Binding<Int>) { _currentPageIndex = currentPageIndex }
        deinit { NotificationCenter.default.removeObserver(self) }
        @objc func pageChanged(_ note: Notification) {
            guard let v = note.object as? PDFView, let page = v.currentPage, let doc = v.document else { return }
            currentPageIndex = doc.index(for: page)
        }
    }
}

struct MobilePrismaTab: View {
    @Bindable var state: MobileAppState
    @State private var exclusionReason: ExclusionReason = .wrongStudyDesign

    var body: some View {
        NavigationStack {
            List(state.publications) { pub in
                let rec = state.screeningRecord(for: pub.id)
                VStack(alignment: .leading, spacing: 8) {
                    Text(pub.title)
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(2)
                    Text("Current: \(rec.finalDecision.rawValue)")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    HStack(spacing: 10) {
                        Button("Include") { state.castPrismaVote(pubID: pub.id, decision: .include) }
                            .buttonStyle(.borderedProminent)
                            .tint(.green)
                            .controlSize(.small)
                        Button("Maybe") { state.castPrismaVote(pubID: pub.id, decision: .maybe) }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                        Button("Exclude") { state.castPrismaVote(pubID: pub.id, decision: .exclude, reason: exclusionReason) }
                            .buttonStyle(.borderedProminent)
                            .tint(.red)
                            .controlSize(.small)
                    }
                }
                .padding(.vertical, 4)
            }
            .navigationTitle("PRISMA Screening")
        }
    }
}

struct MobileNotebookTab: View {
    @Bindable var state: MobileAppState
    @State private var showNew: Bool = false
    @State private var title: String = ""
    @State private var hypothesis: String = ""
    @State private var observations: String = ""

    var body: some View {
        NavigationStack {
            List(state.labEntries) { entry in
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text(entry.projectCode).font(.caption.monospaced()).foregroundStyle(.teal)
                        Spacer()
                        if entry.isWitnessed {
                            Label(entry.verifyWitnessIntegrity() ? "Verified" : "Modified", systemImage: "checkmark.seal.fill")
                                .font(.caption2)
                                .foregroundStyle(entry.verifyWitnessIntegrity() ? .green : .orange)
                        }
                    }
                    Text(entry.title).font(.subheadline.weight(.semibold))
                    if !entry.observations.isEmpty {
                        Text(entry.observations).font(.caption).foregroundStyle(.secondary).lineLimit(2)
                    }
                    HStack(spacing: 8) {
                        if !entry.isWitnessed {
                            Button("Seal SHA-256 Witness") { state.sealEntry(entry) }
                                .buttonStyle(.bordered)
                                .controlSize(.mini)
                        }
                        if let pdfData = try? PDFProEngine.renderFormattedReportPDF(
                            title: "\(entry.projectCode): \(entry.title)",
                            subtitle: "Electronic Lab Notebook · \(entry.hypothesisStatus.rawValue)",
                            footer: entry.witnessSHA256.map { "SHA-256: \($0.prefix(40))..." } ?? "UNSEALED DRAFT",
                            sections: [
                                ("Hypothesis", entry.hypothesis.isEmpty ? "Not recorded." : entry.hypothesis),
                                ("Observations", entry.observations.isEmpty ? "Not recorded." : entry.observations)
                            ]
                        ) {
                            let tmpURL = FileManager.default.temporaryDirectory.appendingPathComponent("\(entry.projectCode.lowercased())-witnessed.pdf")
                            let _ = try? pdfData.write(to: tmpURL, options: .atomic)
                            ShareLink(item: tmpURL) {
                                Label("Export PDF", systemImage: "doc.richtext")
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.mini)
                        }
                    }
                }
            }
            .navigationTitle("Lab Notebook")
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button { showNew = true } label: { Image(systemName: "plus") }
                }
            }
            .sheet(isPresented: $showNew) {
                NavigationStack {
                    Form {
                        TextField("Experiment Title", text: $title)
                        TextField("Hypothesis", text: $hypothesis, axis: .vertical)
                        TextField("Bench Observations", text: $observations, axis: .vertical)
                    }
                    .navigationTitle("New Bench Entry")
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { showNew = false } }
                        ToolbarItem(placement: .confirmationAction) {
                            Button("Save & Seal") {
                                state.createAndSaveLabEntry(title: title, hypothesis: hypothesis, observations: observations, sealNow: true)
                                title = ""; hypothesis = ""; observations = ""
                                showNew = false
                            }
                        }
                    }
                }
            }
        }
    }
}

struct MobileToolkitTab: View {
    @Bindable var state: MobileAppState
    @State private var query: String = ""

    private var results: [OmniSearchResult] {
        OmniCommandCatalog.search(query: query, publications: state.publications, limit: 30)
    }

    var body: some View {
        NavigationStack {
            List(results) { item in
                Button {
                    UIPasteboard.general.string = item.copyValue ?? item.title
                } label: {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(item.title)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.primary)
                        Text(item.subtitle)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
            }
            .searchable(text: $query, prompt: "532 nm to eV · MW C6H12O6 · grim 3.45 18 · EcoRI")
            .navigationTitle("500+ Scientific Tools")
        }
    }
}

struct MobileCollabTab: View {
    @Bindable var state: MobileAppState
    @State private var inviteCode: String = ""
    @State private var pairingInput: String = ""
    @State private var vaultName: String = "Personal Research Vault"
    @State private var showingQRScanner: Bool = false

    var body: some View {
        NavigationStack {
            Form {
                Section("Cross-Device Personal Sync (All 6 Platforms)") {
                    if let cfg = state.syncVaultConfig {
                        VStack(alignment: .leading, spacing: 4) {
                            HStack(spacing: 6) {
                                Text(cfg.vaultName).font(.subheadline.weight(.semibold))
                                if cfg.e2eeEnabled {
                                    Label("E2EE", systemImage: "lock.shield")
                                        .font(.caption2.monospaced())
                                        .foregroundStyle(.green)
                                }
                            }
                            Text("Revision \(cfg.lastRevision) · \(max(1, cfg.devices.count)) device(s)")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        Button(state.isBusy ? "Syncing…" : "Sync Now") {
                            Task { await state.syncPersonalWorkspaceNow() }
                        }
                        .disabled(state.isBusy)
                        Button("Copy scientifica://sync Pairing URI") {
                            UIPasteboard.general.string = WorkspaceSyncService.buildPairingURI(config: cfg)
                            state.statusMessage = "Copied pairing URI to clipboard."
                        }
                        Button("Disconnect Vault", role: .destructive) {
                            state.disconnectPersonalSyncVault()
                        }
                    } else {
                        TextField("New Vault Name", text: $vaultName)
                        Button("Create Zero-Knowledge E2EE Vault") {
                            Task { await state.createPersonalSyncVault(name: vaultName) }
                        }
                        .disabled(state.isBusy)
                        Button {
                            showingQRScanner = true
                        } label: {
                            Label("Scan Pairing QR Code", systemImage: "qrcode.viewfinder")
                        }
                        .disabled(state.isBusy)
                        TextField("Or paste scientifica://sync URI", text: $pairingInput)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                        Button("Connect & Sync Device") {
                            let input = pairingInput
                            pairingInput = ""
                            Task { await state.connectPersonalSyncVault(pairingInput: input) }
                        }
                        .disabled(pairingInput.trimmingCharacters(in: .whitespaces).isEmpty || state.isBusy)
                    }
                    if let msg = state.statusMessage {
                        Text(msg).font(.caption).foregroundStyle(.secondary)
                    }
                }

                Section("Join Lab Room (Sync with macOS Brain)") {
                    TextField("Invite Code (SCI-XXXX-XXXX)", text: $inviteCode)
                        .textInputAutocapitalization(.characters)
                    Button("Join Room") {
                        let code = inviteCode
                        inviteCode = ""
                        Task { await state.joinRoom(inviteCode: code) }
                    }
                    .disabled(inviteCode.trimmingCharacters(in: .whitespaces).isEmpty || state.isBusy)
                }

                Section("Connected Rooms") {
                    ForEach(state.labRooms) { room in
                        Button {
                            Task { await state.refreshRoom(room) }
                        } label: {
                            HStack {
                                VStack(alignment: .leading) {
                                    Text(room.name).font(.subheadline.weight(.semibold))
                                    Text(room.inviteCode).font(.caption.monospaced()).foregroundStyle(.secondary)
                                }
                                Spacer()
                                Image(systemName: "arrow.clockwise")
                            }
                        }
                    }
                }

                if let snap = state.activeSnapshot {
                    Section("Synced Snapshot: \(snap.roomName)") {
                        Text("Members: \(snap.members.count) · Papers: \(snap.publications.count) · Comments: \(snap.comments.count)")
                            .font(.caption)
                    }
                }
            }
            .navigationTitle("Lab Rooms")
            .sheet(isPresented: $showingQRScanner) {
                MobileQRPairingScannerSheet { scannedPayload in
                    showingQRScanner = false
                    Task { await state.connectPersonalSyncVault(pairingInput: scannedPayload) }
                } onCancel: {
                    showingQRScanner = false
                }
            }
        }
    }
}

/// Native iOS/iPadOS AVFoundation QR Code Scanner for 1-second pairing with Web/Desktop Sync Vaults.
private struct MobileQRPairingScannerSheet: View {
    let onScanned: (String) -> Void
    let onCancel: () -> Void
    @State private var cameraError: String? = nil

    var body: some View {
        NavigationStack {
            ZStack {
                if let err = cameraError {
                    ContentUnavailableView("Camera Unavailable", systemImage: "camera.fill", description: Text(err))
                } else {
                    AVFoundationQRCameraView(onCodeDetected: onScanned, onError: { cameraError = $0 })
                        .ignoresSafeArea()
                    VStack {
                        Spacer()
                        Text("Point camera at the Scientifica Pairing QR code")
                            .font(.footnote.weight(.medium))
                            .padding(.horizontal, 14)
                            .padding(.vertical, 8)
                            .background(.ultraThinMaterial, in: Capsule())
                            .padding(.bottom, 32)
                    }
                }
            }
            .navigationTitle("Scan Pairing QR")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel", action: onCancel)
                }
            }
        }
    }
}

private struct AVFoundationQRCameraView: UIViewControllerRepresentable {
    let onCodeDetected: (String) -> Void
    let onError: (String) -> Void

    func makeUIViewController(context: Context) -> QRScannerViewController {
        let vc = QRScannerViewController()
        vc.onCodeDetected = onCodeDetected
        vc.onError = onError
        return vc
    }

    func updateUIViewController(_ uiViewController: QRScannerViewController, context: Context) {}

    final class QRScannerViewController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
        var onCodeDetected: ((String) -> Void)?
        var onError: ((String) -> Void)?
        private let session = AVCaptureSession()
        private var previewLayer: AVCaptureVideoPreviewLayer?
        private var didEmit = false

        override func viewDidLoad() {
            super.viewDidLoad()
            view.backgroundColor = .black
            guard let device = AVCaptureDevice.default(for: .video) else {
                onError?("No video camera is available on this device.")
                return
            }
            do {
                let input = try AVCaptureDeviceInput(device: device)
                if session.canAddInput(input) { session.addInput(input) }
                let output = AVCaptureMetadataOutput()
                if session.canAddOutput(output) {
                    session.addOutput(output)
                    output.setMetadataObjectsDelegate(self, queue: .main)
                    output.metadataObjectTypes = [.qr]
                }
                let layer = AVCaptureVideoPreviewLayer(session: session)
                layer.videoGravity = .resizeAspectFill
                layer.frame = view.bounds
                view.layer.addSublayer(layer)
                previewLayer = layer
                DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                    self?.session.startRunning()
                }
            } catch {
                onError?("Could not start camera: \(error.localizedDescription)")
            }
        }

        override func viewDidLayoutSubviews() {
            super.viewDidLayoutSubviews()
            previewLayer?.frame = view.bounds
        }

        override func viewWillDisappear(_ animated: Bool) {
            super.viewWillDisappear(animated)
            if session.isRunning {
                DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                    self?.session.stopRunning()
                }
            }
        }

        func metadataOutput(
            _ output: AVCaptureMetadataOutput,
            didOutput metadataObjects: [AVMetadataObject],
            from connection: AVCaptureConnection
        ) {
            guard !didEmit,
                  let obj = metadataObjects.first as? AVMetadataMachineReadableCodeObject,
                  obj.type == .qr,
                  let payload = obj.stringValue,
                  WorkspaceSyncService.parsePairingInputWithFlags(payload) != nil else { return }
            didEmit = true
            session.stopRunning()
            onCodeDetected?(payload)
        }
    }
}

/// Native iOS/iPadOS PencilKit canvas supporting Apple Pencil pressure, tilt & PKToolPicker.
private struct MobilePencilScratchpadSheet: View {
    let title: String
    let onDone: () -> Void
    @State private var drawing = PKDrawing()

    var body: some View {
        NavigationStack {
            PencilKitCanvasRepresentable(drawing: $drawing)
                .ignoresSafeArea(.container, edges: .bottom)
                .navigationTitle("Pencil Notes · \(title)")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Clear") { drawing = PKDrawing() }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Done", action: onDone)
                    }
                }
        }
    }
}

private struct PencilKitCanvasRepresentable: UIViewRepresentable {
    @Binding var drawing: PKDrawing

    func makeUIView(context: Context) -> PKCanvasView {
        let canvas = PKCanvasView()
        canvas.drawingPolicy = .anyInput
        canvas.backgroundColor = .systemBackground
        canvas.drawing = drawing
        let picker = PKToolPicker()
        picker.setVisible(true, forFirstResponder: canvas)
        picker.addObserver(canvas)
        canvas.becomeFirstResponder()
        return canvas
    }

    func updateUIView(_ uiView: PKCanvasView, context: Context) {
        if uiView.drawing.bounds != drawing.bounds && drawing.strokes.isEmpty {
            uiView.drawing = drawing
        }
    }
}
