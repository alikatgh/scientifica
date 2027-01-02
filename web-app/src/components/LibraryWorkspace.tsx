// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  Check,
  CheckCircle2,
  Code2,
  Columns3,
  Copy,
  Download,
  ExternalLink,
  FileText,
  FolderPlus,
  Globe,
  Loader2,
  Pencil,
  Search,
  SlidersHorizontal,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
  AlertTriangle,
} from "lucide-react";
import type {
  CitationStyle,
  FulltextIndexedPaper,
  PDFHighlight,
  Publication,
  SavedSmartSearch,
  UserCollection,
} from "../engines/types";
import { exportBibTeX } from "../engines/scientificMath";
import {
  CITATION_STYLES,
  detectDuplicateGroups,
  exportCSLJSON,
  exportEvidenceCSV,
  exportEvidenceLaTeX,
  exportEvidenceMarkdown,
  exportHighlightsMarkdown,
  exportJournalClubBrief,
  exportRIS,
  exportSynthesisDigestMarkdown,
  formatCitation,
  formatCitationHTML,
  mergePublications,
  parseBibTeX,
  parseCSLJSON,
  parseRIS,
} from "../engines/parityEngines";
import {
  buildSourceProvenance,
  compileAnnotationsToMarkdownNote,
  searchPdfFulltextIndex,
} from "../engines/legacyParity";
import { downloadOpenAccessPDF, formatByteSize, type AIStagedContextItem } from "../services/network";
import { deletePdfFulltext, downloadTextFile, loadPDFBlob, savePDFBlob, savePdfFulltext } from "../services/storage";
import { normalizeMatchTitle } from "./pdf/pdfReferenceResolver";
import { PDFStudioReader } from "./PDFStudioReader";

const BYOKScientificAIPanel = lazy(() =>
  import("./ScholarlyParityPanels").then(m => ({ default: m.BYOKScientificAIPanel }))
);
const CitationLineagePanel = lazy(() =>
  import("./ScholarlyParityPanels").then(m => ({ default: m.CitationLineagePanel }))
);
const ArticleBrowserModal = lazy(() =>
  import("./ArticleBrowserModal").then(m => ({ default: m.ArticleBrowserModal }))
);

interface Props {
  publications: Publication[];
  collections: UserCollection[];
  highlights: PDFHighlight[];
  filter: "all" | "favorites" | "queue" | string;
  selectedID: string | null;
  isActive?: boolean;
  researcherName?: string;
  onSelect: (id: string | null) => void;
  onAddPub: (pub: Publication, select?: boolean) => void;
  onUpdatePub: (pub: Publication) => void;
  onDeletePub: (id: string) => void;
  onMergeDuplicates?: (merged: Publication, removedIDs: string[]) => void;
  onToggleCollectionMember: (collectionID: string, pubID: string) => void;
  onAddHighlight: (h: PDFHighlight) => void;
  onDeleteHighlight: (id: string) => void;
  openPdfNonce?: number;
  closePdfNonce?: number;
  readerStorageNonce?: number;
  jumpToPageRequest?: { pubID: string; page: number; nonce: number } | null;
  onJumpToPageConsumed?: () => void;
  fulltextIndex?: FulltextIndexedPaper[];
  onFulltextIndexed?: (entry: FulltextIndexedPaper) => void;
  savedSearches?: SavedSmartSearch[];
  onSaveSmartSearch?: (s: SavedSmartSearch) => void;
  onDeleteSmartSearch?: (id: string) => void;
  onReadingPdfChange?: (readingPdf: boolean) => void;
  onFindPapersForSelection?: (query: string) => void;
  externalSearchQuery?: string;
  onConsumeExternalSearchQuery?: () => void;
  externalAIContext?: AIStagedContextItem | null;
  onConsumeExternalAIContext?: () => void;
  onToast: (msg: string) => void;
}

type InspectorTab = "info" | "lineage" | "ai" | "cite";

export function LibraryWorkspace({
  publications,
  collections,
  highlights,
  filter,
  selectedID,
  isActive = true,
  researcherName = "Researcher",
  onSelect,
  onAddPub,
  onUpdatePub,
  onDeletePub,
  onMergeDuplicates,
  onToggleCollectionMember,
  onAddHighlight,
  onDeleteHighlight,
  openPdfNonce,
  closePdfNonce,
  readerStorageNonce,
  jumpToPageRequest,
  onJumpToPageConsumed,
  fulltextIndex = [],
  onFulltextIndexed,
  savedSearches = [],
  onSaveSmartSearch,
  onDeleteSmartSearch,
  onReadingPdfChange,
  onFindPapersForSelection,
  externalSearchQuery,
  onConsumeExternalSearchQuery,
  externalAIContext,
  onConsumeExternalAIContext,
  onToast,
}: Props) {
  const [search, setSearch] = useState("");
  // PDF-first default: open directly on the paper reading canvas
  const [mode, setMode] = useState<"list" | "matrix" | "pdf">("pdf");

  useEffect(() => {
    if (!externalSearchQuery) return;
    setSearch(externalSearchQuery);
    setMode("list");
    onConsumeExternalSearchQuery?.();
  }, [externalSearchQuery, onConsumeExternalSearchQuery]);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("info");
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
  const [pageTexts, setPageTexts] = useState<Array<{ page: number; text: string }>>([]);
  const [pendingAIContext, setPendingAIContext] = useState<AIStagedContextItem | null>(null);
  const [jumpToPage, setJumpToPage] = useState<number | null>(null);
  const [citeStyle, setCiteStyle] = useState<CitationStyle>("APA 7th");
  const [showBibTeX, setShowBibTeX] = useState(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [checkedIDs, setCheckedIDs] = useState<string[]>([]);
  const [buildingPacket, setBuildingPacket] = useState(false);
  const [showDuplicatesOnly, setShowDuplicatesOnly] = useState(false);
  const [facet, setFacet] = useState<"all" | "has-pdf" | "no-pdf" | "annotated" | "flagged">("all");
  const [sortCol, setSortCol] = useState<"added" | "title" | "authors" | "year" | "venue" | "pdf" | "highlights" | "status">("added");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [letterFilter, setLetterFilter] = useState<string>("");
  const [yearBucket, setYearBucket] = useState<"" | "2020s" | "2010s" | "2000s" | "pre2000">("");
  const [venueFilter, setVenueFilter] = useState<string>("");
  const [tagFilter, setTagFilter] = useState<string>("");
  const [compactRows, setCompactRows] = useState<boolean>(false);
  const [columnsMenuOpen, setColumnsMenuOpen] = useState<boolean>(false);
  const [visibleCols, setVisibleCols] = useState({
    citekey: false,
    authors: true,
    year: true,
    venue: true,
    pdf: true,
    tags: false,
    marks: false,
    status: true,
  });
  const [rowFetchingIds, setRowFetchingIds] = useState<Record<string, "checking" | "failed">>({});
  const [batchFetchingMissing, setBatchFetchingMissing] = useState(false);
  const [batchMissingProgress, setBatchMissingProgress] = useState({ checked: 0, total: 0, saved: 0 });
  const batchCancelRef = useRef(false);
  const [articleBrowserPub, setArticleBrowserPub] = useState<Publication | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const rowRefsMap = useRef<Map<string, HTMLTableRowElement>>(new Map());
  const [dupModalOpen, setDupModalOpen] = useState(false);
  const [dragImportOver, setDragImportOver] = useState(false);
  const [editingMeta, setEditingMeta] = useState(false);
  const [metaDraft, setMetaDraft] = useState<{
    title: string;
    authors: string;
    year: string;
    venue: string;
    citekey: string;
    doi: string;
    arxivID: string;
    abstractText: string;
  } | null>(null);
  const [newTagInput, setNewTagInput] = useState("");
  const [bulkTagInput, setBulkTagInput] = useState("");
  const justAttachedRef = useRef<{ id: string; blob: Blob } | null>(null);
  const publicationsRef = useRef(publications);
  publicationsRef.current = publications;

  // Lightweight background PDF.js full-text indexer for freshly downloaded cited PDFs (enables instant graph cross-linking!)
  const indexDownloadedPdfInBackground = async (pubID: string, file: File) => {
    try {
      const { extractPdfPagesFromBlob } = await import("./pdf/pdfBackgroundIndex");
      const pages = await extractPdfPagesFromBlob(file, 60);
      if (pages.length > 0) {
        await savePdfFulltext(pubID, pages).catch(() => {});
        onFulltextIndexed?.({
          pubID,
          updatedAt: new Date().toISOString(),
          pages,
        });
      }
    } catch {
      // Non-fatal background indexing error
    }
  };

  const handleLibraryFileDrop = async (files: FileList | null) => {
    setDragImportOver(false);
    if (!files || files.length === 0) return;
    let importedPapers = 0;
    let importedPdfs = 0;
    for (const file of Array.from(files)) {
      const lower = file.name.toLowerCase();
      if (lower.endsWith(".bib") || lower.endsWith(".ris") || lower.endsWith(".json")) {
        const text = await file.text();
        const parsed = lower.endsWith(".ris")
          ? parseRIS(text)
          : lower.endsWith(".json")
            ? parseCSLJSON(text)
            : parseBibTeX(text);
        for (const p of parsed) {
          onAddPub(p);
          importedPapers++;
        }
      } else if (lower.endsWith(".pdf") || file.type === "application/pdf") {
        const stem = file.name.replace(/\.pdf$/i, "");
        const newPub: Publication = {
          id: crypto.randomUUID(),
          title: stem.replace(/[_-]+/g, " ").trim() || "Dropped PDF",
          authors: "Local PDF",
          year: new Date().getFullYear(),
          venue: "Local PDF",
          citekey: stem.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 24) || `pdf${Date.now()}`,
          abstractText: "",
          tags: ["local-pdf"],
          isFavorite: false,
          inReadingQueue: true,
          integrityStatus: "unchecked",
          integrityNote: "Imported via local PDF drag-and-drop.",
          evidence: { researchQuestion: "", method: "", datasetOrCohort: "", keyResult: "", limitations: "" },
          notes: "",
          hasLocalPDF: true,
          localPDFName: file.name,
          createdAt: new Date().toISOString(),
        };
        try {
          await savePDFBlob(newPub.id, file);
        } catch (err) {
          onToast(`Could not save PDF locally: ${err instanceof Error ? err.message : String(err)}`);
          continue;
        }
        justAttachedRef.current = { id: newPub.id, blob: file };
        onAddPub(newPub);
        onSelect(newPub.id);
        importedPdfs++;
      }
    }
    if (importedPapers > 0 || importedPdfs > 0) {
      onToast(
        `Imported ${importedPapers} reference(s)${importedPdfs > 0 ? ` and ${importedPdfs} local PDF(s)` : ""}.`
      );
    } else {
      onToast("Drop .bib, .ris, .json (CSL-JSON), or .pdf files to import into your local library.");
    }
  };

  const activeCollection = useMemo(
    () => (filter.startsWith("col:") ? collections.find(c => c.id === filter.slice(4)) ?? null : null),
    [filter, collections]
  );

  const duplicateGroups = useMemo(() => detectDuplicateGroups(publications), [publications]);
  const duplicatePubIdSet = useMemo(
    () => new Set(duplicateGroups.flatMap(g => g.publications.map(p => p.id))),
    [duplicateGroups]
  );
  const highlightCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const h of highlights) {
      map.set(h.publicationID, (map.get(h.publicationID) ?? 0) + 1);
    }
    return map;
  }, [highlights]);
  const pdfAttachedCount = useMemo(() => publications.filter(p => p.hasLocalPDF).length, [publications]);
  const annotatedCount = useMemo(
    () => publications.filter(p => (highlightCounts.get(p.id) ?? 0) > 0).length,
    [publications, highlightCounts]
  );
  const flaggedCount = useMemo(
    () => publications.filter(p => p.integrityStatus === "retracted" || p.integrityStatus === "concern").length,
    [publications]
  );

  const fulltextHitByPub = useMemo(
    () => new Map(searchPdfFulltextIndex(fulltextIndex, search, 60).map(h => [h.pubID, h])),
    [fulltextIndex, search]
  );

  const toggleColumnSort = (col: typeof sortCol) => {
    if (sortCol === col) {
      setSortDir(d => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortCol(col);
      setSortDir(col === "title" || col === "authors" || col === "venue" ? "asc" : "desc");
    }
  };

  const fetchSingleMissingPdfForPub = async (pub: Publication, openBrowserOnFail = false): Promise<boolean> => {
    if (pub.hasLocalPDF) return true;
    setRowFetchingIds(prev => ({ ...prev, [pub.id]: "checking" }));
    try {
      const { file, sourceUrl } = await downloadOpenAccessPDF({
        title: pub.title,
        citekey: pub.citekey,
        doi: pub.doi,
        arxivID: pub.arxivID,
      });
      await savePDFBlob(pub.id, file);
      const updated: Publication = { ...pub, hasLocalPDF: true, localPDFName: file.name };
      onUpdatePub(updated);
      void indexDownloadedPdfInBackground(pub.id, file);
      setRowFetchingIds(prev => {
        const next = { ...prev };
        delete next[pub.id];
        return next;
      });
      let host = "OA mirror";
      try {
        host = new URL(sourceUrl).hostname;
      } catch {
        // ignore
      }
      onToast(`Downloaded PDF for "${pub.title.slice(0, 42)}" (${formatByteSize(file.size)}) from ${host}.`);
      return true;
    } catch {
      setRowFetchingIds(prev => ({ ...prev, [pub.id]: "failed" }));
      if (openBrowserOnFail) {
        setArticleBrowserPub(pub);
      }
      return false;
    }
  };

  const fetchAllMissingLibraryPdfs = async () => {
    if (batchFetchingMissing) return;
    const missing = publicationsRef.current.filter(p => !p.hasLocalPDF);
    if (missing.length === 0) {
      onToast("All articles in your library already have local PDFs!");
      return;
    }
    batchCancelRef.current = false;
    setBatchFetchingMissing(true);
    let checked = 0;
    let saved = 0;
    setBatchMissingProgress({ checked: 0, total: missing.length, saved: 0 });
    let cursor = 0;
    const worker = async () => {
      while (cursor < missing.length && !batchCancelRef.current) {
        const idx = cursor++;
        const pub = missing[idx]!;
        const ok = await fetchSingleMissingPdfForPub(pub, false);
        checked++;
        if (ok) saved++;
        setBatchMissingProgress({ checked, total: missing.length, saved });
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setBatchFetchingMissing(false);
    onToast(
      `Missing PDF scan finished: downloaded ${saved} of ${checked} checked article(s). Click "Browse" on any remaining locked paper to open the Built-in Article Browser.`
    );
  };

  const allLibraryVenues = useMemo(
    () =>
      Array.from(
        new Set(
          publications
            .map(p => p.venue.trim())
            .filter(v => v.length >= 2 && v.length <= 48)
        )
      ).sort((a, b) => a.localeCompare(b)),
    [publications]
  );

  const availableLetters = useMemo(() => {
    const s = new Set<string>();
    for (const p of publications) {
      const ch = p.title.trim().charAt(0).toUpperCase();
      if (/^[A-Z]$/.test(ch)) s.add(ch);
    }
    return s;
  }, [publications]);

  const hasActiveFilters = Boolean(
    search.trim() || facet !== "all" || letterFilter || yearBucket || venueFilter || tagFilter || showDuplicatesOnly
  );

  const clearAllFilters = () => {
    setSearch("");
    setFacet("all");
    setLetterFilter("");
    setYearBucket("");
    setVenueFilter("");
    setTagFilter("");
    setShowDuplicatesOnly(false);
  };

  const filtered = useMemo(
    () =>
      publications
        .filter(p => {
          if (filter === "favorites" && !p.isFavorite) return false;
          if (filter === "queue" && !p.inReadingQueue) return false;
          if (activeCollection && !activeCollection.publicationIDs.includes(p.id)) return false;
          if (showDuplicatesOnly && !duplicatePubIdSet.has(p.id)) return false;
          if (facet === "has-pdf" && !p.hasLocalPDF) return false;
          if (facet === "no-pdf" && p.hasLocalPDF) return false;
          if (facet === "annotated" && (highlightCounts.get(p.id) ?? 0) === 0) return false;
          if (facet === "flagged" && p.integrityStatus !== "retracted" && p.integrityStatus !== "concern") return false;
          if (letterFilter && p.title.trim().charAt(0).toUpperCase() !== letterFilter) return false;
          if (yearBucket) {
            const y = p.year ?? 0;
            if (yearBucket === "2020s" && y < 2020) return false;
            if (yearBucket === "2010s" && (y < 2010 || y > 2019)) return false;
            if (yearBucket === "2000s" && (y < 2000 || y > 2009)) return false;
            if (yearBucket === "pre2000" && (y <= 0 || y >= 2000)) return false;
          }
          if (venueFilter && p.venue.trim().toLowerCase() !== venueFilter.toLowerCase()) return false;
          if (tagFilter && !p.tags.some(t => t.toLowerCase() === tagFilter.toLowerCase())) return false;
          const q = search.trim().toLowerCase();
          if (!q) return true;
          return (
            p.title.toLowerCase().includes(q) ||
            p.authors.toLowerCase().includes(q) ||
            p.venue.toLowerCase().includes(q) ||
            p.citekey.toLowerCase().includes(q) ||
            (p.doi?.toLowerCase().includes(q) ?? false) ||
            (p.arxivID?.toLowerCase().includes(q) ?? false) ||
            p.tags.some(t => t.toLowerCase().includes(q)) ||
            fulltextHitByPub.has(p.id)
          );
        })
        .sort((a, b) => {
          const mul = sortDir === "asc" ? 1 : -1;
          switch (sortCol) {
            case "title":
              return mul * a.title.localeCompare(b.title);
            case "authors":
              return mul * a.authors.localeCompare(b.authors);
            case "year":
              return mul * ((a.year ?? -9999) - (b.year ?? -9999));
            case "venue":
              return mul * (a.venue || "zzz").localeCompare(b.venue || "zzz");
            case "pdf":
              return mul * (Number(Boolean(a.hasLocalPDF)) - Number(Boolean(b.hasLocalPDF)));
            case "highlights":
              return mul * ((highlightCounts.get(a.id) ?? 0) - (highlightCounts.get(b.id) ?? 0));
            case "status":
              return mul * a.integrityStatus.localeCompare(b.integrityStatus);
            case "added":
            default:
              return 0;
          }
        }),
    [
      publications,
      filter,
      activeCollection,
      showDuplicatesOnly,
      duplicatePubIdSet,
      facet,
      letterFilter,
      yearBucket,
      venueFilter,
      tagFilter,
      highlightCounts,
      search,
      fulltextHitByPub,
      sortCol,
      sortDir,
    ]
  );

  // Resolve selected publication from the active filtered view first so Favorites/Queue/Collection filters match the inspector!
  const selected = filtered.find(p => p.id === selectedID) ?? filtered[0] ?? null;
  const selectedHighlights = selected ? highlights.filter(h => h.publicationID === selected.id) : [];
  const allLibraryTags = useMemo(
    () => Array.from(new Set(publications.flatMap(p => p.tags))).sort((a, b) => a.localeCompare(b)),
    [publications]
  );

  useEffect(() => {
    setEditingMeta(false);
    setMetaDraft(null);
    setNewTagInput("");
  }, [selected?.id]);

  // Keep active keyboard-selected row scrolled into view
  useEffect(() => {
    if (mode !== "list" || !selected) return;
    rowRefsMap.current.get(selected.id)?.scrollIntoView({ block: "nearest" });
  }, [mode, selected?.id]);

  // Keyboard-First Scientific Library Triage (/, j/k, Home/End, Enter/o, f, s, q, x/Space, c/C/A, 1-4, m, e, Esc)
  useEffect(() => {
    if (!isActive || mode === "pdf" || dupModalOpen || articleBrowserPub) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (e.key === "Escape" && (tag === "INPUT" || tag === "SELECT")) {
        (el as HTMLElement).blur();
        return;
      }
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el?.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if (e.key === "m") {
        e.preventDefault();
        setMode(cur => (cur === "list" ? "matrix" : "list"));
        return;
      }
      if (e.key === "Escape" && hasActiveFilters) {
        e.preventDefault();
        clearAllFilters();
        return;
      }
      if (e.key === "1") { e.preventDefault(); setInspectorTab("info"); return; }
      if (e.key === "2") { e.preventDefault(); setInspectorTab("lineage"); return; }
      if (e.key === "3") { e.preventDefault(); setInspectorTab("ai"); return; }
      if (e.key === "4") { e.preventDefault(); setInspectorTab("cite"); return; }

      if (filtered.length === 0) return;
      const idx = selected ? filtered.findIndex(p => p.id === selected.id) : -1;
      if (e.key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        const next = filtered[Math.min(filtered.length - 1, Math.max(0, idx + 1))];
        if (next) onSelect(next.id);
      } else if (e.key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        const prev = filtered[Math.max(0, idx - 1)];
        if (prev) onSelect(prev.id);
      } else if (e.key === "Home") {
        e.preventDefault();
        if (filtered[0]) onSelect(filtered[0].id);
      } else if (e.key === "End" || e.key === "G") {
        e.preventDefault();
        const last = filtered[filtered.length - 1];
        if (last) onSelect(last.id);
      } else if ((e.key === "Enter" || e.key === "o") && selected) {
        e.preventDefault();
        setMode("pdf");
      } else if (e.key === "f" && selected) {
        e.preventDefault();
        if (selected.hasLocalPDF) {
          setMode("pdf");
        } else if (rowFetchingIds[selected.id] === "failed") {
          setArticleBrowserPub(selected);
        } else {
          void fetchSingleMissingPdfForPub(selected, true);
        }
      } else if (e.key === "s" && selected) {
        e.preventDefault();
        onUpdatePub({ ...selected, isFavorite: !selected.isFavorite });
        onToast(selected.isFavorite ? "Removed from Favorites." : "Starred in Favorites.");
      } else if (e.key === "q" && selected) {
        e.preventDefault();
        onUpdatePub({ ...selected, inReadingQueue: !selected.inReadingQueue });
        onToast(selected.inReadingQueue ? "Removed from Reading Queue." : "Added to Reading Queue.");
      } else if ((e.key === "x" || e.key === " ") && selected) {
        e.preventDefault();
        setCheckedIDs(prev =>
          prev.includes(selected.id) ? prev.filter(id => id !== selected.id) : [...prev, selected.id]
        );
      } else if (e.key === "c" && selected) {
        e.preventDefault();
        navigator.clipboard?.writeText(`\\cite{${selected.citekey}}`).catch(() => {});
        onToast(`Copied \\cite{${selected.citekey}}`);
      } else if (e.key === "C" && selected) {
        e.preventDefault();
        navigator.clipboard?.writeText(exportBibTeX([selected])).catch(() => {});
        onToast(`Copied BibTeX for ${selected.citekey}`);
      } else if (e.key === "A" && selected) {
        e.preventDefault();
        void copyRichCitation(selected, "APA 7th");
      } else if (e.key === "e" && selected) {
        e.preventDefault();
        setInspectorTab("info");
        setEditingMeta(true);
        setMetaDraft({
          title: selected.title,
          authors: selected.authors,
          year: selected.year ? String(selected.year) : "",
          venue: selected.venue,
          citekey: selected.citekey,
          doi: selected.doi ?? "",
          arxivID: selected.arxivID ?? "",
          abstractText: selected.abstractText,
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isActive, mode, dupModalOpen, articleBrowserPub, hasActiveFilters, filtered, selected, rowFetchingIds, onSelect, onUpdatePub, onToast]);

  useEffect(() => {
    if (openPdfNonce && openPdfNonce > 0) {
      setMode("pdf");
    }
  }, [openPdfNonce]);

  useEffect(() => {
    if (closePdfNonce && closePdfNonce > 0) {
      setMode("list");
    }
  }, [closePdfNonce]);

  useEffect(() => {
    if (!jumpToPageRequest) return;
    if (selected && jumpToPageRequest.pubID !== selected.id) return;
    setMode("pdf");
    setJumpToPage(null);
    const t = window.setTimeout(() => {
      setJumpToPage(jumpToPageRequest.page);
    }, 60);
    return () => window.clearTimeout(t);
  }, [jumpToPageRequest, selected?.id]);

  const onReadingPdfChangeRef = useRef(onReadingPdfChange);
  onReadingPdfChangeRef.current = onReadingPdfChange;

  useEffect(() => {
    onReadingPdfChangeRef.current?.(mode === "pdf");
  }, [mode]);

  useEffect(() => {
    let cancelled = false;
    // P2 FIX: Avoid flash of empty state right after attachLocalPDF sets hasLocalPDF: true
    if (selected && justAttachedRef.current?.id === selected.id) {
      setPdfBlob(justAttachedRef.current.blob);
      justAttachedRef.current = null;
      return;
    }
    setPdfBlob(null);
    setPageTexts([]);
    setJumpToPage(null);
    if (selected?.hasLocalPDF) {
      loadPDFBlob(selected.id).then(blob => {
        if (!cancelled) setPdfBlob(blob);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [selected?.id, selected?.hasLocalPDF]);

  const attachLocalPDF = async (pub: Publication, file: File) => {
    if (file.type && file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      onToast("Please choose a PDF file (.pdf).");
      return;
    }
    try {
      await savePDFBlob(pub.id, file);
    } catch (err) {
      onToast(`Could not store PDF locally: ${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
    // Purge stale full-text index entries from any prior PDF version before re-extraction
    deletePdfFulltext(pub.id).catch(() => {});
    justAttachedRef.current = { id: pub.id, blob: file };
    onUpdatePub({ ...pub, hasLocalPDF: true, localPDFName: file.name });
    setPdfBlob(file);
    setMode("pdf");
    onToast(`Stored '${file.name}' locally in IndexedDB (offline ready).`);
  };

  const copyText = (txt: string, label: string) => {
    navigator.clipboard?.writeText(txt).catch(() => {});
    onToast(`Copied ${label}`);
  };

  const copyRichCitation = async (pub: Publication, style: CitationStyle) => {
    const plain = formatCitation(pub, style);
    const html = formatCitationHTML(pub, style);
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/plain": new Blob([plain], { type: "text/plain" }),
            "text/html": new Blob([html], { type: "text/html" }),
          }),
        ]);
        onToast(`Copied formatted ${style} citation (HTML + Plain)`);
        return;
      }
    } catch {
      // fallback to plain text
    }
    copyText(plain, `${style} citation`);
  };

  useEffect(() => {
    if (!externalAIContext) return;
    setPendingAIContext(externalAIContext);
    setInspectorTab("ai");
    onConsumeExternalAIContext?.();
  }, [externalAIContext, onConsumeExternalAIContext]);

  const handleJumpToPage = (page: number) => {
    setMode("pdf");
    setJumpToPage(null);
    setTimeout(() => setJumpToPage(page), 0);
  };

  const aiChatNode = selected ? (
    <Suspense fallback={<div className="p-3 font-mono text-[11px] text-[var(--muted)]">Loading AI panel…</div>}>
      <BYOKScientificAIPanel
        publication={selected}
        allPublications={publications}
        pageTexts={pageTexts}
        incomingContext={pendingAIContext}
        onConsumeIncomingContext={() => setPendingAIContext(null)}
        onFindPapersForQuery={onFindPapersForSelection}
        onJumpToPage={handleJumpToPage}
        onToast={onToast}
      />
    </Suspense>
  ) : null;

  const emptyMessage = search.trim()
    ? `No publications match "${search.trim()}".`
    : activeCollection
      ? `Collection "${activeCollection.name}" has no papers yet. Assign any paper from the Inspector.`
      : filter === "favorites"
        ? "No favorite publications yet. Star any paper in the inspector to pin it here."
        : filter === "queue"
          ? "Your reading queue is empty. Bookmark papers to queue them for later reading."
          : "No publications in your local library yet. Click Add DOI to resolve a paper.";

  const inspectorBody = selected ? (
    <div className="flex h-full flex-col bg-[var(--panel-bg)]">
      {/* Crisp Underline Inspector Tabs (Zotero 7 / Adobe Acrobat Pro style — zero boxy pill chrome) */}
      <div className="flex h-9 shrink-0 items-stretch justify-between border-b border-[var(--border)] bg-[var(--surface)] px-3">
        <div className="flex items-stretch gap-4 text-[11.5px]">
          {(
            [
              ["info", "Info"],
              ["lineage", "Lineage"],
              ["ai", "AI Chat"],
              ["cite", "Cite"],
            ] as const
          ).map(([id, label]) => {
            const active = inspectorTab === id;
            return (
              <button
                key={id}
                onClick={() => setInspectorTab(id)}
                className={`relative inline-flex items-center border-b-2 font-medium transition-colors ${
                  active
                    ? "border-[var(--accent)] text-[var(--ink)]"
                    : "border-transparent text-[var(--muted)] hover:text-[var(--ink)]"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
        <button
          onClick={() => setMobileInspectorOpen(false)}
          className="my-auto inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)] lg:hidden"
          aria-label="Close inspector"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {inspectorTab === "info" && (
          <div className="divide-y divide-[var(--border)]">
            {/* Editorial Paper Hero Block (Zero Duplicate Buttons!) */}
            <div className="space-y-3 bg-[var(--surface)] p-4">
              {editingMeta && metaDraft ? (
                <div className="space-y-2 rounded border border-[var(--accent)]/40 bg-[var(--bg)] p-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10.5px] font-semibold uppercase text-[var(--accent)]">Edit Metadata</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => { setEditingMeta(false); setMetaDraft(null); }}
                        className="h-6 rounded border border-[var(--border)] px-2 text-[11px] text-[var(--muted)] hover:text-[var(--ink)]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const parsedYr = Number.parseInt(metaDraft.year.trim(), 10);
                          onUpdatePub({
                            ...selected,
                            title: metaDraft.title.trim() || selected.title,
                            authors: metaDraft.authors.trim() || selected.authors,
                            year: Number.isFinite(parsedYr) && parsedYr >= 1600 && parsedYr <= 2100 ? parsedYr : null,
                            venue: metaDraft.venue.trim(),
                            citekey: metaDraft.citekey.trim() || selected.citekey,
                            doi: metaDraft.doi.trim() || undefined,
                            arxivID: metaDraft.arxivID.trim() || undefined,
                            abstractText: metaDraft.abstractText.trim(),
                          });
                          setEditingMeta(false);
                          setMetaDraft(null);
                          onToast("Updated paper metadata.");
                        }}
                        className="inline-flex h-6 items-center gap-1 rounded bg-[var(--accent)] px-2 text-[11px] font-medium text-white hover:bg-[var(--accent-hover)]"
                      >
                        <Check className="h-3 w-3" />
                        <span>Save</span>
                      </button>
                    </div>
                  </div>
                  <input aria-label="Edit title" value={metaDraft.title} onChange={e => setMetaDraft({ ...metaDraft, title: e.target.value })} placeholder="Title" className="h-7 w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2 text-xs font-medium text-[var(--ink)]" />
                  <input aria-label="Edit authors" value={metaDraft.authors} onChange={e => setMetaDraft({ ...metaDraft, authors: e.target.value })} placeholder="Authors" className="h-7 w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2 text-xs text-[var(--ink)]" />
                  <div className="grid grid-cols-3 gap-1.5">
                    <input aria-label="Edit venue" value={metaDraft.venue} onChange={e => setMetaDraft({ ...metaDraft, venue: e.target.value })} placeholder="Venue" className="col-span-2 h-7 rounded border border-[var(--border)] bg-[var(--surface)] px-2 text-xs text-[var(--ink)]" />
                    <input aria-label="Edit year" value={metaDraft.year} onChange={e => setMetaDraft({ ...metaDraft, year: e.target.value.replace(/[^\d]/g, "").slice(0, 4) })} placeholder="Year" className="h-7 rounded border border-[var(--border)] bg-[var(--surface)] px-2 font-mono text-xs text-[var(--ink)]" />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input aria-label="Edit citekey" value={metaDraft.citekey} onChange={e => setMetaDraft({ ...metaDraft, citekey: e.target.value })} placeholder="Citekey" className="h-7 rounded border border-[var(--border)] bg-[var(--surface)] px-2 font-mono text-[11px] text-[var(--ink)]" />
                    <input aria-label="Edit DOI" value={metaDraft.doi} onChange={e => setMetaDraft({ ...metaDraft, doi: e.target.value })} placeholder="DOI (10....)" className="h-7 rounded border border-[var(--border)] bg-[var(--surface)] px-2 font-mono text-[11px] text-[var(--ink)]" />
                  </div>
                  <input aria-label="Edit arXiv ID" value={metaDraft.arxivID} onChange={e => setMetaDraft({ ...metaDraft, arxivID: e.target.value })} placeholder="arXiv ID (e.g. 1706.03762)" className="h-7 w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2 font-mono text-[11px] text-[var(--ink)]" />
                  <textarea aria-label="Edit abstract" rows={3} value={metaDraft.abstractText} onChange={e => setMetaDraft({ ...metaDraft, abstractText: e.target.value })} placeholder="Abstract" className="w-full rounded border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--ink)]" />
                </div>
              ) : (
                <>
                  {/* Clean Metadata Eyebrow + Quiet Icon Strip */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5 text-[11px]">
                      <span className="truncate font-medium text-[var(--ink-2)]">
                        {selected.venue || "Preprint / Article"}
                      </span>
                      <span className="text-[var(--border-strong)]">·</span>
                      <span className="shrink-0 font-mono tabular-nums text-[var(--muted)]">{selected.year ?? "n.d."}</span>
                      <StatusPill status={selected.integrityStatus} />
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        title="Edit metadata"
                        aria-label="Edit paper metadata"
                        onClick={() => {
                          setMetaDraft({
                            title: selected.title,
                            authors: selected.authors,
                            year: selected.year ? String(selected.year) : "",
                            venue: selected.venue,
                            citekey: selected.citekey,
                            doi: selected.doi ?? "",
                            arxivID: selected.arxivID ?? "",
                            abstractText: selected.abstractText,
                          });
                          setEditingMeta(true);
                        }}
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => onUpdatePub({ ...selected, isFavorite: !selected.isFavorite })}
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
                        title={selected.isFavorite ? "Remove from Favorites" : "Add to Favorites"}
                        aria-label="Toggle Favorite"
                      >
                        <Star className={`h-3.5 w-3.5 ${selected.isFavorite ? "fill-amber-400 text-amber-500" : ""}`} />
                      </button>
                      <button
                        onClick={() => onUpdatePub({ ...selected, inReadingQueue: !selected.inReadingQueue })}
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
                        title={selected.inReadingQueue ? "Remove from Reading Queue" : "Add to Reading Queue"}
                        aria-label="Toggle Reading Queue"
                      >
                        <Bookmark className={`h-3.5 w-3.5 ${selected.inReadingQueue ? "fill-[var(--accent)] text-[var(--accent)]" : ""}`} />
                      </button>
                      <button
                        onClick={() => onDeletePub(selected.id)}
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--danger-subtle)] hover:text-[var(--danger)]"
                        title="Delete Paper"
                        aria-label="Delete Paper"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Editorial Title + Authors */}
                  <div>
                    <h2 className="font-serif text-[16px] font-semibold leading-[1.3] tracking-[-0.01em] text-[var(--ink)]">
                      {selected.title}
                    </h2>
                    <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--muted)]">{selected.authors}</p>
                  </div>

                  {/* Calm 2-Button Primary Action Row (Full citation formats live in Cite tab!) */}
                  <div className="flex items-center gap-2 pt-0.5">
                    {mode !== "pdf" && (
                      <button
                        type="button"
                        onClick={() => setMode("pdf")}
                        className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded bg-[var(--accent)] px-3 text-xs font-semibold text-white transition-colors hover:bg-[var(--accent-hover)]"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        <span>{selected.hasLocalPDF ? "Read PDF" : "Open Studio"}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => copyText(`\\cite{${selected.citekey}}`, `\\cite{${selected.citekey}}`)}
                      title={`Copy \\cite{${selected.citekey}} (more formats in Cite tab)`}
                      className="inline-flex h-8 items-center justify-center gap-1.5 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-[11px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      <Copy className="h-3 w-3 text-[var(--muted)]" />
                      <span>\cite</span>
                    </button>
                    <label
                      title={selected.hasLocalPDF ? "Replace attached PDF" : "Attach local PDF"}
                      className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--ink-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <input
                        type="file"
                        accept="application/pdf"
                        className="hidden"
                        onChange={e => {
                          const f = e.target.files?.[0];
                          if (f) attachLocalPDF(selected, f);
                        }}
                      />
                    </label>
                  </div>
                </>
              )}
            </div>

            {/* Abstract Section (Open by default when present) */}
            {selected.abstractText && (
              <details open className="group px-4 py-3">
                <summary className="flex cursor-pointer list-none items-center justify-between text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--muted)] hover:text-[var(--ink)]">
                  <span>Abstract</span>
                  <span className="font-mono text-[10px] opacity-60 group-open:hidden">+</span>
                  <span className="hidden font-mono text-[10px] opacity-60 group-open:inline">−</span>
                </summary>
                <p className="mt-2 text-[12px] leading-[1.6] text-[var(--ink-2)]">{selected.abstractText}</p>
              </details>
            )}

            {/* Tags & Collections (Clean Inline Chips) */}
            <details open className="group px-4 py-3">
              <summary className="flex cursor-pointer list-none items-center justify-between text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--muted)] hover:text-[var(--ink)]">
                <span className="inline-flex items-center gap-1.5">
                  <Tag className="h-3 w-3" />
                  <span>Tags {selected.tags.length > 0 ? `(${selected.tags.length})` : ""}</span>
                </span>
                <span className="font-mono text-[10px] opacity-60 group-open:hidden">+</span>
                <span className="hidden font-mono text-[10px] opacity-60 group-open:inline">−</span>
              </summary>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {selected.tags.map(tag => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--ink-2)]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSearch(tag);
                        setMode("list");
                      }}
                      title={`Filter library by #${tag}`}
                      className="hover:text-[var(--accent)]"
                    >
                      #{tag}
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove tag ${tag}`}
                      onClick={() =>
                        onUpdatePub({
                          ...selected,
                          tags: selected.tags.filter(t => t !== tag),
                        })
                      }
                      className="text-[var(--muted)] hover:text-[var(--danger)]"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
                <form
                  onSubmit={e => {
                    e.preventDefault();
                    const clean = newTagInput.trim().replace(/^#+/, "");
                    if (!clean) return;
                    if (!selected.tags.some(t => t.toLowerCase() === clean.toLowerCase())) {
                      onUpdatePub({ ...selected, tags: [...selected.tags, clean] });
                    }
                    setNewTagInput("");
                  }}
                  className="inline-flex items-center"
                >
                  <input
                    list="scientifica-tag-suggestions"
                    value={newTagInput}
                    onChange={e => setNewTagInput(e.target.value)}
                    placeholder="+ tag"
                    aria-label="Add tag to paper"
                    className="h-6 w-16 rounded-full border border-transparent bg-transparent px-2 font-mono text-[10.5px] text-[var(--muted)] outline-none transition-all hover:border-[var(--border)] focus:w-28 focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:text-[var(--ink)]"
                  />
                  <datalist id="scientifica-tag-suggestions">
                    {allLibraryTags.map(t => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                </form>
              </div>
              {collections.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-[var(--border)]/60 pt-2.5">
                  {collections.map(c => {
                    const member = c.publicationIDs.includes(selected.id);
                    return (
                      <button
                        key={c.id}
                        onClick={() => onToggleCollectionMember(c.id, selected.id)}
                        className={`h-6 rounded border px-2 text-[10.5px] font-medium transition-colors ${
                          member
                            ? "border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent)]"
                            : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]"
                        }`}
                      >
                        {member ? "✓ " : "+ "}
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </details>

            {/* Collapsible Evidence Matrix (Clean — never jams bottom edge!) */}
            {(() => {
              const filled = Object.values(selected.evidence).filter(v => v.trim().length > 0).length;
              return (
                <details open={filled > 0 && !selected.abstractText} className="group px-4 py-3">
                  <summary className="flex cursor-pointer list-none items-center justify-between text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--muted)] hover:text-[var(--ink)]">
                    <span>Evidence Matrix ({filled}/5)</span>
                    <span className="font-mono text-[10px] opacity-60 group-open:hidden">+</span>
                    <span className="hidden font-mono text-[10px] opacity-60 group-open:inline">−</span>
                  </summary>
                  <div className="mt-2.5 space-y-2.5">
                    {(
                      [
                        ["researchQuestion", "Research question"],
                        ["method", "Method"],
                        ["datasetOrCohort", "Dataset or cohort"],
                        ["keyResult", "Key result"],
                        ["limitations", "Limitations"],
                      ] as const
                    ).map(([field, label]) => (
                      <div key={field}>
                        <label className="text-[10.5px] font-medium text-[var(--muted)]">{label}</label>
                        <textarea
                          rows={2}
                          value={selected.evidence[field]}
                          onChange={e =>
                            onUpdatePub({
                              ...selected,
                              evidence: { ...selected.evidence, [field]: e.target.value },
                            })
                          }
                          className="mt-1 block w-full resize-y rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-xs leading-relaxed text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                        />
                      </div>
                    ))}
                  </div>
                </details>
              );
            })()}

            {/* Collapsible Notes & Related Papers */}
            <details className="group px-4 py-3">
              <summary className="flex cursor-pointer list-none items-center justify-between text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--muted)] hover:text-[var(--ink)]">
                <span>
                  Notes &amp; Links
                  {(selected.relatedIDs?.length ?? 0) > 0 ? ` (${selected.relatedIDs!.length})` : ""}
                </span>
                <span className="font-mono text-[10px] opacity-60 group-open:hidden">+</span>
                <span className="hidden font-mono text-[10px] opacity-60 group-open:inline">−</span>
              </summary>
              <div className="mt-2.5 space-y-3">
                <textarea
                  value={selected.notes}
                  onChange={e => onUpdatePub({ ...selected, notes: e.target.value })}
                  rows={3}
                  placeholder="Markdown observations, critiques, replication checks…"
                  className="w-full rounded border border-[var(--border)] bg-[var(--surface)] p-2 text-xs leading-relaxed text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
                {publications.length > 1 && (
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[var(--muted)]">Related Papers</span>
                      <select
                        aria-label="Link related paper"
                        value=""
                        onChange={e => {
                          const targetID = e.target.value;
                          if (!targetID) return;
                          const other = publications.find(p => p.id === targetID);
                          if (!other) return;
                          onUpdatePub({ ...selected, relatedIDs: Array.from(new Set([...(selected.relatedIDs ?? []), targetID])) });
                          onUpdatePub({ ...other, relatedIDs: Array.from(new Set([...(other.relatedIDs ?? []), selected.id])) });
                          onToast(`Linked related paper: ${other.citekey}`);
                        }}
                        className="h-6 max-w-[155px] rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 font-mono text-[10px] text-[var(--ink)]"
                      >
                        <option value="">+ Link paper…</option>
                        {publications
                          .filter(p => p.id !== selected.id && !(selected.relatedIDs ?? []).includes(p.id))
                          .slice(0, 30)
                          .map(p => (
                            <option key={p.id} value={p.id}>
                              {p.citekey} — {p.title.slice(0, 28)}
                            </option>
                          ))}
                      </select>
                    </div>
                    {(selected.relatedIDs ?? []).length > 0 && (
                      <div className="mt-1.5 space-y-1">
                        {(selected.relatedIDs ?? [])
                          .map(rid => publications.find(p => p.id === rid))
                          .filter((p): p is Publication => Boolean(p))
                          .map(rel => (
                            <div
                              key={rel.id}
                              className="flex items-center justify-between gap-2 rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11px]"
                            >
                              <button type="button" onClick={() => onSelect(rel.id)} className="min-w-0 flex-1 truncate text-left font-medium text-[var(--accent)] hover:underline">
                                {rel.citekey} · {rel.title}
                              </button>
                              <button
                                type="button"
                                aria-label={`Unlink ${rel.citekey}`}
                                onClick={() => {
                                  onUpdatePub({ ...selected, relatedIDs: (selected.relatedIDs ?? []).filter(id => id !== rel.id) });
                                  onUpdatePub({ ...rel, relatedIDs: (rel.relatedIDs ?? []).filter(id => id !== selected.id) });
                                }}
                                className="text-[var(--muted)] hover:text-[var(--danger)]"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </details>

            {/* Identifiers, BibTeX & Provenance Table */}
            {(() => {
              const prov = buildSourceProvenance(selected);
              return (
                <details className="group px-4 py-3">
                  <summary className="flex cursor-pointer list-none items-center justify-between text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--muted)] hover:text-[var(--ink)]">
                    <span>Identifiers &amp; Export</span>
                    <span className="font-mono text-[10px] opacity-60 group-open:hidden">+</span>
                    <span className="hidden font-mono text-[10px] opacity-60 group-open:inline">−</span>
                  </summary>
                  <div className="mt-2.5 space-y-2 text-[11px]">
                    <dl className="grid grid-cols-[64px_1fr] gap-y-1.5 font-mono text-[10.5px]">
                      <dt className="text-[var(--muted)]">Citekey</dt>
                      <dd className="truncate text-[var(--ink)]">{selected.citekey}</dd>
                      {selected.doi && (
                        <>
                          <dt className="text-[var(--muted)]">DOI</dt>
                          <dd className="truncate">
                            <a href={`https://doi.org/${selected.doi}`} target="_blank" rel="noreferrer" className="text-[var(--accent)] hover:underline">
                              {selected.doi}
                            </a>
                          </dd>
                        </>
                      )}
                      {selected.arxivID && (
                        <>
                          <dt className="text-[var(--muted)]">arXiv</dt>
                          <dd className="truncate text-[var(--ink)]">{selected.arxivID}</dd>
                        </>
                      )}
                      <dt className="text-[var(--muted)]">Origin</dt>
                      <dd className="truncate text-[var(--ink-2)]">{prov.origin}</dd>
                    </dl>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => copyText(exportBibTeX([selected]), "BibTeX")}
                        className="inline-flex h-6 items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface)] px-2 font-mono text-[10px] text-[var(--ink)] hover:border-[var(--accent)]"
                      >
                        <Code2 className="h-3 w-3" />
                        <span>Copy BibTeX</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => copyText(`[@${selected.citekey}]`, "Quarto citation")}
                        className="inline-flex h-6 items-center rounded border border-[var(--border)] bg-[var(--surface)] px-2 font-mono text-[10px] text-[var(--ink)] hover:border-[var(--accent)]"
                      >
                        [@key]
                      </button>
                      <button
                        type="button"
                        onClick={() => copyText(`@${selected.citekey}`, "Typst citation")}
                        className="inline-flex h-6 items-center rounded border border-[var(--border)] bg-[var(--surface)] px-2 font-mono text-[10px] text-[var(--ink)] hover:border-[var(--accent)]"
                      >
                        @typst
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          downloadTextFile(`${selected.citekey}-journal-club.md`, exportJournalClubBrief(selected), "text/markdown");
                          onToast("Exported Journal Club Brief (.md).");
                        }}
                        className="inline-flex h-6 items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface)] px-2 font-mono text-[10px] text-[var(--ink)] hover:border-[var(--accent)]"
                      >
                        <Download className="h-3 w-3" />
                        <span>Brief .md</span>
                      </button>
                      {prov.links.map(l => (
                        <a
                          key={l.url}
                          href={l.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-6 items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface)] px-2 font-mono text-[10px] text-[var(--accent)] no-underline hover:border-[var(--accent)]"
                        >
                          <span>{l.label}</span>
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      ))}
                    </div>
                  </div>
                </details>
              );
            })()}
          </div>
        )}

        {inspectorTab === "lineage" && (
          <div className="p-3">
            <Suspense fallback={<div className="p-3 font-mono text-[11px] text-[var(--muted)]">Loading lineage…</div>}>
              <CitationLineagePanel
                publication={selected}
                onAddPublication={pub => onAddPub(pub, false)}
                onUpdatePublication={onUpdatePub}
                onToast={onToast}
              />
            </Suspense>
          </div>
        )}

        {inspectorTab === "ai" && (
          <div className="h-full p-3">
            {aiChatNode}
          </div>
        )}

        {inspectorTab === "cite" && (
          <div className="space-y-4 p-4">
            <div>
              <h3 className="text-xs font-semibold text-[var(--ink)]">Quick Cite (8 Scholarly Styles)</h3>
              <p className="mt-1 text-[11.5px] text-[var(--muted)]">
                Tip: press <kbd className="rounded border border-[var(--border)] bg-[var(--bg)] px-1 font-mono text-[10px]">⌘⌥C</kbd> anywhere to copy the selected paper.
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {CITATION_STYLES.map(st => (
                  <button
                    key={st}
                    onClick={() => setCiteStyle(st)}
                    className={`h-7 rounded-md border px-2 text-[11px] font-medium transition-colors ${
                      citeStyle === st
                        ? "border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent)]"
                        : "border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]"
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3 text-xs leading-relaxed text-[var(--ink)]">
              {citeStyle === "BibTeX" ? (
                <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-[11px]">
                  {formatCitation(selected, citeStyle)}
                </pre>
              ) : (
                <div dangerouslySetInnerHTML={{ __html: formatCitationHTML(selected, citeStyle) }} />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="inline-flex items-center gap-1.5">
                <button
                  onClick={() => copyRichCitation(selected, citeStyle)}
                  className="inline-flex h-7 items-center gap-1.5 rounded-md bg-[var(--accent)] px-2.5 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
                >
                  <Copy className="h-3 w-3" />
                  <span>Copy</span>
                </button>
                <button
                  onClick={() => copyText(formatCitation(selected, citeStyle), `${citeStyle} plain text`)}
                  className="inline-flex h-7 items-center rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
                >
                  Plain
                </button>
              </div>
              <div
                role="group"
                aria-label="Copy markup citekey"
                className="inline-flex h-7 items-stretch divide-x divide-[var(--border)] overflow-hidden rounded-md border border-[var(--border)] bg-[var(--bg)] font-mono text-[10.5px]"
              >
                <button
                  onClick={() => copyText(`[@${selected.citekey}]`, "Quarto / Pandoc citation")}
                  title={`Copy [@${selected.citekey}] for Quarto / Pandoc`}
                  className="inline-flex items-center px-2 text-[var(--ink-2)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
                >
                  [@key]
                </button>
                <button
                  onClick={() => copyText(`@${selected.citekey}`, "Typst citation")}
                  title={`Copy @${selected.citekey} for Typst`}
                  className="inline-flex items-center px-2 text-[var(--ink-2)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
                >
                  @key
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  ) : null;

  return (
    <div className="relative flex h-full min-h-0 flex-1 overflow-hidden">
      {/* Main Center Pane */}
      <div className={`flex min-w-0 flex-1 flex-col ${mode !== "pdf" ? "lg:border-r lg:border-[var(--border)]" : ""}`}>
        {/* Library List / Matrix Toolbar (hidden in PDF mode so the PDF gets full height) */}
        {mode !== "pdf" && (
        <div className="flex min-h-10 flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
              <input
                ref={searchInputRef}
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Filter library, DOI, tags & PDFs…  /"
                className="h-7 w-56 rounded-md border border-[var(--border)] bg-[var(--bg)] pl-8 pr-7 text-xs text-[var(--ink)] outline-none transition-colors focus:border-[var(--accent)] sm:w-68"
              />
              {search && (
                <button
                  onClick={() => setSearch("")}
                  className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-[var(--muted)] hover:text-[var(--ink)]"
                  aria-label="Clear filter"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="flex h-7 items-center rounded-md border border-[var(--border)] bg-[var(--surface-alt)] p-0.5 text-[11.5px]">
              {(["list", "matrix", "pdf"] as const).map(m => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  className={`h-6 rounded-[4px] px-2.5 font-medium transition-colors ${
                    mode === m
                      ? "bg-[var(--surface)] text-[var(--ink)] shadow-2xs ring-1 ring-black/5 dark:ring-white/10"
                      : "text-[var(--muted)] hover:text-[var(--ink)]"
                  }`}
                >
                  {m === "matrix" ? "Evidence Matrix" : m === "pdf" ? "PDF Studio" : "List"}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {duplicateGroups.length > 0 && (
              <div className="inline-flex h-7 items-stretch divide-x divide-[var(--warn)]/30 overflow-hidden rounded-md border border-[var(--warn)]/40 bg-[var(--warn-subtle)]/60 font-mono text-[11px]">
                <button
                  type="button"
                  aria-pressed={showDuplicatesOnly}
                  onClick={() => setShowDuplicatesOnly(v => !v)}
                  className={`inline-flex items-center gap-1 px-2 font-medium transition-colors ${
                    showDuplicatesOnly
                      ? "bg-[var(--warn-subtle)] text-[var(--warn)]"
                      : "text-[var(--warn)] hover:bg-[var(--warn-subtle)]/80"
                  }`}
                >
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  <span>{duplicateGroups.length} dup{duplicateGroups.length === 1 ? "" : "s"}</span>
                </button>
                {onMergeDuplicates && (
                  <button
                    type="button"
                    onClick={() => setDupModalOpen(true)}
                    className="inline-flex items-center px-2 font-semibold text-[var(--warn)] transition-colors hover:bg-[var(--warn-subtle)]"
                  >
                    Resolve
                  </button>
                )}
              </div>
            )}
            <span className="hidden font-mono text-[11px] tabular-nums text-[var(--muted)] sm:inline">
              {filtered.length} {filtered.length === 1 ? "paper" : "papers"}
            </span>
            <span className="hidden h-3.5 w-px bg-[var(--border)] sm:block" aria-hidden="true" />
            <div
              role="group"
              aria-label="Export references"
              className="inline-flex h-7 items-stretch divide-x divide-[var(--border)] overflow-hidden rounded-md border border-[var(--border)] bg-[var(--bg)]"
            >
              <span className="inline-flex items-center px-1.5 text-[var(--muted)]" aria-hidden="true">
                <Download className="h-3 w-3" />
              </span>
              <button
                onClick={() => {
                  downloadTextFile("scientifica-references.bib", exportBibTeX(filtered));
                  onToast(`Exported ${filtered.length} BibTeX entries.`);
                }}
                title="Export filtered library as BibTeX"
                className="inline-flex items-center px-2 font-mono text-[11px] font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
              >
                .bib
              </button>
              <button
                onClick={() => {
                  downloadTextFile("scientifica-references.ris", exportRIS(filtered), "application/x-research-info-systems");
                  onToast(`Exported ${filtered.length} RIS entries.`);
                }}
                title="Export filtered library as EndNote / Zotero RIS"
                className="inline-flex items-center px-2 font-mono text-[11px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)]"
              >
                .ris
              </button>
              <button
                onClick={() => {
                  downloadTextFile("scientifica-references.csl.json", exportCSLJSON(filtered), "application/json");
                  onToast(`Exported ${filtered.length} CSL-JSON entries (Quarto / Pandoc / Typst).`);
                }}
                title="Export filtered library as CSL-JSON (Quarto / Pandoc / Typst)"
                className="inline-flex items-center px-2 font-mono text-[11px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)]"
              >
                CSL
              </button>
              <button
                onClick={() => {
                  downloadTextFile("scientifica-synthesis-digest.md", exportSynthesisDigestMarkdown(filtered, highlights), "text/markdown");
                  onToast(`Exported Multi-Paper Synthesis Digest (${filtered.length} papers).`);
                }}
                title="Export Multi-Paper Synthesis Digest (.md grouped by semantic highlight theme)"
                className="inline-flex items-center px-2 font-mono text-[11px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)]"
              >
                Digest
              </button>
            </div>
            {selected && (
              <button
                onClick={() => setMobileInspectorOpen(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)] lg:hidden"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--muted)]" />
                <span>Inspector</span>
              </button>
            )}
          </div>
        </div>
        )}

        {/* Modern Composable Facets, Filters, Batch Missing-PDF Fetcher & Columns Strip */}
        {mode !== "pdf" && (
          <div className="space-y-1.5 border-b border-[var(--border)] bg-[var(--surface-alt)]/60 px-4 py-2 text-[11px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1 font-mono">
                {(
                  [
                    ["all", `All (${publications.length})`],
                    ["has-pdf", `Has PDF (${pdfAttachedCount})`],
                    ["no-pdf", `No PDF (${publications.length - pdfAttachedCount})`],
                    ["annotated", `Annotated (${annotatedCount})`],
                    ...(flaggedCount > 0 ? ([["flagged", `Flagged (${flaggedCount})`]] as const) : []),
                  ] as Array<[typeof facet, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFacet(key)}
                    className={`rounded px-2 py-0.5 transition-colors ${
                      facet === key
                        ? "bg-[var(--accent)] font-semibold text-white"
                        : "text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                    }`}
                  >
                    {label}
                  </button>
                ))}

                {publications.length - pdfAttachedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (batchFetchingMissing) {
                        batchCancelRef.current = true;
                      } else {
                        void fetchAllMissingLibraryPdfs();
                      }
                    }}
                    className={`ml-1 inline-flex items-center gap-1 rounded px-2 py-0.5 font-sans text-[11px] font-semibold transition-colors ${
                      batchFetchingMissing
                        ? "border border-[var(--danger)]/40 bg-[var(--danger-subtle)] text-[var(--danger)]"
                        : "border border-[var(--accent)]/40 bg-[var(--accent-subtle)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white"
                    }`}
                    title="Auto-resolve and download legal Open-Access PDFs for every missing article via Unpaywall, OpenAlex, Semantic Scholar, Europe PMC & arXiv"
                  >
                    {batchFetchingMissing ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" />
                        <span>
                          Fetching {batchMissingProgress.checked}/{batchMissingProgress.total} ({batchMissingProgress.saved} saved) · Stop
                        </span>
                      </>
                    ) : (
                      <>
                        <Download className="h-3 w-3" />
                        <span>Fetch Missing PDFs ({publications.length - pdfAttachedCount})</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {/* Composable Year, Venue, Tag, Density & Column Visibility Controls */}
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10.5px]">
                <select
                  aria-label="Filter by year range"
                  value={yearBucket}
                  onChange={e => setYearBucket(e.target.value as typeof yearBucket)}
                  className="h-6 rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 text-[10.5px] text-[var(--ink)]"
                >
                  <option value="">All Years</option>
                  <option value="2020s">2020–Present</option>
                  <option value="2010s">2010–2019</option>
                  <option value="2000s">2000–2009</option>
                  <option value="pre2000">Pre-2000</option>
                </select>

                {allLibraryVenues.length > 0 && (
                  <select
                    aria-label="Filter by venue"
                    value={venueFilter}
                    onChange={e => setVenueFilter(e.target.value)}
                    className="h-6 max-w-[132px] truncate rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 text-[10.5px] text-[var(--ink)]"
                  >
                    <option value="">All Venues</option>
                    {allLibraryVenues.map(v => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                )}

                {allLibraryTags.length > 0 && (
                  <select
                    aria-label="Filter by tag"
                    value={tagFilter}
                    onChange={e => setTagFilter(e.target.value)}
                    className="h-6 max-w-[126px] truncate rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 text-[10.5px] text-[var(--ink)]"
                  >
                    <option value="">All Tags</option>
                    {allLibraryTags.map(t => (
                      <option key={t} value={t}>
                        #{t}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => setCompactRows(v => !v)}
                  title="Toggle compact / comfortable row density"
                  className={`h-6 rounded border px-1.5 text-[10px] ${
                    compactRows
                      ? "border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent)]"
                      : "border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]"
                  }`}
                >
                  {compactRows ? "Dense" : "Cozy"}
                </button>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setColumnsMenuOpen(v => !v)}
                    aria-label="Toggle table columns"
                    className="inline-flex h-6 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 text-[10px] text-[var(--ink)] hover:border-[var(--accent)]"
                  >
                    <Columns3 className="h-3 w-3 text-[var(--muted)]" />
                    <span className="hidden sm:inline">Cols</span>
                  </button>
                  {columnsMenuOpen && (
                    <div className="absolute right-0 top-[calc(100%+4px)] z-30 w-44 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] p-2 text-[11px] shadow-xl">
                      <div className="mb-1 flex items-center justify-between font-mono text-[9.5px] uppercase text-[var(--muted)]">
                        <span>Visible Columns</span>
                        <button type="button" onClick={() => setColumnsMenuOpen(false)} className="hover:text-[var(--ink)]">
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                      {(
                        [
                          ["citekey", "Citekey"],
                          ["authors", "Authors"],
                          ["year", "Year"],
                          ["venue", "Venue"],
                          ["pdf", "PDF Action"],
                          ["tags", "Tags"],
                          ["marks", "Marks / Notes"],
                          ["status", "Integrity Status"],
                        ] as Array<[keyof typeof visibleCols, string]>
                      ).map(([k, lbl]) => (
                        <label key={k} className="flex cursor-pointer items-center justify-between py-1 text-[var(--ink)]">
                          <span>{lbl}</span>
                          <input
                            type="checkbox"
                            checked={visibleCols[k]}
                            onChange={e => setVisibleCols(prev => ({ ...prev, [k]: e.target.checked }))}
                          />
                        </label>
                      ))}
                    </div>
                  )}
                </div>

                {onSaveSmartSearch && hasActiveFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      const label = search.trim()
                        ? `${facet !== "all" ? `${facet}: ` : ""}"${search.trim().slice(0, 24)}"`
                        : tagFilter
                          ? `#${tagFilter}`
                          : venueFilter || yearBucket || letterFilter || facet;
                      onSaveSmartSearch({
                        id: `smart-${Date.now()}`,
                        name: label,
                        query: search.trim(),
                        facet,
                        createdAt: new Date().toISOString(),
                      });
                      onToast(`Saved smart search "${label}".`);
                    }}
                    className="rounded border border-[var(--accent)]/40 bg-[var(--accent-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white"
                  >
                    + Save
                  </button>
                )}

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-[var(--danger)] hover:bg-[var(--danger-subtle)]"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {/* A–Z Instant Alphabetical Filter Bar */}
            {publications.length >= 6 && (
              <div className="no-scrollbar flex items-center gap-0.5 overflow-x-auto pt-0.5 font-mono text-[10px]">
                <button
                  type="button"
                  onClick={() => setLetterFilter("")}
                  className={`h-5 shrink-0 rounded px-1.5 transition-colors ${
                    letterFilter === ""
                      ? "bg-[var(--ink)] font-semibold text-[var(--bg)]"
                      : "text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                  }`}
                >
                  A–Z
                </button>
                {"ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map(ch => {
                  const hasAny = availableLetters.has(ch);
                  const active = letterFilter === ch;
                  return (
                    <button
                      key={ch}
                      type="button"
                      disabled={!hasAny && !active}
                      onClick={() => {
                        setLetterFilter(prev => (prev === ch ? "" : ch));
                        if (sortCol === "added") {
                          setSortCol("title");
                          setSortDir("asc");
                        }
                      }}
                      className={`h-5 w-5 shrink-0 rounded text-center transition-colors ${
                        active
                          ? "bg-[var(--accent)] font-bold text-white"
                          : hasAny
                            ? "text-[var(--ink-2)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                            : "cursor-default text-[var(--muted)]/30"
                      }`}
                    >
                      {ch}
                    </button>
                  );
                })}
                <span className="ml-auto hidden shrink-0 pl-2 text-[10px] text-[var(--muted)] xl:inline">
                  <kbd className="rounded border border-[var(--border)] bg-[var(--bg)] px-1">j/k</kbd> nav ·{" "}
                  <kbd className="rounded border border-[var(--border)] bg-[var(--bg)] px-1">↵</kbd> read ·{" "}
                  <kbd className="rounded border border-[var(--border)] bg-[var(--bg)] px-1">f</kbd> fetch PDF ·{" "}
                  <kbd className="rounded border border-[var(--border)] bg-[var(--bg)] px-1">/</kbd> search
                </span>
              </div>
            )}
          </div>
        )}

        {/* Saved Smart Searches Strip (OS-10-04) */}
        {mode !== "pdf" && savedSearches.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border)] bg-[var(--bg)] px-4 py-1.5 text-[10.5px]">
            <span className="font-mono text-[10px] font-semibold uppercase text-[var(--muted)]">Smart:</span>
            {savedSearches.map(ss => (
              <span
                key={ss.id}
                className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-mono"
              >
                <button
                  type="button"
                  onClick={() => {
                    setSearch(ss.query);
                    setFacet(ss.facet);
                  }}
                  className="text-[var(--ink)] hover:text-[var(--accent)]"
                >
                  {ss.name}
                </button>
                {onDeleteSmartSearch && (
                  <button
                    type="button"
                    aria-label={`Delete smart search ${ss.name}`}
                    onClick={() => onDeleteSmartSearch(ss.id)}
                    className="text-[var(--muted)] hover:text-[var(--danger)]"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
              </span>
            ))}
          </div>
        )}

        {/* Batch Action Bar when >= 1 paper is checked in List mode */}
        {mode === "list" && checkedIDs.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--accent-subtle)] px-4 py-1.5 text-xs">
            <span className="font-mono text-[11px] font-semibold text-[var(--accent)]">
              {checkedIDs.length} selected
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={buildingPacket}
                onClick={async () => {
                  const chosen = publications.filter(p => checkedIDs.includes(p.id) && p.hasLocalPDF);
                  if (chosen.length === 0) {
                    onToast("Attach local PDFs to the selected papers before merging a Reading Packet.");
                    return;
                  }
                  setBuildingPacket(true);
                  try {
                    const items: Array<{ title: string; bytes: Uint8Array }> = [];
                    for (const pub of chosen) {
                      const blob = await loadPDFBlob(pub.id);
                      if (blob) {
                        items.push({
                          title: `${pub.citekey || "paper"} — ${pub.title}`,
                          bytes: new Uint8Array(await blob.arrayBuffer()),
                        });
                      }
                    }
                    const { mergeReadingPacketPdf } = await import("./pdf/pdfExporter");
                    const packet = await mergeReadingPacketPdf(items);
                    const copy = new Uint8Array(packet.byteLength);
                    copy.set(packet);
                    const url = URL.createObjectURL(new Blob([copy.buffer], { type: "application/pdf" }));
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `scientifica-reading-packet-${items.length}papers.pdf`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    setTimeout(() => URL.revokeObjectURL(url), 1200);
                    onToast(`Merged ${items.length} PDF(s) into bookmarked Reading Packet (/Outlines TOC).`);
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : "Failed to build Reading Packet.");
                  } finally {
                    setBuildingPacket(false);
                  }
                }}
                className="inline-flex h-7 items-center gap-1 rounded bg-[var(--accent)] px-2.5 font-mono text-[10.5px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                <Download className="h-3 w-3" />
                <span>{buildingPacket ? "Merging…" : "Merge Reading Packet PDF"}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const chosen = publications.filter(p => checkedIDs.includes(p.id));
                  downloadTextFile("selected-references.bib", exportBibTeX(chosen));
                  onToast(`Exported ${chosen.length} selected BibTeX entries.`);
                }}
                className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10.5px] text-[var(--ink)] hover:border-[var(--accent)]"
              >
                <span>Export .bib</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const chosen = publications.filter(p => checkedIDs.includes(p.id));
                  downloadTextFile("selected-references.csl.json", exportCSLJSON(chosen), "application/json");
                  onToast(`Exported ${chosen.length} selected CSL-JSON entries.`);
                }}
                className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10.5px] text-[var(--ink)] hover:border-[var(--accent)]"
              >
                <span>CSL-JSON</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const chosen = publications.filter(p => checkedIDs.includes(p.id));
                  downloadTextFile("selected-synthesis-digest.md", exportSynthesisDigestMarkdown(chosen, highlights), "text/markdown");
                  onToast(`Exported Synthesis Digest for ${chosen.length} selected paper(s).`);
                }}
                className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10.5px] text-[var(--ink)] hover:border-[var(--accent)]"
              >
                <span>Digest .md</span>
              </button>
              <form
                onSubmit={e => {
                  e.preventDefault();
                  const clean = bulkTagInput.trim().replace(/^#+/, "");
                  if (!clean) return;
                  const chosen = publications.filter(p => checkedIDs.includes(p.id));
                  for (const pub of chosen) {
                    if (!pub.tags.some(t => t.toLowerCase() === clean.toLowerCase())) {
                      onUpdatePub({ ...pub, tags: [...pub.tags, clean] });
                    }
                  }
                  setBulkTagInput("");
                  onToast(`Tagged ${chosen.length} paper(s) with #${clean}.`);
                }}
                className="inline-flex items-center gap-1"
              >
                <input
                  value={bulkTagInput}
                  onChange={e => setBulkTagInput(e.target.value)}
                  placeholder="+ tag selected…"
                  aria-label="Bulk tag selected papers"
                  className="h-7 w-28 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10.5px] text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
                {bulkTagInput.trim() && (
                  <button
                    type="submit"
                    className="h-7 rounded bg-[var(--accent)] px-2 font-mono text-[10.5px] font-medium text-white"
                  >
                    Apply
                  </button>
                )}
              </form>
              {collections.length > 0 && (
                <select
                  aria-label="Add selected papers to collection"
                  value=""
                  onChange={e => {
                    const colId = e.target.value;
                    if (!colId) return;
                    const col = collections.find(c => c.id === colId);
                    if (!col) return;
                    let addedCount = 0;
                    for (const pid of checkedIDs) {
                      if (!col.publicationIDs.includes(pid)) {
                        onToggleCollectionMember(colId, pid);
                        addedCount++;
                      }
                    }
                    onToast(`Added ${addedCount} paper(s) to '${col.name}'.`);
                  }}
                  className="h-7 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10.5px] text-[var(--ink)]"
                >
                  <option value="">+ Collection…</option>
                  {collections.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={() => setCheckedIDs([])}
                className="inline-flex h-7 items-center rounded px-2 font-mono text-[10.5px] text-[var(--muted)] hover:text-[var(--ink)]"
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {/* Workspace Content (with drag-and-drop .bib / .ris / .json / .pdf library import in List/Matrix modes) */}
        <div
          className={`relative min-h-0 flex-1 overflow-auto bg-[var(--bg)] ${
            dragImportOver && mode !== "pdf" ? "ring-2 ring-inset ring-[var(--accent)]" : ""
          }`}
          onDragOver={e => {
            if (mode !== "pdf") {
              e.preventDefault();
              setDragImportOver(true);
            }
          }}
          onDragLeave={() => setDragImportOver(false)}
          onDrop={e => {
            if (mode !== "pdf") {
              e.preventDefault();
              void handleLibraryFileDrop(e.dataTransfer?.files ?? null);
            }
          }}
        >
          {mode === "list" &&
            (filtered.length === 0 ? (
              <div className="flex h-full min-h-[260px] flex-col items-center justify-center p-8 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]">
                  <FileText className="h-5 w-5" />
                </div>
                <p className="mt-3 text-sm font-semibold text-[var(--ink)]">No matching papers</p>
                <p className="mt-1 max-w-sm text-xs leading-relaxed text-[var(--muted)]">{emptyMessage}</p>
                {search.trim() && (
                  <button
                    onClick={() => setSearch("")}
                    className="mt-4 h-8 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)]"
                  >
                    Clear search
                  </button>
                )}
              </div>
            ) : (
              <table className="w-full table-fixed border-collapse text-left text-xs">
                <thead className="sticky top-0 z-10 bg-[var(--surface-alt)] text-[11px] text-[var(--muted)] shadow-[inset_0_-1px_0_var(--border)]">
                  <tr>
                    <th className="w-9 px-2.5 py-2">
                      <input
                        type="checkbox"
                        aria-label="Select all visible papers"
                        checked={filtered.length > 0 && filtered.every(p => checkedIDs.includes(p.id))}
                        onChange={e =>
                          setCheckedIDs(e.target.checked ? filtered.map(p => p.id) : [])
                        }
                      />
                    </th>
                    <th className="w-12 px-1 py-2 text-center" aria-label="Favorite and Queue">
                      ★
                    </th>
                    <th className="px-2.5 py-2 font-semibold">
                      <SortableHeader label="Title" active={sortCol === "title"} dir={sortDir} onClick={() => toggleColumnSort("title")} />
                    </th>
                    {visibleCols.authors && (
                      <th className="hidden w-[150px] px-2.5 py-2 font-semibold sm:table-cell">
                        <SortableHeader label="Authors" active={sortCol === "authors"} dir={sortDir} onClick={() => toggleColumnSort("authors")} />
                      </th>
                    )}
                    {visibleCols.year && (
                      <th className="w-14 px-2 py-2 font-semibold">
                        <SortableHeader label="Year" active={sortCol === "year"} dir={sortDir} onClick={() => toggleColumnSort("year")} />
                      </th>
                    )}
                    {visibleCols.venue && (
                      <th className="hidden w-[96px] px-2 py-2 font-semibold md:table-cell">
                        <SortableHeader label="Venue" active={sortCol === "venue"} dir={sortDir} onClick={() => toggleColumnSort("venue")} />
                      </th>
                    )}
                    {visibleCols.pdf && (
                      <th className="w-[88px] px-2 py-2 font-semibold">
                        <SortableHeader label="PDF" active={sortCol === "pdf"} dir={sortDir} onClick={() => toggleColumnSort("pdf")} />
                      </th>
                    )}
                    {visibleCols.tags && (
                      <th className="hidden w-[124px] px-2 py-2 font-semibold xl:table-cell">Tags</th>
                    )}
                    {visibleCols.marks && (
                      <th className="hidden w-14 px-2 py-2 font-semibold lg:table-cell">
                        <SortableHeader label="Marks" active={sortCol === "highlights"} dir={sortDir} onClick={() => toggleColumnSort("highlights")} />
                      </th>
                    )}
                    {visibleCols.status && (
                      <th className="w-[74px] px-2 py-2 font-semibold">
                        <SortableHeader label="Status" active={sortCol === "status"} dir={sortDir} onClick={() => toggleColumnSort("status")} />
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]/70 bg-[var(--surface)]">
                  {filtered.map(p => {
                    const active = selected?.id === p.id;
                    const checked = checkedIDs.includes(p.id);
                    const rowState = rowFetchingIds[p.id];
                    const hlCount = highlightCounts.get(p.id) ?? 0;
                    const cellPy = compactRows ? "py-1.5" : "py-2.5";
                    return (
                      <tr
                        key={p.id}
                        ref={el => {
                          if (el) rowRefsMap.current.set(p.id, el);
                          else rowRefsMap.current.delete(p.id);
                        }}
                        onClick={() => onSelect(p.id)}
                        onDoubleClick={() => {
                          onSelect(p.id);
                          setMode("pdf");
                        }}
                        className={`group cursor-pointer transition-colors ${
                          active
                            ? "bg-[var(--accent-subtle)] shadow-[inset_2px_0_0_var(--accent)]"
                            : "hover:bg-[var(--surface-alt)]/65"
                        }`}
                      >
                        <td className={`px-2.5 ${cellPy}`} onClick={e => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`Select ${p.title}`}
                            checked={checked}
                            onChange={e =>
                              setCheckedIDs(prev =>
                                e.target.checked ? [...prev, p.id] : prev.filter(id => id !== p.id)
                              )
                            }
                          />
                        </td>
                        <td className={`px-1 ${cellPy}`} onClick={e => e.stopPropagation()}>
                          <div className="flex items-center justify-center gap-0.5">
                            <button
                              type="button"
                              aria-label={p.isFavorite ? "Unstar paper" : "Star paper"}
                              title="Toggle Favorite (s)"
                              onClick={() => onUpdatePub({ ...p, isFavorite: !p.isFavorite })}
                              className={`inline-flex h-5 w-5 items-center justify-center rounded transition-colors ${
                                p.isFavorite
                                  ? "text-amber-500"
                                  : "text-[var(--muted)]/40 opacity-50 hover:text-amber-500 group-hover:opacity-100"
                              }`}
                            >
                              <Star className={`h-3 w-3 ${p.isFavorite ? "fill-amber-500" : ""}`} />
                            </button>
                            <button
                              type="button"
                              aria-label={p.inReadingQueue ? "Remove from queue" : "Add to queue"}
                              title="Toggle Reading Queue (q)"
                              onClick={() => onUpdatePub({ ...p, inReadingQueue: !p.inReadingQueue })}
                              className={`inline-flex h-5 w-5 items-center justify-center rounded transition-colors ${
                                p.inReadingQueue
                                  ? "text-[var(--accent)]"
                                  : "text-[var(--muted)]/40 opacity-50 hover:text-[var(--accent)] group-hover:opacity-100"
                              }`}
                            >
                              <Bookmark className={`h-3 w-3 ${p.inReadingQueue ? "fill-current" : ""}`} />
                            </button>
                          </div>
                        </td>
                        <td className={`px-2.5 ${cellPy} font-medium text-[var(--ink)]`}>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                onSelect(p.id);
                                setMode("pdf");
                              }}
                              className="flex min-w-0 flex-1 items-center gap-1.5 text-left hover:text-[var(--accent)] hover:underline"
                            >
                              <FileText
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  p.hasLocalPDF ? "text-[var(--pdf-red)]" : "text-[var(--muted)]/45"
                                }`}
                                aria-label={p.hasLocalPDF ? "Local PDF attached" : "No local PDF yet"}
                              />
                              <span className="truncate">{p.title}</span>
                            </button>
                            {visibleCols.citekey && p.citekey && (
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  copyText(`\\cite{${p.citekey}}`, `\\cite{${p.citekey}}`);
                                }}
                                title="Copy LaTeX \\cite{key} (c)"
                                className="hidden shrink-0 rounded bg-[var(--surface-alt)] px-1 py-px font-mono text-[9.5px] text-[var(--muted)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent)] md:inline"
                              >
                                {p.citekey}
                              </button>
                            )}
                          </div>
                          {!compactRows && (
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 pl-5 font-mono text-[9.5px] text-[var(--muted)]">
                              {p.citekey && (
                                <button
                                  type="button"
                                  onClick={e => {
                                    e.stopPropagation();
                                    copyText(`\\cite{${p.citekey}}`, `\\cite{${p.citekey}}`);
                                  }}
                                  title="Copy LaTeX \\cite{key} (c)"
                                  className="hover:text-[var(--accent)]"
                                >
                                  {p.citekey}
                                </button>
                              )}
                              {p.tags
                                .filter(t => !t.startsWith("cited-by:") && t !== "traced-reference" && t !== "extracted-ref")
                                .slice(0, 3)
                                .map(t => (
                                  <button
                                    key={t}
                                    type="button"
                                    onClick={e => {
                                      e.stopPropagation();
                                      setTagFilter(prev => (prev === t ? "" : t));
                                    }}
                                    className="rounded bg-[var(--surface-alt)] px-1 py-px text-[9px] text-[var(--ink-2)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent)]"
                                  >
                                    #{t}
                                  </button>
                                ))}
                            </div>
                          )}
                          {(() => {
                            const ft = fulltextHitByPub.get(p.id);
                            if (!ft) return null;
                            return (
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  onSelect(p.id);
                                  handleJumpToPage(ft.page);
                                }}
                                className="mt-1 flex max-w-md items-center gap-1.5 text-left font-normal text-[11px] text-[var(--muted)] hover:text-[var(--accent)]"
                              >
                                <span className="shrink-0 rounded bg-[var(--accent-subtle)] px-1.5 py-0.2 font-mono text-[10px] font-semibold text-[var(--accent)]">
                                  p. {ft.page} · {ft.matchCount}×
                                </span>
                                <span className="truncate">{ft.snippet}</span>
                              </button>
                            );
                          })()}
                        </td>
                        {visibleCols.authors && (
                          <td className={`hidden max-w-[175px] truncate px-2.5 ${cellPy} text-[var(--muted)] sm:table-cell`}>
                            {p.authors}
                          </td>
                        )}
                        {visibleCols.year && (
                          <td className={`px-2 ${cellPy} font-mono tabular-nums text-[var(--muted)]`}>{p.year ?? "—"}</td>
                        )}
                        {visibleCols.venue && (
                          <td className={`hidden max-w-[140px] truncate px-2.5 ${cellPy} text-[var(--muted)] md:table-cell`}>
                            {p.venue || "—"}
                          </td>
                        )}
                        {visibleCols.pdf && (
                          <td className={`px-2 ${cellPy}`} onClick={e => e.stopPropagation()}>
                            {p.hasLocalPDF ? (
                              <button
                                type="button"
                                onClick={() => {
                                  onSelect(p.id);
                                  setMode("pdf");
                                }}
                                className="inline-flex h-5 items-center gap-1 rounded bg-[var(--ok-subtle)] px-1.5 font-mono text-[10px] font-semibold text-[var(--ok)] hover:bg-[var(--ok)] hover:text-white"
                                title="Open local PDF in PDF Studio (Enter)"
                              >
                                <FileText className="h-2.5 w-2.5" />
                                <span>PDF</span>
                              </button>
                            ) : rowState === "checking" ? (
                              <span className="inline-flex h-5 items-center gap-1 font-mono text-[10px] text-[var(--accent)]">
                                <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                <span>Finding…</span>
                              </span>
                            ) : rowState === "failed" ? (
                              <button
                                type="button"
                                onClick={() => setArticleBrowserPub(p)}
                                className="inline-flex h-5 items-center gap-1 rounded border border-[var(--accent)]/50 bg-[var(--accent-subtle)] px-1.5 font-mono text-[10px] font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white"
                                title="Open Built-in Article Browser to find PDF or institutional page"
                              >
                                <Globe className="h-2.5 w-2.5" />
                                <span>Browse</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void fetchSingleMissingPdfForPub(p, true)}
                                className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10px] font-medium text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                                title="Auto-fetch Open-Access PDF or open Built-in Browser (f)"
                              >
                                <Download className="h-2.5 w-2.5 shrink-0" />
                                <span>Get PDF</span>
                              </button>
                            )}
                          </td>
                        )}
                        {visibleCols.tags && (
                          <td className={`hidden max-w-[150px] px-2 ${cellPy} xl:table-cell`} onClick={e => e.stopPropagation()}>
                            <div className="flex flex-wrap gap-1">
                              {p.tags
                                .filter(t => !t.startsWith("cited-by:") && t !== "traced-reference" && t !== "extracted-ref")
                                .slice(0, 2)
                                .map(t => (
                                  <button
                                    key={t}
                                    type="button"
                                    onClick={() => setTagFilter(prev => (prev === t ? "" : t))}
                                    className="max-w-[90px] truncate rounded bg-[var(--surface-alt)] px-1.5 py-px font-mono text-[9.5px] text-[var(--ink-2)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent)]"
                                  >
                                    #{t}
                                  </button>
                                ))}
                            </div>
                          </td>
                        )}
                        {visibleCols.marks && (
                          <td className={`hidden px-2 ${cellPy} font-mono tabular-nums text-[var(--muted)] lg:table-cell`}>
                            {hlCount > 0 ? (
                              <span className="rounded bg-[var(--accent-subtle)] px-1.5 py-px text-[10px] font-semibold text-[var(--accent)]">
                                {hlCount}
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                        )}
                        {visibleCols.status && (
                          <td className={`px-2.5 ${cellPy}`}>
                            <StatusPill status={p.integrityStatus} />
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ))}

          {mode === "matrix" && (
            <div className="p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[var(--muted)]">
                  Structured synthesis table matching macOS Evidence Matrix with LaTeX, CSV, and Markdown exports.
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={() => copyText(exportEvidenceLaTeX(filtered), "Evidence Matrix LaTeX")}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)]"
                  >
                    <Copy className="h-3.5 w-3.5 text-[var(--muted)]" />
                    <span>LaTeX</span>
                  </button>
                  <button
                    onClick={() => {
                      downloadTextFile("evidence-matrix.csv", exportEvidenceCSV(filtered), "text/csv;charset=utf-8");
                      onToast("Downloaded evidence-matrix.csv");
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)]"
                  >
                    <Download className="h-3.5 w-3.5 text-[var(--muted)]" />
                    <span>CSV</span>
                  </button>
                  <button
                    onClick={() => copyText(exportEvidenceMarkdown(filtered), "Evidence Matrix Markdown")}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)]"
                  >
                    <Copy className="h-3.5 w-3.5 text-[var(--muted)]" />
                    <span>Markdown</span>
                  </button>
                </div>
              </div>
              {filtered.length === 0 ? (
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-xs text-[var(--muted)]">
                  {emptyMessage}
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="bg-[var(--surface-alt)] text-[11px] text-[var(--muted)]">
                      <tr>
                        <th className="px-3 py-2.5 font-semibold">Citekey</th>
                        <th className="px-3 py-2.5 font-semibold">Research Question</th>
                        <th className="px-3 py-2.5 font-semibold">Method</th>
                        <th className="px-3 py-2.5 font-semibold">Dataset</th>
                        <th className="px-3 py-2.5 font-semibold">Key Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {filtered.map(p => {
                        const active = selected?.id === p.id;
                        return (
                          <tr
                            key={p.id}
                            onClick={() => onSelect(p.id)}
                            className={`cursor-pointer transition-colors ${
                              active
                                ? "bg-[var(--accent-subtle)] shadow-[inset_2px_0_0_var(--accent)]"
                                : "hover:bg-[var(--surface-alt)]/55"
                            }`}
                          >
                            <td className="px-3 py-2.5 font-mono text-[11px] font-semibold text-[var(--accent)]">{p.citekey}</td>
                            <td className="px-3 py-2.5 text-[var(--ink)]">{p.evidence.researchQuestion || "—"}</td>
                            <td className="px-3 py-2.5 text-[var(--muted)]">{p.evidence.method || "—"}</td>
                            <td className="px-3 py-2.5 text-[var(--muted)]">{p.evidence.datasetOrCohort || "—"}</td>
                            <td className="px-3 py-2.5 text-[var(--ink)]">{p.evidence.keyResult || "—"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {mode === "pdf" && (
            <div className="h-full min-h-0">
              {selected ? (
                <PDFStudioReader
                  publication={selected}
                  allPublications={publications}
                  fulltextIndex={fulltextIndex}
                  pdfBlob={pdfBlob}
                  highlights={selectedHighlights}
                  jumpToPage={jumpToPage}
                  onJumpConsumed={() => {
                    setJumpToPage(null);
                    onJumpToPageConsumed?.();
                  }}
                  readerStorageNonce={readerStorageNonce}
                  isActive={isActive && mode === "pdf"}
                  researcherName={researcherName}
                  onAttachPDF={file => attachLocalPDF(selected, file)}
                  onAddHighlight={onAddHighlight}
                  onDeleteHighlight={onDeleteHighlight}
                  onPagesExtracted={pages => {
                    setPageTexts(pages);
                    if (pages.length > 0) {
                      savePdfFulltext(selected.id, pages).catch(() => {});
                      onFulltextIndexed?.({
                        pubID: selected.id,
                        updatedAt: new Date().toISOString(),
                        pages: pages.slice(0, 250).map(p => ({ page: p.page, text: p.text.slice(0, 12_000) })),
                      });
                    }
                  }}
                  onExportHighlightsMarkdown={() => {
                    const md = exportHighlightsMarkdown(selected, selectedHighlights);
                    downloadTextFile(`${selected.citekey}-highlights.md`, md, "text/markdown");
                    onToast(`Exported ${selectedHighlights.length} highlights to Markdown.`);
                  }}
                  onCompileToNotes={stickyNotes => {
                    const compiled = compileAnnotationsToMarkdownNote(selected, selectedHighlights, stickyNotes);
                    const mergedNotes = selected.notes.trim()
                      ? `${selected.notes.trim()}\n\n${compiled}`
                      : compiled;
                    onUpdatePub({ ...selected, notes: mergedNotes });
                    setInspectorTab("info");
                    onToast(`Compiled ${selectedHighlights.length + stickyNotes.length} mark(s) into Research Notes.`);
                  }}
                  onBackToLibrary={() => setMode("list")}
                  onSelectPublication={onSelect}
                  onImportPublication={pub => onAddPub(pub, false)}
                  onTalkToContext={ctx => {
                    setPendingAIContext(ctx);
                    setInspectorTab("ai");
                  }}
                  onFindPapersForSelection={onFindPapersForSelection}
                  onAddAndAttachRefPDF={async (pub, pdfFile) => {
                    const livePubs = publicationsRef.current;
                    const pubDoi = pub.doi?.trim().toLowerCase();
                    const pubArxiv = pub.arxivID?.trim().toLowerCase().replace(/v\d+$/i, "");
                    const pubTitleNorm = normalizeMatchTitle(pub.title);
                    const matched = livePubs.find(
                      p =>
                        p.id === pub.id ||
                        (pubDoi && p.doi?.trim().toLowerCase() === pubDoi) ||
                        (pubArxiv && p.arxivID?.trim().toLowerCase().replace(/v\d+$/i, "") === pubArxiv) ||
                        (pubTitleNorm.length >= 12 && normalizeMatchTitle(p.title) === pubTitleNorm)
                    );
                    const targetId = matched ? matched.id : pub.id;
                    let target: Publication = matched
                      ? {
                          ...matched,
                          title: matched.title || pub.title,
                          authors: matched.authors && !/et\s+al\.?$/i.test(matched.authors) ? matched.authors : pub.authors || matched.authors,
                          year: matched.year ?? pub.year,
                          venue: matched.venue || pub.venue,
                          doi: matched.doi || pub.doi,
                          arxivID: matched.arxivID || pub.arxivID,
                          abstractText: matched.abstractText || pub.abstractText,
                          tags: Array.from(new Set([...matched.tags, ...pub.tags])),
                          relatedIDs: Array.from(new Set([...(matched.relatedIDs ?? []), ...(pub.relatedIDs ?? [])])),
                        }
                      : pub;

                    if (pdfFile) {
                      try {
                        await savePDFBlob(targetId, pdfFile);
                        target = { ...target, id: targetId, hasLocalPDF: true, localPDFName: pdfFile.name };
                      } catch (err) {
                        onToast(`Could not store reference PDF locally: ${err instanceof Error ? err.message : String(err)}`);
                        return;
                      }
                    }
                    if (matched) onUpdatePub(target);
                    else onAddPub(target, false);
                    if (pdfFile) {
                      void indexDownloadedPdfInBackground(target.id, pdfFile);
                    }
                  }}
                  aiChatNode={aiChatNode}
                  paperInspectorNode={inspectorBody}
                  onToast={onToast}
                />
              ) : (
                <div className="flex h-full items-center justify-center p-8 text-xs text-[var(--muted)]">
                  Select or add a publication to open PDF Studio.
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Desktop Right Research Inspector (List/Matrix only — in PDF mode it lives inside the single collapsible Panel) */}
      {selected && mode !== "pdf" && (
        <aside className="hidden w-[340px] shrink-0 overflow-hidden bg-[var(--surface)] lg:block">
          {inspectorBody}
        </aside>
      )}

      {/* Responsive Inspector Sheet on < lg */}
      {selected && mode !== "pdf" && mobileInspectorOpen && (
        <div className="fixed inset-0 z-40 flex justify-end lg:hidden">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileInspectorOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-full max-w-sm overflow-hidden border-l border-[var(--border)] bg-[var(--surface)] shadow-xl">
            {inspectorBody}
          </aside>
        </div>
      )}

      {/* Interactive Side-by-Side Duplicate Resolver Modal */}
      {dupModalOpen && onMergeDuplicates && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          onClick={() => setDupModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Resolve Duplicate Papers"
        >
          <div
            className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-alt)] px-4 py-3">
              <div>
                <h3 className="text-sm font-semibold text-[var(--ink)]">
                  Duplicate Papers ({duplicateGroups.length} group{duplicateGroups.length === 1 ? "" : "s"})
                </h3>
                <p className="text-[11px] text-[var(--muted)]">
                  Lossless merge preserves local PDFs, on-page annotations, highlights, collections, and PRISMA votes.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {duplicateGroups.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      let mergedCount = 0;
                      for (const grp of duplicateGroups) {
                        if (grp.publications.length < 2) continue;
                        let acc = grp.publications[0]!;
                        const removed: string[] = [];
                        for (let i = 1; i < grp.publications.length; i++) {
                          acc = mergePublications(acc, grp.publications[i]!);
                          removed.push(grp.publications[i]!.id);
                        }
                        onMergeDuplicates(acc, removed);
                        mergedCount++;
                      }
                      setShowDuplicatesOnly(false);
                      setDupModalOpen(false);
                      onToast(`Losslessly merged ${mergedCount} duplicate group(s).`);
                    }}
                    className="h-7 rounded bg-[var(--accent)] px-2.5 font-mono text-[11px] font-medium text-white hover:bg-[var(--accent-hover)]"
                  >
                    Merge All
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDupModalOpen(false)}
                  aria-label="Close Duplicate Resolver"
                  className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--bg)] hover:text-[var(--ink)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              {duplicateGroups.length === 0 ? (
                <div className="rounded border border-dashed border-[var(--border)] p-6 text-center text-xs text-[var(--muted)]">
                  Zero duplicates remaining in your library.
                </div>
              ) : (
                duplicateGroups.map(grp => (
                  <div key={grp.key} className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10.5px] font-semibold text-[var(--warn)]">
                        Match: {grp.reason} ({grp.publications.length} records)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          let acc = grp.publications[0]!;
                          const removed: string[] = [];
                          for (let i = 1; i < grp.publications.length; i++) {
                            acc = mergePublications(acc, grp.publications[i]!);
                            removed.push(grp.publications[i]!.id);
                          }
                          onMergeDuplicates(acc, removed);
                          onToast(`Merged ${grp.publications.length} records into "${acc.title.slice(0, 40)}".`);
                        }}
                        className="h-7 rounded border border-[var(--accent)] bg-[var(--accent-subtle)] px-2.5 font-mono text-[10.5px] font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white"
                      >
                        Merge Losslessly
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {grp.publications.map((p, idx) => (
                        <div key={p.id} className="rounded border border-[var(--border)] bg-[var(--bg)] p-2 text-xs">
                          <div className="flex items-center justify-between gap-1 font-mono text-[10px] text-[var(--muted)]">
                            <span>{idx === 0 ? "Primary" : `Duplicate #${idx}`} · {p.citekey}</span>
                            {p.hasLocalPDF && <span className="text-[var(--ok)]">PDF</span>}
                          </div>
                          <div className="mt-0.5 line-clamp-2 font-medium text-[var(--ink)]">{p.title}</div>
                          <div className="mt-0.5 truncate text-[11px] text-[var(--muted)]">
                            {p.authors} ({p.year ?? "n.d."}) {p.doi ? `· ${p.doi}` : ""}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
      {/* Built-in Article Browser Modal launched from any No-PDF library row */}
      {articleBrowserPub && (
        <Suspense fallback={null}>
          <ArticleBrowserModal
            target={{
              title: articleBrowserPub.title,
              authors: articleBrowserPub.authors,
              year: articleBrowserPub.year,
              venue: articleBrowserPub.venue,
              doi: articleBrowserPub.doi,
              arxivID: articleBrowserPub.arxivID,
              citekey: articleBrowserPub.citekey,
              abstractText: articleBrowserPub.abstractText,
              notes: articleBrowserPub.notes,
            }}
            onAttachPDF={async file => {
              await attachLocalPDF(articleBrowserPub, file);
              void indexDownloadedPdfInBackground(articleBrowserPub.id, file);
              setRowFetchingIds(prev => {
                const next = { ...prev };
                delete next[articleBrowserPub.id];
                return next;
              });
            }}
            onClose={() => setArticleBrowserPub(null)}
            onToast={onToast}
          />
        </Suspense>
      )}
    </div>
  );
}

function SortableHeader({
  label,
  active,
  dir,
  onClick,
}: {
  label: string;
  active: boolean;
  dir: "asc" | "desc";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold transition-colors ${
        active ? "text-[var(--accent)]" : "text-[var(--ink)] hover:text-[var(--accent)]"
      }`}
    >
      <span>{label}</span>
      {active ? (
        dir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
      ) : (
        <ArrowUpDown className="h-2.5 w-2.5 opacity-40" />
      )}
    </button>
  );
}

function StatusPill({ status }: { status: Publication["integrityStatus"] }) {
  if (status === "retracted") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-[var(--danger-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger)]">
        <AlertTriangle className="h-3 w-3" />
        <span>Retracted</span>
      </span>
    );
  }
  if (status === "preprintHasPublished" || status === "concern") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-[var(--warn-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--warn)]">
        <AlertTriangle className="h-3 w-3" />
        <span>{status === "preprintHasPublished" ? "Published" : "Concern"}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-[var(--ok-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--ok)]">
      <CheckCircle2 className="h-3 w-3" />
      <span>OK</span>
    </span>
  );
}
