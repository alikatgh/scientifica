// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import ScientificaCore
import SwiftUI

struct AIChatInspectorView: View {
    @Bindable var state: AppState

    private var estimatedContextTokens: Int {
        state.stagedContext.reduce(0) { $0 + $1.estimatedTokens }
    }

    var body: some View {
        VStack(spacing: 0) {
            // Session header
            HStack(spacing: 6) {
                Menu {
                    ForEach(state.chatSessions) { session in
                        Button(session.title) {
                            state.activeChatSessionID = session.id
                        }
                    }
                    Divider()
                    Button("New Chat Session") {
                        state.createNewChatSession()
                    }
                } label: {
                    Label(state.activeChatSession.title, systemImage: "bubble.left.and.text.bubble.right")
                        .font(.caption.weight(.semibold))
                        .lineLimit(1)
                }
                .menuStyle(.borderlessButton)

                Spacer()

                Text("\(state.aiConfig.selectedModelID)")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)

                Button {
                    state.createNewChatSession()
                } label: {
                    Image(systemName: "square.and.pencil")
                }
                .buttonStyle(.plain)
                .help("New Chat")
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 7)

            Divider()

            // Staged Context Chips (Explicit Context Control — Zero Auto-Send)
            VStack(alignment: .leading, spacing: 5) {
                HStack {
                    Text("Staged Context")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(.secondary)
                    Spacer()
                    Text("~\(estimatedContextTokens) tok")
                        .font(.caption2.monospacedDigit())
                        .foregroundStyle(.secondary)
                    if let pub = state.primaryPublication {
                        Button("+ Open Paper") {
                            state.stageWholePaper(pub)
                        }
                        .font(.caption2)
                        .buttonStyle(.bordered)
                        .controlSize(.mini)
                    }
                    if !state.stagedContext.isEmpty {
                        Button("Clear") {
                            state.stagedContext.removeAll()
                        }
                        .font(.caption2)
                        .buttonStyle(.plain)
                        .foregroundStyle(.secondary)
                    }
                }

                if state.stagedContext.isEmpty {
                    Text("General chat mode. Attach a paper, select PDF text, or capture a figure to ground answers with clickable page citations.")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                } else {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 4) {
                            ForEach(Array(state.stagedContext.enumerated()), id: \.element.id) { idx, item in
                                HStack(spacing: 4) {
                                    Text("S\(idx + 1)")
                                        .font(.system(size: 9.5, weight: .bold, design: .monospaced))
                                    Text(item.title)
                                        .font(.caption2)
                                        .lineLimit(1)
                                        .frame(maxWidth: 130)
                                    Button {
                                        state.stagedContext.removeAll { $0.id == item.id }
                                    } label: {
                                        Image(systemName: "xmark")
                                            .font(.system(size: 8, weight: .bold))
                                    }
                                    .buttonStyle(.plain)
                                }
                                .padding(.horizontal, 6)
                                .padding(.vertical, 3)
                                .background(ScientificaTheme.accentSoft)
                                .foregroundStyle(ScientificaTheme.accent)
                                .clipShape(RoundedRectangle(cornerRadius: 5))
                            }
                        }
                    }
                }
            }
            .padding(8)
            .background(ScientificaTheme.secondarySurface.opacity(0.5))

            Divider()

            // Conversation Transcript
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 10) {
                    ForEach(state.activeChatSession.messages) { msg in
                        chatBubble(for: msg)
                    }
                    if !state.streamingReply.isEmpty {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Scientifica · Streaming…")
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(ScientificaTheme.accent)
                            Text(state.streamingReply)
                                .font(.system(size: 12.5))
                                .textSelection(.enabled)
                        }
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(ScientificaTheme.secondarySurface)
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                    }
                    if let error = state.aiError {
                        Text(error)
                            .font(.caption)
                            .foregroundStyle(.red)
                            .padding(8)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Color.red.opacity(0.08))
                            .clipShape(RoundedRectangle(cornerRadius: 6))
                    }
                }
                .padding(10)
            }

            Divider()

            // Explicit Ask Composer
            VStack(spacing: 6) {
                TextEditor(text: $state.chatDraft)
                    .font(.system(size: 12.5))
                    .frame(minHeight: 54, maxHeight: 110)
                    .padding(4)
                    .background(ScientificaTheme.secondarySurface)
                    .clipShape(RoundedRectangle(cornerRadius: 6))
                    .overlay(RoundedRectangle(cornerRadius: 6).stroke(ScientificaTheme.separator, lineWidth: 0.5))

                HStack {
                    Text("Nothing sends until you press Ask.")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                    Spacer()
                    if state.isAskingAI {
                        Button("Stop") {
                            state.stopStreamingAI()
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                    } else {
                        Button {
                            state.submitExplicitAsk()
                        } label: {
                            Label("Ask", systemImage: "paperplane.fill")
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.small)
                        .keyboardShortcut(.return, modifiers: .command)
                        .disabled(state.chatDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }
            }
            .padding(8)
        }
    }

    @ViewBuilder
    private func chatBubble(for msg: ChatMessage) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(msg.role == .user ? "You" : "Scientifica")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(msg.role == .user ? .secondary : ScientificaTheme.accent)
                Spacer()
                if let model = msg.modelID {
                    Text(model)
                        .font(.caption2)
                        .foregroundStyle(.tertiary)
                }
                if msg.role == .assistant {
                    Button {
                        NSPasteboard.general.clearContents()
                        NSPasteboard.general.setString(msg.content, forType: .string)
                    } label: {
                        Image(systemName: "doc.on.doc")
                            .font(.caption2)
                    }
                    .buttonStyle(.plain)
                    .help("Copy assistant answer")
                }
            }

            Text((try? AttributedString(markdown: msg.content, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(msg.content))
                .font(.system(size: 12.5))
                .textSelection(.enabled)

            let quotedTitles = msg.role == .assistant ? LegacyParityEngine.extractQuotedPaperTitles(from: msg.content) : []
            if !quotedTitles.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 5) {
                        ForEach(quotedTitles.prefix(4), id: \.self) { title in
                            Button {
                                if let encoded = title.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed),
                                   let url = URL(string: "https://openalex.org/works?search=\(encoded)") {
                                    NSWorkspace.shared.open(url)
                                }
                            } label: {
                                Label(title, systemImage: "magnifyingglass")
                                    .font(.caption2)
                                    .lineLimit(1)
                                    .frame(maxWidth: 180)
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.mini)
                        }
                    }
                }
            }

            if !msg.citations.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 5) {
                        ForEach(msg.citations) { cite in
                            Button {
                                state.jumpToCitation(cite)
                            } label: {
                                Label(cite.label, systemImage: "doc.text.magnifyingglass")
                                    .font(.caption2.weight(.medium))
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.mini)
                        }
                    }
                }
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(msg.role == .user ? ScientificaTheme.accentSoft.opacity(0.6) : ScientificaTheme.secondarySurface)
        .clipShape(RoundedRectangle(cornerRadius: 8))
    }
}

struct ConnectionsInspectorView: View {
    @Bindable var state: AppState
    @State private var apiKeyInput: String = ""
    @State private var connectionMessage: String? = nil
    @State private var isTesting = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("BYOK & Local AI Connections")
                        .font(.headline)
                    Text("Connect your own API key or local Ollama / LM Studio server. API keys are stored strictly in the macOS Keychain—never in your library database or exports.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }

                VStack(alignment: .leading, spacing: 4) {
                    Text("Provider")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    Picker("Provider", selection: Binding(
                        get: { state.aiConfig.provider },
                        set: { provider in
                            var cfg = state.aiConfig
                            cfg.provider = provider
                            cfg.baseURL = provider.defaultBaseURL
                            cfg.selectedModelID = provider.defaultModels.first?.id ?? ""
                            state.availableModels = provider.defaultModels
                            state.saveAIConfiguration(cfg)
                            apiKeyInput = ""
                            connectionMessage = nil
                        }
                    )) {
                        ForEach(AIProviderKind.allCases) { p in
                            Text(p.displayName).tag(p)
                        }
                    }
                    .labelsHidden()
                }

                VStack(alignment: .leading, spacing: 4) {
                    Text("Endpoint Base URL")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    TextField("https://api.anthropic.com/v1", text: Binding(
                        get: { state.aiConfig.baseURL },
                        set: { url in
                            var cfg = state.aiConfig
                            cfg.baseURL = url
                            state.saveAIConfiguration(cfg)
                        }
                    ))
                    .textFieldStyle(.roundedBorder)
                    .font(.system(size: 11.5, design: .monospaced))
                }

                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text("API Key (macOS Keychain)")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.secondary)
                        Spacer()
                        let hasKey = state.keychain.hasAPIKey(for: state.aiConfig.provider)
                        Text(hasKey ? "Saved in Keychain" : (state.aiConfig.provider.requiresAPIKey ? "Not Set" : "Optional for Local"))
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(hasKey ? ScientificaTheme.accent : .secondary)
                    }
                    SecureField("Paste API key…", text: $apiKeyInput)
                        .textFieldStyle(.roundedBorder)

                    HStack {
                        Button("Save to Keychain") {
                            do {
                                try state.keychain.saveAPIKey(apiKeyInput, for: state.aiConfig.provider)
                                apiKeyInput = ""
                                connectionMessage = "Saved key securely to macOS Keychain."
                            } catch {
                                connectionMessage = error.localizedDescription
                            }
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.small)
                        .disabled(apiKeyInput.trimmingCharacters(in: .whitespaces).isEmpty)

                        if state.keychain.hasAPIKey(for: state.aiConfig.provider) {
                            Button("Remove Key", role: .destructive) {
                                try? state.keychain.deleteAPIKey(for: state.aiConfig.provider)
                                connectionMessage = "Removed key from Keychain."
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                        }
                    }
                }

                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text("Model")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.secondary)
                        Spacer()
                        Button(isTesting ? "Checking…" : "Fetch Live Models") {
                            fetchLiveModels()
                        }
                        .controlSize(.mini)
                        .buttonStyle(.bordered)
                        .disabled(isTesting)
                    }

                    Picker("Model", selection: Binding(
                        get: { state.aiConfig.selectedModelID },
                        set: { modelID in
                            var cfg = state.aiConfig
                            cfg.selectedModelID = modelID
                            state.saveAIConfiguration(cfg)
                        }
                    )) {
                        ForEach(state.availableModels) { m in
                            Text("\(m.displayName)\(m.supportsVision ? " · Vision" : "")").tag(m.id)
                        }
                    }
                    .labelsHidden()

                    TextField("Or type any custom model ID…", text: Binding(
                        get: { state.aiConfig.selectedModelID },
                        set: { modelID in
                            var cfg = state.aiConfig
                            cfg.selectedModelID = modelID
                            state.saveAIConfiguration(cfg)
                        }
                    ))
                    .textFieldStyle(.roundedBorder)
                    .font(.system(size: 11.5, design: .monospaced))
                    .controlSize(.small)
                }

                if let msg = connectionMessage {
                    Text(msg)
                        .font(.caption)
                        .foregroundStyle(ScientificaTheme.accent)
                }

                Divider()

                // Local Usage Ledger Summary
                VStack(alignment: .leading, spacing: 4) {
                    Text("Local Usage Ledger")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    let totalIn = state.usageLedger.reduce(0) { $0 + $1.inputTokens }
                    let totalOut = state.usageLedger.reduce(0) { $0 + $1.outputTokens }
                    Text("\(state.usageLedger.count) requests · \(totalIn) input tok · \(totalOut) output tok")
                        .font(.caption2.monospacedDigit())
                        .foregroundStyle(.secondary)
                }
            }
            .padding(12)
        }
    }

    private func fetchLiveModels() {
        isTesting = true
        connectionMessage = nil
        let cfg = state.aiConfig
        let key = state.keychain.loadAPIKey(for: cfg.provider)
        Task {
            do {
                let models = try await state.aiService.fetchModels(configuration: cfg, apiKey: key)
                state.availableModels = models
                if !models.contains(where: { $0.id == state.aiConfig.selectedModelID }), let first = models.first {
                    var updated = state.aiConfig
                    updated.selectedModelID = first.id
                    state.saveAIConfiguration(updated)
                }
                connectionMessage = "Connected! Loaded \(models.count) available model(s)."
            } catch {
                connectionMessage = "Connection check failed: \(error.localizedDescription)"
            }
            isTesting = false
        }
    }
}
