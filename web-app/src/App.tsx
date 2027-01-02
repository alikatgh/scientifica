// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Star,
  Bookmark,
  CheckSquare,
  FlaskConical,
  BarChart3,
  MessageSquareText,
  Users,
  Wrench,
  Search,
  Plus,
  Moon,
  Sun,
  Shield,
  LogOut,
  PanelLeft,
  ExternalLink,
  HardDrive,
  X,
  Folder,
  FolderOpen,
  FileSearch,
  FileText,
  Globe,
  Trash2,
  Cloud,
  Download,
  Keyboard,
  Network,
  WifiOff,
} from "lucide-react";
import { CommandPalette } from "./components/CommandPalette";
import { LibraryWorkspace } from "./components/LibraryWorkspace";
import { SyncVaultModal } from "./components/SyncVaultModal";
import { AddPaperModal } from "./components/AddPaperModal";
import { KeyboardShortcutsModal } from "./components/KeyboardShortcutsModal";

const ScientificFileStudio = lazy(() =>
  import("./components/ScientificFileStudio").then(m => ({ default: m.ScientificFileStudio }))
);

const LiteratureSearchStudio = lazy(() =>
  import("./components/LiteratureSearchStudio").then(m => ({ default: m.LiteratureSearchStudio }))
);
const PrismaStudio = lazy(() =>
  import("./components/ResearchStudios").then(m => ({ default: m.PrismaStudio }))
);
const LabNotebookStudio = lazy(() =>
  import("./components/ResearchStudios").then(m => ({ default: m.LabNotebookStudio }))
);
const BiostatisticsStudio = lazy(() =>
  import("./components/ResearchStudios").then(m => ({ default: m.BiostatisticsStudio }))
);
const RebuttalStudio = lazy(() =>
  import("./components/ResearchStudios").then(m => ({ default: m.RebuttalStudio }))
);
const CollaborationStudio = lazy(() =>
  import("./components/CollaborationAndToolkit").then(m => ({ default: m.CollaborationStudio }))
);
const ScientificToolkit = lazy(() =>
  import("./components/CollaborationAndToolkit").then(m => ({ default: m.ScientificToolkit }))
);
const ScholarlyToolsStudio = lazy(() =>
  import("./components/ScholarlyParityPanels").then(m => ({ default: m.ScholarlyToolsStudio }))
);
const CitationKnowledgeGraph = lazy(() =>
  import("./components/CitationKnowledgeGraph").then(m => ({ default: m.CitationKnowledgeGraph }))
);
import { formatCitation, parseBibTeX, parseCSLJSON, parseRIS } from "./engines/parityEngines";
import {
  ALL_SCIENTIFIC_ACCEPT,
  detectScientificFileKind,
  parseScientificFileContent,
  type ParsedScientificFile,
} from "./engines/scientificFiles";
import type {
  AuthSession,
  FulltextIndexedPaper,
  LabEntry,
  LabRoom,
  PDFHighlight,
  Publication,
  RebuttalProject,
  SavedSmartSearch,
  ScreeningRecord,
  UserCollection,
} from "./engines/types";
import {
  downloadOpenAccessPDF,
  fetchAulenorSession,
  logoutAulenor,
  resolveDOIorArxiv,
  securityHubURL,
  startAulenorOAuth,
} from "./services/network";
import {
  fetchPdfBytesInExtension,
  inferArxivIdFromPdfUrl,
  inferDoiFromPdfUrl,
  inferPdfFilenameFromUrl,
  isExtensionRuntime,
  openRawPdfInTab,
  parseWorkbenchLaunchParams,
} from "./services/extensionBridge";
import {
  parseWebShareTargetParams,
  requestPersistentStorage,
  updateAppBadge,
} from "./services/platformApis";
import {
  applySyncedReaderStorage,
  buildLocalSyncSnapshot,
  createPersonalSyncVaultAPI,
  detectWebDeviceName,
  getOrCreateWebDeviceId,
  loadSyncVaultConfig,
  parseSyncPairingInput,
  pushAndMergeSyncVaultAPI,
  reconcileSyncedPublications,
  recordSyncTombstone,
  saveSyncVaultConfig,
  type SyncVaultConfig,
} from "./services/sync";
import {
  copyPDFBlob,
  deletePDFBlob,
  deletePdfFulltext,
  loadAllPdfFulltext,
  loadPDFBlob,
  loadWorkspaceStrict,
  savePDFBlob,
  savePdfFulltext,
  saveWorkspace,
  STARTER_PUBLICATIONS,
} from "./services/storage";
import { loadPersistedAIThreads, savePersistedAIThreads } from "./engines/legacyParity";
import { repairAuthorTitledPublications } from "./components/pdf/pdfReferenceResolver";
import {
  importAnnotationsXfdf,
  loadPageAnnotations,
  mergePublicationReaderStorage,
  purgePublicationReaderStorage,
  savePageAnnotations,
} from "./components/pdf/pdfAnnotations";

type NavDest =
  | "discover"
  | "all"
  | "favorites"
  | "queue"
  | "graph"
  | "prisma"
  | "eln"
  | "stats"
  | "rebuttal"
  | "scholarly"
  | "collab"
  | "toolkit"
  | `col:${string}`;

export default function App() {
  const [loaded, setLoaded] = useState(false);
  const [storageReadFailed, setStorageReadFailed] = useState(false);
  const [readerStorageNonce, setReaderStorageNonce] = useState(0);
  const [publications, setPublications] = useState<Publication[]>(STARTER_PUBLICATIONS);
  const [collections, setCollections] = useState<UserCollection[]>([]);
  const [highlights, setHighlights] = useState<PDFHighlight[]>([]);
  const [screeningRecords, setScreeningRecords] = useState<ScreeningRecord[]>([]);
  const [labEntries, setLabEntries] = useState<LabEntry[]>([]);
  const [rebuttalProjects, setRebuttalProjects] = useState<RebuttalProject[]>([]);
  const [labRooms, setLabRooms] = useState<LabRoom[]>([]);
  const [savedSearches, setSavedSearches] = useState<SavedSmartSearch[]>([]);
  const [fulltextIndex, setFulltextIndex] = useState<FulltextIndexedPaper[]>([]);
  const [jumpToPageRequest, setJumpToPageRequest] = useState<{ pubID: string; page: number; nonce: number } | null>(null);
  const [researcherName, setResearcherName] = useState("Researcher");
  const [researcherORCID, setResearcherORCID] = useState("");

  const [dest, setDest] = useState<NavDest>("all");
  const [openPdfNonce, setOpenPdfNonce] = useState(0);
  const [closePdfNonce, setClosePdfNonce] = useState(0);
  const [readingPdf, setReadingPdf] = useState(true);
  const [toolkitTab, setToolkitTab] = useState("chemistry");
  const [selectedPubID, setSelectedPubID] = useState<string | null>(STARTER_PUBLICATIONS[0]?.id ?? null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Start with left rail collapsed so the PDF gets 100% full viewport width immediately
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false);
  const [dark, setDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("scientifica-theme");
      if (saved) return saved === "dark";
      return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
    } catch {
      return false;
    }
  });
  const [toast, setToast] = useState<string | null>(null);

  const [showAddDOI, setShowAddDOI] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === "undefined" ? true : navigator.onLine !== false
  );
  const [installPromptEvent, setInstallPromptEvent] = useState<{
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: string }>;
  } | null>(null);

  const [addingCollection, setAddingCollection] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState("");

  const [auth, setAuth] = useState<AuthSession>({ authenticated: false });
  const [authMenuOpen, setAuthMenuOpen] = useState(false);
  const authMenuRef = useRef<HTMLDivElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  const notify = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4000);
  };

  // Hydrate local workspace immediately (decoupled from network SSO!) and preserve any pre-hydration OS file opens
  useEffect(() => {
    let cancelled = false;
    loadWorkspaceStrict().then(({ snapshot: snap, loadFailed, error }) => {
      if (cancelled) return;
      if (loadFailed) {
        setStorageReadFailed(true);
        notify(`IndexedDB read unavailable (${error ?? "transient error"}). Auto-save paused to protect existing data.`);
        return;
      }
      const starterIds = new Set(STARTER_PUBLICATIONS.map(p => p.id));
      const { updated: repairedSnapPubs, repairedCount } = repairAuthorTitledPublications(snap.publications);
      setPublications(prev => {
        const preHydrationAdded = prev.filter(p => !starterIds.has(p.id));
        const byId = new Map(repairedSnapPubs.map(p => [p.id, p]));
        for (const added of preHydrationAdded) byId.set(added.id, added);
        return [...preHydrationAdded, ...repairedSnapPubs.filter(p => !preHydrationAdded.some(a => a.id === p.id))];
      });
      if (repairedCount > 0) {
        notify(`Auto-repaired ${repairedCount} reference title(s) & author name(s) in your library.`);
      }
      setCollections(snap.collections ?? []);
      setHighlights(snap.highlights ?? []);
      setSavedSearches(snap.savedSearches ?? []);
      loadAllPdfFulltext().then(async ft => {
        if (cancelled) return;
        setFulltextIndex(ft);
        // Quietly index any already-downloaded local PDFs that aren't in fulltextIndex yet
        // so cross-citations between ALL downloaded articles automatically appear in the Knowledge Graph.
        const indexedIds = new Set(ft.map(entry => entry.pubID));
        const unindexed = repairedSnapPubs.filter(p => p.hasLocalPDF && !indexedIds.has(p.id)).slice(0, 40);
        if (unindexed.length === 0) return;
        try {
          const { extractPdfPagesFromBlob } = await import("./components/pdf/pdfBackgroundIndex");
          for (const pub of unindexed) {
            if (cancelled) return;
            await new Promise<void>(r => setTimeout(r, 80));
            if (cancelled) return;
            const blob = await loadPDFBlob(pub.id).catch(() => null);
            if (!blob || cancelled) continue;
            const pages = await extractPdfPagesFromBlob(blob, 45).catch(() => []);
            if (pages.length === 0 || cancelled) continue;
            await savePdfFulltext(pub.id, pages).catch(() => {});
            const entry: FulltextIndexedPaper = {
              pubID: pub.id,
              updatedAt: new Date().toISOString(),
              pages,
            };
            setFulltextIndex(prev => [entry, ...prev.filter(x => x.pubID !== pub.id)]);
          }
        } catch {
          // Non-fatal background indexing error
        }
      });
      setScreeningRecords(snap.screeningRecords);
      setLabEntries(snap.labEntries);
      setRebuttalProjects(snap.rebuttalProjects);
      setLabRooms(snap.labRooms);
      setResearcherName(snap.researcherName);
      setResearcherORCID(snap.researcherORCID);
      setSelectedPubID(prev => (prev && !starterIds.has(prev) ? prev : snap.publications[0]?.id ?? null));
      setLoaded(true);
    });
    fetchAulenorSession().then(sess => {
      if (cancelled) return;
      setAuth(sess);
      if (sess.authenticated && sess.user?.name) {
        setResearcherName(prev => (prev === "Researcher" ? sess.user!.name : prev));
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!loaded || storageReadFailed) return;
    const persistNow = () =>
      saveWorkspace({
        publications,
        collections,
        highlights,
        savedSearches,
        screeningRecords,
        labEntries,
        rebuttalProjects,
        labRooms,
        researcherName,
        researcherORCID,
      });
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      persistNow().then(res => {
        if (!res.ok && res.error) {
          notify(`Local storage warning: ${res.error}`);
        }
      });
    }, 350);
    const flushOnHide = () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        persistNow().catch(() => {});
      }
    };
    window.addEventListener("pagehide", flushOnHide);
    window.addEventListener("beforeunload", flushOnHide);
    return () => {
      window.removeEventListener("pagehide", flushOnHide);
      window.removeEventListener("beforeunload", flushOnHide);
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, [loaded, publications, collections, highlights, savedSearches, screeningRecords, labEntries, rebuttalProjects, labRooms, researcherName, researcherORCID]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    try {
      localStorage.setItem("scientifica-theme", dark ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
  }, [dark]);

  const [openSciFiles, setOpenSciFiles] = useState<ParsedScientificFile[]>([]);
  const [activeSciFileID, setActiveSciFileID] = useState<string | null>(null);
  const [openPdfTabIDs, setOpenPdfTabIDs] = useState<string[]>([]);
  const [interceptedPdfSourceUrl, setInterceptedPdfSourceUrl] = useState<string | null>(null);
  const [interceptedPdfStatus, setInterceptedPdfStatus] = useState<{ state: "loading" | "error"; url: string; message: string } | null>(null);
  const interceptedHandledRef = useRef<string>("");
  const launchHandledRef = useRef<boolean>(false);
  const [discoverQuery, setDiscoverQuery] = useState("");
  const [libraryExternalQuery, setLibraryExternalQuery] = useState("");
  const [externalAIContext, setExternalAIContext] = useState<import("./services/network").AIStagedContextItem | null>(null);
  const [globalFileDrag, setGlobalFileDrag] = useState(false);
  const universalFileInputRef = useRef<HTMLInputElement | null>(null);
  const [syncConfig, setSyncConfig] = useState<SyncVaultConfig | null>(() => loadSyncVaultConfig());
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);
  const lastAutoSyncAtRef = useRef<number>(0);
  const autoSyncTimerRef = useRef<number | null>(null);
  const suppressNextAutoSyncRef = useRef<boolean>(false);

  const gChordUntilRef = useRef<number>(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || Boolean(el?.isContentEditable);
      const pdfHasFocus =
        (dest === "all" || dest === "favorites" || dest === "queue" || dest.startsWith("col:")) &&
        readingPdf &&
        activeSciFileID === null;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen(o => !o);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "o") {
        e.preventDefault();
        universalFileInputRef.current?.click();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        setSidebarOpen(s => !s);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "i" && !inInput) {
        e.preventDefault();
        setShowAddDOI(true);
        return;
      }
      // ⌘1..⌘9 instant Document Tab switching (⌘1 = Library, ⌘2..⌘9 = open PDF / Sci-file tabs)
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && /^[1-9]$/.test(e.key)) {
        e.preventDefault();
        const num = Number(e.key);
        if (num === 1) {
          setActiveSciFileID(null);
          if (!(dest === "all" || dest === "favorites" || dest === "queue" || dest.startsWith("col:"))) {
            setDest("all");
          }
          setClosePdfNonce(n => n + 1);
          return;
        }
        const tabIdx = num - 2;
        if (tabIdx < openPdfTabIDs.length) {
          const pid = openPdfTabIDs[tabIdx]!;
          setActiveSciFileID(null);
          setSelectedPubID(pid);
          setDest("all");
          setOpenPdfNonce(n => n + 1);
        } else {
          const sciIdx = tabIdx - openPdfTabIDs.length;
          const sf = openSciFiles[sciIdx];
          if (sf) setActiveSciFileID(sf.id);
        }
        return;
      }
      // Alt+W closes active PDF or Sci-file document tab cleanly
      if (e.altKey && !e.metaKey && !e.ctrlKey && e.key.toLowerCase() === "w") {
        if (activeSciFileID) {
          e.preventDefault();
          const closing = activeSciFileID;
          setOpenSciFiles(prev => prev.filter(f => f.id !== closing));
          setActiveSciFileID(null);
          return;
        }
        if (pdfHasFocus && selectedPubID && openPdfTabIDs.includes(selectedPubID)) {
          e.preventDefault();
          const closing = selectedPubID;
          setOpenPdfTabIDs(prev => {
            const next = prev.filter(id => id !== closing);
            const fallback = next[next.length - 1] ?? null;
            if (fallback) setSelectedPubID(fallback);
            else setClosePdfNonce(n => n + 1);
            return next;
          });
          return;
        }
      }
      if ((e.metaKey || e.ctrlKey) && e.altKey && e.key.toLowerCase() === "c") {
        const pub = publications.find(p => p.id === selectedPubID) ?? publications[0];
        if (pub) {
          e.preventDefault();
          navigator.clipboard?.writeText(formatCitation(pub, "APA 7th")).catch(() => {});
          notify(`Quick Cite copied (APA 7th): ${pub.citekey}`);
        }
        return;
      }
      if (e.key === "Escape") {
        if (authMenuOpen) setAuthMenuOpen(false);
        if (showAddDOI) setShowAddDOI(false);
        if (shortcutsOpen) setShortcutsOpen(false);
        if (syncModalOpen) setSyncModalOpen(false);
        return;
      }

      if (inInput || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "?") {
        if (!pdfHasFocus) {
          e.preventDefault();
          setShortcutsOpen(o => !o);
        }
        return;
      }

      if (e.key === "[" && !pdfHasFocus) {
        e.preventDefault();
        setSidebarOpen(s => !s);
        return;
      }

      if (e.key === "n" && !pdfHasFocus) {
        e.preventDefault();
        setShowAddDOI(true);
        return;
      }

      // Vim-style `g` navigation chords (outside PDF reading mode)
      if (!pdfHasFocus) {
        const now = Date.now();
        if (now < gChordUntilRef.current) {
          gChordUntilRef.current = 0;
          const k = e.key.toLowerCase();
          const map: Record<string, NavDest> = {
            l: "all",
            f: "favorites",
            q: "queue",
            g: "graph",
            d: "discover",
            p: "prisma",
            e: "eln",
            s: "stats",
            t: "toolkit",
            r: "rebuttal",
            c: "collab",
          };
          const targetDest = map[k];
          if (targetDest) {
            e.preventDefault();
            setActiveSciFileID(null);
            setDest(targetDest);
            if (targetDest === "all" || targetDest === "favorites" || targetDest === "queue") {
              setClosePdfNonce(n => n + 1);
            }
          }
          return;
        }
        if (e.key === "g") {
          gChordUntilRef.current = now + 900;
          return;
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    authMenuOpen,
    showAddDOI,
    shortcutsOpen,
    syncModalOpen,
    publications,
    selectedPubID,
    dest,
    readingPdf,
    activeSciFileID,
    openPdfTabIDs,
    openSciFiles,
  ]);

  useEffect(() => {
    if (!authMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (authMenuRef.current && !authMenuRef.current.contains(e.target as Node)) {
        setAuthMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [authMenuOpen]);

  const performWorkspaceSync = useCallback(
    async (overrideCfg?: SyncVaultConfig, silent = false) => {
      const activeCfg = overrideCfg ?? syncConfig;
      if (!activeCfg || syncingNow) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        if (!silent) notify("Offline — local changes saved and will sync once online.");
        return;
      }
      setSyncingNow(true);
      try {
        const localSnap = buildLocalSyncSnapshot({
          publications,
          collections,
          highlights,
          screeningRecords,
          labEntries,
          rebuttals: rebuttalProjects,
          savedSmartSearches: savedSearches,
        });
        const resp = await pushAndMergeSyncVaultAPI(activeCfg, localSnap);
        const snap = resp.snapshot;
        if (snap) {
          suppressNextAutoSyncRef.current = true;
          setPublications(prev => reconcileSyncedPublications(prev, snap.publications ?? []));
          if (Array.isArray(snap.collections)) setCollections(snap.collections);
          if (Array.isArray(snap.highlights)) setHighlights(snap.highlights);
          if (Array.isArray(snap.screeningRecords)) setScreeningRecords(snap.screeningRecords);
          if (Array.isArray(snap.labEntries)) setLabEntries(snap.labEntries);
          if (Array.isArray(snap.rebuttals)) setRebuttalProjects(snap.rebuttals);
          if (Array.isArray(snap.savedSmartSearches)) setSavedSearches(snap.savedSmartSearches);
          applySyncedReaderStorage(snap);
          setReaderStorageNonce(n => n + 1);
        }
        const updatedCfg: SyncVaultConfig = {
          ...activeCfg,
          vaultName: resp.vaultName || activeCfg.vaultName,
          lastRevision: resp.revision,
          lastSyncedAt: resp.updatedAt || new Date().toISOString(),
          e2eeEnabled: resp.e2eeEnabled ?? activeCfg.e2eeEnabled,
          devices: resp.devices ?? activeCfg.devices ?? [],
        };
        lastAutoSyncAtRef.current = Date.now();
        setSyncConfig(updatedCfg);
        saveSyncVaultConfig(updatedCfg);
        if (!silent) {
          const pubCount = snap?.publications?.length ?? resp.counts.publications;
          notify(
            `Synced '${updatedCfg.vaultName}'${updatedCfg.e2eeEnabled ? " [E2EE]" : ""} (rev ${resp.revision} · ${pubCount} papers · ${Math.max(1, resp.devices.length)} device(s)).`
          );
        }
      } catch (err) {
        if (!silent) {
          notify(`Sync error: ${err instanceof Error ? err.message : String(err)}`);
        }
      } finally {
        setSyncingNow(false);
      }
    },
    [syncConfig, syncingNow, publications, collections, highlights, screeningRecords, labEntries, rebuttalProjects, savedSearches]
  );

  // Auto-connect if launched via browser pairing URL (#sync=...)
  useEffect(() => {
    if (!loaded || typeof window === "undefined") return;
    if (!window.location.hash.includes("sync=")) return;
    const parsed = parseSyncPairingInput(window.location.href);
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    if (!parsed) return;
    const cfg: SyncVaultConfig = {
      vaultId: parsed.vaultId,
      vaultName: "Personal Research Vault",
      syncSecret: parsed.syncSecret,
      serverUrl: parsed.serverUrl,
      deviceId: getOrCreateWebDeviceId(),
      deviceName: detectWebDeviceName(),
      lastRevision: 0,
      autoSyncEnabled: true,
      e2eeEnabled: parsed.e2eeEnabled,
    };
    setSyncConfig(cfg);
    saveSyncVaultConfig(cfg);
    void performWorkspaceSync(cfg, false);
  }, [loaded]);

  // Chrome / Firefox Extension PDF Takeover & Direct ?pdf=<url> Viewer Auto-Loader
  useEffect(() => {
    if (!loaded || typeof window === "undefined") return;
    const launch = parseWorkbenchLaunchParams(window.location.href);
    const rawPdfUrl = launch.pdfUrl;
    if (!rawPdfUrl || interceptedHandledRef.current === rawPdfUrl) return;
    interceptedHandledRef.current = rawPdfUrl;
    setInterceptedPdfSourceUrl(rawPdfUrl);

    let cancelled = false;
    (async () => {
      const arxivID = inferArxivIdFromPdfUrl(rawPdfUrl);
      const doi = launch.doi || inferDoiFromPdfUrl(rawPdfUrl);
      const fallbackFilename = inferPdfFilenameFromUrl(rawPdfUrl);
      const cleanStem =
        launch.title ||
        fallbackFilename.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim() ||
        "PDF Document";

      // 1) Reuse existing library record if this exact PDF URL, arXiv ID, or DOI is already saved (preserves highlights & notes!)
      const existing = publications.find(
        p =>
          (arxivID && p.arxivID?.toLowerCase().replace(/v\d+$/i, "") === arxivID.toLowerCase()) ||
          (doi && p.doi?.toLowerCase() === doi.toLowerCase()) ||
          p.notes.includes(rawPdfUrl)
      );
      if (existing?.hasLocalPDF) {
        setActiveSciFileID(null);
        setDest("all");
        setSelectedPubID(existing.id);
        setOpenPdfTabIDs(prev => (prev.includes(existing.id) ? prev : [...prev, existing.id]));
        setOpenPdfNonce(n => n + 1);
        document.title = `${existing.title} — Scientifica`;
        notify(`Opened "${existing.title.slice(0, 54)}" from local Scientifica vault.`);
        return;
      }

      setInterceptedPdfStatus({
        state: "loading",
        url: rawPdfUrl,
        message: `Loading ${fallbackFilename} into Scientifica PDF Studio…`,
      });

      try {
        let file: File;
        let finalUrl = rawPdfUrl;
        if (isExtensionRuntime()) {
          const fetched = await fetchPdfBytesInExtension(rawPdfUrl);
          finalUrl = fetched.finalUrl;
          const copy = new Uint8Array(fetched.bytes.byteLength);
          copy.set(fetched.bytes);
          file = new File([copy.buffer], fetched.filename, { type: "application/pdf" });
        } else {
          const dl = await downloadOpenAccessPDF({
            title: cleanStem,
            pdfUrl: rawPdfUrl,
            arxivID,
            doi,
          });
          file = dl.file;
          finalUrl = dl.sourceUrl;
        }
        if (cancelled) return;

        const targetId = existing?.id ?? crypto.randomUUID();
        await savePDFBlob(targetId, file);
        if (cancelled) return;

        const year = new Date().getFullYear();
        const stubPub: Publication = existing
          ? {
              ...existing,
              hasLocalPDF: true,
              localPDFName: file.name,
              doi: existing.doi || doi,
              arxivID: existing.arxivID || arxivID,
              notes: existing.notes.includes(finalUrl)
                ? existing.notes
                : `${existing.notes ? `${existing.notes}\n` : ""}Opened from: ${finalUrl}`,
            }
          : {
              id: targetId,
              citekey: `${(arxivID || cleanStem).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 14) || "pdf"}${year}`,
              title: launch.title || (arxivID ? `arXiv:${arxivID}` : cleanStem),
              authors: "Browser PDF",
              year,
              venue: arxivID ? "arXiv" : (() => { try { return new URL(finalUrl).hostname; } catch { return "Local PDF"; } })(),
              doi,
              arxivID,
              abstractText: "",
              tags: launch.autosave ? ["browser-pdf"] : ["browser-pdf", "quick-view"],
              isFavorite: false,
              inReadingQueue: launch.autosave,
              integrityStatus: "unchecked",
              evidence: { researchQuestion: "", method: "", datasetOrCohort: "", keyResult: "", limitations: "" },
              notes: `Opened from: ${finalUrl}`,
              hasLocalPDF: true,
              localPDFName: file.name,
              createdAt: new Date().toISOString(),
            };

        if (existing) {
          setPublications(prev => prev.map(p => (p.id === targetId ? stubPub : p)));
        } else {
          setPublications(prev => [stubPub, ...prev]);
        }
        setActiveSciFileID(null);
        setDest("all");
        setSelectedPubID(targetId);
        setOpenPdfTabIDs(prev => (prev.includes(targetId) ? prev : [...prev, targetId]));
        setOpenPdfNonce(n => n + 1);
        setInterceptedPdfStatus(null);
        document.title = `${stubPub.title} — Scientifica`;

        // Background enrichment (Crossref/OpenAlex metadata + PDF.js fulltext indexing for Knowledge Graph!)
        if (!existing && (doi || arxivID)) {
          resolveDOIorArxiv(doi || `arXiv:${arxivID}`)
            .then(enriched => {
              if (cancelled) return;
              setPublications(prev =>
                prev.map(p =>
                  p.id === targetId
                    ? {
                        ...p,
                        title: enriched.title || p.title,
                        authors: enriched.authors || p.authors,
                        year: enriched.year ?? p.year,
                        venue: enriched.venue || p.venue,
                        citekey: enriched.citekey || p.citekey,
                        doi: enriched.doi || p.doi,
                        arxivID: enriched.arxivID || p.arxivID,
                        abstractText: enriched.abstractText || p.abstractText,
                        integrityStatus: enriched.integrityStatus,
                        integrityNote: enriched.integrityNote,
                      }
                    : p
                )
              );
              if (enriched.title) document.title = `${enriched.title} — Scientifica`;
            })
            .catch(() => {});
        }

        import("./components/pdf/pdfBackgroundIndex")
          .then(({ extractPdfPagesFromBlob }) => extractPdfPagesFromBlob(file, 60))
          .then(pages => {
            if (cancelled || pages.length === 0) return;
            savePdfFulltext(targetId, pages).catch(() => {});
            setFulltextIndex(prev => [
              { pubID: targetId, updatedAt: new Date().toISOString(), pages },
              ...prev.filter(x => x.pubID !== targetId),
            ]);
          })
          .catch(() => {});
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        const fileHint = rawPdfUrl.startsWith("file://")
          ? ' Enable "Allow access to file URLs" in chrome://extensions for Scientifica to read local file:// PDFs.'
          : "";
        setInterceptedPdfStatus({
          state: "error",
          url: rawPdfUrl,
          message: `${msg}${fileHint}`,
        });
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  // Extension Omnibox (`sci <query | doi | library>`) & Context-Menu Launch Parameters
  useEffect(() => {
    if (!loaded || launchHandledRef.current || typeof window === "undefined") return;
    const launch = parseWorkbenchLaunchParams(window.location.href);
    if (launch.pdfUrl) return;
    if (!launch.action && !launch.q && !launch.resolve) return;
    launchHandledRef.current = true;
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`);

    if (launch.action === "search" && launch.q) {
      setActiveSciFileID(null);
      setDiscoverQuery(launch.q);
      setDest("discover");
      notify(`Searching literature for "${launch.q}"…`);
      return;
    }

    if (launch.resolve) {
      const idToResolve = launch.resolve;
      notify(`Resolving ${idToResolve}…`);
      resolveDOIorArxiv(idToResolve)
        .then(pub => {
          const existing = publications.find(
            p =>
              (pub.doi && p.doi?.toLowerCase() === pub.doi.toLowerCase()) ||
              (pub.arxivID && p.arxivID?.toLowerCase() === pub.arxivID.toLowerCase())
          );
          if (existing) {
            setSelectedPubID(existing.id);
            setDest("all");
            if (existing.hasLocalPDF) {
              setOpenPdfTabIDs(prev => (prev.includes(existing.id) ? prev : [...prev, existing.id]));
              setOpenPdfNonce(n => n + 1);
            } else {
              setClosePdfNonce(n => n + 1);
            }
            notify(`Found "${existing.title.slice(0, 56)}" in your library.`);
            return;
          }
          setPublications(prev => [pub, ...prev]);
          setSelectedPubID(pub.id);
          setDest("all");
          setClosePdfNonce(n => n + 1);
          notify(`Resolved & added "${pub.title.slice(0, 56)}".`);
        })
        .catch(err => {
          notify(`Could not resolve ${idToResolve}: ${err instanceof Error ? err.message : String(err)}`);
        });
      return;
    }

    if (launch.q) {
      setActiveSciFileID(null);
      setDest("all");
      setClosePdfNonce(n => n + 1);
      setLibraryExternalQuery(launch.q);
      notify(`Filtered library by "${launch.q}".`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  // Web Clipper 1-click import via #import=<encodedJSON>
  useEffect(() => {
    if (!loaded || typeof window === "undefined") return;
    if (!window.location.hash.startsWith("#import=")) return;
    const raw = window.location.hash.slice("#import=".length);
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    try {
      const payload = JSON.parse(decodeURIComponent(raw)) as {
        title?: string;
        authors?: string;
        year?: number;
        venue?: string;
        doi?: string;
        arxivID?: string;
        url?: string;
        pdfUrl?: string;
        abstractText?: string;
        tags?: string[];
      };
      const title = (payload.title || "").trim();
      if (!title) return;
      const year = typeof payload.year === "number" && payload.year >= 1800 ? payload.year : new Date().getFullYear();
      const firstAuthor = (payload.authors || "clipped").split(/[,;]/)[0]?.trim().split(/\s+/).pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "clipped";
      const citekey = `${firstAuthor}${year}${title.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 6)}`;
      const newPub: Publication = {
        id: crypto.randomUUID(),
        citekey,
        title,
        authors: (payload.authors || "Unknown Author").trim(),
        year,
        venue: (payload.venue || "Web Clip").trim(),
        doi: payload.doi?.trim() || undefined,
        arxivID: payload.arxivID?.trim() || undefined,
        abstractText: (payload.abstractText || "").trim(),
        tags: Array.isArray(payload.tags) && payload.tags.length > 0 ? payload.tags : ["clipped"],
        isFavorite: false,
        inReadingQueue: true,
        integrityStatus: "unchecked",
        evidence: { researchQuestion: "", method: "", datasetOrCohort: "", keyResult: "", limitations: "" },
        notes: payload.url ? `Clipped from: ${payload.url}${payload.pdfUrl ? `\nPDF: ${payload.pdfUrl}` : ""}` : "",
        hasLocalPDF: false,
        createdAt: new Date().toISOString(),
      };
      setPublications(prev => [newPub, ...prev]);
      setSelectedPubID(newPub.id);
      setDest("all");
      notify(`Clipped "${title.slice(0, 60)}" into your library.`);
    } catch {
      // ignore malformed #import hash
    }
  }, [loaded]);

  // Native Web Platform APIs: Persistent IndexedDB storage, PWA App Shortcuts (?action=), Web Share Target (?share_*) & protocol_handlers
  useEffect(() => {
    if (!loaded || typeof window === "undefined") return;
    void requestPersistentStorage();

    const params = new URLSearchParams(window.location.search);
    const action = (params.get("action") || "").trim().toLowerCase();
    const shared = parseWebShareTargetParams(window.location.search);
    const proto = (params.get("protocol") || "").trim();

    if (action || shared || proto) {
      window.history.replaceState(null, "", window.location.pathname);
    }
    if (action === "search") setDest("discover");
    else if (action === "sync") setSyncModalOpen(true);
    else if (action === "prisma") setDest("prisma");
    else if (action === "eln") setDest("eln");

    if (proto) {
      const parsed = parseSyncPairingInput(proto.replace(/^web\+scientifica:/i, "scientifica:"));
      if (parsed) {
        const cfg: SyncVaultConfig = {
          vaultId: parsed.vaultId,
          vaultName: "Personal Research Vault",
          syncSecret: parsed.syncSecret,
          serverUrl: parsed.serverUrl,
          deviceId: getOrCreateWebDeviceId(),
          deviceName: detectWebDeviceName(),
          lastRevision: 0,
          autoSyncEnabled: true,
          e2eeEnabled: parsed.e2eeEnabled,
        };
        setSyncConfig(cfg);
        saveSyncVaultConfig(cfg);
        void performWorkspaceSync(cfg, false);
      }
    }

    if (shared) {
      const year = new Date().getFullYear();
      const slug = shared.title.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "shared";
      const newPub: Publication = {
        id: crypto.randomUUID(),
        citekey: `share${year}${slug}`,
        title: shared.title,
        authors: "Shared via OS Share Sheet",
        year,
        venue: shared.arxivID ? "arXiv" : "Web Share",
        doi: shared.doi,
        arxivID: shared.arxivID,
        abstractText: "",
        tags: ["shared"],
        isFavorite: false,
        inReadingQueue: true,
        integrityStatus: "unchecked",
        evidence: { researchQuestion: "", method: "", datasetOrCohort: "", keyResult: "", limitations: "" },
        notes: shared.notes,
        hasLocalPDF: false,
        createdAt: new Date().toISOString(),
      };
      setPublications(prev => [newPub, ...prev]);
      setSelectedPubID(newPub.id);
      setDest("all");
      notify(`Saved shared paper "${shared.title.slice(0, 54)}" to Reading Queue.`);
    }
  }, [loaded]);

  // Keep OS PWA App Icon Badge synced with Reading Queue count
  useEffect(() => {
    if (!loaded) return;
    const queueCount = publications.filter(p => p.inReadingQueue).length;
    void updateAppBadge(queueCount);
  }, [loaded, publications]);

  // Track online/offline state + PWA install prompt + automatic reconnect/focus sync
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      if (syncConfig && syncConfig.autoSyncEnabled !== false) {
        void performWorkspaceSync(undefined, true);
      }
    };
    const onOffline = () => setIsOnline(false);
    const onVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        syncConfig &&
        syncConfig.autoSyncEnabled !== false &&
        Date.now() - lastAutoSyncAtRef.current > 60_000
      ) {
        void performWorkspaceSync(undefined, true);
      }
    };
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPromptEvent(
        e as unknown as { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
      );
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
    };
  }, [syncConfig, performWorkspaceSync]);

  // Debounced background auto-sync (~3.5s after local edits when connected & online)
  useEffect(() => {
    if (!loaded || storageReadFailed || !syncConfig || syncConfig.autoSyncEnabled === false || !isOnline) return;
    if (suppressNextAutoSyncRef.current) {
      suppressNextAutoSyncRef.current = false;
      return;
    }
    if (autoSyncTimerRef.current !== null) window.clearTimeout(autoSyncTimerRef.current);
    autoSyncTimerRef.current = window.setTimeout(() => {
      autoSyncTimerRef.current = null;
      void performWorkspaceSync(undefined, true);
    }, 3500);
    return () => {
      if (autoSyncTimerRef.current !== null) {
        window.clearTimeout(autoSyncTimerRef.current);
        autoSyncTimerRef.current = null;
      }
    };
  }, [loaded, storageReadFailed, syncConfig?.vaultId, syncConfig?.autoSyncEnabled, isOnline, publications, collections, highlights, savedSearches, screeningRecords, labEntries, rebuttalProjects]);

  const openFilesFromOS = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const imageQueue: Array<{ name: string; bytes: Uint8Array; mime: string }> = [];

      for (const file of files) {
        const { kind } = detectScientificFileKind(file.name);
        if (kind === "pdf") {
          const baseTitle = file.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim() || "Local PDF";
          const newId = crypto.randomUUID();
          const citeBase = `${baseTitle.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 18) || "localpdf"}${new Date().getFullYear()}`;
          const newPub: Publication = {
            id: newId,
            citekey: citeBase,
            title: baseTitle,
            authors: "Local PDF",
            year: new Date().getFullYear(),
            venue: "Local Document",
            abstractText: "",
            tags: ["local-pdf"],
            isFavorite: false,
            inReadingQueue: false,
            integrityStatus: "unchecked",
            hasLocalPDF: true,
            localPDFName: file.name,
            evidence: { researchQuestion: "", method: "", datasetOrCohort: "", keyResult: "", limitations: "" },
            notes: "",
            createdAt: new Date().toISOString(),
          };
          try {
            await savePDFBlob(newId, file);
          } catch (err) {
            notify(`Could not save PDF '${file.name}' locally: ${err instanceof Error ? err.message : String(err)}`);
            continue;
          }
          setPublications(prev => {
            const used = new Set(prev.map(p => p.citekey.toLowerCase()));
            let uniqueKey = newPub.citekey;
            let suffix = 2;
            while (used.has(uniqueKey.toLowerCase())) {
              uniqueKey = `${newPub.citekey}_${suffix++}`;
            }
            return [{ ...newPub, citekey: uniqueKey }, ...prev];
          });
          setSelectedPubID(newId);
          setOpenPdfTabIDs(prev => (prev.includes(newId) ? prev : [...prev, newId]));
          setActiveSciFileID(null);
          setDest("all");
          setOpenPdfNonce(n => n + 1);
          notify(`Opened PDF '${file.name}' natively in PDF Studio.`);
        } else if (kind === "image") {
          imageQueue.push({
            name: file.name,
            bytes: new Uint8Array(await file.arrayBuffer()),
            mime: file.type,
          });
        } else if (kind === "bibliography") {
          const text = await file.text();
          const lower = file.name.toLowerCase();
          const parsed =
            lower.endsWith(".ris") || lower.endsWith(".enw") || lower.endsWith(".nbib")
              ? parseRIS(text)
              : lower.endsWith(".csljson") || lower.endsWith(".json")
                ? parseCSLJSON(text)
                : parseBibTeX(text);
          if (parsed.length > 0) {
            setPublications(prev => {
              const used = new Set(prev.map(p => p.citekey.toLowerCase()));
              const deduped = parsed.map(p => {
                let ck = p.citekey || `ref${p.year || new Date().getFullYear()}`;
                let n = 2;
                while (used.has(ck.toLowerCase())) ck = `${p.citekey || "ref"}_${n++}`;
                used.add(ck.toLowerCase());
                return ck === p.citekey ? p : { ...p, citekey: ck };
              });
              return [...deduped, ...prev];
            });
            setSelectedPubID(parsed[0].id);
            setActiveSciFileID(null);
            setDest("all");
            notify(`Imported ${parsed.length} reference(s) from ${file.name}.`);
          } else {
            const parsedDoc = parseScientificFileContent(file.name, text, file.size);
            setOpenSciFiles(prev => [...prev, parsedDoc]);
            setActiveSciFileID(parsedDoc.id);
          }
        } else if (file.name.toLowerCase().endsWith(".xfdf")) {
          const text = await file.text();
          const imported = importAnnotationsXfdf(text);
          if (imported.length > 0 && selectedPubID) {
            const existing = loadPageAnnotations(selectedPubID);
            savePageAnnotations(selectedPubID, [...existing, ...imported]);
            setReaderStorageNonce(n => n + 1);
            setActiveSciFileID(null);
            setDest("all");
            notify(`Imported ${imported.length} XFDF annotation(s) onto active paper.`);
          } else {
            const parsedDoc = parseScientificFileContent(file.name, text, file.size);
            setOpenSciFiles(prev => [...prev, parsedDoc]);
            setActiveSciFileID(parsedDoc.id);
            notify(
              imported.length === 0
                ? `Opened ${file.name} (0 XFDF annotations detected).`
                : `Opened ${file.name} — select a PDF first to attach ${imported.length} XFDF marks.`
            );
          }
        } else {
          const text = await file.text();
          const parsedDoc = parseScientificFileContent(file.name, text, file.size);
          setOpenSciFiles(prev => [...prev, parsedDoc]);
          setActiveSciFileID(parsedDoc.id);
          notify(`Opened ${file.name} (${parsedDoc.summary}).`);
        }
      }

      if (imageQueue.length > 0) {
        try {
          const { createPdfFromImages } = await import("./components/pdf/pdfExporter");
          const pdfBytes = await createPdfFromImages(imageQueue);
          const copy = new Uint8Array(pdfBytes.byteLength);
          copy.set(pdfBytes);
          const pdfName = `${imageQueue[0].name.replace(/\.[^.]+$/, "")}.pdf`;
          const pdfFile = new File([copy.buffer], pdfName, { type: "application/pdf" });
          const newId = crypto.randomUUID();
          const newPub: Publication = {
            id: newId,
            citekey: `img${new Date().getFullYear()}`,
            title: imageQueue.length === 1 ? imageQueue[0].name : `${imageQueue.length} Combined Figures`,
            authors: "Converted from Image",
            year: new Date().getFullYear(),
            venue: "Image → PDF",
            abstractText: "",
            tags: ["image-pdf"],
            isFavorite: false,
            inReadingQueue: false,
            integrityStatus: "unchecked",
            hasLocalPDF: true,
            localPDFName: pdfName,
            evidence: { researchQuestion: "", method: "", datasetOrCohort: "", keyResult: "", limitations: "" },
            notes: "",
            createdAt: new Date().toISOString(),
          };
          await savePDFBlob(newId, pdfFile);
          setPublications(prev => {
            const used = new Set(prev.map(p => p.citekey.toLowerCase()));
            let uniqueKey = newPub.citekey;
            let suffix = 2;
            while (used.has(uniqueKey.toLowerCase())) {
              uniqueKey = `${newPub.citekey}_${suffix++}`;
            }
            return [{ ...newPub, citekey: uniqueKey }, ...prev];
          });
          setSelectedPubID(newId);
          setOpenPdfTabIDs(prev => (prev.includes(newId) ? prev : [...prev, newId]));
          setActiveSciFileID(null);
          setDest("all");
          setOpenPdfNonce(n => n + 1);
          notify(`Converted ${imageQueue.length} image(s) to PDF '${pdfName}' locally.`);
        } catch (err) {
          notify(`Image → PDF failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    },
    []
  );

  // Native OS PWA File Handling API (window.launchQueue — macOS / Windows / ChromeOS / Linux)
  useEffect(() => {
    const w = window as unknown as {
      launchQueue?: { setConsumer: (fn: (params: { files?: Array<{ getFile: () => Promise<File> }> }) => void) => void };
    };
    if (w.launchQueue?.setConsumer) {
      w.launchQueue.setConsumer(async launchParams => {
        if (!launchParams?.files || launchParams.files.length === 0) return;
        const files: File[] = [];
        for (const handle of launchParams.files) {
          try {
            files.push(await handle.getFile());
          } catch {
            // ignore unreadable handle
          }
        }
        if (files.length > 0) void openFilesFromOS(files);
      });
    }
  }, [openFilesFromOS]);

  // Keep active PDF publications pinned in the multi-document tab bar automatically
  useEffect(() => {
    if (readingPdf && selectedPubID) {
      setOpenPdfTabIDs(prev => (prev.includes(selectedPubID) ? prev : [...prev, selectedPubID]));
    }
  }, [readingPdf, selectedPubID]);

  const selectDestination = (next: NavDest) => {
    setActiveSciFileID(null);
    setDest(next);
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  };

  const handleReadingPdfChange = useCallback((isPdf: boolean) => {
    setReadingPdf(isPdf);
    if (isPdf) setSidebarOpen(false);
  }, []);

  const handleAddPublicationsBatch = (added: Publication[]) => {
    if (added.length === 0) return;
    setPublications(prev => {
      const used = new Set(prev.map(p => p.citekey.toLowerCase()));
      const deduped = added.map(p => {
        let ck = p.citekey || `ref${p.year || new Date().getFullYear()}`;
        let n = 2;
        while (used.has(ck.toLowerCase())) ck = `${p.citekey || "ref"}_${n++}`;
        used.add(ck.toLowerCase());
        return ck === p.citekey ? p : { ...p, citekey: ck };
      });
      return [...deduped, ...prev];
    });
    setSelectedPubID(added[0].id);
    setActiveSciFileID(null);
    setDest("all");
  };

  const handleMergeDuplicates = async (merged: Publication, removedIDs: string[]) => {
    const removedSet = new Set(removedIDs);
    const existingPrimary = publications.find(p => p.id === merged.id);
    let finalMerged = merged;
    if (!existingPrimary?.hasLocalPDF) {
      const donorID = removedIDs.find(rid => publications.find(p => p.id === rid)?.hasLocalPDF);
      if (donorID) {
        const copied = await copyPDFBlob(donorID, merged.id);
        if (!copied) {
          finalMerged = { ...merged, hasLocalPDF: false, localPDFName: undefined };
        }
      }
    }
    await Promise.all(removedIDs.map(rid => deletePDFBlob(rid)));

    // Merge & deduplicate reciprocal relatedIDs across removed publications
    const donorRelated = publications
      .filter(p => removedSet.has(p.id))
      .flatMap(p => p.relatedIDs ?? []);
    const mergedRelated = Array.from(
      new Set([...(finalMerged.relatedIDs ?? []), ...donorRelated].filter(id => id !== finalMerged.id && !removedSet.has(id)))
    );
    finalMerged = { ...finalMerged, relatedIDs: mergedRelated.length > 0 ? mergedRelated : undefined };

    setPublications(prev =>
      prev
        .filter(p => !removedSet.has(p.id))
        .map(p => {
          if (p.id === finalMerged.id) return finalMerged;
          if (p.relatedIDs?.some(rid => removedSet.has(rid))) {
            const nextRel = Array.from(
              new Set(p.relatedIDs.map(rid => (removedSet.has(rid) ? finalMerged.id : rid)).filter(rid => rid !== p.id))
            );
            return { ...p, relatedIDs: nextRel };
          }
          return p;
        })
    );
    for (const rid of removedIDs) {
      mergePublicationReaderStorage(finalMerged.id, rid);
      deletePdfFulltext(rid).catch(() => {});
    }
    setReaderStorageNonce(n => n + 1);
    setFulltextIndex(prev => {
      const hasPrimary = prev.some(f => f.pubID === finalMerged.id);
      if (hasPrimary) return prev.filter(f => !removedSet.has(f.pubID));
      let promoted = false;
      return prev
        .map(f => {
          if (!promoted && removedSet.has(f.pubID)) {
            promoted = true;
            return { ...f, pubID: finalMerged.id };
          }
          return f;
        })
        .filter(f => !removedSet.has(f.pubID));
    });
    setOpenPdfTabIDs(prev => {
      const mapped = prev.map(id => (removedSet.has(id) ? finalMerged.id : id));
      return Array.from(new Set(mapped));
    });
    setSelectedPubID(prev => (prev && removedSet.has(prev) ? finalMerged.id : prev));
    setHighlights(prev =>
      prev.map(h => (removedSet.has(h.publicationID) ? { ...h, publicationID: finalMerged.id } : h))
    );
    setCollections(prev =>
      prev.map(c => {
        const hadRemoved = c.publicationIDs.some(pid => removedSet.has(pid));
        const filtered = c.publicationIDs.filter(pid => !removedSet.has(pid));
        if (hadRemoved && !filtered.includes(finalMerged.id)) filtered.push(finalMerged.id);
        return { ...c, publicationIDs: filtered };
      })
    );
    // Preserve & union all reviewer votes when collapsing PRISMA screening records
    setScreeningRecords(prev => {
      const mergedRecs: ScreeningRecord[] = [];
      let combined: ScreeningRecord | null = null;
      for (const r of prev) {
        if (r.publicationID === finalMerged.id || removedSet.has(r.publicationID)) {
          if (!combined) {
            combined = { ...r, publicationID: finalMerged.id, votes: [...r.votes] };
          } else {
            const seenVotes = new Set(combined.votes.map(v => `${v.reviewerName}::${v.id}`));
            for (const v of r.votes) {
              if (!seenVotes.has(`${v.reviewerName}::${v.id}`)) {
                combined.votes.push(v);
              }
            }
          }
        } else {
          mergedRecs.push(r);
        }
      }
      if (combined) mergedRecs.push(combined);
      return mergedRecs;
    });
  };

  const handleCreateCollection = () => {
    const name = newCollectionName.trim();
    if (!name) return;
    const col: UserCollection = {
      id: crypto.randomUUID(),
      name,
      publicationIDs: selectedPubID ? [selectedPubID] : [],
      createdAt: new Date().toISOString(),
    };
    setCollections(prev => [...prev, col]);
    setNewCollectionName("");
    setAddingCollection(false);
    setActiveSciFileID(null);
    setDest(`col:${col.id}`);
    notify(`Created collection '${name}'.`);
  };

  const currentBreadcrumb = (() => {
    if (dest.startsWith("col:")) {
      const col = collections.find(c => c.id === dest.slice(4));
      return `Collection / ${col?.name ?? "Custom"}`;
    }
    const labels: Record<string, string> = {
      discover: "Discover / Find & Download Papers",
      all: "Library / All Papers",
      favorites: "Library / Favorites",
      queue: "Library / Reading Queue",
      graph: "Library / Obsidian Knowledge Graph",
      prisma: "Studio / PRISMA 2020 Review",
      eln: "Studio / Lab Notebook (SHA-256)",
      stats: "Studio / Biostatistics & Forest Plots",
      rebuttal: "Studio / Peer Review & Rebuttals",
      scholarly: "Studio / Citations, Manuscript & Duplicates",
      collab: "Studio / Lab Rooms & Packs",
      toolkit: "Studio / Scientific Toolkit",
    };
    return labels[dest] ?? "Scientifica";
  })();

  const isLibraryView = dest === "all" || dest === "favorites" || dest === "queue" || dest.startsWith("col:");

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between overflow-y-auto p-2.5 text-xs">
      <div>
        {/* Brand Header + Collapse inside Left Sidebar (frees +44px vertical PDF reading height!) */}
        <div className="mb-2.5 flex items-center justify-between gap-1 px-1">
          <a
            href="https://scientifica.aulenor.com"
            className="inline-flex min-w-0 items-center gap-1.5 text-[var(--ink)] no-underline hover:text-[var(--ink)]"
            title="Scientifica Manual & Index"
          >
            <span
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] bg-[#eb1000] font-sans text-[11px] font-bold tracking-tight text-white"
              aria-hidden="true"
            >
              S
            </span>
            <span className="truncate text-[14px] font-bold tracking-[-0.015em]">Scientifica</span>
            <span className="font-mono text-[10px] font-medium text-[var(--muted)]">v7.9</span>
          </a>
          <button
            onClick={() => setSidebarOpen(false)}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            aria-label="Collapse sidebar"
            title="Collapse sidebar to slim icon rail"
          >
            <PanelLeft className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* ⌘K Omni Search + Quick Capture Buttons */}
        <button
          type="button"
          onClick={() => {
            setPaletteOpen(true);
            if (typeof window !== "undefined" && window.innerWidth < 768) setSidebarOpen(false);
          }}
          className="mb-2 flex h-7 w-full items-center justify-between gap-1.5 rounded border border-[var(--border)] bg-[var(--bg)] px-2 text-[11.5px] text-[var(--muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
          title="Search papers, units, formulas, GRIM / GRIMMER (⌘K)"
        >
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            <Search className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Search &amp; Calc…</span>
          </span>
          <kbd className="rounded border border-[var(--border)] bg-[var(--surface-alt)] px-1 py-px font-mono text-[9.5px] text-[var(--muted)]">
            ⌘K
          </kbd>
        </button>

        <div className="mb-3 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => universalFileInputRef.current?.click()}
            className="inline-flex h-7 items-center justify-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 text-[11px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
            title="Open any local PDF or scientific file (⌘O)"
          >
            <FolderOpen className="h-3 w-3 text-[var(--pdf-red)]" />
            <span>Open</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAddDOI(true)}
            className="inline-flex h-7 items-center justify-center gap-1 rounded bg-[var(--accent)] px-2 text-[11px] font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
            title="Import publication by DOI, arXiv ID, or PMID"
          >
            <Plus className="h-3 w-3" />
            <span>Add DOI</span>
          </button>
        </div>

        {!isOnline && (
          <div className="mb-2 flex items-center gap-1.5 rounded bg-[var(--warn-subtle)] px-2 py-1 font-mono text-[10px] font-medium text-[var(--warn)]">
            <WifiOff className="h-3 w-3 shrink-0" />
            <span>Offline · Local IndexedDB</span>
          </div>
        )}

        <div className="mb-1 flex items-center justify-between px-2 pt-1">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-[var(--muted)]">
            Library
          </span>
        </div>
        <SideItem
          icon={<Globe className="h-3.5 w-3.5 text-[var(--accent)]" />}
          label="Find Papers"
          active={dest === "discover"}
          onClick={() => selectDestination("discover")}
        />
        <SideItem
          icon={<BookOpen className="h-3.5 w-3.5" />}
          label="All Papers"
          count={publications.length}
          active={dest === "all" && !readingPdf && !activeSciFileID}
          onClick={() => {
            selectDestination("all");
            setClosePdfNonce(n => n + 1);
          }}
        />
        <SideItem
          icon={<Star className="h-3.5 w-3.5" />}
          label="Favorites"
          count={publications.filter(p => p.isFavorite).length}
          active={dest === "favorites"}
          onClick={() => selectDestination("favorites")}
        />
        <SideItem
          icon={<Bookmark className="h-3.5 w-3.5" />}
          label="Reading Queue"
          count={publications.filter(p => p.inReadingQueue).length}
          active={dest === "queue"}
          onClick={() => selectDestination("queue")}
        />
        <SideItem
          icon={<Network className="h-3.5 w-3.5 text-[#7a3ff2] dark:text-[#a580ff]" />}
          label="Knowledge Graph"
          count={publications.length}
          active={dest === "graph"}
          onClick={() => selectDestination("graph")}
        />

        {/* Collections */}
        <div className="mb-1.5 mt-4 flex items-center justify-between px-2">
          <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[var(--muted)]">
            Collections
          </span>
          <button
            onClick={() => setAddingCollection(v => !v)}
            className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            title="New Collection"
            aria-label="New Collection"
          >
            <Plus className="h-3 w-3" />
          </button>
        </div>
        {addingCollection && (
          <div className="mb-1.5 flex gap-1 px-1.5">
            <input
              autoFocus
              value={newCollectionName}
              onChange={e => setNewCollectionName(e.target.value)}
              onKeyDown={e => {
                if (e.key === "Enter") handleCreateCollection();
                if (e.key === "Escape") setAddingCollection(false);
              }}
              placeholder="Collection name"
              className="h-7 min-w-0 flex-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 text-[11px] outline-none focus:border-[var(--accent)]"
            />
            <button
              onClick={handleCreateCollection}
              className="h-7 rounded bg-[var(--accent)] px-2 text-[11px] font-medium text-white"
            >
              Add
            </button>
          </div>
        )}
        {collections.map(col => (
          <div key={col.id} className="group flex items-center">
            <div className="min-w-0 flex-1">
              <SideItem
                icon={<Folder className="h-3.5 w-3.5" />}
                label={col.name}
                count={col.publicationIDs.length}
                active={dest === `col:${col.id}`}
                onClick={() => selectDestination(`col:${col.id}`)}
              />
            </div>
            <button
              onClick={() => {
                setCollections(prev => prev.filter(c => c.id !== col.id));
                if (dest === `col:${col.id}`) setDest("all");
                notify(`Deleted collection '${col.name}'.`);
              }}
              className="ml-0.5 hidden h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--muted)] hover:text-[var(--danger)] group-hover:inline-flex"
              aria-label={`Delete ${col.name}`}
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))}

        <div className="mb-1.5 mt-5 px-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[var(--muted)]">
          Research Studio
        </div>
        <SideItem
          icon={<CheckSquare className="h-3.5 w-3.5" />}
          label="PRISMA Review"
          count={screeningRecords.length}
          active={dest === "prisma"}
          onClick={() => selectDestination("prisma")}
        />
        <SideItem
          icon={<FlaskConical className="h-3.5 w-3.5" />}
          label="Lab Notebook"
          count={labEntries.length}
          active={dest === "eln"}
          onClick={() => selectDestination("eln")}
        />
        <SideItem
          icon={<BarChart3 className="h-3.5 w-3.5" />}
          label="Biostatistics"
          active={dest === "stats"}
          onClick={() => selectDestination("stats")}
        />
        <SideItem
          icon={<MessageSquareText className="h-3.5 w-3.5" />}
          label="Peer Review"
          count={rebuttalProjects.length}
          active={dest === "rebuttal"}
          onClick={() => selectDestination("rebuttal")}
        />
        <SideItem
          icon={<FileSearch className="h-3.5 w-3.5" />}
          label="Citations & Audit"
          active={dest === "scholarly"}
          onClick={() => selectDestination("scholarly")}
        />
        <SideItem
          icon={<Users className="h-3.5 w-3.5" />}
          label="Lab Rooms"
          count={labRooms.length}
          active={dest === "collab"}
          onClick={() => selectDestination("collab")}
        />
        <SideItem
          icon={<Wrench className="h-3.5 w-3.5" />}
          label="Calculators & Tables"
          active={dest === "toolkit"}
          onClick={() => selectDestination("toolkit")}
        />
      </div>

      <div className="mt-4 space-y-1.5 border-t border-[var(--border)] pt-2.5">
        {installPromptEvent && (
          <button
            type="button"
            onClick={async () => {
              try {
                await installPromptEvent.prompt();
                const choice = await installPromptEvent.userChoice;
                if (choice.outcome === "accepted") {
                  notify("Installing Scientifica as a standalone offline app.");
                }
              } catch {
                // ignore
              } finally {
                setInstallPromptEvent(null);
              }
            }}
            className="flex h-7 w-full items-center justify-between rounded border border-[var(--accent)]/40 bg-[var(--accent-subtle)] px-2 text-left text-[11px] font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white"
          >
            <span>Install Desktop App</span>
            <Download className="h-3 w-3 shrink-0" />
          </button>
        )}

        <button
          type="button"
          onClick={() => setSyncModalOpen(true)}
          className="flex h-7 w-full items-center justify-between rounded px-2 text-[11.5px] font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
          title={syncConfig ? `Cross-Device Sync (${syncConfig.vaultName} · rev ${syncConfig.lastRevision})` : "Set up Cross-Device Sync"}
        >
          <span className="inline-flex items-center gap-1.5 truncate">
            <Cloud className={`h-3.5 w-3.5 shrink-0 ${syncConfig ? "text-[var(--ok)]" : "text-[var(--muted)]"} ${syncingNow ? "animate-pulse" : ""}`} />
            <span className="truncate">{syncConfig ? `Sync · r${syncConfig.lastRevision}` : "Cross-Device Sync"}</span>
          </span>
          {syncConfig && <span className="h-1.5 w-1.5 rounded-full bg-[var(--ok)]" />}
        </button>

        <div className="flex items-center justify-between gap-1 pt-0.5">
          <div className="relative flex-1" ref={authMenuRef}>
            <button
              type="button"
              onClick={() => setAuthMenuOpen(o => !o)}
              aria-expanded={authMenuOpen}
              aria-haspopup="menu"
              className="flex h-7 w-full items-center gap-1.5 rounded px-2 text-left text-[11.5px] font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            >
              {auth.authenticated ? (
                <>
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ok)]" />
                  <span className="truncate">{auth.user?.name?.split(" ")[0] ?? "Account"}</span>
                </>
              ) : (
                <span className="truncate">Sign In / 2FA</span>
              )}
            </button>
            {authMenuOpen && (
              <div
                role="menu"
                className="absolute bottom-[calc(100%+6px)] left-0 z-50 w-60 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1.5 text-xs shadow-xl"
              >
                {auth.authenticated ? (
                  <div className="space-y-1">
                    <div className="border-b border-[var(--border)] px-2.5 py-2">
                      <div className="font-semibold text-[var(--ink)]">{auth.user?.name}</div>
                      <div className="truncate font-mono text-[11px] text-[var(--muted)]">{auth.user?.email}</div>
                      <div className="mt-1.5 flex items-center justify-between rounded bg-[var(--surface-alt)] px-2 py-1 text-[10.5px]">
                        <span className="text-[var(--muted)]">Two-factor auth</span>
                        <span className={`font-mono font-medium ${auth.user?.totpEnabled ? "text-[var(--ok)]" : "text-[var(--muted)]"}`}>
                          {auth.user?.totpEnabled ? "Enabled" : "Off"}
                        </span>
                      </div>
                    </div>
                    <a
                      href={securityHubURL()}
                      className="flex h-8 items-center gap-2 rounded px-2.5 font-medium text-[var(--ink)] no-underline hover:bg-[var(--surface-alt)]"
                    >
                      <Shield className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>Set up / Manage 2FA</span>
                    </a>
                    <button
                      onClick={async () => {
                        await logoutAulenor();
                        setAuth({ authenticated: false });
                        setAuthMenuOpen(false);
                        notify("Signed out of Aulenor SSO.");
                      }}
                      className="flex h-8 w-full items-center gap-2 rounded px-2.5 text-left font-medium text-[var(--danger)] hover:bg-[var(--danger-subtle)]"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div className="px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--muted)]">
                      Optional Aulenor SSO for cross-device sync &amp; 2FA. Local mode needs no account.
                    </div>
                    <button onClick={() => startAulenorOAuth("google")} className="flex h-8 w-full items-center rounded px-2.5 text-left font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)]">Continue with Google</button>
                    <button onClick={() => startAulenorOAuth("github")} className="flex h-8 w-full items-center rounded px-2.5 text-left font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)]">Continue with GitHub</button>
                    <button onClick={() => startAulenorOAuth("apple")} className="flex h-8 w-full items-center rounded px-2.5 text-left font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)]">Continue with Apple</button>
                    <div className="border-t border-[var(--border)] pt-1">
                      <a href={securityHubURL()} className="flex h-7 items-center gap-1.5 rounded px-2.5 text-[11px] text-[var(--muted)] no-underline hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]">
                        <Shield className="h-3 w-3 text-[var(--accent)]" />
                        <span>Aulenor Security Hub</span>
                      </a>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setDark(d => !d)}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-[var(--muted)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            aria-label="Toggle color theme"
            title={dark ? "Switch to light mode" : "Switch to dark mode"}
          >
            {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
          <a
            href="https://scientifica.aulenor.com/docs.html"
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-7 items-center rounded px-1.5 font-mono text-[10.5px] text-[var(--muted)] no-underline hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            title="Scientifica Documentation"
          >
            Docs
          </a>
        </div>
      </div>
    </div>
  );

  return (
    <div
      className="relative flex h-dvh flex-col overflow-hidden bg-[var(--bg)] text-[var(--ink)]"
      onDragOver={e => {
        if (e.dataTransfer?.types?.includes("Files")) {
          e.preventDefault();
          setGlobalFileDrag(true);
        }
      }}
      onDragLeave={e => {
        if (e.currentTarget === e.target) setGlobalFileDrag(false);
      }}
      onDrop={e => {
        if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          setGlobalFileDrag(false);
          void openFilesFromOS(Array.from(e.dataTransfer.files));
        }
      }}
    >
      <input
        ref={universalFileInputRef}
        type="file"
        multiple
        accept={ALL_SCIENTIFIC_ACCEPT}
        className="hidden"
        aria-label="Open PDF or scientific file"
        onChange={e => {
          const picked = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = "";
          if (picked.length > 0) void openFilesFromOS(picked);
        }}
      />

      {globalFileDrag && (
        <div
          onDragOver={e => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onDragLeave={e => {
            if (e.currentTarget === e.target) setGlobalFileDrag(false);
          }}
          onDrop={e => {
            e.preventDefault();
            e.stopPropagation();
            setGlobalFileDrag(false);
            if (e.dataTransfer?.files?.length) void openFilesFromOS(Array.from(e.dataTransfer.files));
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg)]/90 backdrop-blur-[2px]"
        >
          <div className="max-w-md rounded border-2 border-dashed border-[var(--accent)] bg-[var(--surface)] px-8 py-7 text-center shadow-xl">
            <FolderOpen className="mx-auto h-7 w-7 text-[var(--accent)]" />
            <p className="mt-2 font-serif text-base font-semibold text-[var(--ink)]">
              Drop any PDF or Scientific File
            </p>
            <p className="mt-1 font-mono text-[11px] text-[var(--muted)]">
              .pdf · .ipynb · .csv/.tsv · .fasta/.fastq · .pdb/.cif · .sdf/.mol · .tex/.qmd/.typ · .bib/.ris · .png/.jpg → PDF
            </p>
          </div>
        </div>
      )}
      {/* Main Workspace Shell: Left Sidebar / Slim 44px Icon Rail + Full-Height Right Workspace (ZERO top app header bar!) */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Expanded Desktop Left Sidebar */}
        {sidebarOpen ? (
          <nav
            aria-label="Primary navigation"
            className="hidden w-56 shrink-0 border-r border-[var(--border)] bg-[var(--panel-bg)] md:block"
          >
            {sidebarContent}
          </nav>
        ) : (
          /* Collapsed Slim 44px Desktop Icon Rail (Adobe / Zotero / VS Code style — maximizes PDF space!) */
          <nav
            aria-label="Collapsed navigation rail"
            className="hidden w-11 shrink-0 flex-col items-center justify-between border-r border-[var(--border)] bg-[var(--panel-bg)] py-2 md:flex"
          >
            <div className="flex flex-col items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                title="Expand Scientifica Sidebar"
                aria-label="Toggle navigation rail"
                aria-expanded={false}
                className="inline-flex h-7 w-7 items-center justify-center rounded-[5px] bg-[#eb1000] font-sans text-[12px] font-bold text-white shadow-xs transition-transform hover:scale-[1.03]"
              >
                S
              </button>
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                title="Search papers, units, formulas, GRIM / GRIMMER (⌘K)"
                aria-label="Open command palette"
                className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
              >
                <Search className="h-4 w-4" />
              </button>
              <span className="my-0.5 h-px w-5 bg-[var(--border)]" aria-hidden="true" />
              <button
                type="button"
                onClick={() => {
                  selectDestination("all");
                  setClosePdfNonce(n => n + 1);
                }}
                title="Library (All Papers)"
                className={`inline-flex h-7 w-7 items-center justify-center rounded transition-colors ${
                  isLibraryView && !readingPdf && !activeSciFileID
                    ? "bg-[var(--accent-subtle)] text-[var(--accent)]"
                    : "text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
                }`}
              >
                <BookOpen className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => selectDestination("discover")}
                title="Find Papers (OpenAlex, Crossref, arXiv & PubMed)"
                className={`inline-flex h-7 w-7 items-center justify-center rounded transition-colors ${
                  dest === "discover"
                    ? "bg-[var(--accent-subtle)] text-[var(--accent)]"
                    : "text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
                }`}
              >
                <Globe className="h-4 w-4 text-[var(--accent)]" />
              </button>
              <button
                type="button"
                onClick={() => selectDestination("graph")}
                title="Obsidian-Style Knowledge Graph"
                className={`inline-flex h-7 w-7 items-center justify-center rounded transition-colors ${
                  dest === "graph"
                    ? "bg-[#7a3ff2]/15 text-[#7a3ff2] dark:text-[#a580ff]"
                    : "text-[#7a3ff2]/80 hover:bg-[var(--surface-alt)] hover:text-[#7a3ff2] dark:text-[#a580ff]"
                }`}
              >
                <Network className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => universalFileInputRef.current?.click()}
                title="Open PDF or Scientific File (⌘O)"
                className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
              >
                <FolderOpen className="h-4 w-4 text-[var(--pdf-red)]" />
              </button>
              <button
                type="button"
                onClick={() => setShowAddDOI(true)}
                title="Import by DOI / arXiv ID"
                className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--accent)]"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-col items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSyncModalOpen(true)}
                title={syncConfig ? `Sync · rev ${syncConfig.lastRevision}` : "Cross-Device Sync"}
                className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
              >
                <Cloud className={`h-4 w-4 ${syncConfig ? "text-[var(--ok)]" : ""} ${syncingNow ? "animate-pulse" : ""}`} />
              </button>
              <button
                type="button"
                onClick={() => setDark(d => !d)}
                aria-label="Toggle color theme"
                title={dark ? "Switch to light mode" : "Switch to dark mode"}
                className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
              >
                {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                title={auth.authenticated ? `${auth.user?.name} (click to open sidebar)` : "Sign In / Settings"}
                className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
              >
                {auth.authenticated ? (
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--ok-subtle)] font-mono text-[10px] font-bold text-[var(--ok)]">
                    {(auth.user?.name?.[0] ?? "A").toUpperCase()}
                  </span>
                ) : (
                  <PanelLeft className="h-4 w-4" />
                )}
              </button>
            </div>
          </nav>
        )}

        {/* Mobile Drawer Sidebar */}
        {sidebarOpen && (
          <div className="fixed inset-0 z-40 flex md:hidden">
            <div className="fixed inset-0 bg-black/40" onClick={() => setSidebarOpen(false)} aria-hidden="true" />
            <nav
              aria-label="Mobile navigation"
              className="relative z-10 flex w-64 max-w-[82vw] flex-col border-r border-[var(--border)] bg-[var(--panel-bg)] shadow-xl"
            >
              {sidebarContent}
            </nav>
          </div>
        )}

        {/* Right Full-Height Column: Real Native Browser/Zotero Document Tabs + Content */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* True Seamless Chrome / Acrobat Pro Document Tab Strip */}
          <div
            role="tablist"
            aria-label="Open documents and views"
            className="sci-tab-strip no-scrollbar flex h-[36px] shrink-0 items-end gap-1 overflow-x-auto overflow-y-hidden px-2 pt-1.5 text-[11.5px]"
          >
            {/* Mobile Sidebar Trigger */}
            <button
              type="button"
              onClick={() => setSidebarOpen(s => !s)}
              aria-label="Toggle navigation rail"
              className="mb-1.5 mr-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--ink-2)] hover:bg-[var(--bg)]/70 md:hidden"
            >
              <PanelLeft className="h-3.5 w-3.5" />
            </button>

            {/* Pinned Library / Home Tab (⌘1) */}
            {(() => {
              const libraryTabActive = activeSciFileID === null && (!isLibraryView || !readingPdf);
              return (
                <button
                  type="button"
                  role="tab"
                  aria-selected={libraryTabActive}
                  title="Library & Workspace (⌘1)"
                  onClick={() => {
                    setActiveSciFileID(null);
                    if (!isLibraryView) setDest("all");
                    setClosePdfNonce(n => n + 1);
                  }}
                  className={`inline-flex shrink-0 items-center gap-1.5 px-3 ${
                    libraryTabActive ? "sci-tab-active font-semibold" : "sci-tab-inactive font-medium"
                  }`}
                >
                  <BookOpen className={`h-3.5 w-3.5 shrink-0 ${libraryTabActive ? "text-[var(--accent)]" : "text-[var(--muted)]"}`} />
                  <span>{dest === "graph" ? "Knowledge Graph" : dest === "discover" ? "Find Papers" : "Library"}</span>
                  <span className="rounded bg-[var(--surface-alt)] px-1.5 py-px font-mono text-[9.5px] tabular-nums text-[var(--muted)]">
                    {publications.length}
                  </span>
                </button>
              );
            })()}

            {/* Open PDF Document Tabs (⌘2..⌘9) */}
            {openPdfTabIDs.map((pid, tabIdx) => {
              const pub = publications.find(p => p.id === pid);
              if (!pub) return null;
              const active = activeSciFileID === null && isLibraryView && readingPdf && selectedPubID === pid;
              const shortcutNum = tabIdx + 2;
              return (
                <div
                  key={`pdf-tab-${pid}`}
                  className={`group inline-flex max-w-[232px] shrink-0 items-center gap-1.5 pl-2.5 pr-1.5 ${
                    active ? "sci-tab-active font-semibold" : "sci-tab-inactive font-medium"
                  }`}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setActiveSciFileID(null);
                      setSelectedPubID(pid);
                      setDest("all");
                      setOpenPdfNonce(n => n + 1);
                    }}
                    className="inline-flex min-w-0 items-center gap-1.5 truncate"
                    title={`${pub.title}${shortcutNum <= 9 ? ` (⌘${shortcutNum})` : ""}`}
                  >
                    <FileText
                      className={`h-3.5 w-3.5 shrink-0 ${
                        pub.hasLocalPDF ? "text-[var(--pdf-red)]" : "text-[var(--muted)]"
                      }`}
                    />
                    <span className="truncate">{pub.title || pub.localPDFName}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Close ${pub.title}`}
                    title="Close tab (Alt+W)"
                    onClick={() => {
                      setOpenPdfTabIDs(prev => {
                        const next = prev.filter(id => id !== pid);
                        if (selectedPubID === pid) {
                          const fallback = next[next.length - 1] ?? null;
                          if (fallback) {
                            setSelectedPubID(fallback);
                          } else {
                            setClosePdfNonce(n => n + 1);
                          }
                        }
                        return next;
                      });
                    }}
                    className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-opacity hover:bg-[var(--surface-alt)] ${
                      active ? "opacity-75 hover:opacity-100" : "opacity-0 group-hover:opacity-80 hover:!opacity-100"
                    }`}
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </div>
              );
            })}

            {/* Open Native Scientific File Tabs (.ipynb, .csv, .pdb, .tex, etc.) */}
            {openSciFiles.map(sf => {
              const active = activeSciFileID === sf.id;
              return (
                <div
                  key={sf.id}
                  className={`group inline-flex max-w-[220px] shrink-0 items-center gap-1.5 pl-2.5 pr-1.5 ${
                    active ? "sci-tab-active font-semibold" : "sci-tab-inactive font-medium"
                  }`}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveSciFileID(sf.id)}
                    className="inline-flex min-w-0 items-center gap-1.5 truncate"
                  >
                    <span className="rounded bg-[var(--accent-subtle)] px-1 font-mono text-[9.5px] font-semibold uppercase text-[var(--accent)]">
                      .{sf.extension || "dat"}
                    </span>
                    <span className="truncate">{sf.filename}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Close ${sf.filename}`}
                    onClick={() => {
                      setOpenSciFiles(prev => prev.filter(f => f.id !== sf.id));
                      if (activeSciFileID === sf.id) setActiveSciFileID(null);
                    }}
                    className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-opacity hover:bg-[var(--surface-alt)] ${
                      active ? "opacity-75 hover:opacity-100" : "opacity-0 group-hover:opacity-80 hover:!opacity-100"
                    }`}
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </div>
              );
            })}

            {/* New Tab / Open File Button */}
            <button
              type="button"
              onClick={() => universalFileInputRef.current?.click()}
              title="Open another PDF or scientific file (⌘O)"
              aria-label="Open PDF or scientific file"
              className="mb-1.5 ml-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--ink-2)] transition-colors hover:bg-[var(--bg)]/80 hover:text-[var(--ink)]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>

            {interceptedPdfSourceUrl && (
              <button
                type="button"
                onClick={() => void openRawPdfInTab(interceptedPdfSourceUrl)}
                title="Open original raw PDF URL without Scientifica interception (preserves signed URLs)"
                className="mb-1.5 ml-auto inline-flex h-6 shrink-0 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)]/85 px-2 font-mono text-[10px] font-medium text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--ink)]"
              >
                <span>Raw PDF</span>
                <ExternalLink className="h-2.5 w-2.5" />
              </button>
            )}
          </div>

          {interceptedPdfStatus && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-1.5 font-mono text-[11px] ${
                interceptedPdfStatus.state === "error"
                  ? "bg-[var(--danger-subtle)] text-[var(--danger)]"
                  : "bg-[var(--accent-subtle)] text-[var(--accent)]"
              }`}
            >
              <span className="truncate">{interceptedPdfStatus.message}</span>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => void openRawPdfInTab(interceptedPdfStatus.url)}
                  className="rounded border border-current px-2 py-0.5 text-[10.5px] font-semibold hover:opacity-80"
                >
                  Open in Browser Default Viewer ↗
                </button>
                <button
                  type="button"
                  onClick={() => setInterceptedPdfStatus(null)}
                  className="text-current hover:opacity-75"
                  aria-label="Dismiss PDF notice"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          <main className="min-w-0 flex-1 overflow-hidden">
          {activeSciFileID && openSciFiles.find(f => f.id === activeSciFileID) && (
            <div className="h-full">
              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center font-mono text-xs text-[var(--muted)]">
                    Opening scientific file…
                  </div>
                }
              >
                <ScientificFileStudio
                  key={activeSciFileID}
                  file={openSciFiles.find(f => f.id === activeSciFileID)!}
                  onOpenAnotherFile={() => universalFileInputRef.current?.click()}
                  onClose={() => {
                    const closing = activeSciFileID;
                    setOpenSciFiles(prev => prev.filter(f => f.id !== closing));
                    setActiveSciFileID(null);
                  }}
                  onToast={notify}
                />
              </Suspense>
            </div>
          )}
          <div className={isLibraryView && !activeSciFileID ? "h-full" : "hidden"}>
            <LibraryWorkspace
              publications={publications}
              collections={collections}
              highlights={highlights}
              filter={isLibraryView ? dest : "all"}
              selectedID={selectedPubID}
              isActive={isLibraryView && !activeSciFileID && !paletteOpen && !showAddDOI && !authMenuOpen && !syncModalOpen}
              researcherName={researcherName}
              onSelect={setSelectedPubID}
              onAddPub={(pub, select = true) => {
                setPublications(prev => [pub, ...prev]);
                if (select) setSelectedPubID(pub.id);
              }}
              onUpdatePub={pub => setPublications(prev => prev.map(p => (p.id === pub.id ? pub : p)))}
              onDeletePub={id => {
                setPublications(prev => {
                  const remaining = prev
                    .filter(p => p.id !== id)
                    .map(p =>
                      p.relatedIDs?.includes(id)
                        ? { ...p, relatedIDs: p.relatedIDs.filter(rid => rid !== id) }
                        : p
                    );
                  if (selectedPubID === id) {
                    setSelectedPubID(remaining[0]?.id ?? null);
                  }
                  return remaining;
                });
                setOpenPdfTabIDs(prev => prev.filter(tid => tid !== id));
                setHighlights(prev => prev.filter(h => h.publicationID !== id));
                setCollections(prev =>
                  prev.map(c => ({ ...c, publicationIDs: c.publicationIDs.filter(pid => pid !== id) }))
                );
                setScreeningRecords(prev => prev.filter(r => r.publicationID !== id));
                deletePDFBlob(id).catch(() => {});
                deletePdfFulltext(id).catch(() => {});
                recordSyncTombstone("publications", id);
                setFulltextIndex(prev => prev.filter(f => f.pubID !== id));
                purgePublicationReaderStorage(id);
                savePersistedAIThreads(loadPersistedAIThreads().filter(t => t.publicationID !== id));
                notify("Removed publication, PDF blob, annotations, AI threads, and linked records.");
              }}
              onMergeDuplicates={handleMergeDuplicates}
              onToggleCollectionMember={(colID, pubID) => {
                setCollections(prev =>
                  prev.map(c => {
                    if (c.id !== colID) return c;
                    const exists = c.publicationIDs.includes(pubID);
                    return {
                      ...c,
                      publicationIDs: exists
                        ? c.publicationIDs.filter(id => id !== pubID)
                        : [...c.publicationIDs, pubID],
                    };
                  })
                );
              }}
              onAddHighlight={h => {
                setHighlights(prev => [h, ...prev]);
              }}
              onDeleteHighlight={id => setHighlights(prev => prev.filter(h => h.id !== id))}
              openPdfNonce={openPdfNonce}
              closePdfNonce={closePdfNonce}
              readerStorageNonce={readerStorageNonce}
              jumpToPageRequest={jumpToPageRequest}
              onJumpToPageConsumed={() => setJumpToPageRequest(null)}
              fulltextIndex={fulltextIndex}
              onFulltextIndexed={entry =>
                setFulltextIndex(prev => [entry, ...prev.filter(x => x.pubID !== entry.pubID)])
              }
              savedSearches={savedSearches}
              onSaveSmartSearch={s => setSavedSearches(prev => [s, ...prev.filter(x => x.name !== s.name)].slice(0, 12))}
              onDeleteSmartSearch={id => setSavedSearches(prev => prev.filter(x => x.id !== id))}
              onReadingPdfChange={handleReadingPdfChange}
              onFindPapersForSelection={q => {
                setDiscoverQuery(q);
                setActiveSciFileID(null);
                setDest("discover");
              }}
              externalSearchQuery={libraryExternalQuery}
              onConsumeExternalSearchQuery={() => setLibraryExternalQuery("")}
              externalAIContext={externalAIContext}
              onConsumeExternalAIContext={() => setExternalAIContext(null)}
              onToast={notify}
            />
          </div>
          {!activeSciFileID && dest !== "all" && dest !== "favorites" && dest !== "queue" && !dest.startsWith("col:") && (
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center font-mono text-xs text-[var(--muted)]">
                Loading studio…
              </div>
            }
          >
          {dest === "discover" && (
            <LiteratureSearchStudio
              publications={publications}
              initialQuery={discoverQuery}
              onAddAndAttachPDF={async (pub, pdfFile, openInReader) => {
                let targetPub = pub;
                if (pdfFile) {
                  try {
                    await savePDFBlob(pub.id, pdfFile);
                    targetPub = { ...pub, hasLocalPDF: true, localPDFName: pdfFile.name };
                  } catch (err) {
                    notify(`Could not store PDF locally: ${err instanceof Error ? err.message : String(err)}`);
                    return;
                  }
                }
                setPublications(prev => {
                  const idx = prev.findIndex(p => p.id === targetPub.id);
                  if (idx >= 0) return prev.map((p, i) => (i === idx ? targetPub : p));
                  return [targetPub, ...prev];
                });
                if (openInReader) {
                  setSelectedPubID(targetPub.id);
                  setActiveSciFileID(null);
                  setDest("all");
                  if (pdfFile) setOpenPdfNonce(n => n + 1);
                }
              }}
              onOpenExistingPublication={pubId => {
                setSelectedPubID(pubId);
                setDest("all");
                setOpenPdfNonce(n => n + 1);
              }}
              onAddRecordToChat={ctx => {
                setExternalAIContext(ctx);
                setDest("all");
                notify(`Added "${ctx.label}" to Scientific AI chat.`);
              }}
              onToast={notify}
            />
          )}
          {dest === "prisma" && (
            <PrismaStudio
              publications={publications}
              records={screeningRecords}
              reviewerName={researcherName}
              onSaveRecord={rec =>
                setScreeningRecords(prev => {
                  const idx = prev.findIndex(r => r.publicationID === rec.publicationID);
                  return idx >= 0 ? prev.map((r, i) => (i === idx ? rec : r)) : [...prev, rec];
                })
              }
              onToast={notify}
            />
          )}
          {dest === "eln" && (
            <LabNotebookStudio
              entries={labEntries}
              researcherName={researcherName}
              onSaveEntry={e =>
                setLabEntries(prev => {
                  const idx = prev.findIndex(x => x.id === e.id);
                  return idx >= 0 ? prev.map((x, i) => (i === idx ? e : x)) : [e, ...prev];
                })
              }
              onDeleteEntry={id => setLabEntries(prev => prev.filter(x => x.id !== id))}
              onToast={notify}
            />
          )}
          {dest === "stats" && <BiostatisticsStudio />}
          {dest === "rebuttal" && (
            <RebuttalStudio
              projects={rebuttalProjects}
              publications={publications}
              researcherName={researcherName}
              onSaveProject={p =>
                setRebuttalProjects(prev => {
                  const idx = prev.findIndex(x => x.id === p.id);
                  return idx >= 0 ? prev.map((x, i) => (i === idx ? p : x)) : [p, ...prev];
                })
              }
              onToast={notify}
            />
          )}
          {dest === "scholarly" && (
            <ScholarlyToolsStudio
              publications={publications}
              onImportPublications={imported => {
                setPublications(prev => [...imported, ...prev]);
                if (imported[0]) setSelectedPubID(imported[0].id);
              }}
              onMergeDuplicates={handleMergeDuplicates}
              onToast={notify}
            />
          )}
          {dest === "collab" && (
            <CollaborationStudio
              rooms={labRooms}
              publications={publications}
              collections={collections}
              highlights={highlights}
              screeningRecords={screeningRecords}
              labEntries={labEntries}
              rebuttalProjects={rebuttalProjects}
              researcherName={researcherName}
              researcherORCID={researcherORCID}
              onSaveRoom={r =>
                setLabRooms(prev => {
                  const idx = prev.findIndex(x => x.id === r.id);
                  return idx >= 0 ? prev.map((x, i) => (i === idx ? r : x)) : [r, ...prev];
                })
              }
              onImportPack={pack => {
                if (!pack || typeof pack !== "object") {
                  notify("Rejected malformed .scientifica-pack payload.");
                  return;
                }
                if (Array.isArray(pack.publications)) {
                  const validPubs: Publication[] = [];
                  for (const raw of pack.publications) {
                    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
                    const r = raw as Partial<Publication>;
                    if (typeof r.id !== "string" || !r.id.trim() || typeof r.title !== "string" || !r.title.trim()) continue;
                    const ev = r.evidence && typeof r.evidence === "object" ? r.evidence : undefined;
                    validPubs.push({
                      id: r.id,
                      title: r.title,
                      authors: typeof r.authors === "string" ? r.authors : "Unknown Author",
                      year: typeof r.year === "number" && Number.isFinite(r.year) ? r.year : null,
                      venue: typeof r.venue === "string" ? r.venue : "",
                      doi: typeof r.doi === "string" ? r.doi : undefined,
                      arxivID: typeof r.arxivID === "string" ? r.arxivID : undefined,
                      citekey: typeof r.citekey === "string" && r.citekey.trim() ? r.citekey : r.id.slice(0, 12),
                      abstractText: typeof r.abstractText === "string" ? r.abstractText : "",
                      tags: Array.isArray(r.tags) ? r.tags.filter((t): t is string => typeof t === "string") : [],
                      isFavorite: Boolean(r.isFavorite),
                      inReadingQueue: Boolean(r.inReadingQueue),
                      integrityStatus:
                        r.integrityStatus === "verified" ||
                        r.integrityStatus === "preprintHasPublished" ||
                        r.integrityStatus === "concern" ||
                        r.integrityStatus === "retracted"
                          ? r.integrityStatus
                          : "unchecked",
                      integrityNote: typeof r.integrityNote === "string" ? r.integrityNote : undefined,
                      evidence: {
                        researchQuestion: typeof ev?.researchQuestion === "string" ? ev.researchQuestion : "",
                        method: typeof ev?.method === "string" ? ev.method : "",
                        datasetOrCohort: typeof ev?.datasetOrCohort === "string" ? ev.datasetOrCohort : "",
                        keyResult: typeof ev?.keyResult === "string" ? ev.keyResult : "",
                        limitations: typeof ev?.limitations === "string" ? ev.limitations : "",
                      },
                      // Never claim a local PDF exists unless already locally attached in this browser
                      hasLocalPDF: Boolean(publications.find(ep => ep.id === r.id)?.hasLocalPDF),
                      localPDFName:
                        publications.find(ep => ep.id === r.id)?.localPDFName ??
                        (typeof r.localPDFName === "string" ? r.localPDFName : undefined),
                      relatedIDs: Array.isArray(r.relatedIDs)
                        ? r.relatedIDs.filter((id): id is string => typeof id === "string")
                        : undefined,
                      notes: typeof r.notes === "string" ? r.notes : "",
                      createdAt: typeof r.createdAt === "string" ? r.createdAt : new Date().toISOString(),
                    });
                  }
                  if (validPubs.length > 0) {
                    setPublications(prev => {
                      const byId = new Map(prev.map(p => [p.id, p]));
                      for (const vp of validPubs) byId.set(vp.id, vp);
                      return Array.from(byId.values());
                    });
                  }
                }
                if (Array.isArray(pack.collections)) {
                  setCollections(prev => {
                    const byId = new Map(prev.map(c => [c.id, c]));
                    for (const raw of pack.collections!) {
                      if (!raw || typeof raw !== "object" || typeof raw.id !== "string" || typeof raw.name !== "string") continue;
                      byId.set(raw.id, {
                        id: raw.id,
                        name: raw.name,
                        publicationIDs: Array.isArray(raw.publicationIDs) ? raw.publicationIDs.filter((x): x is string => typeof x === "string") : [],
                        createdAt: typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString(),
                      });
                    }
                    return Array.from(byId.values());
                  });
                }
                if (Array.isArray(pack.highlights)) {
                  setHighlights(prev => {
                    const byId = new Map(prev.map(h => [h.id, h]));
                    for (const raw of pack.highlights!) {
                      if (!raw || typeof raw !== "object" || typeof raw.id !== "string" || typeof raw.publicationID !== "string") continue;
                      byId.set(raw.id, {
                        id: raw.id,
                        publicationID: raw.publicationID,
                        pageNumber: typeof raw.pageNumber === "number" ? raw.pageNumber : 1,
                        color: raw.color ?? "amber",
                        quote: typeof raw.quote === "string" ? raw.quote : "",
                        note: typeof raw.note === "string" ? raw.note : "",
                        createdAt: typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString(),
                      });
                    }
                    return Array.from(byId.values());
                  });
                }
                if (Array.isArray(pack.screeningRecords)) {
                  setScreeningRecords(prev => {
                    const byPub = new Map(prev.map(r => [r.publicationID, r]));
                    for (const raw of pack.screeningRecords!) {
                      if (!raw || typeof raw !== "object" || typeof raw.publicationID !== "string") continue;
                      byPub.set(raw.publicationID, {
                        publicationID: raw.publicationID,
                        stage: raw.stage ?? "Title & Abstract",
                        finalDecision: raw.finalDecision ?? "Undecided",
                        finalExclusionReason: raw.finalExclusionReason,
                        votes: Array.isArray(raw.votes) ? raw.votes : [],
                        updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : new Date().toISOString(),
                      });
                    }
                    return Array.from(byPub.values());
                  });
                }
                if (Array.isArray(pack.labEntries)) {
                  setLabEntries(prev => {
                    const byId = new Map(prev.map(e => [e.id, e]));
                    for (const raw of pack.labEntries!) {
                      if (!raw || typeof raw !== "object" || typeof raw.id !== "string") continue;
                      byId.set(raw.id, {
                        id: raw.id,
                        projectCode: typeof raw.projectCode === "string" ? raw.projectCode : "EXP",
                        title: typeof raw.title === "string" ? raw.title : "Untitled Entry",
                        authorName: typeof raw.authorName === "string" ? raw.authorName : researcherName,
                        hypothesis: typeof raw.hypothesis === "string" ? raw.hypothesis : "",
                        hypothesisStatus: raw.hypothesisStatus ?? "Proposed",
                        protocolSteps: typeof raw.protocolSteps === "string" ? raw.protocolSteps : "",
                        observations: typeof raw.observations === "string" ? raw.observations : "",
                        parameters: Array.isArray(raw.parameters) ? raw.parameters : [],
                        supportingPubIDs: Array.isArray(raw.supportingPubIDs) ? raw.supportingPubIDs : [],
                        contradictingPubIDs: Array.isArray(raw.contradictingPubIDs) ? raw.contradictingPubIDs : [],
                        witnessedAt: typeof raw.witnessedAt === "string" ? raw.witnessedAt : undefined,
                        witnessSHA256: typeof raw.witnessSHA256 === "string" ? raw.witnessSHA256 : undefined,
                        updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : new Date().toISOString(),
                      });
                    }
                    return Array.from(byId.values());
                  });
                }
                if (Array.isArray(pack.rebuttalProjects)) {
                  setRebuttalProjects(prev => {
                    const byId = new Map(prev.map(p => [p.id, p]));
                    for (const raw of pack.rebuttalProjects!) {
                      if (!raw || typeof raw !== "object" || typeof raw.id !== "string") continue;
                      byId.set(raw.id, {
                        id: raw.id,
                        manuscriptTitle: typeof raw.manuscriptTitle === "string" ? raw.manuscriptTitle : "Untitled Manuscript",
                        targetJournal: typeof raw.targetJournal === "string" ? raw.targetJournal : "",
                        roundLabel: typeof raw.roundLabel === "string" ? raw.roundLabel : "R1",
                        coverLetterOpening: typeof raw.coverLetterOpening === "string" ? raw.coverLetterOpening : "",
                        comments: Array.isArray(raw.comments) ? raw.comments : [],
                        updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : new Date().toISOString(),
                      });
                    }
                    return Array.from(byId.values());
                  });
                }
                notify("Merged validated .scientifica-pack into local workspace.");
              }}
              onToast={notify}
            />
          )}
          {dest === "graph" && (
            <CitationKnowledgeGraph
              mode="library"
              focalPublication={publications.find(p => p.id === selectedPubID)}
              allPublications={publications}
              fulltextIndex={fulltextIndex}
              onOpenPublicationPDF={pubId => {
                setSelectedPubID(pubId);
                setActiveSciFileID(null);
                setDest("all");
                setOpenPdfNonce(n => n + 1);
              }}
              onAttachPdfForNode={async (node, file) => {
                if (!node.pubId) return;
                const pub = publications.find(p => p.id === node.pubId);
                if (!pub) return;
                await savePDFBlob(pub.id, file);
                setPublications(prev =>
                  prev.map(p => (p.id === pub.id ? { ...p, hasLocalPDF: true, localPDFName: file.name } : p))
                );
                try {
                  const { extractPdfPagesFromBlob } = await import("./components/pdf/pdfBackgroundIndex");
                  const pages = await extractPdfPagesFromBlob(file, 60);
                  if (pages.length > 0) {
                    await savePdfFulltext(pub.id, pages).catch(() => {});
                    setFulltextIndex(prev => [
                      { pubID: pub.id, updatedAt: new Date().toISOString(), pages },
                      ...prev.filter(x => x.pubID !== pub.id),
                    ]);
                  }
                } catch {
                  // non-fatal
                }
              }}
              onToast={notify}
            />
          )}
          {dest === "toolkit" && (
            <ScientificToolkit activeTab={toolkitTab} onTabChange={setToolkitTab} researcherName={researcherName} onToast={notify} />
          )}
          </Suspense>
          )}
          </main>
        </div>
      </div>

      {/* Compact Status Bar (hidden during full-screen PDF reading) */}
      {!(isLibraryView && readingPdf) && (
      <footer className="flex h-7 shrink-0 items-center justify-between gap-3 border-t border-[var(--border)] bg-[var(--surface-alt)] px-3 font-mono text-[11px] text-[var(--muted)]">
        <div className="flex min-w-0 items-center gap-2.5 truncate">
          <span className="truncate font-medium text-[var(--ink)]">{currentBreadcrumb}</span>
          <span className="hidden h-3 w-px bg-[var(--border)] sm:inline-block" aria-hidden="true" />
          <span className="hidden items-center gap-3 font-mono text-[10.5px] tabular-nums sm:inline-flex">
            <span className="inline-flex items-center gap-1">
              <HardDrive className="h-3 w-3" /> {publications.length} papers
            </span>
            <span>{highlights.length} highlights</span>
            <span>{labEntries.length} ELN</span>
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2.5">
          <span className="hidden font-mono text-[10.5px] md:inline">
            local-first · zero telemetry
          </span>
          <span className="hidden h-3 w-px bg-[var(--border)] md:inline-block" aria-hidden="true" />
          <button
            onClick={() => setShortcutsOpen(true)}
            title="Keyboard Shortcuts (?)"
            className="inline-flex items-center gap-1 font-mono text-[10.5px] text-[var(--muted)] hover:text-[var(--ink)]"
          >
            <Keyboard className="h-3 w-3" />
            <span className="hidden sm:inline">Shortcuts (?)</span>
          </button>
          <span className="hidden h-3 w-px bg-[var(--border)] sm:inline-block" aria-hidden="true" />
          <button
            onClick={() => setPaletteOpen(true)}
            className="font-mono text-[10.5px] font-medium text-[var(--accent)] hover:underline"
          >
            ⌘K Palette
          </button>
        </div>
      </footer>
      )}

      {/* Add Paper Modal (Single DOI/arXiv, Batch Paste / BibTeX / RIS, Manual Entry) */}
      {showAddDOI && (
        <AddPaperModal
          onAddPublications={handleAddPublicationsBatch}
          onClose={() => setShowAddDOI(false)}
          onToast={notify}
        />
      )}

      {shortcutsOpen && <KeyboardShortcutsModal onClose={() => setShortcutsOpen(false)} />}

      {/* Precision ⌘K Command Palette */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        publications={publications}
        fulltextIndex={fulltextIndex}
        onNavigate={(d, sub) => {
          setActiveSciFileID(null);
          setDest(d === "library" ? "all" : (d as NavDest));
          if (sub) setToolkitTab(sub);
        }}
        onOpenPaper={(id, page) => {
          setActiveSciFileID(null);
          setSelectedPubID(id);
          setDest("all");
          if (page) {
            setOpenPdfNonce(n => n + 1);
            setJumpToPageRequest({ pubID: id, page, nonce: Date.now() });
          }
        }}
        onToast={notify}
      />

      {syncModalOpen && (
        <SyncVaultModal
          config={syncConfig}
          syncing={syncingNow}
          isOnline={isOnline}
          onCreateVault={async (name, srv, e2ee) => {
            const created = await createPersonalSyncVaultAPI(name, srv, e2ee);
            const withAuto: SyncVaultConfig = { ...created, autoSyncEnabled: true };
            setSyncConfig(withAuto);
            saveSyncVaultConfig(withAuto);
            await performWorkspaceSync(withAuto, false);
          }}
          onConnectVault={async (vaultId, syncSecret, srv, e2ee) => {
            const cfg: SyncVaultConfig = {
              vaultId,
              vaultName: "Personal Research Vault",
              syncSecret,
              serverUrl: srv,
              deviceId: getOrCreateWebDeviceId(),
              deviceName: detectWebDeviceName(),
              lastRevision: 0,
              autoSyncEnabled: true,
              e2eeEnabled: e2ee,
            };
            await performWorkspaceSync(cfg, false);
          }}
          onToggleAutoSync={enabled => {
            if (!syncConfig) return;
            const next = { ...syncConfig, autoSyncEnabled: enabled };
            setSyncConfig(next);
            saveSyncVaultConfig(next);
            notify(enabled ? "Automatic background sync enabled." : "Automatic background sync paused (manual sync still available).");
          }}
          onSyncNow={() => performWorkspaceSync(undefined, false)}
          onDisconnect={() => {
            setSyncConfig(null);
            saveSyncVaultConfig(null);
            notify("Disconnected from sync vault. Local IndexedDB library remains intact.");
          }}
          onClose={() => setSyncModalOpen(false)}
          onToast={notify}
        />
      )}

      {/* Quiet Status Toast (centered bottom pill so it never obscures right-inspector controls) */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed bottom-9 left-1/2 z-50 max-w-md -translate-x-1/2 rounded-md border border-white/15 bg-[#222222] px-3.5 py-2 text-xs font-medium text-[#efefef] shadow-lg dark:border-[var(--border-strong)] dark:bg-[#2c2c2c]"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

function SideItem({
  icon,
  label,
  count,
  active,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  count?: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`relative mb-0.5 flex h-7 w-full items-center justify-between rounded px-2 text-left transition-colors ${
        active
          ? "bg-[var(--surface-alt)] font-semibold text-[var(--accent)] before:absolute before:inset-y-1 before:left-0 before:w-0.5 before:bg-[var(--accent)]"
          : "font-medium text-[var(--ink-2)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
      }`}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span className={active ? "text-[var(--accent)]" : "text-[var(--muted)]"}>{icon}</span>
        <span className="truncate">{label}</span>
      </span>
      {count !== undefined && count > 0 && (
        <span className="ml-2 shrink-0 font-mono text-[10.5px] tabular-nums text-[var(--muted)]">
          {count}
        </span>
      )}
    </button>
  );
}
