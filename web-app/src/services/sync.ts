// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Scientifica Cross-Device Personal Workspace Sync Client (Web PWA <-> macOS, iOS, Android, Linux, Windows).

import { DEFAULT_COLLAB_SERVER } from "./network";
import {
  loadPageAnnotations,
  loadPdfBookmarks,
  savePageAnnotations,
  savePdfBookmarks,
  type PageAnnotation,
  type PdfBookmark,
} from "../components/pdf/pdfAnnotations";
import type {
  LabEntry,
  PDFHighlight,
  Publication,
  RebuttalProject,
  SavedSmartSearch,
  ScreeningRecord,
  UserCollection,
} from "../engines/types";

export const SYNC_CONFIG_KEY = "scientifica_sync_vault_v1";
export const SYNC_TOMBSTONES_KEY = "scientifica_sync_tombstones_v1";

export type SyncPlatform = "web" | "macos" | "ios" | "android" | "linux" | "windows" | "cli";

export interface SyncDeviceRecord {
  deviceId: string;
  deviceName: string;
  platform: SyncPlatform;
  lastSeenAt: string;
  lastRevision: number;
}

export interface SyncVaultConfig {
  vaultId: string;
  vaultName: string;
  syncSecret: string;
  serverUrl: string;
  deviceId: string;
  deviceName: string;
  lastRevision: number;
  lastSyncedAt?: string;
  autoSyncEnabled?: boolean;
  devices?: SyncDeviceRecord[];
}

export interface SyncDeletedIds {
  publications: Record<string, string>;
  collections: Record<string, string>;
  highlights: Record<string, string>;
  labEntries: Record<string, string>;
  rebuttals: Record<string, string>;
}

export interface SyncWorkspaceSnapshotV1 {
  schemaVersion: 1;
  updatedAt: string;
  publications: Publication[];
  collections: UserCollection[];
  highlights: PDFHighlight[];
  screeningRecords: ScreeningRecord[];
  labEntries: LabEntry[];
  rebuttals: RebuttalProject[];
  savedSmartSearches: SavedSmartSearch[];
  pdfAnnotations: Record<string, PageAnnotation[]>;
  pdfBookmarks: Record<string, PdfBookmark[]>;
  deletedIds: SyncDeletedIds;
}

export interface SyncPushResponse {
  ok: boolean;
  vaultId: string;
  vaultName: string;
  revision: number;
  updatedAt: string;
  counts: {
    publications: number;
    collections: number;
    highlights: number;
    labEntries: number;
    screeningRecords: number;
    rebuttals: number;
  };
  devices: SyncDeviceRecord[];
  snapshot: SyncWorkspaceSnapshotV1;
}

function emptyTombstones(): SyncDeletedIds {
  return { publications: {}, collections: {}, highlights: {}, labEntries: {}, rebuttals: {} };
}

export function loadSyncTombstones(): SyncDeletedIds {
  try {
    const raw = localStorage.getItem(SYNC_TOMBSTONES_KEY);
    if (!raw) return emptyTombstones();
    const parsed = JSON.parse(raw) as Partial<SyncDeletedIds>;
    return {
      publications: parsed.publications ?? {},
      collections: parsed.collections ?? {},
      highlights: parsed.highlights ?? {},
      labEntries: parsed.labEntries ?? {},
      rebuttals: parsed.rebuttals ?? {},
    };
  } catch {
    return emptyTombstones();
  }
}

export function saveSyncTombstones(tombstones: SyncDeletedIds): void {
  try {
    localStorage.setItem(SYNC_TOMBSTONES_KEY, JSON.stringify(tombstones));
  } catch {
    // ignore private browsing quota errors
  }
}

export function recordSyncTombstone(bucket: keyof SyncDeletedIds, id: string): void {
  if (!id.trim()) return;
  const cur = loadSyncTombstones();
  cur[bucket][id.trim()] = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  saveSyncTombstones(cur);
}

export function loadSyncVaultConfig(): SyncVaultConfig | null {
  try {
    const raw = localStorage.getItem(SYNC_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SyncVaultConfig>;
    if (!parsed.vaultId || !parsed.syncSecret) return null;
    return {
      vaultId: parsed.vaultId,
      vaultName: parsed.vaultName || "Personal Research Vault",
      syncSecret: parsed.syncSecret,
      serverUrl: (parsed.serverUrl || DEFAULT_COLLAB_SERVER).replace(/\/+$/, ""),
      deviceId: parsed.deviceId || getOrCreateWebDeviceId(),
      deviceName: parsed.deviceName || detectWebDeviceName(),
      lastRevision: typeof parsed.lastRevision === "number" ? parsed.lastRevision : 0,
      lastSyncedAt: parsed.lastSyncedAt,
      devices: Array.isArray(parsed.devices) ? parsed.devices : [],
    };
  } catch {
    return null;
  }
}

export function saveSyncVaultConfig(cfg: SyncVaultConfig | null): void {
  try {
    if (!cfg) {
      localStorage.removeItem(SYNC_CONFIG_KEY);
    } else {
      localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(cfg));
    }
  } catch {
    // ignore
  }
}

export function getOrCreateWebDeviceId(): string {
  const key = "scientifica_web_device_id_v1";
  try {
    const existing = localStorage.getItem(key);
    if (existing) return existing;
    const created = `web-${crypto.randomUUID().slice(0, 12)}`;
    localStorage.setItem(key, created);
    return created;
  } catch {
    return `web-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function detectWebDeviceName(): string {
  if (typeof navigator === "undefined") return "Scientifica Web";
  const ua = navigator.userAgent || "";
  if (/Macintosh|Mac OS X/i.test(ua)) return "Web Browser (macOS)";
  if (/Windows/i.test(ua)) return "Web Browser (Windows)";
  if (/Android/i.test(ua)) return "Web Browser (Android)";
  if (/iPhone|iPad/i.test(ua)) return "Web Browser (iOS)";
  if (/Linux/i.test(ua)) return "Web Browser (Linux)";
  return "Scientifica Web PWA";
}

export function buildNativePairingUri(cfg: Pick<SyncVaultConfig, "vaultId" | "syncSecret" | "serverUrl">): string {
  const srv = (cfg.serverUrl || DEFAULT_COLLAB_SERVER).replace(/\/+$/, "");
  return `scientifica://sync?vault=${encodeURIComponent(cfg.vaultId)}&secret=${encodeURIComponent(cfg.syncSecret)}&server=${encodeURIComponent(srv)}`;
}

export function buildWebPairingUrl(cfg: Pick<SyncVaultConfig, "vaultId" | "syncSecret" | "serverUrl">): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "https://app.scientifica.aulenor.com";
  const srv = (cfg.serverUrl || DEFAULT_COLLAB_SERVER).replace(/\/+$/, "");
  return `${origin}/#sync=${encodeURIComponent(`vault=${cfg.vaultId}&secret=${cfg.syncSecret}&server=${srv}`)}`;
}

export function parseSyncPairingInput(raw: string): { vaultId: string; syncSecret: string; serverUrl: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // 1. scientifica://sync?vault=...&secret=...&server=...
  // 2. https://app.scientifica.aulenor.com/#sync=vault=...&secret=...
  if (trimmed.startsWith("scientifica://") || trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    try {
      const u = new URL(trimmed);
      let params = u.searchParams;
      if (u.hash && u.hash.includes("sync=")) {
        const hashPayload = decodeURIComponent(u.hash.replace(/^#/, "").replace(/^sync=/, ""));
        params = new URLSearchParams(hashPayload);
      }
      const vaultId = (params.get("vault") || params.get("vaultId") || "").trim();
      const syncSecret = (params.get("secret") || params.get("syncSecret") || "").trim();
      const serverUrl = (params.get("server") || DEFAULT_COLLAB_SERVER).trim().replace(/\/+$/, "");
      if (vaultId.length >= 8 && syncSecret.length >= 16) {
        return { vaultId, syncSecret, serverUrl };
      }
    } catch {
      return null;
    }
  }

  // 3. Compact key format: "<vaultId>:<SCISYNC-...>"
  const colon = trimmed.indexOf(":");
  if (colon > 6) {
    const vaultId = trimmed.slice(0, colon).trim();
    const syncSecret = trimmed.slice(colon + 1).trim();
    if (vaultId.length >= 8 && syncSecret.length >= 16) {
      return { vaultId, syncSecret, serverUrl: DEFAULT_COLLAB_SERVER };
    }
  }
  return null;
}

export async function createPersonalSyncVaultAPI(
  vaultName: string,
  serverUrl = DEFAULT_COLLAB_SERVER
): Promise<SyncVaultConfig> {
  const base = serverUrl.trim().replace(/\/+$/, "");
  const deviceId = getOrCreateWebDeviceId();
  const deviceName = detectWebDeviceName();
  const res = await fetch(`${base}/api/sync/vaults`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      vaultName: vaultName.trim() || "Personal Research Vault",
      deviceId,
      deviceName,
      devicePlatform: "web",
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Create sync vault failed (HTTP ${res.status}): ${text.slice(0, 200)}`);
  }
  const data = (await res.json()) as {
    vaultId: string;
    vaultName: string;
    syncSecret: string;
    serverUrl?: string;
    revision: number;
  };
  return {
    vaultId: data.vaultId,
    vaultName: data.vaultName,
    syncSecret: data.syncSecret,
    serverUrl: (data.serverUrl || base).replace(/\/+$/, ""),
    deviceId,
    deviceName,
    lastRevision: data.revision ?? 0,
    lastSyncedAt: new Date().toISOString(),
    devices: [],
  };
}

export function buildLocalSyncSnapshot(args: {
  publications: Publication[];
  collections: UserCollection[];
  highlights: PDFHighlight[];
  screeningRecords: ScreeningRecord[];
  labEntries: LabEntry[];
  rebuttals: RebuttalProject[];
  savedSmartSearches: SavedSmartSearch[];
}): SyncWorkspaceSnapshotV1 {
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const pdfAnnotations: Record<string, PageAnnotation[]> = {};
  const pdfBookmarks: Record<string, PdfBookmark[]> = {};
  for (const pub of args.publications) {
    const anns = loadPageAnnotations(pub.id);
    if (anns.length > 0) pdfAnnotations[pub.id] = anns;
    const bms = loadPdfBookmarks(pub.id);
    if (bms.length > 0) pdfBookmarks[pub.id] = bms;
  }
  // Never sync local-only IndexedDB blob flags as true for remote devices (keep metadata only)
  const sanitizedPubs = args.publications.map(p => ({
    ...p,
    hasLocalPDF: false,
    updatedAt: (p as Publication & { updatedAt?: string }).updatedAt || p.createdAt || now,
  }));
  return {
    schemaVersion: 1,
    updatedAt: now,
    publications: sanitizedPubs,
    collections: args.collections,
    highlights: args.highlights,
    screeningRecords: args.screeningRecords,
    labEntries: args.labEntries,
    rebuttals: args.rebuttals,
    savedSmartSearches: args.savedSmartSearches,
    pdfAnnotations,
    pdfBookmarks,
    deletedIds: loadSyncTombstones(),
  };
}

export async function pushAndMergeSyncVaultAPI(
  cfg: SyncVaultConfig,
  snapshot: SyncWorkspaceSnapshotV1
): Promise<SyncPushResponse> {
  const base = cfg.serverUrl.replace(/\/+$/, "");
  const res = await fetch(`${base}/api/sync/vaults/${encodeURIComponent(cfg.vaultId)}/push`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Scientifica-Sync-Secret": cfg.syncSecret,
    },
    body: JSON.stringify({
      deviceId: cfg.deviceId,
      deviceName: cfg.deviceName,
      devicePlatform: "web",
      baseRevision: cfg.lastRevision,
      snapshot,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Sync failed (HTTP ${res.status}): ${text.slice(0, 200)}`);
  }
  return (await res.json()) as SyncPushResponse;
}

/**
 * Reconciles a server-merged SyncWorkspaceSnapshotV1 into the local Web workspace while
 * preserving local IndexedDB PDF attachment flags (`hasLocalPDF` / `localPDFName`).
 */
export function reconcileSyncedPublications(
  localPubs: Publication[],
  remotePubs: Publication[]
): Publication[] {
  const localById = new Map(localPubs.map(p => [p.id, p]));
  return remotePubs.map(rp => {
    const local = localById.get(rp.id);
    return {
      ...rp,
      abstractText: rp.abstractText ?? "",
      tags: Array.isArray(rp.tags) ? rp.tags : [],
      isFavorite: Boolean(rp.isFavorite),
      inReadingQueue: Boolean(rp.inReadingQueue),
      integrityStatus: rp.integrityStatus ?? "unchecked",
      evidence: rp.evidence ?? {
        researchQuestion: "",
        method: "",
        datasetOrCohort: "",
        keyResult: "",
        limitations: "",
      },
      notes: rp.notes ?? "",
      createdAt: rp.createdAt ?? new Date().toISOString(),
      hasLocalPDF: local?.hasLocalPDF ?? false,
      localPDFName: local?.localPDFName ?? rp.localPDFName,
    };
  });
}

export function applySyncedReaderStorage(snapshot: SyncWorkspaceSnapshotV1): void {
  if (snapshot.pdfAnnotations) {
    for (const [pubId, anns] of Object.entries(snapshot.pdfAnnotations)) {
      if (Array.isArray(anns)) savePageAnnotations(pubId, anns);
    }
  }
  if (snapshot.pdfBookmarks) {
    for (const [pubId, bms] of Object.entries(snapshot.pdfBookmarks)) {
      if (Array.isArray(bms)) savePdfBookmarks(pubId, bms);
    }
  }
  if (snapshot.deletedIds) {
    saveSyncTombstones(snapshot.deletedIds);
  }
}
