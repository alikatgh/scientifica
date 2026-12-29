#!/usr/bin/env swift
// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room macOS AppIcon generator for Scientifica (deep scientific teal squircle + geometric folio prism).

import AppKit
import CoreGraphics
import Foundation

let rootDir = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let appIconSet = rootDir.appendingPathComponent("Resources/Assets.xcassets/AppIcon.appiconset", isDirectory: true)
try FileManager.default.createDirectory(at: appIconSet, withIntermediateDirectories: true)

func renderIcon(size: Int) -> Data {
    let s = CGFloat(size)
    let colorSpace = CGColorSpaceCreateDeviceRGB()
    let ctx = CGContext(
        data: nil,
        width: size,
        height: size,
        bitsPerComponent: 8,
        bytesPerRow: 0,
        space: colorSpace,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    )!

    ctx.setAllowsAntialiasing(true)
    ctx.setShouldAntialias(true)

    // macOS HIG optical margins (~9.7% inset on 1024px = 824x824 tile with continuous corner radius)
    let inset = s * 0.098
    let tileRect = CGRect(x: inset, y: inset, width: s - 2 * inset, height: s - 2 * inset)
    let radius = tileRect.width * 0.225
    let tilePath = CGPath(roundedRect: tileRect, cornerWidth: radius, cornerHeight: radius, transform: nil)

    // Subtle soft drop shadow for Dock presence
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -s * 0.018), blur: s * 0.032, color: CGColor(red: 0, green: 0, blue: 0, alpha: 0.28))
    ctx.addPath(tilePath)
    ctx.setFillColor(CGColor(red: 0.05, green: 0.34, blue: 0.33, alpha: 1))
    ctx.fillPath()
    ctx.restoreGState()

    // Clip to squircle and fill with refined deep teal gradient
    ctx.saveGState()
    ctx.addPath(tilePath)
    ctx.clip()

    let gradColors = [
        CGColor(red: 0.04, green: 0.24, blue: 0.25, alpha: 1.0),
        CGColor(red: 0.06, green: 0.44, blue: 0.42, alpha: 1.0),
        CGColor(red: 0.10, green: 0.58, blue: 0.54, alpha: 1.0),
    ] as CFArray
    let grad = CGGradient(colorsSpace: colorSpace, colors: gradColors, locations: [0.0, 0.55, 1.0])!
    ctx.drawLinearGradient(
        grad,
        start: CGPoint(x: tileRect.minX, y: tileRect.minY),
        end: CGPoint(x: tileRect.maxX, y: tileRect.maxY),
        options: []
    )

    // Subtle inner rim highlight
    ctx.addPath(tilePath)
    ctx.setStrokeColor(CGColor(red: 1, green: 1, blue: 1, alpha: 0.18))
    ctx.setLineWidth(max(1, s * 0.008))
    ctx.strokePath()

    // Bespoke Scientifica Emblem: Clean open research folio + precision citation nodes
    let cx = s * 0.5
    let cy = s * 0.5
    let u = tileRect.width

    // Left page folio
    let leftPage = CGMutablePath()
    leftPage.move(to: CGPoint(x: cx - u * 0.02, y: cy - u * 0.21))
    leftPage.addLine(to: CGPoint(x: cx - u * 0.30, y: cy - u * 0.15))
    leftPage.addLine(to: CGPoint(x: cx - u * 0.30, y: cy + u * 0.22))
    leftPage.addLine(to: CGPoint(x: cx - u * 0.02, y: cy + u * 0.16))
    leftPage.closeSubpath()
    ctx.addPath(leftPage)
    ctx.setFillColor(CGColor(red: 0.96, green: 0.99, blue: 0.98, alpha: 0.96))
    ctx.fillPath()

    // Right page folio
    let rightPage = CGMutablePath()
    rightPage.move(to: CGPoint(x: cx + u * 0.02, y: cy - u * 0.21))
    rightPage.addLine(to: CGPoint(x: cx + u * 0.30, y: cy - u * 0.15))
    rightPage.addLine(to: CGPoint(x: cx + u * 0.30, y: cy + u * 0.22))
    rightPage.addLine(to: CGPoint(x: cx + u * 0.02, y: cy + u * 0.16))
    rightPage.closeSubpath()
    ctx.addPath(rightPage)
    ctx.setFillColor(CGColor(red: 0.87, green: 0.96, blue: 0.94, alpha: 0.92))
    ctx.fillPath()

    // Crisp editorial text lines on left page
    ctx.setStrokeColor(CGColor(red: 0.06, green: 0.44, blue: 0.42, alpha: 0.55))
    ctx.setLineCap(.round)
    ctx.setLineWidth(max(1, u * 0.024))
    for i in 0..<3 {
        let dy = u * (0.08 - CGFloat(i) * 0.08)
        ctx.move(to: CGPoint(x: cx - u * 0.24, y: cy + dy + u * 0.02))
        ctx.addLine(to: CGPoint(x: cx - u * 0.08, y: cy + dy - u * 0.01))
        ctx.strokePath()
    }

    // Citation graph nodes on right page (representing paper -> references graph)
    let nodes = [
        CGPoint(x: cx + u * 0.11, y: cy + u * 0.08),
        CGPoint(x: cx + u * 0.23, y: cy + u * 0.01),
        CGPoint(x: cx + u * 0.13, y: cy - u * 0.08),
    ]
    ctx.setStrokeColor(CGColor(red: 0.06, green: 0.46, blue: 0.43, alpha: 0.65))
    ctx.setLineWidth(max(1, u * 0.02))
    ctx.move(to: nodes[0]); ctx.addLine(to: nodes[1]); ctx.strokePath()
    ctx.move(to: nodes[0]); ctx.addLine(to: nodes[2]); ctx.strokePath()
    ctx.move(to: nodes[1]); ctx.addLine(to: nodes[2]); ctx.strokePath()

    ctx.setFillColor(CGColor(red: 0.06, green: 0.44, blue: 0.42, alpha: 1.0))
    let r = u * 0.036
    for p in nodes {
        ctx.fillEllipse(in: CGRect(x: p.x - r, y: p.y - r, width: r * 2, height: r * 2))
    }

    ctx.restoreGState()

    let cgImage = ctx.makeImage()!
    let rep = NSBitmapImageRep(cgImage: cgImage)
    return rep.representation(using: .png, properties: [:])!
}

let specs: [(name: String, pts: String, scale: String, px: Int)] = [
    ("icon_16x16.png", "16x16", "1x", 16),
    ("icon_16x16@2x.png", "16x16", "2x", 32),
    ("icon_32x32.png", "32x32", "1x", 32),
    ("icon_32x32@2x.png", "32x32", "2x", 64),
    ("icon_128x128.png", "128x128", "1x", 128),
    ("icon_128x128@2x.png", "128x128", "2x", 256),
    ("icon_256x256.png", "256x256", "1x", 256),
    ("icon_256x256@2x.png", "256x256", "2x", 512),
    ("icon_512x512.png", "512x512", "1x", 512),
    ("icon_512x512@2x.png", "512x512", "2x", 1024),
]

var imagesJSON: [[String: String]] = []
for spec in specs {
    let data = renderIcon(size: spec.px)
    try data.write(to: appIconSet.appendingPathComponent(spec.name))
    imagesJSON.append([
        "filename": spec.name,
        "idiom": "mac",
        "scale": spec.scale,
        "size": spec.pts,
    ])
}

let contents: [String: Any] = [
    "images": imagesJSON,
    "info": ["author": "xcode", "version": 1],
]
let jsonData = try JSONSerialization.data(withJSONObject: contents, options: [.prettyPrinted, .sortedKeys])
try jsonData.write(to: appIconSet.appendingPathComponent("Contents.json"))
print("Generated \(specs.count) original Scientifica macOS AppIcon assets.")
