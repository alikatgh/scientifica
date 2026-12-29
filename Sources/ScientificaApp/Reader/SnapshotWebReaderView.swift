// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import ScientificaCore
import SwiftUI
import WebKit

/// Sandboxed local HTML web snapshot reader with JavaScript disabled by default and scroll-preserving coordinator.
struct SnapshotWebReaderView: View {
    @Bindable var state: AppState
    let attachment: Attachment

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Image(systemName: attachment.kind == .epub ? "book" : "safari")
                    .foregroundStyle(ScientificaTheme.accent)
                Text(attachment.title)
                    .font(.headline)
                    .lineLimit(1)
                Spacer()
                Text("Sandboxed Local Reader · Scripts Disabled")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            Divider()

            if let url = state.vault.resolveURL(for: attachment) {
                LocalHTMLWebView(fileURL: url)
            } else {
                ContentUnavailableView("Snapshot Unavailable", systemImage: "doc.questionmark")
            }
        }
    }
}

private struct LocalHTMLWebView: NSViewRepresentable {
    let fileURL: URL

    final class Coordinator {
        var loadedURL: URL?
    }

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeNSView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.defaultWebpagePreferences.allowsContentJavaScript = false
        let webView = WKWebView(frame: .zero, configuration: config)
        loadIfNeeded(in: webView, coordinator: context.coordinator)
        return webView
    }

    func updateNSView(_ nsView: WKWebView, context: Context) {
        loadIfNeeded(in: nsView, coordinator: context.coordinator)
    }

    private func loadIfNeeded(in webView: WKWebView, coordinator: Coordinator) {
        guard coordinator.loadedURL != fileURL else { return }
        coordinator.loadedURL = fileURL
        let accessed = fileURL.startAccessingSecurityScopedResource()
        defer { if accessed { fileURL.stopAccessingSecurityScopedResource() } }
        if let html = try? String(contentsOf: fileURL, encoding: .utf8) {
            webView.loadHTMLString(html, baseURL: nil)
        } else {
            let fallback = """
            <html><body style="font-family:-apple-system,sans-serif;padding:32px;background:#f6f5f0;color:#12161d">
            <h3>Archival Package Preview</h3>
            <p>Binary archive (<code>\(fileURL.lastPathComponent)</code>) cannot be rendered as raw UTF-8 HTML. Open in Books or export chapters to HTML/PDF.</p>
            </body></html>
            """
            webView.loadHTMLString(fallback, baseURL: nil)
        }
    }
}
