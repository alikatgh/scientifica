// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import ScientificaCore
import SwiftUI

/// Interactive Citation Lineage Graph: backward foundational references on the left,
/// focal paper in the center, and high-impact forward citing papers on the right.
struct CitationGraphView: View {
    @Bindable var state: AppState
    let focal: Publication
    @State private var selectedNode: CitationGraphNode? = nil
    @State private var graphScale: CGFloat = 1.0
    @State private var graphOffset: CGSize = .zero

    private var nodes: [CitationGraphNode] {
        state.citationGraphNodes(for: focal)
    }

    var body: some View {
        let refs = nodes.filter { $0.role == .reference }
        let citing = nodes.filter { $0.role == .citedBy }

        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Text("← \(refs.count) Refs")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(ScientificaTheme.accent)
                Spacer()
                Button {
                    state.loadAndRetrieveReferences(for: focal)
                } label: {
                    Label("Get All Ref PDFs", systemImage: "arrow.down.circle.fill")
                        .font(.caption2.weight(.semibold))
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.mini)
                Spacer()
                Text("Cited By (\(citing.count)) →")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(Color(red: 0.478, green: 0.247, blue: 0.949))
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(ScientificaTheme.secondarySurface.opacity(0.85))

            Divider()

            GeometryReader { geo in
                let center = CGPoint(x: geo.size.width * 0.5, y: geo.size.height * 0.5)
                let leftX = max(34, geo.size.width * 0.16)
                let rightX = min(geo.size.width - 34, geo.size.width * 0.84)

                let leftPoints = verticalSpread(count: refs.count, x: leftX, height: geo.size.height)
                let rightPoints = verticalSpread(count: citing.count, x: rightX, height: geo.size.height)

                ZStack {
                    Canvas { ctx, _ in
                        // Edges from references -> focal
                        for pt in leftPoints {
                            var path = Path()
                            path.move(to: pt)
                            path.addCurve(
                                to: center,
                                control1: CGPoint(x: (pt.x + center.x) * 0.5, y: pt.y),
                                control2: CGPoint(x: (pt.x + center.x) * 0.5, y: center.y)
                            )
                            ctx.stroke(path, with: .color(.secondary.opacity(0.28)), lineWidth: 1.2)
                        }
                        // Edges from focal -> citing papers
                        for pt in rightPoints {
                            var path = Path()
                            path.move(to: center)
                            path.addCurve(
                                to: pt,
                                control1: CGPoint(x: (center.x + pt.x) * 0.5, y: center.y),
                                control2: CGPoint(x: (center.x + pt.x) * 0.5, y: pt.y)
                            )
                            ctx.stroke(path, with: .color(ScientificaTheme.accent.opacity(0.35)), lineWidth: 1.2)
                        }
                    }

                    // Reference nodes (left)
                    ForEach(Array(zip(refs, leftPoints)), id: \.0.id) { node, pt in
                        nodeCircle(node: node, radius: nodeRadius(for: node))
                            .position(pt)
                    }

                    // Citing nodes (right)
                    ForEach(Array(zip(citing, rightPoints)), id: \.0.id) { node, pt in
                        nodeCircle(node: node, radius: nodeRadius(for: node))
                            .position(pt)
                    }

                    // Focal node (center)
                    if let focalNode = nodes.first(where: { $0.role == .focal }) {
                        nodeCircle(node: focalNode, radius: 18)
                            .position(center)
                    }
                }
                .scaleEffect(graphScale)
                .offset(graphOffset)
                .gesture(
                    DragGesture()
                        .onChanged { value in
                            graphOffset = value.translation
                        }
                )
            }
            .frame(minHeight: 260)

            Divider()

            // Legend + Selected Node Inspector Strip
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 10) {
                    legendDot(color: ScientificaTheme.brandRed, label: "Source")
                    legendDot(color: Color(red: 0.000, green: 0.478, blue: 0.302), label: "PDF Ready")
                    legendDot(color: ScientificaTheme.accent, label: "Cited Ref")
                    legendDot(color: Color(red: 0.478, green: 0.247, blue: 0.949), label: "Cited By")
                    Spacer()
                    Button("−") { graphScale = max(0.5, graphScale - 0.15) }.buttonStyle(.borderless)
                    Button("Reset") { graphScale = 1.0; graphOffset = .zero }.buttonStyle(.borderless)
                    Button("+") { graphScale = min(2.2, graphScale + 0.15) }.buttonStyle(.borderless)
                }
                .font(.system(size: 10))
                .foregroundStyle(.secondary)

                if let selected = selectedNode {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(selected.title)
                            .font(.caption.weight(.semibold))
                            .lineLimit(2)
                        HStack {
                            Text([selected.authors, selected.year.map(String.init) ?? "", selected.citationCount > 0 ? "\(selected.citationCount) citations" : ""].filter { !$0.isEmpty }.joined(separator: " · "))
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                                .lineLimit(1)
                            Spacer()
                            if selected.role != .focal && !selected.inLibrary, let doi = selected.doi {
                                Button("Add + PDF") {
                                    Task {
                                        if let hit = try? await state.metadataService.resolve(identifier: doi) {
                                            await state.addPaperFromHit(hit, fetchPDF: true)
                                        }
                                    }
                                }
                                .buttonStyle(.borderedProminent)
                                .controlSize(.mini)
                            }
                        }
                    }
                    .padding(8)
                    .background(ScientificaTheme.secondarySurface)
                    .clipShape(RoundedRectangle(cornerRadius: 6))
                } else {
                    Text("Click any node to inspect its details or add it directly to your library.")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
            }
            .padding(10)
        }
    }

    private func nodeCircle(node: CitationGraphNode, radius: CGFloat) -> some View {
        let fill: Color = {
            if node.role == .focal { return ScientificaTheme.brandRed }
            if node.hasPDF { return Color(red: 0.000, green: 0.478, blue: 0.302) }
            if node.role == .citedBy { return Color(red: 0.478, green: 0.247, blue: 0.949) }
            return ScientificaTheme.accent
        }()
        let isSelected = selectedNode?.id == node.id
        return VStack(spacing: 2) {
            Circle()
                .fill(fill)
                .frame(width: radius * 2, height: radius * 2)
                .overlay(
                    Circle().stroke(isSelected ? Color.primary : Color.white.opacity(0.8), lineWidth: isSelected ? 2 : 1)
                )
            if let yr = node.year {
                Text(String(yr))
                    .font(.system(size: 8.5, weight: node.role == .focal ? .bold : .regular).monospacedDigit())
                    .foregroundStyle(.secondary)
            }
        }
        .contentShape(Rectangle())
        .onTapGesture { selectedNode = node }
        .help("\(node.title) (\(node.year.map(String.init) ?? "n.d."))")
    }

    private func nodeRadius(for node: CitationGraphNode) -> CGFloat {
        let logImpact = log10(Double(max(10, node.citationCount)))
        return CGFloat(min(14, max(6, 4 + logImpact * 2.1)))
    }

    private func verticalSpread(count: Int, x: CGFloat, height: CGFloat) -> [CGPoint] {
        guard count > 0 else { return [] }
        let usable = max(60, height - 48)
        let step = count == 1 ? 0 : usable / CGFloat(count - 1)
        let startY = count == 1 ? height * 0.5 : 24
        return (0..<count).map { i in
            let jitter = (i % 2 == 0 ? -12.0 : 12.0) * (count > 5 ? 1.0 : 0.0)
            return CGPoint(x: x + CGFloat(jitter), y: startY + CGFloat(i) * step)
        }
    }

    private func legendDot(color: Color, label: String) -> some View {
        HStack(spacing: 4) {
            Circle().fill(color).frame(width: 7, height: 7)
            Text(label)
        }
    }
}
