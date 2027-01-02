// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Canonical Adobe Spectrum 2 + Acrobat Pro Color System for macOS (Light & Dark).

import AppKit
import ScientificaCore
import SwiftUI

public enum ScientificaTheme {
    /// Adobe Spectrum 2 primary interactive blue (#0265DC Light / #4B9CF5 Dark).
    public static let accent = Color(nsColor: NSColor(name: nil) { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            ? NSColor(red: 0.294, green: 0.612, blue: 0.961, alpha: 1.0)
            : NSColor(red: 0.008, green: 0.396, blue: 0.863, alpha: 1.0)
    })

    /// Adobe Acrobat Red brand & PDF indicator (#EB1000 Light / #FF4B42 Dark).
    public static let brandRed = Color(nsColor: NSColor(name: nil) { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            ? NSColor(red: 1.000, green: 0.294, blue: 0.259, alpha: 1.0)
            : NSColor(red: 0.922, green: 0.063, blue: 0.000, alpha: 1.0)
    })

    public static let accentSoft = accent.opacity(0.12)

    /// Neutral Spectrum gray window canvas (#FFFFFF Light / #1B1B1B Dark).
    public static let surface = Color(nsColor: NSColor(name: nil) { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            ? NSColor(red: 0.106, green: 0.106, blue: 0.106, alpha: 1.0)
            : NSColor(red: 1.000, green: 1.000, blue: 1.000, alpha: 1.0)
    })

    /// Neutral Spectrum toolbar/panel surface (#F3F3F3 Light / #2C2C2C Dark).
    public static let secondarySurface = Color(nsColor: NSColor(name: nil) { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            ? NSColor(red: 0.173, green: 0.173, blue: 0.173, alpha: 1.0)
            : NSColor(red: 0.953, green: 0.953, blue: 0.953, alpha: 1.0)
    })

    /// Neutral Spectrum PDF reading desk backdrop (#E1E1E1 Light / #111111 Dark).
    public static let stage = Color(nsColor: NSColor(name: nil) { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            ? NSColor(red: 0.067, green: 0.067, blue: 0.067, alpha: 1.0)
            : NSColor(red: 0.882, green: 0.882, blue: 0.882, alpha: 1.0)
    })

    public static let separator = Color(nsColor: .separatorColor)
    public static let textPrimary = Color(nsColor: .labelColor)
    public static let textSecondary = Color(nsColor: .secondaryLabelColor)

    public static func color(for annotationColor: AnnotationColor) -> Color {
        switch annotationColor {
        case .amber: return Color(red: 0.949, green: 0.580, blue: 0.137)   // Spectrum Orange
        case .teal: return Color(red: 0.008, green: 0.396, blue: 0.863)    // Spectrum Blue
        case .coral: return Color(red: 0.827, green: 0.082, blue: 0.063)   // Acrobat Red
        case .indigo: return Color(red: 0.478, green: 0.247, blue: 0.949)  // Spectrum Purple
        case .sage: return Color(red: 0.000, green: 0.478, blue: 0.302)    // Spectrum Green
        }
    }

    public static func nsColor(for annotationColor: AnnotationColor) -> NSColor {
        switch annotationColor {
        case .amber: return NSColor(red: 0.949, green: 0.580, blue: 0.137, alpha: 0.35)
        case .teal: return NSColor(red: 0.008, green: 0.396, blue: 0.863, alpha: 0.32)
        case .coral: return NSColor(red: 0.827, green: 0.082, blue: 0.063, alpha: 0.32)
        case .indigo: return NSColor(red: 0.478, green: 0.247, blue: 0.949, alpha: 0.32)
        case .sage: return NSColor(red: 0.000, green: 0.478, blue: 0.302, alpha: 0.32)
        }
    }
}
