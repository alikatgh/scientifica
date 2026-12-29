// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

public enum ReaderFlowMode: String, Codable, CaseIterable, Identifiable, Sendable {
    case verticalContinuous = "Vertical"
    case horizontalContinuous = "Horizontal"
    case twoPageSpread = "Two-Page"

    public var id: String { rawValue }
}

public enum ReaderZoomMode: String, Codable, CaseIterable, Identifiable, Sendable {
    case fitWidth = "Fit Width"
    case fitPage = "Fit Page"
    case actualSize = "100%"
    case custom = "Custom"

    public var id: String { rawValue }
}

public enum DensityMode: String, Codable, CaseIterable, Identifiable, Sendable {
    case compact = "Compact"
    case balanced = "Balanced"
    case spacious = "Spacious"

    public var id: String { rawValue }
}

public enum InspectorPaneTab: String, Codable, CaseIterable, Identifiable, Sendable {
    case info = "Info"
    case notes = "Notes"
    case references = "References"
    case research = "Research"
    case chat = "Chat"
    case connections = "Connections"

    public var id: String { rawValue }

    public var symbolName: String {
        switch self {
        case .info: return "info.circle"
        case .notes: return "note.text"
        case .references: return "books.vertical"
        case .research: return "magnifyingglass.circle"
        case .chat: return "bubble.left.and.text.bubble.right"
        case .connections: return "point.3.connected.trianglepath.dotted"
        }
    }
}

/// Bloomberg-style named workspace preset capturing presentation layout ONLY
/// (never library content, queries, or credentials).
public struct WorkspacePreset: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID
    public var name: String
    public var isBuiltIn: Bool
    public var showSidebar: Bool
    public var showInspector: Bool
    public var showTagBar: Bool
    public var sidebarWidth: Double
    public var inspectorWidth: Double
    public var activeInspectorTab: InspectorPaneTab
    public var visibleColumns: [SortColumn]
    public var sortColumn: SortColumn
    public var sortDirection: SortDirection
    public var readerFlowMode: ReaderFlowMode
    public var readerZoomMode: ReaderZoomMode
    public var splitComparisonEnabled: Bool
    public var density: DensityMode
    public var fontScale: Double
    /// Preserves forward-compatible unknown configuration fields on import/export.
    public var extraConfig: [String: String]

    public init(
        id: UUID = UUID(),
        name: String,
        isBuiltIn: Bool = false,
        showSidebar: Bool = true,
        showInspector: Bool = true,
        showTagBar: Bool = true,
        sidebarWidth: Double = 240,
        inspectorWidth: Double = 360,
        activeInspectorTab: InspectorPaneTab = .info,
        visibleColumns: [SortColumn] = [.title, .authors, .year, .venue, .citationCount],
        sortColumn: SortColumn = .dateAdded,
        sortDirection: SortDirection = .descending,
        readerFlowMode: ReaderFlowMode = .verticalContinuous,
        readerZoomMode: ReaderZoomMode = .fitWidth,
        splitComparisonEnabled: Bool = false,
        density: DensityMode = .balanced,
        fontScale: Double = 1.0,
        extraConfig: [String: String] = [:]
    ) {
        self.id = id
        self.name = name
        self.isBuiltIn = isBuiltIn
        self.showSidebar = showSidebar
        self.showInspector = showInspector
        self.showTagBar = showTagBar
        self.sidebarWidth = sidebarWidth
        self.inspectorWidth = inspectorWidth
        self.activeInspectorTab = activeInspectorTab
        self.visibleColumns = visibleColumns
        self.sortColumn = sortColumn
        self.sortDirection = sortDirection
        self.readerFlowMode = readerFlowMode
        self.readerZoomMode = readerZoomMode
        self.splitComparisonEnabled = splitComparisonEnabled
        self.density = density
        self.fontScale = fontScale
        self.extraConfig = extraConfig
    }

    public static let builtInPresets: [WorkspacePreset] = [
        WorkspacePreset(
            id: UUID(uuidString: "10000000-0000-0000-0000-000000000001")!,
            name: "Standard Library",
            isBuiltIn: true,
            showSidebar: true,
            showInspector: true,
            showTagBar: true,
            sidebarWidth: 235,
            inspectorWidth: 355,
            activeInspectorTab: .info,
            visibleColumns: [.title, .authors, .year, .venue, .citationCount],
            readerFlowMode: .verticalContinuous,
            readerZoomMode: .fitWidth,
            density: .balanced
        ),
        WorkspacePreset(
            id: UUID(uuidString: "10000000-0000-0000-0000-000000000002")!,
            name: "Deep Reading + Copilot",
            isBuiltIn: true,
            showSidebar: false,
            showInspector: true,
            showTagBar: false,
            sidebarWidth: 220,
            inspectorWidth: 390,
            activeInspectorTab: .chat,
            visibleColumns: [.title, .authors, .year],
            readerFlowMode: .horizontalContinuous,
            readerZoomMode: .fitWidth,
            density: .spacious
        ),
        WorkspacePreset(
            id: UUID(uuidString: "10000000-0000-0000-0000-000000000003")!,
            name: "Literature Review",
            isBuiltIn: true,
            showSidebar: true,
            showInspector: true,
            showTagBar: true,
            sidebarWidth: 245,
            inspectorWidth: 380,
            activeInspectorTab: .references,
            visibleColumns: [.title, .authors, .year, .venue, .citationCount, .readStatus],
            sortColumn: .citationCount,
            sortDirection: .descending,
            readerFlowMode: .verticalContinuous,
            readerZoomMode: .fitWidth,
            density: .compact
        ),
        WorkspacePreset(
            id: UUID(uuidString: "10000000-0000-0000-0000-000000000004")!,
            name: "Side-by-Side Comparison",
            isBuiltIn: true,
            showSidebar: false,
            showInspector: true,
            showTagBar: false,
            sidebarWidth: 220,
            inspectorWidth: 340,
            activeInspectorTab: .notes,
            visibleColumns: [.title, .authors, .year],
            readerFlowMode: .verticalContinuous,
            readerZoomMode: .fitWidth,
            splitComparisonEnabled: true,
            density: .balanced
        ),
    ]
}

public struct WorkspaceTransferPackage: Codable, Sendable {
    public var schemaVersion: Int
    public var exportedAt: Date
    public var presets: [WorkspacePreset]

    public init(schemaVersion: Int = 1, exportedAt: Date = Date(), presets: [WorkspacePreset]) {
        self.schemaVersion = schemaVersion
        self.exportedAt = exportedAt
        self.presets = presets
    }
}
