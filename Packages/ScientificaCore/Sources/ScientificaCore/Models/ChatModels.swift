// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

public enum AIProviderKind: String, Codable, CaseIterable, Identifiable, Sendable {
    case anthropic
    case openAI
    case gemini
    case deepSeek
    case openRouter
    case localOpenAICompatible

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .anthropic: return "Anthropic (Claude)"
        case .openAI: return "OpenAI"
        case .gemini: return "Google Gemini"
        case .deepSeek: return "DeepSeek"
        case .openRouter: return "OpenRouter"
        case .localOpenAICompatible: return "Local (Ollama / LM Studio / OpenAI-compatible)"
        }
    }

    public var defaultBaseURL: String {
        switch self {
        case .anthropic: return "https://api.anthropic.com/v1"
        case .openAI: return "https://api.openai.com/v1"
        case .gemini: return "https://generativelanguage.googleapis.com/v1beta"
        case .deepSeek: return "https://api.deepseek.com/v1"
        case .openRouter: return "https://openrouter.ai/api/v1"
        case .localOpenAICompatible: return "http://127.0.0.1:11434/v1"
        }
    }

    public var defaultModels: [AIModelOption] {
        switch self {
        case .anthropic:
            return [
                AIModelOption(id: "claude-sonnet-4-5-20250929", displayName: "Claude Sonnet 4.5", supportsVision: true, contextWindow: 200_000),
                AIModelOption(id: "claude-opus-4-1-20250805", displayName: "Claude Opus 4.1", supportsVision: true, contextWindow: 200_000),
                AIModelOption(id: "claude-haiku-4-5-20251001", displayName: "Claude Haiku 4.5", supportsVision: true, contextWindow: 200_000),
            ]
        case .openAI:
            return [
                AIModelOption(id: "gpt-4.1", displayName: "GPT-4.1", supportsVision: true, contextWindow: 1_000_000),
                AIModelOption(id: "gpt-4o", displayName: "GPT-4o", supportsVision: true, contextWindow: 128_000),
                AIModelOption(id: "o4-mini", displayName: "o4-mini", supportsVision: true, contextWindow: 200_000),
            ]
        case .gemini:
            return [
                AIModelOption(id: "gemini-2.5-pro", displayName: "Gemini 2.5 Pro", supportsVision: true, contextWindow: 1_000_000),
                AIModelOption(id: "gemini-2.5-flash", displayName: "Gemini 2.5 Flash", supportsVision: true, contextWindow: 1_000_000),
            ]
        case .deepSeek:
            return [
                AIModelOption(id: "deepseek-reasoner", displayName: "DeepSeek Reasoner (R1)", supportsVision: false, contextWindow: 128_000),
                AIModelOption(id: "deepseek-chat", displayName: "DeepSeek Chat (V3)", supportsVision: false, contextWindow: 128_000),
            ]
        case .openRouter:
            return [
                AIModelOption(id: "anthropic/claude-sonnet-4.5", displayName: "Claude Sonnet 4.5 (OpenRouter)", supportsVision: true, contextWindow: 200_000),
                AIModelOption(id: "google/gemini-2.5-pro", displayName: "Gemini 2.5 Pro (OpenRouter)", supportsVision: true, contextWindow: 1_000_000),
            ]
        case .localOpenAICompatible:
            return [
                AIModelOption(id: "qwen2.5:14b", displayName: "Qwen 2.5 14B (Local)", supportsVision: false, contextWindow: 32_768),
                AIModelOption(id: "llama3.3:latest", displayName: "Llama 3.3 (Local)", supportsVision: false, contextWindow: 128_000),
            ]
        }
    }

    public var requiresAPIKey: Bool {
        self != .localOpenAICompatible
    }
}

public struct AIModelOption: Codable, Identifiable, Hashable, Sendable {
    public var id: String
    public var displayName: String
    public var supportsVision: Bool
    public var contextWindow: Int

    public init(id: String, displayName: String, supportsVision: Bool = false, contextWindow: Int = 128_000) {
        self.id = id
        self.displayName = displayName
        self.supportsVision = supportsVision
        self.contextWindow = contextWindow
    }
}

/// Non-secret provider configuration. API keys live ONLY in macOS Keychain.
public struct AIProviderConfiguration: Codable, Hashable, Sendable {
    public var provider: AIProviderKind
    public var baseURL: String
    public var selectedModelID: String
    public var customSystemPrompt: String?

    public init(
        provider: AIProviderKind = .anthropic,
        baseURL: String? = nil,
        selectedModelID: String? = nil,
        customSystemPrompt: String? = nil
    ) {
        self.provider = provider
        self.baseURL = baseURL ?? provider.defaultBaseURL
        self.selectedModelID = selectedModelID ?? (provider.defaultModels.first?.id ?? "")
        self.customSystemPrompt = customSystemPrompt
    }
}

public enum StagedContextKind: String, Codable, Sendable {
    case wholePaper
    case pdfPassage
    case figureCrop
    case researchNote
    case abstractExcerpt
}

public struct StagedContextItem: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID
    public var kind: StagedContextKind
    public var sourceTag: String
    public var title: String
    public var publicationID: UUID?
    public var attachmentID: UUID?
    public var pageNumber: Int?
    public var textContent: String
    public var coverageNote: String
    public var imagePNGData: Data?

    public init(
        id: UUID = UUID(),
        kind: StagedContextKind,
        sourceTag: String = "S1",
        title: String,
        publicationID: UUID? = nil,
        attachmentID: UUID? = nil,
        pageNumber: Int? = nil,
        textContent: String,
        coverageNote: String = "",
        imagePNGData: Data? = nil
    ) {
        self.id = id
        self.kind = kind
        self.sourceTag = sourceTag
        self.title = title
        self.publicationID = publicationID
        self.attachmentID = attachmentID
        self.pageNumber = pageNumber
        self.textContent = textContent
        self.coverageNote = coverageNote
        self.imagePNGData = imagePNGData
    }

    public var estimatedTokens: Int {
        max(1, textContent.count / 4) + (imagePNGData != nil ? 1200 : 0)
    }
}

public enum ChatRole: String, Codable, Sendable {
    case user
    case assistant
}

public struct PageCitationRef: Codable, Identifiable, Hashable, Sendable {
    public var id: String { "\(sourceTag):\(pageNumber ?? 0)" }
    public var sourceTag: String
    public var pageNumber: Int?
    public var label: String
    public var attachmentID: UUID?

    public init(sourceTag: String, pageNumber: Int?, label: String, attachmentID: UUID? = nil) {
        self.sourceTag = sourceTag
        self.pageNumber = pageNumber
        self.label = label
        self.attachmentID = attachmentID
    }
}

public struct ChatMessage: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID
    public var role: ChatRole
    public var content: String
    public var citations: [PageCitationRef]
    public var modelID: String?
    public var inputTokens: Int?
    public var outputTokens: Int?
    public var createdAt: Date

    public init(
        id: UUID = UUID(),
        role: ChatRole,
        content: String,
        citations: [PageCitationRef] = [],
        modelID: String? = nil,
        inputTokens: Int? = nil,
        outputTokens: Int? = nil,
        createdAt: Date = Date()
    ) {
        self.id = id
        self.role = role
        self.content = content
        self.citations = citations
        self.modelID = modelID
        self.inputTokens = inputTokens
        self.outputTokens = outputTokens
        self.createdAt = createdAt
    }
}

public struct ChatSession: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID
    public var title: String
    public var publicationID: UUID?
    public var messages: [ChatMessage]
    public var updatedAt: Date

    public init(
        id: UUID = UUID(),
        title: String = "Research Chat",
        publicationID: UUID? = nil,
        messages: [ChatMessage] = [],
        updatedAt: Date = Date()
    ) {
        self.id = id
        self.title = title
        self.publicationID = publicationID
        self.messages = messages
        self.updatedAt = updatedAt
    }
}

public struct UsageLedgerEntry: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID
    public var provider: AIProviderKind
    public var modelID: String
    public var inputTokens: Int
    public var outputTokens: Int
    public var timestamp: Date

    public init(
        id: UUID = UUID(),
        provider: AIProviderKind,
        modelID: String,
        inputTokens: Int,
        outputTokens: Int,
        timestamp: Date = Date()
    ) {
        self.id = id
        self.provider = provider
        self.modelID = modelID
        self.inputTokens = inputTokens
        self.outputTokens = outputTokens
        self.timestamp = timestamp
    }
}

public struct FeedArticle: Codable, Identifiable, Hashable, Sendable {
    public var id: String
    public var title: String
    public var authors: [String]
    public var summary: String
    public var publishedAt: Date?
    public var linkURL: String
    public var doi: String?
    public var arxivID: String?
    public var pdfURL: String?
    public var isRead: Bool
    public var isImported: Bool

    public init(
        id: String,
        title: String,
        authors: [String] = [],
        summary: String = "",
        publishedAt: Date? = nil,
        linkURL: String = "",
        doi: String? = nil,
        arxivID: String? = nil,
        pdfURL: String? = nil,
        isRead: Bool = false,
        isImported: Bool = false
    ) {
        self.id = id
        self.title = title
        self.authors = authors
        self.summary = summary
        self.publishedAt = publishedAt
        self.linkURL = linkURL
        self.doi = doi
        self.arxivID = arxivID
        self.pdfURL = pdfURL
        self.isRead = isRead
        self.isImported = isImported
    }
}

public struct LiteratureFeed: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID
    public var title: String
    public var feedURL: String
    public var lastFetchedAt: Date?
    public var articles: [FeedArticle]

    public init(
        id: UUID = UUID(),
        title: String,
        feedURL: String,
        lastFetchedAt: Date? = nil,
        articles: [FeedArticle] = []
    ) {
        self.id = id
        self.title = title
        self.feedURL = feedURL
        self.lastFetchedAt = lastFetchedAt
        self.articles = articles
    }
}
