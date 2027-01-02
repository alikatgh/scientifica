/// <reference types="vite/client" />
// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Scientifica PDF Studio Reader — High-DPI PDF.js canvas reader with macOS PDFReaderView parity.

import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { acquireScreenWakeLock } from "../services/platformApis";
import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookmarkPlus,
  BookOpen,
  Camera,
  Check,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Circle,
  Columns2,
  Copy,
  Download,
  Eraser,
  EyeOff,
  File as FileIcon,
  FileDown,
  FileText,
  GitCompare,
  Grid2X2,
  Hand,
  Highlighter,
  Info,
  Layers,
  Loader2,
  Lock,
  Maximize2,
  MessageSquare,
  Minus,
  Moon,
  MoreHorizontal,
  MousePointer2,
  Network,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  PenLine,
  PenTool,
  Pin,
  PinOff,
  Plus,
  Printer,
  Quote,
  RectangleHorizontal,
  Redo2,
  RotateCcw,
  RotateCw,
  Ruler,
  ScanText,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Square,
  Stamp,
  Strikethrough,
  Sun,
  Table2,
  Trash2,
  Type,
  Underline,
  Undo2,
  Upload,
  Volume2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { FulltextIndexedPaper, Publication } from "../engines/types";
import { auditPdfPages, extractAcronymGlossary } from "../engines/manuscriptEngine";
import {
  downloadOpenAccessPDF,
  formatByteSize,
  resolveDOIorArxiv,
  searchResultToPublication,
  searchScientificLiterature,
  type AIStagedContextItem,
  type PDFDownloadProgress,
} from "../services/network";
import { downloadTextFile, loadPDFBlob } from "../services/storage";
import {
  MARKUP_COLORS,
  MARKUP_COLOR_LIST,
  STAMP_PRESETS,
  exportAnnotationsXfdf,
  exportRefereeSummaryMarkdown,
  importAnnotationsXfdf,
  loadPageAnnotations,
  loadPdfBookmarks,
  loadReaderViewState,
  loadSavedSignatures,
  savePageAnnotations,
  savePdfBookmarks,
  saveReaderViewState,
  type MarkupColor,
  type MarkupTool,
  type NormPoint,
  type NormRect,
  type PageAnnotation,
  type PdfBookmark,
  type SavedSignature,
  type ScaleCalibration,
  type StampPreset,
} from "./pdf/pdfAnnotations";
import type { DocumentToolTab } from "./pdf/PDFDocumentToolsModal";

const PDFDiffModal = lazy(() => import("./pdf/PDFDiffModal").then(m => ({ default: m.PDFDiffModal })));
const PDFDocumentToolsModal = lazy(() =>
  import("./pdf/PDFDocumentToolsModal").then(m => ({ default: m.PDFDocumentToolsModal }))
);
const PDFOrganizeModal = lazy(() =>
  import("./pdf/PDFOrganizeModal").then(m => ({ default: m.PDFOrganizeModal }))
);
const PDFSignatureModal = lazy(() =>
  import("./pdf/PDFSignatureModal").then(m => ({ default: m.PDFSignatureModal }))
);
const CitationKnowledgeGraph = lazy(() =>
  import("./CitationKnowledgeGraph").then(m => ({ default: m.CitationKnowledgeGraph }))
);
import type { PageOperation } from "./pdf/pdfExporter";
import {
  autoDetectPdfHeadings,
  computePdfDocumentStats,
  exportParsedRefsBibTeX,
  matchReferenceToPublication,
  normalizePdfText,
  parseBibliographyFromPages,
  parsedRefToPublication,
  resolveFigureOrTableMention,
  resolveInlineCitations,
} from "./pdf/pdfReferenceResolver";
import {
  canonicalToScreenRect,
  mergeSelectionRects,
  remapAnnotationsAfterOrganize,
  remapBookmarksAfterOrganize,
  screenToCanonicalRect,
} from "./pdf/pdfGeometry";
import { PDFPageTile, type SnippedFigurePayload } from "./pdf/PDFPageTile";
import type { ExtractedTable } from "./pdf/pdfTableExtractor";
import { PDFThumbnailsAndOutline } from "./pdf/PDFThumbnailsAndOutline";
import {
  computeFitScale,
  extractPdfOutline,
  extractPdfProperties,
  groupPagesForSpreads,
  type OutlineNode,
  type PdfDocProperties,
  type ScrollMode,
  type SpreadMode,
} from "./pdf/pdfTypes";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

// ---------------------------------------------------------------------------
// Exported Public Types (Coordinator Contract)
// ---------------------------------------------------------------------------

export type HighlightColor = "amber" | "emerald" | "blue" | "red" | "slate";

export interface StudioHighlight {
  id: string;
  publicationID: string;
  pageNumber: number;
  color: HighlightColor;
  quote: string;
  note: string;
  createdAt: string;
}

export interface PDFStudioReaderProps {
  publication: Publication;
  allPublications: Publication[];
  fulltextIndex?: FulltextIndexedPaper[];
  pdfBlob: Blob | null;
  highlights: StudioHighlight[];
  jumpToPage?: number | null;
  onJumpConsumed?: () => void;
  readerStorageNonce?: number;
  isActive?: boolean;
  researcherName?: string;
  onAttachPDF: (file: File) => Promise<void>;
  onAddHighlight: (h: StudioHighlight) => void;
  onDeleteHighlight: (id: string) => void;
  onPagesExtracted?: (pages: Array<{ page: number; text: string }>) => void;
  onExportHighlightsMarkdown: () => void;
  onCompileToNotes?: (stickyNotes: Array<{ page: number; text: string }>) => void;
  onBackToLibrary?: () => void;
  onSelectPublication?: (id: string) => void;
  onImportPublication?: (pub: Publication) => void;
  onTalkToContext?: (ctx: AIStagedContextItem) => void;
  onFindPapersForSelection?: (query: string) => void;
  onAddAndAttachRefPDF?: (pub: Publication, pdfFile: File | null) => Promise<void>;
  aiChatNode?: ReactNode;
  paperInspectorNode?: ReactNode;
  onToast: (msg: string) => void;
}

// ---------------------------------------------------------------------------
// Internal Types & Constants
// ---------------------------------------------------------------------------

type ReadingTheme = "paper" | "sepia" | "night";

const EMPTY_PAGE_ANNOTATIONS: PageAnnotation[] = [];

interface ExtractedPage {
  page: number;
  text: string;
}

interface SearchHit {
  page: number;
  snippet: string;
  matchIndex: number;
  matchLength: number;
  occurrencesOnPage: number;
}

const HIGHLIGHT_META: Record<
  HighlightColor,
  {
    label: string;
    dot: string;
    rail: string;
    badgeBg: string;
    badgeText: string;
  }
> = {
  amber: {
    label: "Key Finding",
    dot: "#d97706",
    rail: "#f59e0b",
    badgeBg: "rgba(245, 158, 11, 0.14)",
    badgeText: "#b45309",
  },
  emerald: {
    label: "Method",
    dot: "#059669",
    rail: "#10b981",
    badgeBg: "rgba(16, 185, 129, 0.14)",
    badgeText: "#047857",
  },
  blue: {
    label: "Equation",
    dot: "#0b4ce6",
    rail: "#3b82f6",
    badgeBg: "rgba(11, 76, 230, 0.12)",
    badgeText: "#0b4ce6",
  },
  red: {
    label: "Limitation",
    dot: "#dc2626",
    rail: "#ef4444",
    badgeBg: "rgba(239, 68, 68, 0.13)",
    badgeText: "#b91c1c",
  },
  slate: {
    label: "Follow-up",
    dot: "#475569",
    rail: "#64748b",
    badgeBg: "rgba(100, 116, 139, 0.14)",
    badgeText: "#475569",
  },
};

const HIGHLIGHT_COLORS: HighlightColor[] = ["amber", "emerald", "blue", "red", "slate"];
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3.0;
const ZOOM_STEP = 0.15;

function themeCanvasFilter(theme: ReadingTheme): string {
  switch (theme) {
    case "sepia":
      return "sepia(0.28) contrast(0.96) brightness(0.98)";
    case "night":
      return "invert(0.9) hue-rotate(180deg) contrast(0.95) brightness(0.96)";
    case "paper":
    default:
      return "none";
  }
}

function themeStageBg(theme: ReadingTheme): string {
  switch (theme) {
    case "sepia":
      return "#efe7d6";
    case "night":
      return "#0b0d11";
    case "paper":
    default:
      return "var(--stage-bg)";
  }
}

// ---------------------------------------------------------------------------
// High-DPI PDF.js Canvas Sub-Component (Cancellation-Safe)
// ---------------------------------------------------------------------------

interface PDFPageCanvasProps {
  doc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  rotation: number;
  theme: ReadingTheme;
  badge?: string;
}

function PDFPageCanvas({ doc, pageNumber, scale, rotation, theme, badge }: PDFPageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [rendering, setRendering] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let renderTask: RenderTask | null = null;

    setRendering(true);
    setError(null);

    (async () => {
      try {
        const safePage = Math.max(1, Math.min(doc.numPages, pageNumber));
        const page = await doc.getPage(safePage);
        if (cancelled) return;

        const canvas = canvasRef.current;
        if (!canvas) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        // P0 FIX: Honor intrinsic page.rotate + view rotation
        const viewport = page.getViewport({ scale, rotation: ((page.rotate || 0) + rotation) % 360 });

        const targetW = Math.max(1, Math.floor(viewport.width * dpr));
        const targetH = Math.max(1, Math.floor(viewport.height * dpr));

        canvas.width = targetW;
        canvas.height = targetH;
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        renderTask = page.render({
          canvas,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        });

        await renderTask.promise;
        if (!cancelled) {
          setRendering(false);
        }
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : "";
        if (name === "RenderingCancelledException") return;
        setError(err instanceof Error ? err.message : "Failed to render PDF page.");
        setRendering(false);
      }
    })();

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // Ignore already completed render tasks
        }
      }
    };
  }, [doc, pageNumber, scale, rotation]);

  return (
    <div className="relative inline-flex flex-col items-center">
      <div
        className="pdf-page-sheet relative overflow-hidden bg-white"
        style={{
          filter: themeCanvasFilter(theme),
          transition: "filter 160ms ease",
        }}
      >
        <canvas ref={canvasRef} className="block" />
        {rendering && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-white/55">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
          </div>
        )}
        {error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white p-4 text-center text-xs text-[var(--danger)]">
            <AlertCircle className="h-5 w-5" />
            <span>{error}</span>
          </div>
        )}
      </div>
      <div className="mt-2 flex items-center gap-2 font-mono text-[11px] tabular-nums text-[var(--muted)]">
        <span>{badge ?? `p. ${pageNumber}`}</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Component: PDFStudioReader
// ---------------------------------------------------------------------------

export function PDFStudioReader({
  publication,
  allPublications,
  fulltextIndex = [],
  pdfBlob,
  highlights,
  jumpToPage,
  onJumpConsumed,
  readerStorageNonce,
  isActive = true,
  researcherName = "Researcher",
  onAttachPDF,
  onAddHighlight,
  onDeleteHighlight,
  onPagesExtracted,
  onExportHighlightsMarkdown,
  onCompileToNotes,
  onBackToLibrary,
  onSelectPublication,
  onImportPublication,
  onTalkToContext,
  onFindPapersForSelection,
  onAddAndAttachRefPDF,
  aiChatNode,
  paperInspectorNode,
  onToast,
}: PDFStudioReaderProps) {
  // Restore persisted per-publication reader view state
  const savedView = useMemo(() => loadReaderViewState(publication.id), [publication.id]);
  const allPublicationsRef = useRef(allPublications);
  allPublicationsRef.current = allPublications;

  // Primary PDF Document state
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [docVersion, setDocVersion] = useState(0);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [passwordPrompt, setPasswordPrompt] = useState<{ reason: number; callback: (pw: string) => void } | null>(null);
  const [passwordDraft, setPasswordDraft] = useState("");
  const [numPages, setNumPages] = useState(0);
  const [pageLabels, setPageLabels] = useState<string[] | null>(null);
  const [currentPage, setCurrentPage] = useState(savedView?.page ?? 1);
  const [pageInput, setPageInput] = useState(String(savedView?.page ?? 1));

  // Back / Forward jump history stack (Alt+Left / Alt+Right)
  const [navBackStack, setNavBackStack] = useState<number[]>([]);
  const [navForwardStack, setNavForwardStack] = useState<number[]>([]);

  // View & Comfort settings (Continuous Vertical Scrolling of ALL pages by default!)
  const [scrollMode, setScrollMode] = useState<ScrollMode>(savedView?.scrollMode ?? "vertical");
  const [spreadMode, setSpreadMode] = useState<SpreadMode>(savedView?.spreadMode ?? "none");
  const [tool, setTool] = useState<MarkupTool>("select");
  const [readingTheme, setReadingTheme] = useState<ReadingTheme>(savedView?.readingTheme ?? "paper");
  const [zoom, setZoom] = useState(savedView?.zoom ?? 1.25);
  const [rotation, setRotation] = useState(0);
  const [baseSizePt, setBaseSizePt] = useState<{ w: number; h: number }>({ w: 612, h: 792 });
  const [pinZoom, setPinZoom] = useState(0.58);
  const [compareRotation, setCompareRotation] = useState(0);

  // Adobe Acrobat Pro + Scientific PDF Pro State
  const [markupBarOpen, setMarkupBarOpen] = useState(false);
  const [acrobatToolsOpen, setAcrobatToolsOpen] = useState(false);
  const [markupColor, setMarkupColor] = useState<MarkupColor>("amber");
  const [strokeWidth, setStrokeWidth] = useState<number>(2);
  const [stampPreset, setStampPreset] = useState<StampPreset>("DRAFT");
  const [activeSignature, setActiveSignature] = useState<SavedSignature | null>(() => loadSavedSignatures()[0] ?? null);
  const [scaleCalibration, setScaleCalibration] = useState<ScaleCalibration>({
    unitsPerPt: 25.4 / 72, // default 1 pt -> mm
    unit: "mm",
    referenceLabel: "1:1 physical mm",
  });
  const [lastMeasureSegment, setLastMeasureSegment] = useState<{
    pw: number;
    ph: number;
    start: NormPoint;
    end: NormPoint;
  } | null>(null);
  const [calInputValue, setCalInputValue] = useState("100");
  const [calInputUnit, setCalInputUnit] = useState("µm");

  const [annotations, setAnnotations] = useState<PageAnnotation[]>(() => loadPageAnnotations(publication.id));
  const [undoStack, setUndoStack] = useState<PageAnnotation[][]>([]);
  const [redoStack, setRedoStack] = useState<PageAnnotation[][]>([]);
  const [bookmarks, setBookmarks] = useState<PdfBookmark[]>(() => loadPdfBookmarks(publication.id));
  const [organizeOpen, setOrganizeOpen] = useState(false);
  const [docToolsTab, setDocToolsTab] = useState<DocumentToolTab | null>(null);
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const [diffModalOpen, setDiffModalOpen] = useState(false);
  const [graphModalOpen, setGraphModalOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [snippedFigure, setSnippedFigure] = useState<SnippedFigurePayload | null>(null);
  const [extractedTableModal, setExtractedTableModal] = useState<{ page: number; table: ExtractedTable } | null>(null);
  const [exportingAnnotated, setExportingAnnotated] = useState(false);
  const [applyingRedactions, setApplyingRedactions] = useState(false);

  // Search options (Case-Sensitive & Whole-Word)
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(false);
  const [searchWholeWord, setSearchWholeWord] = useState(false);

  // Comments / Marks filter in Right Panel
  const [marksFilter, setMarksFilter] = useState<"all" | "open" | "notes" | "redactions">("all");
  const [marksQuery, setMarksQuery] = useState("");

  // Left Thumbnails / Outline / Bookmarks Sidebar, View Menu & Document Properties Modal
  const [leftRailOpen, setLeftRailOpen] = useState(false);
  const [zenFocus, setZenFocus] = useState(false);

  // Keep device display awake via Web Screen Wake Lock API while reading in Zen Focus Mode
  useEffect(() => {
    if (!zenFocus) return;
    let releaseLock: () => void = () => {};
    let cancelled = false;
    void acquireScreenWakeLock().then(rel => {
      if (cancelled) rel();
      else releaseLock = rel;
    });
    const onVisibility = () => {
      if (document.visibilityState === "visible" && !cancelled) {
        void acquireScreenWakeLock().then(rel => {
          if (cancelled) rel();
          else releaseLock = rel;
        });
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      releaseLock();
    };
  }, [zenFocus]);
  const [outline, setOutline] = useState<OutlineNode[]>([]);
  const [docProps, setDocProps] = useState<PdfDocProperties | null>(null);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [propsModalOpen, setPropsModalOpen] = useState(false);

  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;
  const programmaticScrollUntilRef = useRef(0);

  // Virtualized visible page tracking + Floating Selection Highlight Popover
  const [visiblePages, setVisiblePages] = useState<Set<number>>(() => new Set([1, 2, 3]));
  const [selectionPopover, setSelectionPopover] = useState<{
    text: string;
    page: number;
    rects: NormRect[];
    x: number;
    y: number;
  } | null>(null);

  const rootContainerRef = useRef<HTMLDivElement | null>(null);
  const pageElementsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const viewMenuRef = useRef<HTMLDivElement | null>(null);
  const handPanRef = useRef<{ active: boolean; startX: number; startY: number; scrollLeft: number; scrollTop: number }>({
    active: false,
    startX: 0,
    startY: 0,
    scrollLeft: 0,
    scrollTop: 0,
  });

  const registerPageElement = useCallback((pageNumber: number, el: HTMLDivElement | null) => {
    if (el) pageElementsRef.current.set(pageNumber, el);
    else pageElementsRef.current.delete(pageNumber);
  }, []);

  // Pin Page Peek (signature macOS feature)
  const [pinnedPage, setPinnedPage] = useState<number | null>(null);
  const [pinCollapsed, setPinCollapsed] = useState(false);

  // Split Side-by-Side Comparison
  const [compareOpen, setCompareOpen] = useState(false);
  const [comparePubId, setComparePubId] = useState<string>("");
  const [compareDoc, setCompareDoc] = useState<PDFDocumentProxy | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [comparePage, setComparePage] = useState(1);
  const [compareNumPages, setCompareNumPages] = useState(0);

  // Full-text extraction & In-PDF Search
  const [extractedPages, setExtractedPages] = useState<ExtractedPage[]>([]);
  const [extractingText, setExtractingText] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeHitIdx, setActiveHitIdx] = useState(0);

  // Single Unified Collapsible Right Drawer (CLOSED by default for edge-to-edge PDF reading)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<"highlights" | "marks" | "refs" | "glossary" | "audit" | "ai" | "paper">("highlights");
  const [selectedRefIndex, setSelectedRefIndex] = useState<{ index: number; page?: number } | null>(null);
  const [refTraceStatus, setRefTraceStatus] = useState<
    Record<string, { state: "checking" | "ready" | "needs_copy" | "error"; detail: string; pubId?: string }>
  >({});
  const [tracingAllRefs, setTracingAllRefs] = useState(false);
  const [traceProgress, setTraceProgress] = useState<{ checked: number; total: number; ready: number }>({
    checked: 0,
    total: 0,
    ready: 0,
  });
  const [refFilter, setRefFilter] = useState<"all" | "ready" | "missing">("all");
  const [refSearchQuery, setRefSearchQuery] = useState("");
  const [composerOpen, setComposerOpen] = useState(false);
  const [activeColor, setActiveColor] = useState<HighlightColor>("amber");
  const [filterColor, setFilterColor] = useState<HighlightColor | "all">("all");
  const [draftQuote, setDraftQuote] = useState("");
  const [draftNote, setDraftNote] = useState("");

  // Offline Read Aloud (Web Speech API)
  const [isSpeaking, setIsSpeaking] = useState(false);
  const speechRate = 1.1;

  // Drag-and-drop PDF attachment & 1-click legal OA PDF retrieval
  const [isDragging, setIsDragging] = useState(false);
  const [fetchingOA, setFetchingOA] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<PDFDownloadProgress | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const xfdfInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const canvasStageRef = useRef<HTMLDivElement | null>(null);
  const onPagesExtractedRef = useRef(onPagesExtracted);
  onPagesExtractedRef.current = onPagesExtracted;
  const loadedPubIdRef = useRef<string | null>(null);
  const pubMetaRef = useRef({ citekey: publication.citekey, localPDFName: publication.localPDFName });
  pubMetaRef.current = { citekey: publication.citekey, localPDFName: publication.localPDFName };
  const jumpToSearchHitRef = useRef<(idx: number) => void>(() => {});

  const stopSpeech = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  }, []);

  // Cancel speech cleanly on unmount
  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Restore & reset per-publication reader state when switching papers
  useEffect(() => {
    stopSpeech();
    loadedPubIdRef.current = publication.id;
    const restored = loadReaderViewState(publication.id);
    const startPage = restored?.page ?? 1;
    currentPageRef.current = startPage;
    setCurrentPage(startPage);
    setPageInput(String(startPage));
    setZoom(restored?.zoom ?? 1.25);
    setScrollMode(restored?.scrollMode ?? "vertical");
    setSpreadMode(restored?.spreadMode ?? "none");
    setReadingTheme(restored?.readingTheme ?? "paper");
    setRotation(0);
    setScaleCalibration({
      unitsPerPt: 25.4 / 72,
      unit: "mm",
      referenceLabel: "1:1 physical mm",
    });
    setLastMeasureSegment(null);
    setRefTraceStatus({});
    setSelectedRefIndex(null);
    setTracingAllRefs(false);
    setTraceProgress({ checked: 0, total: 0, ready: 0 });
    setNavBackStack([]);
    setNavForwardStack([]);
    setPinnedPage(null);
    setPinCollapsed(false);
    setSearchQuery("");
    setActiveHitIdx(0);
    setDraftQuote("");
    setDraftNote("");
    setExtractedPages([]);
    setOutline([]);
    setPageLabels(null);
    setDocProps(null);
    setPasswordPrompt(null);
    setPasswordDraft("");
    setSelectionPopover(null);
    setVisiblePages(new Set([startPage, startPage + 1, startPage + 2]));
    setAnnotations(loadPageAnnotations(publication.id));
    setUndoStack([]);
    setRedoStack([]);
    setBookmarks(loadPdfBookmarks(publication.id));
    setTool("select");
    setOrganizeOpen(false);
    setDocToolsTab(null);
  }, [publication.id, stopSpeech]);

  // Reload annotations & bookmarks from localStorage after external mutation (e.g. duplicate merge)
  useEffect(() => {
    if (!readerStorageNonce) return;
    setAnnotations(loadPageAnnotations(publication.id));
    setBookmarks(loadPdfBookmarks(publication.id));
  }, [readerStorageNonce, publication.id]);

  // Persist reading position & view preferences per publication (guarded against paper-switch race)
  useEffect(() => {
    if (!pdfDoc || numPages <= 0 || loadedPubIdRef.current !== publication.id) return;
    saveReaderViewState(publication.id, {
      page: currentPage,
      zoom,
      scrollMode,
      spreadMode,
      readingTheme,
    });
  }, [publication.id, pdfDoc, numPages, currentPage, zoom, scrollMode, spreadMode, readingTheme]);

  // Close View dropdown on outside click
  useEffect(() => {
    if (!viewMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (viewMenuRef.current && !viewMenuRef.current.contains(e.target as Node)) {
        setViewMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [viewMenuOpen]);

  // Load primary PDF Blob into PDF.js + measure page dimensions + extract outline & properties
  useEffect(() => {
    if (!pdfBlob) {
      setPdfDoc(null);
      setNumPages(0);
      setDocError(null);
      setLoadingDoc(false);
      setExtractedPages([]);
      setOutline([]);
      setDocProps(null);
      return;
    }

    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    setLoadingDoc(true);
    setDocError(null);
    setPasswordPrompt(null);

    (async () => {
      try {
        const buffer = await pdfBlob.arrayBuffer();
        if (cancelled) return;
        loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
        loadingTask.onPassword = (updatePassword: (pw: string) => void, reason: number) => {
          if (cancelled) return;
          setLoadingDoc(false);
          setPasswordPrompt({
            reason,
            callback: (pw: string) => {
              setLoadingDoc(true);
              setPasswordPrompt(null);
              updatePassword(pw);
            },
          });
        };
        const doc = await loadingTask.promise;
        if (cancelled) {
          loadingTask.destroy().catch(() => {});
          return;
        }
        let w = 612;
        let h = 792;
        try {
          const p1 = await doc.getPage(1);
          const vp1 = p1.getViewport({ scale: 1, rotation: p1.rotate || 0 });
          w = vp1.width;
          h = vp1.height;
        } catch {
          // fallback to US Letter
        }
        if (cancelled) return;

        setBaseSizePt({ w, h });
        setPdfDoc(doc);
        setDocVersion(v => v + 1);
        setNumPages(doc.numPages);
        const clampedStart = Math.max(1, Math.min(doc.numPages, currentPageRef.current));
        setCurrentPage(clampedStart);
        setVisiblePages(
          new Set(
            [clampedStart - 1, clampedStart, clampedStart + 1, clampedStart + 2].filter(
              n => n >= 1 && n <= doc.numPages
            )
          )
        );
        setLoadingDoc(false);

        if (clampedStart > 1) {
          programmaticScrollUntilRef.current = Date.now() + 750;
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              const targetEl = pageElementsRef.current.get(clampedStart);
              targetEl?.scrollIntoView({ behavior: "auto", block: "start", inline: "nearest" });
            });
          });
        }

        // Background outline, pageLabels & document properties extraction (zero render blocking)
        const fileName = pubMetaRef.current.localPDFName || `${pubMetaRef.current.citekey || "document"}.pdf`;
        Promise.all([
          extractPdfOutline(doc),
          extractPdfProperties(doc, fileName, pdfBlob.size, w, h),
          doc.getPageLabels().catch(() => null),
        ]).then(([ol, props, labels]) => {
          if (cancelled) return;
          setOutline(ol);
          setDocProps(props);
          setPageLabels(Array.isArray(labels) ? labels : null);
        });
      } catch (err) {
        if (cancelled) return;
        setDocError(err instanceof Error ? err.message : "Could not parse PDF document.");
        setPdfDoc(null);
        setNumPages(0);
        setLoadingDoc(false);
      }
    })();

    return () => {
      cancelled = true;
      setPdfDoc(null);
      if (loadingTask) {
        loadingTask.destroy().catch(() => {});
      }
    };
  }, [pdfBlob]);

  // Async full-text extraction per page once pdfDoc loads
  useEffect(() => {
    if (!pdfDoc) {
      setExtractedPages([]);
      setExtractingText(false);
      return;
    }
    let cancelled = false;
    setExtractingText(true);

    (async () => {
      const results: ExtractedPage[] = [];
      try {
        for (let p = 1; p <= pdfDoc.numPages; p++) {
          if (cancelled) return;
          const page = await pdfDoc.getPage(p);
          if (cancelled) return;
          const content = await page.getTextContent();
          if (cancelled) return;

          const parts: string[] = [];
          let lastY: number | null = null;
          for (const item of content.items) {
            if ("str" in item && typeof item.str === "string") {
              const tr = "transform" in item && Array.isArray(item.transform) ? item.transform : null;
              const curY = tr && typeof tr[5] === "number" ? tr[5] : null;
              const fontH =
                (tr && typeof tr[3] === "number" ? Math.abs(tr[3]) : 0) ||
                ("height" in item && typeof item.height === "number" ? item.height : 10) ||
                10;
              if (lastY !== null && curY !== null && Math.abs(curY - lastY) > Math.max(3, fontH * 0.45)) {
                if (parts.length > 0 && parts[parts.length - 1] !== "\n") {
                  parts.push("\n");
                }
              }
              parts.push(item.str);
              if ("hasEOL" in item && item.hasEOL) {
                parts.push("\n");
              } else {
                parts.push(" ");
              }
              if (curY !== null && item.str.trim().length > 0) {
                lastY = curY;
              }
            }
          }
          const cleaned = parts
            .join("")
            .replace(/[ \t]+\n/g, "\n")
            .replace(/\n{3,}/g, "\n\n")
            .replace(/[ \t]{2,}/g, " ")
            .trim();
          results.push({ page: p, text: cleaned });
        }
        if (!cancelled) {
          setExtractedPages(results);
          setExtractingText(false);
          onPagesExtractedRef.current?.(results);
        }
      } catch {
        if (!cancelled) {
          setExtractingText(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pdfDoc]);

  // Keep pageInput synchronized with currentPage
  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  // Candidate publications for Split Comparison
  const otherPublications = useMemo(
    () => allPublications.filter(p => p.id !== publication.id),
    [allPublications, publication.id]
  );

  // Auto-select first other publication that has a local PDF when opening Compare
  useEffect(() => {
    if (!compareOpen) return;
    if (comparePubId && otherPublications.some(p => p.id === comparePubId)) return;
    const withPdf = otherPublications.find(p => p.hasLocalPDF);
    if (withPdf) {
      setComparePubId(withPdf.id);
    } else if (otherPublications[0]) {
      setComparePubId(otherPublications[0].id);
    }
  }, [compareOpen, comparePubId, otherPublications]);

  // Load comparison PDF from IndexedDB via loadPDFBlob
  useEffect(() => {
    if (!compareOpen || !comparePubId) {
      setCompareDoc(null);
      setCompareNumPages(0);
      setCompareError(null);
      setCompareLoading(false);
      return;
    }

    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    setCompareLoading(true);
    setCompareError(null);
    setComparePage(1);

    (async () => {
      try {
        const blob = await loadPDFBlob(comparePubId);
        if (cancelled) return;
        if (!blob) {
          setCompareDoc(null);
          setCompareNumPages(0);
          setCompareError("No local PDF attached to this publication yet.");
          setCompareLoading(false);
          return;
        }
        const buffer = await blob.arrayBuffer();
        if (cancelled) return;
        loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
        const doc = await loadingTask.promise;
        if (cancelled) {
          loadingTask.destroy().catch(() => {});
          return;
        }
        setCompareDoc(doc);
        setCompareNumPages(doc.numPages);
        setComparePage(1);
        setCompareLoading(false);
      } catch (err) {
        if (cancelled) return;
        setCompareError(err instanceof Error ? err.message : "Failed to open comparison PDF.");
        setCompareLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      setCompareDoc(null);
      if (loadingTask) {
        loadingTask.destroy().catch(() => {});
      }
    };
  }, [compareOpen, comparePubId]);

  // P0 FIX: Virtualized visibility with guaranteed canvas eviction + persistent ratio tracking for tall/zoomed pages
  useEffect(() => {
    const stage = canvasStageRef.current;
    if (!stage || !pdfDoc || numPages <= 0 || scrollMode === "page") return;

    const intersectingPages = new Set<number>();
    const visObserver = new IntersectionObserver(
      entries => {
        for (const e of entries) {
          const p = Number((e.target as HTMLElement).dataset.pdfPage);
          if (!Number.isInteger(p)) continue;
          if (e.isIntersecting) intersectingPages.add(p);
          else intersectingPages.delete(p);
        }
        const next = new Set<number>(intersectingPages);
        const cur = currentPageRef.current;
        for (let k = Math.max(1, cur - 1); k <= Math.min(numPages, cur + 1); k++) {
          next.add(k);
        }
        setVisiblePages(prev => {
          if (prev.size === next.size) {
            let same = true;
            for (const p of next) {
              if (!prev.has(p)) {
                same = false;
                break;
              }
            }
            if (same) return prev;
          }
          return next;
        });
      },
      { root: stage, rootMargin: "900px 400px" }
    );

    const visibleRatios = new Map<number, number>();
    const activeObserver = new IntersectionObserver(
      entries => {
        for (const e of entries) {
          const p = Number((e.target as HTMLElement).dataset.pdfPage);
          if (!Number.isInteger(p)) continue;
          if (e.isIntersecting && e.intersectionRatio > 0) {
            visibleRatios.set(p, e.intersectionRatio);
          } else {
            visibleRatios.delete(p);
          }
        }
        if (Date.now() < programmaticScrollUntilRef.current) return;
        let bestPage = -1;
        let bestRatio = 0;
        for (const [p, ratio] of visibleRatios.entries()) {
          if (ratio > bestRatio || (ratio === bestRatio && p < bestPage)) {
            bestRatio = ratio;
            bestPage = p;
          }
        }
        if (bestPage >= 1 && bestPage <= numPages) {
          setCurrentPage(bestPage);
        }
      },
      { root: stage, threshold: [0.01, 0.1, 0.25, 0.55, 0.8] }
    );

    for (const el of pageElementsRef.current.values()) {
      visObserver.observe(el);
      activeObserver.observe(el);
    }

    // Dismiss floating selection popover cleanly on scroll
    const onScrollDismiss = () => setSelectionPopover(null);
    stage.addEventListener("scroll", onScrollDismiss, { passive: true });

    return () => {
      stage.removeEventListener("scroll", onScrollDismiss);
      visObserver.disconnect();
      activeObserver.disconnect();
    };
  }, [pdfDoc, docVersion, numPages, scrollMode, spreadMode, zoom, rotation]);

  // Dismiss floating selection popover on zoom or resize
  useEffect(() => {
    setSelectionPopover(null);
  }, [zoom, rotation, scrollMode, spreadMode]);

  // Smooth Ctrl/⌘ + Wheel Zoom inside the PDF stage
  useEffect(() => {
    const stage = canvasStageRef.current;
    if (!stage || !pdfDoc) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      setZoom(z => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number((z + delta).toFixed(2)))));
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [pdfDoc]);

  const applyFitZoom = useCallback(
    (fitMode: "fit-width" | "fit-page") => {
      const stage = canvasStageRef.current;
      if (!stage) return;
      const sideways = rotation % 180 !== 0;
      const wPt = sideways ? baseSizePt.h : baseSizePt.w;
      const hPt = sideways ? baseSizePt.w : baseSizePt.h;
      const cols = spreadMode !== "none" ? 2 : scrollMode === "wrapped" ? 2 : 1;
      const next = computeFitScale(fitMode, stage.clientWidth, stage.clientHeight, wPt, hPt, cols, MIN_ZOOM, MAX_ZOOM);
      setZoom(next);
    },
    [baseSizePt, rotation, spreadMode, scrollMode]
  );

  // Navigation helpers with Back/Forward history stack (crucial after clicking [14] / Fig. 3 links!)
  const goToPage = useCallback(
    (page: number, recordHistory = true) => {
      if (numPages <= 0) return;
      const clamped = Math.max(1, Math.min(numPages, Math.floor(page)));
      const prevPage = currentPageRef.current;
      if (recordHistory && Math.abs(clamped - prevPage) > 1) {
        setNavBackStack(stack => [...stack.slice(-24), prevPage]);
        setNavForwardStack([]);
      }
      programmaticScrollUntilRef.current = Date.now() + 650;
      setCurrentPage(clamped);
      setVisiblePages(prev => {
        const next = new Set(prev);
        for (let k = Math.max(1, clamped - 1); k <= Math.min(numPages, clamped + 2); k++) {
          next.add(k);
        }
        return next;
      });
      if (scrollMode === "page") {
        canvasStageRef.current?.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        requestAnimationFrame(() => {
          const targetEl = pageElementsRef.current.get(clamped);
          if (targetEl) {
            targetEl.scrollIntoView({ behavior: "smooth", block: "start", inline: "nearest" });
          }
        });
      }
    },
    [numPages, scrollMode]
  );

  const navBackRef = useRef(navBackStack);
  navBackRef.current = navBackStack;
  const navForwardRef = useRef(navForwardStack);
  navForwardRef.current = navForwardStack;
  const annotationsRef = useRef(annotations);
  annotationsRef.current = annotations;
  const undoStackRef = useRef(undoStack);
  undoStackRef.current = undoStack;
  const redoStackRef = useRef(redoStack);
  redoStackRef.current = redoStack;

  const navigateBack = useCallback(() => {
    const stack = navBackRef.current;
    if (stack.length === 0) return;
    const target = stack[stack.length - 1]!;
    setNavBackStack(stack.slice(0, -1));
    setNavForwardStack(f => [...f.slice(-24), currentPageRef.current]);
    goToPage(target, false);
  }, [goToPage]);

  const navigateForward = useCallback(() => {
    const stack = navForwardRef.current;
    if (stack.length === 0) return;
    const target = stack[stack.length - 1]!;
    setNavForwardStack(stack.slice(0, -1));
    setNavBackStack(b => [...b.slice(-24), currentPageRef.current]);
    goToPage(target, false);
  }, [goToPage]);

  // P1 FIX: Respect jumpToPage prop cleanly in continuous scroll mode via goToPage and consume!
  useEffect(() => {
    if (jumpToPage == null || numPages <= 0) return;
    goToPage(jumpToPage, true);
    onJumpConsumed?.();
  }, [jumpToPage, numPages, goToPage, onJumpConsumed]);

  const stepPage = useCallback(
    (delta: number) => {
      const step = spreadMode !== "none" && scrollMode === "page" ? delta * 2 : delta;
      goToPage(currentPage + step, false);
    },
    [currentPage, goToPage, spreadMode, scrollMode]
  );

  // Persistent On-Page Annotation CRUD + StrictMode-safe Undo / Redo + Highlight Sidebar Sync
  const commitAnnotations = useCallback(
    (updater: (prev: PageAnnotation[]) => PageAnnotation[]) => {
      const prev = annotationsRef.current;
      const next = updater(prev);
      setUndoStack(stack => [...stack.slice(-39), prev]);
      setRedoStack([]);
      setAnnotations(next);
      savePageAnnotations(publication.id, next);
    },
    [publication.id]
  );

  const handleAddAnnotation = useCallback(
    (ann: PageAnnotation) => {
      commitAnnotations(prev => [...prev, ann]);
    },
    [commitAnnotations]
  );

  const handleUpdateAnnotation = useCallback(
    (ann: PageAnnotation) => {
      commitAnnotations(prev => prev.map(item => (item.id === ann.id ? ann : item)));
    },
    [commitAnnotations]
  );

  const handleDeleteAnnotation = useCallback(
    (id: string) => {
      commitAnnotations(prev => prev.filter(item => item.id !== id));
      if (highlights.some(h => h.id === id)) {
        onDeleteHighlight(id);
      }
    },
    [commitAnnotations, highlights, onDeleteHighlight]
  );

  const syncHighlightSidebarDiff = useCallback(
    (fromList: PageAnnotation[], toList: PageAnnotation[]) => {
      const fromIds = new Set(fromList.filter(a => a.kind === "highlight").map(a => a.id));
      const toIds = new Set(toList.filter(a => a.kind === "highlight").map(a => a.id));
      for (const id of fromIds) {
        if (!toIds.has(id) && highlights.some(h => h.id === id)) {
          onDeleteHighlight(id);
        }
      }
      for (const ann of toList) {
        if (ann.kind === "highlight" && !fromIds.has(ann.id) && !highlights.some(h => h.id === ann.id)) {
          onAddHighlight({
            id: ann.id,
            publicationID: publication.id,
            pageNumber: ann.page,
            color: ann.color,
            quote: ann.quote || "",
            note: "",
            createdAt: ann.createdAt,
          });
        }
      }
    },
    [highlights, onAddHighlight, onDeleteHighlight, publication.id]
  );

  const handleUndo = useCallback(() => {
    const stack = undoStackRef.current;
    if (stack.length === 0) return;
    const previous = stack[stack.length - 1]!;
    const curr = annotationsRef.current;
    setUndoStack(stack.slice(0, -1));
    setRedoStack(r => [...r.slice(-39), curr]);
    setAnnotations(previous);
    savePageAnnotations(publication.id, previous);
    syncHighlightSidebarDiff(curr, previous);
  }, [publication.id, syncHighlightSidebarDiff]);

  const handleRedo = useCallback(() => {
    const stack = redoStackRef.current;
    if (stack.length === 0) return;
    const next = stack[stack.length - 1]!;
    const curr = annotationsRef.current;
    setRedoStack(stack.slice(0, -1));
    setUndoStack(u => [...u.slice(-39), curr]);
    setAnnotations(next);
    savePageAnnotations(publication.id, next);
    syncHighlightSidebarDiff(curr, next);
  }, [publication.id, syncHighlightSidebarDiff]);

  const handleAddBookmark = useCallback(
    (page: number, label: string) => {
      const cleanLabel = label.trim() || `Page ${page}`;
      setBookmarks(prev => {
        const next: PdfBookmark[] = [
          ...prev,
          {
            id: `bm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            page,
            label: cleanLabel,
            createdAt: new Date().toISOString(),
          },
        ].sort((a, b) => a.page - b.page);
        savePdfBookmarks(publication.id, next);
        return next;
      });
      onToast(`Bookmarked p. ${page} (“${cleanLabel}”).`);
    },
    [publication.id, onToast]
  );

  const handleDeleteBookmark = useCallback(
    (id: string) => {
      setBookmarks(prev => {
        const next = prev.filter(b => b.id !== id);
        savePdfBookmarks(publication.id, next);
        return next;
      });
    },
    [publication.id]
  );

  const handleExportAnnotatedPdf = useCallback(async () => {
    if (!pdfBlob) return;
    if (annotations.some(a => a.kind === "redaction")) {
      onToast(
        "Unapplied redaction box(es) present — use 'Apply Redactions' to permanently erase underlying text instead of visual export."
      );
      return;
    }
    setExportingAnnotated(true);
    try {
      const buf = await pdfBlob.arrayBuffer();
      const { exportAnnotatedPdf } = await import("./pdf/pdfExporter");
      const outBytes = await exportAnnotatedPdf(new Uint8Array(buf), annotations);
      const copy = new Uint8Array(outBytes.byteLength);
      copy.set(outBytes);
      const blob = new Blob([copy.buffer], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const base = (publication.localPDFName || publication.citekey || "paper").replace(/\.pdf$/i, "");
      const filename = `${base}-annotated.pdf`;
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      onToast(`Exported ${filename} with ${annotations.length} burned annotation${annotations.length === 1 ? "" : "s"}.`);
    } catch (err) {
      onToast(`Annotated PDF export failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setExportingAnnotated(false);
    }
  }, [pdfBlob, annotations, publication.localPDFName, publication.citekey, onToast]);

  const redactionAnnotations = useMemo(
    () => annotations.filter(a => a.kind === "redaction"),
    [annotations]
  );

  // True Irreversible Forensic Redaction: rasterizes every page containing redaction boxes at 200 DPI,
  // paints opaque black directly into the pixels (destroying underlying text operators), strips Info/XMP metadata,
  // and downloads a forensically redacted PDF.
  const handleApplyForensicRedactions = useCallback(async () => {
    if (!pdfDoc || !pdfBlob || redactionAnnotations.length === 0) return;
    setApplyingRedactions(true);
    try {
      const byPage = new Map<number, Extract<PageAnnotation, { kind: "redaction" }>[]>();
      for (const r of redactionAnnotations) {
        if (r.kind !== "redaction") continue;
        const list = byPage.get(r.page);
        if (list) list.push(r);
        else byPage.set(r.page, [r]);
      }

      const MAX_REDACT_PIXELS = 16_000_000;
      const rasterized = new Map<number, Uint8Array>();
      for (const [pageNum, boxes] of byPage.entries()) {
        const page = await pdfDoc.getPage(pageNum);
        const baseVp = page.getViewport({ scale: 1, rotation: page.rotate || 0 });
        let renderScale = 200 / 72;
        const estPixels = baseVp.width * renderScale * baseVp.height * renderScale;
        if (estPixels > MAX_REDACT_PIXELS) {
          renderScale *= Math.sqrt(MAX_REDACT_PIXELS / estPixels);
        }
        const vp = page.getViewport({ scale: renderScale, rotation: page.rotate || 0 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.floor(vp.width));
        canvas.height = Math.max(1, Math.floor(vp.height));
        const ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) {
          canvas.width = 0;
          canvas.height = 0;
          throw new Error(`Canvas 2D context unavailable while redacting page ${pageNum}. Aborted safely.`);
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;

        // Permanently overwrite pixels in each redacted box
        for (const box of boxes) {
          const r = canonicalToScreenRect(box.rect, 0);
          const rx = Math.floor(r.x * canvas.width);
          const ry = Math.floor(r.y * canvas.height);
          const rw = Math.max(4, Math.ceil(r.w * canvas.width));
          const rh = Math.max(4, Math.ceil(r.h * canvas.height));
          ctx.fillStyle = "#08090b";
          ctx.fillRect(rx, ry, rw, rh);
          if (box.overlayText) {
            ctx.fillStyle = "#ffffff";
            ctx.font = `bold ${Math.max(10, Math.min(22, Math.floor(rh * 0.55)))}px monospace`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(box.overlayText, rx + rw / 2, ry + rh / 2, rw - 6);
          }
        }

        const pngBlob = await new Promise<Blob | null>(res => canvas.toBlob(res, "image/png"));
        canvas.width = 0;
        canvas.height = 0;
        if (!pngBlob) {
          throw new Error(`Failed to encode redacted raster PNG for page ${pageNum}. Aborted safely.`);
        }
        rasterized.set(pageNum, new Uint8Array(await pngBlob.arrayBuffer()));
      }
      if (rasterized.size !== byPage.size) {
        throw new Error("Incomplete forensic redaction rasterization. Aborted safely.");
      }

      const srcBytes = new Uint8Array(await pdfBlob.arrayBuffer());
      const { applyForensicRedactionsToPdf } = await import("./pdf/pdfExporter");
      const outBytes = await applyForensicRedactionsToPdf(srcBytes, rasterized, true);
      const copy = new Uint8Array(outBytes.byteLength);
      copy.set(outBytes);
      const blob = new Blob([copy.buffer], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const base = (publication.localPDFName || publication.citekey || "paper").replace(/\.pdf$/i, "");
      const filename = `${base}-redacted-sanitized.pdf`;
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      onToast(
        `Applied irreversible forensic redactions across ${byPage.size} page(s) & stripped PDF metadata (${filename}).`
      );
    } catch (err) {
      onToast(`Forensic redaction failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setApplyingRedactions(false);
    }
  }, [pdfDoc, pdfBlob, redactionAnnotations, publication.localPDFName, publication.citekey, onToast]);

  const handleOrganizeReplace = useCallback(
    async (file: File, ops?: PageOperation[]) => {
      // Persist the replaced PDF FIRST; only remap annotations/bookmarks if saving succeeds!
      await onAttachPDF(file);
      if (ops && ops.length > 0) {
        const remappedAnnots = remapAnnotationsAfterOrganize(annotations, ops);
        setAnnotations(remappedAnnots);
        savePageAnnotations(publication.id, remappedAnnots);
        const remappedBms = remapBookmarksAfterOrganize(bookmarks, ops);
        setBookmarks(remappedBms);
        savePdfBookmarks(publication.id, remappedBms);
        setUndoStack([]);
        setRedoStack([]);
      }
    },
    [annotations, bookmarks, publication.id, onAttachPDF]
  );

  // P0 FIX: Keyboard shortcuts ONLY active when PDFStudioReader is visible (`isActive`) & not typing/contentEditable
  useEffect(() => {
    if (!pdfDoc || !isActive) return;
    const onWinKey = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      const isTyping =
        tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || Boolean(targetEl?.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setSearchOpen(true);
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "g" && searchOpen) {
        e.preventDefault();
        jumpToSearchHitRef.current(e.shiftKey ? activeHitIdx - 1 : activeHitIdx + 1);
        return;
      }
      if (isTyping) return;
      if (organizeOpen || docToolsTab !== null || signatureModalOpen || diffModalOpen || propsModalOpen) {
        if (e.key === "Escape") {
          setOrganizeOpen(false);
          setDocToolsTab(null);
          setSignatureModalOpen(false);
          setDiffModalOpen(false);
          setPropsModalOpen(false);
        }
        return;
      }

      // Back / Forward jump history (Alt+ArrowLeft / Alt+ArrowRight or ⌘[ / ⌘])
      if ((e.altKey && e.key === "ArrowLeft") || ((e.metaKey || e.ctrlKey) && e.key === "[")) {
        e.preventDefault();
        navigateBack();
        return;
      }
      if ((e.altKey && e.key === "ArrowRight") || ((e.metaKey || e.ctrlKey) && e.key === "]")) {
        e.preventDefault();
        navigateForward();
        return;
      }
      if (e.altKey) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (e.key === "?") {
        e.preventDefault();
        setShortcutsOpen(v => !v);
        return;
      }
      if (e.key === "Escape") {
        setTool("select");
        setSelectionPopover(null);
        setViewMenuOpen(false);
        setShortcutsOpen(false);
        setZenFocus(false);
        return;
      }
      if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setZenFocus(z => {
          const next = !z;
          if (next) {
            setLeftRailOpen(false);
            setDrawerOpen(false);
            setMarkupBarOpen(false);
            setAcrobatToolsOpen(false);
          }
          return next;
        });
        return;
      }
      if (
        e.key === " " &&
        scrollMode !== "page" &&
        canvasStageRef.current &&
        !targetEl?.closest("button, a, [role='button'], [role='menuitem'], [tabindex]")
      ) {
        e.preventDefault();
        const delta = Math.round(canvasStageRef.current.clientHeight * 0.85);
        canvasStageRef.current.scrollBy({ top: e.shiftKey ? -delta : delta, behavior: "smooth" });
        return;
      }
      if (!e.shiftKey && !e.metaKey && !e.ctrlKey && (e.key === "ArrowLeft" || e.key === "PageUp")) {
        e.preventDefault();
        stepPage(-1);
      } else if (!e.shiftKey && !e.metaKey && !e.ctrlKey && (e.key === "ArrowRight" || e.key === "PageDown")) {
        e.preventDefault();
        stepPage(1);
      } else if (e.key === "Home") {
        e.preventDefault();
        goToPage(1);
      } else if (e.key === "End") {
        e.preventDefault();
        goToPage(numPages);
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        setZoom(z => Math.min(MAX_ZOOM, Number((z + ZOOM_STEP).toFixed(2))));
      } else if (e.key === "-") {
        e.preventDefault();
        setZoom(z => Math.max(MIN_ZOOM, Number((z - ZOOM_STEP).toFixed(2))));
      } else if (e.key === "0" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setZoom(1.0);
      } else if (!e.metaKey && !e.ctrlKey) {
        const k = e.key.toLowerCase();
        if (k === "h") setTool("hand");
        else if (k === "v") setTool("select");
        else if (k === "p") { setMarkupBarOpen(true); setTool("ink"); }
        else if (k === "l") { setMarkupBarOpen(true); setTool("line"); }
        else if (k === "a") { setMarkupBarOpen(true); setTool("arrow"); }
        else if (k === "b") { setMarkupBarOpen(true); setTool("rect"); }
        else if (k === "o") { setMarkupBarOpen(true); setTool("ellipse"); }
        else if (k === "n") { setMarkupBarOpen(true); setTool("note"); }
        else if (k === "t") { setMarkupBarOpen(true); setTool("text"); }
        else if (k === "s") { setMarkupBarOpen(true); setTool("stamp"); }
        else if (k === "x") { setMarkupBarOpen(true); setTool("redact"); }
        else if (k === "m") { setMarkupBarOpen(true); setTool("measure"); }
        else if (k === "e") { setMarkupBarOpen(true); setTool("eraser"); }
        else if (k === "r") setRotation(r => (e.shiftKey ? (r + 270) % 360 : (r + 90) % 360));
      }
    };
    window.addEventListener("keydown", onWinKey);
    return () => window.removeEventListener("keydown", onWinKey);
  }, [
    pdfDoc,
    isActive,
    stepPage,
    goToPage,
    numPages,
    handleUndo,
    handleRedo,
    navigateBack,
    navigateForward,
    scrollMode,
    searchOpen,
    activeHitIdx,
    organizeOpen,
    docToolsTab,
    signatureModalOpen,
    diffModalOpen,
    propsModalOpen,
  ]);

  // Selection Popover handler capturing rotation-canonical merged Range.getClientRects()
  const handleStageMouseUp = useCallback(() => {
    if (tool !== "select") {
      setSelectionPopover(null);
      return;
    }
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) {
      setSelectionPopover(null);
      return;
    }
    const text = sel.toString().replace(/\s+/g, " ").trim();
    if (text.length < 2) {
      setSelectionPopover(null);
      return;
    }
    const anchorEl =
      sel.anchorNode instanceof HTMLElement ? sel.anchorNode : sel.anchorNode?.parentElement ?? null;
    const pageBox =
      anchorEl?.closest<HTMLElement>("[data-pdf-page-box]") ??
      anchorEl?.closest<HTMLElement>("[data-pdf-page]")?.querySelector<HTMLElement>("[data-pdf-page-box]") ??
      null;
    if (!pageBox) {
      setSelectionPopover(null);
      return;
    }
    const pageNum =
      Number(pageBox.dataset.pdfPageBox || pageBox.closest<HTMLElement>("[data-pdf-page]")?.dataset.pdfPage) ||
      currentPage;
    try {
      const range = sel.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      const rawCanonicalRects: NormRect[] = [];
      const pb = pageBox.getBoundingClientRect();
      if (pb.width > 0 && pb.height > 0) {
        for (const cr of Array.from(range.getClientRects())) {
          if (cr.width < 1 || cr.height < 1) continue;
          const x1 = Math.max(pb.left, cr.left);
          const y1 = Math.max(pb.top, cr.top);
          const x2 = Math.min(pb.right, cr.right);
          const y2 = Math.min(pb.bottom, cr.bottom);
          if (x2 <= x1 || y2 <= y1) continue;
          const nr: NormRect = {
            x: (x1 - pb.left) / pb.width,
            y: (y1 - pb.top) / pb.height,
            w: (x2 - x1) / pb.width,
            h: (y2 - y1) / pb.height,
          };
          if (nr.w > 0.002 && nr.h > 0.004) {
            rawCanonicalRects.push(screenToCanonicalRect(nr, rotation));
          }
        }
      }
      // P0/P1 FIX: Un-rotate to canonical space BEFORE merging so 90°/270° rotated lines merge accurately!
      const mergedCanonical = mergeSelectionRects(rawCanonicalRects);
      setSelectionPopover({
        text: text.slice(0, 500),
        page: pageNum,
        rects: mergedCanonical,
        x: Math.max(165, Math.min(window.innerWidth - 190, rect.left + rect.width / 2)),
        y: Math.max(64, rect.top - 10),
      });
    } catch {
      setSelectionPopover(null);
    }
  }, [tool, currentPage, rotation]);

  const saveQuickTextMarkup = (
    kind: "highlight" | "underline" | "squiggly" | "strikethrough",
    color: MarkupColor
  ) => {
    if (!selectionPopover) return;
    const now = new Date().toISOString();
    const sharedId = `hl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    if (selectionPopover.rects.length > 0) {
      handleAddAnnotation({
        id: sharedId,
        kind,
        page: selectionPopover.page,
        color,
        rects: selectionPopover.rects,
        quote: selectionPopover.text,
        author: researcherName,
        createdAt: now,
      });
    }
    if (kind === "highlight") {
      onAddHighlight({
        id: sharedId,
        publicationID: publication.id,
        pageNumber: selectionPopover.page,
        color,
        quote: selectionPopover.text,
        note: "",
        createdAt: now,
      });
    }
    window.getSelection()?.removeAllRanges();
    setSelectionPopover(null);
    const label = kind === "highlight" ? `${HIGHLIGHT_META[color].label} highlight` : kind;
    onToast(`Saved ${label} on p. ${selectionPopover.page}.`);
  };

  const handleDownloadLocalCopy = () => {
    if (!pdfBlob) return;
    const url = URL.createObjectURL(pdfBlob);
    const a = document.createElement("a");
    a.href = url;
    a.download = publication.localPDFName || `${publication.citekey || "paper"}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onToast(`Downloaded ${a.download}`);
  };

  // P2 FIX: Reliable hidden-iframe Print pipeline (burns annotations when present; avoids popup blockers!)
  const handlePrintPdf = async () => {
    if (!pdfBlob) return;
    try {
      let printBlob: Blob = pdfBlob;
      if (annotations.length > 0) {
        const buf = new Uint8Array(await pdfBlob.arrayBuffer());
        const { exportAnnotatedPdf } = await import("./pdf/pdfExporter");
        const burned = await exportAnnotatedPdf(buf, annotations);
        const copy = new Uint8Array(burned.byteLength);
        copy.set(burned);
        printBlob = new Blob([copy.buffer], { type: "application/pdf" });
      }
      const url = URL.createObjectURL(printBlob);
      const iframe = document.createElement("iframe");
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "0";
      iframe.src = url;
      iframe.onload = () => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          window.open(url, "_blank");
        }
        setTimeout(() => {
          iframe.remove();
          URL.revokeObjectURL(url);
        }, 60_000);
      };
      document.body.appendChild(iframe);
    } catch {
      onToast("Could not prepare PDF for printing.");
    }
  };

  const handlePresentationMode = () => {
    const el = rootContainerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen?.().catch(() => {
        onToast("Fullscreen blocked by browser.");
      });
    }
    setViewMenuOpen(false);
  };

  // Search computation across extracted pages (honors Case-Sensitive & Whole-Word toggles!)
  const searchHits = useMemo<SearchHit[]>(() => {
    const rawQ = searchQuery.trim();
    if (!rawQ || extractedPages.length === 0) return [];
    const escaped = rawQ.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    const pattern = searchWholeWord ? `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])` : escaped;
    let re: RegExp;
    try {
      re = new RegExp(pattern, searchCaseSensitive ? "gu" : "giu");
    } catch {
      return [];
    }

    const hits: SearchHit[] = [];
    for (const entry of extractedPages) {
      re.lastIndex = 0;
      const first = re.exec(entry.text);
      if (!first) continue;

      let count = 1;
      while (re.exec(entry.text) !== null) {
        count++;
        if (count > 500) break;
      }

      const idx = first.index;
      const matchLen = first[0].length;
      const start = Math.max(0, idx - 46);
      const end = Math.min(entry.text.length, idx + matchLen + 74);
      const prefix = start > 0 ? "…" : "";
      const suffix = end < entry.text.length ? "…" : "";
      const beforeSlice = entry.text.slice(start, idx).replace(/\s+/g, " ");
      const matchedSlice = first[0].replace(/\s+/g, " ");
      const afterSlice = entry.text.slice(idx + matchLen, end).replace(/\s+/g, " ");
      const snippet = `${prefix}${beforeSlice}${matchedSlice}${afterSlice}${suffix}`;

      hits.push({
        page: entry.page,
        snippet,
        matchIndex: prefix.length + beforeSlice.length,
        matchLength: matchedSlice.length,
        occurrencesOnPage: count,
      });
    }
    return hits;
  }, [extractedPages, searchQuery, searchCaseSensitive, searchWholeWord]);

  const totalSearchMatches = useMemo(
    () => searchHits.reduce((acc, h) => acc + h.occurrencesOnPage, 0),
    [searchHits]
  );

  useEffect(() => {
    setActiveHitIdx(0);
  }, [searchQuery, searchCaseSensitive, searchWholeWord]);

  const jumpToSearchHit = (idx: number) => {
    if (searchHits.length === 0) return;
    const wrapped = ((idx % searchHits.length) + searchHits.length) % searchHits.length;
    setActiveHitIdx(wrapped);
    goToPage(searchHits[wrapped].page);
  };
  jumpToSearchHitRef.current = jumpToSearchHit;

  // Current page extracted text & reading time estimate
  const currentPageText = useMemo(
    () => extractedPages.find(p => p.page === currentPage)?.text ?? "",
    [extractedPages, currentPage]
  );

  const pinnedPageText = useMemo(
    () => (pinnedPage ? extractedPages.find(p => p.page === pinnedPage)?.text ?? "" : ""),
    [extractedPages, pinnedPage]
  );

  const estRemainingMinutes = useMemo(() => {
    if (numPages <= 0) return 0;
    const totalWords = extractedPages.reduce((acc, p) => acc + (p.text ? p.text.split(/\s+/).length : 0), 0);
    const estTotal = totalWords > 0 ? Math.max(1, Math.round(totalWords / 210)) : Math.max(2, numPages * 2);
    const ratioLeft = Math.max(0, (numPages - currentPage + 1) / numPages);
    return Math.max(1, Math.round(estTotal * ratioLeft));
  }, [extractedPages, numPages, currentPage]);

  // Read Aloud (Web Speech API)
  const speakCurrentPage = useCallback(
    (rateOverride?: number) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        onToast("Read Aloud is not supported in this browser.");
        return;
      }
      const text = currentPageText.trim();
      if (!text) {
        onToast(
          extractingText
            ? "Still extracting text from this PDF. Try again in a moment."
            : `No selectable text found on page ${currentPage}.`
        );
        return;
      }
      window.speechSynthesis.cancel();
      // Chunk long page text into sentence groups (<= 220 chars) to prevent Chrome/macOS 15s Web Speech stalls
      const sentences = text.match(/[^.!?]+[.!?]*\s*/g) ?? [text];
      const chunks: string[] = [];
      let buf = "";
      for (const s of sentences) {
        if ((buf + s).length > 220 && buf.trim().length > 0) {
          chunks.push(buf.trim());
          buf = s;
        } else {
          buf += s;
        }
      }
      if (buf.trim().length > 0) chunks.push(buf.trim());
      const rate = rateOverride ?? speechRate;
      setIsSpeaking(true);
      chunks.forEach((chunk, idx) => {
        const u = new SpeechSynthesisUtterance(chunk);
        u.rate = rate;
        if (idx === chunks.length - 1) {
          u.onend = () => setIsSpeaking(false);
        }
        u.onerror = () => setIsSpeaking(false);
        window.speechSynthesis.speak(u);
      });
    },
    [currentPage, currentPageText, extractingText, onToast, speechRate]
  );

  const toggleReadAloud = () => {
    if (isSpeaking) {
      stopSpeech();
    } else {
      speakCurrentPage();
    }
  };

  // Stop speech when navigating pages so narration never drifts out of sync
  useEffect(() => {
    if (isSpeaking) {
      stopSpeech();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage]);

  // File attach handler
  const handleFileSelected = async (file: File | null | undefined) => {
    if (!file) return;
    if (file.type && file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      onToast("Please attach a valid .pdf file.");
      return;
    }
    try {
      await onAttachPDF(file);
    } catch (err) {
      onToast(`Failed to attach PDF: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  // Highlights helpers
  const pubHighlights = useMemo(
    () =>
      highlights
        .filter(h => h.publicationID === publication.id)
        .sort((a, b) => a.pageNumber - b.pageNumber || b.createdAt.localeCompare(a.createdAt)),
    [highlights, publication.id]
  );

  const extractedTerms = useMemo(
    () => extractAcronymGlossary(extractedPages.map(p => p.text)),
    [extractedPages]
  );

  const pdfAudit = useMemo(() => auditPdfPages(extractedPages), [extractedPages]);
  const parsedBibRefs = useMemo(() => parseBibliographyFromPages(extractedPages), [extractedPages]);
  const referencesPageSet = useMemo(() => new Set(parsedBibRefs.map(r => r.page)), [parsedBibRefs]);

  const fetchSingleRefPdf = useCallback(
    async (r: (typeof parsedBibRefs)[number]): Promise<"ready" | "needs_copy" | "error"> => {
      setRefTraceStatus(prev => ({
        ...prev,
        [r.id]: { state: "checking", detail: "Resolving article & public PDF…" },
      }));
      const livePubs = allPublicationsRef.current;
      const existing = matchReferenceToPublication(r, livePubs);
      if (existing?.hasLocalPDF) {
        const citedTag = `cited-by:${publication.citekey}`;
        const needsLink =
          !(existing.relatedIDs ?? []).includes(publication.id) ||
          !existing.tags.some(t => t.toLowerCase() === citedTag.toLowerCase());
        if (needsLink && onAddAndAttachRefPDF) {
          await onAddAndAttachRefPDF(
            {
              ...existing,
              tags: Array.from(new Set([...existing.tags, "traced-reference", citedTag])),
              relatedIDs: Array.from(new Set([...(existing.relatedIDs ?? []), publication.id])),
            },
            null
          );
        }
        setRefTraceStatus(prev => ({
          ...prev,
          [r.id]: { state: "ready", detail: "Already downloaded in library", pubId: existing.id },
        }));
        return "ready";
      }

      let resolvedDoi = existing?.doi || r.doi;
      let resolvedArxiv = existing?.arxivID || r.arxiv;
      let resolvedOpenAccessUrl: string | undefined;
      let resolvedPdfCandidates: string[] = [];
      let resolvedPub: Publication = existing ?? parsedRefToPublication(r, publication.citekey);

      // Enrich authoritative Title, Authors, Venue & Abstract via Crossref/arXiv whenever DOI/arXiv is present!
      if (!existing && (resolvedDoi || resolvedArxiv)) {
        try {
          const official = await resolveDOIorArxiv(resolvedDoi || `arXiv:${resolvedArxiv}`);
          resolvedPub = {
            ...official,
            id: resolvedPub.id,
            doi: official.doi || resolvedDoi,
            arxivID: official.arxivID || resolvedArxiv,
            notes: resolvedPub.notes,
          };
        } catch {
          // Non-fatal: keep cleanly parsed local reference metadata
        }
      }

      // Multi-source scholarly discovery (OpenAlex + arXiv + Europe PMC) to find BOTH metadata & ALL legal OA PDF mirrors
      if (!resolvedArxiv || resolvedPdfCandidates.length === 0) {
        try {
          const cleanTitle = (existing?.title || r.titleGuess).replace(/\s+/g, " ").trim();
          const query = [cleanTitle, r.firstAuthorSurname, r.year].filter(Boolean).join(" ").trim();
          if (query.length >= 6) {
            const hits = await searchScientificLiterature({ query, source: "all" });
            const stop = new Set(["the", "and", "for", "with", "from", "that", "this", "using", "based", "into", "over"]);
            const wantTokens = cleanTitle
              .toLowerCase()
              .replace(/[^a-z0-9\s]/g, " ")
              .split(/\s+/)
              .filter(t => t.length >= 3 && !stop.has(t));
            const matchingHits = hits.filter(h => {
              if (r.year && h.year && Math.abs(h.year - Number(r.year)) > 3) return false;
              const got = new Set(
                h.title
                  .toLowerCase()
                  .replace(/[^a-z0-9\s]/g, " ")
                  .split(/\s+/)
                  .filter(t => t.length >= 3)
              );
              if (wantTokens.length === 0) return false;
              const overlap = wantTokens.filter(t => got.has(t)).length / wantTokens.length;
              return overlap >= 0.42;
            });
            // Prefer a matching hit that actually has an OA PDF or arXiv ID!
            const best =
              matchingHits.find(h => Boolean(h.arxivID || h.pdfUrl || (h.pdfCandidates?.length ?? 0) > 0)) ??
              matchingHits[0];
            if (best) {
              resolvedDoi = best.doi ?? resolvedDoi;
              resolvedArxiv = best.arxivID ?? resolvedArxiv;
              resolvedOpenAccessUrl = best.pdfUrl ?? resolvedOpenAccessUrl;
              const merged = new Set<string>([
                ...resolvedPdfCandidates,
                ...(best.pdfCandidates ?? []),
                ...(best.pdfUrl ? [best.pdfUrl] : []),
              ]);
              for (const mh of matchingHits.slice(0, 3)) {
                if (mh.pdfUrl) merged.add(mh.pdfUrl);
                for (const c of mh.pdfCandidates ?? []) merged.add(c);
                if (mh.arxivID && !resolvedArxiv) resolvedArxiv = mh.arxivID;
              }
              resolvedPdfCandidates = Array.from(merged);
              if (!existing) {
                resolvedPub = {
                  ...searchResultToPublication(best),
                  id: resolvedPub.id,
                  tags: Array.from(new Set(["traced-reference", `cited-by:${publication.citekey}`])),
                  relatedIDs: [publication.id],
                };
              } else {
                resolvedPub = {
                  ...existing,
                  doi: existing.doi || best.doi,
                  arxivID: existing.arxivID || best.arxivID,
                  venue: existing.venue || best.venue,
                  abstractText: existing.abstractText || best.abstractText,
                };
              }
            }
          }
        } catch {
          // Non-fatal: continue with extracted citation metadata
        }
      }

      const linkedPub: Publication = {
        ...resolvedPub,
        doi: resolvedPub.doi || resolvedDoi,
        arxivID: resolvedPub.arxivID || resolvedArxiv,
        tags: Array.from(new Set([...resolvedPub.tags, "traced-reference", `cited-by:${publication.citekey}`])),
        relatedIDs: Array.from(new Set([...(resolvedPub.relatedIDs ?? []), publication.id])),
      };

      if (!resolvedDoi && !resolvedArxiv && !resolvedOpenAccessUrl && resolvedPdfCandidates.length === 0) {
        if (!existing && onImportPublication) onImportPublication(linkedPub);
        else if (existing && onAddAndAttachRefPDF) await onAddAndAttachRefPDF(linkedPub, null);
        setRefTraceStatus(prev => ({
          ...prev,
          [r.id]: {
            state: "needs_copy",
            detail: "Metadata linked — no public OA PDF URL found",
            pubId: linkedPub.id,
          },
        }));
        return "needs_copy";
      }

      try {
        const { file, sourceUrl } = await downloadOpenAccessPDF({
          title: linkedPub.title,
          citekey: linkedPub.citekey,
          doi: resolvedDoi,
          arxivID: resolvedArxiv,
          pdfUrl: resolvedOpenAccessUrl,
          pdfCandidates: resolvedPdfCandidates,
        });
        if (onAddAndAttachRefPDF) {
          await onAddAndAttachRefPDF(linkedPub, file);
        }
        const host = (() => {
          try {
            return new URL(sourceUrl).hostname;
          } catch {
            return "OA repository";
          }
        })();
        setRefTraceStatus(prev => ({
          ...prev,
          [r.id]: { state: "ready", detail: `Saved ${formatByteSize(file.size)} from ${host}`, pubId: linkedPub.id },
        }));
        return "ready";
      } catch {
        if (!existing && onImportPublication) onImportPublication(linkedPub);
        else if (existing && onAddAndAttachRefPDF) await onAddAndAttachRefPDF(linkedPub, null);
        setRefTraceStatus(prev => ({
          ...prev,
          [r.id]: {
            state: "needs_copy",
            detail: resolvedDoi ? `Linked (${resolvedDoi}) — publisher-gated PDF` : "Metadata linked — no open PDF copy",
            pubId: linkedPub.id,
          },
        }));
        return "needs_copy";
      }
    },
    [onAddAndAttachRefPDF, onImportPublication, publication.citekey, publication.id]
  );

  const importAllParsedReferences = useCallback(() => {
    if (!onImportPublication || parsedBibRefs.length === 0) return;
    const livePubs = allPublicationsRef.current;
    let added = 0;
    for (const r of parsedBibRefs.slice(0, 120)) {
      if (matchReferenceToPublication(r, livePubs)) continue;
      const base = parsedRefToPublication(r, publication.citekey);
      onImportPublication({
        ...base,
        tags: Array.from(new Set([...base.tags, "traced-reference", `cited-by:${publication.citekey}`])),
        relatedIDs: [publication.id],
      });
      added++;
    }
    onToast(
      added > 0
        ? `Linked ${added} cited article(s) from this PDF into your library & Knowledge Graph.`
        : "All extracted references are already linked in your library."
    );
  }, [onImportPublication, onToast, parsedBibRefs, publication.citekey, publication.id]);

  const traceAllReferencePdfs = useCallback(async () => {
    if (tracingAllRefs || parsedBibRefs.length === 0) return;
    const livePubs = allPublicationsRef.current;
    // Prioritize already-downloaded local library matches first (instant green!), then DOI/arXiv refs, then title-only refs (up to 120)
    const alreadyLocal: typeof parsedBibRefs = [];
    const withId: typeof parsedBibRefs = [];
    const titleOnly: typeof parsedBibRefs = [];
    for (const r of parsedBibRefs.slice(0, 120)) {
      const m = matchReferenceToPublication(r, livePubs);
      if (m?.hasLocalPDF) alreadyLocal.push(r);
      else if (r.doi || r.arxiv) withId.push(r);
      else titleOnly.push(r);
    }
    const sorted = [...alreadyLocal, ...withId, ...titleOnly];
    setTracingAllRefs(true);
    let checked = 0;
    let ready = 0;
    setTraceProgress({ checked: 0, total: sorted.length, ready: 0 });
    // Paced concurrency (<= 3 concurrent requests, matching Day-1 Zotero core.mjs fairness rule)
    let cursor = 0;
    const worker = async () => {
      while (cursor < sorted.length) {
        const idx = cursor++;
        const r = sorted[idx]!;
        const outcome = await fetchSingleRefPdf(r);
        checked++;
        if (outcome === "ready") ready++;
        setTraceProgress({ checked, total: sorted.length, ready });
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setTracingAllRefs(false);
    onToast(`Resolved ${checked} cited article(s): ${ready} PDF(s) saved & live-linked in Citation Graph.`);
  }, [fetchSingleRefPdf, onToast, parsedBibRefs, tracingAllRefs]);
  const detectedHeadings = useMemo(() => autoDetectPdfHeadings(extractedPages), [extractedPages]);
  const docStats = useMemo(
    () => computePdfDocumentStats(extractedPages, parsedBibRefs, detectedHeadings),
    [extractedPages, parsedBibRefs, detectedHeadings]
  );
  const popoverResolvedRefs = useMemo(
    () => (selectionPopover ? resolveInlineCitations(selectionPopover.text, parsedBibRefs) : []),
    [selectionPopover, parsedBibRefs]
  );
  const popoverFigRef = useMemo(
    () => (selectionPopover ? resolveFigureOrTableMention(selectionPopover.text, extractedPages) : null),
    [selectionPopover, extractedPages]
  );
  const pdfAuditAlertCount = useMemo(
    () => pdfAudit.stats.filter(s => s.status !== "consistent").length,
    [pdfAudit.stats]
  );

  const filteredHighlights = useMemo(
    () => (filterColor === "all" ? pubHighlights : pubHighlights.filter(h => h.color === filterColor)),
    [pubHighlights, filterColor]
  );

  const grabPageExcerpt = () => {
    const selection = typeof window !== "undefined" ? window.getSelection()?.toString().trim() : "";
    if (selection && selection.length > 8) {
      setDraftQuote(selection.slice(0, 420));
      onToast("Captured selected text.");
      return;
    }
    const clean = currentPageText.replace(/\s+/g, " ").trim();
    if (!clean) {
      onToast(extractingText ? "Extracting page text…" : "No text available on this page to grab.");
      return;
    }
    const sentences = clean.split(/(?<=[.!?])\s+/).filter(s => s.length > 24);
    const excerpt = (sentences.slice(0, 2).join(" ") || clean).slice(0, 320);
    setDraftQuote(excerpt);
    onToast(`Grabbed excerpt from p. ${currentPage}.`);
  };

  const handleSubmitHighlight = (e: React.FormEvent) => {
    e.preventDefault();
    const q = draftQuote.trim();
    const n = draftNote.trim();
    if (!q && !n) {
      onToast("Enter a quote or margin note to save a highlight.");
      return;
    }
    const newHighlight: StudioHighlight = {
      id: `hl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      publicationID: publication.id,
      pageNumber: currentPage,
      color: activeColor,
      quote: q || `(Page ${currentPage} annotation)`,
      note: n,
      createdAt: new Date().toISOString(),
    };
    onAddHighlight(newHighlight);
    setDraftQuote("");
    setDraftNote("");
    onToast(`Saved ${HIGHLIGHT_META[activeColor].label} highlight on p. ${currentPage}.`);
  };

  // Toggle Pin Page Peek
  const handleTogglePin = () => {
    if (pinnedPage === currentPage) {
      setPinnedPage(null);
      onToast("Unpinned reference page.");
    } else {
      setPinnedPage(currentPage);
      setPinCollapsed(false);
      onToast(`Pinned p. ${currentPage} for side-by-side reference.`);
    }
  };

  // Compute spread rows for ALL pages (continuous scroll) or active page/spread (page mode)
  const spreadRows = useMemo(() => {
    if (!pdfDoc || numPages <= 0) return [];
    const allRows = groupPagesForSpreads(numPages, spreadMode);
    if (scrollMode === "page") {
      const match = allRows.find(row => row.includes(currentPage));
      return match ? [match] : [[currentPage]];
    }
    return allRows;
  }, [pdfDoc, numPages, spreadMode, scrollMode, currentPage]);

  const sidebarOnlyHighlightCountByPage = useMemo(() => {
    const annotIds = new Set(annotations.map(a => a.id));
    const map = new Map<number, number>();
    for (const h of pubHighlights) {
      if (!annotIds.has(h.id)) {
        map.set(h.pageNumber, (map.get(h.pageNumber) ?? 0) + 1);
      }
    }
    return map;
  }, [pubHighlights, annotations]);

  const annotationsByPage = useMemo(() => {
    const map = new Map<number, PageAnnotation[]>();
    for (const a of annotations) {
      const list = map.get(a.page);
      if (list) list.push(a);
      else map.set(a.page, [a]);
    }
    return map;
  }, [annotations]);

  const comparePub = otherPublications.find(p => p.id === comparePubId) ?? null;

  // -------------------------------------------------------------------------
  // Empty State (pdfBlob === null): Local PDF Drop Zone + Real Source Links
  // -------------------------------------------------------------------------
  if (!pdfBlob) {
    const cleanDoi = publication.doi?.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "");
    const cleanArxiv = publication.arxivID?.trim().replace(/^https?:\/\/arxiv\.org\/(abs|pdf)\//i, "").replace(/\.pdf$/i, "");
    return (
      <div
        className="flex h-full min-h-[460px] flex-col bg-[var(--bg)]"
        onDragOver={e => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={async e => {
          e.preventDefault();
          setIsDragging(false);
          const dropped = e.dataTransfer.files?.[0];
          await handleFileSelected(dropped);
        }}
      >
        <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg)] px-2.5">
          <div className="flex min-w-0 items-center gap-1">
            {onBackToLibrary && (
              <button
                type="button"
                onClick={onBackToLibrary}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded px-2 text-xs font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Library</span>
              </button>
            )}
            <span className="mx-0.5 h-3.5 w-px bg-[var(--border)]" aria-hidden="true" />
            {onSelectPublication && allPublications.length > 0 && (
              <select
                value={publication.id}
                onChange={e => onSelectPublication(e.target.value)}
                aria-label="Switch paper"
                className="h-7 max-w-[380px] truncate rounded border border-transparent bg-transparent px-2 pr-6 font-serif text-[13.5px] font-medium text-[var(--ink)] outline-none hover:bg-[var(--surface-alt)] focus:border-[var(--accent)]"
              >
                {allPublications.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                    {!p.hasLocalPDF ? " (no PDF)" : ""}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {aiChatNode && (
              <button
                type="button"
                onClick={() => {
                  setDrawerTab("ai");
                  setDrawerOpen(v => (drawerTab === "ai" ? !v : true));
                }}
                className={`inline-flex h-7 items-center gap-1.5 rounded px-2 text-xs font-medium transition-colors ${
                  drawerOpen && drawerTab === "ai"
                    ? "bg-[var(--accent-subtle)] text-[var(--accent)]"
                    : "text-[var(--ink-2)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>AI Chat</span>
              </button>
            )}
            {paperInspectorNode && (
              <button
                type="button"
                onClick={() => {
                  setDrawerTab("paper");
                  setDrawerOpen(v => (drawerTab === "paper" ? !v : true));
                }}
                className={`inline-flex h-7 items-center gap-1.5 rounded px-2 text-xs font-medium transition-colors ${
                  drawerOpen && drawerTab === "paper"
                    ? "bg-[var(--accent-subtle)] text-[var(--accent)]"
                    : "text-[var(--ink-2)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
                }`}
              >
                <PanelRightOpen className="h-3.5 w-3.5" />
                <span>Paper Info</span>
              </button>
            )}
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={async e => {
            const file = e.target.files?.[0];
            e.target.value = "";
            await handleFileSelected(file);
          }}
        />

        <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex flex-1 items-center justify-center p-6">
        <div
          className={`w-full max-w-lg rounded border border-dashed p-6 text-left transition-colors ${
            isDragging
              ? "border-[var(--accent)] bg-[var(--accent-subtle)]"
              : "border-[var(--border)] bg-[var(--surface)]"
          }`}
        >
          <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--muted)]">
            <FileText className="h-3.5 w-3.5" />
            <span>No local PDF attached · {publication.citekey || publication.id}</span>
          </div>
          <h3 className="mt-2 text-sm font-semibold text-[var(--ink)]">{publication.title}</h3>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">
            Drop a local <span className="font-mono text-[var(--ink)]">.pdf</span> file here or select one from disk.
            PDFs are stored locally in browser IndexedDB and rendered offline via PDF.js; no document bytes are uploaded.
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {(cleanArxiv || cleanDoi || publication.title) && (
              <button
                type="button"
                disabled={fetchingOA}
                onClick={async () => {
                  setFetchingOA(true);
                  setDownloadProgress(null);
                  try {
                    const { file, sourceUrl } = await downloadOpenAccessPDF(
                      {
                        title: publication.title,
                        citekey: publication.citekey,
                        arxivID: cleanArxiv,
                        doi: cleanDoi,
                      },
                      progress => setDownloadProgress(progress)
                    );
                    await onAttachPDF(file);
                    const host = (() => {
                      try {
                        return new URL(sourceUrl).hostname;
                      } catch {
                        return "open-access mirror";
                      }
                    })();
                    onToast(`Downloaded ${file.name} (${formatByteSize(file.size)}) from ${host}.`);
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : "No legal Open-Access PDF found.");
                  } finally {
                    setFetchingOA(false);
                    setDownloadProgress(null);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded border border-[var(--accent)] bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                {fetchingOA ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                {fetchingOA ? "Downloading OA PDF…" : "Download Open-Access PDF"}
              </button>
            )}

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
            >
              <Upload className="h-3.5 w-3.5" />
              Attach Local PDF…
            </button>

            {cleanArxiv && (
              <a
                href={`https://arxiv.org/pdf/${encodeURIComponent(cleanArxiv)}.pdf`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 font-mono text-xs text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                arXiv PDF ({cleanArxiv})
                <ArrowUpRight className="h-3 w-3" />
              </a>
            )}

            {cleanDoi && (
              <a
                href={`https://doi.org/${encodeURI(cleanDoi)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 font-mono text-xs text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                DOI ({cleanDoi})
                <ArrowUpRight className="h-3 w-3" />
              </a>
            )}
          </div>

          {fetchingOA && downloadProgress && (
            <div className="mt-4 space-y-1.5 border-t border-[var(--border)] pt-3 font-mono text-[11px]">
              <div className="flex items-center justify-between gap-2 text-[var(--ink)]">
                <span className="truncate font-medium">{downloadProgress.message}</span>
                {downloadProgress.percent !== null && (
                  <span className="shrink-0 tabular-nums text-[var(--accent)]">{downloadProgress.percent}%</span>
                )}
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-sm bg-[var(--surface-alt)]">
                <div
                  className={`h-full bg-[var(--accent)] transition-[width] duration-150 ${
                    downloadProgress.percent === null ? "w-1/3 animate-pulse" : ""
                  }`}
                  style={downloadProgress.percent !== null ? { width: `${downloadProgress.percent}%` } : undefined}
                />
              </div>
              <div className="space-y-0.5 text-[10.5px] text-[var(--muted)]">
                <div className="truncate">
                  <span className="text-[var(--ink)]">From:</span>{" "}
                  {downloadProgress.sourceUrl ?? downloadProgress.sourceHost}
                  {downloadProgress.totalAttempts > 1 && (
                    <span> ({downloadProgress.attempt}/{downloadProgress.totalAttempts})</span>
                  )}
                </div>
                <div className="truncate">
                  <span className="text-[var(--ink)]">To:</span> {downloadProgress.destination}
                </div>
              </div>
            </div>
          )}
        </div>
        </div>
        {drawerOpen && (paperInspectorNode || aiChatNode) && (
          <aside className="flex w-[min(92vw,356px)] shrink-0 flex-col border-l border-[var(--border)] bg-[var(--panel-bg)] max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-30 max-md:shadow-xl md:w-[348px] xl:w-[364px]">
            {drawerTab === "ai" && aiChatNode ? (
              <div className="min-h-0 flex-1 overflow-hidden p-2.5">{aiChatNode}</div>
            ) : (
              paperInspectorNode
            )}
          </aside>
        )}
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Active PDF Studio Reader Workspace
  // -------------------------------------------------------------------------
  return (
    <div
      ref={rootContainerRef}
      tabIndex={-1}
      onDragOver={e => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={async e => {
        e.preventDefault();
        setIsDragging(false);
        const dropped = e.dataTransfer.files?.[0];
        if (dropped) await handleFileSelected(dropped);
      }}
      className="relative flex h-full min-h-[560px] flex-col overflow-hidden bg-[var(--bg)] text-[var(--ink)] outline-none"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={async e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          await handleFileSelected(file);
        }}
      />

      {isDragging && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-[var(--bg)]/85 backdrop-blur-[1px]">
          <div className="rounded-xl border-2 border-dashed border-[var(--accent)] bg-[var(--surface)] px-8 py-6 text-center shadow-lg">
            <Upload className="mx-auto h-6 w-6 text-[var(--accent)]" />
            <p className="mt-2 text-sm font-semibold text-[var(--ink)]">Drop PDF to replace current manuscript</p>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* Single-Row Quiet PDF Reader Bar (40px + 2px progress hairline)    */}
      {/* ================================================================= */}
      {zenFocus ? (
        <div className="pointer-events-none fixed right-4 top-14 z-40 flex items-center gap-1.5">
          <span className="pointer-events-auto inline-flex items-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg)]/95 px-2.5 py-1 font-mono text-[11px] text-[var(--ink)] shadow-lg backdrop-blur-sm">
            <span>p.{currentPage}/{numPages || "–"}</span>
            <span className="text-[var(--border-strong)]">·</span>
            <button
              type="button"
              onClick={() => setZenFocus(false)}
              className="font-medium text-[var(--accent)] hover:underline"
            >
              Exit Zen Focus (Esc)
            </button>
          </span>
        </div>
      ) : (
      <div className="relative flex h-10 shrink-0 items-center justify-between gap-1 border-b border-[var(--border)] bg-[var(--bg)] px-1.5 sm:gap-2 sm:px-2.5">
        {/* Left: Back to Library, Thumbnails/TOC toggle, Page Nav, Zoom + Fit */}
        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
          {onBackToLibrary && (
            <button
              type="button"
              onClick={onBackToLibrary}
              title="Back to Library List"
              className="inline-flex h-7 items-center gap-1 rounded-[3px] px-1.5 text-xs font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--ink)] sm:px-2"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Library</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setLeftRailOpen(v => !v)}
            disabled={!pdfDoc}
            title={leftRailOpen ? "Hide Page Thumbnails & Outline" : "Show Page Thumbnails & Table of Contents"}
            aria-label="Toggle Page Thumbnails and Outline"
            className={`inline-flex h-7 w-7 items-center justify-center rounded-[3px] transition-colors disabled:opacity-40 ${
              leftRailOpen
                ? "bg-[var(--accent-subtle)] text-[var(--accent)]"
                : "text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            }`}
          >
            <PanelLeftOpen className="h-3.5 w-3.5" />
          </button>

          <span className="mx-0.5 hidden h-3.5 w-px bg-[var(--border)] sm:inline-block" aria-hidden="true" />

          <div className="inline-flex items-center rounded-[3px] border border-[var(--border)] bg-[var(--surface-alt)] p-0.5">
            <button
              type="button"
              onClick={() => stepPage(-1)}
              disabled={currentPage <= 1 || !pdfDoc}
              title="Previous Page (←)"
              aria-label="Previous Page"
              className="inline-flex h-6 w-6 items-center justify-center rounded-[2px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--ink)] disabled:opacity-30"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <form
              onSubmit={e => {
                e.preventDefault();
                const parsed = Number.parseInt(pageInput, 10);
                if (!Number.isNaN(parsed)) goToPage(parsed);
                else setPageInput(String(currentPage));
              }}
              className="flex items-center gap-1 px-1 font-mono text-[11px] tabular-nums"
            >
              <input
                type="text"
                inputMode="numeric"
                value={pageInput}
                onChange={e => setPageInput(e.target.value.replace(/[^\d]/g, ""))}
                onBlur={() => {
                  const parsed = Number.parseInt(pageInput, 10);
                  if (!Number.isNaN(parsed)) goToPage(parsed);
                  else setPageInput(String(currentPage));
                }}
                aria-label="Current Page Number"
                className="w-7 rounded-[2px] border border-transparent bg-[var(--bg)] px-0.5 py-0.5 text-center font-mono text-[11px] font-semibold text-[var(--ink)] focus:border-[var(--accent)]"
              />
              <span className="pr-0.5 text-[var(--muted)]">/ {numPages || "–"}</span>
            </form>
            <button
              type="button"
              onClick={() => stepPage(1)}
              disabled={currentPage >= numPages || !pdfDoc}
              title="Next Page (→)"
              aria-label="Next Page"
              className="inline-flex h-6 w-6 items-center justify-center rounded-[2px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--ink)] disabled:opacity-30"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Mobile <640px: single high-signal return button only after a citation jump */}
          {navBackStack.length > 0 && (
            <button
              type="button"
              onClick={navigateBack}
              title="Return to citation origin (Alt+←)"
              aria-label="Jump Back"
              className="inline-flex h-7 w-7 items-center justify-center rounded-[3px] bg-[var(--accent-subtle)] text-[var(--accent)] sm:hidden"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
          )}

          {/* Desktop >=640px: permanently reserved history slot prevents mid-reading toolbar shift */}
          <div className="hidden items-center gap-0.5 sm:inline-flex">
            <button
              type="button"
              onClick={navigateBack}
              disabled={navBackStack.length === 0}
              title="Jump Back (Alt+← / ⌘[)"
              aria-label="Jump Back"
              className="inline-flex h-7 w-7 items-center justify-center rounded-[3px] text-[var(--ink-2)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-25"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={navigateForward}
              disabled={navForwardStack.length === 0}
              title="Jump Forward (Alt+→ / ⌘])"
              aria-label="Jump Forward"
              className="inline-flex h-7 w-7 items-center justify-center rounded-[3px] text-[var(--ink-2)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-25"
            >
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <span aria-hidden="true" className="mx-0.5 hidden h-3.5 w-px bg-[var(--border)] sm:inline-block" />

          <div className="inline-flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => setZoom(z => Math.max(MIN_ZOOM, Number((z - ZOOM_STEP).toFixed(2))))}
              disabled={zoom <= MIN_ZOOM}
              title="Zoom Out (-)"
              aria-label="Zoom Out"
              className="hidden h-7 w-7 items-center justify-center rounded-[3px] text-[var(--ink-2)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--ink)] disabled:opacity-30 sm:inline-flex"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <select
              aria-label="Zoom Preset"
              value={String(Math.round(zoom * 100))}
              onChange={e => {
                const v = e.target.value;
                if (v === "fit-width" || v === "fit-page") applyFitZoom(v);
                else setZoom(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(v) / 100)));
              }}
              className="h-7 w-[64px] rounded-[3px] border border-transparent bg-transparent pl-1.5 font-mono text-[11.5px] font-medium tabular-nums text-[var(--ink)] outline-none transition-colors hover:bg-[var(--surface-alt)] focus-visible:border-[var(--accent)] sm:w-[72px]"
            >
              {![50, 75, 100, 125, 150, 200, 300].includes(Math.round(zoom * 100)) && (
                <option value={String(Math.round(zoom * 100))}>{Math.round(zoom * 100)}%</option>
              )}
              <option value="fit-width">Fit Width</option>
              <option value="fit-page">Fit Page</option>
              <option value="50">50%</option>
              <option value="75">75%</option>
              <option value="100">100%</option>
              <option value="125">125%</option>
              <option value="150">150%</option>
              <option value="200">200%</option>
              <option value="300">300%</option>
            </select>
            <button
              type="button"
              onClick={() => setZoom(z => Math.min(MAX_ZOOM, Number((z + ZOOM_STEP).toFixed(2))))}
              disabled={zoom >= MAX_ZOOM}
              title="Zoom In (+)"
              aria-label="Zoom In"
              className="hidden h-7 w-7 items-center justify-center rounded-[3px] text-[var(--ink-2)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--ink)] disabled:opacity-30 sm:inline-flex"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          <span aria-hidden="true" className="mx-0.5 hidden h-3.5 w-px bg-[var(--border)] md:inline-block" />

          {/* Select Text vs Hand Pan Tool */}
          <div
            role="group"
            aria-label="Cursor Mode"
            className="hidden h-7 items-center rounded-[3px] border border-[var(--border)] bg-[var(--surface-alt)] p-0.5 md:inline-flex"
          >
            <button
              type="button"
              onClick={() => setTool("select")}
              title="Text Selection Tool (V)"
              aria-label="Text Selection Tool"
              className={`inline-flex h-[22px] w-6 items-center justify-center rounded-[2px] transition-colors ${
                tool === "select"
                  ? "bg-[var(--surface)] text-[var(--accent)] ring-1 ring-[var(--border-strong)]/50"
                  : "text-[var(--muted)] hover:text-[var(--ink)]"
              }`}
            >
              <MousePointer2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTool("hand")}
              title="Hand Pan Tool (H)"
              aria-label="Hand Pan Tool"
              className={`inline-flex h-[22px] w-6 items-center justify-center rounded-[2px] transition-colors ${
                tool === "hand"
                  ? "bg-[var(--surface)] text-[var(--accent)] ring-1 ring-[var(--border-strong)]/50"
                  : "text-[var(--muted)] hover:text-[var(--ink)]"
              }`}
            >
              <Hand className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Center: Editorial Running-Header Switcher */}
        <div className="hidden min-w-0 flex-1 items-center justify-center gap-1.5 overflow-hidden px-2 lg:flex">
          {onSelectPublication && allPublications.length > 1 ? (
            <select
              value={publication.id}
              onChange={e => onSelectPublication(e.target.value)}
              aria-label="Switch paper"
              className="h-7 min-w-0 flex-1 max-w-[280px] truncate rounded-[3px] border border-transparent bg-transparent pl-2 font-serif text-[13px] font-medium tracking-[-0.01em] text-[var(--ink)] outline-none transition-colors hover:border-[var(--border)] hover:bg-[var(--surface-alt)] focus-visible:border-[var(--accent)] xl:max-w-[340px]"
            >
              {allPublications.map(p => (
                <option key={p.id} value={p.id}>
                  {p.title}
                  {!p.hasLocalPDF ? " (no PDF)" : ""}
                </option>
              ))}
            </select>
          ) : (
            <span
              className="max-w-[360px] truncate font-serif text-[13px] font-medium tracking-[-0.01em] text-[var(--ink)]"
              title={publication.title}
            >
              {publication.title}
            </span>
          )}
          {numPages > 0 && (
            <>
              <span aria-hidden="true" className="text-[var(--border-strong)]">·</span>
              <span
                className="shrink-0 font-mono text-[10.5px] tracking-[-0.02em] tabular-nums text-[var(--muted)]"
                title={`${Math.round((currentPage / numPages) * 100)}% read · ~${estRemainingMinutes} min remaining`}
              >
                {estRemainingMinutes}m left
              </span>
            </>
          )}
        </div>

        {/* Right: Color-Coded Calm Actions (Refs & Graph | Annotate | AI | Tools | Search & Panel) */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setGraphModalOpen(true)}
            disabled={!pdfDoc}
            title="Get All Articles Mentioned in This PDF & Open Interactive Obsidian-Style Citation Graph"
            aria-label="Open Citation Graph and Trace References"
            className={`inline-flex h-7 items-center gap-1.5 rounded-[4px] border px-2 text-[12px] font-semibold transition-colors disabled:opacity-35 ${
              graphModalOpen
                ? "border-[#7a3ff2] bg-[#7a3ff2] text-white dark:border-[#a580ff] dark:bg-[#7a3ff2]"
                : "border-[#7a3ff2]/35 bg-[#7a3ff2]/10 text-[#682bd7] hover:bg-[#7a3ff2]/18 dark:border-[#a580ff]/40 dark:bg-[#a580ff]/15 dark:text-[#c7b0ff]"
            }`}
          >
            <Network className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">Refs &amp; Graph</span>
            {parsedBibRefs.length > 0 && (
              <span className="rounded-[3px] bg-[#eb1000] px-1 py-px font-mono text-[10px] leading-none tabular-nums text-white">
                {parsedBibRefs.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setMarkupBarOpen(v => !v)}
            disabled={!pdfDoc}
            title="Toggle Acrobat Markup Bar (Highlight, Ink Pen, Box, Sticky Note, Text, Eraser, Export Annotated PDF)"
            aria-label="Toggle PDF Markup Tools"
            className={`inline-flex h-7 items-center gap-1.5 rounded-[4px] border px-2 text-[12px] font-medium transition-colors disabled:opacity-35 ${
              markupBarOpen || (tool !== "select" && tool !== "hand")
                ? "border-[var(--accent)]/40 bg-[var(--accent-subtle)] text-[var(--accent)]"
                : "border-transparent text-[var(--ink)] hover:bg-[var(--surface-alt)]"
            }`}
          >
            <PenTool className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            <span className="hidden md:inline">Annotate</span>
            {annotations.length > 0 && (
              <span className="rounded-[2px] bg-[var(--accent-subtle)] px-1 py-px font-mono text-[10px] leading-none tabular-nums text-[var(--accent)]">
                {annotations.length}
              </span>
            )}
          </button>

          {aiChatNode && (
            <button
              type="button"
              onClick={() => {
                if (drawerOpen && drawerTab === "ai") {
                  setDrawerOpen(false);
                } else {
                  setDrawerTab("ai");
                  setDrawerOpen(true);
                }
              }}
              title="Talk to Paper (Explicit-Ask Grounded AI Assistant)"
              aria-label="Toggle AI Assistant"
              className={`inline-flex h-7 items-center gap-1 rounded-[4px] border px-2 text-[12px] font-medium transition-colors ${
                drawerOpen && drawerTab === "ai"
                  ? "border-[var(--accent)]/40 bg-[var(--accent-subtle)] text-[var(--accent)]"
                  : "border-transparent text-[var(--ink-2)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#ae5900] dark:text-[#f29423]" />
              <span className="hidden lg:inline">AI</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setAcrobatToolsOpen(v => !v)}
            disabled={!pdfDoc}
            title="Acrobat Pro PDF Tools (Pages, Sign & Protect, Inspect & OCR, Export)"
            aria-label="Toggle Document PDF Tools"
            className={`inline-flex h-7 items-center gap-1.5 rounded-[4px] border px-2 text-[12px] font-medium transition-colors disabled:opacity-35 ${
              acrobatToolsOpen
                ? "border-[var(--border-strong)] bg-[var(--surface-alt)] text-[var(--ink)]"
                : "border-transparent text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[var(--pdf-red)]" />
            <span className="hidden xl:inline">Tools</span>
          </button>

          <span aria-hidden="true" className="mx-0.5 hidden h-3.5 w-px bg-[var(--border)] sm:inline-block" />

          <button
            type="button"
            onClick={() => {
              setSearchOpen(v => {
                const next = !v;
                if (next) requestAnimationFrame(() => searchInputRef.current?.focus());
                return next;
              });
            }}
            disabled={!pdfDoc}
            title="Find in PDF (⌘F)"
            aria-label="Find in PDF"
            className={`hidden h-7 items-center gap-1.5 rounded px-2 text-xs font-medium transition-colors disabled:opacity-40 sm:inline-flex ${
              searchOpen
                ? "bg-[var(--accent-subtle)] text-[var(--accent)]"
                : "text-[var(--ink-2)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            }`}
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Find</span>
          </button>

          <span className="mx-1 hidden h-3.5 w-px bg-[var(--border)] md:block" aria-hidden="true" />

          <button
            type="button"
            onClick={handleTogglePin}
            disabled={!pdfDoc}
            title={pinnedPage !== null ? `Unpin reference page (p.${pinnedPage})` : "Pin current page for side reference"}
            aria-label={pinnedPage !== null ? `Unpin reference page ${pinnedPage}` : "Pin current page"}
            className={`hidden h-7 items-center justify-center gap-1 rounded px-1.5 text-xs font-medium transition-colors disabled:opacity-40 md:inline-flex ${
              pinnedPage !== null
                ? "bg-[var(--accent-subtle)] text-[var(--accent)]"
                : "w-7 text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            }`}
          >
            {pinnedPage !== null ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
            {pinnedPage !== null && <span className="font-mono text-[10.5px]">p.{pinnedPage}</span>}
          </button>

          <button
            type="button"
            onClick={() => setCompareOpen(v => !v)}
            disabled={!pdfDoc}
            title="Side-by-Side Compare"
            aria-label="Side-by-Side Compare"
            className={`hidden h-7 w-7 items-center justify-center rounded transition-colors disabled:opacity-40 md:inline-flex ${
              compareOpen
                ? "bg-[var(--accent-subtle)] text-[var(--accent)]"
                : "text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            }`}
          >
            <Columns2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() =>
              setReadingTheme(t => (t === "paper" ? "sepia" : t === "sepia" ? "night" : "paper"))
            }
            title={`PDF paper tone: ${readingTheme} (click to cycle paper / sepia / night)`}
            aria-label={`PDF paper tone: ${readingTheme}`}
            className={`hidden h-7 w-7 items-center justify-center rounded transition-colors md:inline-flex ${
              readingTheme !== "paper"
                ? "bg-[var(--accent-subtle)] text-[var(--accent)]"
                : "text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            }`}
          >
            {readingTheme === "night" ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={toggleReadAloud}
            disabled={!pdfDoc}
            title={isSpeaking ? "Stop Read Aloud" : `Read Page Aloud (${speechRate.toFixed(1)}×)`}
            aria-label="Toggle read aloud"
            className={`hidden h-7 w-7 items-center justify-center rounded transition-colors disabled:opacity-40 md:inline-flex ${
              isSpeaking
                ? "bg-[var(--accent)] text-white"
                : "text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            }`}
          >
            {isSpeaking ? <Square className="h-3 w-3 fill-current" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>

          <span className="mx-0.5 h-3.5 w-px bg-[var(--border)] sm:mx-1" aria-hidden="true" />

          {/* Acrobat-Complete View & Document Tools Menu */}
          <div className="relative" ref={viewMenuRef}>
            <button
              type="button"
              onClick={() => setViewMenuOpen(v => !v)}
              title="View Modes, Spreads, Rotation, Presentation, Print & Properties"
              aria-label="PDF View and Document Menu"
              aria-expanded={viewMenuOpen}
              className={`inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium transition-colors ${
                viewMenuOpen
                  ? "bg-[var(--accent-subtle)] text-[var(--accent)]"
                  : "text-[var(--ink-2)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
              }`}
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
              <span className="hidden md:inline">View</span>
            </button>

            {viewMenuOpen && (
              <div className="absolute right-0 top-9 z-40 w-60 rounded border border-[var(--border-strong)] bg-[var(--bg)] p-1.5 text-xs shadow-xl">
                <div className="space-y-0.5 border-b border-[var(--border)] pb-1.5">
                  <MenuRow
                    icon={<Maximize2 className="h-3.5 w-3.5" />}
                    label={zenFocus ? "Exit Zen Focus Mode" : "Zen Focus Reading Mode"}
                    shortcut="⇧F"
                    active={zenFocus}
                    onClick={() => {
                      setZenFocus(z => {
                        const next = !z;
                        if (next) {
                          setLeftRailOpen(false);
                          setDrawerOpen(false);
                          setMarkupBarOpen(false);
                          setAcrobatToolsOpen(false);
                        }
                        return next;
                      });
                      setViewMenuOpen(false);
                    }}
                  />
                  <MenuRow icon={<Maximize2 className="h-3.5 w-3.5" />} label="Presentation Mode" onClick={handlePresentationMode} />
                  <MenuRow icon={<ChevronFirst className="h-3.5 w-3.5" />} label="Go to First Page" shortcut="Home" onClick={() => { goToPage(1); setViewMenuOpen(false); }} />
                  <MenuRow icon={<ChevronLast className="h-3.5 w-3.5" />} label="Go to Last Page" shortcut="End" onClick={() => { goToPage(numPages); setViewMenuOpen(false); }} />
                </div>

                <div className="space-y-0.5 border-b border-[var(--border)] py-1.5">
                  <MenuRow icon={<RotateCw className="h-3.5 w-3.5" />} label="Rotate Clockwise" shortcut="R" onClick={() => setRotation(r => (r + 90) % 360)} />
                  <MenuRow icon={<RotateCcw className="h-3.5 w-3.5" />} label="Rotate Counterclockwise" shortcut="⇧R" onClick={() => setRotation(r => (r + 270) % 360)} />
                  <MenuRow icon={<ZoomIn className="h-3.5 w-3.5" />} label="Fit Width" onClick={() => { applyFitZoom("fit-width"); setViewMenuOpen(false); }} />
                  <MenuRow icon={<FileIcon className="h-3.5 w-3.5" />} label="Fit Page" onClick={() => { applyFitZoom("fit-page"); setViewMenuOpen(false); }} />
                </div>

                <div className="space-y-0.5 border-b border-[var(--border)] py-1.5">
                  <MenuRow icon={<MousePointer2 className="h-3.5 w-3.5" />} label="Text Selection Tool" active={tool === "select"} shortcut="V" onClick={() => { setTool("select"); setViewMenuOpen(false); }} />
                  <MenuRow icon={<Hand className="h-3.5 w-3.5" />} label="Hand Tool (Pan)" active={tool === "hand"} shortcut="H" onClick={() => { setTool("hand"); setViewMenuOpen(false); }} />
                </div>

                <div className="space-y-0.5 border-b border-[var(--border)] py-1.5">
                  <MenuRow icon={<FileIcon className="h-3.5 w-3.5" />} label="Page Scrolling" active={scrollMode === "page"} onClick={() => { setScrollMode("page"); setViewMenuOpen(false); }} />
                  <MenuRow icon={<FileText className="h-3.5 w-3.5" />} label="Vertical Scrolling" active={scrollMode === "vertical"} onClick={() => { setScrollMode("vertical"); setViewMenuOpen(false); }} />
                  <MenuRow icon={<Columns2 className="h-3.5 w-3.5" />} label="Horizontal Scrolling" active={scrollMode === "horizontal"} onClick={() => { setScrollMode("horizontal"); setViewMenuOpen(false); }} />
                  <MenuRow icon={<Grid2X2 className="h-3.5 w-3.5" />} label="Wrapped Scrolling" active={scrollMode === "wrapped"} onClick={() => { setScrollMode("wrapped"); setViewMenuOpen(false); }} />
                </div>

                <div className="space-y-0.5 border-b border-[var(--border)] py-1.5">
                  <MenuRow icon={<FileIcon className="h-3.5 w-3.5" />} label="No Spreads" active={spreadMode === "none"} onClick={() => { setSpreadMode("none"); setViewMenuOpen(false); }} />
                  <MenuRow icon={<BookOpen className="h-3.5 w-3.5" />} label="Odd Spreads" active={spreadMode === "odd"} onClick={() => { setSpreadMode("odd"); setViewMenuOpen(false); }} />
                  <MenuRow icon={<BookOpen className="h-3.5 w-3.5" />} label="Even Spreads" active={spreadMode === "even"} onClick={() => { setSpreadMode("even"); setViewMenuOpen(false); }} />
                </div>

                <div className="space-y-0.5 pt-1.5">
                  <MenuRow icon={<Layers className="h-3.5 w-3.5" />} label="Organize Pages (Rotate / Merge)…" onClick={() => { setOrganizeOpen(true); setViewMenuOpen(false); }} />
                  <MenuRow icon={<SlidersHorizontal className="h-3.5 w-3.5" />} label="PDF Tools (Watermark / Bates / Crop / Forms)…" onClick={() => { setDocToolsTab("watermark"); setViewMenuOpen(false); }} />
                  <MenuRow icon={<ShieldAlert className="h-3.5 w-3.5" />} label="Journal PDF Preflight &amp; Optimizer…" onClick={() => { setDocToolsTab("preflight"); setViewMenuOpen(false); }} />
                  <MenuRow icon={<ShieldAlert className="h-3.5 w-3.5" />} label="Double-Blind Metadata Sanitizer…" onClick={() => { setDocToolsTab("metadata"); setViewMenuOpen(false); }} />
                  <MenuRow icon={<GitCompare className="h-3.5 w-3.5" />} label="Compare Revisions (v1 vs v2 Diff)…" onClick={() => { setDiffModalOpen(true); setViewMenuOpen(false); }} />
                  <MenuRow icon={<PenLine className="h-3.5 w-3.5" />} label="Fill & Sign Signature…" onClick={() => { setSignatureModalOpen(true); setViewMenuOpen(false); }} />
                  <MenuRow icon={<FileDown className="h-3.5 w-3.5" />} label="Export Annotated PDF…" onClick={() => { handleExportAnnotatedPdf(); setViewMenuOpen(false); }} />
                  <MenuRow icon={<FileText className="h-3.5 w-3.5" />} label="Convert PDF → Clean Markdown (.md)" onClick={async () => {
                    const { exportPdfAsCleanMarkdown } = await import("./pdf/pdfExporter");
                    const md = exportPdfAsCleanMarkdown(extractedPages.map(p => ({ pageNumber: p.page, text: p.text })), publication.title);
                    downloadTextFile(`${publication.citekey || "paper"}.md`, md, "text/markdown");
                    onToast("Converted PDF to de-hyphenated Markdown (.md).");
                    setViewMenuOpen(false);
                  }} />
                  <MenuRow icon={<FileText className="h-3.5 w-3.5" />} label="Convert PDF → Word Rich Text (.rtf)" onClick={async () => {
                    const { exportPdfAsWordRtf } = await import("./pdf/pdfExporter");
                    const rtf = exportPdfAsWordRtf(extractedPages.map(p => ({ pageNumber: p.page, text: p.text })), publication.title);
                    downloadTextFile(`${publication.citekey || "paper"}.rtf`, rtf, "application/rtf");
                    onToast("Converted PDF to Word-compatible Rich Text (.rtf).");
                    setViewMenuOpen(false);
                  }} />
                  <MenuRow icon={<Download className="h-3.5 w-3.5" />} label="Download Original PDF" onClick={() => { handleDownloadLocalCopy(); setViewMenuOpen(false); }} />
                  <MenuRow icon={<Printer className="h-3.5 w-3.5" />} label="Print PDF…" onClick={() => { handlePrintPdf(); setViewMenuOpen(false); }} />
                  <MenuRow icon={<Upload className="h-3.5 w-3.5" />} label="Replace Local PDF…" onClick={() => { fileInputRef.current?.click(); setViewMenuOpen(false); }} />
                  <MenuRow icon={<Info className="h-3.5 w-3.5" />} label="Document Properties…" onClick={() => { setPropsModalOpen(true); setViewMenuOpen(false); }} />
                  <MenuRow icon={<Search className="h-3.5 w-3.5" />} label="Keyboard Shortcuts (?)" onClick={() => { setShortcutsOpen(true); setViewMenuOpen(false); }} />
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setDrawerOpen(v => !v)}
            title={drawerOpen ? "Hide Inspector Panel" : "Show Notes, Terms, Audit & Paper Info"}
            aria-label={drawerOpen ? "Hide Inspector Panel" : "Show Inspector Panel"}
            className={`inline-flex h-7 items-center gap-1.5 rounded px-2 text-xs font-medium transition-colors ${
              drawerOpen
                ? "bg-[var(--accent-subtle)] text-[var(--accent)]"
                : "text-[var(--ink-2)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            }`}
          >
            {drawerOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">Panel</span>
            {pdfAuditAlertCount > 0 && !drawerOpen && (
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--danger)]" />
            )}
          </button>
        </div>

        {/* Hairline 2px reading progress bar along bottom edge of toolbar */}
        {numPages > 0 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-transparent"
          >
            <div
              className="h-full bg-[var(--accent)]/60 transition-[width] duration-200"
              style={{ width: `${Math.min(100, Math.max(0, Math.round((currentPage / numPages) * 100)))}%` }}
            />
          </div>
        )}
      </div>
      )}

      {/* ================================================================= */}
      {/* Collapsible Color-Coded Adobe Acrobat Pro Tools Ribbon            */}
      {/* ================================================================= */}
      {acrobatToolsOpen && pdfDoc && (
        <div
          aria-label="Acrobat Pro Tools Ribbon"
          className="no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1.5 text-[11px]"
        >
          <span className="mr-0.5 shrink-0 font-mono text-[9.5px] font-semibold uppercase tracking-wide text-[var(--pdf-red)]">
            Pages
          </span>
          {(
            [
              { label: "Organize", icon: <Layers className="h-3 w-3 text-[var(--pdf-red)]" />, onClick: () => setOrganizeOpen(true) },
              { label: "Watermark", icon: <Stamp className="h-3 w-3 text-[var(--pdf-red)]" />, onClick: () => setDocToolsTab("watermark") },
              { label: "Bates", icon: <FileText className="h-3 w-3 text-[var(--pdf-red)]" />, onClick: () => setDocToolsTab("bates") },
              { label: "Crop", icon: <Maximize2 className="h-3 w-3 text-[var(--pdf-red)]" />, onClick: () => setDocToolsTab("crop") },
              { label: "Images→PDF", icon: <FileDown className="h-3 w-3 text-[var(--pdf-red)]" />, onClick: () => setDocToolsTab("export") },
            ] as Array<{ label: string; icon: ReactNode; onClick: () => void }>
          ).map(item => (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded px-1.5 font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--ink)]"
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
          <span className="mx-1 h-3.5 w-px shrink-0 bg-[var(--border-strong)]" aria-hidden="true" />
          <span className="mr-0.5 shrink-0 font-mono text-[9.5px] font-semibold uppercase tracking-wide text-[var(--accent)]">
            Sign &amp; Protect
          </span>
          {(
            [
              { label: "Fill & Sign", icon: <PenLine className="h-3 w-3 text-[var(--accent)]" />, onClick: () => setSignatureModalOpen(true) },
              { label: "Forms", icon: <SlidersHorizontal className="h-3 w-3 text-[var(--accent)]" />, onClick: () => setDocToolsTab("forms") },
              { label: "Redact", icon: <EyeOff className="h-3 w-3 text-[var(--danger)]" />, onClick: () => { setTool("redact"); setMarkupBarOpen(true); } },
              { label: "Blind Clean", icon: <ShieldAlert className="h-3 w-3 text-[var(--accent)]" />, onClick: () => setDocToolsTab("metadata") },
            ] as Array<{ label: string; icon: ReactNode; onClick: () => void }>
          ).map(item => (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded px-1.5 font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--ink)]"
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
          <span className="mx-1 h-3.5 w-px shrink-0 bg-[var(--border-strong)]" aria-hidden="true" />
          <span className="mr-0.5 shrink-0 font-mono text-[9.5px] font-semibold uppercase tracking-wide text-[#7a3ff2] dark:text-[#a580ff]">
            Inspect
          </span>
          {(
            [
              { label: "Preflight", icon: <Check className="h-3 w-3 text-[#7a3ff2] dark:text-[#a580ff]" />, onClick: () => setDocToolsTab("preflight") },
              {
                label: "Local OCR",
                icon: <ScanText className="h-3 w-3 text-[#7a3ff2] dark:text-[#a580ff]" />,
                onClick: async () => {
                  if (!pdfDoc) return;
                  const { detectScannedPages, isBrowserTextDetectorAvailable, runLocalBrowserOcrOnPages } = await import("./pdf/pdfOcrEngine");
                  const audit = detectScannedPages(extractedPages.map(p => p.text), 20);
                  if (audit.scannedPages.length === 0) {
                    onToast(`All ${audit.totalPages} pages already have searchable text — no OCR needed.`);
                    return;
                  }
                  if (!isBrowserTextDetectorAvailable()) {
                    const cliCmd = `scientifica pdf ocr "${publication.localPDFName || `${publication.citekey || "paper"}.pdf`}"`;
                    navigator.clipboard?.writeText(cliCmd).catch(() => {});
                    onToast(
                      `Detected ${audit.scannedPages.length} scanned page(s) (p. ${audit.scannedPages.slice(0, 6).join(", ")}). Browser TextDetector unavailable — copied local CLI OCR command.`
                    );
                    return;
                  }
                  onToast(`Running 100% local on-device OCR on ${audit.scannedPages.length} scanned page(s)…`);
                  const ocrOut = await runLocalBrowserOcrOnPages(pdfDoc, audit.scannedPages);
                  const byPage = new Map(ocrOut.map(r => [r.pageNumber, r.text]));
                  const merged = extractedPages.map(p => {
                    const recognized = byPage.get(p.page);
                    return recognized && recognized.length > p.text.length ? { ...p, text: recognized } : p;
                  });
                  setExtractedPages(merged);
                  onPagesExtractedRef.current?.(merged);
                  const chars = ocrOut.reduce((s, r) => s + r.charCount, 0);
                  onToast(`Local OCR indexed ${chars.toLocaleString()} chars across ${ocrOut.length} page(s) into offline full-text search.`);
                },
              },
              { label: "Compare", icon: <GitCompare className="h-3 w-3 text-[#7a3ff2] dark:text-[#a580ff]" />, onClick: () => setDiffModalOpen(true) },
            ] as Array<{ label: string; icon: ReactNode; onClick: () => void }>
          ).map(item => (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded px-1.5 font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--ink)]"
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
          <span className="mx-1 h-3.5 w-px shrink-0 bg-[var(--border-strong)]" aria-hidden="true" />
          <div className="inline-flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={handleExportAnnotatedPdf}
              className="inline-flex h-6 items-center gap-1 rounded bg-[var(--ok-subtle)] px-2 font-mono text-[10.5px] font-semibold text-[var(--ok)] transition-colors hover:bg-[var(--ok)] hover:text-white"
            >
              <FileDown className="h-3 w-3" />
              <span>Burn .pdf</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                const { exportPdfAsCleanMarkdown } = await import("./pdf/pdfExporter");
                const md = exportPdfAsCleanMarkdown(extractedPages.map(p => ({ pageNumber: p.page, text: p.text })), publication.title);
                downloadTextFile(`${publication.citekey || "paper"}.md`, md, "text/markdown");
                onToast("Converted PDF to clean Markdown (.md).");
              }}
              className="inline-flex h-6 items-center gap-1 rounded px-1.5 font-mono text-[10.5px] text-[var(--ink-2)] hover:bg-[var(--bg)] hover:text-[var(--ink)]"
            >
              <span>→ .md</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                const { exportPdfAsWordRtf } = await import("./pdf/pdfExporter");
                const rtf = exportPdfAsWordRtf(extractedPages.map(p => ({ pageNumber: p.page, text: p.text })), publication.title);
                downloadTextFile(`${publication.citekey || "paper"}.rtf`, rtf, "application/rtf");
                onToast("Converted PDF to Word Rich Text (.rtf).");
              }}
              className="inline-flex h-6 items-center gap-1 rounded px-1.5 font-mono text-[10.5px] text-[var(--ink-2)] hover:bg-[var(--bg)] hover:text-[var(--ink)]"
            >
              <span>→ .rtf</span>
            </button>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* Collapsible Acrobat Pro + Scientific Markup Strip                 */}
      {/* ================================================================= */}
      {markupBarOpen && pdfDoc && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: "select", label: "Select", key: "V", icon: <MousePointer2 className="h-3 w-3" /> },
                { id: "hand", label: "Hand", key: "H", icon: <Hand className="h-3 w-3" /> },
                { id: "areaHighlight", label: "Area", key: "", icon: <Highlighter className="h-3 w-3" /> },
                { id: "ink", label: "Ink", key: "P", icon: <PenTool className="h-3 w-3" /> },
                { id: "line", label: "Line", key: "L", icon: <Minus className="h-3 w-3" /> },
                { id: "arrow", label: "Arrow", key: "A", icon: <ArrowUpRight className="h-3 w-3" /> },
                { id: "rect", label: "Box", key: "B", icon: <RectangleHorizontal className="h-3 w-3" /> },
                { id: "ellipse", label: "Oval", key: "O", icon: <Circle className="h-3 w-3" /> },
                { id: "note", label: "Note", key: "N", icon: <MessageSquare className="h-3 w-3" /> },
                { id: "text", label: "Text", key: "T", icon: <Type className="h-3 w-3" /> },
                { id: "stamp", label: "Stamp", key: "S", icon: <Stamp className="h-3 w-3" /> },
                { id: "redact", label: "Redact", key: "X", icon: <EyeOff className="h-3 w-3" /> },
                { id: "sign", label: "Sign", key: "", icon: <PenLine className="h-3 w-3" /> },
                { id: "measure", label: "Ruler", key: "M", icon: <Ruler className="h-3 w-3" /> },
                { id: "snip", label: "Snip", key: "", icon: <Camera className="h-3 w-3" /> },
                { id: "tableExtract", label: "Table", key: "", icon: <Table2 className="h-3 w-3" /> },
                { id: "eraser", label: "Erase", key: "E", icon: <Eraser className="h-3 w-3" /> },
              ] as Array<{ id: MarkupTool; label: string; key: string; icon: ReactNode }>
            ).map(t => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  if (t.id === "sign" && !activeSignature) {
                    setSignatureModalOpen(true);
                  }
                  setTool(t.id);
                }}
                title={t.key ? `${t.label} (${t.key})` : t.label}
                className={`inline-flex h-6 items-center gap-1 rounded border px-1.5 font-mono text-[10px] ${
                  tool === t.id
                    ? "border-[var(--accent)] bg-[var(--accent-subtle)] font-semibold text-[var(--accent)]"
                    : "border-transparent text-[var(--muted)] hover:border-[var(--border)] hover:text-[var(--ink)]"
                }`}
              >
                {t.icon}
                <span className="hidden xl:inline">{t.label}</span>
              </button>
            ))}

            <span className="mx-0.5 h-4 w-px bg-[var(--border)]" />

            {/* 5 Semantic Markup Ink Colors */}
            <div className="flex items-center gap-1">
              {MARKUP_COLOR_LIST.map(c => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setMarkupColor(c)}
                  title={`Markup color: ${MARKUP_COLORS[c].label}`}
                  aria-label={`Markup color ${MARKUP_COLORS[c].label}`}
                  className={`h-3.5 w-3.5 rounded-full border border-black/15 transition-transform ${
                    markupColor === c
                      ? "scale-115 ring-2 ring-[var(--ink)] ring-offset-1 ring-offset-[var(--surface)]"
                      : "opacity-75 hover:opacity-100"
                  }`}
                  style={{ backgroundColor: MARKUP_COLORS[c].hex }}
                />
              ))}
            </div>

            {tool === "stamp" && (
              <select
                aria-label="Stamp Preset"
                value={stampPreset}
                onChange={e => setStampPreset(e.target.value as StampPreset)}
                className="h-6 rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 font-mono text-[10px]"
              >
                {STAMP_PRESETS.map(p => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            )}

            {tool === "sign" && (
              <button
                type="button"
                onClick={() => setSignatureModalOpen(true)}
                className="h-6 rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 font-mono text-[10px] text-[var(--ink)] hover:border-[var(--accent)]"
              >
                {activeSignature ? `Sig: ${activeSignature.name.slice(0, 14)}…` : "Create Signature…"}
              </button>
            )}

            {tool === "measure" && (
              <div className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 font-mono text-[10px]">
                <span className="text-[var(--muted)]">Scale: {scaleCalibration.referenceLabel}</span>
                {lastMeasureSegment && (
                  <>
                    <input
                      value={calInputValue}
                      onChange={e => setCalInputValue(e.target.value)}
                      aria-label="Scale bar length"
                      className="h-4 w-12 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-1 text-center text-[10px]"
                    />
                    <select
                      value={calInputUnit}
                      onChange={e => setCalInputUnit(e.target.value)}
                      className="h-4 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-0.5 text-[10px]"
                    >
                      {["µm", "nm", "mm", "cm", "Å", "px"].map(u => (
                        <option key={u} value={u}>{u}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        const known = Number.parseFloat(calInputValue);
                        if (!Number.isFinite(known) || known <= 0 || !lastMeasureSegment) return;
                        const dxPt = (lastMeasureSegment.end.x - lastMeasureSegment.start.x) * lastMeasureSegment.pw;
                        const dyPt = (lastMeasureSegment.end.y - lastMeasureSegment.start.y) * lastMeasureSegment.ph;
                        const lenPt = Math.hypot(dxPt, dyPt);
                        if (lenPt <= 0.1) return;
                        setScaleCalibration({
                          unitsPerPt: known / lenPt,
                          unit: calInputUnit,
                          referenceLabel: `${known} ${calInputUnit} bar`,
                        });
                        // Update the most recent measure annotation to reflect the calibrated reference bar
                        commitAnnotations(prev => {
                          const idx = [...prev].reverse().findIndex(a => a.kind === "measure");
                          if (idx === -1) return prev;
                          const realIdx = prev.length - 1 - idx;
                          const target = prev[realIdx];
                          if (!target || target.kind !== "measure") return prev;
                          const next = [...prev];
                          next[realIdx] = {
                            ...target,
                            value: known,
                            unit: calInputUnit,
                            label: `${known} ${calInputUnit} (Scale Bar)`,
                            isCalibration: true,
                          };
                          return next;
                        });
                        onToast(`Calibrated micrograph scale bar: ${known} ${calInputUnit}. Draw any line to measure.`);
                      }}
                      className="rounded bg-[var(--accent)] px-1.5 py-0.5 text-[9.5px] font-medium text-white"
                    >
                      Calibrate
                    </button>
                  </>
                )}
              </div>
            )}

            {(tool === "ink" || tool === "rect" || tool === "ellipse" || tool === "line" || tool === "arrow") && (
              <div className="inline-flex items-center rounded border border-[var(--border)] bg-[var(--bg)] p-0.5 font-mono text-[10px]">
                {[1.5, 2.5, 4].map(sw => (
                  <button
                    key={sw}
                    type="button"
                    onClick={() => setStrokeWidth(sw)}
                    className={`rounded px-1 py-0.5 ${
                      strokeWidth === sw ? "bg-[var(--accent-subtle)] font-semibold text-[var(--accent)]" : "text-[var(--muted)] hover:text-[var(--ink)]"
                    }`}
                  >
                    {sw}px
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              title="Undo annotation (⌘Z)"
              aria-label="Undo annotation"
              className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--border-strong)] disabled:opacity-35"
            >
              <Undo2 className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              title="Redo annotation (⌘⇧Z)"
              aria-label="Redo annotation"
              className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--border-strong)] disabled:opacity-35"
            >
              <Redo2 className="h-3 w-3" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {redactionAnnotations.length > 0 && (
              <button
                type="button"
                onClick={handleApplyForensicRedactions}
                disabled={applyingRedactions}
                title="Forensically rasterize redacted pages at 200 DPI (destroying underlying text) and strip PDF metadata"
                className="inline-flex h-6 items-center gap-1 rounded border border-[var(--danger)] bg-[var(--danger)] px-2 font-mono text-[10px] font-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                {applyingRedactions ? <Loader2 className="h-3 w-3 animate-spin" /> : <ShieldAlert className="h-3 w-3" />}
                <span>Apply Redactions ({redactionAnnotations.length})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleAddBookmark(currentPage, `Page ${currentPage}`)}
              title={`Bookmark p. ${currentPage}`}
              className="inline-flex h-6 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 font-mono text-[10px] text-[var(--ink)] hover:border-[var(--accent)]"
            >
              <BookmarkPlus className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => setOrganizeOpen(true)}
              title="Organize Pages: rotate, reorder, duplicate, insert blank, extract & merge PDFs"
              className="inline-flex h-6 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10px] text-[var(--ink)] hover:border-[var(--accent)]"
            >
              <Layers className="h-3 w-3" />
              <span>Organize</span>
            </button>
            <button
              type="button"
              onClick={() => setDocToolsTab("watermark")}
              title="PDF Document Tools: Watermark, Bates, Crop, Double-Blind Sanitizer, Fill Forms & 300-DPI Export"
              className="inline-flex h-6 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10px] text-[var(--ink)] hover:border-[var(--accent)]"
            >
              <SlidersHorizontal className="h-3 w-3" />
              <span>Tools</span>
            </button>
            <button
              type="button"
              onClick={() => setDiffModalOpen(true)}
              title="Compare against revised manuscript PDF (Visual Pixel Overlay + Word Diff)"
              className="inline-flex h-6 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10px] text-[var(--ink)] hover:border-[var(--accent)]"
            >
              <GitCompare className="h-3 w-3" />
              <span>Diff v2</span>
            </button>
            <button
              type="button"
              onClick={handleExportAnnotatedPdf}
              disabled={exportingAnnotated}
              title="Burn all annotations into a standalone .pdf"
              className="inline-flex h-6 items-center gap-1 rounded border border-[var(--accent)] bg-[var(--accent)] px-2 font-mono text-[10px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {exportingAnnotated ? <Loader2 className="h-3 w-3 animate-spin" /> : <FileDown className="h-3 w-3" />}
              <span>Export PDF</span>
            </button>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* Inline Full-Text In-PDF Search Bar                                */}
      {/* ================================================================= */}
      {searchOpen && (
        <div className="border-b border-[var(--border)] bg-[var(--surface)] px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex min-w-[220px] flex-1 items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--muted)]" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (searchHits.length > 0) {
                      const currentHit = searchHits[activeHitIdx];
                      if (!e.shiftKey && currentHit && currentHit.page !== currentPage) {
                        jumpToSearchHit(activeHitIdx);
                      } else {
                        jumpToSearchHit(e.shiftKey ? activeHitIdx - 1 : activeHitIdx + 1);
                      }
                    }
                  } else if (e.key === "Escape") {
                    setSearchOpen(false);
                  }
                }}
                placeholder="Search full text across all pages…"
                className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] py-1.5 pr-3 pl-8 text-xs text-[var(--ink)] placeholder:text-[var(--muted)]"
              />
            </div>

            <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-[var(--muted)]">
              <button
                type="button"
                onClick={() => setSearchCaseSensitive(v => !v)}
                title="Match Case"
                className={`h-6 rounded border px-1.5 text-[10.5px] ${
                  searchCaseSensitive
                    ? "border-[var(--accent)] bg-[var(--accent-subtle)] font-semibold text-[var(--accent)]"
                    : "border-[var(--border)] bg-[var(--surface-alt)] text-[var(--muted)] hover:text-[var(--ink)]"
                }`}
              >
                Aa
              </button>
              <button
                type="button"
                onClick={() => setSearchWholeWord(v => !v)}
                title="Match Whole Word"
                className={`h-6 rounded border px-1.5 text-[10.5px] ${
                  searchWholeWord
                    ? "border-[var(--accent)] bg-[var(--accent-subtle)] font-semibold text-[var(--accent)]"
                    : "border-[var(--border)] bg-[var(--surface-alt)] text-[var(--muted)] hover:text-[var(--ink)]"
                }`}
              >
                Word
              </button>
              {extractingText ? (
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Indexing {numPages} pages…
                </span>
              ) : searchQuery.trim() ? (
                <span>
                  {totalSearchMatches} hit{totalSearchMatches === 1 ? "" : "s"} on {searchHits.length} page
                  {searchHits.length === 1 ? "" : "s"}
                </span>
              ) : (
                <span>{extractedPages.length} pages indexed</span>
              )}

              {searchHits.length > 0 && (
                <div className="inline-flex items-center rounded border border-[var(--border)] bg-[var(--surface-alt)]">
                  <button
                    type="button"
                    onClick={() => jumpToSearchHit(activeHitIdx - 1)}
                    className="inline-flex h-6 w-6 items-center justify-center hover:text-[var(--ink)]"
                    aria-label="Previous match"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToSearchHit(activeHitIdx + 1)}
                    className="inline-flex h-6 w-6 items-center justify-center border-l border-[var(--border)] hover:text-[var(--ink)]"
                    aria-label="Next match"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="Close search"
                className="inline-flex h-6 w-6 items-center justify-center rounded hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {searchQuery.trim() && searchHits.length > 0 && (
            <div className="mt-2 flex max-h-36 flex-col gap-1 overflow-y-auto pr-1">
              {searchHits.map((hit, idx) => {
                const isSelected = idx === activeHitIdx && currentPage === hit.page;
                const before = hit.matchIndex >= 0 ? hit.snippet.slice(0, hit.matchIndex) : hit.snippet;
                const match =
                  hit.matchIndex >= 0 ? hit.snippet.slice(hit.matchIndex, hit.matchIndex + hit.matchLength) : "";
                const after =
                  hit.matchIndex >= 0 ? hit.snippet.slice(hit.matchIndex + hit.matchLength) : "";

                return (
                  <button
                    key={`${hit.page}-${idx}`}
                    type="button"
                    onClick={() => jumpToSearchHit(idx)}
                    className={`flex items-start gap-2.5 rounded-md border px-2.5 py-1.5 text-left text-[11px] transition-colors ${
                      isSelected
                        ? "border-[var(--accent)] bg-[var(--accent-subtle)]"
                        : "border-transparent bg-[var(--surface-alt)] hover:border-[var(--border)]"
                    }`}
                  >
                    <span className="shrink-0 rounded bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--accent)]">
                      p. {hit.page}
                    </span>
                    <span className="line-clamp-2 flex-1 leading-relaxed text-[var(--muted)]">
                      {before}
                      {match && (
                        <mark className="rounded bg-amber-300/60 px-0.5 font-semibold text-[var(--ink)] dark:bg-amber-400/35">
                          {match}
                        </mark>
                      )}
                      {after}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--muted)]">
                      {hit.occurrencesOnPage}×
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {searchQuery.trim() && !extractingText && searchHits.length === 0 && (
            <p className="mt-1.5 text-[11px] text-[var(--muted)]">
              No text matches for "{searchQuery.trim()}" across {numPages} pages.
            </p>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* Active Read Aloud Status Strip (macOS speechBar parity)           */}
      {/* ================================================================= */}
      {isSpeaking && (
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--accent-subtle)] px-3 py-1.5 text-xs">
          <div className="flex items-center gap-2 text-[var(--accent)]">
            <Volume2 className="h-3.5 w-3.5" />
            <span className="font-medium">
              Reading <span className="font-mono tabular-nums">p. {currentPage}</span> aloud at{" "}
              <span className="font-mono tabular-nums">{speechRate.toFixed(1)}×</span> (offline Web Speech)
            </span>
          </div>
          <button
            type="button"
            onClick={stopSpeech}
            className="inline-flex items-center gap-1 rounded border border-[var(--accent)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white"
          >
            <Square className="h-2.5 w-2.5 fill-current" />
            Stop
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* Main Studio Body: [Thumbs/TOC] | [Pinned] | [All-Pages Stage] | [Compare] | [Panel] */}
      {/* ================================================================= */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {leftRailOpen && pdfDoc && (
          <PDFThumbnailsAndOutline
            doc={pdfDoc}
            numPages={numPages}
            currentPage={currentPage}
            pageLabels={pageLabels}
            outline={outline}
            bookmarks={bookmarks}
            rotation={rotation}
            onSelectPage={goToPage}
            onAddBookmark={handleAddBookmark}
            onDeleteBookmark={handleDeleteBookmark}
            onSaveBookmarksToPdfOutlines={async () => {
              if (!pdfBlob || bookmarks.length === 0) return;
              try {
                const src = new Uint8Array(await pdfBlob.arrayBuffer());
                const { embedOutlinesIntoPdf } = await import("./pdf/pdfExporter");
                const out = await embedOutlinesIntoPdf(
                  src,
                  bookmarks.map(b => ({ title: b.label, page: b.page }))
                );
                const copy = new Uint8Array(out.byteLength);
                copy.set(out);
                const cleanStem = (publication.localPDFName || `${publication.citekey || "paper"}.pdf`).replace(/\.pdf$/i, "");
                const url = URL.createObjectURL(new Blob([copy.buffer], { type: "application/pdf" }));
                const a = document.createElement("a");
                a.href = url;
                a.download = `${cleanStem}-outlined.pdf`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                onToast(`Embedded ${bookmarks.length} bookmark(s) into standard PDF /Outlines TOC.`);
              } catch (err) {
                onToast(err instanceof Error ? err.message : "Failed to embed PDF /Outlines.");
              }
            }}
            onAutoDetectAndEmbedOutlines={async () => {
              if (!pdfBlob) return;
              const headings = autoDetectPdfHeadings(extractedPages);
              if (headings.length === 0) {
                onToast("No canonical or numbered scholarly headings detected yet (wait for page indexing or bookmark manually).");
                return;
              }
              try {
                const src = new Uint8Array(await pdfBlob.arrayBuffer());
                const { embedOutlinesIntoPdf } = await import("./pdf/pdfExporter");
                const out = await embedOutlinesIntoPdf(src, headings);
                const copy = new Uint8Array(out.byteLength);
                copy.set(out);
                const cleanStem = (publication.localPDFName || `${publication.citekey || "paper"}.pdf`).replace(/\.pdf$/i, "");
                const url = URL.createObjectURL(new Blob([copy.buffer], { type: "application/pdf" }));
                const a = document.createElement("a");
                a.href = url;
                a.download = `${cleanStem}-auto-toc.pdf`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                onToast(`Auto-detected & embedded ${headings.length} heading(s) into PDF /Outlines TOC.`);
              } catch (err) {
                onToast(err instanceof Error ? err.message : "Failed to embed auto-detected TOC.");
              }
            }}
            onClose={() => setLeftRailOpen(false)}
          />
        )}

        {/* --------------------------------------------------------------- */}
        {/* Docked / Collapsible Pin Page Peek Reference Panel              */}
        {/* --------------------------------------------------------------- */}
        {pinnedPage !== null && pdfDoc && (
          <aside
            className={`flex shrink-0 flex-col border-r border-[var(--border)] bg-[var(--surface)] transition-all ${
              pinCollapsed ? "w-10" : "w-[300px] lg:w-[340px]"
            }`}
          >
            {pinCollapsed ? (
              <div className="flex h-full flex-col items-center gap-3 py-3">
                <button
                  type="button"
                  onClick={() => setPinCollapsed(false)}
                  title={`Expand Pinned Page ${pinnedPage}`}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[var(--accent-subtle)] text-[var(--accent)]"
                >
                  <Pin className="h-3.5 w-3.5" />
                </button>
                <span
                  className="font-mono text-[10px] font-semibold tracking-wider text-[var(--accent)] uppercase"
                  style={{ writingMode: "vertical-rl" }}
                >
                  PINNED P.{pinnedPage}
                </span>
                <button
                  type="button"
                  onClick={() => setPinnedPage(null)}
                  title="Unpin Page"
                  className="mt-auto inline-flex h-6 w-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                    <span className="truncate font-mono text-[11px] font-semibold tabular-nums text-[var(--accent)]">
                      Pinned Reference · p. {pinnedPage}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => goToPage(pinnedPage)}
                      title="Jump primary reader to pinned page"
                      className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      <ArrowUpRight className="h-3 w-3" />
                      Jump
                    </button>
                    <button
                      type="button"
                      onClick={() => setPinCollapsed(true)}
                      title="Collapse pinned panel"
                      aria-label="Collapse pinned panel"
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPinnedPage(null)}
                      title="Unpin reference page"
                      aria-label="Unpin reference page"
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--danger)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div
                  className="flex flex-1 flex-col overflow-auto p-3"
                  style={{ backgroundColor: themeStageBg(readingTheme) }}
                >
                  <div className="mx-auto flex w-fit flex-col items-center">
                    <div className="mb-2 flex items-center gap-1 font-mono text-[10px]">
                      <button type="button" onClick={() => setPinZoom(z => Math.max(0.35, Number((z - 0.1).toFixed(2))))} className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 hover:border-[var(--accent)]">−</button>
                      <span className="px-1 text-[var(--muted)]">{Math.round(pinZoom * 100)}%</span>
                      <button type="button" onClick={() => setPinZoom(z => Math.min(1.25, Number((z + 0.1).toFixed(2))))} className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 hover:border-[var(--accent)]">+</button>
                    </div>
                    <PDFPageCanvas
                      doc={pdfDoc}
                      pageNumber={pinnedPage}
                      scale={pinZoom}
                      rotation={rotation}
                      theme={readingTheme}
                      badge={`Pinned p. ${pinnedPage}`}
                    />
                  </div>
                  {pinnedPageText && (
                    <p className="mt-2 line-clamp-4 w-full rounded-md border border-[var(--border)] bg-[var(--surface)] p-2 text-[10.5px] leading-relaxed text-[var(--muted)]">
                      {pinnedPageText.slice(0, 260)}
                    </p>
                  )}
                </div>
              </>
            )}
          </aside>
        )}

        {/* --------------------------------------------------------------- */}
        {/* Primary Continuous Virtualized High-DPI PDF Stage               */}
        {/* --------------------------------------------------------------- */}
        <div
          ref={canvasStageRef}
          onMouseUp={handleStageMouseUp}
          onMouseDown={e => {
            if (tool !== "hand" || !canvasStageRef.current) return;
            handPanRef.current = {
              active: true,
              startX: e.clientX,
              startY: e.clientY,
              scrollLeft: canvasStageRef.current.scrollLeft,
              scrollTop: canvasStageRef.current.scrollTop,
            };
          }}
          onMouseMove={e => {
            if (!handPanRef.current.active || !canvasStageRef.current) return;
            canvasStageRef.current.scrollLeft = handPanRef.current.scrollLeft - (e.clientX - handPanRef.current.startX);
            canvasStageRef.current.scrollTop = handPanRef.current.scrollTop - (e.clientY - handPanRef.current.startY);
          }}
          onMouseUpCapture={() => {
            handPanRef.current.active = false;
          }}
          onMouseLeave={() => {
            handPanRef.current.active = false;
          }}
          className={`relative flex min-w-0 flex-1 overflow-auto px-2 py-3 sm:px-6 sm:py-5 ${
            tool === "hand" ? "cursor-grab active:cursor-grabbing select-none" : ""
          } ${scrollMode === "horizontal" ? "flex-row items-start" : "flex-col"}`}
          style={{ backgroundColor: themeStageBg(readingTheme) }}
        >
          {loadingDoc && (
            <div className="m-auto flex flex-col items-center gap-2 text-xs text-[var(--muted)]">
              <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" />
              <span>Rendering high-DPI PDF canvas…</span>
            </div>
          )}

          {!loadingDoc && passwordPrompt && (
            <form
              onSubmit={e => {
                e.preventDefault();
                passwordPrompt.callback(passwordDraft);
                setPasswordDraft("");
              }}
              className="m-auto w-full max-w-sm rounded border border-[var(--border-strong)] bg-[var(--surface)] p-5 text-left"
            >
              <div className="flex items-center gap-2 font-serif text-sm font-semibold text-[var(--ink)]">
                <Lock className="h-4 w-4 text-[var(--accent)]" />
                <span>Password-Protected PDF</span>
              </div>
              <p className="mt-1.5 text-xs text-[var(--muted)]">
                {passwordPrompt.reason === 2
                  ? "Incorrect password. Please try again."
                  : "Enter the document password to decrypt locally in your browser."}
              </p>
              <input
                type="password"
                autoFocus
                value={passwordDraft}
                onChange={e => setPasswordDraft(e.target.value)}
                placeholder="PDF password…"
                className="mt-3 h-8 w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)]"
              />
              <button
                type="submit"
                className="mt-3 inline-flex h-8 w-full items-center justify-center rounded bg-[var(--accent)] px-3 font-mono text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
              >
                Unlock PDF
              </button>
            </form>
          )}

          {!loadingDoc && !passwordPrompt && docError && (
            <div className="m-auto max-w-sm rounded border border-[var(--border)] bg-[var(--surface)] p-5 text-center">
              <AlertCircle className="mx-auto h-6 w-6 text-[var(--danger)]" />
              <h4 className="mt-2 text-sm font-semibold text-[var(--ink)]">Unable to Render PDF</h4>
              <p className="mt-1 text-xs text-[var(--muted)]">{docError}</p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 inline-flex items-center gap-1.5 rounded bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Upload className="h-3.5 w-3.5" />
                Attach Another PDF
              </button>
            </div>
          )}

          {!loadingDoc && !docError && pdfDoc && (
            <div
              className={
                scrollMode === "horizontal"
                  ? "flex flex-row items-start gap-6 pr-8"
                  : scrollMode === "wrapped"
                    ? "mx-auto flex flex-wrap items-start justify-center gap-6"
                    : "mx-auto flex w-fit flex-col items-center gap-6 pb-10"
              }
            >
              {spreadRows.map((row, rowIdx) => (
                <div
                  key={`row-${rowIdx}-${row.join("-")}`}
                  className="flex items-start justify-center gap-4"
                >
                  {row.map(pageNum => {
                    const pageAnnots = annotationsByPage.get(pageNum) ?? EMPTY_PAGE_ANNOTATIONS;
                    const activeHitPage = searchHits[activeHitIdx]?.page ?? -1;
                    return (
                      <PDFPageTile
                        key={`${publication.id}-v${docVersion}-p-${pageNum}`}
                        doc={pdfDoc}
                        pageNumber={pageNum}
                        pageLabel={pageLabels?.[pageNum - 1]}
                        scale={zoom}
                        rotation={rotation}
                        themeFilter={themeCanvasFilter(readingTheme)}
                        tool={tool}
                        markupColor={markupColor}
                        strokeWidth={strokeWidth}
                        stampPreset={stampPreset}
                        activeSignature={activeSignature}
                        scaleCalibration={scaleCalibration}
                        researcherName={researcherName}
                        baseWidthPt={baseSizePt.w}
                        baseHeightPt={baseSizePt.h}
                        isVisible={scrollMode === "page" || visiblePages.has(pageNum)}
                        isActiveSearchPage={searchOpen && activeHitPage === pageNum}
                        searchHighlightQuery={searchOpen ? searchQuery : ""}
                        searchCaseSensitive={searchCaseSensitive}
                        searchWholeWord={searchWholeWord}
                        sidebarHighlightCountOnPage={sidebarOnlyHighlightCountByPage.get(pageNum) ?? 0}
                        annotations={pageAnnots}
                        badge={`p. ${pageNum} / ${numPages}`}
                        onAddAnnotation={handleAddAnnotation}
                        onUpdateAnnotation={handleUpdateAnnotation}
                        onDeleteAnnotation={handleDeleteAnnotation}
                        onCalibrateScale={(pw, ph, start, end) => setLastMeasureSegment({ pw, ph, start, end })}
                        onFigureSnipped={payload => {
                          setSnippedFigure(payload);
                          setTool("select");
                        }}
                        onTableExtracted={(pg, table) => {
                          if (table.rows.length === 0) {
                            onToast("No tabular text detected inside that selection.");
                          } else {
                            setExtractedTableModal({ page: pg, table });
                          }
                          setTool("select");
                        }}
                        onJumpToPage={goToPage}
                        isReferencesPage={referencesPageSet.has(pageNum)}
                        selectedBibIndex={selectedRefIndex?.index ?? null}
                        onBibliographyRowClick={(refIdx, pg) => {
                          setSelectedRefIndex({ index: refIdx, page: pg });
                          setDrawerTab("refs");
                          setDrawerOpen(true);
                        }}
                        onRotatePageView={delta => setRotation(r => (r + delta) % 360)}
                        onAskAiAboutPage={
                          onTalkToContext
                            ? pg => {
                                const pageText = extractedPages.find(p => p.page === pg)?.text ?? "";
                                onTalkToContext({
                                  id: `page-${pg}-${Date.now()}`,
                                  kind: "passage",
                                  label: `Page ${pg} excerpt`,
                                  page: pg,
                                  text: pageText.slice(0, 6000) || `Focus on PDF page ${pg}.`,
                                });
                                setDrawerTab(aiChatNode ? "ai" : "paper");
                                setDrawerOpen(true);
                              }
                            : undefined
                        }
                        registerPageElement={registerPageElement}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* --------------------------------------------------------------- */}
        {/* Split Side-by-Side Comparison Panel (Independent PDF.js Canvas) */}
        {/* --------------------------------------------------------------- */}
        {compareOpen && (
          <section className="flex w-[42%] min-w-[300px] max-w-[620px] shrink-0 flex-col border-l border-[var(--border)] bg-[var(--surface)]">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <Columns2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                <select
                  aria-label="Compare publication"
                  value={comparePubId}
                  onChange={e => setComparePubId(e.target.value)}
                  className="min-w-0 flex-1 truncate rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11px] font-medium text-[var(--ink)]"
                >
                  {otherPublications.length === 0 && <option value="">No other publications in library</option>}
                  {otherPublications.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.hasLocalPDF ? "[PDF] " : "[No PDF] "}
                      {p.citekey || p.title.slice(0, 32)} — {p.title.slice(0, 44)}
                    </option>
                  ))}
                </select>
              </div>

              {compareDoc && (
                <div className="flex shrink-0 items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface)] px-1 py-0.5 font-mono text-[10.5px] tabular-nums">
                  <button
                    type="button"
                    onClick={() => setCompareRotation(r => (r + 90) % 360)}
                    title="Rotate comparison PDF"
                    className="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-[var(--surface-alt)]"
                  >
                    <RotateCw className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setComparePage(p => Math.max(1, p - 1))}
                    disabled={comparePage <= 1}
                    aria-label="Compare previous page"
                    className="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-[var(--surface-alt)] disabled:opacity-35"
                  >
                    <ChevronLeft className="h-3 w-3" />
                  </button>
                  <span className="px-1">
                    {comparePage}/{compareNumPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setComparePage(p => Math.min(compareNumPages, p + 1))}
                    disabled={comparePage >= compareNumPages}
                    aria-label="Compare next page"
                    className="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-[var(--surface-alt)] disabled:opacity-35"
                  >
                    <ChevronRight className="h-3 w-3" />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setCompareOpen(false)}
                aria-label="Close comparison view"
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div
              className="flex flex-1 flex-col items-center overflow-auto p-4"
              style={{ backgroundColor: themeStageBg(readingTheme) }}
            >
              {compareLoading && (
                <div className="my-auto flex flex-col items-center gap-2 text-xs text-[var(--muted)]">
                  <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
                  <span>Loading comparison PDF…</span>
                </div>
              )}

              {!compareLoading && compareError && (
                <div className="my-auto max-w-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 text-center">
                  <FileText className="mx-auto h-5 w-5 text-[var(--muted)]" />
                  <p className="mt-2 text-xs font-semibold text-[var(--ink)]">
                    {comparePub ? comparePub.title : "No Comparison PDF"}
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted)]">
                    {compareError} Select that paper in your library and attach (or generate) its PDF to compare side by
                    side.
                  </p>
                </div>
              )}

              {!compareLoading && !compareError && compareDoc && (
                <PDFPageCanvas
                  doc={compareDoc}
                  pageNumber={comparePage}
                  scale={Math.min(zoom, 1.15)}
                  rotation={compareRotation}
                  theme={readingTheme}
                  badge={`${comparePub?.citekey ?? "Compare"} · p. ${comparePage}/${compareNumPages}`}
                />
              )}
            </div>
          </section>
        )}

        {/* Single Unified Collapsible Right Inspector Drawer */}
        {drawerOpen && (
          <aside className="flex w-[min(92vw,356px)] shrink-0 flex-col border-l border-[var(--border)] bg-[var(--panel-bg)] max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-30 max-md:shadow-xl md:w-[348px] xl:w-[364px]">
            {/* Primary Drawer Tab Strip — crisp underline tabs, zero overlap or clipping */}
            <div className="flex h-10 shrink-0 items-stretch border-b border-[var(--border)] bg-[var(--surface-alt)]/55 px-2">
              <div className="no-scrollbar flex min-w-0 flex-1 items-stretch justify-between gap-1 overflow-x-auto text-[11.5px]">
                {(
                  [
                    { id: "highlights", label: "Notes", count: pubHighlights.length, alert: false },
                    { id: "marks", label: "Marks", count: annotations.length, alert: false },
                    { id: "refs", label: "Refs", count: parsedBibRefs.length, alert: false },
                    { id: "glossary", label: "Terms", count: extractedTerms.length, alert: false },
                    {
                      id: "audit",
                      label: "Audit",
                      count: pdfAudit.stats.length + pdfAudit.captions.length,
                      alert: pdfAuditAlertCount > 0,
                    },
                    ...(aiChatNode ? [{ id: "ai", label: "AI", count: 0, alert: false }] : []),
                    ...(paperInspectorNode ? [{ id: "paper", label: "Paper", count: 0, alert: false }] : []),
                  ] as Array<{ id: typeof drawerTab; label: string; count: number; alert: boolean }>
                ).map(t => {
                  const active = drawerTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDrawerTab(t.id)}
                      className={`relative inline-flex shrink-0 items-center gap-1 border-b-2 px-1.5 font-medium transition-colors ${
                        active
                          ? "border-[var(--accent)] text-[var(--ink)]"
                          : "border-transparent text-[var(--muted)] hover:text-[var(--ink)]"
                      }`}
                    >
                      <span>{t.label}</span>
                      {t.count > 0 && (
                        <span
                          className={`font-mono text-[9.5px] tabular-nums ${
                            t.alert
                              ? "font-semibold text-[var(--danger)]"
                              : active
                                ? "text-[var(--accent)]"
                                : "text-[var(--muted)]"
                          }`}
                        >
                          {t.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {drawerTab === "ai" && aiChatNode ? (
              <div className="min-h-0 flex-1 overflow-hidden p-2.5">{aiChatNode}</div>
            ) : drawerTab === "paper" && paperInspectorNode ? (
              <div className="min-h-0 flex-1 overflow-hidden">{paperInspectorNode}</div>
            ) : drawerTab === "marks" ? (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex flex-wrap items-center justify-between gap-1 border-b border-[var(--border)] px-3 py-2 font-mono text-[10px]">
                  <div className="flex items-center gap-1">
                    {(["all", "open", "notes", "redactions"] as const).map(f => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setMarksFilter(f)}
                        className={`rounded px-1.5 py-0.5 capitalize ${
                          marksFilter === f
                            ? "bg-[var(--ink)] text-[var(--bg)]"
                            : "bg-[var(--surface-alt)] text-[var(--muted)] hover:text-[var(--ink)]"
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1">
                    <input
                      ref={xfdfInputRef}
                      type="file"
                      accept=".xfdf,.xml,application/vnd.adobe.xfdf,text/xml"
                      className="hidden"
                      onChange={async e => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (!f) return;
                        try {
                          const xml = await f.text();
                          const imported = importAnnotationsXfdf(xml);
                          if (imported.length === 0) {
                            onToast("No annotations found in that XFDF file.");
                            return;
                          }
                          commitAnnotations(prev => {
                            const existingIds = new Set(prev.map(a => a.id));
                            return [...prev, ...imported.filter(a => !existingIds.has(a.id))];
                          });
                          onToast(`Imported ${imported.length} annotation(s) from ${f.name}.`);
                        } catch {
                          onToast("Could not parse XFDF file.");
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => xfdfInputRef.current?.click()}
                      title="Import Adobe Acrobat / Zotero / Scientifica .xfdf annotations"
                      className="rounded border border-[var(--border)] bg-[var(--surface-alt)] px-1.5 py-0.5 text-[var(--ink)] hover:border-[var(--accent)]"
                    >
                      +XFDF
                    </button>
                    <button
                      type="button"
                      disabled={annotations.length === 0}
                      onClick={() => {
                        const xml = exportAnnotationsXfdf(
                          annotations,
                          publication.localPDFName || `${publication.citekey}.pdf`
                        );
                        const blob = new Blob([xml], { type: "application/vnd.adobe.xfdf" });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = `${publication.citekey || "paper"}-annotations.xfdf`;
                        document.body.appendChild(a);
                        a.click();
                        a.remove();
                        setTimeout(() => URL.revokeObjectURL(url), 1000);
                        onToast("Exported Adobe Acrobat XFDF annotations.");
                      }}
                      title="Export Adobe Acrobat XFDF XML"
                      className="rounded border border-[var(--border)] bg-[var(--surface-alt)] px-1.5 py-0.5 text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-40"
                    >
                      .xfdf
                    </button>
                    <button
                      type="button"
                      disabled={annotations.length === 0}
                      onClick={() => {
                        const md = exportRefereeSummaryMarkdown(publication.title, publication.citekey, annotations);
                        const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = `${publication.citekey || "paper"}-referee-summary.md`;
                        document.body.appendChild(a);
                        a.click();
                        a.remove();
                        setTimeout(() => URL.revokeObjectURL(url), 1000);
                        onToast("Exported Referee Markup Summary (.md).");
                      }}
                      title="Export Peer-Review Markdown Summary"
                      className="rounded border border-[var(--border)] bg-[var(--surface-alt)] px-1.5 py-0.5 text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-40"
                    >
                      Review .md
                    </button>
                  </div>
                </div>
                <div className="border-b border-[var(--border)] px-3 py-1.5">
                  <input
                    type="search"
                    value={marksQuery}
                    onChange={e => setMarksQuery(e.target.value)}
                    placeholder="Filter marks by text, note, kind, author…"
                    aria-label="Filter marks"
                    className="h-7 w-full rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2 font-mono text-[10.5px] text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3">
                  {annotations
                    .filter(a => {
                      if (marksFilter === "open") return a.status !== "resolved";
                      if (marksFilter === "notes") return a.kind === "note" || a.kind === "text";
                      if (marksFilter === "redactions") return a.kind === "redaction";
                      return true;
                    })
                    .filter(a => {
                      const q = marksQuery.trim().toLowerCase();
                      if (!q) return true;
                      const txt = "text" in a && typeof a.text === "string" ? a.text : "";
                      const quote = "quote" in a && typeof a.quote === "string" ? a.quote : "";
                      const note = "note" in a && typeof a.note === "string" ? a.note : "";
                      const stamp = "label" in a && typeof a.label === "string" ? a.label : "";
                      return (
                        a.kind.toLowerCase().includes(q) ||
                        (a.author?.toLowerCase().includes(q) ?? false) ||
                        txt.toLowerCase().includes(q) ||
                        quote.toLowerCase().includes(q) ||
                        note.toLowerCase().includes(q) ||
                        stamp.toLowerCase().includes(q)
                      );
                    })
                    .sort((a, b) => a.page - b.page || b.createdAt.localeCompare(a.createdAt))
                    .map(ann => (
                      <div
                        key={ann.id}
                        onClick={() => goToPage(ann.page)}
                        className="cursor-pointer rounded border border-[var(--border)] bg-[var(--surface-alt)] p-2 text-xs hover:border-[var(--accent)]"
                        style={{ borderLeftWidth: 3, borderLeftColor: MARKUP_COLORS[ann.color].hex }}
                      >
                        <div className="flex items-center justify-between gap-1 font-mono text-[10px]">
                          <span className="font-semibold uppercase text-[var(--ink)]">
                            {ann.kind} · p.{ann.page}
                          </span>
                          <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateAnnotation({
                                  ...ann,
                                  status: ann.status === "resolved" ? "open" : "resolved",
                                })
                              }
                              title={ann.status === "resolved" ? "Reopen" : "Mark resolved"}
                              className={`rounded px-1 py-0.5 text-[9.5px] ${
                                ann.status === "resolved"
                                  ? "bg-[var(--ok-subtle)] text-[var(--ok)]"
                                  : "text-[var(--muted)] hover:text-[var(--ink)]"
                              }`}
                            >
                              {ann.status === "resolved" ? "Resolved" : "Resolve"}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteAnnotation(ann.id)}
                              aria-label="Delete annotation"
                              className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--muted)] hover:text-[var(--danger)]"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                        <p className="mt-1 line-clamp-3 text-[11px] text-[var(--ink)]">
                          {"quote" in ann
                            ? `“${ann.quote}”`
                            : "text" in ann
                              ? ann.text
                              : "label" in ann
                                ? ann.label
                                : ann.kind === "redaction"
                                  ? ann.overlayText || "[REDACTED]"
                                  : ann.kind === "signature"
                                    ? ann.signerName || "Signature"
                                    : `${MARKUP_COLORS[ann.color].label} markup`}
                        </p>
                      </div>
                    ))}
                  {annotations.length === 0 && (
                    <div className="rounded border border-dashed border-[var(--border)] p-4 text-center text-[11px] text-[var(--muted)]">
                      No on-page marks yet. Select text on any page or open <strong>Annotate</strong> to add ink, arrows, stamps, redactions, signatures, or calibrated measurements.
                    </div>
                  )}
                </div>
              </div>
            ) : drawerTab === "refs" ? (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="border-b border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2 text-[10.5px] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[var(--muted)]">
                    <span>
                      <strong className="text-[var(--ink)]">{docStats.wordCount.toLocaleString()}</strong> words (~{docStats.estimatedReadMinutes}m)
                    </span>
                    <span>
                      {docStats.headingCount}h · {docStats.figureCount} fig · {docStats.tableCount} tbl · {docStats.doiCount} DOI
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                    <button
                      type="button"
                      onClick={() => setGraphModalOpen(true)}
                      className="inline-flex items-center gap-1 rounded border border-[#7a3ff2]/40 bg-[#7a3ff2]/12 px-2 py-0.5 font-semibold text-[#682bd7] hover:bg-[#7a3ff2]/20 dark:border-[#a580ff]/40 dark:text-[#c7b0ff]"
                    >
                      <Network className="h-3 w-3" />
                      <span>Obsidian Graph</span>
                    </button>
                    {onAddAndAttachRefPDF && (
                      <button
                        type="button"
                        disabled={tracingAllRefs || parsedBibRefs.length === 0}
                        onClick={() => void traceAllReferencePdfs()}
                        className="inline-flex items-center gap-1 rounded bg-[var(--accent)] px-2 py-0.5 font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-45"
                      >
                        {tracingAllRefs ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
                        <span>{tracingAllRefs ? `Getting ${traceProgress.checked}/${traceProgress.total}` : "Get All Articles & PDFs"}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={parsedBibRefs.length === 0}
                      onClick={() => {
                        const bib = exportParsedRefsBibTeX(parsedBibRefs);
                        const blob = new Blob([bib], { type: "application/x-bibtex;charset=utf-8" });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = `${publication.citekey || "paper"}-references.bib`;
                        document.body.appendChild(a);
                        a.click();
                        a.remove();
                        setTimeout(() => URL.revokeObjectURL(url), 1000);
                        onToast(`Exported ${parsedBibRefs.length} extracted reference(s) as .bib.`);
                      }}
                      className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-40"
                    >
                      Export .bib
                    </button>
                    {onImportPublication && (
                      <button
                        type="button"
                        disabled={parsedBibRefs.length === 0}
                        onClick={importAllParsedReferences}
                        className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-40"
                      >
                        + All ({parsedBibRefs.length})
                      </button>
                    )}
                  </div>
                  {tracingAllRefs && traceProgress.total > 0 && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between font-mono text-[10px] text-[var(--muted)]">
                        <span>Checking DOIs &amp; arXiv OA copies…</span>
                        <span>{traceProgress.ready} PDFs ready</span>
                      </div>
                      <div className="h-1 w-full overflow-hidden rounded bg-[var(--border)]">
                        <div
                          className="h-full bg-[var(--accent)] transition-all"
                          style={{ width: `${Math.round((traceProgress.checked / traceProgress.total) * 100)}%` }}
                        />
                      </div>
                    </div>
                  )}
                  {parsedBibRefs.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="search"
                        value={refSearchQuery}
                        onChange={e => setRefSearchQuery(e.target.value)}
                        placeholder="Find a reference…"
                        aria-label="Search references"
                        className="h-7 min-w-0 flex-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10.5px] text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                      />
                      <select
                        value={refFilter}
                        onChange={e => setRefFilter(e.target.value as "all" | "ready" | "missing")}
                        aria-label="Filter references"
                        className="h-7 rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 font-mono text-[10px] text-[var(--ink)]"
                      >
                        <option value="all">All</option>
                        <option value="ready">PDF ready</option>
                        <option value="missing">Needs copy</option>
                      </select>
                    </div>
                  )}
                </div>

                {/* Pinned Selected Reference Card (clicked directly in PDF bibliography or list) */}
                {selectedRefIndex && (() => {
                  const pinnedRef = parsedBibRefs.find(r => r.index === selectedRefIndex.index);
                  const pinnedStatus = pinnedRef ? refTraceStatus[pinnedRef.id] : undefined;
                  const savedMatch = pinnedRef
                    ? allPublications.find(
                        p =>
                          (pinnedRef.doi && p.doi?.toLowerCase() === pinnedRef.doi.toLowerCase()) ||
                          p.title.trim().toLowerCase() === pinnedRef.titleGuess.trim().toLowerCase()
                      )
                    : undefined;
                  return (
                    <div className="border-b border-[var(--accent)]/35 bg-[var(--accent-subtle)]/45 p-3 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] font-semibold uppercase text-[var(--accent)]">
                          Reference [{selectedRefIndex.index}]
                          {selectedRefIndex.page ? ` · PDF p.${selectedRefIndex.page}` : ""}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedRefIndex(null)}
                          className="text-[var(--muted)] hover:text-[var(--ink)]"
                          aria-label="Dismiss selected reference"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {pinnedRef ? (
                        <>
                          <div className="font-semibold leading-snug text-[var(--ink)]">{pinnedRef.titleGuess}</div>
                          <p className="line-clamp-3 text-[11px] leading-snug text-[var(--muted)]">{pinnedRef.rawText}</p>
                          {pinnedStatus && (
                            <div className="font-mono text-[10px] text-[var(--accent)]">{pinnedStatus.detail}</div>
                          )}
                          <div className="flex flex-wrap items-center gap-1.5 pt-1 font-mono text-[10px]">
                            {savedMatch?.hasLocalPDF && onSelectPublication ? (
                              <button
                                type="button"
                                onClick={() => onSelectPublication(savedMatch.id)}
                                className="rounded bg-[var(--ok)] px-2 py-0.5 font-medium text-white hover:opacity-90"
                              >
                                Open Saved PDF
                              </button>
                            ) : (
                              onAddAndAttachRefPDF && (
                                <button
                                  type="button"
                                  disabled={pinnedStatus?.state === "checking"}
                                  onClick={() => void fetchSingleRefPdf(pinnedRef)}
                                  className="rounded bg-[var(--accent)] px-2 py-0.5 font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                                >
                                  {pinnedStatus?.state === "checking" ? "Checking…" : "Fetch Public PDF"}
                                </button>
                              )
                            )}
                            {onFindPapersForSelection && (
                              <button
                                type="button"
                                onClick={() => onFindPapersForSelection(pinnedRef.titleGuess || pinnedRef.rawText.slice(0, 120))}
                                className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[var(--ink)] hover:border-[var(--accent)]"
                              >
                                Search copies
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(pinnedRef.rawText).catch(() => {});
                                onToast("Copied reference citation.");
                              }}
                              className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[var(--ink)] hover:border-[var(--accent)]"
                            >
                              Copy
                            </button>
                          </div>
                        </>
                      ) : (
                        <p className="text-[11px] text-[var(--muted)]">
                          Citation [{selectedRefIndex.index}] was not matched in the parsed bibliography. Click a citation or search manually.
                        </p>
                      )}
                    </div>
                  );
                })()}

                <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
                  {extractingText ? (
                    <div className="flex items-center gap-2 py-6 text-xs text-[var(--muted)]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Extracting bibliography…</span>
                    </div>
                  ) : parsedBibRefs.length === 0 ? (
                    <div className="rounded border border-dashed border-[var(--border)] p-4 text-center text-[11px] text-[var(--muted)]">
                      No structured References section detected in this PDF. Tip: click any numbered row in a PDF bibliography to inspect it here.
                    </div>
                  ) : (
                    parsedBibRefs
                      .filter(r => {
                        const q = refSearchQuery.trim().toLowerCase();
                        if (q && !r.rawText.toLowerCase().includes(q) && !r.titleGuess.toLowerCase().includes(q)) return false;
                        const status = refTraceStatus[r.id];
                        const hasSavedPdf = allPublications.some(
                          p =>
                            p.hasLocalPDF &&
                            ((r.doi && p.doi?.toLowerCase() === r.doi.toLowerCase()) ||
                              p.title.trim().toLowerCase() === r.titleGuess.trim().toLowerCase())
                        );
                        if (refFilter === "ready") return hasSavedPdf || status?.state === "ready";
                        if (refFilter === "missing") return !hasSavedPdf && status?.state !== "ready";
                        return true;
                      })
                      .map(r => {
                        const matchedPub = allPublications.find(
                          p =>
                            (r.doi && p.doi?.toLowerCase() === r.doi.toLowerCase()) ||
                            p.title.trim().toLowerCase() === r.titleGuess.trim().toLowerCase()
                        );
                        const trace = refTraceStatus[r.id];
                        const isPinned = selectedRefIndex?.index !== undefined && selectedRefIndex.index === r.index;
                        return (
                          <div
                            key={r.id}
                            onClick={() => r.index !== undefined && setSelectedRefIndex({ index: r.index, page: r.page })}
                            className={`cursor-pointer rounded border p-2 text-xs space-y-1 transition-colors ${
                              isPinned
                                ? "border-[var(--accent)] bg-[var(--accent-subtle)]/40"
                                : "border-[var(--border)] bg-[var(--surface-alt)] hover:border-[var(--accent)]/60"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 font-mono text-[10px]">
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  goToPage(r.page);
                                }}
                                className="font-semibold text-[var(--accent)] hover:underline"
                              >
                                {r.index !== undefined ? `[${r.index}]` : "•"} p.{r.page}
                                {r.year ? ` · ${r.year}` : ""}
                              </button>
                              <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                                {matchedPub?.hasLocalPDF && onSelectPublication ? (
                                  <button
                                    type="button"
                                    onClick={() => onSelectPublication(matchedPub.id)}
                                    className="rounded bg-[var(--ok-subtle)] px-1.5 py-0.5 font-semibold text-[var(--ok)]"
                                  >
                                    Open PDF
                                  </button>
                                ) : onAddAndAttachRefPDF && (r.doi || r.arxiv) ? (
                                  <button
                                    type="button"
                                    disabled={trace?.state === "checking"}
                                    onClick={() => void fetchSingleRefPdf(r)}
                                    className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 text-[var(--accent)] hover:border-[var(--accent)] disabled:opacity-50"
                                  >
                                    {trace?.state === "checking" ? "…" : "Get PDF"}
                                  </button>
                                ) : null}
                                {onFindPapersForSelection && (
                                  <button
                                    type="button"
                                    onClick={() => onFindPapersForSelection(r.titleGuess || r.rawText.slice(0, 120))}
                                    className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 text-[var(--muted)] hover:text-[var(--ink)]"
                                  >
                                    Find
                                  </button>
                                )}
                                {onImportPublication && !matchedPub && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onImportPublication(parsedRefToPublication(r, publication.citekey));
                                      onToast(`Added "${r.titleGuess.slice(0, 44)}" to Library.`);
                                    }}
                                    className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 text-[var(--ink)] hover:border-[var(--accent)]"
                                  >
                                    + Lib
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="line-clamp-3 text-[11px] leading-snug text-[var(--ink)]">{r.rawText}</div>
                            {trace && (
                              <div
                                className={`font-mono text-[10px] ${
                                  trace.state === "ready"
                                    ? "text-[var(--ok)]"
                                    : trace.state === "checking"
                                      ? "text-[var(--accent)]"
                                      : "text-[var(--muted)]"
                                }`}
                              >
                                {trace.detail}
                              </div>
                            )}
                            {(r.doi || r.arxiv) && (
                              <div className="flex flex-wrap gap-1.5 pt-0.5 font-mono text-[10px]">
                                {r.doi && (
                                  <a
                                    href={`https://doi.org/${encodeURIComponent(r.doi)}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    onClick={e => e.stopPropagation()}
                                    className="text-[var(--accent)] hover:underline"
                                  >
                                    doi:{r.doi}
                                  </a>
                                )}
                                {r.arxiv && (
                                  <a
                                    href={`https://arxiv.org/abs/${encodeURIComponent(r.arxiv)}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    onClick={e => e.stopPropagation()}
                                    className="text-[var(--accent)] hover:underline"
                                  >
                                    arXiv:{r.arxiv}
                                  </a>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })
                  )}
                </div>
              </div>
            ) : drawerTab === "audit" ? (
              <div className="flex-1 space-y-4 overflow-y-auto p-3">
                {extractingText ? (
                  <div className="flex items-center gap-2 py-6 text-xs text-[var(--muted)]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Scanning PDF text for statistics, figures &amp; artifacts…</span>
                  </div>
                ) : (
                  <>
                    {/* 1. Per-Page statcheck */}
                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[var(--ink)]">
                          In-PDF statcheck
                        </span>
                        <span className="font-mono text-[10.5px] tabular-nums text-[var(--muted)]">
                          {pdfAudit.stats.length} {pdfAudit.stats.length === 1 ? "test" : "tests"}
                        </span>
                      </div>
                      {pdfAudit.stats.length === 0 ? (
                        <div className="rounded border border-dashed border-[var(--border)] p-2.5 text-[11px] text-[var(--muted)]">
                          No inline APA/journal statistics (<code>t</code>, <code>F</code>, <code>r</code>, <code>&chi;&sup2;</code>, <code>z</code>) detected.
                        </div>
                      ) : (
                        <div className="divide-y divide-[var(--border)] rounded border border-[var(--border)] bg-[var(--bg)]">
                          {pdfAudit.stats.map((sf, i) => (
                            <button
                              key={`${sf.page}-${sf.line}-${i}`}
                              type="button"
                              onClick={() => goToPage(sf.page)}
                              className="flex w-full items-start justify-between gap-2 px-2.5 py-2 text-left hover:bg-[var(--surface-alt)]"
                            >
                              <div className="min-w-0">
                                <div className="truncate font-mono text-[11px] text-[var(--ink)]">
                                  {sf.rawExcerpt}
                                </div>
                                <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px]">
                                  <span
                                    className={
                                      sf.status === "consistent"
                                        ? "font-semibold text-[var(--ok)]"
                                        : sf.status === "decisionError"
                                          ? "font-semibold text-[var(--danger)]"
                                          : "font-semibold text-[var(--warn)]"
                                    }
                                  >
                                    {sf.status === "consistent"
                                      ? "OK"
                                      : sf.status === "decisionError"
                                        ? "DECISION ERROR"
                                        : "INCONSISTENT"}
                                  </span>
                                  <span className="text-[var(--muted)]">
                                    exact p={sf.computedP < 0.0001 ? sf.computedP.toExponential(1) : sf.computedP.toFixed(4)}
                                  </span>
                                </div>
                              </div>
                              <span className="shrink-0 font-mono text-[10.5px] font-semibold tabular-nums text-[var(--accent)]">
                                p. {sf.page}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 2. Figures & Tables Jump Index */}
                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[var(--ink)]">
                          Figures &amp; Tables
                        </span>
                        <span className="font-mono text-[10.5px] tabular-nums text-[var(--muted)]">
                          {pdfAudit.captions.length}
                        </span>
                      </div>
                      {pdfAudit.captions.length === 0 ? (
                        <div className="rounded border border-dashed border-[var(--border)] p-2.5 text-[11px] text-[var(--muted)]">
                          No Figure/Table captions detected in the PDF text layer.
                        </div>
                      ) : (
                        <div className="divide-y divide-[var(--border)] rounded border border-[var(--border)] bg-[var(--bg)]">
                          {pdfAudit.captions.map(cap => (
                            <button
                              key={`${cap.kind}-${cap.number}`}
                              type="button"
                              onClick={() => goToPage(cap.page)}
                              className="flex w-full items-start justify-between gap-2 px-2.5 py-2 text-left hover:bg-[var(--surface-alt)]"
                            >
                              <div className="min-w-0">
                                <div className="font-mono text-[11px] font-semibold text-[var(--ink)]">
                                  {cap.label}
                                </div>
                                <div className="line-clamp-2 text-[10.5px] leading-snug text-[var(--muted)]">
                                  {cap.caption}
                                </div>
                              </div>
                              <span className="shrink-0 font-mono text-[10.5px] font-semibold tabular-nums text-[var(--accent)]">
                                p. {cap.page}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 3. Primary Identifiers & Code/Data Artifacts */}
                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[var(--ink)]">
                          Artifacts &amp; Identifiers
                        </span>
                        <span className="font-mono text-[10.5px] tabular-nums text-[var(--muted)]">
                          {pdfAudit.artifacts.length}
                        </span>
                      </div>
                      {pdfAudit.artifacts.length === 0 ? (
                        <div className="rounded border border-dashed border-[var(--border)] p-2.5 text-[11px] text-[var(--muted)]">
                          No DOIs, arXiv IDs, clinical trials (NCT), accessions, or code URLs detected.
                        </div>
                      ) : (
                        <div className="divide-y divide-[var(--border)] rounded border border-[var(--border)] bg-[var(--bg)]">
                          {pdfAudit.artifacts.slice(0, 30).map((art, i) => (
                            <button
                              key={`${art.kind}-${art.value}-${i}`}
                              type="button"
                              onClick={() => goToPage(art.page)}
                              className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--surface-alt)]"
                            >
                              <div className="min-w-0">
                                <span className="mr-1.5 rounded bg-[var(--surface-alt)] px-1 py-0.5 font-mono text-[9.5px] font-semibold text-[var(--muted)]">
                                  {art.kind}
                                </span>
                                <span className="break-all font-mono text-[10.5px] text-[var(--ink)]">
                                  {art.value}
                                </span>
                              </div>
                              <span className="shrink-0 font-mono text-[10.5px] font-semibold tabular-nums text-[var(--accent)]">
                                p. {art.page}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            ) : drawerTab === "glossary" ? (
              <div className="flex-1 overflow-y-auto p-3">
                <p className="mb-2.5 text-[11px] leading-relaxed text-[var(--muted)]">
                  Verbatim <span className="font-mono text-[var(--ink)]">Term (ACRONYM)</span> definitions extracted from
                  this PDF. Click any entry to jump to its first-appearance page.
                </p>
                {extractingText ? (
                  <div className="flex items-center gap-2 py-6 text-xs text-[var(--muted)]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Scanning PDF text…</span>
                  </div>
                ) : extractedTerms.length === 0 ? (
                  <div className="rounded border border-dashed border-[var(--border)] p-4 text-center text-[11px] text-[var(--muted)]">
                    No parenthetical acronym definitions detected in this PDF's text layer.
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border)] rounded border border-[var(--border)] bg-[var(--bg)]">
                    {extractedTerms.map(term => (
                      <button
                        key={term.acronym}
                        type="button"
                        onClick={() => goToPage(term.firstPage)}
                        className="flex w-full items-start justify-between gap-2 px-2.5 py-2 text-left transition-colors hover:bg-[var(--surface-alt)]"
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-[11.5px] font-semibold text-[var(--ink)]">
                            {term.acronym}
                          </div>
                          <div className="text-[11px] leading-snug text-[var(--muted)]">{term.expansion}</div>
                        </div>
                        <div className="shrink-0 text-right font-mono text-[10.5px] tabular-nums">
                          <div className="font-semibold text-[var(--accent)]">p. {term.firstPage}</div>
                          <div className="text-[var(--muted)]">{term.occurrences}&times;</div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <>
            {/* Compact Note Composer & Export Action Row */}
            <div className="flex items-center gap-1.5 border-b border-[var(--border)] px-3 py-2">
              <button
                type="button"
                onClick={() => setComposerOpen(v => !v)}
                className="inline-flex h-7 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[3px] border border-[var(--border)] bg-[var(--surface-alt)] px-2 font-mono text-[11px] font-medium text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                <Plus className="h-3 w-3 shrink-0" />
                <span className="truncate">{composerOpen ? "Hide composer" : `Add note · p. ${currentPage}`}</span>
              </button>
              {onCompileToNotes && (
                <button
                  type="button"
                  onClick={() => {
                    const stickies = annotations
                      .filter((a): a is Extract<PageAnnotation, { kind: "note" | "text" }> => a.kind === "note" || a.kind === "text")
                      .map(a => ({ page: a.page, text: a.text }));
                    onCompileToNotes(stickies);
                  }}
                  disabled={pubHighlights.length === 0 && !annotations.some(a => a.kind === "note" || a.kind === "text")}
                  title="Compile highlights & sticky notes into structured Research Notes"
                  className="inline-flex h-7 shrink-0 items-center rounded-[3px] border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10.5px] text-[var(--accent)] hover:border-[var(--accent)] disabled:opacity-40"
                >
                  → Notes
                </button>
              )}
              <button
                type="button"
                onClick={onExportHighlightsMarkdown}
                disabled={pubHighlights.length === 0}
                title="Export all highlights as Markdown"
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[3px] border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10.5px] text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-40"
              >
                <Download className="h-3 w-3" />
                <span>.md</span>
              </button>
            </div>

            {composerOpen && (
            <form onSubmit={handleSubmitHighlight} className="space-y-2.5 border-b border-[var(--border)] bg-[var(--bg)] p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {HIGHLIGHT_COLORS.map(c => {
                    const meta = HIGHLIGHT_META[c];
                    const selected = activeColor === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setActiveColor(c)}
                        title={meta.label}
                        aria-label={`Highlight color ${meta.label}`}
                        className={`h-5 w-5 rounded-full transition-transform ${
                          selected ? "scale-110 ring-2 ring-[var(--ink)] ring-offset-1 ring-offset-[var(--bg)]" : "opacity-75 hover:opacity-100"
                        }`}
                        style={{ backgroundColor: meta.dot }}
                      />
                    );
                  })}
                </div>
                <span className="font-mono text-[10.5px] font-semibold tabular-nums text-[var(--muted)]">
                  {HIGHLIGHT_META[activeColor].label} · p.{currentPage}
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="pdf-hl-quote" className="text-[10.5px] font-medium text-[var(--muted)]">
                    Passage / Excerpt
                  </label>
                  <button
                    type="button"
                    onClick={grabPageExcerpt}
                    className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[var(--accent)] hover:underline"
                  >
                    <Quote className="h-3 w-3" />
                    Grab page excerpt
                  </button>
                </div>
                <textarea
                  id="pdf-hl-quote"
                  rows={2}
                  value={draftQuote}
                  onChange={e => setDraftQuote(e.target.value)}
                  placeholder={`Quote from page ${currentPage}…`}
                  className="w-full resize-none rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs leading-relaxed text-[var(--ink)] placeholder:text-[var(--muted)]"
                />
                <input
                  type="text"
                  value={draftNote}
                  onChange={e => setDraftNote(e.target.value)}
                  placeholder="Optional scholarly note or critique…"
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--muted)]"
                />
              </div>

              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[var(--accent-hover)]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add {HIGHLIGHT_META[activeColor].label} on p. {currentPage}
              </button>
            </form>
            )}

            {/* Color Filter Chips */}
            <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border)] px-3 py-2">
              <button
                type="button"
                onClick={() => setFilterColor("all")}
                className={`rounded-md px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
                  filterColor === "all"
                    ? "bg-[var(--ink)] text-[var(--surface)]"
                    : "bg-[var(--surface-alt)] text-[var(--muted)] hover:text-[var(--ink)]"
                }`}
              >
                All ({pubHighlights.length})
              </button>
              {HIGHLIGHT_COLORS.map(c => {
                const count = pubHighlights.filter(h => h.color === c).length;
                const active = filterColor === c;
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setFilterColor(c)}
                    className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium transition-colors ${
                      active
                        ? "bg-[var(--accent-subtle)] text-[var(--accent)] ring-1 ring-[var(--accent)]"
                        : "bg-[var(--surface-alt)] text-[var(--muted)] hover:text-[var(--ink)]"
                    }`}
                  >
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: HIGHLIGHT_META[c].dot }} />
                    <span className="font-mono tabular-nums">{count}</span>
                  </button>
                );
              })}
            </div>

            {/* Highlight List */}
            <div className="flex-1 space-y-2 overflow-y-auto p-3">
              {filteredHighlights.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[var(--border)] p-4 text-center text-[11px] leading-relaxed text-[var(--muted)]">
                  {pubHighlights.length === 0
                    ? "No highlights yet. Click “Grab page excerpt” above to anchor a finding, method, or equation to this page."
                    : `No ${filterColor === "all" ? "" : HIGHLIGHT_META[filterColor].label.toLowerCase()} highlights match this filter.`}
                </div>
              ) : (
                filteredHighlights.map(h => {
                  const meta = HIGHLIGHT_META[h.color] ?? HIGHLIGHT_META.amber;
                  const onCurrent = h.pageNumber === currentPage;
                  return (
                    <div
                      key={h.id}
                      onClick={() => goToPage(h.pageNumber)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={e => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          goToPage(h.pageNumber);
                        }
                      }}
                      className={`group cursor-pointer rounded-lg border bg-[var(--bg)] p-2.5 transition-colors hover:border-[var(--accent)] ${
                        onCurrent ? "border-[var(--accent)]/60" : "border-[var(--border)]"
                      }`}
                      style={{ borderLeftWidth: 3, borderLeftColor: meta.rail }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                            style={{ backgroundColor: meta.badgeBg, color: meta.badgeText }}
                          >
                            {meta.label}
                          </span>
                          <span className="font-mono text-[10.5px] font-semibold tabular-nums text-[var(--accent)]">
                            p. {h.pageNumber}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            onDeleteHighlight(h.id);
                            if (annotations.some(a => a.id === h.id)) {
                              commitAnnotations(prev => prev.filter(item => item.id !== h.id));
                            }
                          }}
                          title="Delete highlight"
                          aria-label="Delete highlight"
                          className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--muted)] opacity-60 transition-opacity hover:bg-[var(--danger-subtle)] hover:text-[var(--danger)] group-hover:opacity-100"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>

                      <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--ink)]">“{h.quote}”</p>
                      {h.note && (
                        <p className="mt-1.5 border-t border-[var(--border)] pt-1.5 text-[11px] leading-relaxed text-[var(--muted)]">
                          {h.note}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
              </>
            )}
          </aside>
        )}
      </div>

      {/* Floating On-Page Text Selection Markup Popover (Highlight, Underline, Strikethrough, Copy) */}
      {selectionPopover && (
        <div
          style={{
            position: "fixed",
            left: `${selectionPopover.x}px`,
            top: `${selectionPopover.y}px`,
            transform: "translate(-50%, -100%)",
          }}
          className="z-50 flex max-w-xl flex-col gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-1.5 shadow-xl"
        >
          <div className="flex items-center gap-1.5">
          <span className="font-mono text-[10px] text-[var(--muted)]">p.{selectionPopover.page}</span>
          {HIGHLIGHT_COLORS.map(c => (
            <button
              key={c}
              type="button"
              title={`Highlight: ${HIGHLIGHT_META[c].label}`}
              aria-label={`Highlight ${HIGHLIGHT_META[c].label}`}
              onClick={() => saveQuickTextMarkup("highlight", c)}
              className="h-4 w-4 rounded-full border border-black/15 transition-transform hover:scale-115"
              style={{ backgroundColor: HIGHLIGHT_META[c].dot }}
            />
          ))}
          <span className="h-3.5 w-px bg-[var(--border)]" />
          <button
            type="button"
            title="Underline selected text"
            aria-label="Underline selected text"
            onClick={() => saveQuickTextMarkup("underline", markupColor)}
            className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ink)] hover:bg-[var(--surface-alt)] hover:text-[var(--accent)]"
          >
            <Underline className="h-3 w-3" />
          </button>
          <button
            type="button"
            title="Squiggly copy-edit underline"
            aria-label="Squiggly underline selected text"
            onClick={() => saveQuickTextMarkup("squiggly", "red")}
            className="inline-flex h-5 items-center justify-center rounded px-1 font-mono text-[10px] font-bold text-[var(--ink)] hover:bg-[var(--surface-alt)] hover:text-[var(--danger)]"
          >
            ~
          </button>
          <button
            type="button"
            title="Strikethrough selected text"
            aria-label="Strikethrough selected text"
            onClick={() => saveQuickTextMarkup("strikethrough", "red")}
            className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ink)] hover:bg-[var(--surface-alt)] hover:text-[var(--danger)]"
          >
            <Strikethrough className="h-3 w-3" />
          </button>
          <button
            type="button"
            title="Mark selected text for forensic redaction"
            aria-label="Redact selected text"
            onClick={() => {
              if (!selectionPopover || selectionPopover.rects.length === 0) return;
              const now = new Date().toISOString();
              const newRedactions: PageAnnotation[] = selectionPopover.rects.map((r, i) => ({
                id: `ann-redact-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
                kind: "redaction",
                page: selectionPopover.page,
                color: "red",
                rect: r,
                overlayText: "[REDACTED]",
                author: researcherName,
                createdAt: now,
              }));
              commitAnnotations(prev => [...prev, ...newRedactions]);
              setMarkupBarOpen(true);
              window.getSelection()?.removeAllRanges();
              setSelectionPopover(null);
              onToast(`Marked selection for forensic redaction on p. ${selectionPopover.page}. Click "Apply Redactions" to flatten.`);
            }}
            className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ink)] hover:bg-[var(--danger-subtle)] hover:text-[var(--danger)]"
          >
            <EyeOff className="h-3 w-3" />
          </button>
          <button
            type="button"
            title="Add scholarly note for selected passage"
            aria-label="Add note for selected passage"
            onClick={() => {
              if (!selectionPopover) return;
              setDraftQuote(selectionPopover.text);
              setDrawerTab("highlights");
              setDrawerOpen(true);
              setComposerOpen(true);
              setSelectionPopover(null);
              window.getSelection()?.removeAllRanges();
            }}
            className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ink)] hover:bg-[var(--surface-alt)] hover:text-[var(--accent)]"
          >
            <MessageSquare className="h-3 w-3" />
          </button>
          <span className="h-3.5 w-px bg-[var(--border)]" />
          {onTalkToContext && (
            <button
              type="button"
              title="Talk to selected passage with Scientific AI (attaches locally, nothing sent until you press Ask)"
              aria-label="Talk to selection with AI"
              onClick={() => {
                if (!selectionPopover) return;
                const cleaned = normalizePdfText(selectionPopover.text);
                onTalkToContext({
                  id: `selection-${Date.now()}`,
                  kind: "passage",
                  label: "Selected text",
                  page: selectionPopover.page,
                  text: cleaned,
                });
                setDrawerTab(aiChatNode ? "ai" : "paper");
                setDrawerOpen(true);
                setSelectionPopover(null);
                window.getSelection()?.removeAllRanges();
                onToast(`Attached p. ${selectionPopover.page} passage to Scientific AI.`);
              }}
              className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded bg-[var(--accent-subtle)] px-2 font-mono text-[10.5px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white"
            >
              <Sparkles className="h-3 w-3" />
              <span>Ask AI</span>
            </button>
          )}
          {onFindPapersForSelection && (
            <button
              type="button"
              title="Find papers and links for selected text"
              aria-label="Find papers for selection"
              onClick={() => {
                if (!selectionPopover) return;
                const q = normalizePdfText(selectionPopover.text).slice(0, 260);
                setSelectionPopover(null);
                window.getSelection()?.removeAllRanges();
                onFindPapersForSelection(q);
              }}
              className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ink)] hover:bg-[var(--surface-alt)] hover:text-[var(--accent)]"
            >
              <Search className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const cleaned = normalizePdfText(selectionPopover.text);
              const cite = `"${cleaned}" (${publication.citekey}, p. ${selectionPopover.page})`;
              navigator.clipboard?.writeText(cite).catch(() => {});
              setSelectionPopover(null);
              window.getSelection()?.removeAllRanges();
              onToast(`Copied de-hyphenated quote with p. ${selectionPopover.page} citation.`);
            }}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--ink)] hover:bg-[var(--surface-alt)]"
          >
            <Copy className="h-3 w-3" />
            <span>Copy</span>
          </button>
          <button
            type="button"
            onClick={() => setSelectionPopover(null)}
            aria-label="Dismiss selection toolbar"
            className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--muted)] hover:text-[var(--ink)]"
          >
            <X className="h-3 w-3" />
          </button>
          </div>
          {(popoverResolvedRefs.length > 0 || popoverFigRef) && (
            <div className="space-y-1.5 border-t border-[var(--border)] pt-1.5 text-[11px]">
              {popoverFigRef && (
                <div className="flex items-start justify-between gap-2 rounded bg-[var(--surface-alt)] px-2 py-1">
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-[10px] font-semibold text-[var(--accent)]">
                      {popoverFigRef.label} · p.{popoverFigRef.page}
                    </div>
                    <div className="line-clamp-2 text-[10.5px] text-[var(--muted)]">{popoverFigRef.caption}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setPinnedPage(popoverFigRef.page);
                        setSelectionPopover(null);
                        onToast(`Pinned ${popoverFigRef.label} (p. ${popoverFigRef.page}) for side-by-side peek.`);
                      }}
                      className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink)] hover:border-[var(--accent)]"
                    >
                      Pin
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        goToPage(popoverFigRef.page);
                        setSelectionPopover(null);
                      }}
                      className="rounded bg-[var(--accent)] px-1.5 py-0.5 font-mono text-[10px] text-white"
                    >
                      Jump
                    </button>
                  </div>
                </div>
              )}
              {popoverResolvedRefs.slice(0, 2).map(ref => (
                <div key={ref.id} className="flex items-start justify-between gap-2 rounded bg-[var(--surface-alt)] px-2 py-1">
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-[10px] font-semibold text-[var(--accent)]">
                      {ref.index !== undefined ? `Ref [${ref.index}]` : "Citation"} · p.{ref.page}
                      {ref.doi && (
                        <a
                          href={`https://doi.org/${ref.doi}`}
                          target="_blank"
                          rel="noreferrer"
                          className="ml-2 underline hover:opacity-80"
                        >
                          DOI
                        </a>
                      )}
                    </div>
                    <div className="line-clamp-2 text-[10.5px] leading-snug text-[var(--ink)]">{ref.rawText}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      goToPage(ref.page);
                      setSelectionPopover(null);
                    }}
                    className="shrink-0 rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink)] hover:border-[var(--accent)]"
                  >
                    p.{ref.page}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Interactive Obsidian-Style Citation Knowledge Graph Overlay */}
      {graphModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-6"
          onClick={() => setGraphModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Obsidian-Style Citation Knowledge Graph"
        >
          <div
            className="flex h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <Suspense
              fallback={
                <div className="flex flex-1 items-center justify-center gap-2 font-mono text-xs text-[var(--muted)]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Building interactive Citation Knowledge Graph…</span>
                </div>
              }
            >
              <CitationKnowledgeGraph
                mode="pdf"
                focalPublication={publication}
                parsedRefs={parsedBibRefs}
                refTraceStatus={refTraceStatus}
                tracingAllRefs={tracingAllRefs}
                traceProgress={traceProgress}
                allPublications={allPublications}
                fulltextIndex={fulltextIndex}
                onTraceAllRefs={() => void traceAllReferencePdfs()}
                onImportAllRefs={onImportPublication ? importAllParsedReferences : undefined}
                onFetchSingleRef={r => void fetchSingleRefPdf(r)}
                onImportSingleRef={
                  onImportPublication
                    ? r => {
                        const base = parsedRefToPublication(r, publication.citekey);
                        onImportPublication({
                          ...base,
                          tags: Array.from(new Set([...base.tags, "traced-reference", `cited-by:${publication.citekey}`])),
                          relatedIDs: [publication.id],
                        });
                        onToast(`Added '${r.titleGuess.slice(0, 48)}' to your library & Knowledge Graph.`);
                      }
                    : undefined
                }
                onImportOpenAlexNode={
                  onImportPublication
                    ? node => {
                        onImportPublication({
                          id: crypto.randomUUID(),
                          title: node.title,
                          authors: node.authors,
                          year: node.year,
                          venue: node.venue,
                          doi: node.doi,
                          citekey: `${(node.authors.split(/[,;\s]/)[0] || "ref").toLowerCase()}${node.year ?? ""}`,
                          abstractText: "",
                          tags: ["citation-lineage", `cited-by:${publication.citekey}`],
                          relatedIDs: [publication.id],
                          isFavorite: false,
                          inReadingQueue: true,
                          integrityStatus: "unchecked",
                          integrityNote: "Imported from Citation Knowledge Graph.",
                          evidence: { researchQuestion: "", method: "", datasetOrCohort: "", keyResult: "", limitations: "" },
                          notes: node.openAccessPDF ? `Open Access PDF: ${node.openAccessPDF}` : "",
                          createdAt: new Date().toISOString(),
                        });
                        onToast(`Imported '${node.title.slice(0, 48)}' into your library.`);
                      }
                    : undefined
                }
                onOpenPublicationPDF={
                  onSelectPublication
                    ? pubId => {
                        setGraphModalOpen(false);
                        onSelectPublication(pubId);
                      }
                    : undefined
                }
                onJumpToPdfPage={p => goToPage(p)}
                onClose={() => setGraphModalOpen(false)}
                onToast={onToast}
              />
            </Suspense>
          </div>
        </div>
      )}

      {/* Adobe Acrobat Pro-Style Organize Pages Modal (remaps annotations & bookmarks cleanly!) */}
      {organizeOpen && pdfDoc && pdfBlob && (
        <Suspense fallback={null}>
        <PDFOrganizeModal
          doc={pdfDoc}
          pdfBlob={pdfBlob}
          baseFilename={publication.localPDFName || `${publication.citekey || "paper"}.pdf`}
          detectedHeadings={detectedHeadings}
          onReplaceActivePDF={handleOrganizeReplace}
          onClose={() => setOrganizeOpen(false)}
          onToast={onToast}
        />
        </Suspense>
      )}

      {/* Unified PDF Document Tools Modal (Watermark, Bates, Crop, Double-Blind Sanitizer, Forms, Export) */}
      {docToolsTab && pdfDoc && pdfBlob && (
        <Suspense fallback={null}>
        <PDFDocumentToolsModal
          doc={pdfDoc}
          pdfBlob={pdfBlob}
          baseFilename={publication.localPDFName || `${publication.citekey || "paper"}.pdf`}
          extractedPages={extractedPages}
          initialTab={docToolsTab}
          onReplaceActivePDF={onAttachPDF}
          onQueueBulkRedactions={newRedactions => {
            commitAnnotations(prev => [...prev, ...newRedactions]);
            setMarkupBarOpen(true);
            if (newRedactions[0]) goToPage(newRedactions[0].page);
            onToast(
              `Queued ${newRedactions.length} redaction box(es) across PDF. Click "Apply Redactions" in the toolbar to flatten irreversibly at 200 DPI.`
            );
          }}
          onClose={() => setDocToolsTab(null)}
          onToast={onToast}
        />
        </Suspense>
      )}

      {/* Keyboard Shortcuts Reference Modal (?) */}
      {shortcutsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setShortcutsOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="PDF Studio Keyboard Shortcuts"
        >
          <div
            className="w-full max-w-lg rounded border border-[var(--border-strong)] bg-[var(--bg)] p-4 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-[var(--border)] pb-2">
              <h3 className="font-serif text-sm font-semibold text-[var(--ink)]">PDF Studio Keyboard Shortcuts</h3>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border)] text-[var(--muted)] hover:text-[var(--ink)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 font-mono text-[11px]">
              {[
                ["⌘F", "Find in PDF"],
                ["⌘G / ⌘⇧G", "Next / Prev Match"],
                ["V / H", "Select / Hand Pan"],
                ["P / L / A", "Ink / Line / Arrow"],
                ["B / O", "Box / Ellipse"],
                ["N / T / S", "Note / Text / Stamp"],
                ["X / M / E", "Redact / Ruler / Eraser"],
                ["R / ⇧R", "Rotate CW / CCW"],
                ["+ / - / ⌘0", "Zoom In / Out / 100%"],
                ["⌘[ / ⌘]", "Jump Back / Forward"],
                ["⌘Z / ⌘⇧Z", "Undo / Redo Markup"],
                ["Right-Click", "Page / Mark Menu"],
              ].map(([k, desc]) => (
                <div key={k} className="flex items-center justify-between gap-2 border-b border-[var(--border)]/50 py-1">
                  <kbd className="rounded border border-[var(--border)] bg-[var(--surface-alt)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ink)]">{k}</kbd>
                  <span className="text-[var(--muted)]">{desc}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Fill & Sign Electronic Signature Modal */}
      {signatureModalOpen && (
        <Suspense fallback={null}>
        <PDFSignatureModal
          defaultSignerName={researcherName}
          onSelectSignature={sig => {
            setActiveSignature(sig);
            setMarkupBarOpen(true);
            setTool("sign");
            onToast(`Signature "${sig.name}" ready — click any page to place it.`);
          }}
          onClose={() => setSignatureModalOpen(false)}
        />
        </Suspense>
      )}

      {/* Manuscript v1 vs v2 Visual Pixel Overlay & Semantic Word Diff Studio */}
      {diffModalOpen && pdfDoc && (
        <Suspense fallback={null}>
        <PDFDiffModal
          baseDoc={pdfDoc}
          baseName={publication.localPDFName || `${publication.citekey || "manuscript"}.pdf`}
          baseExtractedPages={extractedPages}
          onClose={() => setDiffModalOpen(false)}
          onToast={onToast}
        />
        </Suspense>
      )}

      {/* 300-DPI Publication Figure Snip Preview Modal */}
      {snippedFigure && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          onClick={() => setSnippedFigure(null)}
          role="dialog"
          aria-modal="true"
          aria-label="300 DPI Figure Snip"
        >
          <div
            className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded border border-[var(--border-strong)] bg-[var(--bg)] shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2.5">
              <div>
                <h3 className="font-serif text-sm font-semibold text-[var(--ink)]">
                  300-DPI Figure Snip · p.{snippedFigure.page}
                </h3>
                <p className="font-mono text-[10.5px] text-[var(--muted)]">
                  {snippedFigure.widthPx} × {snippedFigure.heightPx} px · {publication.citekey}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {onTalkToContext && (
                  <button
                    type="button"
                    onClick={() => {
                      onTalkToContext({
                        id: `figure-p${snippedFigure.page}-${Date.now()}`,
                        kind: "image",
                        label: "Captured figure",
                        page: snippedFigure.page,
                        imageDataUrl: snippedFigure.dataUrl,
                      });
                      setSnippedFigure(null);
                      setDrawerTab(aiChatNode ? "ai" : "paper");
                      setDrawerOpen(true);
                      onToast(`Attached p. ${snippedFigure.page} figure to Scientific AI.`);
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded border border-[var(--accent)] bg-[var(--accent-subtle)] px-2.5 font-mono text-[10.5px] font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>Ask AI</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await fetch(snippedFigure.dataUrl);
                      const blob = await res.blob();
                      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
                        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
                        onToast("Copied 300-DPI figure PNG to clipboard.");
                        return;
                      }
                    } catch {
                      // fallback
                    }
                    onToast("Clipboard image copy blocked by browser — use Download PNG.");
                  }}
                  className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-[10.5px] text-[var(--ink)] hover:border-[var(--accent)]"
                >
                  <Copy className="h-3 w-3" />
                  <span>Copy PNG</span>
                </button>
                <a
                  href={snippedFigure.dataUrl}
                  download={`${publication.citekey || "figure"}-p${snippedFigure.page}-300dpi.png`}
                  className="inline-flex h-7 items-center gap-1 rounded bg-[var(--accent)] px-2.5 font-mono text-[10.5px] font-medium text-white hover:bg-[var(--accent-hover)]"
                >
                  <Download className="h-3 w-3" />
                  <span>Download PNG</span>
                </a>
                <button
                  type="button"
                  onClick={() => setSnippedFigure(null)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--muted)] hover:text-[var(--ink)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex flex-1 items-center justify-center overflow-auto bg-[var(--surface-alt)] p-4">
              <img
                src={snippedFigure.dataUrl}
                alt={`Figure snip from page ${snippedFigure.page}`}
                className="max-h-[65vh] border border-[var(--border)] bg-white object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* Scientific Table Extractor Preview Modal (CSV / Markdown / LaTeX booktabs) */}
      {extractedTableModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          onClick={() => setExtractedTableModal(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Extracted PDF Table"
        >
          <div
            className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded border border-[var(--border-strong)] bg-[var(--bg)] shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2.5">
              <div>
                <h3 className="font-serif text-sm font-semibold text-[var(--ink)]">
                  Extracted Table · p.{extractedTableModal.page}
                </h3>
                <p className="font-mono text-[10.5px] text-[var(--muted)]">
                  {extractedTableModal.table.rows.length} rows × {extractedTableModal.table.rows[0]?.length ?? 0} columns
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10.5px]">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(extractedTableModal.table.csv).catch(() => {});
                    onToast("Copied table as CSV.");
                  }}
                  className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 text-[var(--ink)] hover:border-[var(--accent)]"
                >
                  <Check className="h-3 w-3" />
                  <span>Copy CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(extractedTableModal.table.markdown).catch(() => {});
                    onToast("Copied table as Markdown.");
                  }}
                  className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 text-[var(--ink)] hover:border-[var(--accent)]"
                >
                  <span>Copy Markdown</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(extractedTableModal.table.latex).catch(() => {});
                    onToast("Copied table as LaTeX booktabs.");
                  }}
                  className="inline-flex h-7 items-center gap-1 rounded bg-[var(--accent)] px-2.5 font-medium text-white hover:bg-[var(--accent-hover)]"
                >
                  <span>Copy LaTeX</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExtractedTableModal(null)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--muted)] hover:text-[var(--ink)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-auto p-4">
              <table className="w-full text-left font-mono text-[11px]">
                <tbody>
                  {extractedTableModal.table.rows.map((row, rIdx) => (
                    <tr key={rIdx} className={rIdx === 0 ? "bg-[var(--surface-alt)] font-semibold" : ""}>
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="border border-[var(--border)] px-2 py-1 text-[var(--ink)]">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Document Properties Modal */}
      {propsModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setPropsModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Document Properties"
        >
          <div
            className="w-full max-w-md rounded border border-[var(--border-strong)] bg-[var(--bg)] p-5 shadow-xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-2.5">
              <h3 className="font-serif text-sm font-semibold text-[var(--ink)]">Document Properties</h3>
              <button
                type="button"
                onClick={() => setPropsModalOpen(false)}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <dl className="mt-3 divide-y divide-[var(--border)] text-xs">
              {(
                [
                  ["File name", docProps?.fileName ?? publication.localPDFName ?? "—"],
                  ["File size", docProps ? formatByteSize(docProps.fileSizeBytes) : "—"],
                  ["Pages", String(docProps?.pageCount ?? numPages)],
                  ["Page size", docProps?.pageSizeLabel ?? "—"],
                  ["PDF version", docProps?.pdfVersion ?? "—"],
                  ["Title", docProps?.title ?? publication.title],
                  ["Author", docProps?.author ?? publication.authors],
                  ["Subject", docProps?.subject ?? "—"],
                  ["Creator", docProps?.creator ?? "—"],
                  ["Producer", docProps?.producer ?? "—"],
                  ["Created", docProps?.creationDate ?? "—"],
                ] as Array<[string, string]>
              ).map(([k, v]) => (
                <div key={k} className="grid grid-cols-[110px_1fr] gap-2 py-1.5">
                  <dt className="font-mono text-[11px] font-medium text-[var(--muted)]">{k}</dt>
                  <dd className="break-words text-[var(--ink)]">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}

function MenuRow({
  icon,
  label,
  active,
  shortcut,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  active?: boolean;
  shortcut?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-[11.5px] transition-colors ${
        active
          ? "bg-[var(--accent-subtle)] font-semibold text-[var(--accent)]"
          : "text-[var(--ink)] hover:bg-[var(--surface-alt)]"
      }`}
    >
      <span className="flex items-center gap-2">
        <span className={active ? "text-[var(--accent)]" : "text-[var(--muted)]"}>{icon}</span>
        <span>{label}</span>
      </span>
      {shortcut && <span className="font-mono text-[10px] text-[var(--muted)]">{shortcut}</span>}
    </button>
  );
}
