// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import ScientificaCore
import SwiftUI

struct InspectorSidebarView: View {
    @Bindable var state: AppState

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 2) {
                ForEach(InspectorPaneTab.allCases) { tab in
                    let active = state.activeInspectorTab == tab
                    Button {
                        state.activeInspectorTab = tab
                    } label: {
                        VStack(spacing: 2) {
                            Image(systemName: tab.symbolName)
                                .font(.system(size: 12))
                            Text(tab.rawValue)
                                .font(.system(size: 9.5, weight: active ? .semibold : .regular))
                                .lineLimit(1)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 5)
                        .background(active ? ScientificaTheme.accentSoft : Color.clear)
                        .foregroundStyle(active ? ScientificaTheme.accent : ScientificaTheme.textSecondary)
                        .clipShape(RoundedRectangle(cornerRadius: 6))
                    }
                    .buttonStyle(.plain)
                    .help(tab.rawValue)
                }
            }
            .padding(.horizontal, 6)
            .padding(.vertical, 5)
            .background(ScientificaTheme.surface)

            Divider()

            Group {
                switch state.activeInspectorTab {
                case .info:
                    InfoInspectorView(state: state)
                case .notes:
                    NotesInspectorView(state: state)
                case .references:
                    ReferencesInspectorView(state: state)
                case .research:
                    ResearchDiscoveryView(state: state)
                case .chat:
                    AIChatInspectorView(state: state)
                case .connections:
                    ConnectionsInspectorView(state: state)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background(ScientificaTheme.surface)
    }
}
