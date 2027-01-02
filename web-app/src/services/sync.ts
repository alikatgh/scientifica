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
  e2eeEnabled?: boolean;
  devices?: SyncDeviceRecord[];
}

export interface EncryptedSyncEnvelopeV1 {
  v: 1;
  alg: "AES-256-GCM";
  kdf: "HKDF-SHA256";
  iv: string;
  ct: string;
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
  e2eeEnabled?: boolean;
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
  encryptedEnvelope?: EncryptedSyncEnvelopeV1 | null;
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
      autoSyncEnabled: parsed.autoSyncEnabled,
      e2eeEnabled: parsed.e2eeEnabled === true,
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

export function buildNativePairingUri(
  cfg: Pick<SyncVaultConfig, "vaultId" | "syncSecret" | "serverUrl" | "e2eeEnabled">
): string {
  const srv = (cfg.serverUrl || DEFAULT_COLLAB_SERVER).replace(/\/+$/, "");
  const e2eePart = cfg.e2eeEnabled ? "&e2ee=1" : "";
  return `scientifica://sync?vault=${encodeURIComponent(cfg.vaultId)}&secret=${encodeURIComponent(cfg.syncSecret)}&server=${encodeURIComponent(srv)}${e2eePart}`;
}

export function buildWebPairingUrl(
  cfg: Pick<SyncVaultConfig, "vaultId" | "syncSecret" | "serverUrl" | "e2eeEnabled">
): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "https://app.scientifica.aulenor.com";
  const srv = (cfg.serverUrl || DEFAULT_COLLAB_SERVER).replace(/\/+$/, "");
  const e2eePart = cfg.e2eeEnabled ? "&e2ee=1" : "";
  return `${origin}/#sync=${encodeURIComponent(`vault=${cfg.vaultId}&secret=${cfg.syncSecret}&server=${srv}${e2eePart}`)}`;
}

export function parseSyncPairingInput(
  raw: string
): { vaultId: string; syncSecret: string; serverUrl: string; e2eeEnabled: boolean } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // 1. scientifica://sync?vault=...&secret=...&server=...(&e2ee=1)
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
      const e2eeRaw = (params.get("e2ee") || "").trim().toLowerCase();
      const e2eeEnabled = e2eeRaw === "1" || e2eeRaw === "true";
      if (vaultId.length >= 8 && syncSecret.length >= 16) {
        return { vaultId, syncSecret, serverUrl, e2eeEnabled };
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
      return { vaultId, syncSecret, serverUrl: DEFAULT_COLLAB_SERVER, e2eeEnabled: false };
    }
  }
  return null;
}

// MARK: - Zero-Knowledge E2EE (HKDF-SHA256 + AES-256-GCM, identical across Web, Apple, Android & Rust)

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(b64u: string): Uint8Array {
  const padded = b64u.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64u.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveSyncE2eeKey(syncSecret: string, vaultId: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey("raw", enc.encode(syncSecret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: enc.encode(vaultId),
      info: enc.encode("scientifica-e2ee-v1"),
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptSyncSnapshot(
  snapshot: SyncWorkspaceSnapshotV1,
  syncSecret: string,
  vaultId: string
): Promise<EncryptedSyncEnvelopeV1> {
  const key = await deriveSyncE2eeKey(syncSecret, vaultId);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const enc = new TextEncoder();
  const cipherBuf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: enc.encode(vaultId) },
    key,
    enc.encode(JSON.stringify(snapshot))
  );
  return {
    v: 1,
    alg: "AES-256-GCM",
    kdf: "HKDF-SHA256",
    iv: bytesToBase64Url(iv),
    ct: bytesToBase64Url(new Uint8Array(cipherBuf)),
  };
}

export async function decryptSyncSnapshot(
  envelope: EncryptedSyncEnvelopeV1,
  syncSecret: string,
  vaultId: string
): Promise<SyncWorkspaceSnapshotV1> {
  const key = await deriveSyncE2eeKey(syncSecret, vaultId);
  const iv = base64UrlToBytes(envelope.iv);
  const ct = base64UrlToBytes(envelope.ct);
  const plainBuf = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv as BufferSource, additionalData: new TextEncoder().encode(vaultId) },
    key,
    ct as BufferSource
  );
  return JSON.parse(new TextDecoder().decode(plainBuf)) as SyncWorkspaceSnapshotV1;
}

function isoMs(s: unknown): number {
  if (typeof s !== "string") return 0;
  const ms = Date.parse(s);
  return Number.isNaN(ms) ? 0 : ms;
}

function itemMs(o: Record<string, unknown>): number {
  return Math.max(isoMs(o.updatedAt), isoMs(o.createdAt), isoMs(o.votedAt));
}

function mergeTombstones(a: Record<string, string> = {}, b: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = { ...a };
  for (const [k, v] of Object.entries(b)) {
    if (!out[k] || isoMs(v) >= isoMs(out[k])) out[k] = v;
  }
  return out;
}

function mergeIdRecords<T extends { id: string }>(
  baseList: T[] = [],
  incList: T[] = [],
  tombstones: Record<string, string> = {}
): T[] {
  const map = new Map<string, T>();
  for (const list of [baseList, incList]) {
    for (const item of list) {
      if (!item || typeof item.id !== "string" || !item.id.trim()) continue;
      const prev = map.get(item.id);
      if (!prev) {
        map.set(item.id, item);
      } else {
        const prevMs = itemMs(prev as unknown as Record<string, unknown>);
        const curMs = itemMs(item as unknown as Record<string, unknown>);
        map.set(item.id, curMs >= prevMs ? { ...prev, ...item } : { ...item, ...prev });
      }
    }
  }
  return Array.from(map.values()).filter(item => {
    const del = tombstones[item.id];
    return !(del && isoMs(del) >= itemMs(item as unknown as Record<string, unknown>));
  });
}

/** Deterministic client-side CRDT/LWW merge used for Zero-Knowledge E2EE vaults on 409 conflicts. */
export function mergeWorkspaceSnapshotsClient(
  remote: SyncWorkspaceSnapshotV1,
  local: SyncWorkspaceSnapshotV1,
  now = new Date().toISOString().replace(/\.\d{3}Z$/, "Z")
): SyncWorkspaceSnapshotV1 {
  const deletedIds: SyncDeletedIds = {
    publications: mergeTombstones(remote.deletedIds?.publications, local.deletedIds?.publications),
    collections: mergeTombstones(remote.deletedIds?.collections, local.deletedIds?.collections),
    highlights: mergeTombstones(remote.deletedIds?.highlights, local.deletedIds?.highlights),
    labEntries: mergeTombstones(remote.deletedIds?.labEntries, local.deletedIds?.labEntries),
    rebuttals: mergeTombstones(remote.deletedIds?.rebuttals, local.deletedIds?.rebuttals),
  };

  // Deduplicate publications by ID, DOI, or arXiv ID and union tags
  const pubMap = new Map<string, Publication>();
  const byDoi = new Map<string, string>();
  const byArxiv = new Map<string, string>();
  const normDoi = (d?: string) => (d || "").trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "").replace(/^doi:\s*/, "");
  const normArxiv = (a?: string) => (a || "").trim().toLowerCase().replace(/^https?:\/\/arxiv\.org\/(abs|pdf)\//, "").replace(/^arxiv:\s*/, "").replace(/\.pdf$/, "").replace(/v\d+$/, "");

  for (const list of [remote.publications ?? [], local.publications ?? []]) {
    for (const p of list) {
      if (!p?.id) continue;
      const d = normDoi(p.doi);
      const a = normArxiv(p.arxivID);
      const targetId =
        (pubMap.has(p.id) ? p.id : undefined) ??
        (d ? byDoi.get(d) : undefined) ??
        (a ? byArxiv.get(a) : undefined) ??
        p.id;
      const prev = pubMap.get(targetId);
      if (!prev) {
        pubMap.set(targetId, p);
      } else {
        const pMs = itemMs(p as unknown as Record<string, unknown>);
        const prevMs = itemMs(prev as unknown as Record<string, unknown>);
        const primary = pMs >= prevMs ? p : prev;
        const secondary = pMs >= prevMs ? prev : p;
        const tags = Array.from(new Set([...(secondary.tags ?? []), ...(primary.tags ?? [])]));
        pubMap.set(targetId, { ...secondary, ...primary, id: targetId, tags });
      }
      const cur = pubMap.get(targetId)!;
      if (normDoi(cur.doi)) byDoi.set(normDoi(cur.doi), targetId);
      if (normArxiv(cur.arxivID)) byArxiv.set(normArxiv(cur.arxivID), targetId);
    }
  }
  const publications = Array.from(pubMap.values()).filter(p => {
    const del = deletedIds.publications[p.id];
    return !(del && isoMs(del) >= itemMs(p as unknown as Record<string, unknown>));
  });

  const pdfAnnotations: Record<string, PageAnnotation[]> = {};
  for (const pubId of new Set([...Object.keys(remote.pdfAnnotations ?? {}), ...Object.keys(local.pdfAnnotations ?? {})])) {
    pdfAnnotations[pubId] = mergeIdRecords(remote.pdfAnnotations?.[pubId], local.pdfAnnotations?.[pubId]);
  }
  const pdfBookmarks: Record<string, PdfBookmark[]> = {};
  for (const pubId of new Set([...Object.keys(remote.pdfBookmarks ?? {}), ...Object.keys(local.pdfBookmarks ?? {})])) {
    pdfBookmarks[pubId] = mergeIdRecords(remote.pdfBookmarks?.[pubId], local.pdfBookmarks?.[pubId]);
  }

  const screeningMap = new Map<string, ScreeningRecord>();
  for (const list of [remote.screeningRecords ?? [], local.screeningRecords ?? []]) {
    for (const s of list) {
      if (!s?.publicationID) continue;
      const prev = screeningMap.get(s.publicationID);
      if (!prev) {
        screeningMap.set(s.publicationID, s);
      } else {
        const winner = isoMs(s.updatedAt) >= isoMs(prev.updatedAt) ? s : prev;
        const loser = winner === s ? prev : s;
        const voteMap = new Map<string, ScreeningRecord["votes"][number]>();
        for (const v of [...(loser.votes ?? []), ...(winner.votes ?? [])]) {
          const rn = (v.reviewerName || "").trim().toLowerCase();
          if (!rn) continue;
          const pv = voteMap.get(rn);
          if (!pv || isoMs(v.votedAt) >= isoMs(pv.votedAt)) voteMap.set(rn, v);
        }
        screeningMap.set(s.publicationID, { ...loser, ...winner, votes: Array.from(voteMap.values()) });
      }
    }
  }

  return {
    schemaVersion: 1,
    updatedAt: now,
    publications,
    collections: mergeIdRecords(remote.collections, local.collections, deletedIds.collections),
    highlights: mergeIdRecords(remote.highlights, local.highlights, deletedIds.highlights),
    screeningRecords: Array.from(screeningMap.values()),
    labEntries: mergeIdRecords(remote.labEntries, local.labEntries, deletedIds.labEntries),
    rebuttals: mergeIdRecords(remote.rebuttals, local.rebuttals, deletedIds.rebuttals),
    savedSmartSearches: mergeIdRecords(remote.savedSmartSearches, local.savedSmartSearches),
    pdfAnnotations,
    pdfBookmarks,
    deletedIds,
  };
}

export async function createPersonalSyncVaultAPI(
  vaultName: string,
  serverUrl = DEFAULT_COLLAB_SERVER,
  e2eeEnabled = true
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
      e2eeEnabled,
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
    e2eeEnabled?: boolean;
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
    e2eeEnabled: data.e2eeEnabled === true,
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
  const url = `${base}/api/sync/vaults/${encodeURIComponent(cfg.vaultId)}/push`;

  const pushE2ee = async (initialBaseRev: number, initialSnap: SyncWorkspaceSnapshotV1): Promise<SyncPushResponse> => {
    let baseRev = initialBaseRev;
    let candidate = initialSnap;
    // Bounded 3-attempt optimistic concurrency loop: encrypt -> push -> on 409 decrypt, merge locally, re-encrypt, retry
    for (let attempt = 0; attempt < 3; attempt++) {
      const encryptedEnvelope = await encryptSyncSnapshot(candidate, cfg.syncSecret, cfg.vaultId);
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Scientifica-Sync-Secret": cfg.syncSecret,
        },
        body: JSON.stringify({
          deviceId: cfg.deviceId,
          deviceName: cfg.deviceName,
          devicePlatform: "web",
          baseRevision: baseRev,
          encryptedEnvelope,
        }),
      });
      if (res.status === 409) {
        const conflict = (await res.json()) as {
          revision?: number;
          encryptedEnvelope?: EncryptedSyncEnvelopeV1 | null;
        };
        if (conflict.encryptedEnvelope) {
          const remotePlain = await decryptSyncSnapshot(conflict.encryptedEnvelope, cfg.syncSecret, cfg.vaultId);
          candidate = mergeWorkspaceSnapshotsClient(remotePlain, candidate);
        }
        baseRev = typeof conflict.revision === "number" ? conflict.revision : baseRev + 1;
        continue;
      }
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`E2EE sync failed (HTTP ${res.status}): ${text.slice(0, 200)}`);
      }
      const data = (await res.json()) as SyncPushResponse;
      return { ...data, e2eeEnabled: true, snapshot: candidate };
    }
    throw new Error("E2EE sync conflicted 3 times concurrently; retry shortly.");
  };

  if (cfg.e2eeEnabled) {
    return pushE2ee(cfg.lastRevision, snapshot);
  }

  const res = await fetch(url, {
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
  if (res.status === 409) {
    const errBody = (await res.json().catch(() => ({}))) as { e2eeRequired?: boolean; error?: string };
    if (errBody.e2eeRequired || (errBody.error || "").toLowerCase().includes("e2ee")) {
      // Seamlessly upgrade client to E2EE if paired to an E2EE-enforced vault
      const pullRes = await fetch(`${base}/api/sync/vaults/${encodeURIComponent(cfg.vaultId)}/pull`, {
        headers: { "X-Scientifica-Sync-Secret": cfg.syncSecret },
      });
      if (pullRes.ok) {
        const pulled = (await pullRes.json()) as {
          revision?: number;
          encryptedEnvelope?: EncryptedSyncEnvelopeV1 | null;
        };
        const merged = pulled.encryptedEnvelope
          ? mergeWorkspaceSnapshotsClient(
              await decryptSyncSnapshot(pulled.encryptedEnvelope, cfg.syncSecret, cfg.vaultId),
              snapshot
            )
          : snapshot;
        return pushE2ee(pulled.revision ?? 0, merged);
      }
      return pushE2ee(0, snapshot);
    }
  }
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
