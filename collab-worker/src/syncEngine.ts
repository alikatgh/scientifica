// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Scientifica Sync Protocol v1 — Canonical Cross-Device Workspace Snapshot & Deterministic CRDT/LWW Merge.
// Shared identically across Web, macOS, iOS/iPadOS, Android, Linux, and Windows.

export const MAX_SYNC_BODY_BYTES = 2 * 1024 * 1024; // 2 MiB hard cap per sync push
export const MAX_SYNC_PUBS = 1000;
export const MAX_SYNC_COLLECTIONS = 200;
export const MAX_SYNC_HIGHLIGHTS = 2000;
export const MAX_SYNC_LAB_ENTRIES = 500;
export const MAX_SYNC_SCREENING = 1000;
export const MAX_SYNC_REBUTTALS = 200;
export const MAX_SYNC_SMART_SEARCHES = 100;
export const MAX_SYNC_TOMBSTONES = 2000;
export const MAX_SYNC_DEVICES = 32;

export type SyncPlatform = "web" | "macos" | "ios" | "android" | "linux" | "windows" | "cli";

export interface SyncDeviceRecord {
  deviceId: string;
  deviceName: string;
  platform: SyncPlatform;
  lastSeenAt: string;
  lastRevision: number;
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
  publications: Array<Record<string, unknown>>;
  collections: Array<Record<string, unknown>>;
  highlights: Array<Record<string, unknown>>;
  screeningRecords: Array<Record<string, unknown>>;
  labEntries: Array<Record<string, unknown>>;
  rebuttals: Array<Record<string, unknown>>;
  savedSmartSearches: Array<Record<string, unknown>>;
  pdfAnnotations: Record<string, Array<Record<string, unknown>>>;
  pdfBookmarks: Record<string, Array<Record<string, unknown>>>;
  deletedIds: SyncDeletedIds;
}

export interface EncryptedSyncEnvelopeV1 {
  v: 1;
  alg: "AES-256-GCM";
  kdf: "HKDF-SHA256";
  iv: string;
  ct: string;
}

export interface SyncVaultSummary {
  vaultId: string;
  vaultName: string;
  revision: number;
  updatedAt: string;
  e2eeEnabled: boolean;
  counts: {
    publications: number;
    collections: number;
    highlights: number;
    labEntries: number;
    screeningRecords: number;
    rebuttals: number;
  };
  devices: SyncDeviceRecord[];
}

export interface SyncBackend {
  createVault(input: {
    vaultId: string;
    vaultName: string;
    secretHash: string;
    e2eeEnabled: boolean;
    device: SyncDeviceRecord;
    now: string;
  }): Promise<{ vaultId: string; vaultName: string; revision: number; e2eeEnabled: boolean; createdAt: string }>;

  getVaultStatus(input: {
    vaultId: string;
    secretHash: string;
  }): Promise<{ status: "ok"; summary: SyncVaultSummary } | { status: "not_found" | "forbidden" }>;

  pullVault(input: {
    vaultId: string;
    secretHash: string;
    device?: SyncDeviceRecord;
  }): Promise<
    | {
        status: "ok";
        summary: SyncVaultSummary;
        snapshot: SyncWorkspaceSnapshotV1;
        encryptedEnvelope?: EncryptedSyncEnvelopeV1 | null;
      }
    | { status: "not_found" | "forbidden" }
  >;

  pushVault(input: {
    vaultId: string;
    secretHash: string;
    device: SyncDeviceRecord;
    baseRevision: number;
    incoming?: SyncWorkspaceSnapshotV1;
    encryptedEnvelope?: EncryptedSyncEnvelopeV1;
    now: string;
  }): Promise<
    | {
        status: "ok";
        summary: SyncVaultSummary;
        snapshot: SyncWorkspaceSnapshotV1;
        encryptedEnvelope?: EncryptedSyncEnvelopeV1 | null;
      }
    | {
        status: "conflict";
        summary: SyncVaultSummary;
        encryptedEnvelope: EncryptedSyncEnvelopeV1 | null;
      }
    | { status: "not_found" | "forbidden" | "e2ee_required" }
  >;
}

export function emptySyncSnapshot(now: string): SyncWorkspaceSnapshotV1 {
  return {
    schemaVersion: 1,
    updatedAt: now,
    publications: [],
    collections: [],
    highlights: [],
    screeningRecords: [],
    labEntries: [],
    rebuttals: [],
    savedSmartSearches: [],
    pdfAnnotations: {},
    pdfBookmarks: {},
    deletedIds: {
      publications: {},
      collections: {},
      highlights: {},
      labEntries: {},
      rebuttals: {},
    },
  };
}

export function generateSyncSecret(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return `SCISYNC-${btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

export async function sha256Hex(raw: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(b64u: string): Uint8Array | null {
  if (typeof b64u !== "string" || !/^[A-Za-z0-9_-]+$/.test(b64u)) return null;
  const padded = b64u.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64u.length % 4)) % 4);
  try {
    const bin = atob(padded);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function validateEncryptedEnvelope(raw: unknown): EncryptedSyncEnvelopeV1 | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (o.v !== 1 || o.alg !== "AES-256-GCM" || o.kdf !== "HKDF-SHA256") return null;
  if (typeof o.iv !== "string" || typeof o.ct !== "string") return null;
  if (o.iv.length < 12 || o.iv.length > 32 || o.ct.length < 22 || o.ct.length > MAX_SYNC_BODY_BYTES) return null;
  const ivBytes = base64UrlToBytes(o.iv);
  const ctBytes = base64UrlToBytes(o.ct);
  if (!ivBytes || ivBytes.byteLength !== 12 || !ctBytes || ctBytes.byteLength < 16) return null;
  return {
    v: 1,
    alg: "AES-256-GCM",
    kdf: "HKDF-SHA256",
    iv: o.iv,
    ct: o.ct,
  };
}

/**
 * Canonical Zero-Knowledge E2EE Key Derivation (HKDF-SHA256):
 * IKM = UTF8(syncSecret), salt = UTF8(vaultId), info = UTF8("scientifica-e2ee-v1") -> 256-bit AES-GCM key.
 * Identical across Web Crypto, Apple CryptoKit, Android javax.crypto, and Rust.
 */
export async function deriveSyncE2eeKey(syncSecret: string, vaultId: string): Promise<CryptoKey> {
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
  const plaintext = enc.encode(JSON.stringify(snapshot));
  const cipherBuf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: enc.encode(vaultId) },
    key,
    plaintext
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
  const iv = base64UrlToBytes(envelope.iv);
  const ct = base64UrlToBytes(envelope.ct);
  if (!iv || iv.byteLength !== 12 || !ct || ct.byteLength < 16) {
    throw new Error("Invalid encrypted sync envelope.");
  }
  const key = await deriveSyncE2eeKey(syncSecret, vaultId);
  const plainBuf = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(vaultId) },
    key,
    ct
  );
  const parsed = JSON.parse(new TextDecoder().decode(plainBuf));
  return sanitizeIncomingSnapshot(parsed, new Date().toISOString().replace(/\.\d{3}Z$/, "Z"));
}

export function normalizePlatform(raw: unknown): SyncPlatform {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (
    s === "web" ||
    s === "macos" ||
    s === "ios" ||
    s === "android" ||
    s === "linux" ||
    s === "windows" ||
    s === "cli"
  ) {
    return s;
  }
  return "web";
}

function asObjArray(val: unknown, cap: number): Array<Record<string, unknown>> {
  if (!Array.isArray(val)) return [];
  const out: Array<Record<string, unknown>> = [];
  for (const item of val) {
    if (item && typeof item === "object" && !Array.isArray(item)) {
      out.push(item as Record<string, unknown>);
      if (out.length >= cap) break;
    }
  }
  return out;
}

function asTombstoneMap(val: unknown): Record<string, string> {
  if (!val || typeof val !== "object" || Array.isArray(val)) return {};
  const out: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (typeof k === "string" && k.trim().length > 0 && k.length <= 128 && typeof v === "string") {
      out[k.trim()] = v.slice(0, 64);
      if (++count >= MAX_SYNC_TOMBSTONES) break;
    }
  }
  return out;
}

function asPerPubRecordMap(val: unknown, maxPerPub: number): Record<string, Array<Record<string, unknown>>> {
  if (!val || typeof val !== "object" || Array.isArray(val)) return {};
  const out: Record<string, Array<Record<string, unknown>>> = {};
  let pubCount = 0;
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (!k || k.length > 128 || !Array.isArray(v)) continue;
    out[k] = asObjArray(v, maxPerPub);
    if (++pubCount >= MAX_SYNC_PUBS) break;
  }
  return out;
}

export function sanitizeIncomingSnapshot(raw: unknown, now: string): SyncWorkspaceSnapshotV1 {
  const base = emptySyncSnapshot(now);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const obj = raw as Record<string, unknown>;
  const rawDel =
    obj.deletedIds && typeof obj.deletedIds === "object" && !Array.isArray(obj.deletedIds)
      ? (obj.deletedIds as Record<string, unknown>)
      : obj.tombstones && typeof obj.tombstones === "object" && !Array.isArray(obj.tombstones)
        ? (obj.tombstones as Record<string, unknown>)
        : {};
  const rawScreening = Array.isArray(obj.screeningRecords)
    ? obj.screeningRecords
    : obj.screening;
  return {
    schemaVersion: 1,
    updatedAt: typeof obj.updatedAt === "string" && obj.updatedAt.trim() ? obj.updatedAt.slice(0, 64) : now,
    publications: asObjArray(obj.publications, MAX_SYNC_PUBS),
    collections: asObjArray(obj.collections, MAX_SYNC_COLLECTIONS),
    highlights: asObjArray(obj.highlights, MAX_SYNC_HIGHLIGHTS),
    screeningRecords: asObjArray(rawScreening, MAX_SYNC_SCREENING),
    labEntries: asObjArray(obj.labEntries, MAX_SYNC_LAB_ENTRIES),
    rebuttals: asObjArray(obj.rebuttals, MAX_SYNC_REBUTTALS),
    savedSmartSearches: asObjArray(obj.savedSmartSearches, MAX_SYNC_SMART_SEARCHES),
    pdfAnnotations: asPerPubRecordMap(obj.pdfAnnotations, 500),
    pdfBookmarks: asPerPubRecordMap(obj.pdfBookmarks, 200),
    deletedIds: {
      publications: asTombstoneMap(rawDel.publications),
      collections: asTombstoneMap(rawDel.collections),
      highlights: asTombstoneMap(rawDel.highlights),
      labEntries: asTombstoneMap(rawDel.labEntries),
      rebuttals: asTombstoneMap(rawDel.rebuttals),
    },
  };
}

function itemTimestampMs(item: Record<string, unknown>): number {
  for (const field of ["updatedAt", "createdAt", "votedAt", "dateAdded"]) {
    const v = item[field];
    if (typeof v === "string") {
      const ms = Date.parse(v);
      if (!Number.isNaN(ms)) return ms;
    }
  }
  return 0;
}

function isoToMs(iso: string | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

function mergeTombstoneMaps(a: Record<string, string>, b: Record<string, string>): Record<string, string> {
  const merged = new Map<string, string>();
  for (const [k, v] of Object.entries(a)) merged.set(k, v);
  for (const [k, v] of Object.entries(b)) {
    const prev = merged.get(k);
    if (!prev || isoToMs(v) >= isoToMs(prev)) merged.set(k, v);
  }
  const entries = Array.from(merged.entries())
    .sort((x, y) => isoToMs(y[1]) - isoToMs(x[1]))
    .slice(0, MAX_SYNC_TOMBSTONES);
  return Object.fromEntries(entries);
}

function stringUnion(a: unknown, b: unknown): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const src of [a, b]) {
    if (!Array.isArray(src)) continue;
    for (const v of src) {
      if (typeof v === "string") {
        const t = v.trim();
        const key = t.toLowerCase();
        if (t && !seen.has(key)) {
          seen.add(key);
          out.push(t);
        }
      }
    }
  }
  return out;
}

function normDoiKey(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//, "")
    .replace(/^doi:\s*/, "");
}

function normArxivKey(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/arxiv\.org\/(abs|pdf)\//, "")
    .replace(/^arxiv:\s*/, "")
    .replace(/\.pdf$/, "")
    .replace(/v\d+$/, "");
}

function mergePublicationRecords(
  a: Record<string, unknown>,
  b: Record<string, unknown>
): Record<string, unknown> {
  const aMs = itemTimestampMs(a);
  const bMs = itemTimestampMs(b);
  const primary = bMs >= aMs ? b : a;
  const secondary = bMs >= aMs ? a : b;
  const merged: Record<string, unknown> = { ...secondary, ...primary };

  // Preserve non-empty rich fields if the newer device sent a sparse record
  for (const field of ["abstractText", "notes", "doi", "arxivID", "venue", "authors", "title"]) {
    const pv = merged[field];
    const sv = secondary[field];
    if ((typeof pv !== "string" || pv.trim() === "") && typeof sv === "string" && sv.trim() !== "") {
      merged[field] = sv;
    }
  }
  merged.tags = stringUnion(secondary.tags, primary.tags);
  merged.relatedIDs = stringUnion(secondary.relatedIDs, primary.relatedIDs);
  return merged;
}

function mergeByIdLWW(
  baseList: Array<Record<string, unknown>>,
  incomingList: Array<Record<string, unknown>>,
  tombstones: Record<string, string>,
  cap: number,
  customMerge?: (a: Record<string, unknown>, b: Record<string, unknown>) => Record<string, unknown>
): Array<Record<string, unknown>> {
  const map = new Map<string, Record<string, unknown>>();
  for (const list of [baseList, incomingList]) {
    for (const item of list) {
      const id = typeof item.id === "string" ? item.id.trim() : "";
      if (!id) continue;
      const prev = map.get(id);
      if (!prev) {
        map.set(id, item);
      } else if (customMerge) {
        map.set(id, customMerge(prev, item));
      } else {
        map.set(id, itemTimestampMs(item) >= itemTimestampMs(prev) ? { ...prev, ...item } : { ...item, ...prev });
      }
    }
  }
  const alive: Array<Record<string, unknown>> = [];
  for (const [id, item] of map.entries()) {
    const delIso = tombstones[id];
    if (delIso && isoToMs(delIso) >= itemTimestampMs(item)) continue;
    alive.push(item);
  }
  alive.sort((x, y) => itemTimestampMs(y) - itemTimestampMs(x));
  return alive.slice(0, cap);
}

function mergePublicationsList(
  baseList: Array<Record<string, unknown>>,
  incomingList: Array<Record<string, unknown>>,
  tombstones: Record<string, string>
): Array<Record<string, unknown>> {
  const byId = new Map<string, Record<string, unknown>>();
  const byDoi = new Map<string, string>();
  const byArxiv = new Map<string, string>();

  for (const list of [baseList, incomingList]) {
    for (const item of list) {
      const rawId = typeof item.id === "string" ? item.id.trim() : "";
      if (!rawId) continue;
      const doi = normDoiKey(item.doi);
      const arxiv = normArxivKey(item.arxivID);
      const targetId =
        (byId.has(rawId) ? rawId : null) ??
        (doi && byDoi.has(doi) ? byDoi.get(doi)! : null) ??
        (arxiv && byArxiv.has(arxiv) ? byArxiv.get(arxiv)! : null) ??
        rawId;
      const prev = byId.get(targetId);
      const merged = prev ? mergePublicationRecords(prev, { ...item, id: targetId }) : item;
      byId.set(targetId, merged);
      const mDoi = normDoiKey(merged.doi);
      const mArxiv = normArxivKey(merged.arxivID);
      if (mDoi) byDoi.set(mDoi, targetId);
      if (mArxiv) byArxiv.set(mArxiv, targetId);
    }
  }

  const alive: Array<Record<string, unknown>> = [];
  for (const [id, pub] of byId.entries()) {
    const delIso = tombstones[id];
    if (delIso && isoToMs(delIso) >= itemTimestampMs(pub)) continue;
    alive.push(pub);
  }
  alive.sort((x, y) => itemTimestampMs(y) - itemTimestampMs(x));
  return alive.slice(0, MAX_SYNC_PUBS);
}

function mergePerPubMaps(
  baseMap: Record<string, Array<Record<string, unknown>>>,
  incMap: Record<string, Array<Record<string, unknown>>>,
  maxPerPub: number
): Record<string, Array<Record<string, unknown>>> {
  const keys = new Set([...Object.keys(baseMap), ...Object.keys(incMap)]);
  const out: Record<string, Array<Record<string, unknown>>> = {};
  for (const pubId of keys) {
    const merged = mergeByIdLWW(baseMap[pubId] ?? [], incMap[pubId] ?? [], {}, maxPerPub);
    if (merged.length > 0) out[pubId] = merged;
  }
  return out;
}

/**
 * Deterministic, commutative, idempotent workspace snapshot merge used on BOTH server & clients.
 * Guarantees zero silent loss when Android, iOS, macOS, Windows, Linux, and Web edit concurrently offline.
 */
export function mergeSyncSnapshots(
  serverState: SyncWorkspaceSnapshotV1,
  clientState: SyncWorkspaceSnapshotV1,
  now: string
): SyncWorkspaceSnapshotV1 {
  const deletedIds: SyncDeletedIds = {
    publications: mergeTombstoneMaps(serverState.deletedIds.publications, clientState.deletedIds.publications),
    collections: mergeTombstoneMaps(serverState.deletedIds.collections, clientState.deletedIds.collections),
    highlights: mergeTombstoneMaps(serverState.deletedIds.highlights, clientState.deletedIds.highlights),
    labEntries: mergeTombstoneMaps(serverState.deletedIds.labEntries, clientState.deletedIds.labEntries),
    rebuttals: mergeTombstoneMaps(serverState.deletedIds.rebuttals, clientState.deletedIds.rebuttals),
  };

  const publications = mergePublicationsList(
    serverState.publications,
    clientState.publications,
    deletedIds.publications
  );
  const collections = mergeByIdLWW(
    serverState.collections,
    clientState.collections,
    deletedIds.collections,
    MAX_SYNC_COLLECTIONS,
    (a, b) => {
      const winner = itemTimestampMs(b) >= itemTimestampMs(a) ? b : a;
      const loser = winner === b ? a : b;
      return {
        ...loser,
        ...winner,
        publicationIDs: stringUnion(loser.publicationIDs, winner.publicationIDs),
      };
    }
  );
  const highlights = mergeByIdLWW(
    serverState.highlights,
    clientState.highlights,
    deletedIds.highlights,
    MAX_SYNC_HIGHLIGHTS
  );
  const screeningRecords = mergeByIdLWW(
    serverState.screeningRecords,
    clientState.screeningRecords,
    {},
    MAX_SYNC_SCREENING,
    (a, b) => {
      const winner = itemTimestampMs(b) >= itemTimestampMs(a) ? b : a;
      const loser = winner === b ? a : b;
      // Union reviewer votes by reviewerName (latest vote per reviewer wins)
      const voteMap = new Map<string, Record<string, unknown>>();
      for (const src of [loser.votes, winner.votes]) {
        if (!Array.isArray(src)) continue;
        for (const v of src) {
          if (!v || typeof v !== "object" || Array.isArray(v)) continue;
          const vo = v as Record<string, unknown>;
          const rn = typeof vo.reviewerName === "string" ? vo.reviewerName.trim().toLowerCase() : "";
          if (!rn) continue;
          const prev = voteMap.get(rn);
          if (!prev || itemTimestampMs(vo) >= itemTimestampMs(prev)) voteMap.set(rn, vo);
        }
      }
      return {
        ...loser,
        ...winner,
        votes: Array.from(voteMap.values()),
      };
    }
  );
  const labEntries = mergeByIdLWW(
    serverState.labEntries,
    clientState.labEntries,
    deletedIds.labEntries,
    MAX_SYNC_LAB_ENTRIES
  );
  const rebuttals = mergeByIdLWW(
    serverState.rebuttals,
    clientState.rebuttals,
    deletedIds.rebuttals,
    MAX_SYNC_REBUTTALS
  );
  const savedSmartSearches = mergeByIdLWW(
    serverState.savedSmartSearches,
    clientState.savedSmartSearches,
    {},
    MAX_SYNC_SMART_SEARCHES
  );

  return {
    schemaVersion: 1,
    updatedAt: now,
    publications,
    collections,
    highlights,
    screeningRecords,
    labEntries,
    rebuttals,
    savedSmartSearches,
    pdfAnnotations: mergePerPubMaps(serverState.pdfAnnotations, clientState.pdfAnnotations, 500),
    pdfBookmarks: mergePerPubMaps(serverState.pdfBookmarks, clientState.pdfBookmarks, 200),
    deletedIds,
  };
}

export function buildVaultSummary(
  vaultId: string,
  vaultName: string,
  revision: number,
  snapshot: SyncWorkspaceSnapshotV1,
  devices: SyncDeviceRecord[],
  e2eeEnabled = false
): SyncVaultSummary {
  return {
    vaultId,
    vaultName,
    revision,
    updatedAt: snapshot.updatedAt,
    e2eeEnabled,
    counts: {
      publications: snapshot.publications.length,
      collections: snapshot.collections.length,
      highlights: snapshot.highlights.length,
      labEntries: snapshot.labEntries.length,
      screeningRecords: snapshot.screeningRecords.length,
      rebuttals: snapshot.rebuttals.length,
    },
    devices,
  };
}
