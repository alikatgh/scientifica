// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import AppKit
import ScientificaCore
import SwiftUI

public enum ScientificaTheme {
    /// Primary brand accent: deep scientific teal (adaptive for Light and Dark Mode).
    public static let accent = Color(nsColor: NSColor(name: nil) { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            ? NSColor(red: 0.17, green: 0.78, blue: 0.72, alpha: 1.0)
            : NSColor(red: 0.06, green: 0.46, blue: 0.43, alpha: 1.0)
    })

    public static let accentSoft = accent.opacity(0.12)
    public static let surface = Color(nsColor: .windowBackgroundColor)
    public static let secondarySurface = Color(nsColor: .controlBackgroundColor)
    public static let separator = Color(nsColor: .separatorColor)
    public static let textPrimary = Color(nsColor: .labelColor)
    public static let textSecondary = Color(nsColor: .secondaryLabelColor)

    public static func color(for annotationColor: AnnotationColor) -> Color {
        switch annotationColor {
        case .amber: return Color(red: 0.96, green: 0.62, blue: 0.04)
        case .teal: return Color(red: 0.08, green: 0.72, blue: 0.65)
        case .coral: return Color(red: 0.95, green: 0.25, blue: 0.37)
        case .indigo: return Color(red: 0.39, green: 0.40, blue: 0.95)
        case .sage: return Color(red: 0.06, green: 0.73, blue: 0.51)
        }
    }

    public static func nsColor(for annotationColor: AnnotationColor) -> NSColor {
        switch annotationColor {
        case .amber: return NSColor(red: 0.96, green: 0.62, blue: 0.04, alpha: 0.35)
        case .teal: return NSColor(red: 0.08, green: 0.72, blue: 0.65, alpha: 0.35)
        case .coral: return NSColor(red: 0.95, green: 0.25, blue: 0.37, alpha: 0.35)
        case .indigo: return NSColor(red: 0.39, green: 0.40, blue: 0.95, alpha: 0.35)
        case .sage: return NSColor(red: 0.06, green: 0.73, blue: 0.51, alpha: 0.35)
        }
    }
}
