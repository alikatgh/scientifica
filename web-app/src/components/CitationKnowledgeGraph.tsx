// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Interactive Obsidian-style Force-Directed Citation & Knowledge Graph.
// Powered by HTML5 HiDPI Canvas + velocity-Verlet physics (zero external graph deps).
// Supports both Single-PDF Reference Graph ("Get All Mentioned Articles") and Library-Wide Knowledge Graph.

import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  ExternalLink,
  FileText,
  GitBranch,
  Globe,
  Loader2,
  Maximize2,
  Network,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

const ArticleBrowserModal = lazy(() =>
  import("./ArticleBrowserModal").then(m => ({ default: m.ArticleBrowserModal }))
);
import type { CitationGraphNode, FulltextIndexedPaper, Publication } from "../engines/types";
import {
  cleanPdfCitationText,
  matchReferenceToPublication,
  normalizeMatchTitle,
  type ParsedPdfReference,
} from "./pdf/pdfReferenceResolver";
import { fetchCitationLineage } from "../services/network";
import { downloadTextFile } from "../services/storage";

export type KnowledgeNodeKind = "focal" | "pdf_ready" | "cited_ref" | "cited_by" | "library" | "tag";
export type KnowledgeNodeOrigin = "focal" | "cited_in_pdf" | "cited_by" | "library" | "tag";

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
  origin: KnowledgeNodeOrigin;
  page?: number;
  refIndex?: number;
  refId?: string;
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
  fulltextIndex?: FulltextIndexedPaper[];
  onTraceAllRefs?: () => void;
  onImportAllRefs?: () => void;
  onFetchSingleRef?: (ref: ParsedPdfReference) => void;
  onImportSingleRef?: (ref: ParsedPdfReference) => void;
  onImportOpenAlexNode?: (node: CitationGraphNode) => void;
  onOpenPublicationPDF?: (pubId: string) => void;
  onAttachPdfForNode?: (node: KnowledgeGraphNode, file: File) => Promise<void>;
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
    const cleanedAuthor = cleanPdfCitationText(author).replace(/\bet\s+al\.?/gi, "").trim();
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
  const clean = cleanPdfCitationText(title);
  const clipped = clean.length > 26 ? `${clean.slice(0, 24)}…` : clean;
  return `${prefix}${clipped}`;
}

export function filterGraphNodesAndEdges(
  rawNodes: KnowledgeGraphNode[],
  rawEdges: KnowledgeGraphEdge[],
  filterKind: "all" | "cited_ref" | "pdf_ready" | "cited_by" | "library",
  search: string
): { visibleNodes: KnowledgeGraphNode[]; visibleEdges: KnowledgeGraphEdge[]; matchedIds: Set<string> } {
  const q = search.trim().toLowerCase();
  const keep = new Set<string>();
  const matched = new Set<string>();
  for (const n of rawNodes) {
    const matchesFilter =
      filterKind === "all" ||
      n.kind === "focal" ||
      (filterKind === "pdf_ready" && Boolean(n.hasLocalPDF)) ||
      (filterKind === "cited_ref" && n.origin === "cited_in_pdf") ||
      (filterKind === "cited_by" && n.origin === "cited_by") ||
      (filterKind === "library" && (n.origin === "library" || n.kind === "library" || n.kind === "pdf_ready"));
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
  const visibleNodes = rawNodes.filter(n => keep.has(n.id));
  const visibleEdges = rawEdges.filter(e => keep.has(e.source) && keep.has(e.target));
  return { visibleNodes, visibleEdges, matchedIds: matched };
}

function fulltextMentionsPublication(corpusLower: string, target: Publication): boolean {
  if (!corpusLower) return false;
  const doi = target.doi?.trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "");
  if (doi && doi.length >= 8 && corpusLower.includes(doi)) return true;
  const arxiv = target.arxivID?.trim().toLowerCase().replace(/^arXiv:\s*/i, "").replace(/v\d+$/i, "");
  if (arxiv && arxiv.length >= 7 && corpusLower.includes(arxiv)) return true;
  const titleNorm = normalizeMatchTitle(target.title);
  if (titleNorm.length >= 22 && corpusLower.includes(titleNorm)) return true;
  return false;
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
  fulltextIndex = [],
  onTraceAllRefs,
  onImportAllRefs,
  onFetchSingleRef,
  onImportSingleRef,
  onImportOpenAlexNode,
  onOpenPublicationPDF,
  onAttachPdfForNode,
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
  const [repulsion, setRepulsion] = useState(4200);
  const [linkDist, setLinkDist] = useState(175);
  const [displayOpen, setDisplayOpen] = useState(false);

  const [forwardCitations, setForwardCitations] = useState<CitationGraphNode[]>([]);
  const [openAlexRefs, setOpenAlexRefs] = useState<CitationGraphNode[]>([]);
  const [loadingForward, setLoadingForward] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [browserNode, setBrowserNode] = useState<KnowledgeGraphNode | null>(null);
  const hoveredIdRef = useRef<string | null>(null);
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);
  const recentlyReadyRef = useRef<Map<string, number>>(new Map());
  const prevReadyIdsRef = useRef<Set<string>>(new Set());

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

  // Precompute normalized fulltext corpora for all indexed downloaded PDFs (enables instant offline cross-citation discovery!)
  const indexedCorpusByPubId = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of fulltextIndex) {
      if (!entry.pages || entry.pages.length === 0) continue;
      // Focus on the full text (especially references at end of PDF); keep normalized lowercase for O(1) substring checks
      const joined = entry.pages.map(pg => pg.text).join(" ");
      map.set(entry.pubID, normalizeMatchTitle(joined) + " " + joined.toLowerCase());
    }
    return map;
  }, [fulltextIndex]);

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
        arxiv: focalPublication.arxivID,
        kind: "focal",
        origin: "focal",
        pubId: focalPublication.id,
        hasLocalPDF: focalPublication.hasLocalPDF,
        degree: 0,
      });

      // 1) All extracted PDF references — fuzzy-matched against ALL library publications (DOI, arXiv, normalized/token title, author+year)
      for (const r of parsedRefs) {
        const trace = refTraceStatus[r.id];
        const matchedPub = matchReferenceToPublication(r, allPublications, trace?.pubId);
        const hasPdf = Boolean(matchedPub?.hasLocalPDF || trace?.state === "ready");
        const nid = matchedPub ? `pub:${matchedPub.id}` : `ref:${r.id}`;
        const existingNode = nodeMap.get(nid);
        if (!existingNode) {
          nodeMap.set(nid, {
            id: nid,
            label: shortNodeLabel(
              matchedPub?.title || r.titleGuess,
              matchedPub?.authors || r.authorsGuess || r.firstAuthorSurname,
              matchedPub?.year ?? r.year,
              r.index
            ),
            title: matchedPub?.title || r.titleGuess,
            authors: matchedPub?.authors || r.authorsGuess || r.firstAuthorSurname || "Extracted from PDF",
            year: matchedPub?.year ?? r.year,
            venue: matchedPub?.venue,
            doi: matchedPub?.doi || r.doi,
            arxiv: matchedPub?.arxivID || r.arxiv,
            kind: hasPdf ? "pdf_ready" : "cited_ref",
            origin: "cited_in_pdf",
            page: r.page,
            refIndex: r.index,
            refId: r.id,
            pubId: matchedPub?.id ?? trace?.pubId,
            hasLocalPDF: hasPdf,
            refObj: r,
            degree: 0,
          });
        } else if (hasPdf && !existingNode.hasLocalPDF) {
          existingNode.hasLocalPDF = true;
          existingNode.kind = "pdf_ready";
        }
        addEdge(focalId, nid, "cites");
      }

      // 2) OpenAlex extra references (if PDF had no parsed text refs or user fetched OpenAlex lineage)
      for (const oref of openAlexRefs) {
        const matchedPub = allPublications.find(
          p =>
            (oref.doi && p.doi?.toLowerCase() === oref.doi.toLowerCase()) ||
            normalizeMatchTitle(p.title) === normalizeMatchTitle(oref.title)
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
            origin: "cited_in_pdf",
            pubId: matchedPub?.id,
            hasLocalPDF: matchedPub?.hasLocalPDF,
            openAlexNode: oref,
            degree: 0,
          });
        }
        addEdge(focalId, nid, "cites");
      }

      // 3) Forward citations ("Cited By" from OpenAlex)
      for (const fc of forwardCitations) {
        const matchedPub = allPublications.find(
          p =>
            (fc.doi && p.doi?.toLowerCase() === fc.doi.toLowerCase()) ||
            normalizeMatchTitle(p.title) === normalizeMatchTitle(fc.title)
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
            origin: "cited_by",
            pubId: matchedPub?.id,
            hasLocalPDF: matchedPub?.hasLocalPDF,
            openAlexNode: fc,
            degree: 0,
          });
        }
        addEdge(nid, focalId, "cited_by");
      }

      // 4) Automatically pull in ALL already-downloaded library articles that cite OR are linked to this focal paper!
      const focalCitekeyLower = focalPublication.citekey?.toLowerCase();
      for (const pub of allPublications) {
        if (pub.id === focalPublication.id) continue;
        const pid = `pub:${pub.id}`;
        const citedByFocalTag = Boolean(
          focalCitekeyLower && pub.tags.some(t => t.toLowerCase() === `cited-by:${focalCitekeyLower}`)
        );
        const focalCitedByPubTag = Boolean(
          pub.citekey && focalPublication.tags.some(t => t.toLowerCase() === `cited-by:${pub.citekey.toLowerCase()}`)
        );
        const relatedToFocal =
          (pub.relatedIDs ?? []).includes(focalPublication.id) ||
          (focalPublication.relatedIDs ?? []).includes(pub.id);
        const corpus = indexedCorpusByPubId.get(pub.id);
        const fulltextCitesFocal = Boolean(corpus && fulltextMentionsPublication(corpus, focalPublication));

        if (citedByFocalTag || focalCitedByPubTag || relatedToFocal || fulltextCitesFocal) {
          if (!nodeMap.has(pid)) {
            nodeMap.set(pid, {
              id: pid,
              label: shortNodeLabel(pub.title, pub.authors, pub.year ?? undefined),
              title: pub.title,
              authors: pub.authors,
              year: pub.year ?? undefined,
              venue: pub.venue,
              doi: pub.doi,
              arxiv: pub.arxivID,
              kind: pub.hasLocalPDF ? "pdf_ready" : fulltextCitesFocal || focalCitedByPubTag ? "cited_by" : "cited_ref",
              origin: fulltextCitesFocal || focalCitedByPubTag ? "cited_by" : "cited_in_pdf",
              pubId: pub.id,
              hasLocalPDF: pub.hasLocalPDF,
              degree: 0,
            });
          }
          if (fulltextCitesFocal || focalCitedByPubTag) {
            addEdge(pid, focalId, "cited_by");
          } else {
            addEdge(focalId, pid, citedByFocalTag ? "cites" : "related");
          }
        }
      }

      // 5) Connect inter-library & fulltext cross-citation edges among ALL nodes in this graph!
      const pubsInGraph = allPublications.filter(p => nodeMap.has(`pub:${p.id}`));
      const byCitekey = new Map<string, Publication>();
      for (const p of pubsInGraph) {
        if (p.citekey) byCitekey.set(p.citekey.toLowerCase(), p);
      }
      for (const pub of pubsInGraph) {
        const pid = `pub:${pub.id}`;
        for (const rel of pub.relatedIDs ?? []) {
          if (nodeMap.has(`pub:${rel}`)) {
            addEdge(pid, `pub:${rel}`, "related");
          }
        }
        for (const t of pub.tags) {
          if (t.toLowerCase().startsWith("cited-by:")) {
            const parent = byCitekey.get(t.slice("cited-by:".length).trim().toLowerCase());
            if (parent) addEdge(`pub:${parent.id}`, pid, "cites");
          }
        }
        const corpus = indexedCorpusByPubId.get(pub.id);
        if (corpus) {
          for (const target of pubsInGraph) {
            if (target.id === pub.id) continue;
            if (fulltextMentionsPublication(corpus, target)) {
              addEdge(pid, `pub:${target.id}`, "cites");
            }
          }
        }
      }
    } else {
      // Full Library Obsidian Knowledge Graph (all library articles + downloaded PDFs + cross-citations!)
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
          arxiv: p.arxivID,
          kind: isFocal ? "focal" : p.hasLocalPDF ? "pdf_ready" : "library",
          origin: isFocal ? "focal" : "library",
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
        // Cross-citations from indexed downloaded PDF fulltext!
        const corpus = indexedCorpusByPubId.get(p.id);
        if (corpus) {
          for (const target of allPublications) {
            if (target.id === p.id) continue;
            if (fulltextMentionsPublication(corpus, target)) {
              addEdge(pid, `pub:${target.id}`, "cites");
            }
          }
        }
        // cited-by:<citekey> tags written when tracing PDFs!
        for (const t of p.tags) {
          if (t.toLowerCase().startsWith("cited-by:")) {
            const parentKey = t.slice("cited-by:".length).trim().toLowerCase();
            const parent = byCitekey.get(parentKey);
            if (parent) addEdge(`pub:${parent.id}`, pid, "cites");
          } else if (showTags && t.trim() && !t.startsWith("traced-") && t !== "citation-lineage" && t !== "extracted-ref") {
            const tid = `tag:${t.toLowerCase()}`;
            if (!nodeMap.has(tid)) {
              nodeMap.set(tid, {
                id: tid,
                label: `#${t}`,
                title: `Topic Tag: #${t}`,
                authors: "Shared library tag",
                kind: "tag",
                origin: "tag",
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
            if (!clean || clean.startsWith("cited-by:") || clean === "traced-reference" || clean === "citation-lineage" || clean === "extracted-ref") continue;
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
  }, [allPublications, focalPublication, forwardCitations, indexedCorpusByPubId, mode, openAlexRefs, parsedRefs, refTraceStatus, showTags]);

  // Filter nodes by chip & search (preserves downloaded green PDF Ready nodes inside Cited in PDF / Cited By!)
  const { visibleNodes, visibleEdges, matchedIds } = useMemo(
    () => filterGraphNodesAndEdges(rawNodes, rawEdges, filterKind, search),
    [filterKind, rawEdges, rawNodes, search]
  );

  // Track newly-downloaded PDFs so the canvas pulses them green live as downloads complete
  useEffect(() => {
    const now = performance.now();
    const nextReady = new Set<string>();
    for (const n of rawNodes) {
      if (n.kind !== "focal" && n.hasLocalPDF) {
        nextReady.add(n.id);
        if (!prevReadyIdsRef.current.has(n.id)) {
          recentlyReadyRef.current.set(n.id, now);
        }
      }
    }
    prevReadyIdsRef.current = nextReady;
  }, [rawNodes]);

  // Preserve positions across updates (including seamless ref:<id> -> pub:<pubId> upgrades!)
  useEffect(() => {
    const prevById = new Map(simNodesRef.current.map(n => [n.id, n]));
    const prevByRefId = new Map<string, SimNode>();
    for (const n of simNodesRef.current) {
      if (n.refId) prevByRefId.set(n.refId, n);
    }
    const count = Math.max(1, visibleNodes.length);
    const nextNodes: SimNode[] = visibleNodes.map((n, idx) => {
      const existing = prevById.get(n.id) ?? (n.refId ? prevByRefId.get(n.refId) : undefined);
      const baseRadius =
        n.kind === "focal"
          ? 14
          : n.kind === "tag"
            ? 6.5
            : Math.min(11.5, (n.hasLocalPDF ? 6.8 : 5.5) + Math.log2(Math.max(1, n.degree + 1)) * 1.8);
      if (existing) {
        return { ...existing, ...n, radius: baseRadius };
      }
      if (n.kind === "focal") {
        return { ...n, x: 0, y: 0, vx: 0, vy: 0, radius: baseRadius, pinned: mode === "pdf" };
      }
      const angle = (idx / count) * Math.PI * 2;
      const ring = n.origin === "cited_by" ? 260 : 170 + (idx % 3) * 58;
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
    alphaRef.current = Math.max(alphaRef.current, 0.55);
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

          // Draw nodes (circles + live pulse rings for freshly downloaded PDFs)
          const hasSearch = search.trim().length > 0;
          const nowMs = performance.now();
          for (const n of nodes) {
            const isFocused = focusId === n.id;
            const isNeighbor = !focusId || neighbors.has(n.id);
            const isSearchHit = hasSearch && matchedIds.has(n.id);
            const dimmed = (Boolean(focusId) && !isNeighbor) || (hasSearch && !isSearchHit && !isFocused);

            const fill = palette[n.kind];
            ctx.save();
            ctx.globalAlpha = dimmed ? 0.18 : 1;

            // Live green pulse ring when a PDF just finished downloading into IndexedDB!
            const readySince = recentlyReadyRef.current.get(n.id);
            if (readySince !== undefined) {
              const elapsed = nowMs - readySince;
              if (elapsed < 2400) {
                const t = elapsed / 2400;
                ctx.beginPath();
                ctx.arc(n.x, n.y, n.radius + 4 + t * 18, 0, Math.PI * 2);
                ctx.strokeStyle = palette.pdf_ready;
                ctx.lineWidth = Math.max(0.8, (2.4 * (1 - t)) / cam.zoom);
                ctx.globalAlpha = (1 - t) * 0.75;
                ctx.stroke();
                ctx.globalAlpha = dimmed ? 0.18 : 1;
              } else {
                recentlyReadyRef.current.delete(n.id);
              }
            }

            // Subtle outer glow halo for focal, PDF Ready, selected, or search-matched nodes
            if (n.kind === "focal" || n.kind === "pdf_ready" || isFocused || isSearchHit) {
              ctx.beginPath();
              ctx.arc(n.x, n.y, n.radius + (n.kind === "pdf_ready" ? 3.2 : 4.5), 0, Math.PI * 2);
              ctx.fillStyle = fill;
              ctx.globalAlpha = dimmed ? 0.08 : n.kind === "pdf_ready" ? 0.18 : 0.22;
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
            ctx.restore();
          }

          // 2D Bounding-Box Decluttered Labels (priority: focused/search > focal > PDF Ready green > high degree)
          const placedBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
          const labelOrder = [...nodes].sort((a, b) => {
            const rank = (n: SimNode) =>
              focusId === n.id
                ? 500
                : hasSearch && matchedIds.has(n.id)
                  ? 400
                  : n.kind === "focal"
                    ? 350
                    : n.hasLocalPDF
                      ? 250 + n.degree
                      : n.degree;
            return rank(b) - rank(a);
          });

          for (const n of labelOrder) {
            const isFocused = focusId === n.id;
            const isNeighbor = !focusId || neighbors.has(n.id);
            const isSearchHit = hasSearch && matchedIds.has(n.id);
            const dimmed = (Boolean(focusId) && !isNeighbor) || (hasSearch && !isSearchHit && !isFocused);
            const mustShow = isFocused || isSearchHit || n.kind === "focal";
            const shouldDrawLabel =
              mustShow ||
              (showLabels && (cam.zoom >= 0.65 || nodes.length <= 36 || (Boolean(focusId) && isNeighbor) || Boolean(n.hasLocalPDF)));
            if (!shouldDrawLabel) continue;

            const fontSize = Math.max(9.5, Math.min(12.5, 11 / Math.sqrt(cam.zoom)));
            ctx.font = `${n.kind === "focal" || isFocused || n.hasLocalPDF ? "600" : "500"} ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
            const textW = ctx.measureText(n.label).width;
            const padX = 4 / cam.zoom;
            const padY = 2 / cam.zoom;
            const boxH = fontSize + padY * 2;
            const cx = n.x;
            const topY = n.y + n.radius + 3.5;
            const box = {
              x1: cx - textW / 2 - padX,
              y1: topY - padY,
              x2: cx + textW / 2 + padX,
              y2: topY + boxH,
            };

            // Skip colliding lower-priority labels unless focused/focal/search-hit
            if (!mustShow) {
              const overlaps = placedBoxes.some(
                b => box.x1 < b.x2 && box.x2 > b.x1 && box.y1 < b.y2 && box.y2 > b.y1
              );
              if (overlaps) continue;
            }
            placedBoxes.push(box);

            ctx.save();
            ctx.globalAlpha = dimmed ? 0.25 : 1;
            // Subtle pill backdrop for crisp legibility over graph edges
            if (mustShow || n.hasLocalPDF) {
              ctx.fillStyle = isDark ? "rgba(22, 22, 22, 0.86)" : "rgba(250, 250, 250, 0.90)";
              ctx.fillRect(box.x1, box.y1, box.x2 - box.x1, box.y2 - box.y1);
            }
            ctx.textAlign = "center";
            ctx.textBaseline = "top";
            ctx.fillStyle = dimmed
              ? palette.labelMuted
              : n.hasLocalPDF && n.kind !== "focal"
                ? palette.pdf_ready
                : palette.label;
            ctx.fillText(n.label, cx, topY);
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
  const citedInPdfCount = useMemo(
    () => rawNodes.filter(n => n.origin === "cited_in_pdf").length,
    [rawNodes]
  );
  const citedByCount = useMemo(
    () => rawNodes.filter(n => n.origin === "cited_by").length,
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
              ["all", `All (${rawNodes.length})`],
              ...(mode === "pdf"
                ? [
                    ["cited_ref", `Cited in PDF (${citedInPdfCount})`],
                    ["cited_by", `Cited By (${citedByCount})`],
                  ]
                : [["library", `Library (${rawNodes.filter(n => n.origin === "library" || n.kind === "focal").length})`]]),
              ["pdf_ready", `PDF Ready (${pdfReadyCount})`],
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
              {(() => {
                if (selectedNode.hasLocalPDF || selectedNode.kind === "tag") return null;
                const traceEntry = selectedNode.refObj ? refTraceStatus[selectedNode.refObj.id] : undefined;
                const isChecking = traceEntry?.state === "checking";
                const alreadyFailed = traceEntry?.state === "needs_copy" || traceEntry?.state === "error";

                if (isChecking) {
                  return (
                    <button
                      type="button"
                      disabled
                      className="inline-flex h-8 items-center justify-center gap-1.5 rounded bg-[var(--accent)] px-3 text-xs font-semibold text-white opacity-70"
                    >
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Searching OA PDFs…</span>
                    </button>
                  );
                }

                if (alreadyFailed) {
                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => setBrowserNode(selectedNode)}
                        className="inline-flex h-8 items-center justify-center gap-1.5 rounded bg-[var(--accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
                      >
                        <Globe className="h-3.5 w-3.5" />
                        <span>Find in Built-in Browser</span>
                      </button>
                      {selectedNode.refObj && onFetchSingleRef && (
                        <button
                          type="button"
                          onClick={() => onFetchSingleRef(selectedNode.refObj!)}
                          className="inline-flex h-7 items-center justify-center gap-1.5 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[11px] font-medium text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--ink)]"
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>Retry Deep OA Search</span>
                        </button>
                      )}
                    </>
                  );
                }

                return (
                  <>
                    {selectedNode.refObj && onFetchSingleRef && (
                      <button
                        type="button"
                        onClick={() => onFetchSingleRef(selectedNode.refObj!)}
                        className="inline-flex h-8 items-center justify-center gap-1.5 rounded bg-[var(--accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Fetch Public PDF &amp; Save</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setBrowserNode(selectedNode)}
                      className="inline-flex h-7 items-center justify-center gap-1.5 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--accent)]"
                    >
                      <Globe className="h-3 w-3 text-[var(--accent)]" />
                      <span>Open in Built-in Browser</span>
                    </button>
                  </>
                );
              })()}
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

      {/* Built-in Article Browser Modal (launched when OA fetch misses or user explores any graph node) */}
      {browserNode && (
        <Suspense fallback={null}>
          <ArticleBrowserModal
            target={{
              title: browserNode.title,
              authors: browserNode.authors,
              year: browserNode.year,
              venue: browserNode.venue,
              doi: browserNode.doi,
              arxivID: browserNode.arxiv,
            }}
            onAttachPDF={async file => {
              if (onAttachPdfForNode) {
                await onAttachPdfForNode(browserNode, file);
              }
            }}
            onClose={() => setBrowserNode(null)}
            onToast={onToast}
          />
        </Suspense>
      )}
    </div>
  );
}
