// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Local-first IndexedDB storage for Scientifica Browser Workbench (papers, PDF Blobs, PRISMA, ELN, Rebuttals, Rooms).

import type {
  FulltextIndexedPaper,
  LabEntry,
  LabRoom,
  PDFHighlight,
  Publication,
  RebuttalProject,
  SavedSmartSearch,
  ScreeningRecord,
  UserCollection,
} from "../engines/types";

const DB_NAME = "scientifica-browser-db";
const DB_VERSION = 2;
const STORE_KV = "workspace_kv";
const STORE_PDFS = "pdf_blobs";
const STORE_FULLTEXT = "pdf_fulltext";

export interface WorkspaceSnapshot {
  publications: Publication[];
  screeningRecords: ScreeningRecord[];
  labEntries: LabEntry[];
  rebuttalProjects: RebuttalProject[];
  labRooms: LabRoom[];
  researcherName: string;
  researcherORCID: string;
  collections?: UserCollection[];
  highlights?: PDFHighlight[];
  savedSearches?: SavedSmartSearch[];
}

export const STARTER_PUBLICATIONS: Publication[] = [
  {
    id: "pub-alphafold-2021",
    title: "Highly accurate protein structure prediction with AlphaFold",
    authors: "Jumper, J., Evans, R., Pritzel, A., Green, T., Figurnov, M., Ronneberger, O., et al.",
    year: 2021,
    venue: "Nature",
    doi: "10.1038/s41586-021-03819-2",
    citekey: "jumper2021alphafold",
    abstractText: "Proteins are essential to life, and understanding their structure can facilitate a mechanistic understanding of their function. Here we provide the first computational method that can regularly predict protein structures with atomic accuracy even in cases in which no similar structure is known.",
    tags: ["structural-biology", "deep-learning", "proteins"],
    isFavorite: true,
    inReadingQueue: false,
    integrityStatus: "verified",
    integrityNote: "Verified peer-reviewed article in Nature (Crossref).",
    evidence: {
      researchQuestion: "Can neural networks predict 3D atomic protein structures from amino acid sequence alone?",
      method: "Evoformer + invariant point attention structure module trained on PDB + MSA",
      datasetOrCohort: "CASP14 benchmark (n = 87 domains)",
      keyResult: "Median backbone accuracy 0.96 Å r.m.s.d.95 across CASP14 targets",
      limitations: "Single static conformation; multi-state dynamics & ligand binding require extensions",
    },
    notes: "Key landmark benchmark for geometric attention in molecular biology.",
    createdAt: "2026-12-29T00:00:00Z",
  },
  {
    id: "pub-vaswani-2017",
    title: "Attention Is All You Need",
    authors: "Vaswani, A., Shazeer, N., Parmar, N., Uszkoreit, J., Jones, L., Gomez, A. N., et al.",
    year: 2017,
    venue: "NeurIPS",
    arxivID: "1706.03762",
    citekey: "vaswani2017attention",
    abstractText: "We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely.",
    tags: ["transformers", "nlp", "architecture"],
    isFavorite: true,
    inReadingQueue: true,
    integrityStatus: "verified",
    evidence: {
      researchQuestion: "Can sequence transduction rely purely on self-attention without RNNs or CNNs?",
      method: "Multi-head scaled dot-product attention with positional encodings",
      datasetOrCohort: "WMT 2014 English-German & English-French",
      keyResult: "28.4 BLEU (EN-DE) and 41.8 BLEU (EN-FR) at lower training FLOPs",
      limitations: "Quadratic O(n²) memory/compute scaling in sequence length",
    },
    notes: "",
    createdAt: "2026-12-29T00:00:00Z",
  },
  {
    id: "pub-brown-2017-grim",
    title: "The GRIM Test: A Simple Technique Detects Numerous Anomalies in the Reporting of Results in Psychology",
    authors: "Brown, N. J. L., Heathers, J. A. J.",
    year: 2017,
    venue: "Social Psychological and Personality Science",
    doi: "10.1177/1948550616673876",
    citekey: "brown2017grim",
    abstractText: "We introduce the Granularity-Related Inconsistency of Means (GRIM) technique, a simple mathematical check that tests whether reported means of integer data are consistent with the reported sample size.",
    tags: ["metascience", "peer-review", "forensics"],
    isFavorite: false,
    inReadingQueue: true,
    integrityStatus: "verified",
    evidence: {
      researchQuestion: "How often do published integer-scale means violate arithmetic granularity?",
      method: "Exact integer-sum rounding check across 260 empirical articles",
      datasetOrCohort: "71 testable articles from 3 major journals",
      keyResult: "36/71 articles contained at least one mathematically impossible mean",
      limitations: "Applies only to integer-valued observations with n < 10^d",
    },
    notes: "Built directly into Scientifica ⌘K as `grim <mean> <n>`.",
    createdAt: "2026-12-29T00:00:00Z",
  },
];

let cachedDBPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (cachedDBPromise) return cachedDBPromise;
  cachedDBPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_KV)) db.createObjectStore(STORE_KV);
      if (!db.objectStoreNames.contains(STORE_PDFS)) db.createObjectStore(STORE_PDFS);
      if (!db.objectStoreNames.contains(STORE_FULLTEXT)) db.createObjectStore(STORE_FULLTEXT);
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => { cachedDBPromise = null; };
      db.onversionchange = () => {
        db.close();
        cachedDBPromise = null;
      };
      resolve(db);
    };
    req.onblocked = () => {
      cachedDBPromise = null;
      reject(new Error("IndexedDB upgrade blocked by another open tab."));
    };
    req.onerror = () => {
      cachedDBPromise = null;
      reject(req.error);
    };
  });
  return cachedDBPromise;
}

export interface WorkspaceLoadResult {
  snapshot: WorkspaceSnapshot;
  loadFailed: boolean;
  error?: string;
}

const DEFAULT_SNAPSHOT: WorkspaceSnapshot = {
  publications: STARTER_PUBLICATIONS,
  screeningRecords: [],
  labEntries: [],
  rebuttalProjects: [],
  labRooms: [],
  researcherName: "Researcher",
  researcherORCID: "",
  collections: [],
  highlights: [],
  savedSearches: [],
};

export async function loadWorkspaceStrict(): Promise<WorkspaceLoadResult> {
  try {
    const db = await openDB();
    const saved = await new Promise<WorkspaceSnapshot | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_KV, "readonly");
      const req = tx.objectStore(STORE_KV).get("main_workspace");
      req.onsuccess = () => resolve(req.result as WorkspaceSnapshot | undefined);
      req.onerror = () => reject(req.error);
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB read aborted"));
    });
    if (saved && Array.isArray(saved.publications)) {
      return {
        snapshot: {
          ...saved,
          collections: Array.isArray(saved.collections) ? saved.collections : [],
          highlights: Array.isArray(saved.highlights) ? saved.highlights : [],
          savedSearches: Array.isArray(saved.savedSearches) ? saved.savedSearches : [],
        },
        loadFailed: false,
      };
    }
    return { snapshot: DEFAULT_SNAPSHOT, loadFailed: false };
  } catch (err) {
    return {
      snapshot: DEFAULT_SNAPSHOT,
      loadFailed: true,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function loadWorkspace(): Promise<WorkspaceSnapshot> {
  const res = await loadWorkspaceStrict();
  return res.snapshot;
}

export async function saveWorkspace(snapshot: WorkspaceSnapshot): Promise<{ ok: boolean; error?: string }> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_KV, "readwrite");
      tx.objectStore(STORE_KV).put(snapshot, "main_workspace");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write aborted"));
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function deletePDFBlob(pubID: string): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PDFS, "readwrite");
      tx.objectStore(STORE_PDFS).delete(pubID);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // non-fatal
  }
}

export async function copyPDFBlob(fromPubID: string, toPubID: string): Promise<boolean> {
  try {
    const existing = await loadPDFBlob(fromPubID);
    if (!existing) return false;
    await savePDFBlob(toPubID, existing);
    return true;
  } catch {
    return false;
  }
}

export async function savePDFBlob(pubID: string, file: Blob): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PDFS, "readwrite");
    tx.objectStore(STORE_PDFS).put(file, pubID);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadPDFBlob(pubID: string): Promise<Blob | null> {
  try {
    const db = await openDB();
    const res = await new Promise<Blob | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_PDFS, "readonly");
      const req = tx.objectStore(STORE_PDFS).get(pubID);
      req.onsuccess = () => resolve(req.result as Blob | undefined);
      req.onerror = () => reject(req.error);
    });
    return res ?? null;
  } catch {
    return null;
  }
}

export async function savePdfFulltext(
  pubID: string,
  pages: Array<{ page: number; text: string }>
): Promise<void> {
  if (!pages.length) return;
  try {
    const db = await openDB();
    const compact: FulltextIndexedPaper = {
      pubID,
      updatedAt: new Date().toISOString(),
      // Cap per-page text to 12 KB so IndexedDB stays fast even across hundreds of papers
      pages: pages.slice(0, 250).map(p => ({ page: p.page, text: p.text.slice(0, 12_000) })),
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_FULLTEXT, "readwrite");
      tx.objectStore(STORE_FULLTEXT).put(compact, pubID);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // non-fatal
  }
}

export async function loadAllPdfFulltext(): Promise<FulltextIndexedPaper[]> {
  try {
    const db = await openDB();
    return await new Promise<FulltextIndexedPaper[]>((resolve, reject) => {
      const tx = db.transaction(STORE_FULLTEXT, "readonly");
      const req = tx.objectStore(STORE_FULLTEXT).getAll();
      req.onsuccess = () => resolve((req.result as FulltextIndexedPaper[]) ?? []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function deletePdfFulltext(pubID: string): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_FULLTEXT, "readwrite");
      tx.objectStore(STORE_FULLTEXT).delete(pubID);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // non-fatal
  }
}

export function downloadTextFile(filename: string, content: string, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface LocalStorageStats {
  pdfCount: number;
  pdfBytes: number;
  fulltextCount: number;
  browserUsageBytes: number | null;
  browserQuotaBytes: number | null;
}

export async function estimateLocalStorageStats(): Promise<LocalStorageStats> {
  let pdfCount = 0;
  let pdfBytes = 0;
  let fulltextCount = 0;
  try {
    const db = await openDB();
    await new Promise<void>(resolve => {
      const tx = db.transaction([STORE_PDFS, STORE_FULLTEXT], "readonly");
      const pdfReq = tx.objectStore(STORE_PDFS).getAll();
      const ftReq = tx.objectStore(STORE_FULLTEXT).count();
      pdfReq.onsuccess = () => {
        const blobs = (pdfReq.result as Blob[]) ?? [];
        pdfCount = blobs.length;
        for (const b of blobs) pdfBytes += typeof b?.size === "number" ? b.size : 0;
      };
      ftReq.onsuccess = () => {
        fulltextCount = typeof ftReq.result === "number" ? ftReq.result : 0;
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // non-fatal
  }
  let browserUsageBytes: number | null = null;
  let browserQuotaBytes: number | null = null;
  try {
    if (typeof navigator !== "undefined" && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === "number") browserUsageBytes = est.usage;
      if (typeof est.quota === "number") browserQuotaBytes = est.quota;
    }
  } catch {
    // non-fatal
  }
  return { pdfCount, pdfBytes, fulltextCount, browserUsageBytes, browserQuotaBytes };
}

interface WritableFileHandleLike {
  createWritable?: () => Promise<{
    write: (data: string | Blob | BufferSource) => Promise<void>;
    close: () => Promise<void>;
  }>;
}

/**
 * Live Auto-Sync `.bib` writer using the Browser File System Access API.
 * Returns true if the content was successfully written and closed, false otherwise.
 */
export async function syncBibTeXToHandle(
  handle: FileSystemFileHandle | null,
  bibContent: string
): Promise<boolean> {
  if (!handle) return false;
  const writableHandle = handle as unknown as WritableFileHandleLike;
  if (typeof writableHandle.createWritable !== "function") return false;
  try {
    const writable = await writableHandle.createWritable();
    await writable.write(bibContent);
    await writable.close();
    return true;
  } catch {
    return false;
  }
}
