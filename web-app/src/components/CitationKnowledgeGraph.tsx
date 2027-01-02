// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Interactive Obsidian-style Force-Directed Citation & Knowledge Graph.
// Powered by HTML5 HiDPI Canvas + velocity-Verlet physics (zero external graph deps).
// Supports both Single-PDF Reference Graph ("Get All Mentioned Articles") and Library-Wide Knowledge Graph.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  ExternalLink,
  FileText,
  GitBranch,
  Loader2,
  Maximize2,
  Network,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { CitationGraphNode, Publication } from "../engines/types";
import type { ParsedPdfReference } from "./pdf/pdfReferenceResolver";
import { fetchCitationLineage } from "../services/network";
import { downloadTextFile } from "../services/storage";

export type KnowledgeNodeKind = "focal" | "pdf_ready" | "cited_ref" | "cited_by" | "library" | "tag";

export interface KnowledgeGraphNode {
  id: string;
  label: string;
  title: string;
  authors: string;
  year?: number | string;
  venue?: string;
  doi?: string;
  arxiv?: string;
  kind: KnowledgeNodeKind;
  page?: number;
  refIndex?: number;
  pubId?: string;
  hasLocalPDF?: boolean;
  refObj?: ParsedPdfReference;
  openAlexNode?: CitationGraphNode;
  degree: number;
}

export interface KnowledgeGraphEdge {
  source: string;
  target: string;
  kind: "cites" | "cited_by" | "related" | "tag";
}

interface SimNode extends KnowledgeGraphNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  pinned?: boolean;
}

export interface RefTraceEntry {
  state: "checking" | "ready" | "needs_copy" | "error";
  detail: string;
  pubId?: string;
}

export interface CitationKnowledgeGraphProps {
  mode: "pdf" | "library";
  focalPublication?: Publication;
  parsedRefs?: ParsedPdfReference[];
  refTraceStatus?: Record<string, RefTraceEntry>;
  tracingAllRefs?: boolean;
  traceProgress?: { checked: number; total: number; ready: number };
  allPublications: Publication[];
  onTraceAllRefs?: () => void;
  onImportAllRefs?: () => void;
  onFetchSingleRef?: (ref: ParsedPdfReference) => void;
  onImportSingleRef?: (ref: ParsedPdfReference) => void;
  onImportOpenAlexNode?: (node: CitationGraphNode) => void;
  onOpenPublicationPDF?: (pubId: string) => void;
  onJumpToPdfPage?: (page: number) => void;
  onClose?: () => void;
  onToast?: (msg: string) => void;
}

interface GraphPalette {
  bg: string;
  gridDot: string;
  focal: string;
  pdf_ready: string;
  cited_ref: string;
  cited_by: string;
  library: string;
  tag: string;
  edgeCites: string;
  edgeCitedBy: string;
  edgeRelated: string;
  edgeActive: string;
  label: string;
  labelMuted: string;
  ring: string;
}

function getPalette(dark: boolean): GraphPalette {
  if (dark) {
    return {
      bg: "#161616",
      gridDot: "rgba(255,255,255,0.055)",
      focal: "#ff4b42",     // Acrobat Red Dark
      pdf_ready: "#33ab84", // Spectrum Green Dark
      cited_ref: "#4b9cf5", // Spectrum Blue Dark
      cited_by: "#a580ff",  // Spectrum Purple Dark
      library: "#f29423",   // Spectrum Orange Dark
      tag: "#8a8a8a",
      edgeCites: "rgba(155, 165, 180, 0.24)",
      edgeCitedBy: "rgba(165, 128, 255, 0.34)",
      edgeRelated: "rgba(242, 148, 35, 0.26)",
      edgeActive: "rgba(75, 156, 245, 0.85)",
      label: "#efefef",
      labelMuted: "rgba(239, 239, 239, 0.45)",
      ring: "#ffffff",
    };
  }
  return {
    bg: "#fafafa",
    gridDot: "rgba(0,0,0,0.06)",
    focal: "#eb1000",     // Acrobat Red
    pdf_ready: "#007a4d", // Spectrum Green
    cited_ref: "#0265dc", // Spectrum Blue
    cited_by: "#7a3ff2",  // Spectrum Purple
    library: "#ae5900",   // Spectrum Orange
    tag: "#6e6e6e",
    edgeCites: "rgba(90, 95, 105, 0.22)",
    edgeCitedBy: "rgba(122, 63, 242, 0.32)",
    edgeRelated: "rgba(174, 89, 0, 0.25)",
    edgeActive: "rgba(2, 101, 220, 0.85)",
    label: "#222222",
    labelMuted: "rgba(34, 34, 34, 0.45)",
    ring: "#222222",
  };
}

function shortNodeLabel(title: string, author?: string, year?: number | string, refIdx?: number): string {
  const prefix = refIdx ? `[${refIdx}] ` : "";
  if (author && year) {
    const cleanedAuthor = author.replace(/\bet\s+al\.?/gi, "").trim();
    const firstPart = cleanedAuthor.split(/;/)[0]?.trim() || "";
    let surname = "";
    if (firstPart.includes(",")) {
      const segs = firstPart.split(",").map(s => s.trim()).filter(Boolean);
      // Distinguish "Gehring, Jonas" (1 word before comma) vs "Jonas Gehring, Michael Auli" (2+ words before comma)
      const firstSegWords = (segs[0] ?? "").split(/\s+/).filter(Boolean);
      surname = firstSegWords.length === 1 ? firstSegWords[0]! : firstSegWords[firstSegWords.length - 1] ?? "";
    } else {
      const words = firstPart.split(/\s+/).filter(Boolean);
      surname = words[words.length - 1] ?? "";
    }
    surname = surname.replace(/[.,;:]+$/, "");
    if (surname.length >= 2 && surname.toLowerCase() !== "al" && surname.toLowerCase() !== "unknown") {
      const titled = surname.charAt(0).toUpperCase() + surname.slice(1);
      return `${prefix}${titled} ${year}`;
    }
  }
  const clean = title.replace(/\s+/g, " ").trim();
  const clipped = clean.length > 26 ? `${clean.slice(0, 24)}…` : clean;
  return `${prefix}${clipped}`;
}

export function buildObsidianMarkdownExport(
  nodes: KnowledgeGraphNode[],
  edges: KnowledgeGraphEdge[],
  rootTitle: string
): string {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const lines: string[] = [
    `# ${rootTitle} — Citation Knowledge Graph`,
    "",
    `> Exported from Scientifica v7.5.0 (${nodes.length} nodes · ${edges.length} links). Drop directly into an Obsidian vault.`,
    "",
    "## Nodes & Backlinks",
    "",
  ];
  for (const n of nodes) {
    const slug = n.title.replace(/[\\/:*?"<>|]/g, "").trim().slice(0, 72) || n.id;
    const links = edges
      .filter(e => e.source === n.id || e.target === n.id)
      .map(e => {
        const other = byId.get(e.source === n.id ? e.target : e.source);
        if (!other) return null;
        const otherSlug = other.title.replace(/[\\/:*?"<>|]/g, "").trim().slice(0, 72) || other.id;
        return `[[${otherSlug}]]`;
      })
      .filter(Boolean);
    const badge = n.hasLocalPDF ? "PDF Ready" : n.kind;
    lines.push(
      `- **[[${slug}]]** (${n.year ?? "n.d."}) — *${badge}*${n.doi ? ` · DOI: \`${n.doi}\`` : ""}${n.arxiv ? ` · arXiv: \`${n.arxiv}\`` : ""}`
    );
    if (links.length > 0 && n.kind === "focal") {
      lines.push(`  - Links (${links.length}): ${links.slice(0, 20).join(", ")}${links.length > 20 ? " …" : ""}`);
    }
  }
  return lines.join("\n") + "\n";
}

export function CitationKnowledgeGraph({
  mode,
  focalPublication,
  parsedRefs = [],
  refTraceStatus = {},
  tracingAllRefs = false,
  traceProgress = { checked: 0, total: 0, ready: 0 },
  allPublications,
  onTraceAllRefs,
  onImportAllRefs,
  onFetchSingleRef,
  onImportSingleRef,
  onImportOpenAlexNode,
  onOpenPublicationPDF,
  onJumpToPdfPage,
  onClose,
  onToast,
}: CitationKnowledgeGraphProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [isDark, setIsDark] = useState(() =>
    typeof document !== "undefined" ? document.documentElement.classList.contains("dark") : false
  );
  const [search, setSearch] = useState("");
  const [filterKind, setFilterKind] = useState<"all" | "cited_ref" | "pdf_ready" | "cited_by" | "library">("all");
  const [showLabels, setShowLabels] = useState(true);
  const [showTags, setShowTags] = useState(mode === "library");
  const [repulsion, setRepulsion] = useState(2800);
  const [linkDist, setLinkDist] = useState(135);
  const [displayOpen, setDisplayOpen] = useState(false);

  const [forwardCitations, setForwardCitations] = useState<CitationGraphNode[]>([]);
  const [openAlexRefs, setOpenAlexRefs] = useState<CitationGraphNode[]>([]);
  const [loadingForward, setLoadingForward] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const hoveredIdRef = useRef<string | null>(null);
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);

  // Camera transform (screen = world * zoom + pan)
  const camRef = useRef({ x: 0, y: 0, zoom: 1 });
  const simNodesRef = useRef<SimNode[]>([]);
  const simEdgesRef = useRef<KnowledgeGraphEdge[]>([]);
  const dragRef = useRef<
    | { type: "pan"; startX: number; startY: number; camX: number; camY: number }
    | { type: "node"; nodeId: string; moved: boolean }
    | null
  >(null);
  const alphaRef = useRef(1);

  // Sync dark mode reactively
  useEffect(() => {
    if (typeof document === "undefined") return;
    const obs = new MutationObserver(() => {
      setIsDark(document.documentElement.classList.contains("dark"));
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  // Build graph nodes & edges from active PDF references OR full library
  const { nodes: rawNodes, edges: rawEdges } = useMemo(() => {
    const nodeMap = new Map<string, KnowledgeGraphNode>();
    const edges: KnowledgeGraphEdge[] = [];
    const edgeKeys = new Set<string>();
    const addEdge = (source: string, target: string, kind: KnowledgeGraphEdge["kind"]) => {
      if (source === target) return;
      const k = source < target ? `${source}|${target}|${kind}` : `${target}|${source}|${kind}`;
      if (edgeKeys.has(k)) return;
      edgeKeys.add(k);
      edges.push({ source, target, kind });
    };

    if (mode === "pdf" && focalPublication) {
      const focalId = `pub:${focalPublication.id}`;
      nodeMap.set(focalId, {
        id: focalId,
        label: shortNodeLabel(focalPublication.title, focalPublication.authors, focalPublication.year ?? undefined),
        title: focalPublication.title,
        authors: focalPublication.authors,
        year: focalPublication.year ?? undefined,
        venue: focalPublication.venue,
        doi: focalPublication.doi,
        kind: "focal",
        pubId: focalPublication.id,
        hasLocalPDF: focalPublication.hasLocalPDF,
        degree: 0,
      });

      // 1) All extracted PDF references
      for (const r of parsedRefs) {
        const trace = refTraceStatus[r.id];
        const matchedPub = allPublications.find(
          p =>
            (trace?.pubId && p.id === trace.pubId) ||
            (r.doi && p.doi?.toLowerCase() === r.doi.toLowerCase()) ||
            p.title.trim().toLowerCase() === r.titleGuess.trim().toLowerCase()
        );
        const hasPdf = Boolean(matchedPub?.hasLocalPDF || trace?.state === "ready");
        const nid = matchedPub ? `pub:${matchedPub.id}` : `ref:${r.id}`;
        if (!nodeMap.has(nid)) {
          nodeMap.set(nid, {
            id: nid,
            label: shortNodeLabel(
              matchedPub?.title || r.titleGuess,
              matchedPub?.authors || r.firstAuthorSurname,
              matchedPub?.year ?? r.year,
              r.index
            ),
            title: matchedPub?.title || r.titleGuess,
            authors: matchedPub?.authors || r.firstAuthorSurname || "Extracted from PDF",
            year: matchedPub?.year ?? r.year,
            venue: matchedPub?.venue,
            doi: matchedPub?.doi || r.doi,
            arxiv: r.arxiv,
            kind: hasPdf ? "pdf_ready" : "cited_ref",
            page: r.page,
            refIndex: r.index,
            pubId: matchedPub?.id ?? trace?.pubId,
            hasLocalPDF: hasPdf,
            refObj: r,
            degree: 0,
          });
        }
        addEdge(focalId, nid, "cites");
      }

      // 2) OpenAlex extra references (if PDF had no parsed text refs or user fetched OpenAlex lineage)
      for (const oref of openAlexRefs) {
        const matchedPub = allPublications.find(
          p => (oref.doi && p.doi?.toLowerCase() === oref.doi.toLowerCase()) || p.title.toLowerCase() === oref.title.toLowerCase()
        );
        const nid = matchedPub ? `pub:${matchedPub.id}` : `oaref:${oref.id}`;
        if (!nodeMap.has(nid)) {
          nodeMap.set(nid, {
            id: nid,
            label: shortNodeLabel(oref.title, oref.authors, oref.year ?? undefined),
            title: oref.title,
            authors: oref.authors,
            year: oref.year ?? undefined,
            venue: oref.venue,
            doi: oref.doi,
            kind: matchedPub?.hasLocalPDF ? "pdf_ready" : "cited_ref",
            pubId: matchedPub?.id,
            hasLocalPDF: matchedPub?.hasLocalPDF,
            openAlexNode: oref,
            degree: 0,
          });
        }
        addEdge(focalId, nid, "cites");
      }

      // 3) Forward citations ("Cited By")
      for (const fc of forwardCitations) {
        const matchedPub = allPublications.find(
          p => (fc.doi && p.doi?.toLowerCase() === fc.doi.toLowerCase()) || p.title.toLowerCase() === fc.title.toLowerCase()
        );
        const nid = matchedPub ? `pub:${matchedPub.id}` : `fwd:${fc.id}`;
        if (!nodeMap.has(nid)) {
          nodeMap.set(nid, {
            id: nid,
            label: shortNodeLabel(fc.title, fc.authors, fc.year ?? undefined),
            title: fc.title,
            authors: fc.authors,
            year: fc.year ?? undefined,
            venue: fc.venue,
            doi: fc.doi,
            kind: matchedPub?.hasLocalPDF ? "pdf_ready" : "cited_by",
            pubId: matchedPub?.id,
            hasLocalPDF: matchedPub?.hasLocalPDF,
            openAlexNode: fc,
            degree: 0,
          });
        }
        addEdge(nid, focalId, "cited_by");
      }

      // 4) Connect inter-library links among nodes already in library
      const pubIdsInGraph = new Set(Array.from(nodeMap.values()).map(n => n.pubId).filter(Boolean));
      for (const pub of allPublications) {
        if (!pubIdsInGraph.has(pub.id)) continue;
        for (const rel of pub.relatedIDs ?? []) {
          if (pubIdsInGraph.has(rel)) {
            addEdge(`pub:${pub.id}`, `pub:${rel}`, "related");
          }
        }
      }
    } else {
      // Full Library Obsidian Knowledge Graph
      const byCitekey = new Map<string, Publication>();
      for (const p of allPublications) {
        if (p.citekey) byCitekey.set(p.citekey.toLowerCase(), p);
        const nid = `pub:${p.id}`;
        const isFocal = focalPublication && p.id === focalPublication.id;
        nodeMap.set(nid, {
          id: nid,
          label: shortNodeLabel(p.title, p.authors, p.year ?? undefined),
          title: p.title,
          authors: p.authors,
          year: p.year ?? undefined,
          venue: p.venue,
          doi: p.doi,
          kind: isFocal ? "focal" : p.hasLocalPDF ? "pdf_ready" : "library",
          pubId: p.id,
          hasLocalPDF: p.hasLocalPDF,
          degree: 0,
        });
      }

      for (const p of allPublications) {
        const pid = `pub:${p.id}`;
        // Explicit relatedIDs
        for (const rid of p.relatedIDs ?? []) {
          if (nodeMap.has(`pub:${rid}`)) addEdge(pid, `pub:${rid}`, "related");
        }
        // cited-by:<citekey> tags written when tracing PDFs!
        for (const t of p.tags) {
          if (t.toLowerCase().startsWith("cited-by:")) {
            const parentKey = t.slice("cited-by:".length).trim().toLowerCase();
            const parent = byCitekey.get(parentKey);
            if (parent) addEdge(`pub:${parent.id}`, pid, "cites");
          } else if (showTags && t.trim() && !t.startsWith("traced-") && t !== "citation-lineage") {
            const tid = `tag:${t.toLowerCase()}`;
            if (!nodeMap.has(tid)) {
              nodeMap.set(tid, {
                id: tid,
                label: `#${t}`,
                title: `Topic Tag: #${t}`,
                authors: "Shared library tag",
                kind: "tag",
                degree: 0,
              });
            }
            addEdge(pid, tid, "tag");
          }
        }
      }

      // Connect papers sharing the same non-trivial tag even if tag nodes are hidden
      if (!showTags) {
        const byTag = new Map<string, string[]>();
        for (const p of allPublications) {
          for (const t of p.tags) {
            const clean = t.trim().toLowerCase();
            if (!clean || clean.startsWith("cited-by:") || clean === "traced-reference" || clean === "citation-lineage") continue;
            const list = byTag.get(clean) ?? [];
            list.push(`pub:${p.id}`);
            byTag.set(clean, list);
          }
        }
        for (const ids of byTag.values()) {
          if (ids.length > 1 && ids.length <= 24) {
            for (let i = 0; i < ids.length; i++) {
              for (let j = i + 1; j < ids.length; j++) {
                addEdge(ids[i]!, ids[j]!, "related");
              }
            }
          }
        }
      }
    }

    // Compute degrees
    for (const e of edges) {
      const a = nodeMap.get(e.source);
      const b = nodeMap.get(e.target);
      if (a) a.degree++;
      if (b) b.degree++;
    }

    return { nodes: Array.from(nodeMap.values()), edges };
  }, [allPublications, focalPublication, forwardCitations, mode, openAlexRefs, parsedRefs, refTraceStatus, showTags]);

  // Filter nodes by chip & search
  const { visibleNodes, visibleEdges, matchedIds } = useMemo(() => {
    const q = search.trim().toLowerCase();
    const keep = new Set<string>();
    const matched = new Set<string>();
    for (const n of rawNodes) {
      const matchesFilter =
        filterKind === "all" ||
        n.kind === "focal" ||
        (filterKind === "pdf_ready" && Boolean(n.hasLocalPDF)) ||
        n.kind === filterKind;
      if (matchesFilter) keep.add(n.id);
      if (
        q &&
        (n.title.toLowerCase().includes(q) ||
          n.authors.toLowerCase().includes(q) ||
          (n.doi && n.doi.toLowerCase().includes(q)) ||
          String(n.year ?? "").includes(q))
      ) {
        matched.add(n.id);
        keep.add(n.id);
      }
    }
    const vNodes = rawNodes.filter(n => keep.has(n.id));
    const vEdges = rawEdges.filter(e => keep.has(e.source) && keep.has(e.target));
    return { visibleNodes: vNodes, visibleEdges: vEdges, matchedIds: matched };
  }, [filterKind, rawEdges, rawNodes, search]);

  // Preserve positions across updates while placing new nodes radially around center
  useEffect(() => {
    const prevById = new Map(simNodesRef.current.map(n => [n.id, n]));
    const count = Math.max(1, visibleNodes.length);
    const nextNodes: SimNode[] = visibleNodes.map((n, idx) => {
      const existing = prevById.get(n.id);
      const baseRadius =
        n.kind === "focal"
          ? 14
          : n.kind === "tag"
            ? 6.5
            : Math.min(11, 5.5 + Math.log2(Math.max(1, n.degree + 1)) * 1.8);
      if (existing) {
        return { ...existing, ...n, radius: baseRadius };
      }
      if (n.kind === "focal") {
        return { ...n, x: 0, y: 0, vx: 0, vy: 0, radius: baseRadius, pinned: mode === "pdf" };
      }
      const angle = (idx / count) * Math.PI * 2;
      const ring = n.kind === "cited_by" ? 230 : 140 + (idx % 3) * 45;
      return {
        ...n,
        x: Math.cos(angle) * ring,
        y: Math.sin(angle) * ring,
        vx: 0,
        vy: 0,
        radius: baseRadius,
      };
    });
    simNodesRef.current = nextNodes;
    simEdgesRef.current = visibleEdges;
    alphaRef.current = Math.max(alphaRef.current, 0.7);
  }, [mode, visibleEdges, visibleNodes]);

  // Reset camera cleanly on mode / focal switch
  const fitCamera = useCallback(() => {
    const canvas = canvasRef.current;
    const nodes = simNodesRef.current;
    if (!canvas || nodes.length === 0) {
      camRef.current = { x: 0, y: 0, zoom: 1 };
      return;
    }
    const rect = canvas.getBoundingClientRect();
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of nodes) {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
    }
    const spanX = Math.max(160, maxX - minX + 120);
    const spanY = Math.max(160, maxY - minY + 120);
    const zoom = Math.min(1.35, Math.max(0.32, Math.min(rect.width / spanX, rect.height / spanY)));
    camRef.current = {
      x: -((minX + maxX) / 2) * zoom,
      y: -((minY + maxY) / 2) * zoom,
      zoom,
    };
  }, []);

  // Load OpenAlex Forward Citations ("Cited By") + fallback references
  const handleLoadOpenAlexLineage = useCallback(async () => {
    if (!focalPublication || loadingForward) return;
    setLoadingForward(true);
    try {
      const res = await fetchCitationLineage(focalPublication);
      setForwardCitations(res.citedBy);
      if (parsedRefs.length === 0 && res.references.length > 0) {
        setOpenAlexRefs(res.references);
      }
      onToast?.(
        `Loaded ${res.citedBy.length} forward citation(s)${
          parsedRefs.length === 0 ? ` and ${res.references.length} OpenAlex reference(s)` : ""
        } into the graph.`
      );
      alphaRef.current = 0.85;
    } catch (err) {
      onToast?.(`OpenAlex lookup failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingForward(false);
    }
  }, [focalPublication, loadingForward, onToast, parsedRefs.length]);

  // 60fps Force Simulation + Obsidian Canvas Render Loop
  useEffect(() => {
    let rafId = 0;
    const palette = getPalette(isDark);

    const stepAndDraw = () => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (canvas && container) {
        const rect = container.getBoundingClientRect();
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const targetW = Math.max(1, Math.round(rect.width * dpr));
        const targetH = Math.max(1, Math.round(rect.height * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const nodes = simNodesRef.current;
          const edges = simEdgesRef.current;
          const nodeById = new Map<string, SimNode>();
          for (const n of nodes) nodeById.set(n.id, n);

          // Physics step while cooling
          const alpha = alphaRef.current;
          if (alpha > 0.008 && nodes.length > 1) {
            // Pairwise repulsion (capped to smooth velocity)
            for (let i = 0; i < nodes.length; i++) {
              const a = nodes[i]!;
              for (let j = i + 1; j < nodes.length; j++) {
                const b = nodes[j]!;
                let dx = b.x - a.x;
                let dy = b.y - a.y;
                const distSq = dx * dx + dy * dy + 64;
                const dist = Math.sqrt(distSq);
                const force = (repulsion / distSq) * alpha;
                const fx = (dx / dist) * force;
                const fy = (dy / dist) * force;
                if (!a.pinned) {
                  a.vx -= fx;
                  a.vy -= fy;
                }
                if (!b.pinned) {
                  b.vx += fx;
                  b.vy += fy;
                }
              }
            }

            // Spring attraction along edges
            for (const e of edges) {
              const s = nodeById.get(e.source);
              const t = nodeById.get(e.target);
              if (!s || !t) continue;
              const dx = t.x - s.x;
              const dy = t.y - s.y;
              const dist = Math.max(1, Math.sqrt(dx * dx + dy * dy));
              const targetLen = e.kind === "cited_by" ? linkDist * 1.25 : linkDist;
              const k = 0.032 * alpha;
              const f = (dist - targetLen) * k;
              const fx = (dx / dist) * f;
              const fy = (dy / dist) * f;
              if (!s.pinned) {
                s.vx += fx;
                s.vy += fy;
              }
              if (!t.pinned) {
                t.vx -= fx;
                t.vy -= fy;
              }
            }

            // Gentle center gravity + damping
            for (const n of nodes) {
              if (n.pinned) {
                n.vx = 0;
                n.vy = 0;
                continue;
              }
              n.vx -= n.x * 0.0025 * alpha;
              n.vy -= n.y * 0.0025 * alpha;
              n.vx *= 0.82;
              n.vy *= 0.82;
              n.x += Math.max(-18, Math.min(18, n.vx));
              n.y += Math.max(-18, Math.min(18, n.vy));
            }
            alphaRef.current = alpha * 0.985;
          }

          // Render frame
          ctx.save();
          ctx.scale(dpr, dpr);
          const w = rect.width;
          const h = rect.height;
          ctx.fillStyle = palette.bg;
          ctx.fillRect(0, 0, w, h);

          // Subtle Obsidian dot grid
          const cam = camRef.current;
          const gridStep = Math.max(16, 32 * cam.zoom);
          const ox = ((w / 2 + cam.x) % gridStep + gridStep) % gridStep;
          const oy = ((h / 2 + cam.y) % gridStep + gridStep) % gridStep;
          ctx.fillStyle = palette.gridDot;
          for (let gx = ox; gx < w; gx += gridStep) {
            for (let gy = oy; gy < h; gy += gridStep) {
              ctx.fillRect(gx, gy, 1.2, 1.2);
            }
          }

          // Neighborhood spotlight set (hovered or selected node)
          const focusId = hoveredIdRef.current ?? selectedId;
          const neighbors = new Set<string>();
          if (focusId) {
            neighbors.add(focusId);
            for (const e of edges) {
              if (e.source === focusId) neighbors.add(e.target);
              if (e.target === focusId) neighbors.add(e.source);
            }
          }

          ctx.translate(w / 2 + cam.x, h / 2 + cam.y);
          ctx.scale(cam.zoom, cam.zoom);

          // Draw edges
          for (const e of edges) {
            const s = nodeById.get(e.source);
            const t = nodeById.get(e.target);
            if (!s || !t) continue;
            const isActiveEdge = Boolean(focusId && (e.source === focusId || e.target === focusId));
            ctx.save();
            if (focusId && !isActiveEdge) ctx.globalAlpha = 0.14;
            ctx.beginPath();
            ctx.moveTo(s.x, s.y);
            ctx.lineTo(t.x, t.y);
            ctx.lineWidth = isActiveEdge ? 1.7 / cam.zoom : 1 / cam.zoom;
            if (e.kind === "cited_by") ctx.setLineDash([4 / cam.zoom, 3 / cam.zoom]);
            else if (e.kind === "tag") ctx.setLineDash([2 / cam.zoom, 3 / cam.zoom]);
            ctx.strokeStyle = isActiveEdge
              ? palette.edgeActive
              : e.kind === "cited_by"
                ? palette.edgeCitedBy
                : e.kind === "related"
                  ? palette.edgeRelated
                  : palette.edgeCites;
            ctx.stroke();
            ctx.restore();
          }

          // Draw nodes
          const hasSearch = search.trim().length > 0;
          for (const n of nodes) {
            const isFocused = focusId === n.id;
            const isNeighbor = !focusId || neighbors.has(n.id);
            const isSearchHit = hasSearch && matchedIds.has(n.id);
            const dimmed = (Boolean(focusId) && !isNeighbor) || (hasSearch && !isSearchHit && !isFocused);

            const fill = palette[n.kind];
            ctx.save();
            ctx.globalAlpha = dimmed ? 0.18 : 1;

            // Subtle outer glow halo for focal, selected, or search-matched nodes
            if (n.kind === "focal" || isFocused || isSearchHit) {
              ctx.beginPath();
              ctx.arc(n.x, n.y, n.radius + 4.5, 0, Math.PI * 2);
              ctx.fillStyle = fill;
              ctx.globalAlpha = dimmed ? 0.08 : 0.22;
              ctx.fill();
              ctx.globalAlpha = dimmed ? 0.18 : 1;
            }

            ctx.beginPath();
            ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
            ctx.fillStyle = fill;
            ctx.fill();

            if (isFocused || n.id === selectedId) {
              ctx.lineWidth = 2 / cam.zoom;
              ctx.strokeStyle = palette.ring;
              ctx.stroke();
            }

            // Labels (Obsidian fade-by-zoom & spotlight)
            const shouldDrawLabel =
              isFocused ||
              isSearchHit ||
              n.kind === "focal" ||
              (showLabels && (cam.zoom >= 0.72 || nodes.length <= 28 || (Boolean(focusId) && isNeighbor)));
            if (shouldDrawLabel) {
              const fontSize = Math.max(9.5, Math.min(12.5, 11 / Math.sqrt(cam.zoom)));
              ctx.font = `${n.kind === "focal" || isFocused ? "600" : "500"} ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
              ctx.textAlign = "center";
              ctx.textBaseline = "top";
              ctx.fillStyle = dimmed ? palette.labelMuted : palette.label;
              ctx.fillText(n.label, n.x, n.y + n.radius + 4);
            }
            ctx.restore();
          }

          ctx.restore();
        }
      }
      rafId = requestAnimationFrame(stepAndDraw);
    };
    rafId = requestAnimationFrame(stepAndDraw);
    return () => cancelAnimationFrame(rafId);
  }, [isDark, linkDist, matchedIds, repulsion, search, selectedId, showLabels]);

  // Convert client pointer to world coordinates
  const clientToWorld = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const cam = camRef.current;
    return {
      x: (sx - rect.width / 2 - cam.x) / cam.zoom,
      y: (sy - rect.height / 2 - cam.y) / cam.zoom,
    };
  };

  const hitTestNode = (wx: number, wy: number): SimNode | null => {
    const nodes = simNodesRef.current;
    const pad = 6 / Math.max(0.4, camRef.current.zoom);
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i]!;
      const dx = wx - n.x;
      const dy = wy - n.y;
      if (dx * dx + dy * dy <= (n.radius + pad) * (n.radius + pad)) return n;
    }
    return null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const w = clientToWorld(e.clientX, e.clientY);
    const hit = hitTestNode(w.x, w.y);
    if (hit) {
      dragRef.current = { type: "node", nodeId: hit.id, moved: false };
      hit.pinned = true;
    } else {
      dragRef.current = {
        type: "pan",
        startX: e.clientX,
        startY: e.clientY,
        camX: camRef.current.x,
        camY: camRef.current.y,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    const w = clientToWorld(e.clientX, e.clientY);
    if (drag?.type === "pan") {
      camRef.current.x = drag.camX + (e.clientX - drag.startX);
      camRef.current.y = drag.camY + (e.clientY - drag.startY);
      return;
    }
    if (drag?.type === "node") {
      const node = simNodesRef.current.find(n => n.id === drag.nodeId);
      if (node) {
        node.x = w.x;
        node.y = w.y;
        node.vx = 0;
        node.vy = 0;
        drag.moved = true;
        alphaRef.current = Math.max(alphaRef.current, 0.25);
      }
      return;
    }
    const hit = hitTestNode(w.x, w.y);
    const nextHover = hit?.id ?? null;
    if (hoveredIdRef.current !== nextHover) {
      hoveredIdRef.current = nextHover;
      setHoveredLabel(hit ? hit.title : null);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag?.type === "node" && !drag.moved) {
      setSelectedId(drag.nodeId);
    } else if (drag?.type === "pan") {
      const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
      if (dist < 4) setSelectedId(null);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const nextZoom = Math.min(3.0, Math.max(0.25, camRef.current.zoom * factor));
    const canvas = canvasRef.current;
    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left - rect.width / 2;
      const my = e.clientY - rect.top - rect.height / 2;
      const ratio = nextZoom / camRef.current.zoom;
      camRef.current.x = mx - (mx - camRef.current.x) * ratio;
      camRef.current.y = my - (my - camRef.current.y) * ratio;
    }
    camRef.current.zoom = nextZoom;
  };

  const selectedNode = useMemo(
    () => rawNodes.find(n => n.id === selectedId) ?? null,
    [rawNodes, selectedId]
  );

  const pdfReadyCount = useMemo(
    () => rawNodes.filter(n => n.kind !== "focal" && n.hasLocalPDF).length,
    [rawNodes]
  );

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg)] text-[var(--ink)]">
      {/* Top Action Header — Clear Primary Actions (No Hidden Buttons!) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded bg-[#7a3ff2]/15 text-[#7a3ff2] dark:bg-[#a580ff]/20 dark:text-[#a580ff]"
            aria-hidden="true"
          >
            <Network className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate font-serif text-[13.5px] font-semibold leading-tight text-[var(--ink)]">
              {mode === "pdf" && focalPublication
                ? `Citation Graph · ${focalPublication.title}`
                : "Library Knowledge Graph"}
            </h2>
            <p className="font-mono text-[10.5px] text-[var(--muted)]">
              {visibleNodes.length} nodes · {visibleEdges.length} links · {pdfReadyCount} PDFs ready
              {hoveredLabel ? ` · ${hoveredLabel.slice(0, 64)}` : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {mode === "pdf" && onTraceAllRefs && (
            <button
              type="button"
              disabled={tracingAllRefs || parsedRefs.length === 0}
              onClick={onTraceAllRefs}
              className="inline-flex h-7 items-center gap-1.5 rounded bg-[var(--accent)] px-2.5 text-[11.5px] font-semibold text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-45"
              title="Resolve every article mentioned in this PDF (DOIs, arXiv & OpenAlex title lookup) and download all legal Open Access PDFs"
            >
              {tracingAllRefs ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              <span>
                {tracingAllRefs
                  ? `Getting Articles (${traceProgress.checked}/${traceProgress.total} · ${traceProgress.ready} PDFs)`
                  : `Get All Mentioned Articles (${parsedRefs.length})`}
              </span>
            </button>
          )}
          {mode === "pdf" && onImportAllRefs && parsedRefs.length > 0 && (
            <button
              type="button"
              onClick={onImportAllRefs}
              className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--accent)]"
              title="Add all extracted references as linked library items immediately (instant offline)"
            >
              <Plus className="h-3 w-3 text-[var(--accent)]" />
              <span>Save All Metadata</span>
            </button>
          )}
          {mode === "pdf" && focalPublication && (
            <button
              type="button"
              disabled={loadingForward}
              onClick={() => void handleLoadOpenAlexLineage()}
              className="inline-flex h-7 items-center gap-1 rounded border border-[#7a3ff2]/40 bg-[#7a3ff2]/10 px-2 text-[11px] font-medium text-[#7a3ff2] hover:bg-[#7a3ff2]/20 dark:border-[#a580ff]/40 dark:text-[#a580ff]"
              title="Expand graph with papers citing this article from OpenAlex"
            >
              {loadingForward ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
              <span>+ Cited By ({forwardCitations.length})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const md = buildObsidianMarkdownExport(
                rawNodes,
                rawEdges,
                focalPublication?.title || "Scientifica Library"
              );
              downloadTextFile(
                `${focalPublication?.citekey || "scientifica"}-obsidian-graph.md`,
                md,
                "text/markdown;charset=utf-8"
              );
              onToast?.("Exported Obsidian-compatible [[wikilink]] citation graph (.md).");
            }}
            className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10.5px] font-medium text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--ink)]"
            title="Export Obsidian-compatible [[wikilink]] Markdown graph"
          >
            <GitBranch className="h-3 w-3" />
            <span>Obsidian .md</span>
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Citation Graph"
              className="inline-flex h-7 w-7 items-center justify-center rounded border border-[var(--border)] text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Progress strip while fetching all mentioned articles */}
      {tracingAllRefs && traceProgress.total > 0 && (
        <div className="border-b border-[var(--border)] bg-[var(--accent-subtle)] px-3 py-1.5">
          <div className="flex items-center justify-between font-mono text-[10.5px] text-[var(--accent)]">
            <span>Resolving all mentioned articles via DOI, arXiv &amp; OpenAlex…</span>
            <span>
              {traceProgress.checked}/{traceProgress.total} checked · {traceProgress.ready} PDFs saved
            </span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--border)]">
            <div
              className="h-full bg-[var(--accent)] transition-all"
              style={{ width: `${Math.round((traceProgress.checked / Math.max(1, traceProgress.total)) * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* Filter & Legend Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--muted)]" />
            <input
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Filter graph nodes…"
              className="h-6 w-44 rounded border border-[var(--border)] bg-[var(--bg)] pl-6 pr-2 text-[11px] text-[var(--ink)] placeholder:text-[var(--muted)]"
            />
          </div>
          {(
            [
              ["all", "All"],
              ...(mode === "pdf" ? [["cited_ref", "Cited in PDF"], ["cited_by", "Cited By"]] : [["library", "Library"]]),
              ["pdf_ready", "PDF Ready"],
            ] as Array<[typeof filterKind, string]>
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilterKind(k)}
              className={`h-6 rounded px-2 font-mono text-[10.5px] transition-colors ${
                filterKind === k
                  ? "bg-[var(--accent)] font-semibold text-white"
                  : "border border-[var(--border)] bg-[var(--bg)] text-[var(--ink-2)] hover:text-[var(--ink)]"
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        {/* Color Legend + Physics Controls */}
        <div className="flex flex-wrap items-center gap-2.5 font-mono text-[10px] text-[var(--muted)]">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#eb1000] dark:bg-[#ff4b42]" /> Source
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#007a4d] dark:bg-[#33ab84]" /> PDF Ready
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#0265dc] dark:bg-[#4b9cf5]" /> Cited Ref
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#7a3ff2] dark:bg-[#a580ff]" /> Cited By
          </span>
          <div className="relative">
            <button
              type="button"
              onClick={() => setDisplayOpen(v => !v)}
              className="inline-flex h-6 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 text-[var(--ink)] hover:border-[var(--accent)]"
            >
              <SlidersHorizontal className="h-3 w-3" />
              <span>Graph Physics</span>
            </button>
            {displayOpen && (
              <div className="absolute right-0 top-[calc(100%+4px)] z-30 w-60 space-y-2.5 rounded-md border border-[var(--border)] bg-[var(--surface)] p-3 text-[11px] shadow-lg">
                <label className="flex items-center justify-between text-[var(--ink)]">
                  <span>Show node labels</span>
                  <input type="checkbox" checked={showLabels} onChange={e => setShowLabels(e.target.checked)} />
                </label>
                {mode === "library" && (
                  <label className="flex items-center justify-between text-[var(--ink)]">
                    <span>Show #tag hub nodes</span>
                    <input type="checkbox" checked={showTags} onChange={e => setShowTags(e.target.checked)} />
                  </label>
                )}
                <label className="block space-y-1">
                  <div className="flex justify-between text-[var(--muted)]">
                    <span>Repel force</span>
                    <span>{repulsion}</span>
                  </div>
                  <input
                    type="range"
                    min={800}
                    max={6000}
                    step={200}
                    value={repulsion}
                    onChange={e => {
                      setRepulsion(Number(e.target.value));
                      alphaRef.current = 0.6;
                    }}
                    className="w-full"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[var(--muted)]">
                    <span>Link distance</span>
                    <span>{linkDist}px</span>
                  </div>
                  <input
                    type="range"
                    min={70}
                    max={240}
                    step={10}
                    value={linkDist}
                    onChange={e => {
                      setLinkDist(Number(e.target.value));
                      alphaRef.current = 0.6;
                    }}
                    className="w-full"
                  />
                </label>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Interactive Obsidian Canvas + Selected Node Inspector */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div ref={containerRef} className="relative min-w-0 flex-1 cursor-grab active:cursor-grabbing">
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onWheel={handleWheel}
            className="block h-full w-full touch-none"
          />

          {/* Floating Zoom / Fit / Re-layout Controls */}
          <div className="absolute bottom-3 left-3 flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface)]/95 p-1 shadow-sm">
            <button
              type="button"
              onClick={() => { camRef.current.zoom = Math.min(3, camRef.current.zoom * 1.2); }}
              title="Zoom in"
              aria-label="Zoom in"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--ink-2)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => { camRef.current.zoom = Math.max(0.25, camRef.current.zoom * 0.82); }}
              title="Zoom out"
              aria-label="Zoom out"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--ink-2)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={fitCamera}
              title="Fit graph to view"
              aria-label="Fit graph to view"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--ink-2)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                for (const n of simNodesRef.current) {
                  if (n.kind !== "focal") n.pinned = false;
                }
                alphaRef.current = 0.9;
              }}
              title="Re-run force layout"
              aria-label="Re-run force layout"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--ink-2)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          {visibleNodes.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center">
              <div className="max-w-sm rounded border border-[var(--border)] bg-[var(--surface)] p-4">
                <p className="font-serif text-sm font-semibold text-[var(--ink)]">No graph nodes match this filter</p>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  Clear the search filter or click &ldquo;+ Cited By&rdquo; to expand from OpenAlex.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Selected Node Inspector Drawer */}
        {selectedNode && (
          <aside className="flex w-72 shrink-0 flex-col border-l border-[var(--border)] bg-[var(--surface)] p-3 text-xs overflow-y-auto">
            <div className="flex items-start justify-between gap-2">
              <span className="rounded bg-[var(--surface-alt)] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[var(--muted)]">
                {selectedNode.kind === "focal"
                  ? "Active Paper"
                  : selectedNode.hasLocalPDF
                    ? "PDF Saved Locally"
                    : selectedNode.kind === "cited_by"
                      ? "Forward Citation"
                      : selectedNode.kind === "tag"
                        ? "Topic Hub"
                        : `Cited Ref${selectedNode.refIndex ? ` [${selectedNode.refIndex}]` : ""}`}
              </span>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                aria-label="Close node inspector"
                className="text-[var(--muted)] hover:text-[var(--ink)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <h3 className="mt-2 font-serif text-[13.5px] font-semibold leading-snug text-[var(--ink)]">
              {selectedNode.title}
            </h3>
            <p className="mt-1 text-[11.5px] text-[var(--ink-2)]">{selectedNode.authors}</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-[10px] text-[var(--muted)]">
              {selectedNode.year && <span>{selectedNode.year}</span>}
              {selectedNode.venue && <span>· {selectedNode.venue}</span>}
              {selectedNode.page && <span>· PDF p.{selectedNode.page}</span>}
            </div>

            {selectedNode.refObj && refTraceStatus[selectedNode.refObj.id] && (
              <p className="mt-2 rounded bg-[var(--surface-alt)] px-2 py-1 font-mono text-[10px] text-[var(--ink-2)]">
                {refTraceStatus[selectedNode.refObj.id]!.detail}
              </p>
            )}

            <div className="mt-3 flex flex-col gap-1.5">
              {selectedNode.pubId && selectedNode.hasLocalPDF && onOpenPublicationPDF && (
                <button
                  type="button"
                  onClick={() => onOpenPublicationPDF(selectedNode.pubId!)}
                  className="inline-flex h-8 items-center justify-center gap-1.5 rounded bg-[var(--ok)] px-3 text-xs font-semibold text-white hover:opacity-90"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>Open Saved PDF</span>
                </button>
              )}
              {selectedNode.refObj && !selectedNode.hasLocalPDF && onFetchSingleRef && (
                <button
                  type="button"
                  onClick={() => onFetchSingleRef(selectedNode.refObj!)}
                  className="inline-flex h-8 items-center justify-center gap-1.5 rounded bg-[var(--accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Fetch Public PDF &amp; Save</span>
                </button>
              )}
              {selectedNode.refObj && !selectedNode.pubId && onImportSingleRef && (
                <button
                  type="button"
                  onClick={() => onImportSingleRef(selectedNode.refObj!)}
                  className="inline-flex h-7 items-center justify-center gap-1.5 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--accent)]"
                >
                  <Plus className="h-3 w-3" />
                  <span>Add Metadata to Library</span>
                </button>
              )}
              {selectedNode.openAlexNode && !selectedNode.pubId && onImportOpenAlexNode && (
                <button
                  type="button"
                  onClick={() => onImportOpenAlexNode(selectedNode.openAlexNode!)}
                  className="inline-flex h-7 items-center justify-center gap-1.5 rounded bg-[var(--accent)] px-2.5 text-[11px] font-semibold text-white hover:bg-[var(--accent-hover)]"
                >
                  <Plus className="h-3 w-3" />
                  <span>Import into Library</span>
                </button>
              )}
              {selectedNode.page && onJumpToPdfPage && (
                <button
                  type="button"
                  onClick={() => {
                    onClose?.();
                    onJumpToPdfPage(selectedNode.page!);
                  }}
                  className="inline-flex h-7 items-center justify-center gap-1.5 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--accent)]"
                >
                  <span>Jump to Citation (p.{selectedNode.page})</span>
                </button>
              )}
              {(selectedNode.doi || selectedNode.arxiv) && (
                <a
                  href={
                    selectedNode.doi
                      ? `https://doi.org/${encodeURIComponent(selectedNode.doi)}`
                      : `https://arxiv.org/abs/${encodeURIComponent(selectedNode.arxiv!)}`
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-7 items-center justify-center gap-1.5 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 text-[11px] font-medium text-[var(--accent)] no-underline hover:border-[var(--accent)]"
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>{selectedNode.doi ? `DOI: ${selectedNode.doi.slice(0, 26)}` : `arXiv:${selectedNode.arxiv}`}</span>
                </a>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
