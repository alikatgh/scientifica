// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// 1:1 macOS Scholarly Parity Panels: Citation Lineage Graph, Explicit-Ask BYOK Scientific AI,
// and 3-Tab Scholarly Tools Studio (Manuscript Scanner, Multi-Format Import/8-Style Cite/Live .bib Sync, Duplicate Merger).

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  FileSpreadsheet,
  FileText,
  GitBranch,
  GitMerge,
  HardDrive,
  History,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  MessageSquareText,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlink,
  Upload,
  Users,
  X,
} from "lucide-react";
import type {
  AIChatMessage,
  AIProviderConfig,
  AIProviderID,
  CitationGraphNode,
  CitationStyle,
  DuplicateGroup,
  ManuscriptCitationFinding,
  Publication,
} from "../engines/types";
import {
  CITATION_STYLES,
  detectDuplicateGroups,
  exportCSLJSON,
  exportEvidenceCSV,
  exportEvidenceLaTeX,
  exportEvidenceMarkdown,
  exportJournalClubBrief,
  exportRIS,
  formatCitation,
  formatCitationHTML,
  mergePublications,
  parseBibTeX,
  parseCSLJSON,
  parseRIS,
  scanManuscriptCitations,
} from "../engines/parityEngines";
import {
  CREDIT_ROLES,
  SUBMISSION_JOURNALS,
  auditDoubleBlind,
  formatCreditLaTeX,
  formatCreditProse,
  runManuscriptFlightCheck,
  type CreditAuthorEntry,
  type CreditDegree,
  type CreditRole,
} from "../engines/manuscriptEngine";
import {
  askBYOKScientificAI,
  type AIStagedContextItem,
  fetchCitationLineage,
  reverifyPublicationIntegrity,
} from "../services/network";
import {
  extractQuotedPaperTitles,
  fileToAIStagedContext,
  loadPersistedAIThreads,
  savePersistedAIThreads,
  type PersistedAIThread,
} from "../engines/legacyParity";
import { downloadTextFile } from "../services/storage";

// MARK: - Shared Helpers

function buildCitekeyFromNode(node: CitationGraphNode): string {
  const firstAuthor = node.authors.split(/[,;]/)[0]?.trim() ?? "paper";
  const lastToken = firstAuthor.split(/\s+/).pop() ?? "paper";
  const cleanAuthor = lastToken.toLowerCase().replace(/[^a-z0-9]/g, "") || "paper";
  const cleanWord =
    node.title
      .split(/\s+/)
      .find(w => w.replace(/[^a-z0-9]/gi, "").length >= 4)
      ?.toLowerCase()
      .replace(/[^a-z0-9]/g, "") ?? "";
  return `${cleanAuthor}${node.year ?? ""}${cleanWord}`;
}

function nodeToPublication(node: CitationGraphNode): Publication {
  return {
    id: crypto.randomUUID(),
    title: node.title,
    authors: node.authors,
    year: node.year,
    venue: node.venue,
    doi: node.doi,
    citekey: buildCitekeyFromNode(node),
    abstractText: "",
    tags: ["citation-lineage"],
    isFavorite: false,
    inReadingQueue: true,
    integrityStatus: "unchecked",
    integrityNote: "Imported from OpenAlex citation lineage.",
    evidence: {
      researchQuestion: "",
      method: "",
      datasetOrCohort: "",
      keyResult: "",
      limitations: "",
    },
    notes: node.openAccessPDF ? `Open Access PDF: ${node.openAccessPDF}` : "",
    createdAt: new Date().toISOString(),
  };
}

async function copyPlainText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
    return true;
  } catch {
    return false;
  }
}

async function copyRichHTML(html: string, plain: string): Promise<boolean> {
  try {
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      const item = new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([plain], { type: "text/plain" }),
      });
      await navigator.clipboard.write([item]);
      return true;
    }
  } catch {
    // Fallback to copying HTML source
  }
  return copyPlainText(html);
}

// ============================================================================
// MARK: - 1. CitationLineagePanel
// ============================================================================

export interface CitationLineagePanelProps {
  publication: Publication;
  onAddPublication: (pub: Publication) => void;
  onUpdatePublication: (pub: Publication) => void;
  onToast: (msg: string) => void;
}

interface PositionedNode {
  node: CitationGraphNode;
  x: number;
  y: number;
  r: number;
}

function computeGraphRadius(citedByCount?: number): number {
  const count = Math.max(10, citedByCount ?? 10);
  const scaled = 5 + Math.log10(count) * 2.2;
  return Math.min(13, Math.max(6, scaled));
}

function spreadColumnNodes(nodes: CitationGraphNode[], xBase: number, height: number): PositionedNode[] {
  const capped = nodes.slice(0, 10);
  if (capped.length === 0) return [];
  const topPad = 32;
  const bottomPad = 34;
  const usable = Math.max(60, height - topPad - bottomPad);
  const step = capped.length === 1 ? 0 : usable / (capped.length - 1);
  const startY = capped.length === 1 ? height * 0.5 : topPad;

  return capped.map((node, i) => {
    const jitter = capped.length > 5 ? (i % 2 === 0 ? -16 : 16) : 0;
    return {
      node,
      x: xBase + jitter,
      y: startY + i * step,
      r: computeGraphRadius(node.citedByCount),
    };
  });
}

export function CitationLineagePanel({
  publication,
  onAddPublication,
  onUpdatePublication,
  onToast,
}: CitationLineagePanelProps) {
  const [references, setReferences] = useState<CitationGraphNode[]>([]);
  const [citedBy, setCitedBy] = useState<CitationGraphNode[]>([]);
  const [focalOAPDF, setFocalOAPDF] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedNodeID, setSelectedNodeID] = useState<string | null>(null);
  const [listFilter, setListFilter] = useState<"references" | "citedBy">("references");
  const [addedNodeIDs, setAddedNodeIDs] = useState<Record<string, boolean>>({});
  const [upgradeOffer, setUpgradeOffer] = useState<{ publishedDOI: string; note: string } | null>(null);
  const pubIdRef = useRef(publication.id);
  pubIdRef.current = publication.id;
  const verifySeqRef = useRef(0);

  const loadLineage = useCallback(
    async (pub: Publication, signal?: { cancelled: boolean }) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchCitationLineage(pub);
        if (signal?.cancelled) return;
        setReferences(res.references);
        setCitedBy(res.citedBy);
        setFocalOAPDF(res.openAccessPDF);
        setSelectedNodeID(null);
        if (res.references.length === 0 && res.citedBy.length > 0) {
          setListFilter("citedBy");
        }
      } catch (err) {
        if (signal?.cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load OpenAlex citation lineage.");
      } finally {
        if (!signal?.cancelled) setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    const signal = { cancelled: false };
    setUpgradeOffer(null);
    loadLineage(publication, signal);
    return () => {
      signal.cancelled = true;
    };
  }, [publication.id, publication.doi, publication.arxivID, loadLineage]);

  const handleVerifyIntegrity = async () => {
    const targetPub = publication;
    const reqId = ++verifySeqRef.current;
    setVerifying(true);
    try {
      const res = await reverifyPublicationIntegrity(targetPub);
      if (reqId !== verifySeqRef.current || pubIdRef.current !== targetPub.id) return;
      if (res.openAccessPDF) {
        setFocalOAPDF(res.openAccessPDF);
      }
      if (res.publishedDOI && res.publishedDOI !== targetPub.doi) {
        setUpgradeOffer({ publishedDOI: res.publishedDOI, note: res.note });
      } else {
        setUpgradeOffer(null);
      }
      onUpdatePublication({
        ...targetPub,
        integrityStatus: res.status,
        integrityNote: res.note,
      });
      onToast(
        res.status === "retracted"
          ? `Retraction alert: ${res.note}`
          : res.status === "preprintHasPublished"
            ? `Published version found: ${res.note}`
            : `Integrity verified: ${res.note}`
      );
    } catch (err) {
      if (reqId !== verifySeqRef.current || pubIdRef.current !== targetPub.id) return;
      onToast(`Integrity check failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (reqId === verifySeqRef.current) setVerifying(false);
    }
  };

  const handleAddNode = (node: CitationGraphNode) => {
    if (addedNodeIDs[node.id]) return;
    onAddPublication(nodeToPublication(node));
    setAddedNodeIDs(prev => ({ ...prev, [node.id]: true }));
    onToast(`Added "${node.title.slice(0, 64)}" to library.`);
  };

  const svgWidth = 640;
  const svgHeight = 276;
  const centerX = svgWidth * 0.5;
  const centerY = svgHeight * 0.5;

  const refPositions = useMemo(
    () => spreadColumnNodes(references, 92, svgHeight),
    [references]
  );
  const citedByPositions = useMemo(
    () => spreadColumnNodes(citedBy, svgWidth - 92, svgHeight),
    [citedBy]
  );

  const selectedNode = useMemo(() => {
    if (!selectedNodeID) return null;
    return (
      references.find(n => n.id === selectedNodeID) ??
      citedBy.find(n => n.id === selectedNodeID) ??
      null
    );
  }, [selectedNodeID, references, citedBy]);

  const activeList = listFilter === "references" ? references : citedBy;

  return (
    <div className="space-y-4">
      {/* Header & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <GitBranch className="h-4 w-4 text-[var(--accent)]" />
          <h3 className="text-xs font-semibold text-[var(--ink)]">Citation Lineage &amp; Integrity</h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {focalOAPDF && (
            <a
              href={focalOAPDF}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--ok)]/30 bg-[var(--ok-subtle)] px-2.5 text-xs font-medium text-[var(--ok)] transition-colors hover:opacity-90"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Legal OA PDF</span>
            </a>
          )}
          <button
            type="button"
            disabled={verifying}
            onClick={handleVerifyIntegrity}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)] disabled:opacity-50"
          >
            {verifying ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
            )}
            <span>{verifying ? "Verifying…" : "Verify Integrity"}</span>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => loadLineage(publication)}
            title="Refresh OpenAlex lineage"
            aria-label="Refresh OpenAlex lineage"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--ink)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Integrity Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <IntegrityBadge status={publication.integrityStatus} />
          <span className="truncate text-[11.5px] text-[var(--muted)]">
            {publication.integrityNote || "Checked against Crossref and OpenAlex registries."}
          </span>
        </div>
        {upgradeOffer && (
          <button
            type="button"
            onClick={() => {
              onUpdatePublication({
                ...publication,
                doi: upgradeOffer.publishedDOI,
                integrityStatus: "verified",
                integrityNote: `Upgraded to peer-reviewed DOI ${upgradeOffer.publishedDOI}.`,
              });
              setUpgradeOffer(null);
              onToast(`Updated DOI to ${upgradeOffer.publishedDOI}.`);
            }}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-[var(--accent)] px-2.5 text-[11px] font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
          >
            <span>Apply Published DOI</span>
          </button>
        )}
      </div>

      {/* Interactive SVG Citation Lineage Graph */}
      <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
        <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2 text-[11px] font-semibold">
          <span className="font-mono tabular-nums text-[var(--muted)]">
            References ({references.length})
          </span>
          <span className="text-[var(--accent)]">Focal Paper</span>
          <span className="font-mono tabular-nums text-[var(--muted)]">
            Cited By ({citedBy.length})
          </span>
        </div>

        {loading ? (
          <div className="flex h-[240px] flex-col items-center justify-center gap-2 text-xs text-[var(--muted)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
            <span>Querying OpenAlex citation graph…</span>
          </div>
        ) : error ? (
          <div className="flex h-[200px] flex-col items-center justify-center gap-2 p-4 text-center text-xs text-[var(--danger)]">
            <AlertTriangle className="h-4 w-4" />
            <span>{error}</span>
          </div>
        ) : references.length === 0 && citedBy.length === 0 ? (
          <div className="flex h-[180px] flex-col items-center justify-center gap-1.5 p-4 text-center text-xs text-[var(--muted)]">
            <p className="font-medium text-[var(--ink)]">No citation edges indexed yet</p>
            <p className="max-w-xs text-[11.5px]">
              Add a DOI or arXiv identifier to this publication and refresh to map backward references and forward citations.
            </p>
          </div>
        ) : (
          <div className="relative bg-[var(--bg)] p-2">
            <svg
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              className="h-auto w-full select-none"
              role="img"
              aria-label={`Citation lineage graph for ${publication.title}`}
            >
              {/* Subtle column guidelines */}
              <line
                x1={centerX}
                y1={14}
                x2={centerX}
                y2={svgHeight - 14}
                stroke="var(--border)"
                strokeDasharray="3 4"
                strokeWidth="1"
              />

              {/* Connectors: References -> Focal */}
              {refPositions.map(item => {
                const isSelected = selectedNodeID === item.node.id;
                const midX = (item.x + centerX) * 0.5;
                return (
                  <path
                    key={`edge-ref-${item.node.id}`}
                    d={`M ${item.x} ${item.y} C ${midX} ${item.y}, ${midX} ${centerY}, ${centerX} ${centerY}`}
                    fill="none"
                    stroke={isSelected ? "var(--accent)" : "var(--muted)"}
                    strokeOpacity={isSelected ? 0.9 : 0.3}
                    strokeWidth={isSelected ? 2 : 1.2}
                  />
                );
              })}

              {/* Connectors: Focal -> Cited-By */}
              {citedByPositions.map(item => {
                const isSelected = selectedNodeID === item.node.id;
                const midX = (centerX + item.x) * 0.5;
                return (
                  <path
                    key={`edge-cit-${item.node.id}`}
                    d={`M ${centerX} ${centerY} C ${midX} ${centerY}, ${midX} ${item.y}, ${item.x} ${item.y}`}
                    fill="none"
                    stroke="var(--accent)"
                    strokeOpacity={isSelected ? 0.95 : 0.38}
                    strokeWidth={isSelected ? 2 : 1.2}
                  />
                );
              })}

              {/* Reference Nodes (Left Column) */}
              {refPositions.map(item => {
                const isSelected = selectedNodeID === item.node.id;
                const fill = item.node.openAccessPDF ? "var(--ok)" : "var(--muted)";
                return (
                  <g
                    key={`node-ref-${item.node.id}`}
                    transform={`translate(${item.x}, ${item.y})`}
                    className="cursor-pointer"
                    onClick={() => setSelectedNodeID(item.node.id)}
                  >
                    <title>{`${item.node.title} (${item.node.year ?? "n.d."})`}</title>
                    <circle
                      r={item.r + (isSelected ? 2 : 0)}
                      fill={fill}
                      fillOpacity={isSelected ? 1 : 0.85}
                      stroke={isSelected ? "var(--ink)" : "var(--surface)"}
                      strokeWidth={isSelected ? 2 : 1.5}
                    />
                    {item.node.year && (
                      <text
                        x={-item.r - 6}
                        y={3.5}
                        textAnchor="end"
                        fill="var(--muted)"
                        fontSize="10"
                        fontFamily="JetBrains Mono, ui-monospace, monospace"
                      >
                        {item.node.year}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Cited-By Nodes (Right Column) */}
              {citedByPositions.map(item => {
                const isSelected = selectedNodeID === item.node.id;
                const fill = item.node.openAccessPDF ? "var(--ok)" : "var(--accent)";
                return (
                  <g
                    key={`node-cit-${item.node.id}`}
                    transform={`translate(${item.x}, ${item.y})`}
                    className="cursor-pointer"
                    onClick={() => setSelectedNodeID(item.node.id)}
                  >
                    <title>{`${item.node.title} (${item.node.year ?? "n.d."})`}</title>
                    <circle
                      r={item.r + (isSelected ? 2 : 0)}
                      fill={fill}
                      fillOpacity={isSelected ? 1 : 0.85}
                      stroke={isSelected ? "var(--ink)" : "var(--surface)"}
                      strokeWidth={isSelected ? 2 : 1.5}
                    />
                    {item.node.year && (
                      <text
                        x={item.r + 6}
                        y={3.5}
                        textAnchor="start"
                        fill="var(--muted)"
                        fontSize="10"
                        fontFamily="JetBrains Mono, ui-monospace, monospace"
                      >
                        {item.node.year}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Focal Paper Node (Center) */}
              <g
                transform={`translate(${centerX}, ${centerY})`}
                className="cursor-pointer"
                onClick={() => setSelectedNodeID(null)}
              >
                <title>{publication.title}</title>
                <circle
                  r={22}
                  fill="var(--accent-subtle)"
                  stroke="var(--accent)"
                  strokeWidth="1.5"
                />
                <circle
                  r={14}
                  fill="var(--accent)"
                  stroke="var(--surface)"
                  strokeWidth="2"
                />
                <text
                  y={36}
                  textAnchor="middle"
                  fill="var(--ink)"
                  fontSize="10.5"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, ui-monospace, monospace"
                >
                  {publication.year ?? "Focal"}
                </text>
              </g>
            </svg>
          </div>
        )}

        {/* Graph Legend & Selected Node Inspector */}
        <div className="border-t border-[var(--border)] bg-[var(--surface)] p-3 space-y-2.5">
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[var(--accent)]" />
              <span>Focal / Forward Citation</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[var(--ok)]" />
              <span>Open Access PDF</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[var(--muted)]" />
              <span>Reference Metadata</span>
            </span>
          </div>

          {selectedNode ? (
            <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="inline-block rounded bg-[var(--accent-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-[var(--accent)]">
                    {selectedNode.relation === "reference" ? "Reference" : "Cited By"}
                  </span>
                  <p className="mt-1 text-xs font-semibold leading-snug text-[var(--ink)]">
                    {selectedNode.title}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-[var(--muted)]">
                    {selectedNode.authors}
                  </p>
                </div>
                {selectedNode.year && (
                  <span className="shrink-0 rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-[var(--muted)]">
                    {selectedNode.year}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--muted)]">
                  {selectedNode.venue && (
                    <span className="max-w-[180px] truncate rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5">
                      {selectedNode.venue}
                    </span>
                  )}
                  {typeof selectedNode.citedByCount === "number" && (
                    <span className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 font-mono tabular-nums">
                      {selectedNode.citedByCount.toLocaleString()} citations
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {selectedNode.openAccessPDF && (
                    <a
                      href={selectedNode.openAccessPDF}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--ok)]/30 bg-[var(--ok-subtle)] px-2 text-[11px] font-medium text-[var(--ok)] hover:opacity-90"
                    >
                      <ExternalLink className="h-3 w-3" />
                      <span>OA PDF</span>
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={Boolean(addedNodeIDs[selectedNode.id])}
                    onClick={() => handleAddNode(selectedNode)}
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-[var(--accent)] px-2.5 text-[11px] font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-60"
                  >
                    {addedNodeIDs[selectedNode.id] ? (
                      <>
                        <Check className="h-3 w-3" />
                        <span>Added</span>
                      </>
                    ) : (
                      <>
                        <Plus className="h-3 w-3" />
                        <span>Add to Library</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-[11px] text-[var(--muted)]">
              Select any node in the graph above to inspect details, open its legal OA PDF, or add it to your local library.
            </p>
          )}
        </div>
      </div>

      {/* Structured Lineage List */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)]">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
          <div className="flex h-8 items-center rounded-md border border-[var(--border)] bg-[var(--surface-alt)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setListFilter("references")}
              className={`h-7 rounded px-2.5 font-medium tabular-nums transition-colors ${
                listFilter === "references"
                  ? "bg-[var(--surface)] text-[var(--ink)] shadow-xs"
                  : "text-[var(--muted)] hover:text-[var(--ink)]"
              }`}
            >
              References ({references.length})
            </button>
            <button
              type="button"
              onClick={() => setListFilter("citedBy")}
              className={`h-7 rounded px-2.5 font-medium tabular-nums transition-colors ${
                listFilter === "citedBy"
                  ? "bg-[var(--surface)] text-[var(--ink)] shadow-xs"
                  : "text-[var(--muted)] hover:text-[var(--ink)]"
              }`}
            >
              Cited By ({citedBy.length})
            </button>
          </div>
          <span className="font-mono text-[10.5px] text-[var(--muted)]">OpenAlex Graph</span>
        </div>

        {activeList.length === 0 ? (
          <div className="p-5 text-center text-xs text-[var(--muted)]">
            {loading
              ? "Loading citation records…"
              : listFilter === "references"
                ? "No backward references available for this work."
                : "No forward citing works indexed for this work."}
          </div>
        ) : (
          <div className="max-h-[340px] divide-y divide-[var(--border)]/80 overflow-y-auto">
            {activeList.map(node => {
              const isAdded = Boolean(addedNodeIDs[node.id]);
              const isSelected = selectedNodeID === node.id;
              return (
                <div
                  key={node.id}
                  onClick={() => setSelectedNodeID(node.id)}
                  className={`cursor-pointer p-3 transition-colors ${
                    isSelected ? "bg-[var(--accent-subtle)]" : "hover:bg-[var(--surface-alt)]/60"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-medium leading-snug text-[var(--ink)]">{node.title}</p>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--muted)]">
                      {node.year ?? "n.d."}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-[var(--muted)]">{node.authors}</p>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                      {node.venue && (
                        <span className="max-w-[160px] truncate rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 text-[var(--muted)]">
                          {node.venue}
                        </span>
                      )}
                      {typeof node.citedByCount === "number" && (
                        <span className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 font-mono tabular-nums text-[var(--muted)]">
                          {node.citedByCount.toLocaleString()} cit.
                        </span>
                      )}
                      {node.doi && (
                        <a
                          href={`https://doi.org/${node.doi}`}
                          target="_blank"
                          rel="noreferrer"
                          onClick={e => e.stopPropagation()}
                          className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 font-mono text-[var(--accent)] hover:underline"
                        >
                          <span>DOI</span>
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
                      {node.openAccessPDF && (
                        <a
                          href={node.openAccessPDF}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--ok)]/30 bg-[var(--ok-subtle)] px-2 text-[11px] font-medium text-[var(--ok)] transition-opacity hover:opacity-90"
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span>OA PDF</span>
                        </a>
                      )}
                      <button
                        type="button"
                        disabled={isAdded}
                        onClick={() => handleAddNode(node)}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 text-[11px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-60"
                      >
                        {isAdded ? (
                          <>
                            <Check className="h-3 w-3 text-[var(--ok)]" />
                            <span>Added</span>
                          </>
                        ) : (
                          <>
                            <Plus className="h-3 w-3" />
                            <span>Add to Library</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function IntegrityBadge({ status }: { status: Publication["integrityStatus"] }) {
  if (status === "retracted") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--danger-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--danger)]">
        <ShieldAlert className="h-3 w-3" />
        <span>Retracted</span>
      </span>
    );
  }
  if (status === "concern") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--warn-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--warn)]">
        <AlertTriangle className="h-3 w-3" />
        <span>Expression of Concern</span>
      </span>
    );
  }
  if (status === "preprintHasPublished") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--accent-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
        <BookOpen className="h-3 w-3" />
        <span>Published Version</span>
      </span>
    );
  }
  if (status === "verified") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--ok-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ok)]">
        <CheckCircle2 className="h-3 w-3" />
        <span>Verified</span>
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted)]">
      <span>Unchecked</span>
    </span>
  );
}

// ============================================================================
// MARK: - 2. BYOKScientificAIPanel
// ============================================================================

export interface BYOKScientificAIPanelProps {
  publication: Publication;
  allPublications?: Publication[];
  pageTexts: Array<{ page: number; text: string }>;
  incomingContext?: AIStagedContextItem | null;
  onConsumeIncomingContext?: () => void;
  onFindPapersForQuery?: (query: string) => void;
  onJumpToPage: (page: number) => void;
  onToast: (msg: string) => void;
}

interface ProviderPreset {
  id: AIProviderID;
  label: string;
  defaultModel: string;
  defaultBaseURL: string;
  requiresKey: boolean;
}

const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "openai",
    label: "OpenAI",
    defaultModel: "gpt-4.1",
    defaultBaseURL: "https://api.openai.com/v1",
    requiresKey: true,
  },
  {
    id: "anthropic",
    label: "Anthropic",
    defaultModel: "claude-sonnet-4-5-20250929",
    defaultBaseURL: "https://api.anthropic.com/v1",
    requiresKey: true,
  },
  {
    id: "gemini",
    label: "Google Gemini",
    defaultModel: "gemini-2.5-pro",
    defaultBaseURL: "https://generativelanguage.googleapis.com/v1beta",
    requiresKey: true,
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    defaultModel: "deepseek-reasoner",
    defaultBaseURL: "https://api.deepseek.com/v1",
    requiresKey: true,
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    defaultModel: "anthropic/claude-sonnet-4.5",
    defaultBaseURL: "https://openrouter.ai/api/v1",
    requiresKey: true,
  },
  {
    id: "custom",
    label: "Custom Endpoint",
    defaultModel: "qwen2.5:14b",
    defaultBaseURL: "http://localhost:11434/v1",
    requiresKey: false,
  },
];

const SESSION_KEY_PREFIX = "scientifica_byok_session_key_";
const SESSION_PROVIDER_KEY = "scientifica_byok_session_provider";

function readSessionKey(provider: AIProviderID): string {
  try {
    return sessionStorage.getItem(`${SESSION_KEY_PREFIX}${provider}`) ?? "";
  } catch {
    return "";
  }
}

function writeSessionKey(provider: AIProviderID, value: string): void {
  try {
    if (value) {
      sessionStorage.setItem(`${SESSION_KEY_PREFIX}${provider}`, value);
    } else {
      sessionStorage.removeItem(`${SESSION_KEY_PREFIX}${provider}`);
    }
  } catch {
    // Private browsing or blocked storage
  }
}

function extractCitedPages(text: string): number[] {
  const found = new Set<number>();
  const bracketRegex = /\[(?:p{1,2}\.?\s*\d+(?:\s*[,;]\s*(?:p{1,2}\.?\s*)?\d+)*)\]/gi;
  let m: RegExpExecArray | null;
  while ((m = bracketRegex.exec(text)) !== null) {
    const nums = m[0].match(/\d+/g) ?? [];
    for (const raw of nums) {
      const n = Number(raw);
      if (Number.isInteger(n) && n > 0) found.add(n);
    }
  }
  return Array.from(found).sort((a, b) => a - b);
}

function renderInlineRich(
  text: string,
  onJumpToPage: (page: number) => void,
  onFindPapers?: (query: string) => void
): ReactNode {
  // Tokenize inline page pills `[p. N]`, bold `**x**`, inline code `` `x` ``, inline math `$x$`, and quoted paper titles `"..."`
  const tokenRegex =
    /(\[(?:p{1,2}\.?\s*\d+(?:\s*[,;]\s*(?:p{1,2}\.?\s*)?\d+)*)\]|\*\*[^*\n]+\*\*|`[^`\n]+`|\$[^$\n]{1,120}\$|[“"][^”"\n]{14,160}[”"])/gi;
  const parts = text.split(tokenRegex);

  return parts.map((segment, idx) => {
    if (!segment) return null;
    if (/^\[(?:p{1,2}\.?\s*\d+(?:\s*[,;]\s*(?:p{1,2}\.?\s*)?\d+)*)\]$/i.test(segment)) {
      const pageNumbers = (segment.match(/\d+/g) ?? [])
        .map(Number)
        .filter(n => Number.isInteger(n) && n > 0);
      if (pageNumbers.length === 0) return <Fragment key={idx}>{segment}</Fragment>;
      return (
        <span key={idx} className="inline-flex flex-wrap items-center gap-1 align-baseline">
          {pageNumbers.map((page, pIdx) => (
            <button
              key={`${idx}-${page}-${pIdx}`}
              type="button"
              onClick={() => onJumpToPage(page)}
              title={`Jump to PDF page ${page}`}
              className="mx-0.5 inline-flex h-5 items-center rounded-full border border-[var(--accent)]/35 bg-[var(--accent-subtle)] px-2 font-mono text-[10.5px] font-semibold tabular-nums text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white"
            >
              p. {page}
            </button>
          ))}
        </span>
      );
    }
    if (segment.startsWith("**") && segment.endsWith("**") && segment.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[var(--ink)]">
          {segment.slice(2, -2)}
        </strong>
      );
    }
    if (segment.startsWith("`") && segment.endsWith("`") && segment.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-[var(--surface-alt)] px-1 py-0.5 font-mono text-[11px] text-[var(--ink)]"
        >
          {segment.slice(1, -1)}
        </code>
      );
    }
    if (segment.startsWith("$") && segment.endsWith("$") && segment.length > 2) {
      return (
        <span
          key={idx}
          className="rounded bg-[var(--surface-alt)] px-1 py-0.5 font-serif italic text-[var(--ink)]"
        >
          {segment.slice(1, -1)}
        </span>
      );
    }
    if (
      onFindPapers &&
      ((segment.startsWith('"') && segment.endsWith('"')) || (segment.startsWith("“") && segment.endsWith("”")))
    ) {
      const inner = segment.slice(1, -1).trim();
      const words = inner.split(/\s+/);
      if (words.length >= 3 && words.length <= 24 && /[A-Z]/.test(inner) && !/[{}[\]=<>]/.test(inner)) {
        return (
          <button
            key={idx}
            type="button"
            onClick={() => onFindPapers(inner)}
            title={`Verify "${inner}" in Find Papers`}
            className="inline rounded border-b border-dashed border-[var(--accent)]/60 bg-[var(--accent-subtle)]/45 px-1 text-left font-medium text-[var(--accent)] hover:bg-[var(--accent-subtle)]"
          >
            {segment}
          </button>
        );
      }
    }
    return <Fragment key={idx}>{segment}</Fragment>;
  });
}

function renderRichScientificMarkdown(
  content: string,
  onJumpToPage: (page: number) => void,
  onCopyCode: (code: string) => void,
  onFindPapers?: (query: string) => void
): ReactNode {
  const blocks: ReactNode[] = [];
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;

    // Fenced code block (with Copy button)
    if (line.trim().startsWith("```")) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trim().startsWith("```")) {
        codeLines.push(lines[i]!);
        i++;
      }
      if (i < lines.length) i++;
      const code = codeLines.join("\n");
      blocks.push(
        <div key={`code-${i}`} className="my-2 overflow-hidden rounded border border-[var(--border)] bg-[var(--bg)]">
          <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-1 font-mono text-[10px] text-[var(--muted)]">
            <span>{lang || "code"}</span>
            <button
              type="button"
              onClick={() => onCopyCode(code)}
              className="inline-flex items-center gap-1 text-[var(--ink)] hover:text-[var(--accent)]"
            >
              <Copy className="h-3 w-3" />
              <span>Copy</span>
            </button>
          </div>
          <pre className="overflow-x-auto p-2.5 font-mono text-[11px] leading-relaxed text-[var(--ink)]">
            <code>{code}</code>
          </pre>
        </div>
      );
      continue;
    }

    // Markdown table
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      /^\s*\|?\s*[-:]+[-|\s:]*$/.test(lines[i + 1]!)
    ) {
      const splitRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map(c => c.trim());
      const headers = splitRow(line);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i]!.includes("|") && lines[i]!.trim().length > 0) {
        bodyRows.push(splitRow(lines[i]!));
        i++;
      }
      blocks.push(
        <div key={`tbl-${i}`} className="my-2 overflow-x-auto rounded border border-[var(--border)]">
          <table className="w-full border-collapse text-[11px]">
            <thead className="bg-[var(--surface-alt)]">
              <tr>
                {headers.map((h, hi) => (
                  <th
                    key={hi}
                    className="border-b border-[var(--border)] px-2 py-1 text-left font-semibold text-[var(--ink)]"
                  >
                    {renderInlineRich(h, onJumpToPage, onFindPapers)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {bodyRows.map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-2 py-1 align-top text-[var(--ink)]">
                      {renderInlineRich(cell, onJumpToPage, onFindPapers)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Headings
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      blocks.push(
        <div
          key={`h-${i}`}
          className={`mt-2 mb-1 font-semibold text-[var(--ink)] ${
            level === 1 ? "text-[13.5px]" : level === 2 ? "text-[12.5px]" : "text-xs"
          }`}
        >
          {renderInlineRich(headingMatch[2]!, onJumpToPage, onFindPapers)}
        </div>
      );
      i++;
      continue;
    }

    // Bullet list
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i]!)) {
        items.push(lines[i]!.replace(/^\s*[-*•]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="my-1.5 list-disc space-y-1 pl-4">
          {items.map((it, idx) => (
            <li key={idx}>{renderInlineRich(it, onJumpToPage, onFindPapers)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i]!)) {
        items.push(lines[i]!.replace(/^\s*\d+[.)]\s+/, ""));
        i++;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="my-1.5 list-decimal space-y-1 pl-4">
          {items.map((it, idx) => (
            <li key={idx}>{renderInlineRich(it, onJumpToPage, onFindPapers)}</li>
          ))}
        </ol>
      );
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    // Paragraph
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim().length > 0 &&
      !lines[i]!.trim().startsWith("```") &&
      !/^#{1,3}\s+/.test(lines[i]!) &&
      !/^\s*[-*•]\s+/.test(lines[i]!) &&
      !/^\s*\d+[.)]\s+/.test(lines[i]!)
    ) {
      para.push(lines[i]!);
      i++;
    }
    blocks.push(
      <p key={`p-${i}`} className="my-1 leading-relaxed">
        {renderInlineRich(para.join(" "), onJumpToPage, onFindPapers)}
      </p>
    );
  }

  return blocks;
}

const QUICK_PROMPTS = [
  "Summarize the main claim, experimental setup, and key quantitative results with page citations.",
  "List methodological limitations, potential confounders, and reproducibility gaps.",
  "Extract dataset sizes, baselines, and statistical tests reported in this paper.",
];

export function BYOKScientificAIPanel({
  publication,
  allPublications = [],
  pageTexts,
  incomingContext,
  onConsumeIncomingContext,
  onFindPapersForQuery,
  onJumpToPage,
  onToast,
}: BYOKScientificAIPanelProps) {
  const [provider, setProvider] = useState<AIProviderID>(() => {
    try {
      const saved = sessionStorage.getItem(SESSION_PROVIDER_KEY) as AIProviderID | null;
      if (saved && PROVIDER_PRESETS.some(p => p.id === saved)) return saved;
    } catch {
      // ignore
    }
    return "openai";
  });

  const activePreset = useMemo(
    () => PROVIDER_PRESETS.find(p => p.id === provider) ?? PROVIDER_PRESETS[0]!,
    [provider]
  );

  const [model, setModel] = useState<string>(activePreset.defaultModel);
  const [baseURL, setBaseURL] = useState<string>(activePreset.defaultBaseURL);
  const [apiKey, setApiKey] = useState<string>(() => readSessionKey(provider));
  const [showKey, setShowKey] = useState(false);
  const [configOpen, setConfigOpen] = useState<boolean>(false);
  const [includeOpenPaper, setIncludeOpenPaper] = useState(true);
  const [contextPickerOpen, setContextPickerOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedQuestion, setLastFailedQuestion] = useState<string | null>(null);
  const [persistedThreads, setPersistedThreads] = useState<PersistedAIThread[]>(() => loadPersistedAIThreads());
  const [activeThreadId, setActiveThreadId] = useState<string>(() => {
    const existing = loadPersistedAIThreads().find(t => t.publicationID === publication.id);
    return existing?.id ?? `thread-${publication.id}-${Date.now()}`;
  });
  const [attachedContexts, setAttachedContexts] = useState<AIStagedContextItem[]>([]);
  const [answerQuotePopup, setAnswerQuotePopup] = useState<{ text: string; x: number; y: number } | null>(null);
  const [showJumpLatest, setShowJumpLatest] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  const transcriptContainerRef = useRef<HTMLDivElement>(null);
  const transcriptEndRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Switch active thread cleanly when opening a different paper & reset per-paper transient AI state
  useEffect(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setAsking(false);
    setAttachedContexts([]);
    setError(null);
    setLastFailedQuestion(null);
    setAnswerQuotePopup(null);
    const existing = persistedThreads.find(t => t.publicationID === publication.id);
    if (existing) {
      setActiveThreadId(existing.id);
    } else {
      setActiveThreadId(`thread-${publication.id}-${Date.now()}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publication.id]);

  // Persist thread history (last 20 conversations, zero keys or raw image bytes)
  useEffect(() => {
    savePersistedAIThreads(persistedThreads);
  }, [persistedThreads]);

  // Absorb incoming PDF text selection, snipped figure, or Find Papers record
  useEffect(() => {
    if (!incomingContext) return;
    setAttachedContexts(prev => {
      const next = [...prev.filter(c => c.id !== incomingContext.id), incomingContext];
      return next.slice(-6);
    });
    onConsumeIncomingContext?.();
    requestAnimationFrame(() => composerRef.current?.focus());
  }, [incomingContext, onConsumeIncomingContext]);

  const activeThread = useMemo(
    () => persistedThreads.find(t => t.id === activeThreadId) ?? null,
    [persistedThreads, activeThreadId]
  );
  const messages = activeThread?.messages ?? [];

  const updateActiveMessages = (updater: (prev: AIChatMessage[]) => AIChatMessage[], titleHint?: string) => {
    setPersistedThreads(prev => {
      const idx = prev.findIndex(t => t.id === activeThreadId);
      const now = new Date().toISOString();
      if (idx >= 0) {
        const current = prev[idx]!;
        const nextMsgs = updater(current.messages);
        const updated: PersistedAIThread = {
          ...current,
          title: current.title || titleHint || publication.citekey,
          updatedAt: now,
          messages: nextMsgs,
        };
        const copy = [...prev];
        copy[idx] = updated;
        return copy;
      }
      const nextMsgs = updater([]);
      return [
        {
          id: activeThreadId,
          publicationID: publication.id,
          title: titleHint?.slice(0, 64) || publication.citekey,
          updatedAt: now,
          messages: nextMsgs,
        },
        ...prev,
      ];
    });
  };

  const handleProviderChange = (next: AIProviderID) => {
    const preset = PROVIDER_PRESETS.find(p => p.id === next) ?? PROVIDER_PRESETS[0]!;
    setProvider(next);
    setModel(preset.defaultModel);
    setBaseURL(preset.defaultBaseURL);
    setApiKey(readSessionKey(next));
    setError(null);
    try {
      sessionStorage.setItem(SESSION_PROVIDER_KEY, next);
    } catch {
      // ignore
    }
  };

  const handleKeyChange = (nextKey: string) => {
    setApiKey(nextKey);
    writeSessionKey(provider, nextKey);
  };

  const estimatedTokens = useMemo(() => {
    const baseChars = includeOpenPaper
      ? publication.title.length +
        publication.authors.length +
        publication.abstractText.length +
        publication.notes.length +
        Math.min(
          48_000,
          pageTexts.reduce((acc, p) => acc + p.text.trim().length, 0)
        )
      : 0;
    const extraChars = attachedContexts.reduce(
      (acc, c) => acc + (c.text?.length ?? (c.kind === "image" ? 3200 : 0)),
      0
    );
    return Math.max(1, Math.round((baseChars + extraChars) / 4));
  }, [publication, pageTexts, includeOpenPaper, attachedContexts]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages.length, asking]);

  const stopAsking = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setAsking(false);
    onToast("Stopped AI request.");
  };

  const submitAsk = async (overrideQuestion?: string) => {
    const question = (overrideQuestion ?? draft).trim();
    if (!question || asking) return;
    if (activePreset.requiresKey && !apiKey.trim()) {
      setConfigOpen(true);
      setError(`Enter your ${activePreset.label} API key (stored in sessionStorage only) before asking.`);
      return;
    }

    const userMsg: AIChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: question,
      createdAt: new Date().toISOString(),
    };

    const priorHistory = messages.map(m => ({ role: m.role, content: m.content }));
    updateActiveMessages(prev => [...prev, userMsg], question);
    if (!overrideQuestion) setDraft("");
    setError(null);
    setLastFailedQuestion(null);
    setAsking(true);

    const ctrl = new AbortController();
    abortControllerRef.current = ctrl;

    const config: AIProviderConfig = {
      provider,
      apiKey: apiKey.trim(),
      model: model.trim() || activePreset.defaultModel,
      baseURL: baseURL.trim() || activePreset.defaultBaseURL,
    };

    try {
      const reply = await askBYOKScientificAI(
        config,
        question,
        includeOpenPaper ? publication : null,
        includeOpenPaper ? pageTexts : [],
        priorHistory,
        ctrl.signal,
        attachedContexts
      );
      if (ctrl.signal.aborted) {
        updateActiveMessages(prev => prev.filter(m => m.id !== userMsg.id));
        return;
      }
      const assistantMsg: AIChatMessage = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: reply,
        createdAt: new Date().toISOString(),
        provider: `${activePreset.label} / ${config.model}`,
      };
      updateActiveMessages(prev => [...prev, assistantMsg], question);
      setAttachedContexts(prev => prev.filter(c => c.kind !== "image"));
    } catch (err) {
      // Roll back optimistic user message so aborted/failed turns never corrupt role alternation
      updateActiveMessages(prev => prev.filter(m => m.id !== userMsg.id));
      if (ctrl.signal.aborted) return;
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      setLastFailedQuestion(question);
      if (!overrideQuestion) setDraft(question);
      onToast("AI request failed. Your question and context were preserved.");
    } finally {
      if (abortControllerRef.current === ctrl) {
        abortControllerRef.current = null;
        setAsking(false);
      }
    }
  };

  const startNewThread = () => {
    setActiveThreadId(`thread-${publication.id}-${Date.now()}`);
    setError(null);
    setLastFailedQuestion(null);
    setHistoryOpen(false);
  };

  const attachLocalFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).slice(0, 4);
    for (const f of files) {
      try {
        const ctx = await fileToAIStagedContext(f);
        setAttachedContexts(prev => [...prev.filter(c => c.id !== ctx.id), ctx].slice(-6));
        onToast(`Attached ${f.name} to AI context.`);
      } catch (e) {
        onToast(e instanceof Error ? e.message : `Could not attach ${f.name}`);
      }
    }
  };

  const attachLibraryPaper = (p: Publication) => {
    const id = `paper-${p.id}`;
    const text = [
      `Title: ${p.title}`,
      `Authors: ${p.authors}`,
      `Year: ${p.year ?? "n.d."} | Venue: ${p.venue || "n/a"}`,
      p.doi ? `DOI: ${p.doi}` : "",
      p.abstractText ? `Abstract: ${p.abstractText}` : "",
      p.notes ? `Notes: ${p.notes}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    setAttachedContexts(prev =>
      [...prev.filter(c => c.id !== id), { id, kind: "paper" as const, label: `@${p.citekey}`, text }].slice(-6)
    );
    setContextPickerOpen(false);
    onToast(`Added ${p.citekey} for multi-paper comparison.`);
  };

  const hasKeyOrLocal = !activePreset.requiresKey || apiKey.trim().length > 0;
  const comparablePapers = useMemo(
    () => allPublications.filter(p => p.id !== publication.id).slice(0, 20),
    [allPublications, publication.id]
  );

  return (
    <div
      className={`flex h-full min-h-[420px] flex-col rounded-lg border bg-[var(--surface)] overflow-hidden ${
        isDragOver ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/25" : "border-[var(--border)]"
      }`}
      onDragOver={e => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={e => {
        e.preventDefault();
        setIsDragOver(false);
        if (e.dataTransfer.files?.length) {
          void attachLocalFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Compact 36px Archival Header Strip (single-line, zero wrap jitter) */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="text-[11.5px] font-semibold tracking-[-0.01em] text-[var(--ink)]">
            Assistant
          </span>
          <button
            type="button"
            onClick={() => setConfigOpen(v => !v)}
            title="Configure model & endpoint"
            className={`inline-flex h-5 max-w-[152px] items-center gap-1 rounded border px-1.5 font-mono text-[10px] transition-colors ${
              configOpen || !hasKeyOrLocal
                ? "border-[var(--accent)]/50 bg-[var(--accent-subtle)] text-[var(--accent)]"
                : "border-[var(--border)] bg-[var(--surface-alt)] text-[var(--muted)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                hasKeyOrLocal ? "bg-[var(--ok)]" : "bg-[var(--warn)]"
              }`}
            />
            <span className="truncate">
              {hasKeyOrLocal ? (model || activePreset.defaultModel) : "Set API Key"}
            </span>
            <Settings2 className="h-2.5 w-2.5 shrink-0 opacity-70" />
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => setHistoryOpen(v => !v)}
            aria-expanded={historyOpen}
            title={`Conversation history (${persistedThreads.length})`}
            className={`inline-flex h-6 items-center gap-1 rounded px-1.5 font-mono text-[10.5px] tabular-nums transition-colors ${
              historyOpen
                ? "bg-[var(--accent-subtle)] text-[var(--accent)]"
                : "text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            }`}
          >
            <History className="h-3.5 w-3.5" />
            {persistedThreads.length > 0 && <span>{persistedThreads.length}</span>}
          </button>
          <button
            type="button"
            onClick={startNewThread}
            title="New thread"
            aria-label="Start new conversation"
            className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--muted)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Collapsible Conversation History Switcher (Last 20 local threads) */}
      {historyOpen && (
        <div className="max-h-44 overflow-y-auto border-b border-[var(--border)] bg-[var(--bg)] p-2 space-y-1 text-xs">
          <div className="flex items-center justify-between px-1 text-[10.5px] font-medium text-[var(--muted)]">
            <span>Saved Local Conversations (no API keys stored)</span>
            <button type="button" onClick={() => setHistoryOpen(false)} className="hover:text-[var(--ink)]">
              Close
            </button>
          </div>
          {persistedThreads.length === 0 ? (
            <p className="px-1 py-2 text-[11px] text-[var(--muted)]">No saved threads yet.</p>
          ) : (
            persistedThreads.map(t => (
              <div
                key={t.id}
                className={`flex items-center justify-between gap-2 rounded px-2 py-1.5 ${
                  t.id === activeThreadId
                    ? "bg-[var(--accent-subtle)] text-[var(--accent)]"
                    : "hover:bg-[var(--surface-alt)] text-[var(--ink)]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveThreadId(t.id);
                    setHistoryOpen(false);
                  }}
                  className="min-w-0 flex-1 truncate text-left text-[11px] font-medium"
                >
                  {t.title} <span className="font-mono text-[9.5px] opacity-70">({t.messages.length})</span>
                </button>
                <button
                  type="button"
                  aria-label="Delete thread"
                  onClick={() => {
                    setPersistedThreads(prev => prev.filter(x => x.id !== t.id));
                    if (t.id === activeThreadId) startNewThread();
                  }}
                  className="text-[var(--muted)] hover:text-[var(--danger)]"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* Single-Line 30px Context Scope Rail (never steals vertical transcript rows) */}
      <div className="no-scrollbar flex h-[30px] shrink-0 items-center justify-between gap-1.5 overflow-x-auto border-b border-[var(--border)] bg-[var(--surface-alt)]/55 px-2.5 text-[11px]">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIncludeOpenPaper(v => !v)}
            aria-pressed={includeOpenPaper}
            title="Toggle including the currently open paper in AI context (General chat when off)"
            className={`inline-flex h-5 shrink-0 items-center gap-1 rounded border px-1.5 font-mono text-[10.5px] tabular-nums transition-colors ${
              includeOpenPaper
                ? "border-[var(--accent)]/35 bg-[var(--accent-subtle)] text-[var(--accent)]"
                : "border-dashed border-[var(--border)] bg-transparent text-[var(--muted)] hover:text-[var(--ink)]"
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${includeOpenPaper ? "bg-[var(--accent)]" : "bg-[var(--muted)]/50"}`} />
            <span className="max-w-[110px] truncate">
              {includeOpenPaper
                ? pageTexts.length > 0
                  ? `@${publication.citekey || "paper"} · ${pageTexts.length}p`
                  : `@${publication.citekey || "paper"}`
                : "General chat"}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setContextPickerOpen(v => !v)}
            className="inline-flex h-5 shrink-0 items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 text-[10.5px] font-medium text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            <Plus className="h-2.5 w-2.5" />
            <span>Context</span>
          </button>
        </div>
        <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--muted)]">
          ~{estimatedTokens.toLocaleString()} tok
        </span>
      </div>

      {/* Multi-Source Context Picker (Compare library papers or attach local files/images) */}
      {contextPickerOpen && (
        <div className="space-y-2 border-b border-[var(--border)] bg-[var(--surface)] p-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[var(--ink)]">
              Add Multi-Paper or File Context
            </span>
            <div className="flex items-center gap-1.5">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/*,.txt,.md,.csv,.tsv,.tex,.bib,.json,.py,.r"
                className="hidden"
                onChange={e => {
                  if (e.target.files?.length) void attachLocalFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-6 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10px] text-[var(--ink)] hover:border-[var(--accent)]"
              >
                <Upload className="h-3 w-3" />
                <span>Attach File / Image</span>
              </button>
              <button
                type="button"
                onClick={() => setContextPickerOpen(false)}
                className="text-[11px] text-[var(--muted)] hover:text-[var(--ink)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          {comparablePapers.length > 0 ? (
            <div className="max-h-28 space-y-1 overflow-y-auto">
              {comparablePapers.map(p => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => attachLibraryPaper(p)}
                  className="flex w-full items-center justify-between gap-2 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-left text-[11px] hover:border-[var(--accent)]"
                >
                  <span className="truncate font-medium text-[var(--ink)]">{p.title}</span>
                  <span className="shrink-0 font-mono text-[10px] text-[var(--accent)]">+ {p.citekey}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-[var(--muted)]">
              Drag &amp; drop or paste screenshots (`⌘V`) or CSV/TeX/MD files directly into the composer.
            </p>
          )}
        </div>
      )}

      {/* Collapsible BYOK Provider Config */}
      {configOpen && (
        <div className="space-y-2.5 border-b border-[var(--border)] bg-[var(--surface)] p-3 text-xs">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label className="text-[11px] font-medium text-[var(--muted)]">Provider</label>
              <select
                value={provider}
                onChange={e => handleProviderChange(e.target.value as AIProviderID)}
                className="mt-1 h-8 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              >
                {PROVIDER_PRESETS.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] font-medium text-[var(--muted)]">Model ID</label>
              <input
                value={model}
                onChange={e => setModel(e.target.value)}
                placeholder={activePreset.defaultModel}
                className="mt-1 h-8 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-[11.5px] text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-medium text-[var(--muted)]">
                API Key {activePreset.requiresKey ? "(sessionStorage only)" : "(optional for local server)"}
              </label>
              {apiKey && (
                <button
                  type="button"
                  onClick={() => {
                    handleKeyChange("");
                    onToast(`Cleared ${activePreset.label} session key.`);
                  }}
                  className="text-[11px] font-medium text-[var(--danger)] hover:underline"
                >
                  Clear key
                </button>
              )}
            </div>
            <div className="relative mt-1">
              <input
                type={showKey ? "text" : "password"}
                value={apiKey}
                onChange={e => handleKeyChange(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                placeholder={
                  activePreset.requiresKey
                    ? "sk-… (cleared automatically when tab closes)"
                    : "Optional Bearer token"
                }
                className="h-8 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] pl-2.5 pr-8 font-mono text-[11.5px] text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              />
              <button
                type="button"
                onClick={() => setShowKey(s => !s)}
                aria-label={showKey ? "Hide API key" : "Show API key"}
                className="absolute right-1.5 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-[var(--muted)] hover:text-[var(--ink)]"
              >
                {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <div>
            <label className="text-[11px] font-medium text-[var(--muted)]">Endpoint Base URL</label>
            <input
              value={baseURL}
              onChange={e => setBaseURL(e.target.value)}
              placeholder={activePreset.defaultBaseURL}
              className="mt-1 h-8 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-[11px] text-[var(--muted)] outline-none focus:border-[var(--accent)] focus:text-[var(--ink)]"
            />
          </div>

          <p className="text-[11px] leading-relaxed text-[var(--muted)]">
            Keys remain strictly in browser <code className="font-mono text-[10.5px]">sessionStorage</code> and are never saved to IndexedDB or exported.
          </p>
        </div>
      )}

      {/* Transcript Area (Markdown + Code Copy + Quoted Title Verification + Select-to-Quote) */}
      <div
        ref={transcriptContainerRef}
        onScroll={e => {
          const el = e.currentTarget;
          const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
          setShowJumpLatest(distFromBottom > 140);
        }}
        className="relative min-h-0 flex-1 space-y-3 overflow-y-auto bg-[var(--bg)] p-3"
        onMouseUp={() => {
          const sel = window.getSelection();
          if (!sel || sel.isCollapsed || sel.rangeCount !== 1) {
            setAnswerQuotePopup(null);
            return;
          }
          const text = sel.toString().trim();
          const anchorEl =
            sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode?.parentElement;
          if (!text || text.length > 6000 || !anchorEl?.closest("[data-ai-answer]")) {
            setAnswerQuotePopup(null);
            return;
          }
          const rect = sel.getRangeAt(0).getBoundingClientRect();
          setAnswerQuotePopup({ text, x: rect.left + rect.width / 2, y: Math.max(48, rect.top - 8) });
        }}
      >
        {answerQuotePopup && (
          <button
            type="button"
            style={{
              position: "fixed",
              left: `${answerQuotePopup.x}px`,
              top: `${answerQuotePopup.y}px`,
              transform: "translate(-50%, -100%)",
            }}
            onMouseDown={e => e.preventDefault()}
            onClick={() => {
              setAttachedContexts(prev => [
                ...prev.filter(c => c.id !== "answer-quote"),
                {
                  id: "answer-quote",
                  kind: "passage",
                  label: "From assistant answer",
                  text: answerQuotePopup.text,
                },
              ]);
              setAnswerQuotePopup(null);
              window.getSelection()?.removeAllRanges();
              composerRef.current?.focus();
              onToast("Quoted assistant passage into follow-up context.");
            }}
            className="z-50 rounded border border-[var(--accent)] bg-[var(--bg)] px-2.5 py-1 font-mono text-[11px] font-medium text-[var(--accent)] shadow-lg hover:bg-[var(--accent)] hover:text-white"
          >
            Ask about this
          </button>
        )}

        {messages.length === 0 ? (
          <div className="space-y-3 py-2">
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-xs leading-relaxed text-[var(--muted)]">
              <p className="font-semibold text-[var(--ink)]">
                {includeOpenPaper ? `Grounded verification on ${publication.citekey}` : "General Scientific Chat"}
              </p>
              <p className="mt-1">
                Answers render Markdown tables, code blocks, clickable{" "}
                <span className="inline-flex rounded-full border border-[var(--accent)]/35 bg-[var(--accent-subtle)] px-1.5 font-mono text-[10.5px] font-semibold text-[var(--accent)]">
                  p. N
                </span>{" "}
                page citations, and clickable quoted paper titles for 1-click verification.
              </p>
            </div>
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-[var(--muted)]">Load a prompt into composer:</span>
              <div className="flex flex-col gap-1.5">
                {QUICK_PROMPTS.map(prompt => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => setDraft(prompt)}
                    className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-left text-[11.5px] leading-snug text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--surface-alt)]"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          messages.map(msg => {
            const citedPages = msg.role === "assistant" ? extractCitedPages(msg.content) : [];
            const quotedTitles =
              msg.role === "assistant" && onFindPapersForQuery ? extractQuotedPaperTitles(msg.content) : [];
            return (
              <div
                key={msg.id}
                className={`rounded-lg border p-3 text-xs ${
                  msg.role === "user"
                    ? "border-[var(--accent)]/30 bg-[var(--accent-subtle)]"
                    : "border-[var(--border)] bg-[var(--surface)]"
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
                  <span
                    className={`font-semibold ${
                      msg.role === "user" ? "text-[var(--ink)]" : "text-[var(--accent)]"
                    }`}
                  >
                    {msg.role === "user" ? "You" : "Scientifica"}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {msg.provider && (
                      <span className="max-w-[140px] truncate font-mono text-[10px] text-[var(--muted)]">
                        {msg.provider}
                      </span>
                    )}
                    {msg.role === "assistant" && (
                      <button
                        type="button"
                        onClick={async () => {
                          await copyPlainText(msg.content);
                          onToast("Copied assistant answer.");
                        }}
                        title="Copy answer"
                        className="inline-flex h-5 items-center gap-1 rounded px-1.5 font-mono text-[10px] text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
                      >
                        <Copy className="h-3 w-3" />
                        <span>Copy</span>
                      </button>
                    )}
                  </div>
                </div>
                <div
                  data-ai-answer={msg.role === "assistant" ? "true" : undefined}
                  className="leading-relaxed text-[var(--ink)]"
                >
                  {msg.role === "assistant"
                    ? renderRichScientificMarkdown(
                        msg.content,
                        onJumpToPage,
                        async code => {
                          await copyPlainText(code);
                          onToast("Copied code block.");
                        },
                        onFindPapersForQuery
                      )
                    : <span className="whitespace-pre-wrap">{msg.content}</span>}
                </div>
                {citedPages.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] pt-2">
                    <span className="text-[10.5px] font-medium text-[var(--muted)]">Pages:</span>
                    {citedPages.map(page => (
                      <button
                        key={page}
                        type="button"
                        onClick={() => onJumpToPage(page)}
                        className="inline-flex h-6 items-center gap-1 rounded-full border border-[var(--accent)]/35 bg-[var(--accent-subtle)] px-2 font-mono text-[10.5px] font-semibold tabular-nums text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white"
                      >
                        <span>p. {page}</span>
                      </button>
                    ))}
                  </div>
                )}
                {quotedTitles.length > 0 && onFindPapersForQuery && (
                  <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-[var(--border)] pt-2">
                    <span className="text-[10.5px] font-medium text-[var(--muted)]">Verify quoted works:</span>
                    {quotedTitles.slice(0, 4).map(t => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => onFindPapersForQuery(t)}
                        className="inline-flex max-w-full items-center gap-1 truncate rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[10.5px] text-[var(--accent)] hover:border-[var(--accent)]"
                      >
                        <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                        <span className="truncate">{t}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}

        {asking && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-xs text-[var(--muted)]">
            <div className="flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
              <span>Querying {activePreset.label} with staged context…</span>
            </div>
            <button
              type="button"
              onClick={stopAsking}
              className="rounded border border-[var(--danger)]/40 bg-[var(--danger-subtle)] px-2 py-0.5 font-mono text-[10.5px] font-medium text-[var(--danger)] hover:opacity-90"
            >
              Stop
            </button>
          </div>
        )}

        {error && (
          <div className="flex items-start justify-between gap-2 rounded-lg border border-[var(--danger)]/35 bg-[var(--danger-subtle)] p-2.5 text-xs leading-relaxed text-[var(--danger)]">
            <span>{error}</span>
            {lastFailedQuestion && (
              <button
                type="button"
                onClick={() => void submitAsk(lastFailedQuestion)}
                className="shrink-0 rounded border border-[var(--danger)]/50 bg-[var(--surface)] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--danger)] hover:bg-[var(--danger)] hover:text-white"
              >
                Retry
              </button>
            )}
          </div>
        )}
        <div ref={transcriptEndRef} />

        {showJumpLatest && (
          <button
            type="button"
            onClick={() => transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" })}
            className="sticky bottom-2 left-1/2 -translate-x-1/2 rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1 font-mono text-[10.5px] font-medium text-[var(--ink)] shadow-md hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            ↓ Latest
          </button>
        )}
      </div>

      {/* Explicit Ask Composer + Attached Selection / Paper / File / Figure Context Chips */}
      <div className="border-t border-[var(--border)] bg-[var(--surface)] p-3 space-y-2">
        {attachedContexts.length > 0 && (
          <div className="space-y-1.5">
            {attachedContexts.map(ctx => (
              <div
                key={ctx.id}
                className="flex items-start justify-between gap-2 rounded border border-[var(--accent)]/35 bg-[var(--accent-subtle)]/65 px-2 py-1.5 text-[11px]"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-[10px] font-semibold text-[var(--accent)]">
                    {ctx.label}
                    {ctx.page ? ` · p. ${ctx.page}` : ""}
                  </div>
                  {ctx.kind === "image" && ctx.imageDataUrl ? (
                    <img
                      src={ctx.imageDataUrl}
                      alt={ctx.label}
                      className="mt-1 max-h-20 rounded border border-[var(--border)] bg-white object-contain"
                    />
                  ) : (
                    <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[var(--ink-2)]">
                      “{ctx.text}”
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  aria-label={`Remove ${ctx.label}`}
                  onClick={() => setAttachedContexts(prev => prev.filter(c => c.id !== ctx.id))}
                  className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--bg)] hover:text-[var(--ink)]"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ["Explain", "Explain this selected passage clearly in the context of the paper, citing relevant pages."],
                  ["Critique", "Critique the assumptions, controls, and strength of evidence in this selected passage."],
                  ["Verify math/stats", "Check the numbers, equations, and statistical claims in this selected passage against the rest of the paper."],
                  ["Compare", "Compare the methodology, datasets, and findings across all staged papers with a Markdown comparison table."],
                ] as const
              ).map(([label, prompt]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    setDraft(prompt);
                    composerRef.current?.focus();
                  }}
                  className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
        <textarea
          ref={composerRef}
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onPaste={e => {
            const files = e.clipboardData?.files;
            if (files && files.length > 0) {
              e.preventDefault();
              void attachLocalFiles(files);
            }
          }}
          onKeyDown={e => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              void submitAsk();
            }
          }}
          rows={3}
          placeholder={
            attachedContexts.length > 0
              ? "Ask about attached passages, papers, files, or figures… (⌘Enter)"
              : "Ask about methods, equations, datasets, or drop/paste images & files… (⌘Enter)"
          }
          className="w-full resize-none rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 text-xs leading-relaxed text-[var(--ink)] outline-none transition-colors focus:border-[var(--accent)]"
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-[var(--muted)]">Drop/paste files or screenshots · Explicit ask only</span>
          {asking ? (
            <button
              type="button"
              onClick={stopAsking}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--danger)] px-3 text-xs font-medium text-white hover:opacity-90"
            >
              <X className="h-3.5 w-3.5" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={!draft.trim()}
              onClick={() => void submitAsk()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Ask</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// MARK: - 3. ScholarlyToolsStudio
// ============================================================================

export interface ScholarlyToolsStudioProps {
  publications: Publication[];
  onImportPublications: (pubs: Publication[]) => void;
  onMergeDuplicates: (merged: Publication, removedIDs: string[]) => void;
  onToast: (msg: string) => void;
}

interface FileSystemWritableLike {
  write: (data: string) => Promise<void>;
  close: () => Promise<void>;
}

interface FileSystemFileHandleLike {
  name: string;
  createWritable: () => Promise<FileSystemWritableLike>;
}

type WindowWithFilePicker = Window & {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<FileSystemFileHandleLike>;
};

const SAMPLE_MANUSCRIPT = `\\begin{abstract}
We evaluate transformer scaling and empirical reproducibility checks across paired experimental cohorts.
\\end{abstract}

\\section{Introduction}\\label{sec:intro}
Attention-based neural architectures \\cite{vaswani2017attention} transformed sequence modeling and catalyzed atomic-accuracy protein structure prediction \\citep{jumper2021alphafold}. As shown in Figure 1 and Section~\\ref{sec:intro}, arithmetic audits [@brown2017grim] catch reporting errors alongside missing keys [@missing2026study].

\\section{Results}
Primary treatment improved response times significantly, t(28) = 2.41, p = 0.023, while a secondary subgroup check contained a typo, t(20) = 1.10, p = 0.012. See Figure 3 and \\ref{fig:unlinked} (TODO: verify Table 1).

\\section*{Data Availability}
All raw measurements and analysis scripts are archived at https://github.com/example/study-data.`;

function detectImportFormat(raw: string, filename?: string): "bibtex" | "ris" | "csljson" {
  const lowerName = (filename ?? "").toLowerCase();
  if (lowerName.endsWith(".bib")) return "bibtex";
  if (lowerName.endsWith(".ris")) return "ris";
  if (lowerName.endsWith(".json")) return "csljson";

  const trimmed = raw.trim();
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) return "csljson";
  if (/^TY\s{1,2}-\s/m.test(trimmed)) return "ris";
  return "bibtex";
}

function summarizeDuplicateReason(group: DuplicateGroup): string {
  if (group.key.startsWith("doi:")) return "Same DOI";
  if (group.key.startsWith("arxiv:")) return "Same arXiv";
  return "Normalized Title";
}

function pickBestPrimaryID(pubs: Publication[]): string {
  if (pubs.length === 0) return "";
  let best = pubs[0]!;
  let bestScore = -1;
  for (const p of pubs) {
    let score = 0;
    if (p.hasLocalPDF) score += 5;
    if (p.doi?.trim()) score += 3;
    if (p.abstractText.trim().length > 40) score += 2;
    if (p.notes.trim().length > 0) score += 2;
    score += Math.min(3, p.tags.length);
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return best.id;
}

export function ScholarlyToolsStudio({
  publications,
  onImportPublications,
  onMergeDuplicates,
  onToast,
}: ScholarlyToolsStudioProps) {
  const [activeTab, setActiveTab] = useState<"scanner" | "citations" | "duplicates" | "credit">("scanner");

  // --- Tab 1: Manuscript Citation, statcheck & Pre-Submission Flight-Check ---
  const [manuscriptText, setManuscriptText] = useState(SAMPLE_MANUSCRIPT);
  const [manuscriptFilename, setManuscriptFilename] = useState<string | null>(null);
  const [draggingManuscript, setDraggingManuscript] = useState(false);
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [targetJournal, setTargetJournal] = useState<string>("nature");
  const [doubleBlindMode, setDoubleBlindMode] = useState(false);
  const [blindDenyInput, setBlindDenyInput] = useState("");

  const findings = useMemo(
    () => scanManuscriptCitations(manuscriptText, publications),
    [manuscriptText, publications]
  );

  const flightReport = useMemo(
    () => runManuscriptFlightCheck(manuscriptText, publications, targetJournal || undefined),
    [manuscriptText, publications, targetJournal]
  );

  const blindLeaks = useMemo(() => {
    if (!doubleBlindMode) return [];
    const deny = blindDenyInput
      .split(",")
      .map(s => s.trim())
      .filter(Boolean);
    return auditDoubleBlind(manuscriptText, deny);
  }, [doubleBlindMode, blindDenyInput, manuscriptText]);

  // --- Tab 4: CRediT 14-Role Author Contributions (ANSI/NISO Z39.104-2022) ---
  const [creditAuthors, setCreditAuthors] = useState<CreditAuthorEntry[]>([
    {
      id: "author-1",
      name: "A. Researcher",
      orcid: "0000-0002-1825-0097",
      roles: {
        Conceptualization: "Lead",
        Methodology: "Lead",
        "Formal analysis": "Equal",
        "Writing – original draft": "Lead",
      },
    },
    {
      id: "author-2",
      name: "B. Coauthor",
      orcid: "",
      roles: {
        Investigation: "Lead",
        "Formal analysis": "Equal",
        Software: "Lead",
        "Writing – review & editing": "Equal",
      },
    },
  ]);

  const cycleCreditRole = (authorId: string, role: CreditRole) => {
    const order: Array<CreditDegree | undefined> = [undefined, "Lead", "Equal", "Supporting"];
    setCreditAuthors(prev =>
      prev.map(a => {
        if (a.id !== authorId) return a;
        const current = a.roles[role];
        const next = order[(order.indexOf(current) + 1) % order.length];
        const nextRoles = { ...a.roles };
        if (next) nextRoles[role] = next;
        else delete nextRoles[role];
        return { ...a, roles: nextRoles };
      })
    );
  };

  const creditProse = useMemo(() => formatCreditProse(creditAuthors), [creditAuthors]);
  const creditLaTeX = useMemo(() => formatCreditLaTeX(creditAuthors), [creditAuthors]);

  const scannerCounts = useMemo(() => {
    let matched = 0;
    let missing = 0;
    let retracted = 0;
    let preprintUpgrade = 0;
    for (const f of findings) {
      if (f.status === "matched") matched += 1;
      else if (f.status === "missing") missing += 1;
      else if (f.status === "retracted") retracted += 1;
      else if (f.status === "preprintUpgrade") preprintUpgrade += 1;
    }
    return { matched, missing, retracted, preprintUpgrade };
  }, [findings]);

  const visibleFindings = useMemo(
    () => (problemsOnly ? findings.filter(f => f.status !== "matched") : findings),
    [findings, problemsOnly]
  );

  const handleManuscriptFile = async (file: File) => {
    try {
      const content = await file.text();
      setManuscriptText(content);
      setManuscriptFilename(file.name);
      onToast(`Loaded "${file.name}" for citation scanning.`);
    } catch {
      onToast("Unable to read manuscript file.");
    }
  };

  // --- Tab 2: Multi-Format Import, 8-Style Quick Cite & Live .bib Sync ---
  const [importRaw, setImportRaw] = useState("");
  const [importFormat, setImportFormat] = useState<"auto" | "bibtex" | "ris" | "csljson">("auto");
  const [importFilename, setImportFilename] = useState<string | undefined>(undefined);
  const [draggingImport, setDraggingImport] = useState(false);

  const resolvedImportFormat = useMemo(() => {
    if (importFormat !== "auto") return importFormat;
    return detectImportFormat(importRaw, importFilename);
  }, [importFormat, importRaw, importFilename]);

  const parsedImportPubs = useMemo(() => {
    if (!importRaw.trim()) return [];
    if (resolvedImportFormat === "bibtex") return parseBibTeX(importRaw);
    if (resolvedImportFormat === "ris") return parseRIS(importRaw);
    return parseCSLJSON(importRaw);
  }, [importRaw, resolvedImportFormat]);

  const [selectedCitePubID, setSelectedCitePubID] = useState<string>(publications[0]?.id ?? "");
  const [citeAllLibrary, setCiteAllLibrary] = useState(false);
  const [citationStyle, setCitationStyle] = useState<CitationStyle>("APA 7th");

  const activeCitePub = useMemo(
    () => publications.find(p => p.id === selectedCitePubID) ?? publications[0] ?? null,
    [publications, selectedCitePubID]
  );

  const targetCitePubs = useMemo(() => {
    if (citeAllLibrary) return publications;
    return activeCitePub ? [activeCitePub] : [];
  }, [citeAllLibrary, publications, activeCitePub]);

  const formattedPlain = useMemo(
    () => targetCitePubs.map(p => formatCitation(p, citationStyle)).join("\n\n"),
    [targetCitePubs, citationStyle]
  );

  const formattedHTML = useMemo(
    () =>
      targetCitePubs
        .map(p => `<p style="margin:0 0 0.6em 0;">${formatCitationHTML(p, citationStyle)}</p>`)
        .join("\n"),
    [targetCitePubs, citationStyle]
  );

  const fullLibraryBibTeX = useMemo(
    () => publications.map(p => formatCitation(p, "BibTeX")).join("\n\n"),
    [publications]
  );

  // Live .bib File System Access API
  const fsAccessSupported =
    typeof window !== "undefined" && typeof (window as WindowWithFilePicker).showSaveFilePicker === "function";
  const [bibFileHandle, setBibFileHandle] = useState<FileSystemFileHandleLike | null>(null);
  const [autoSyncBib, setAutoSyncBib] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncingBib, setSyncingBib] = useState(false);

  const writeLiveBib = useCallback(
    async (handle: FileSystemFileHandleLike, bibContent: string, silent = false) => {
      setSyncingBib(true);
      try {
        const writable = await handle.createWritable();
        await writable.write(bibContent);
        await writable.close();
        setLastSyncedAt(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
        if (!silent) onToast(`Synced ${publications.length} entries to ${handle.name}.`);
      } catch (err) {
        if (!silent) {
          onToast(`Failed to sync .bib file: ${err instanceof Error ? err.message : String(err)}`);
        }
      } finally {
        setSyncingBib(false);
      }
    },
    [publications.length, onToast]
  );

  const handleLinkLiveBib = async () => {
    const picker = (window as WindowWithFilePicker).showSaveFilePicker;
    if (!picker) {
      onToast("Live disk sync requires a Chromium browser. Use Export .bib instead.");
      return;
    }
    try {
      const handle = await picker({
        suggestedName: "scientifica-library.bib",
        types: [
          {
            description: "BibTeX Bibliography",
            accept: { "application/x-bibtex": [".bib"], "text/plain": [".bib"] },
          },
        ],
      });
      setBibFileHandle(handle);
      await writeLiveBib(handle, fullLibraryBibTeX);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      onToast(`Could not link .bib file: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  useEffect(() => {
    if (!bibFileHandle || !autoSyncBib) return;
    writeLiveBib(bibFileHandle, fullLibraryBibTeX, true);
  }, [bibFileHandle, autoSyncBib, fullLibraryBibTeX, writeLiveBib]);

  // --- Tab 3: Lossless Duplicate Detector & Merger ---
  const duplicateGroups = useMemo(() => detectDuplicateGroups(publications), [publications]);
  const [primaryByGroupKey, setPrimaryByGroupKey] = useState<Record<string, string>>({});

  const redundantCount = useMemo(
    () => duplicateGroups.reduce((acc, g) => acc + Math.max(0, g.publications.length - 1), 0),
    [duplicateGroups]
  );

  const handleMergeGroup = (group: DuplicateGroup) => {
    if (group.publications.length < 2) return;
    const chosenPrimaryID = primaryByGroupKey[group.key] ?? pickBestPrimaryID(group.publications);
    const primary = group.publications.find(p => p.id === chosenPrimaryID) ?? group.publications[0]!;
    const secondaries = group.publications.filter(p => p.id !== primary.id);
    const merged = secondaries.reduce((acc, sec) => mergePublications(acc, sec), primary);
    onMergeDuplicates(
      merged,
      secondaries.map(s => s.id)
    );
    onToast(`Merged ${group.publications.length} duplicate records into "${merged.citekey}".`);
  };

  const handleImportFile = async (file: File) => {
    try {
      const content = await file.text();
      setImportRaw(content);
      setImportFilename(file.name);
      onToast(`Loaded "${file.name}". Review preview and click Import into Library.`);
    } catch {
      onToast("Could not read bibliography file.");
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg)]">
      {/* Studio Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-5 py-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--ink)]">Scholarly Tools Studio</h2>
          <p className="text-xs text-[var(--muted)]">
            Manuscript citation auditing, multi-format bibliography interchange, live .bib disk sync, and lossless deduplication
          </p>
        </div>

        <div className="flex h-9 items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab("scanner")}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 font-medium transition-colors ${
              activeTab === "scanner"
                ? "bg-[var(--surface)] text-[var(--ink)] shadow-xs"
                : "text-[var(--muted)] hover:text-[var(--ink)]"
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Flight-Check &amp; statcheck</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("credit")}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 font-medium transition-colors ${
              activeTab === "credit"
                ? "bg-[var(--surface)] text-[var(--ink)] shadow-xs"
                : "text-[var(--muted)] hover:text-[var(--ink)]"
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>CRediT Authors</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("citations")}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 font-medium transition-colors ${
              activeTab === "citations"
                ? "bg-[var(--surface)] text-[var(--ink)] shadow-xs"
                : "text-[var(--muted)] hover:text-[var(--ink)]"
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Import, Cite &amp; Sync</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("duplicates")}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 font-medium transition-colors ${
              activeTab === "duplicates"
                ? "bg-[var(--surface)] text-[var(--ink)] shadow-xs"
                : "text-[var(--muted)] hover:text-[var(--ink)]"
            }`}
          >
            <GitMerge className="h-3.5 w-3.5" />
            <span>Duplicates</span>
            <span className="rounded bg-[var(--accent-subtle)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--accent)]">
              {duplicateGroups.length}
            </span>
          </button>
        </div>
      </div>

      {/* Main Studio Body */}
      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        {/* ================================================================ */}
        {/* TAB 1: MANUSCRIPT CITATION & RETRACTION SCANNER                  */}
        {/* ================================================================ */}
        {activeTab === "scanner" && (
          <div className="mx-auto max-w-6xl space-y-5">
            {/* 4-Metric Summary Strip */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <SummaryMetricCard
                label="Matched"
                value={scannerCounts.matched}
                tone="ok"
                detail="Verified in local library"
              />
              <SummaryMetricCard
                label="Missing"
                value={scannerCounts.missing}
                tone={scannerCounts.missing > 0 ? "warn" : "neutral"}
                detail="Unresolved citekeys"
              />
              <SummaryMetricCard
                label="Retracted"
                value={scannerCounts.retracted}
                tone={scannerCounts.retracted > 0 ? "danger" : "neutral"}
                detail="Critical integrity alerts"
              />
              <SummaryMetricCard
                label="Preprint Upgraded"
                value={scannerCounts.preprintUpgrade}
                tone={scannerCounts.preprintUpgrade > 0 ? "accent" : "neutral"}
                detail="Published journal versions"
              />
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
              {/* Source Manuscript Input */}
              <div className="space-y-3 lg:col-span-2">
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-semibold text-[var(--ink)]">Manuscript Source</h3>
                      <p className="text-[11px] text-[var(--muted)]">
                        Supports LaTeX <code className="font-mono">\cite{"{key}"}</code> and Pandoc{" "}
                        <code className="font-mono">[@key]</code>
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)]">
                        <Upload className="h-3.5 w-3.5 text-[var(--muted)]" />
                        <span>Load File</span>
                        <input
                          type="file"
                          accept=".tex,.md,.txt,.qmd,.rmd"
                          className="hidden"
                          onChange={e => {
                            const f = e.target.files?.[0];
                            if (f) handleManuscriptFile(f);
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setManuscriptText(SAMPLE_MANUSCRIPT);
                          setManuscriptFilename(null);
                        }}
                        className="inline-flex h-8 items-center rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs font-medium text-[var(--muted)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
                      >
                        Sample
                      </button>
                    </div>
                  </div>

                  <div
                    onDragOver={e => {
                      e.preventDefault();
                      setDraggingManuscript(true);
                    }}
                    onDragLeave={() => setDraggingManuscript(false)}
                    onDrop={e => {
                      e.preventDefault();
                      setDraggingManuscript(false);
                      const f = e.dataTransfer.files?.[0];
                      if (f) handleManuscriptFile(f);
                    }}
                    className={`rounded-md border transition-colors ${
                      draggingManuscript
                        ? "border-[var(--accent)] bg-[var(--accent-subtle)]"
                        : "border-[var(--border)] bg-[var(--bg)]"
                    }`}
                  >
                    <textarea
                      value={manuscriptText}
                      onChange={e => setManuscriptText(e.target.value)}
                      rows={13}
                      placeholder="Paste or drop a .tex, .md, or .txt manuscript here…"
                      className="w-full resize-y bg-transparent p-3 font-mono text-[11.5px] leading-relaxed text-[var(--ink)] outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
                    <span className="truncate font-mono">
                      {manuscriptFilename ? manuscriptFilename : "Direct text buffer"}
                    </span>
                    <div className="flex items-center gap-2 font-mono tabular-nums">
                      <span>{flightReport.bodyWords.toLocaleString()} words</span>
                      {flightReport.abstractWords > 0 && <span>· abs {flightReport.abstractWords}</span>}
                      <span>· {findings.length} keys</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5">
                    <label htmlFor="target-journal-select" className="text-[11px] font-medium text-[var(--muted)]">
                      Target Journal Budget
                    </label>
                    <select
                      id="target-journal-select"
                      value={targetJournal}
                      onChange={e => setTargetJournal(e.target.value)}
                      className="h-7 rounded border border-[var(--border)] bg-[var(--bg)] px-2 text-[11.5px] text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    >
                      <option value="">None (counts only)</option>
                      {SUBMISSION_JOURNALS.map(j => (
                        <option key={j.key} value={j.key}>
                          {j.name} (≤{j.maxBodyWords.toLocaleString()}w, ≤{j.maxReferences} refs)
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Tabular Audit Ledger */}
              <div className="lg:col-span-3">
                <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <h3 className="text-xs font-semibold text-[var(--ink)]">Citation Audit Ledger</h3>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11.5px] text-[var(--muted)]">
                        <input
                          type="checkbox"
                          checked={problemsOnly}
                          onChange={e => setProblemsOnly(e.target.checked)}
                          className="rounded"
                        />
                        <span>Flagged only</span>
                      </label>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={findings.length === 0}
                        onClick={async () => {
                          const lines = [
                            "| Citekey | Count | Status | Publication |",
                            "| --- | ---: | --- | --- |",
                            ...findings.map(
                              f =>
                                `| \`${f.citekey}\` | ${f.count} | ${f.status} | ${f.publication ? `${f.publication.title} (${f.publication.year ?? "n.d."})` : "Not in library"} |`
                            ),
                          ].join("\n");
                          await copyPlainText(lines);
                          onToast("Copied Markdown citation audit report.");
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)] disabled:opacity-50"
                      >
                        <Copy className="h-3.5 w-3.5 text-[var(--muted)]" />
                        <span>Copy Report</span>
                      </button>
                      <button
                        type="button"
                        disabled={findings.every(f => !f.publication)}
                        onClick={() => {
                          const matchedPubs = findings
                            .map(f => f.publication)
                            .filter((p): p is Publication => Boolean(p));
                          const bib = matchedPubs.map(p => formatCitation(p, "BibTeX")).join("\n\n");
                          downloadTextFile("manuscript-cited.bib", bib);
                          onToast(`Exported ${matchedPubs.length} cited BibTeX entries.`);
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--accent)] px-2.5 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Cited .bib</span>
                      </button>
                    </div>
                  </div>

                  {visibleFindings.length === 0 ? (
                    <div className="p-10 text-center text-xs text-[var(--muted)]">
                      {findings.length === 0
                        ? "No citation keys found. Paste LaTeX \\cite{key} or Pandoc [@key] citations to run the audit."
                        : "Zero flagged citation issues in this manuscript."}
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="bg-[var(--surface-alt)] text-[11px] text-[var(--muted)]">
                          <tr>
                            <th className="px-3.5 py-2 font-semibold">Citekey</th>
                            <th className="w-16 px-3 py-2 text-right font-semibold">Uses</th>
                            <th className="w-36 px-3 py-2 font-semibold">Status</th>
                            <th className="px-3 py-2 font-semibold">Matched Publication &amp; Notes</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border)]">
                          {visibleFindings.map(finding => (
                            <tr key={finding.citekey} className="hover:bg-[var(--surface-alt)]/50">
                              <td className="px-3.5 py-2.5 font-mono text-[11.5px] font-medium text-[var(--ink)]">
                                {finding.citekey}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--muted)]">
                                {finding.count}
                              </td>
                              <td className="px-3 py-2.5">
                                <FindingStatusPill status={finding.status} />
                              </td>
                              <td className="px-3 py-2.5">
                                {finding.publication ? (
                                  <div>
                                    <p className="line-clamp-1 font-medium text-[var(--ink)]">
                                      {finding.publication.title}
                                    </p>
                                    <p className="mt-0.5 text-[11px] text-[var(--muted)]">
                                      {finding.publication.authors} ({finding.publication.year ?? "n.d."})
                                      {finding.publication.integrityNote && finding.status !== "matched"
                                        ? ` — ${finding.publication.integrityNote}`
                                        : ""}
                                    </p>
                                  </div>
                                ) : (
                                  <span className="text-[11.5px] text-[var(--warn)]">
                                    Key not present in local library. Resolve DOI or import bibliography.
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Pre-Submission Flight-Check: statcheck + Cross-Refs + Journal Compliance */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
              {/* statcheck Statistical Consistency Auditor */}
              <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)] lg:col-span-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-2.5">
                  <div>
                    <h3 className="text-xs font-semibold text-[var(--ink)]">
                      Statistical Reporting Audit (statcheck)
                    </h3>
                    <p className="text-[11px] text-[var(--muted)]">
                      Recomputes exact <em>p</em>-values for inline <code>t(df)</code>, <code>F(df1,df2)</code>, <code>r(df)</code>, <code>&chi;&sup2;(df)</code>, and <code>z</code> tests (Nuijten et al. 2016)
                    </p>
                  </div>
                  <span className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[var(--ink)]">
                    {flightReport.statFindings.length} {flightReport.statFindings.length === 1 ? "test" : "tests"}
                  </span>
                </div>

                {flightReport.statFindings.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[var(--muted)]">
                    No inline APA/journal statistical results detected (e.g. <code className="font-mono">t(28) = 2.41, p = 0.023</code> or <code className="font-mono">F(2, 45) = 4.12, p = 0.023</code>).
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="bg-[var(--surface-alt)] text-[11px] text-[var(--muted)]">
                        <tr>
                          <th className="w-12 px-3 py-2 font-semibold">Line</th>
                          <th className="px-3 py-2 font-semibold">Reported Test</th>
                          <th className="w-24 px-3 py-2 text-right font-semibold">Exact p</th>
                          <th className="w-32 px-3 py-2 font-semibold">Verdict</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        {flightReport.statFindings.map((sf, idx) => (
                          <tr key={`${sf.line}-${idx}`} className="hover:bg-[var(--surface-alt)]/50">
                            <td className="px-3 py-2 font-mono text-[11px] tabular-nums text-[var(--muted)]">
                              L{sf.line}
                            </td>
                            <td className="px-3 py-2 font-mono text-[11.5px] text-[var(--ink)]">
                              {sf.rawExcerpt}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-[11.5px] tabular-nums text-[var(--ink)]">
                              {sf.computedP < 0.0001 ? sf.computedP.toExponential(2) : sf.computedP.toFixed(4)}
                            </td>
                            <td className="px-3 py-2">
                              {sf.status === "consistent" ? (
                                <span className="inline-flex items-center rounded bg-[var(--ok-subtle)] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--ok)]">
                                  Consistent
                                </span>
                              ) : sf.status === "decisionError" ? (
                                <span className="inline-flex items-center rounded bg-[var(--danger-subtle)] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--danger)]">
                                  DECISION ERROR
                                </span>
                              ) : (
                                <span className="inline-flex items-center rounded bg-[var(--warn-subtle)] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--warn)]">
                                  Inconsistency
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Structural Integrity, Draft Leaks & Journal Compliance */}
              <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 lg:col-span-2">
                <h3 className="text-xs font-semibold text-[var(--ink)]">
                  Desk-Reject &amp; Compliance Checks
                </h3>

                {flightReport.journalWarnings.length > 0 && (
                  <div className="space-y-1 rounded-md border border-[var(--warn)]/30 bg-[var(--warn-subtle)] p-2.5 text-[11.5px] text-[var(--warn)]">
                    {flightReport.journalWarnings.map((w, i) => (
                      <p key={i} className="font-medium">
                        • {w}
                      </p>
                    ))}
                  </div>
                )}

                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between border-b border-[var(--border)] pb-1.5">
                    <span className="text-[var(--muted)]">Undefined \ref{"{...}"}</span>
                    <span
                      className={`font-mono text-[11.5px] ${
                        flightReport.undefinedRefs.length > 0 ? "font-semibold text-[var(--danger)]" : "text-[var(--ok)]"
                      }`}
                    >
                      {flightReport.undefinedRefs.length > 0
                        ? flightReport.undefinedRefs.join(", ")
                        : "0 (clean)"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-b border-[var(--border)] pb-1.5">
                    <span className="text-[var(--muted)]">Figure / Table gaps</span>
                    <span
                      className={`font-mono text-[11.5px] ${
                        flightReport.figureGaps.length + flightReport.tableGaps.length > 0
                          ? "font-semibold text-[var(--warn)]"
                          : "text-[var(--ok)]"
                      }`}
                    >
                      {flightReport.figureGaps.length + flightReport.tableGaps.length > 0
                        ? [...flightReport.figureGaps, ...flightReport.tableGaps].length + " gap(s)"
                        : "Continuous"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-b border-[var(--border)] pb-1.5">
                    <span className="text-[var(--muted)]">Draft leaks (TODO / ??)</span>
                    <span
                      className={`font-mono text-[11.5px] ${
                        flightReport.draftMarkers.length > 0 ? "font-semibold text-[var(--danger)]" : "text-[var(--ok)]"
                      }`}
                    >
                      {flightReport.draftMarkers.length > 0
                        ? flightReport.draftMarkers.map(d => `L${d.line}:${d.marker}`).join(", ")
                        : "0 (clean)"}
                    </span>
                  </div>
                </div>

                {(flightReport.figureGaps.length > 0 || flightReport.tableGaps.length > 0) && (
                  <ul className="space-y-0.5 text-[11px] text-[var(--warn)]">
                    {[...flightReport.figureGaps, ...flightReport.tableGaps].map((g, i) => (
                      <li key={i}>• {g}</li>
                    ))}
                  </ul>
                )}

                <div className="pt-1">
                  <div className="mb-1.5 text-[11px] font-semibold text-[var(--muted)]">
                    Mandatory Journal Statements
                  </div>
                  <div className="space-y-1">
                    {flightReport.complianceChecks.map(c => (
                      <div key={c.label} className="flex items-center justify-between text-[11.5px]">
                        <span className="text-[var(--ink)]">{c.label}</span>
                        <span
                          className={`font-mono text-[10.5px] font-semibold ${
                            c.present ? "text-[var(--ok)]" : "text-[var(--muted)]"
                          }`}
                        >
                          {c.present ? "FOUND" : "MISSING"}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Double-Blind Anonymization Audit */}
                <div className="border-t border-[var(--border)] pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11.5px] font-semibold text-[var(--ink)]">
                      <input
                        type="checkbox"
                        checked={doubleBlindMode}
                        onChange={e => setDoubleBlindMode(e.target.checked)}
                        className="rounded"
                      />
                      <span>Double-Blind Anonymity Audit</span>
                    </label>
                    {doubleBlindMode && (
                      <span
                        className={`font-mono text-[10.5px] font-semibold ${
                          blindLeaks.length > 0 ? "text-[var(--danger)]" : "text-[var(--ok)]"
                        }`}
                      >
                        {blindLeaks.length > 0 ? `${blindLeaks.length} LEAK(S)` : "CLEAN"}
                      </span>
                    )}
                  </div>
                  {doubleBlindMode && (
                    <div className="mt-2 space-y-2">
                      <input
                        type="text"
                        value={blindDenyInput}
                        onChange={e => setBlindDenyInput(e.target.value)}
                        placeholder="Optional author/lab deny terms (comma-separated)…"
                        className="w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[11px] text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                      />
                      {blindLeaks.length > 0 ? (
                        <div className="max-h-36 space-y-1 overflow-y-auto rounded border border-[var(--danger)]/30 bg-[var(--danger-subtle)] p-2 text-[11px]">
                          {blindLeaks.map((lk, i) => (
                            <div key={`${lk.line}-${i}`} className="text-[var(--danger)]">
                              <span className="font-mono font-semibold">L{lk.line}</span> [{lk.category}]:{" "}
                              <span className="font-mono">{lk.matched}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11px] text-[var(--ok)]">
                          Zero self-identifying phrases, emails, ORCIDs, acknowledgments, or non-anonymous repo URLs detected.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* TAB 2: MULTI-FORMAT IMPORT, 8-STYLE QUICK CITE & LIVE .BIB SYNC  */}
        {/* ================================================================ */}
        {activeTab === "citations" && (
          <div className="mx-auto max-w-6xl space-y-5">
            {/* Row 1: 8-Style Quick Cite + Full Library Export Suite */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
              {/* 8-Style Quick Cite */}
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3.5 lg:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-[var(--ink)]">
                      8-Style Scholarly Quick Cite
                    </h3>
                    <p className="text-[11px] text-[var(--muted)]">
                      Format a single paper or your entire library with rich HTML italics preservation
                    </p>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--ink)]">
                    <input
                      type="checkbox"
                      checked={citeAllLibrary}
                      onChange={e => setCiteAllLibrary(e.target.checked)}
                      className="rounded"
                    />
                    <span className="tabular-nums">All papers ({publications.length})</span>
                  </label>
                </div>

                {!citeAllLibrary && (
                  <select
                    value={activeCitePub?.id ?? ""}
                    onChange={e => setSelectedCitePubID(e.target.value)}
                    aria-label="Select publication to cite"
                    className="h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  >
                    {publications.length === 0 ? (
                      <option value="">No publications in library</option>
                    ) : (
                      publications.map(p => (
                        <option key={p.id} value={p.id}>
                          [{p.citekey}] {p.title} ({p.year ?? "n.d."})
                        </option>
                      ))
                    )}
                  </select>
                )}

                {/* 8 Style Selector Pills */}
                <div className="flex flex-wrap gap-1.5">
                  {CITATION_STYLES.map(style => (
                    <button
                      key={style}
                      type="button"
                      onClick={() => setCitationStyle(style)}
                      className={`h-8 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                        citationStyle === style
                          ? "border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent)]"
                          : "border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
                      }`}
                    >
                      {style}
                    </button>
                  ))}
                </div>

                {/* Live Rendered Citation Box */}
                <div className="max-h-[210px] overflow-y-auto rounded-md border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs leading-relaxed text-[var(--ink)]">
                  {targetCitePubs.length === 0 ? (
                    <span className="text-[var(--muted)]">Add or select a publication to preview formatted citations.</span>
                  ) : citationStyle === "BibTeX" ? (
                    <pre className="whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed">
                      {formattedPlain}
                    </pre>
                  ) : (
                    <div
                      className="space-y-2.5 [&_em]:italic"
                      dangerouslySetInnerHTML={{ __html: formattedHTML }}
                    />
                  )}
                </div>

                {/* Copy Plain, Copy Rich HTML & Journal Club Brief */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={targetCitePubs.length === 0}
                    onClick={async () => {
                      await copyPlainText(formattedPlain);
                      onToast(`Copied ${citationStyle} plain text.`);
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Plain</span>
                  </button>
                  <button
                    type="button"
                    disabled={targetCitePubs.length === 0}
                    onClick={async () => {
                      await copyRichHTML(formattedHTML, formattedPlain);
                      onToast(`Copied ${citationStyle} rich HTML (italics preserved).`);
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)] disabled:opacity-50"
                  >
                    <FileCode2 className="h-3.5 w-3.5 text-[var(--muted)]" />
                    <span>Copy Rich HTML</span>
                  </button>
                  {activeCitePub && !citeAllLibrary && (
                    <button
                      type="button"
                      onClick={() => {
                        const brief = exportJournalClubBrief(activeCitePub);
                        downloadTextFile(`${activeCitePub.citekey}-journal-club.md`, brief, "text/markdown;charset=utf-8");
                        onToast(`Downloaded Journal Club brief for ${activeCitePub.citekey}.`);
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)]"
                    >
                      <FileText className="h-3.5 w-3.5 text-[var(--muted)]" />
                      <span>Journal Club Brief (.md)</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Full Library Export + Live .bib Sync on Disk */}
              <div className="space-y-4">
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
                  <div>
                    <h3 className="text-xs font-semibold text-[var(--ink)]">Full Library Export</h3>
                    <p className="text-[11px] tabular-nums text-[var(--muted)]">
                      Export all {publications.length} publications in standard scholarly formats
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <ExportActionButton
                      icon={<FileCode2 className="h-3.5 w-3.5" />}
                      label="BibTeX (.bib)"
                      disabled={publications.length === 0}
                      onClick={() => {
                        downloadTextFile("scientifica-library.bib", fullLibraryBibTeX);
                        onToast(`Exported ${publications.length} BibTeX records.`);
                      }}
                    />
                    <ExportActionButton
                      icon={<FileText className="h-3.5 w-3.5" />}
                      label="RIS (.ris)"
                      disabled={publications.length === 0}
                      onClick={() => {
                        downloadTextFile("scientifica-library.ris", exportRIS(publications));
                        onToast(`Exported ${publications.length} RIS records.`);
                      }}
                    />
                    <ExportActionButton
                      icon={<FileCode2 className="h-3.5 w-3.5" />}
                      label="CSL-JSON"
                      disabled={publications.length === 0}
                      onClick={() => {
                        downloadTextFile(
                          "scientifica-library.csl.json",
                          exportCSLJSON(publications),
                          "application/json;charset=utf-8"
                        );
                        onToast(`Exported ${publications.length} CSL-JSON records.`);
                      }}
                    />
                    <ExportActionButton
                      icon={<Layers className="h-3.5 w-3.5" />}
                      label="Evidence LaTeX"
                      disabled={publications.length === 0}
                      onClick={() => {
                        downloadTextFile("scientifica-evidence-matrix.tex", exportEvidenceLaTeX(publications));
                        onToast("Exported booktabs Evidence Matrix LaTeX table.");
                      }}
                    />
                    <ExportActionButton
                      icon={<FileSpreadsheet className="h-3.5 w-3.5" />}
                      label="Evidence CSV"
                      disabled={publications.length === 0}
                      onClick={() => {
                        downloadTextFile(
                          "scientifica-evidence-matrix.csv",
                          exportEvidenceCSV(publications),
                          "text/csv;charset=utf-8"
                        );
                        onToast("Exported Evidence Matrix CSV.");
                      }}
                    />
                    <ExportActionButton
                      icon={<FileText className="h-3.5 w-3.5" />}
                      label="Evidence MD"
                      disabled={publications.length === 0}
                      onClick={() => {
                        downloadTextFile(
                          "scientifica-evidence-matrix.md",
                          exportEvidenceMarkdown(publications),
                          "text/markdown;charset=utf-8"
                        );
                        onToast("Exported Evidence Matrix Markdown.");
                      }}
                    />
                  </div>
                </div>

                {/* Live .bib Sync on Disk */}
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-semibold text-[var(--ink)]">Live .bib Sync on Disk</h3>
                      <p className="mt-0.5 text-[11px] text-[var(--muted)]">
                        Keep a local Overleaf / TeX bibliography file continuously synchronized
                      </p>
                    </div>
                    <HardDrive className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                  </div>

                  <div className="flex items-center justify-between rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[11px]">
                    <span className="text-[var(--muted)]">Browser Support</span>
                    <span
                      className={`font-mono font-medium ${
                        fsAccessSupported ? "text-[var(--ok)]" : "text-[var(--warn)]"
                      }`}
                    >
                      {fsAccessSupported ? "File System Access Ready" : "Not Supported"}
                    </span>
                  </div>

                  {bibFileHandle ? (
                    <div className="space-y-2.5">
                      <div className="rounded-md border border-[var(--ok)]/30 bg-[var(--ok-subtle)] px-2.5 py-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-mono font-semibold text-[var(--ok)]">
                            {bibFileHandle.name}
                          </span>
                          {lastSyncedAt && (
                            <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-[var(--ok)]">
                              Synced {lastSyncedAt}
                            </span>
                          )}
                        </div>
                      </div>
                      <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--ink)]">
                        <input
                          type="checkbox"
                          checked={autoSyncBib}
                          onChange={e => setAutoSyncBib(e.target.checked)}
                          className="rounded"
                        />
                        <span>Auto-sync whenever library updates</span>
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={syncingBib}
                          onClick={() => writeLiveBib(bibFileHandle, fullLibraryBibTeX)}
                          className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md bg-[var(--accent)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${syncingBib ? "animate-spin" : ""}`} />
                          <span>Sync Now</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setBibFileHandle(null);
                            setLastSyncedAt(null);
                            onToast("Unlinked live .bib file.");
                          }}
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs font-medium text-[var(--muted)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
                        >
                          <Unlink className="h-3.5 w-3.5" />
                          <span>Unlink</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <button
                        type="button"
                        disabled={!fsAccessSupported}
                        onClick={handleLinkLiveBib}
                        className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-md bg-[var(--accent)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                        <span>Link Live .bib File on Disk</span>
                      </button>
                      {!fsAccessSupported && (
                        <p className="text-[11px] leading-relaxed text-[var(--muted)]">
                          Requires Chrome, Edge, or Brave with the File System Access API. Use BibTeX (.bib) export above on Safari or Firefox.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Row 2: Multi-Format Importer (.bib, .ris, CSL-JSON) */}
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-[var(--ink)]">
                    Multi-Format Bibliography Importer (.bib, .ris, CSL-JSON)
                  </h3>
                  <p className="text-[11px] text-[var(--muted)]">
                    Drop or paste structured bibliography files from Zotero, JabRef, EndNote, PubMed, or Crossref
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={importFormat}
                    onChange={e => setImportFormat(e.target.value as "auto" | "bibtex" | "ris" | "csljson")}
                    aria-label="Import format"
                    className="h-8 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  >
                    <option value="auto">Auto-detect ({resolvedImportFormat.toUpperCase()})</option>
                    <option value="bibtex">BibTeX (.bib)</option>
                    <option value="ris">RIS (.ris)</option>
                    <option value="csljson">CSL-JSON (.json)</option>
                  </select>
                  <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)]">
                    <Upload className="h-3.5 w-3.5 text-[var(--muted)]" />
                    <span>Choose File</span>
                    <input
                      type="file"
                      accept=".bib,.ris,.json,.txt"
                      className="hidden"
                      onChange={e => {
                        const f = e.target.files?.[0];
                        if (f) handleImportFile(f);
                      }}
                    />
                  </label>
                </div>
              </div>

              <div
                onDragOver={e => {
                  e.preventDefault();
                  setDraggingImport(true);
                }}
                onDragLeave={() => setDraggingImport(false)}
                onDrop={e => {
                  e.preventDefault();
                  setDraggingImport(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) handleImportFile(f);
                }}
                className={`rounded-md border transition-colors ${
                  draggingImport
                    ? "border-[var(--accent)] bg-[var(--accent-subtle)]"
                    : "border-[var(--border)] bg-[var(--bg)]"
                }`}
              >
                <textarea
                  value={importRaw}
                  onChange={e => setImportRaw(e.target.value)}
                  rows={6}
                  placeholder="Drop a .bib, .ris, or CSL-JSON file here, or paste entries directly…"
                  className="w-full resize-y bg-transparent p-3 font-mono text-[11.5px] leading-relaxed text-[var(--ink)] outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 font-mono text-[11px] tabular-nums text-[var(--ink)]">
                    Parsed {parsedImportPubs.length} {parsedImportPubs.length === 1 ? "publication" : "publications"}
                  </span>
                  {importFilename && (
                    <span className="truncate font-mono text-[11px] text-[var(--muted)]">{importFilename}</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {importRaw && (
                    <button
                      type="button"
                      onClick={() => {
                        setImportRaw("");
                        setImportFilename(undefined);
                      }}
                      className="inline-flex h-8 items-center rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)]"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={parsedImportPubs.length === 0}
                    onClick={() => {
                      onImportPublications(parsedImportPubs);
                      onToast(
                        `Imported ${parsedImportPubs.length} ${parsedImportPubs.length === 1 ? "publication" : "publications"} into local library.`
                      );
                      setImportRaw("");
                      setImportFilename(undefined);
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Import into Library</span>
                  </button>
                </div>
              </div>

              {parsedImportPubs.length > 0 && (
                <div className="max-h-[160px] divide-y divide-[var(--border)] overflow-y-auto rounded-md border border-[var(--border)] bg-[var(--bg)]">
                  {parsedImportPubs.slice(0, 12).map(p => (
                    <div key={p.id} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-[var(--ink)]">{p.title}</p>
                        <p className="truncate text-[11px] text-[var(--muted)]">{p.authors}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] tabular-nums text-[var(--muted)]">
                        <span className="text-[var(--accent)]">{p.citekey}</span>
                        <span>{p.year ?? "n.d."}</span>
                      </div>
                    </div>
                  ))}
                  {parsedImportPubs.length > 12 && (
                    <div className="px-3 py-1.5 text-center font-mono text-[11px] tabular-nums text-[var(--muted)]">
                      +{parsedImportPubs.length - 12} more entries ready
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* TAB 3: LOSSLESS DUPLICATE DETECTOR & MERGER                      */}
        {/* ================================================================ */}
        {activeTab === "duplicates" && (
          <div className="mx-auto max-w-5xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 font-mono tabular-nums text-[var(--ink)]">
                  Library {publications.length}
                </span>
                <span
                  className={`rounded-md px-2.5 py-1 font-mono font-medium tabular-nums ${
                    duplicateGroups.length > 0
                      ? "bg-[var(--warn-subtle)] text-[var(--warn)]"
                      : "bg-[var(--ok-subtle)] text-[var(--ok)]"
                  }`}
                >
                  {duplicateGroups.length} duplicate {duplicateGroups.length === 1 ? "group" : "groups"}
                </span>
                {redundantCount > 0 && (
                  <span className="font-mono text-[11.5px] tabular-nums text-[var(--muted)]">
                    {redundantCount} redundant {redundantCount === 1 ? "record" : "records"}
                  </span>
                )}
              </div>
              {duplicateGroups.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    for (const g of duplicateGroups) {
                      handleMergeGroup(g);
                    }
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
                >
                  <GitMerge className="h-3.5 w-3.5" />
                  <span>Merge All Groups</span>
                </button>
              )}
            </div>

            {duplicateGroups.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-6 py-14 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--ok)]/30 bg-[var(--ok-subtle)] text-[var(--ok)]">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <p className="mt-3 text-sm font-semibold text-[var(--ink)]">No duplicates detected</p>
                <p className="mt-1 max-w-md text-xs leading-relaxed text-[var(--muted)]">
                  Scanned all <span className="font-mono tabular-nums">{publications.length}</span> publications by normalized DOI, arXiv ID, and normalized title.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {duplicateGroups.map(group => {
                  const selectedPrimaryID =
                    primaryByGroupKey[group.key] ?? pickBestPrimaryID(group.publications);
                  const reasonShort = summarizeDuplicateReason(group);

                  return (
                    <div
                      key={group.key}
                      className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md bg-[var(--accent-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                            {reasonShort}
                          </span>
                          <span className="font-mono text-[11px] text-[var(--muted)]">{group.reason}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleMergeGroup(group)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
                        >
                          <GitMerge className="h-3.5 w-3.5" />
                          <span>Merge Losslessly</span>
                        </button>
                      </div>

                      <div className="divide-y divide-[var(--border)]">
                        {group.publications.map(pub => {
                          const isPrimary = pub.id === selectedPrimaryID;
                          return (
                            <label
                              key={pub.id}
                              className={`flex cursor-pointer items-start gap-3 px-4 py-3 transition-colors ${
                                isPrimary ? "bg-[var(--accent-subtle)]/60" : "hover:bg-[var(--surface-alt)]/50"
                              }`}
                            >
                              <input
                                type="radio"
                                name={`primary-${group.key}`}
                                checked={isPrimary}
                                onChange={() =>
                                  setPrimaryByGroupKey(prev => ({ ...prev, [group.key]: pub.id }))
                                }
                                className="mt-0.5"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-[var(--ink)]">{pub.title}</span>
                                  <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
                                    {isPrimary && (
                                      <span className="rounded bg-[var(--accent)] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                                        Primary
                                      </span>
                                    )}
                                    <span className="text-[var(--accent)]">{pub.citekey}</span>
                                    <span className="text-[var(--muted)]">{pub.year ?? "n.d."}</span>
                                  </div>
                                </div>
                                <p className="mt-0.5 truncate text-[11.5px] text-[var(--muted)]">
                                  {pub.authors}
                                </p>
                                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-[var(--muted)]">
                                  {pub.venue && (
                                    <span className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5">
                                      {pub.venue}
                                    </span>
                                  )}
                                  {pub.doi && (
                                    <span className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 font-mono">
                                      DOI: {pub.doi}
                                    </span>
                                  )}
                                  {pub.arxivID && (
                                    <span className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 font-mono">
                                      arXiv: {pub.arxivID}
                                    </span>
                                  )}
                                  {pub.hasLocalPDF && (
                                    <span className="rounded bg-[var(--ok-subtle)] px-1.5 py-0.5 font-medium text-[var(--ok)]">
                                      Local PDF
                                    </span>
                                  )}
                                  {pub.tags.length > 0 && (
                                    <span className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 font-mono tabular-nums">
                                      {pub.tags.length} {pub.tags.length === 1 ? "tag" : "tags"}
                                    </span>
                                  )}
                                  {pub.notes.trim().length > 0 && (
                                    <span className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5">
                                      Has notes
                                    </span>
                                  )}
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>

                      <div className="border-t border-[var(--border)] bg-[var(--bg)] px-4 py-2 text-[11px] text-[var(--muted)]">
                        Lossless merge preserves all unique tags, notes, richest evidence matrix cells, PDF attachment flags, and highest integrity alert severity.
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ================================================================ */}
        {/* TAB 4: ANSI/NISO Z39.104-2022 CRediT AUTHOR CONTRIBUTIONS MATRIX */}
        {/* ================================================================ */}
        {activeTab === "credit" && (
          <div className="mx-auto max-w-6xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
              <div>
                <h3 className="text-xs font-semibold text-[var(--ink)]">
                  CRediT 14-Role Author Contributions (ANSI/NISO Z39.104-2022)
                </h3>
                <p className="text-[11px] text-[var(--muted)]">
                  Click any cell to cycle contribution degree: — &rarr; Lead &rarr; Equal &rarr; Supporting. Required by Nature, Science, Cell, Elsevier, and PLOS.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setCreditAuthors(prev => [
                      ...prev,
                      { id: crypto.randomUUID(), name: `Coauthor ${prev.length + 1}`, orcid: "", roles: {} },
                    ])
                  }
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Co-Author</span>
                </button>
                <button
                  type="button"
                  disabled={!creditProse}
                  onClick={async () => {
                    await copyPlainText(creditProse);
                    onToast("Copied CRediT prose statement.");
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)] disabled:opacity-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy Prose</span>
                </button>
                <button
                  type="button"
                  disabled={!creditProse}
                  onClick={async () => {
                    await copyPlainText(creditLaTeX);
                    onToast("Copied CRediT LaTeX section.");
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  <FileCode2 className="h-3.5 w-3.5" />
                  <span>Copy LaTeX</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface)]">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-[var(--surface-alt)] text-[11px] text-[var(--muted)]">
                  <tr>
                    <th className="min-w-[200px] border-b border-[var(--border)] px-3 py-2 font-semibold">
                      CRediT Role
                    </th>
                    {creditAuthors.map(author => (
                      <th
                        key={author.id}
                        className="min-w-[160px] border-b border-l border-[var(--border)] px-2.5 py-2 font-normal"
                      >
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            value={author.name}
                            onChange={e =>
                              setCreditAuthors(prev =>
                                prev.map(a => (a.id === author.id ? { ...a, name: e.target.value } : a))
                              )
                            }
                            aria-label="Author name"
                            className="w-full rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-1 text-xs font-semibold text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                          />
                          {creditAuthors.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setCreditAuthors(prev => prev.filter(a => a.id !== author.id))}
                              title="Remove co-author"
                              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--danger-subtle)] hover:text-[var(--danger)]"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          value={author.orcid}
                          onChange={e =>
                            setCreditAuthors(prev =>
                              prev.map(a => (a.id === author.id ? { ...a, orcid: e.target.value } : a))
                            )
                          }
                          placeholder="ORCID (optional)"
                          aria-label="Author ORCID"
                          className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--muted)] outline-none focus:border-[var(--accent)]"
                        />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {CREDIT_ROLES.map(role => (
                    <tr key={role} className="hover:bg-[var(--surface-alt)]/40">
                      <td className="px-3 py-1.5 font-medium text-[var(--ink)]">{role}</td>
                      {creditAuthors.map(author => {
                        const deg = author.roles[role];
                        return (
                          <td
                            key={`${author.id}-${role}`}
                            className="border-l border-[var(--border)] px-2 py-1 text-center"
                          >
                            <button
                              type="button"
                              onClick={() => cycleCreditRole(author.id, role)}
                              className={`w-full rounded px-2 py-1 font-mono text-[11px] font-medium transition-colors ${
                                deg === "Lead"
                                  ? "bg-[var(--accent)] text-white"
                                  : deg === "Equal"
                                    ? "bg-[var(--accent-subtle)] text-[var(--accent)]"
                                    : deg === "Supporting"
                                      ? "bg-[var(--surface-alt)] text-[var(--ink)]"
                                      : "text-[var(--muted)] hover:bg-[var(--surface-alt)]"
                              }`}
                            >
                              {deg ?? "—"}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Journal Prose Preview
                </div>
                <p className="font-serif text-[13px] leading-relaxed text-[var(--ink)]">
                  {creditProse || "Assign at least one CRediT role above."}
                </p>
              </div>
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  LaTeX Output
                </div>
                <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-[var(--ink)]">
                  {creditLaTeX}
                </pre>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// MARK: - Compact Studio Primitives

function SummaryMetricCard({
  label,
  value,
  tone,
  detail,
}: {
  label: string;
  value: number;
  tone: "ok" | "warn" | "danger" | "accent" | "neutral";
  detail: string;
}) {
  const toneClass =
    tone === "ok"
      ? "text-[var(--ok)]"
      : tone === "warn"
        ? "text-[var(--warn)]"
        : tone === "danger"
          ? "text-[var(--danger)]"
          : tone === "accent"
            ? "text-[var(--accent)]"
            : "text-[var(--ink)]";

  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-3">
      <div className="text-[11px] font-medium text-[var(--muted)]">{label}</div>
      <div className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${toneClass}`}>{value}</div>
      <div className="mt-0.5 text-[11px] text-[var(--muted)]">{detail}</div>
    </div>
  );
}

function FindingStatusPill({ status }: { status: ManuscriptCitationFinding["status"] }) {
  if (status === "retracted") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-[var(--danger-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--danger)]">
        <ShieldAlert className="h-3 w-3" />
        <span>Retracted</span>
      </span>
    );
  }
  if (status === "missing") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-[var(--warn-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--warn)]">
        <AlertTriangle className="h-3 w-3" />
        <span>Missing</span>
      </span>
    );
  }
  if (status === "preprintUpgrade") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
        <BookOpen className="h-3 w-3" />
        <span>Preprint Upgraded</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-[var(--ok-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ok)]">
      <CheckCircle2 className="h-3 w-3" />
      <span>Matched</span>
    </span>
  );
}

function ExportActionButton({
  icon,
  label,
  disabled,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)] disabled:opacity-50"
    >
      <span className="text-[var(--muted)]">{icon}</span>
      <span className="truncate">{label}</span>
    </button>
  );
}
