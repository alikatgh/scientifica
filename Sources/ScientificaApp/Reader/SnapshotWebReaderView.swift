// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import ScientificaCore
import SwiftUI
import WebKit

/// Sandboxed local HTML web snapshot and EPUB reader with JavaScript disabled by default for security.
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

    func makeNSView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.defaultWebpagePreferences.allowsContentJavaScript = false
        let webView = WKWebView(frame: .zero, configuration: config)
        load(in: webView)
        return webView
    }

    func updateNSView(_ nsView: WKWebView, context: Context) {
        load(in: nsView)
    }

    private func load(in webView: WKWebView) {
        if let html = try? String(contentsOf: fileURL, encoding: .utf8) {
            webView.loadHTMLString(html, baseURL: nil)
        }
    }
}
