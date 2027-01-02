// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Scientifica Collaboration Worker — SQLite-backed Durable Objects (1 DO per Lab Room).

import { DurableObject } from "cloudflare:workers";
import {
  filterBlindPrismaVotes,
  generateInviteCode,
  generateMemberToken,
  handleCollabRequest,
  normalizeISO8601,
  timingSafeEqualStrings,
  type CollabBackend,
  type PaperDiscussionCommentDTO,
  type PrismaVoteRecord,
  type RemoteRoomSnapshotDTO,
  type RoomSummary,
} from "./engine.js";
import {
  MAX_SYNC_DEVICES,
  buildVaultSummary,
  emptySyncSnapshot,
  mergeSyncSnapshots,
  sanitizeIncomingSnapshot,
  validateEncryptedEnvelope,
  type EncryptedSyncEnvelopeV1,
  type SyncBackend,
  type SyncDeviceRecord,
  type SyncVaultSummary,
  type SyncWorkspaceSnapshotV1,
} from "./syncEngine.js";

interface RoomMetaRow {
  [key: string]: SqlStorageValue;
  id: string;
  name: string;
  invite_code: string;
  blind_screening: number;
  created_at: string;
}

interface MemberRow {
  [key: string]: SqlStorageValue;
  member_name: string;
  member_orcid: string;
  role: string;
  joined_at: string;
  member_token: string | null;
}

interface PublicationRow {
  [key: string]: SqlStorageValue;
  publication_id: string;
  payload_json: string;
}

interface CommentRow {
  [key: string]: SqlStorageValue;
  id: string;
  room_id: string;
  publication_key: string;
  publication_title: string;
  page_number: number | null;
  quoted_passage: string;
  author_name: string;
  author_orcid: string;
  body: string;
  created_at: string;
}

interface VoteRow {
  [key: string]: SqlStorageValue;
  id: string;
  publication_key: string;
  reviewer_name: string;
  decision: string;
  exclusion_reason: string | null;
  rationale: string;
  voted_at: string;
}

interface InvitePointerRow {
  [key: string]: SqlStorageValue;
  room_id: string;
}

export class LabRoomDO extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS invite_pointer (
          singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
          room_id TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS room_meta (
          singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
          id TEXT NOT NULL,
          name TEXT NOT NULL,
          invite_code TEXT NOT NULL,
          blind_screening INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS room_members (
          member_name TEXT PRIMARY KEY,
          member_orcid TEXT NOT NULL DEFAULT '',
          role TEXT NOT NULL DEFAULT 'Co-Author',
          joined_at TEXT NOT NULL,
          member_token TEXT NOT NULL DEFAULT ''
        );
        CREATE TABLE IF NOT EXISTS room_publications (
          publication_id TEXT PRIMARY KEY,
          payload_json TEXT NOT NULL,
          updated_by TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS room_comments (
          id TEXT PRIMARY KEY,
          room_id TEXT NOT NULL,
          publication_key TEXT NOT NULL,
          publication_title TEXT NOT NULL,
          page_number INTEGER,
          quoted_passage TEXT NOT NULL DEFAULT '',
          author_name TEXT NOT NULL,
          author_orcid TEXT NOT NULL DEFAULT '',
          body TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS room_prisma_votes (
          id TEXT NOT NULL,
          publication_key TEXT NOT NULL,
          reviewer_name TEXT NOT NULL,
          decision TEXT NOT NULL,
          exclusion_reason TEXT,
          rationale TEXT NOT NULL DEFAULT '',
          voted_at TEXT NOT NULL,
          PRIMARY KEY (publication_key, reviewer_name)
        );
        CREATE TABLE IF NOT EXISTS sync_vault_meta (
          singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
          vault_id TEXT NOT NULL,
          vault_name TEXT NOT NULL,
          secret_hash TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 0,
          e2ee_enabled INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sync_vault_state (
          singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
          snapshot_json TEXT NOT NULL,
          encrypted_envelope_json TEXT NOT NULL DEFAULT ''
        );
        CREATE TABLE IF NOT EXISTS sync_vault_devices (
          device_id TEXT PRIMARY KEY,
          device_name TEXT NOT NULL,
          platform TEXT NOT NULL,
          last_seen_at TEXT NOT NULL,
          last_revision INTEGER NOT NULL DEFAULT 0
        );
      `);
      try {
        this.ctx.storage.sql.exec("ALTER TABLE room_members ADD COLUMN member_token TEXT NOT NULL DEFAULT ''");
      } catch {
        // Column already exists on fresh or migrated DOs
      }
      try {
        this.ctx.storage.sql.exec("ALTER TABLE sync_vault_meta ADD COLUMN e2ee_enabled INTEGER NOT NULL DEFAULT 0");
      } catch {
        // Column already exists
      }
      try {
        this.ctx.storage.sql.exec("ALTER TABLE sync_vault_state ADD COLUMN encrypted_envelope_json TEXT NOT NULL DEFAULT ''");
      } catch {
        // Column already exists
      }
    });
  }

  // Shard-per-invite-code pointer RPCs (zero global bottleneck, collision-safe)
  async registerInvite(roomId: string): Promise<boolean> {
    const existing = this.ctx.storage.sql
      .exec<InvitePointerRow>("SELECT room_id FROM invite_pointer WHERE singleton = 1")
      .toArray();
    if (existing.length > 0 && existing[0]?.room_id !== roomId) {
      return false;
    }
    this.ctx.storage.sql.exec(
      "INSERT OR IGNORE INTO invite_pointer (singleton, room_id) VALUES (1, ?)",
      roomId
    );
    return true;
  }

  async resolveInvite(): Promise<string | null> {
    const rows = this.ctx.storage.sql.exec<InvitePointerRow>(
      "SELECT room_id FROM invite_pointer WHERE singleton = 1"
    ).toArray();
    return rows[0]?.room_id ?? null;
  }

  // Per-room Lab Room RPCs
  async initRoom(input: {
    roomId: string;
    name: string;
    inviteCode: string;
    memberName: string;
    memberORCID: string;
    blindScreening: boolean;
    now: string;
  }): Promise<RoomSummary> {
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO room_meta (singleton, id, name, invite_code, blind_screening, created_at) VALUES (1, ?, ?, ?, ?, ?)",
      input.roomId,
      input.name,
      input.inviteCode,
      input.blindScreening ? 1 : 0,
      input.now
    );
    const memberToken = generateMemberToken();
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO room_members (member_name, member_orcid, role, joined_at, member_token) VALUES (?, ?, ?, ?, ?)",
      input.memberName,
      input.memberORCID,
      "PI / Admin",
      input.now,
      memberToken
    );
    return {
      roomId: input.roomId,
      name: input.name,
      inviteCode: input.inviteCode,
      blindScreening: input.blindScreening,
      memberToken,
    };
  }

  private async resolveMember(
    claimedName: string,
    memberToken?: string
  ): Promise<{ memberName: string; role: string } | null> {
    const rows = this.ctx.storage.sql
      .exec<MemberRow>("SELECT member_name, member_orcid, role, joined_at, member_token FROM room_members")
      .toArray();
    if (memberToken) {
      for (const r of rows) {
        if (r.member_token && (await timingSafeEqualStrings(r.member_token, memberToken))) {
          return { memberName: r.member_name, role: r.role };
        }
      }
      return null;
    }
    // Legacy client without token: only allow if claimed member exists AND has no token assigned
    const match = rows.find((r) => r.member_name.toLowerCase() === claimedName.trim().toLowerCase());
    if (!match || (match.member_token && match.member_token.length > 0)) return null;
    return { memberName: match.member_name, role: match.role };
  }

  private async verifyInvite(inviteCode: string): Promise<RoomMetaRow | "not_found" | "forbidden"> {
    const rows = this.ctx.storage.sql.exec<RoomMetaRow>(
      "SELECT id, name, invite_code, blind_screening, created_at FROM room_meta WHERE singleton = 1"
    ).toArray();
    const meta = rows[0];
    if (!meta) return "not_found";
    const ok = await timingSafeEqualStrings(meta.invite_code.toUpperCase(), inviteCode.trim().toUpperCase());
    return ok ? meta : "forbidden";
  }

  async addMember(input: {
    inviteCode: string;
    memberName: string;
    memberORCID: string;
    role: string;
    now: string;
  }): Promise<RoomSummary | null> {
    const meta = await this.verifyInvite(input.inviteCode);
    if (meta === "not_found" || meta === "forbidden") return null;
    // Never allow self-escalation to PI / Admin or hijacking an existing member's identity via join
    const safeRole = input.role === "PI / Admin" ? "Co-Author" : input.role;
    let issuedToken: string | undefined;
    let rejectedExisting = false;
    this.ctx.storage.transactionSync(() => {
      const existing = this.ctx.storage.sql
        .exec<{ member_name: string; role: string; member_token: string }>(
          "SELECT member_name, role, member_token FROM room_members WHERE lower(member_name) = lower(?)",
          input.memberName
        )
        .toArray();
      if (existing.length > 0) {
        const row = existing[0]!;
        if (row.role === "PI / Admin" || (row.member_token && row.member_token.length > 0)) {
          rejectedExisting = true;
          return;
        }
        issuedToken = generateMemberToken();
        this.ctx.storage.sql.exec(
          "UPDATE room_members SET member_orcid = ?, role = ?, member_token = ? WHERE member_name = ?",
          input.memberORCID,
          safeRole,
          issuedToken,
          row.member_name
        );
      } else {
        const countRows = this.ctx.storage.sql
          .exec<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM room_members")
          .toArray();
        if ((countRows[0]?.cnt ?? 0) < 200) {
          issuedToken = generateMemberToken();
          this.ctx.storage.sql.exec(
            "INSERT INTO room_members (member_name, member_orcid, role, joined_at, member_token) VALUES (?, ?, ?, ?, ?)",
            input.memberName,
            input.memberORCID,
            safeRole,
            input.now,
            issuedToken
          );
        }
      }
    });
    if (rejectedExisting) return null;
    return {
      roomId: meta.id,
      name: meta.name,
      inviteCode: meta.invite_code,
      blindScreening: meta.blind_screening === 1,
      memberToken: issuedToken,
    };
  }

  async fetchSnapshot(input: {
    inviteCode: string;
    reviewer: string;
    memberToken?: string;
  }): Promise<{ status: "ok"; snapshot: RemoteRoomSnapshotDTO } | { status: "not_found" | "forbidden" }> {
    const meta = await this.verifyInvite(input.inviteCode);
    if (meta === "not_found" || meta === "forbidden") return { status: meta };

    let effectiveReviewer = input.reviewer;
    if (meta.blind_screening === 1) {
      const verified = await this.resolveMember(input.reviewer, input.memberToken);
      if (!verified) {
        // Unverified caller in blind mode gets no reviewer identity (cannot spoof another reviewer's votes!)
        effectiveReviewer = "";
      } else {
        effectiveReviewer = verified.memberName;
      }
    }

    const members = this.ctx.storage.sql
      .exec<MemberRow>("SELECT member_name, member_orcid, role, joined_at FROM room_members ORDER BY joined_at ASC")
      .toArray()
      .map((m) => ({
        memberName: m.member_name,
        memberORCID: m.member_orcid,
        role: m.role,
        joinedAt: normalizeISO8601(m.joined_at),
      }));

    const publications: unknown[] = [];
    const pubRows = this.ctx.storage.sql
      .exec<PublicationRow>("SELECT publication_id, payload_json FROM room_publications ORDER BY updated_at DESC LIMIT 500")
      .toArray();
    for (const row of pubRows) {
      try {
        publications.push(JSON.parse(row.payload_json));
      } catch {
        // Ignore corrupt entry safely
      }
    }

    const comments = this.ctx.storage.sql
      .exec<CommentRow>(
        "SELECT id, room_id, publication_key, publication_title, page_number, quoted_passage, author_name, author_orcid, body, created_at FROM room_comments ORDER BY created_at DESC LIMIT 300"
      )
      .toArray()
      .map((c) => ({
        id: c.id,
        roomID: c.room_id,
        publicationKey: c.publication_key,
        publicationTitle: c.publication_title,
        pageNumber: c.page_number,
        quotedPassage: c.quoted_passage,
        authorName: c.author_name,
        authorORCID: c.author_orcid,
        body: c.body,
        createdAt: normalizeISO8601(c.created_at),
      }));

    const rawVotes: PrismaVoteRecord[] = this.ctx.storage.sql
      .exec<VoteRow>(
        "SELECT id, publication_key, reviewer_name, decision, exclusion_reason, rationale, voted_at FROM room_prisma_votes ORDER BY voted_at DESC LIMIT 2000"
      )
      .toArray()
      .map((v) => ({
        id: v.id,
        publicationKey: v.publication_key,
        reviewerName: v.reviewer_name,
        decision: v.decision,
        exclusionReason: v.exclusion_reason,
        rationale: v.rationale,
        votedAt: v.voted_at,
      }));

    const prismaVotes = filterBlindPrismaVotes(rawVotes, meta.blind_screening === 1, effectiveReviewer);

    return {
      status: "ok",
      snapshot: {
        roomId: meta.id,
        roomName: meta.name,
        inviteCode: meta.invite_code,
        blindScreening: meta.blind_screening === 1,
        members,
        publications,
        comments,
        prismaVotes,
      },
    };
  }

  async syncPublications(input: {
    inviteCode: string;
    memberName: string;
    memberToken?: string;
    publications: Array<{ id: string; payload: Record<string, unknown> }>;
    now: string;
  }): Promise<{ status: "ok"; syncedCount: number } | { status: "not_found" | "forbidden" }> {
    const meta = await this.verifyInvite(input.inviteCode);
    if (meta === "not_found" || meta === "forbidden") return { status: meta };
    const member = await this.resolveMember(input.memberName, input.memberToken);
    if (!member || member.role === "Observer") return { status: "forbidden" };

    this.ctx.storage.transactionSync(() => {
      for (const pub of input.publications) {
        this.ctx.storage.sql.exec(
          `INSERT INTO room_publications (publication_id, payload_json, updated_by, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(publication_id) DO UPDATE SET
             payload_json = excluded.payload_json,
             updated_by = excluded.updated_by,
             updated_at = excluded.updated_at`,
          pub.id,
          JSON.stringify(pub.payload),
          member.memberName,
          input.now
        );
      }
      // Enforce bounded room storage ceiling (keep most recent 500 papers)
      this.ctx.storage.sql.exec(
        `DELETE FROM room_publications WHERE publication_id NOT IN (
           SELECT publication_id FROM room_publications ORDER BY updated_at DESC LIMIT 500
         )`
      );
    });
    return { status: "ok", syncedCount: input.publications.length };
  }

  async postComment(input: {
    inviteCode: string;
    memberToken?: string;
    comment: PaperDiscussionCommentDTO;
  }): Promise<{ status: "ok"; id: string } | { status: "not_found" | "forbidden" }> {
    const meta = await this.verifyInvite(input.inviteCode);
    if (meta === "not_found" || meta === "forbidden") return { status: meta };
    const member = await this.resolveMember(input.comment.authorName, input.memberToken);
    if (!member || member.role === "Observer") return { status: "forbidden" };

    const c = { ...input.comment, authorName: member.memberName };
    // Prevent overwriting another researcher's comment by reusing an existing comment ID
    const existing = this.ctx.storage.sql
      .exec<{ author_name: string }>("SELECT author_name FROM room_comments WHERE id = ?", c.id)
      .toArray();
    if (existing.length > 0 && existing[0]!.author_name.toLowerCase() !== c.authorName.toLowerCase()) {
      return { status: "forbidden" };
    }
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec(
        `INSERT INTO room_comments (id, room_id, publication_key, publication_title, page_number, quoted_passage, author_name, author_orcid, body, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           body = excluded.body,
           quoted_passage = excluded.quoted_passage`,
        c.id,
        c.roomID,
        c.publicationKey,
        c.publicationTitle,
        c.pageNumber,
        c.quotedPassage,
        c.authorName,
        c.authorORCID,
        c.body,
        c.createdAt
      );
      // Enforce bounded room comment storage ceiling (keep most recent 1,000 comments)
      this.ctx.storage.sql.exec(
        `DELETE FROM room_comments WHERE id NOT IN (
           SELECT id FROM room_comments ORDER BY created_at DESC LIMIT 1000
         )`
      );
    });
    return { status: "ok", id: c.id };
  }

  async submitPrismaVote(input: {
    inviteCode: string;
    memberToken?: string;
    vote: PrismaVoteRecord;
  }): Promise<{ status: "ok"; votedAt: string } | { status: "not_found" | "forbidden" }> {
    const meta = await this.verifyInvite(input.inviteCode);
    if (meta === "not_found" || meta === "forbidden") return { status: meta };
    const member = await this.resolveMember(input.vote.reviewerName, input.memberToken);
    if (!member || member.role === "Observer") return { status: "forbidden" };

    const v = { ...input.vote, reviewerName: member.memberName };
    // Deduplicate reviewer votes case-insensitively and enforce bounded vote ceiling
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec(
        "DELETE FROM room_prisma_votes WHERE publication_key = ? AND lower(reviewer_name) = lower(?)",
        v.publicationKey,
        v.reviewerName
      );
      this.ctx.storage.sql.exec(
        `INSERT INTO room_prisma_votes (id, publication_key, reviewer_name, decision, exclusion_reason, rationale, voted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        v.id,
        v.publicationKey,
        v.reviewerName,
        v.decision,
        v.exclusionReason,
        v.rationale,
        v.votedAt
      );
      this.ctx.storage.sql.exec(
        `DELETE FROM room_prisma_votes WHERE id NOT IN (
           SELECT id FROM room_prisma_votes ORDER BY voted_at DESC LIMIT 5000
         )`
      );
    });
    return { status: "ok", votedAt: v.votedAt };
  }

  // MARK: - Personal Cross-Device Sync Vault RPCs (SQLite-backed inside vault:<vaultId> DO)

  private async verifySyncVault(secretHash: string): Promise<
    | {
        vaultId: string;
        vaultName: string;
        revision: number;
        e2eeEnabled: boolean;
        createdAt: string;
        updatedAt: string;
      }
    | "not_found"
    | "forbidden"
  > {
    const rows = this.ctx.storage.sql
      .exec<{
        vault_id: string;
        vault_name: string;
        secret_hash: string;
        revision: number;
        e2ee_enabled: number;
        created_at: string;
        updated_at: string;
      }>("SELECT vault_id, vault_name, secret_hash, revision, e2ee_enabled, created_at, updated_at FROM sync_vault_meta WHERE singleton = 1")
      .toArray();
    const meta = rows[0];
    if (!meta) return "not_found";
    const ok = await timingSafeEqualStrings(meta.secret_hash, secretHash);
    if (!ok) return "forbidden";
    return {
      vaultId: meta.vault_id,
      vaultName: meta.vault_name,
      revision: Number(meta.revision) || 0,
      e2eeEnabled: Number(meta.e2ee_enabled) === 1,
      createdAt: meta.created_at,
      updatedAt: meta.updated_at,
    };
  }

  private loadSyncDevices(): SyncDeviceRecord[] {
    return this.ctx.storage.sql
      .exec<{
        device_id: string;
        device_name: string;
        platform: string;
        last_seen_at: string;
        last_revision: number;
      }>("SELECT device_id, device_name, platform, last_seen_at, last_revision FROM sync_vault_devices ORDER BY last_seen_at DESC")
      .toArray()
      .map((r) => ({
        deviceId: r.device_id,
        deviceName: r.device_name,
        platform: r.platform as SyncDeviceRecord["platform"],
        lastSeenAt: r.last_seen_at,
        lastRevision: Number(r.last_revision) || 0,
      }));
  }

  private loadSyncSnapshot(fallbackNow: string): SyncWorkspaceSnapshotV1 {
    const rows = this.ctx.storage.sql
      .exec<{ snapshot_json: string }>("SELECT snapshot_json FROM sync_vault_state WHERE singleton = 1")
      .toArray();
    if (rows.length === 0) return emptySyncSnapshot(fallbackNow);
    try {
      return sanitizeIncomingSnapshot(JSON.parse(rows[0]!.snapshot_json), fallbackNow);
    } catch {
      return emptySyncSnapshot(fallbackNow);
    }
  }

  private loadEncryptedEnvelope(): EncryptedSyncEnvelopeV1 | null {
    const rows = this.ctx.storage.sql
      .exec<{ encrypted_envelope_json: string }>("SELECT encrypted_envelope_json FROM sync_vault_state WHERE singleton = 1")
      .toArray();
    const raw = rows[0]?.encrypted_envelope_json;
    if (!raw) return null;
    try {
      return validateEncryptedEnvelope(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  private upsertSyncDevice(dev: SyncDeviceRecord, rev: number): void {
    this.ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO sync_vault_devices (device_id, device_name, platform, last_seen_at, last_revision)
       VALUES (?, ?, ?, ?, ?)`,
      dev.deviceId,
      dev.deviceName,
      dev.platform,
      dev.lastSeenAt,
      rev
    );
    this.ctx.storage.sql.exec(
      `DELETE FROM sync_vault_devices WHERE device_id NOT IN (
         SELECT device_id FROM sync_vault_devices ORDER BY last_seen_at DESC LIMIT ?
       )`,
      MAX_SYNC_DEVICES
    );
  }

  async initSyncVault(input: {
    vaultId: string;
    vaultName: string;
    secretHash: string;
    e2eeEnabled: boolean;
    device: SyncDeviceRecord;
    now: string;
  }): Promise<{ vaultId: string; vaultName: string; revision: number; e2eeEnabled: boolean; createdAt: string }> {
    const initial = emptySyncSnapshot(input.now);
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec(
        `INSERT OR REPLACE INTO sync_vault_meta (singleton, vault_id, vault_name, secret_hash, revision, e2ee_enabled, created_at, updated_at)
         VALUES (1, ?, ?, ?, 0, ?, ?, ?)`,
        input.vaultId,
        input.vaultName,
        input.secretHash,
        input.e2eeEnabled ? 1 : 0,
        input.now,
        input.now
      );
      this.ctx.storage.sql.exec(
        "INSERT OR REPLACE INTO sync_vault_state (singleton, snapshot_json, encrypted_envelope_json) VALUES (1, ?, '')",
        JSON.stringify(initial)
      );
      this.upsertSyncDevice(input.device, 0);
    });
    return {
      vaultId: input.vaultId,
      vaultName: input.vaultName,
      revision: 0,
      e2eeEnabled: input.e2eeEnabled,
      createdAt: input.now,
    };
  }

  async getSyncVaultStatus(secretHash: string): Promise<
    { status: "ok"; summary: SyncVaultSummary } | { status: "not_found" | "forbidden" }
  > {
    const meta = await this.verifySyncVault(secretHash);
    if (meta === "not_found" || meta === "forbidden") return { status: meta };
    const snapshot = this.loadSyncSnapshot(meta.updatedAt);
    const devices = this.loadSyncDevices();
    return {
      status: "ok",
      summary: buildVaultSummary(meta.vaultId, meta.vaultName, meta.revision, snapshot, devices, meta.e2eeEnabled),
    };
  }

  async pullSyncVault(input: {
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
  > {
    const meta = await this.verifySyncVault(input.secretHash);
    if (meta === "not_found" || meta === "forbidden") return { status: meta };
    if (input.device) {
      this.upsertSyncDevice(input.device, meta.revision);
    }
    const snapshot = this.loadSyncSnapshot(meta.updatedAt);
    const encryptedEnvelope = meta.e2eeEnabled ? this.loadEncryptedEnvelope() : null;
    const devices = this.loadSyncDevices();
    return {
      status: "ok",
      summary: buildVaultSummary(meta.vaultId, meta.vaultName, meta.revision, snapshot, devices, meta.e2eeEnabled),
      snapshot,
      encryptedEnvelope,
    };
  }

  async pushSyncVault(input: {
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
  > {
    const meta = await this.verifySyncVault(input.secretHash);
    if (meta === "not_found" || meta === "forbidden") return { status: meta };

    if (input.encryptedEnvelope) {
      const currentEnvelope = this.loadEncryptedEnvelope();
      if (meta.revision > 0 && input.baseRevision !== meta.revision) {
        const devices = this.loadSyncDevices();
        const emptySnap = emptySyncSnapshot(meta.updatedAt);
        return {
          status: "conflict",
          summary: buildVaultSummary(meta.vaultId, meta.vaultName, meta.revision, emptySnap, devices, true),
          encryptedEnvelope: currentEnvelope,
        };
      }
      const nextRevision = meta.revision + 1;
      const emptySnap = emptySyncSnapshot(input.now);
      this.ctx.storage.transactionSync(() => {
        this.ctx.storage.sql.exec(
          "UPDATE sync_vault_meta SET revision = ?, e2ee_enabled = 1, updated_at = ? WHERE singleton = 1",
          nextRevision,
          input.now
        );
        // Zero-knowledge guarantee: clear plaintext snapshot when storing E2EE ciphertext
        this.ctx.storage.sql.exec(
          "INSERT OR REPLACE INTO sync_vault_state (singleton, snapshot_json, encrypted_envelope_json) VALUES (1, ?, ?)",
          JSON.stringify(emptySnap),
          JSON.stringify(input.encryptedEnvelope)
        );
        this.upsertSyncDevice(input.device, nextRevision);
      });
      const devices = this.loadSyncDevices();
      return {
        status: "ok",
        summary: buildVaultSummary(meta.vaultId, meta.vaultName, nextRevision, emptySnap, devices, true),
        snapshot: emptySnap,
        encryptedEnvelope: input.encryptedEnvelope,
      };
    }

    if (meta.e2eeEnabled) {
      return { status: "e2ee_required" };
    }

    const existing = this.loadSyncSnapshot(meta.updatedAt);
    const merged = mergeSyncSnapshots(existing, input.incoming ?? emptySyncSnapshot(input.now), input.now);
    const nextRevision = meta.revision + 1;
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec(
        "UPDATE sync_vault_meta SET revision = ?, updated_at = ? WHERE singleton = 1",
        nextRevision,
        input.now
      );
      this.ctx.storage.sql.exec(
        "INSERT OR REPLACE INTO sync_vault_state (singleton, snapshot_json, encrypted_envelope_json) VALUES (1, ?, '')",
        JSON.stringify(merged)
      );
      this.upsertSyncDevice(input.device, nextRevision);
    });
    const devices = this.loadSyncDevices();
    return {
      status: "ok",
      summary: buildVaultSummary(meta.vaultId, meta.vaultName, nextRevision, merged, devices, false),
      snapshot: merged,
      encryptedEnvelope: null,
    };
  }
}

function makeDOBackend(env: Env): CollabBackend {
  return {
    async createRoom(input) {
      let chosenInvite = input.inviteCode.toUpperCase();
      let registered = false;
      for (let attempt = 0; attempt < 5; attempt++) {
        const inviteStub = env.LAB_ROOMS.getByName(`invite:${chosenInvite}`);
        if (await inviteStub.registerInvite(input.roomId)) {
          registered = true;
          break;
        }
        chosenInvite = generateInviteCode();
      }
      if (!registered) {
        throw new Error("Unable to allocate unique invite code.");
      }
      const roomStub = env.LAB_ROOMS.getByName(`room:${input.roomId}`);
      return roomStub.initRoom({ ...input, inviteCode: chosenInvite });
    },
    async joinRoom(input) {
      const inviteStub = env.LAB_ROOMS.getByName(`invite:${input.inviteCode.toUpperCase()}`);
      const roomId = await inviteStub.resolveInvite();
      if (!roomId) return null;
      const roomStub = env.LAB_ROOMS.getByName(`room:${roomId}`);
      return roomStub.addMember(input);
    },
    async getSnapshot(input) {
      const roomStub = env.LAB_ROOMS.getByName(`room:${input.roomId}`);
      return roomStub.fetchSnapshot({
        inviteCode: input.inviteCode,
        reviewer: input.reviewer,
        memberToken: input.memberToken,
      });
    },
    async syncPublications(input) {
      const roomStub = env.LAB_ROOMS.getByName(`room:${input.roomId}`);
      return roomStub.syncPublications({
        inviteCode: input.inviteCode,
        memberName: input.memberName,
        memberToken: input.memberToken,
        publications: input.publications,
        now: input.now,
      });
    },
    async postComment(input) {
      const roomStub = env.LAB_ROOMS.getByName(`room:${input.roomId}`);
      return roomStub.postComment({
        inviteCode: input.inviteCode,
        memberToken: input.memberToken,
        comment: input.comment,
      });
    },
    async submitPrismaVote(input) {
      const roomStub = env.LAB_ROOMS.getByName(`room:${input.roomId}`);
      return roomStub.submitPrismaVote({
        inviteCode: input.inviteCode,
        memberToken: input.memberToken,
        vote: input.vote,
      });
    },
  };
}

function makeSyncBackend(env: Env): SyncBackend {
  return {
    async createVault(input) {
      const stub = env.LAB_ROOMS.getByName(`vault:${input.vaultId}`);
      return stub.initSyncVault(input);
    },
    async getVaultStatus(input) {
      const stub = env.LAB_ROOMS.getByName(`vault:${input.vaultId}`);
      return stub.getSyncVaultStatus(input.secretHash);
    },
    async pullVault(input) {
      const stub = env.LAB_ROOMS.getByName(`vault:${input.vaultId}`);
      return stub.pullSyncVault({ secretHash: input.secretHash, device: input.device });
    },
    async pushVault(input) {
      const stub = env.LAB_ROOMS.getByName(`vault:${input.vaultId}`);
      return stub.pushSyncVault({
        secretHash: input.secretHash,
        device: input.device,
        baseRevision: input.baseRevision,
        incoming: input.incoming,
        encryptedEnvelope: input.encryptedEnvelope,
        now: input.now,
      });
    },
  };
}

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    return handleCollabRequest(request, makeDOBackend(env), makeSyncBackend(env));
  },
} satisfies ExportedHandler<Env>;
