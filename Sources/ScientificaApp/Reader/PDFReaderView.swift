// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import AVFoundation
import AppKit
import PDFKit
import ScientificaCore
import SwiftUI

enum ReaderDrawerTab: String, CaseIterable, Identifiable {
    case annotations = "Annotations"
    case outline = "Outline"
    case pages = "Pages"
    var id: String { rawValue }
}

struct PDFReaderView: View {
    @Bindable var state: AppState
    let attachment: Attachment

    @State private var showLeftDrawer = true
    @State private var drawerTab: ReaderDrawerTab = .annotations
    @State private var activeColor: AnnotationColor = .amber
    @State private var findVisible = false
    @State private var findQuery = ""
    @State private var findMatches: [PDFSelection] = []
    @State private var findIndex = 0
    @State private var currentPage = 1
    @State private var totalPages = 1
    @State private var zoomTrigger = 0
    @State private var zoomDelta: CGFloat = 1.0
    @State private var selectedText = ""
    @State private var speechActive = false
    @State private var speechRate: Float = 0.52
    @State private var synthesizer = AVSpeechSynthesizer()
    @State private var pdfDocument: PDFDocument? = nil
    @State private var pdfViewRef = PDFViewBox()
    @State private var pinnedPageIndex: Int? = nil

    var body: some View {
        VStack(spacing: 0) {
            readerToolbar
            if findVisible {
                Divider()
                findBar
            }
            if speechActive {
                Divider()
                speechBar
            }
            if let pinned = pinnedPageIndex, let page = pdfDocument?.page(at: pinned) {
                Divider()
                HStack(spacing: 10) {
                    let thumb = page.thumbnail(of: NSSize(width: 72, height: 92), for: .cropBox)
                    Image(nsImage: thumb)
                        .resizable()
                        .aspectRatio(contentMode: .fit)
                        .frame(width: 54, height: 68)
                        .clipShape(RoundedRectangle(cornerRadius: 4))
                        .overlay(RoundedRectangle(cornerRadius: 4).stroke(ScientificaTheme.separator, lineWidth: 0.5))
                    VStack(alignment: .leading, spacing: 3) {
                        Text("Pinned Reference Page \(pinned + 1)")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(ScientificaTheme.accent)
                        Text((page.string ?? "").prefix(260).replacingOccurrences(of: "\n", with: " "))
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .lineLimit(3)
                    }
                    Spacer()
                    Button("Jump") {
                        pdfViewRef.view?.go(to: page)
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.mini)
                    Button {
                        pinnedPageIndex = nil
                    } label: {
                        Image(systemName: "xmark")
                    }
                    .buttonStyle(.plain)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(ScientificaTheme.secondarySurface)
            }
            Divider()

            HSplitView {
                if showLeftDrawer {
                    readerLeftDrawer
                        .frame(minWidth: 200, idealWidth: 235, maxWidth: 310)
                }

                if let doc = pdfDocument {
                    PDFKitCanvasRepresentable(
                        document: doc,
                        flowMode: state.readerFlowMode,
                        zoomMode: state.readerZoomMode,
                        jumpTarget: state.pendingPDFJump?.attachmentID == attachment.id ? state.pendingPDFJump : nil,
                        box: pdfViewRef,
                        onPageChanged: { page in
                            currentPage = page
                            state.activePDFCurrentPage = page
                        },
                        onSelectionChanged: { selection in
                            selectedText = selection
                            state.activePDFSelectedText = selection
                        }
                    )
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else {
                    ContentUnavailableView(
                        "Unable to Open PDF",
                        systemImage: "exclamationmark.triangle",
                        description: Text("The PDF file '\(attachment.filename)' could not be loaded from disk.")
                    )
                }
            }
        }
        .onAppear { loadDocument() }
        .onChange(of: attachment.id) { _, _ in loadDocument() }
        .onDisappear { synthesizer.stopSpeaking(at: .immediate) }
    }

    private func loadDocument() {
        guard let url = state.vault.resolveURL(for: attachment) else {
            pdfDocument = nil
            return
        }
        let accessed = url.startAccessingSecurityScopedResource()
        defer { if accessed { url.stopAccessingSecurityScopedResource() } }
        if let data = try? Data(contentsOf: url), let doc = PDFDocument(data: data) {
            pdfDocument = doc
            totalPages = max(1, doc.pageCount)
        } else {
            pdfDocument = nil
        }
    }

    private var readerToolbar: some View {
        HStack(spacing: 6) {
            Button {
                showLeftDrawer.toggle()
            } label: {
                Image(systemName: "sidebar.squares.leading")
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
            .help("Toggle Annotations / Outline / Pages")

            Picker("Flow", selection: $state.readerFlowMode) {
                ForEach(ReaderFlowMode.allCases) { mode in
                    Text(mode.rawValue).tag(mode)
                }
            }
            .labelsHidden()
            .frame(width: 98)
            .controlSize(.small)

            HStack(spacing: 2) {
                Button {
                    pdfViewRef.view?.zoomOut(nil)
                } label: { Image(systemName: "minus.magnifyingglass") }
                .buttonStyle(.bordered)
                .controlSize(.small)

                Button {
                    pdfViewRef.view?.autoScales = true
                } label: { Text("Fit") }
                .buttonStyle(.bordered)
                .controlSize(.small)

                Button {
                    pdfViewRef.view?.zoomIn(nil)
                } label: { Image(systemName: "plus.magnifyingglass") }
                .buttonStyle(.bordered)
                .controlSize(.small)
            }

            Divider().frame(height: 16)

            // Annotation color & actions
            HStack(spacing: 4) {
                ForEach(AnnotationColor.allCases) { col in
                    Circle()
                        .fill(ScientificaTheme.color(for: col))
                        .frame(width: 12, height: 12)
                        .overlay(
                            Circle().stroke(Color.primary, lineWidth: activeColor == col ? 1.5 : 0)
                        )
                        .onTapGesture { activeColor = col }
                }

                Button {
                    createAnnotation(kind: .highlight)
                } label: {
                    Image(systemName: "highlighter")
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .disabled(selectedText.isEmpty)
                .help("Highlight Selected Text")

                Button {
                    createAnnotation(kind: .underline)
                } label: {
                    Image(systemName: "underline")
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .disabled(selectedText.isEmpty)
                .help("Underline Selected Text")

                Button {
                    captureCurrentPageFigureForChat()
                } label: {
                    Image(systemName: "camera.viewfinder")
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .help("Capture Current Page Snapshot for Vision AI Chat")
            }

            if !selectedText.isEmpty {
                Button {
                    state.stagePDFPassage(text: selectedText, pageNumber: currentPage, attachment: attachment)
                } label: {
                    Label("Stage for Chat", systemImage: "text.quote")
                        .font(.caption.weight(.medium))
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.small)
            }

            Spacer()

            let estTotal = state.publications.first(where: { $0.id == attachment.publicationID })?.estimatedReadingMinutes
                ?? ReadingTimeEstimator.estimateMinutes(wordCount: 0, pageCount: totalPages)
            let estLeft = ReadingTimeEstimator.remainingMinutes(totalMinutes: estTotal, currentPage: currentPage, totalPages: totalPages)
            Text("p. \(currentPage)/\(totalPages) · ~\(estLeft)m left")
                .font(.caption.monospacedDigit())
                .foregroundStyle(.secondary)

            Button {
                let idx = max(0, currentPage - 1)
                pinnedPageIndex = (pinnedPageIndex == idx) ? nil : idx
            } label: {
                Image(systemName: pinnedPageIndex != nil ? "pin.fill" : "pin")
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
            .help("Pin Current Page (Figure/Equation Peek while reading ahead)")

            Button {
                findVisible.toggle()
            } label: {
                Image(systemName: "magnifyingglass")
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
            .help("Find in PDF (⌘F)")

            Button {
                speechActive.toggle()
                if !speechActive { synthesizer.stopSpeaking(at: .immediate) }
            } label: {
                Image(systemName: speechActive ? "speaker.wave.2.fill" : "speaker.wave.2")
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
            .help("Read Aloud (Offline macOS Speech)")

            Button {
                state.splitComparisonEnabled.toggle()
            } label: {
                Image(systemName: "rectangle.split.2x1")
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
            .help("Toggle Side-by-Side Paper Comparison")
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background(ScientificaTheme.surface)
    }

    private var findBar: some View {
        HStack(spacing: 8) {
            TextField("Find in PDF…", text: $findQuery)
                .textFieldStyle(.roundedBorder)
                .controlSize(.small)
                .frame(width: 220)
                .onSubmit { runFind() }

            Button("Search") { runFind() }
                .controlSize(.small)

            if !findMatches.isEmpty {
                Text("\(findIndex + 1) of \(findMatches.count)")
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(.secondary)
                Button { stepFind(-1) } label: { Image(systemName: "chevron.up") }.controlSize(.small)
                Button { stepFind(1) } label: { Image(systemName: "chevron.down") }.controlSize(.small)
            }
            Spacer()
            Button {
                findVisible = false
                pdfViewRef.view?.highlightedSelections = nil
            } label: {
                Image(systemName: "xmark")
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(ScientificaTheme.secondarySurface)
    }

    private var speechBar: some View {
        HStack(spacing: 10) {
            Image(systemName: "headphones")
                .foregroundStyle(ScientificaTheme.accent)
            Text("Read Aloud (Page \(currentPage))")
                .font(.caption.weight(.medium))
            Button(synthesizer.isSpeaking ? "Stop" : "Read Page") {
                if synthesizer.isSpeaking {
                    synthesizer.stopSpeaking(at: .immediate)
                } else if let text = pdfDocument?.page(at: max(0, currentPage - 1))?.string, !text.isEmpty {
                    let utterance = AVSpeechUtterance(string: text)
                    utterance.rate = speechRate
                    synthesizer.speak(utterance)
                }
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.small)

            Slider(value: $speechRate, in: 0.35...0.68)
                .frame(width: 110)
            Text("Speed")
                .font(.caption2)
                .foregroundStyle(.secondary)
            Spacer()
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 5)
        .background(ScientificaTheme.accentSoft)
    }

    private var readerLeftDrawer: some View {
        VStack(spacing: 0) {
            Picker("", selection: $drawerTab) {
                ForEach(ReaderDrawerTab.allCases) { tab in
                    Text(tab.rawValue).tag(tab)
                }
            }
            .pickerStyle(.segmented)
            .padding(8)

            Divider()

            switch drawerTab {
            case .annotations:
                let anns = state.annotationsFor(attachment.id)
                VStack(spacing: 0) {
                    if anns.isEmpty {
                        ContentUnavailableView(
                            "No Annotations",
                            systemImage: "highlighter",
                            description: Text("Select text in the PDF and click Highlight or Underline.")
                        )
                    } else {
                        List {
                            ForEach(anns) { ann in
                                VStack(alignment: .leading, spacing: 4) {
                                    HStack {
                                        Circle()
                                            .fill(ScientificaTheme.color(for: ann.color))
                                            .frame(width: 8, height: 8)
                                        Text("Page \(ann.pageIndex + 1)")
                                            .font(.caption2.weight(.semibold))
                                        Spacer()
                                        Button {
                                            state.deleteAnnotation(ann)
                                        } label: {
                                            Image(systemName: "trash")
                                                .font(.caption2)
                                        }
                                        .buttonStyle(.plain)
                                        .foregroundStyle(.secondary)
                                    }
                                    if !ann.quotedText.isEmpty {
                                        Text("\"\(ann.quotedText)\"")
                                            .font(.caption)
                                            .lineLimit(3)
                                    }
                                    if !ann.comment.isEmpty {
                                        Text(ann.comment)
                                            .font(.caption2)
                                            .foregroundStyle(.secondary)
                                    }
                                }
                                .padding(.vertical, 3)
                                .contentShape(Rectangle())
                                .onTapGesture {
                                    if let page = pdfDocument?.page(at: ann.pageIndex) {
                                        pdfViewRef.view?.go(to: page)
                                    }
                                }
                            }
                        }
                        Divider()
                        Button {
                            state.createNoteFromAnnotations(attachment: attachment)
                        } label: {
                            Label("Export to Research Note", systemImage: "note.text.badge.plus")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .padding(8)
                    }
                }

            case .outline:
                if let root = pdfDocument?.outlineRoot, root.numberOfChildren > 0 {
                    List(0..<root.numberOfChildren, id: \.self) { idx in
                        if let child = root.child(at: idx) {
                            Button {
                                if let dest = child.destination {
                                    pdfViewRef.view?.go(to: dest)
                                }
                            } label: {
                                Text(child.label ?? "Section \(idx + 1)")
                                    .font(.caption)
                                    .lineLimit(2)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                } else {
                    ContentUnavailableView("No Table of Contents", systemImage: "list.bullet.indent")
                }

            case .pages:
                List(0..<totalPages, id: \.self) { idx in
                    Button {
                        if let page = pdfDocument?.page(at: idx) {
                            pdfViewRef.view?.go(to: page)
                        }
                    } label: {
                        HStack {
                            Image(systemName: "doc.plaintext")
                                .foregroundStyle(currentPage == idx + 1 ? ScientificaTheme.accent : .secondary)
                            Text("Page \(idx + 1)")
                                .font(.caption.weight(currentPage == idx + 1 ? .semibold : .regular))
                            Spacer()
                        }
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private func createAnnotation(kind: AnnotationKind) {
        guard let pdfView = pdfViewRef.view,
              let selection = pdfView.currentSelection,
              let text = selection.string?.trimmingCharacters(in: .whitespacesAndNewlines),
              !text.isEmpty,
              let page = selection.pages.first,
              let doc = pdfDocument else { return }

        let pageIdx = doc.index(for: page)
        let bounds = selection.bounds(for: page)
        let pageBounds = page.bounds(for: .cropBox)

        let subtype: PDFAnnotationSubtype = (kind == .underline) ? .underline : (kind == .strikethrough ? .strikeOut : .highlight)
        let pdfAnn = PDFAnnotation(bounds: bounds, forType: subtype, withProperties: nil)
        pdfAnn.color = ScientificaTheme.nsColor(for: activeColor)
        page.addAnnotation(pdfAnn)

        let norm = NormalizedRect(
            x: Double(bounds.minX / max(1, pageBounds.width)),
            y: Double(bounds.minY / max(1, pageBounds.height)),
            width: Double(bounds.width / max(1, pageBounds.width)),
            height: Double(bounds.height / max(1, pageBounds.height))
        )
        let record = PDFAnnotationRecord(
            attachmentID: attachment.id,
            publicationID: attachment.publicationID,
            pageIndex: pageIdx,
            kind: kind,
            color: activeColor,
            rects: [norm],
            quotedText: text
        )
        state.saveAnnotation(record)
        pdfView.clearSelection()
        selectedText = ""
    }

    private func captureCurrentPageFigureForChat() {
        guard let page = pdfDocument?.page(at: max(0, currentPage - 1)) else { return }
        let thumb = page.thumbnail(of: NSSize(width: 1024, height: 1320), for: .cropBox)
        guard let tiff = thumb.tiffRepresentation,
              let rep = NSBitmapImageRep(data: tiff),
              let png = rep.representation(using: .png, properties: [:]) else { return }
        state.stageFigureCrop(pngData: png, pageNumber: currentPage, attachment: attachment)
    }

    private func runFind() {
        guard let doc = pdfDocument, !findQuery.isEmpty else {
            findMatches = []
            return
        }
        findMatches = doc.findString(findQuery, withOptions: .caseInsensitive)
        findIndex = 0
        pdfViewRef.view?.highlightedSelections = findMatches
        if let first = findMatches.first {
            pdfViewRef.view?.go(to: first)
            pdfViewRef.view?.setCurrentSelection(first, animate: true)
        }
    }

    private func stepFind(_ delta: Int) {
        guard !findMatches.isEmpty else { return }
        findIndex = (findIndex + delta + findMatches.count) % findMatches.count
        let sel = findMatches[findIndex]
        pdfViewRef.view?.go(to: sel)
        pdfViewRef.view?.setCurrentSelection(sel, animate: true)
    }
}

final class PDFViewBox {
    weak var view: PDFView?
}

struct PDFKitCanvasRepresentable: NSViewRepresentable {
    let document: PDFDocument
    let flowMode: ReaderFlowMode
    let zoomMode: ReaderZoomMode
    let jumpTarget: PDFJumpTarget?
    let box: PDFViewBox
    let onPageChanged: (Int) -> Void
    let onSelectionChanged: (String) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(onPageChanged: onPageChanged, onSelectionChanged: onSelectionChanged)
    }

    func makeNSView(context: Context) -> PDFView {
        let pdfView = PDFView()
        pdfView.document = document
        pdfView.autoScales = true
        pdfView.displaysPageBreaks = true
        pdfView.backgroundColor = NSColor.controlBackgroundColor
        applyFlowMode(pdfView)
        box.view = pdfView
        context.coordinator.observe(pdfView)
        return pdfView
    }

    func updateNSView(_ pdfView: PDFView, context: Context) {
        box.view = pdfView
        if pdfView.document !== document {
            pdfView.document = document
            pdfView.autoScales = true
        }
        applyFlowMode(pdfView)
        if let jumpTarget, context.coordinator.lastJumpToken != jumpTarget.token {
            context.coordinator.lastJumpToken = jumpTarget.token
            if let page = document.page(at: jumpTarget.pageIndex) {
                pdfView.go(to: page)
            }
        }
    }

    private func applyFlowMode(_ pdfView: PDFView) {
        switch flowMode {
        case .verticalContinuous:
            pdfView.displayDirection = .vertical
            pdfView.displayMode = .singlePageContinuous
        case .horizontalContinuous:
            pdfView.displayDirection = .horizontal
            pdfView.displayMode = .singlePageContinuous
        case .twoPageSpread:
            pdfView.displayDirection = .vertical
            pdfView.displayMode = .twoUpContinuous
        }
    }

    final class Coordinator: NSObject {
        let onPageChanged: (Int) -> Void
        let onSelectionChanged: (String) -> Void
        var lastJumpToken: UUID?
        private var observers: [NSObjectProtocol] = []

        init(onPageChanged: @escaping (Int) -> Void, onSelectionChanged: @escaping (String) -> Void) {
            self.onPageChanged = onPageChanged
            self.onSelectionChanged = onSelectionChanged
        }

        func observe(_ pdfView: PDFView) {
            let nc = NotificationCenter.default
            observers.append(nc.addObserver(forName: .PDFViewPageChanged, object: pdfView, queue: .main) { [weak self, weak pdfView] _ in
                guard let pdfView, let page = pdfView.currentPage, let doc = pdfView.document else { return }
                self?.onPageChanged(doc.index(for: page) + 1)
            })
            observers.append(nc.addObserver(forName: .PDFViewSelectionChanged, object: pdfView, queue: .main) { [weak self, weak pdfView] _ in
                let txt = pdfView?.currentSelection?.string?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                self?.onSelectionChanged(txt)
            })
        }

        deinit {
            for obs in observers {
                NotificationCenter.default.removeObserver(obs)
            }
        }
    }
}
