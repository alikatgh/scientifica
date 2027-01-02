// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Scientifica Collaboration Engine — Pure HTTP Router, Auth & Blind PRISMA Logic.

import { handleArxivSearchProxy, handleOAPdfProxy } from "./oaProxy.js";
import {
  MAX_SYNC_BODY_BYTES,
  generateSyncSecret,
  normalizePlatform,
  sanitizeIncomingSnapshot,
  sha256Hex,
  validateEncryptedEnvelope,
  type SyncBackend,
  type SyncDeviceRecord,
} from "./syncEngine.js";

export const MAX_BODY_BYTES = 524_288; // 512 KiB strict cap per request
export const MAX_SYNC_PUBLICATIONS = 200;
const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // Unambiguous charset (no 0/O/1/I)

export interface RoomSummary {
  roomId: string;
  name: string;
  inviteCode: string;
  blindScreening: boolean;
  memberToken?: string;
}

export interface SharedRoomMemberDTO {
  memberName: string;
  memberORCID: string;
  role: string;
  joinedAt: string;
}

export interface PaperDiscussionCommentDTO {
  id: string;
  roomID: string;
  publicationKey: string;
  publicationTitle: string;
  pageNumber: number | null;
  quotedPassage: string;
  authorName: string;
  authorORCID: string;
  body: string;
  createdAt: string;
}

export interface PrismaVoteRecord {
  id: string;
  publicationKey: string;
  reviewerName: string;
  decision: string;
  exclusionReason: string | null;
  rationale: string;
  votedAt: string;
}

export interface RemoteRoomSnapshotDTO {
  roomId: string;
  roomName: string;
  inviteCode: string;
  blindScreening: boolean;
  members: SharedRoomMemberDTO[];
  publications: unknown[];
  comments: PaperDiscussionCommentDTO[];
  prismaVotes: PrismaVoteRecord[];
}

export interface CollabBackend {
  createRoom(input: {
    roomId: string;
    name: string;
    inviteCode: string;
    memberName: string;
    memberORCID: string;
    blindScreening: boolean;
    now: string;
  }): Promise<RoomSummary>;

  joinRoom(input: {
    inviteCode: string;
    memberName: string;
    memberORCID: string;
    role: string;
    now: string;
  }): Promise<RoomSummary | null>;

  getSnapshot(input: {
    roomId: string;
    inviteCode: string;
    reviewer: string;
    memberToken?: string;
  }): Promise<{ status: "ok"; snapshot: RemoteRoomSnapshotDTO } | { status: "not_found" | "forbidden" }>;

  syncPublications(input: {
    roomId: string;
    inviteCode: string;
    memberName: string;
    memberToken?: string;
    publications: Array<{ id: string; payload: Record<string, unknown> }>;
    now: string;
  }): Promise<{ status: "ok"; syncedCount: number } | { status: "not_found" | "forbidden" }>;

  postComment(input: {
    roomId: string;
    inviteCode: string;
    memberToken?: string;
    comment: PaperDiscussionCommentDTO;
  }): Promise<{ status: "ok"; id: string } | { status: "not_found" | "forbidden" }>;

  submitPrismaVote(input: {
    roomId: string;
    inviteCode: string;
    memberToken?: string;
    vote: PrismaVoteRecord;
  }): Promise<{ status: "ok"; votedAt: string } | { status: "not_found" | "forbidden" }>;
}

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function isoNowNoFractional(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function normalizeISO8601(raw: string | undefined): string {
  if (!raw || typeof raw !== "string") return isoNowNoFractional();
  const parsed = Date.parse(raw);
  if (Number.isNaN(parsed)) return isoNowNoFractional();
  return new Date(parsed).toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function generateInviteCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let raw = "";
  for (const b of bytes) {
    raw += INVITE_ALPHABET[b % INVITE_ALPHABET.length];
  }
  return `SCI-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

export function generateMemberToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Per-isolate sliding-window rate limiter keyed by Cloudflare edge client IP
const ipRateWindows = new Map<string, { count: number; resetAt: number }>();

function checkIpRateLimit(request: Request, bucket: string, maxPerMin: number): boolean {
  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip) return true; // Unit tests without edge headers bypass isolate limiter
  const now = Date.now();
  const key = `${bucket}:${ip}`;
  const entry = ipRateWindows.get(key);
  if (!entry || now >= entry.resetAt) {
    if (ipRateWindows.size > 4096) ipRateWindows.clear();
    ipRateWindows.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= maxPerMin) return false;
  entry.count += 1;
  return true;
}

export async function timingSafeEqualStrings(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const arrA = new Uint8Array(hashA);
  const arrB = new Uint8Array(hashB);
  if (arrA.length !== arrB.length) return false;
  let diff = 0;
  for (let i = 0; i < arrA.length; i++) {
    diff |= (arrA[i] ?? 0) ^ (arrB[i] ?? 0);
  }
  return diff === 0;
}

/**
 * Enforces blind dual-reviewer PRISMA screening:
 * When blindScreening is enabled, other reviewers' votes for a publicationKey remain hidden
 * until the requesting reviewer has submitted their own vote for that publicationKey.
 */
export function filterBlindPrismaVotes(
  votes: PrismaVoteRecord[],
  blindScreening: boolean,
  requestingReviewer: string
): PrismaVoteRecord[] {
  const normalizedRequester = requestingReviewer.trim().toLowerCase();
  const votedPubKeys = new Set<string>();
  if (blindScreening && normalizedRequester.length > 0) {
    for (const v of votes) {
      if (v.reviewerName.trim().toLowerCase() === normalizedRequester) {
        votedPubKeys.add(v.publicationKey);
      }
    }
  }

  return votes
    .filter((v) => {
      if (!blindScreening) return true;
      if (normalizedRequester.length === 0) return false;
      if (v.reviewerName.trim().toLowerCase() === normalizedRequester) return true;
      return votedPubKeys.has(v.publicationKey);
    })
    .map((v) => ({
      ...v,
      exclusionReason: v.exclusionReason && v.exclusionReason.length > 0 ? v.exclusionReason : null,
      votedAt: normalizeISO8601(v.votedAt),
    }));
}

function corsHeaders(origin: string | null): Record<string, string> {
  const allowed =
    origin !== null &&
    (/^https:\/\/([a-z0-9-]+\.)*aulenor\.com$/i.test(origin) ||
      /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin));
  const headers: Record<string, string> = {
    "Vary": "Origin",
  };
  if (allowed && origin) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] =
      "Content-Type, X-Scientifica-Invite, X-Scientifica-Member-Token, X-Scientifica-Sync-Secret";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}

function jsonResponse(payload: unknown, status = 200, origin: string | null = null): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...corsHeaders(origin),
    },
  });
}

async function readBoundedJSON(request: Request, maxBytes = MAX_BODY_BYTES): Promise<Record<string, unknown>> {
  const contentLength = request.headers.get("content-length");
  if (contentLength && Number(contentLength) > maxBytes) {
    throw new HttpError(413, `Request payload exceeds ${Math.round(maxBytes / 1024)} KiB limit.`);
  }
  const reader = request.body?.getReader();
  if (!reader) return {};
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          throw new HttpError(413, `Request payload exceeds ${Math.round(maxBytes / 1024)} KiB limit.`);
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const text = new TextDecoder().decode(merged).trim();
  if (!text) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new HttpError(400, "Malformed JSON payload.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpError(400, "JSON body must be an object.");
  }
  return parsed as Record<string, unknown>;
}

function requireNonEmptyString(val: unknown, field: string, maxLen = 400): string {
  if (typeof val !== "string") throw new HttpError(400, `Field '${field}' is required.`);
  const trimmed = val.trim();
  if (trimmed.length === 0) throw new HttpError(400, `Field '${field}' must not be empty.`);
  if (trimmed.length > maxLen) throw new HttpError(400, `Field '${field}' exceeds maximum length (${maxLen}).`);
  return trimmed;
}

function optionalString(val: unknown, maxLen = 2000): string {
  if (typeof val !== "string") return "";
  return val.trim().slice(0, maxLen);
}

export async function handleCollabRequest(
  request: Request,
  backend: CollabBackend,
  syncBackend?: SyncBackend
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();
  const origin = request.headers.get("Origin");

  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }

  const respond = (payload: unknown, status = 200) => jsonResponse(payload, status, origin);

  try {
    if (method === "GET" && (path === "/health" || path === "/")) {
      return respond({
        status: "ok",
        service: "scientifica-collab-worker",
        version: "7.2.0",
        storage: "sqlite-durable-objects",
        blindScreeningSupported: true,
        browserCorsSupported: true,
        openAccessPdfRelaySupported: true,
        crossDeviceSyncSupported: Boolean(syncBackend),
        e2eeSyncSupported: Boolean(syncBackend),
        timestamp: isoNowNoFractional(),
      });
    }

    // MARK: - Personal Cross-Device Workspace Sync API (Web, macOS, iOS, Android, Linux, Windows)
    if (path.startsWith("/api/sync/")) {
      if (!syncBackend) {
        throw new HttpError(503, "Cross-device sync backend unavailable.");
      }
      if (url.searchParams.has("secret") || url.searchParams.has("syncSecret")) {
        throw new HttpError(400, "Pass sync secret via X-Scientifica-Sync-Secret header, not URL query string.");
      }
      if (method === "POST" && path === "/api/sync/vaults") {
        if (!checkIpRateLimit(request, "sync-create", 30)) {
          throw new HttpError(429, "Rate limit exceeded for sync vault creation. Retry in 60s.");
        }
        const body = await readBoundedJSON(request, MAX_BODY_BYTES);
        const vaultName = optionalString(body.vaultName, 120) || "Personal Research Vault";
        const deviceId = optionalString(body.deviceId, 80) || crypto.randomUUID();
        const deviceName = optionalString(body.deviceName, 120) || "Scientifica Device";
        const platform = normalizePlatform(body.devicePlatform);
        const e2eeEnabled = body.e2eeEnabled === true;
        const now = isoNowNoFractional();
        const vaultId = crypto.randomUUID();
        const syncSecret = generateSyncSecret();
        const secretHash = await sha256Hex(syncSecret);
        const device: SyncDeviceRecord = {
          deviceId,
          deviceName,
          platform,
          lastSeenAt: now,
          lastRevision: 0,
        };
        const created = await syncBackend.createVault({
          vaultId,
          vaultName,
          secretHash,
          e2eeEnabled,
          device,
          now,
        });
        const serverOrigin = `${url.protocol}//${url.host}`;
        const pairingUri = `scientifica://sync?vault=${encodeURIComponent(vaultId)}&secret=${encodeURIComponent(syncSecret)}&server=${encodeURIComponent(serverOrigin)}${created.e2eeEnabled ? "&e2ee=1" : ""}`;
        console.log(JSON.stringify({ event: "sync_vault_created", vaultId, platform, e2ee: created.e2eeEnabled }));
        return respond(
          {
            vaultId: created.vaultId,
            vaultName: created.vaultName,
            syncSecret,
            e2eeEnabled: created.e2eeEnabled,
            pairingUri,
            serverUrl: serverOrigin,
            revision: created.revision,
            createdAt: created.createdAt,
          },
          201
        );
      }

      const syncMatch = path.match(/^\/api\/sync\/vaults\/([a-zA-Z0-9_-]{8,80})\/(status|pull|push)$/);
      if (!syncMatch) {
        throw new HttpError(404, "Unknown sync endpoint.");
      }
      const vaultId = syncMatch[1]!;
      const action = syncMatch[2]!;
      const rawSecret = request.headers.get("X-Scientifica-Sync-Secret")?.trim() ?? "";
      if (!rawSecret || rawSecret.length < 16 || rawSecret.length > 256) {
        throw new HttpError(401, "Valid X-Scientifica-Sync-Secret header is required.");
      }
      const secretHash = await sha256Hex(rawSecret);

      if (method === "GET" && action === "status") {
        if (!checkIpRateLimit(request, "sync-rw", 180)) {
          throw new HttpError(429, "Rate limit exceeded for sync status. Retry in 60s.");
        }
        const res = await syncBackend.getVaultStatus({ vaultId, secretHash });
        if (res.status !== "ok") {
          throw new HttpError(res.status === "not_found" ? 404 : 403, res.status === "not_found" ? "Sync vault not found." : "Invalid sync vault secret.");
        }
        return respond(res.summary);
      }

      if (method === "GET" && action === "pull") {
        if (!checkIpRateLimit(request, "sync-rw", 120)) {
          throw new HttpError(429, "Rate limit exceeded for sync pull. Retry in 60s.");
        }
        const devId = url.searchParams.get("deviceId")?.trim().slice(0, 80);
        const devName = url.searchParams.get("deviceName")?.trim().slice(0, 120);
        const devPlatform = url.searchParams.get("platform");
        const device: SyncDeviceRecord | undefined = devId
          ? {
              deviceId: devId,
              deviceName: devName || "Scientifica Device",
              platform: normalizePlatform(devPlatform),
              lastSeenAt: isoNowNoFractional(),
              lastRevision: 0,
            }
          : undefined;
        const res = await syncBackend.pullVault({ vaultId, secretHash, device });
        if (res.status !== "ok") {
          throw new HttpError(res.status === "not_found" ? 404 : 403, res.status === "not_found" ? "Sync vault not found." : "Invalid sync vault secret.");
        }
        return respond({
          ...res.summary,
          snapshot: res.snapshot,
          encryptedEnvelope: res.encryptedEnvelope ?? null,
        });
      }

      if (method === "POST" && action === "push") {
        if (!checkIpRateLimit(request, "sync-rw", 120)) {
          throw new HttpError(429, "Rate limit exceeded for sync push. Retry in 60s.");
        }
        const body = await readBoundedJSON(request, MAX_SYNC_BODY_BYTES);
        const now = isoNowNoFractional();
        const deviceId = optionalString(body.deviceId, 80) || "unknown-device";
        const deviceName = optionalString(body.deviceName, 120) || "Scientifica Device";
        const platform = normalizePlatform(body.devicePlatform);
        const baseRevision =
          typeof body.baseRevision === "number" && Number.isFinite(body.baseRevision) && body.baseRevision >= 0
            ? Math.floor(body.baseRevision)
            : 0;
        const hasEnvelope = body.encryptedEnvelope !== undefined && body.encryptedEnvelope !== null;
        const encryptedEnvelope = hasEnvelope ? validateEncryptedEnvelope(body.encryptedEnvelope) : undefined;
        if (hasEnvelope && !encryptedEnvelope) {
          throw new HttpError(400, "Malformed encryptedEnvelope (expected v:1, AES-256-GCM, HKDF-SHA256, 12-byte base64url iv, non-empty ct).");
        }
        const incoming = encryptedEnvelope ? undefined : sanitizeIncomingSnapshot(body.snapshot, now);
        const device: SyncDeviceRecord = {
          deviceId,
          deviceName,
          platform,
          lastSeenAt: now,
          lastRevision: baseRevision,
        };
        const res = await syncBackend.pushVault({
          vaultId,
          secretHash,
          device,
          baseRevision,
          incoming,
          encryptedEnvelope: encryptedEnvelope ?? undefined,
          now,
        });
        if (res.status === "conflict") {
          return respond(
            {
              ok: false,
              conflict: true,
              ...res.summary,
              encryptedEnvelope: res.encryptedEnvelope,
            },
            409
          );
        }
        if (res.status === "e2ee_required") {
          throw new HttpError(409, "This sync vault enforces Zero-Knowledge E2EE; plaintext pushes are rejected.");
        }
        if (res.status !== "ok") {
          throw new HttpError(res.status === "not_found" ? 404 : 403, res.status === "not_found" ? "Sync vault not found." : "Invalid sync vault secret.");
        }
        console.log(
          JSON.stringify({
            event: "sync_vault_pushed",
            vaultId,
            platform,
            revision: res.summary.revision,
            e2ee: res.summary.e2eeEnabled,
            pubs: res.summary.counts.publications,
          })
        );
        return respond({
          ok: true,
          ...res.summary,
          snapshot: res.snapshot,
          encryptedEnvelope: res.encryptedEnvelope ?? null,
        });
      }

      throw new HttpError(405, `Method ${method} not allowed for ${path}.`);
    }

    if (method === "GET" && path === "/api/oa-pdf") {
      if (!checkIpRateLimit(request, "oa-pdf", 30)) {
        return new Response(JSON.stringify({ error: "Rate limit exceeded for OA PDF relay. Retry in 60s." }), {
          status: 429,
          headers: { "Content-Type": "application/json; charset=utf-8", "Retry-After": "60", ...corsHeaders(origin) },
        });
      }
      return await handleOAPdfProxy(url.searchParams.get("url"), corsHeaders(origin));
    }

    if (method === "GET" && path === "/api/search/arxiv") {
      return await handleArxivSearchProxy(
        url.searchParams.get("q"),
        url.searchParams.get("max"),
        url.searchParams.get("sort"),
        corsHeaders(origin)
      );
    }

    if (method === "POST" && path === "/api/rooms") {
      if (!checkIpRateLimit(request, "create-room", 12)) {
        return new Response(JSON.stringify({ error: "Too many lab rooms created. Retry in 60s." }), {
          status: 429,
          headers: { "Content-Type": "application/json; charset=utf-8", "Retry-After": "60", ...corsHeaders(origin) },
        });
      }
      const body = await readBoundedJSON(request);
      const name = requireNonEmptyString(body.name, "name", 160);
      const memberName = requireNonEmptyString(body.memberName, "memberName", 120);
      const memberORCID = optionalString(body.memberORCID, 64);
      const blindScreening = body.blindScreening === false ? false : true;

      const created = await backend.createRoom({
        roomId: crypto.randomUUID(),
        name,
        inviteCode: generateInviteCode(),
        memberName,
        memberORCID,
        blindScreening,
        now: isoNowNoFractional(),
      });
      console.log(JSON.stringify({ event: "room_created", roomId: created.roomId, blindScreening: created.blindScreening }));
      return respond(created, 201);
    }

    if (method === "POST" && path === "/api/rooms/join") {
      if (!checkIpRateLimit(request, "join-room", 30)) {
        return new Response(JSON.stringify({ error: "Too many join attempts. Retry in 60s." }), {
          status: 429,
          headers: { "Content-Type": "application/json; charset=utf-8", "Retry-After": "60", ...corsHeaders(origin) },
        });
      }
      const body = await readBoundedJSON(request);
      const inviteCode = requireNonEmptyString(body.inviteCode, "inviteCode", 64).toUpperCase();
      if (!/^[A-Z0-9-]{6,40}$/.test(inviteCode)) {
        throw new HttpError(400, "Invalid invite code format.");
      }
      const memberName = requireNonEmptyString(body.memberName, "memberName", 120);
      const memberORCID = optionalString(body.memberORCID, 64);
      const rawRole = optionalString(body.role, 40) || "Co-Author";
      // Never allow self-escalation to PI / Admin via public invite join
      const allowedJoinRoles = new Set(["Co-Author", "Reviewer", "Statistician", "Observer"]);
      const role = allowedJoinRoles.has(rawRole) ? rawRole : "Co-Author";

      const joined = await backend.joinRoom({
        inviteCode,
        memberName,
        memberORCID,
        role,
        now: isoNowNoFractional(),
      });
      if (!joined) throw new HttpError(404, "No lab room matches that invite code.");
      console.log(JSON.stringify({ event: "room_joined", roomId: joined.roomId, role }));
      return respond(joined);
    }

    const roomMatch = /^\/api\/rooms\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(snapshot|sync|comments|prisma-vote)$/i.exec(path);
    if (!roomMatch) {
      throw new HttpError(404, "Endpoint not found.");
    }
    const roomId = roomMatch[1] ?? "";
    const action = roomMatch[2] ?? "";

    const headerMemberToken = (request.headers.get("X-Scientifica-Member-Token") ?? "").trim() || undefined;

    if (method === "GET" && action === "snapshot") {
      if (url.searchParams.has("inviteCode")) {
        throw new HttpError(400, "Pass invite code via X-Scientifica-Invite header, not URL query string.");
      }
      const inviteCode = (request.headers.get("X-Scientifica-Invite") ?? "").trim();
      if (!/^[A-Z0-9-]{6,40}$/i.test(inviteCode)) {
        throw new HttpError(403, "Invalid invite code for this lab room.");
      }
      const reviewer = url.searchParams.get("reviewer") ?? "";
      const res = await backend.getSnapshot({ roomId, inviteCode, reviewer, memberToken: headerMemberToken });
      if (res.status !== "ok") {
        throw new HttpError(res.status === "not_found" ? 404 : 403, res.status === "not_found" ? "Lab room not found." : "Invalid invite code or member credentials for this lab room.");
      }
      return respond(res.snapshot);
    }

    if (method === "POST" && action === "sync") {
      const body = await readBoundedJSON(request);
      const inviteCode = (request.headers.get("X-Scientifica-Invite") ?? requireNonEmptyString(body.inviteCode, "inviteCode", 64)).trim();
      const memberName = requireNonEmptyString(body.memberName, "memberName", 120);
      const memberToken = headerMemberToken ?? (optionalString(body.memberToken, 128) || undefined);
      if (!Array.isArray(body.publications)) {
        throw new HttpError(400, "Field 'publications' must be an array.");
      }
      if (body.publications.length > MAX_SYNC_PUBLICATIONS) {
        throw new HttpError(400, `At most ${MAX_SYNC_PUBLICATIONS} publications may be synced per request.`);
      }
      const pubs: Array<{ id: string; payload: Record<string, unknown> }> = [];
      for (const pub of body.publications) {
        if (!pub || typeof pub !== "object" || Array.isArray(pub)) continue;
        const pubObj = pub as Record<string, unknown>;
        const rawId = typeof pubObj.id === "string" ? pubObj.id.trim() : "";
        const pubId = rawId.length > 0 && rawId.length <= 128 ? rawId : crypto.randomUUID();
        pubs.push({ id: pubId, payload: pubObj });
      }
      const res = await backend.syncPublications({
        roomId,
        inviteCode,
        memberName,
        memberToken,
        publications: pubs,
        now: isoNowNoFractional(),
      });
      if (res.status !== "ok") {
        throw new HttpError(res.status === "not_found" ? 404 : 403, res.status === "not_found" ? "Lab room not found." : "Insufficient permissions or invalid credentials for this lab room.");
      }
      console.log(JSON.stringify({ event: "room_synced", roomId, count: res.syncedCount }));
      return respond({ ok: true, syncedCount: res.syncedCount });
    }

    if (method === "POST" && action === "comments") {
      const body = await readBoundedJSON(request);
      const inviteCode = (request.headers.get("X-Scientifica-Invite") ?? requireNonEmptyString(body.inviteCode, "inviteCode", 64)).trim();
      const memberToken = headerMemberToken ?? (optionalString(body.memberToken, 128) || undefined);
      const comment = body.comment as Record<string, unknown> | undefined;
      if (!comment || typeof comment !== "object" || Array.isArray(comment)) {
        throw new HttpError(400, "Field 'comment' is required.");
      }
      const dto: PaperDiscussionCommentDTO = {
        id: optionalString(comment.id, 64) || crypto.randomUUID(),
        roomID: roomId,
        publicationKey: requireNonEmptyString(comment.publicationKey, "comment.publicationKey", 200),
        publicationTitle: requireNonEmptyString(comment.publicationTitle, "comment.publicationTitle", 300),
        pageNumber:
          typeof comment.pageNumber === "number" &&
          Number.isInteger(comment.pageNumber) &&
          comment.pageNumber >= 1 &&
          comment.pageNumber <= 100_000
            ? comment.pageNumber
            : null,
        quotedPassage: optionalString(comment.quotedPassage, 2000),
        authorName: requireNonEmptyString(comment.authorName, "comment.authorName", 120),
        authorORCID: optionalString(comment.authorORCID, 64),
        body: requireNonEmptyString(comment.body, "comment.body", 4000),
        createdAt: normalizeISO8601(typeof comment.createdAt === "string" ? comment.createdAt : undefined),
      };
      const res = await backend.postComment({ roomId, inviteCode, memberToken, comment: dto });
      if (res.status !== "ok") {
        throw new HttpError(res.status === "not_found" ? 404 : 403, res.status === "not_found" ? "Lab room not found." : "Insufficient permissions or invalid credentials for this lab room.");
      }
      console.log(JSON.stringify({ event: "comment_posted", roomId, hasPageAnchor: dto.pageNumber !== null }));
      return respond({ ok: true, id: res.id }, 201);
    }

    if (method === "POST" && action === "prisma-vote") {
      const body = await readBoundedJSON(request);
      const inviteCode = (request.headers.get("X-Scientifica-Invite") ?? requireNonEmptyString(body.inviteCode, "inviteCode", 64)).trim();
      const memberToken = headerMemberToken ?? (optionalString(body.memberToken, 128) || undefined);
      const publicationKey = requireNonEmptyString(body.publicationKey, "publicationKey", 200);
      const reviewerName = requireNonEmptyString(body.reviewerName, "reviewerName", 120);
      const decision = requireNonEmptyString(body.decision, "decision", 32);
      const allowedDecisions = new Set(["Include", "Exclude", "Maybe", "Undecided"]);
      if (!allowedDecisions.has(decision)) {
        throw new HttpError(400, "Decision must be one of Include, Exclude, Maybe, Undecided.");
      }
      const exclusionReason = optionalString(body.exclusionReason, 120) || null;
      const rationale = optionalString(body.rationale, 2000);
      const vote: PrismaVoteRecord = {
        id: crypto.randomUUID(),
        publicationKey,
        reviewerName,
        decision,
        exclusionReason,
        rationale,
        votedAt: isoNowNoFractional(),
      };
      const res = await backend.submitPrismaVote({ roomId, inviteCode, memberToken, vote });
      if (res.status !== "ok") {
        throw new HttpError(res.status === "not_found" ? 404 : 403, res.status === "not_found" ? "Lab room not found." : "Insufficient permissions or invalid credentials for this lab room.");
      }
      console.log(JSON.stringify({ event: "prisma_vote_recorded", roomId, decision }));
      return respond({ ok: true, votedAt: res.votedAt });
    }

    throw new HttpError(405, `Method ${method} not allowed for ${path}.`);
  } catch (err) {
    if (err instanceof HttpError) {
      return respond({ error: err.message }, err.status);
    }
    console.error(JSON.stringify({ event: "unhandled_error", message: err instanceof Error ? err.message : String(err) }));
    return respond({ error: "Internal server error." }, 500);
  }
}
