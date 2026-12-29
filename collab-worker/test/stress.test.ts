// Copyright (c) 2026 Aulenor LLC. All rights reserved.
import { describe, expect, it } from "vitest";
import {
  MAX_BODY_BYTES,
  MAX_SYNC_PUBLICATIONS,
  filterBlindPrismaVotes,
  generateInviteCode,
  handleCollabRequest,
  timingSafeEqualStrings,
  type CollabBackend,
  type PaperDiscussionCommentDTO,
  type PrismaVoteRecord,
  type SharedRoomMemberDTO,
} from "../src/engine.js";

function createHardenedMemoryBackend(): CollabBackend {
  const rooms = new Map<
    string,
    {
      roomId: string;
      name: string;
      inviteCode: string;
      blindScreening: boolean;
      members: Map<string, SharedRoomMemberDTO>;
      publications: Map<string, Record<string, unknown>>;
      comments: Map<string, PaperDiscussionCommentDTO>;
      votes: Map<string, PrismaVoteRecord>;
    }
  >();
  const inviteIndex = new Map<string, string>();

  async function authRoom(roomId: string, inviteCode: string) {
    const room = rooms.get(roomId);
    if (!room) return "not_found" as const;
    const ok = await timingSafeEqualStrings(room.inviteCode.toUpperCase(), inviteCode.trim().toUpperCase());
    return ok ? room : ("forbidden" as const);
  }

  return {
    async createRoom(input) {
      const members = new Map<string, SharedRoomMemberDTO>();
      members.set(input.memberName.toLowerCase(), {
        memberName: input.memberName,
        memberORCID: input.memberORCID,
        role: "PI / Admin",
        joinedAt: input.now,
      });
      rooms.set(input.roomId, {
        roomId: input.roomId,
        name: input.name,
        inviteCode: input.inviteCode,
        blindScreening: input.blindScreening,
        members,
        publications: new Map(),
        comments: new Map(),
        votes: new Map(),
      });
      inviteIndex.set(input.inviteCode.toUpperCase(), input.roomId);
      return {
        roomId: input.roomId,
        name: input.name,
        inviteCode: input.inviteCode,
        blindScreening: input.blindScreening,
      };
    },
    async joinRoom(input) {
      const roomId = inviteIndex.get(input.inviteCode.toUpperCase());
      if (!roomId) return null;
      const room = rooms.get(roomId);
      if (!room) return null;
      const key = input.memberName.toLowerCase();
      const existing = room.members.get(key);
      if (!existing || existing.role !== "PI / Admin") {
        room.members.set(key, {
          memberName: existing?.memberName ?? input.memberName,
          memberORCID: input.memberORCID,
          role: input.role,
          joinedAt: existing?.joinedAt ?? input.now,
        });
      }
      return {
        roomId: room.roomId,
        name: room.name,
        inviteCode: room.inviteCode,
        blindScreening: room.blindScreening,
      };
    },
    async getSnapshot(input) {
      const room = await authRoom(input.roomId, input.inviteCode);
      if (room === "not_found" || room === "forbidden") return { status: room };
      return {
        status: "ok",
        snapshot: {
          roomId: room.roomId,
          roomName: room.name,
          inviteCode: room.inviteCode,
          blindScreening: room.blindScreening,
          members: [...room.members.values()],
          publications: [...room.publications.values()],
          comments: [...room.comments.values()],
          prismaVotes: filterBlindPrismaVotes([...room.votes.values()], room.blindScreening, input.reviewer),
        },
      };
    },
    async syncPublications(input) {
      const room = await authRoom(input.roomId, input.inviteCode);
      if (room === "not_found" || room === "forbidden") return { status: room };
      for (const pub of input.publications) {
        room.publications.set(pub.id, pub.payload);
      }
      return { status: "ok", syncedCount: input.publications.length };
    },
    async postComment(input) {
      const room = await authRoom(input.roomId, input.inviteCode);
      if (room === "not_found" || room === "forbidden") return { status: room };
      const existing = room.comments.get(input.comment.id);
      if (existing && existing.authorName.toLowerCase() !== input.comment.authorName.toLowerCase()) {
        return { status: "forbidden" };
      }
      room.comments.set(input.comment.id, input.comment);
      return { status: "ok", id: input.comment.id };
    },
    async submitPrismaVote(input) {
      const room = await authRoom(input.roomId, input.inviteCode);
      if (room === "not_found" || room === "forbidden") return { status: room };
      room.votes.set(`${input.vote.publicationKey}:${input.vote.reviewerName.toLowerCase()}`, input.vote);
      return { status: "ok", votedAt: input.vote.votedAt };
    },
  };
}

describe("scientifica-collab-worker EXTREME stress & security tests", () => {
  it("blocks invalid roomId formats (SQLi, path traversal, huge strings) before DO lookup", async () => {
    const backend = createHardenedMemoryBackend();
    const badPaths = [
      "/api/rooms/not-a-uuid/snapshot?inviteCode=SCI-AAAA-BBBB",
      "/api/rooms/../../etc/passwd/snapshot?inviteCode=SCI-AAAA-BBBB",
      "/api/rooms/' OR 1=1--/snapshot?inviteCode=SCI-AAAA-BBBB",
      `/api/rooms/${"a".repeat(2048)}/snapshot?inviteCode=SCI-AAAA-BBBB`,
    ];
    for (const p of badPaths) {
      const res = await handleCollabRequest(new Request(`https://collab.scientifica.aulenor.com${p}`), backend);
      expect(res.status).toBe(404);
    }
  });

  it("enforces strict 512 KiB streaming body cap even when Content-Length is omitted or spoofed", async () => {
    const backend = createHardenedMemoryBackend();
    const oversized = JSON.stringify({ name: "A".repeat(MAX_BODY_BYTES + 1024), memberName: "Dr. X" });
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const bytes = new TextEncoder().encode(oversized);
        for (let i = 0; i < bytes.length; i += 16_384) {
          controller.enqueue(bytes.slice(i, i + 16_384));
        }
        controller.close();
      },
    });
    const req = new Request("https://collab.scientifica.aulenor.com/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": "10" },
      body: stream,
      // @ts-expect-error duplex required in undici/node fetch streams
      duplex: "half",
    });
    const res = await handleCollabRequest(req, backend);
    expect(res.status).toBe(413);
  });

  it("blocks PI/Admin role self-escalation on join, prevents cross-author comment hijack, and enforces strict CORS", async () => {
    const backend = createHardenedMemoryBackend();
    const createRes = await handleCollabRequest(
      new Request("https://collab.scientifica.aulenor.com/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://app.scientifica.aulenor.com" },
        body: JSON.stringify({ name: "Oncology Meta-Analysis", memberName: "Dr. Alice", blindScreening: true }),
      }),
      backend,
    );
    expect(createRes.status).toBe(201);
    expect(createRes.headers.get("Access-Control-Allow-Origin")).toBe("https://app.scientifica.aulenor.com");
    const room = (await createRes.json()) as { roomId: string; inviteCode: string };

    // Evil origin must NOT receive ACAO header
    const evilCors = await handleCollabRequest(
      new Request("https://collab.scientifica.aulenor.com/health", {
        headers: { Origin: "https://aulenor.com.evil.example" },
      }),
      backend,
    );
    expect(evilCors.headers.get("Access-Control-Allow-Origin")).toBeNull();

    // Attacker tries to join as "PI / Admin"
    const joinRes = await handleCollabRequest(
      new Request("https://collab.scientifica.aulenor.com/api/rooms/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inviteCode: room.inviteCode, memberName: "Mallory", role: "PI / Admin" }),
      }),
      backend,
    );
    expect(joinRes.status).toBe(200);

    // Header auth (`X-Scientifica-Invite`) works without exposing inviteCode in query string
    const snapRes = await handleCollabRequest(
      new Request(`https://collab.scientifica.aulenor.com/api/rooms/${room.roomId}/snapshot?reviewer=Dr.%20Alice`, {
        headers: { "X-Scientifica-Invite": room.inviteCode },
      }),
      backend,
    );
    expect(snapRes.status).toBe(200);
    const snap = (await snapRes.json()) as { members: SharedRoomMemberDTO[] };
    const mallory = snap.members.find((m) => m.memberName === "Mallory");
    expect(mallory?.role).toBe("Co-Author");

    // Dr. Alice posts a comment with known id, Mallory tries to overwrite it
    const c1 = await handleCollabRequest(
      new Request(`https://collab.scientifica.aulenor.com/api/rooms/${room.roomId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inviteCode: room.inviteCode,
          comment: {
            id: "cmt-fixed-1",
            publicationKey: "10.1000/test",
            publicationTitle: "Trial",
            pageNumber: -5,
            authorName: "Dr. Alice",
            body: "Original note",
          },
        }),
      }),
      backend,
    );
    expect(c1.status).toBe(201);

    const hijack = await handleCollabRequest(
      new Request(`https://collab.scientifica.aulenor.com/api/rooms/${room.roomId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inviteCode: room.inviteCode,
          comment: {
            id: "cmt-fixed-1",
            publicationKey: "10.1000/test",
            publicationTitle: "Trial",
            authorName: "Mallory",
            body: "Hijacked!",
          },
        }),
      }),
      backend,
    );
    expect(hijack.status).toBe(403);
  });

  it("handles 150 concurrent mutations (sync, comments, blind PRISMA votes) and rejects >MAX_SYNC_PUBLICATIONS", async () => {
    const backend = createHardenedMemoryBackend();
    const createRes = await handleCollabRequest(
      new Request("https://collab.scientifica.aulenor.com/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "High-Concurrency Lab", memberName: "PI", blindScreening: true }),
      }),
      backend,
    );
    const room = (await createRes.json()) as { roomId: string; inviteCode: string };

    // Reject oversized sync batch (201 > MAX_SYNC_PUBLICATIONS)
    const tooMany = Array.from({ length: MAX_SYNC_PUBLICATIONS + 1 }, (_, i) => ({ id: `p-${i}`, title: `Paper ${i}` }));
    const overRes = await handleCollabRequest(
      new Request(`https://collab.scientifica.aulenor.com/api/rooms/${room.roomId}/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inviteCode: room.inviteCode, memberName: "PI", publications: tooMany }),
      }),
      backend,
    );
    expect(overRes.status).toBe(400);

    // Fire 150 concurrent operations: 50 comments + 50 PRISMA votes (case variants) + 50 paper syncs
    const ops: Promise<Response>[] = [];
    for (let i = 0; i < 50; i++) {
      ops.push(
        handleCollabRequest(
          new Request(`https://collab.scientifica.aulenor.com/api/rooms/${room.roomId}/comments`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              inviteCode: room.inviteCode,
              comment: {
                publicationKey: `10.1000/p${i}`,
                publicationTitle: `Paper ${i}`,
                pageNumber: i + 1,
                authorName: `Reviewer ${i % 5}`,
                body: `Concurrent comment ${i} <script>alert(1)</script>`,
              },
            }),
          }),
          backend,
        ),
      );
      ops.push(
        handleCollabRequest(
          new Request(`https://collab.scientifica.aulenor.com/api/rooms/${room.roomId}/prisma-vote`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              inviteCode: room.inviteCode,
              publicationKey: `10.1000/p${i % 10}`,
              reviewerName: i % 2 === 0 ? "Dr. Alice" : "dr. alice",
              decision: i % 3 === 0 ? "Include" : "Exclude",
              rationale: "Stress vote",
            }),
          }),
          backend,
        ),
      );
      ops.push(
        handleCollabRequest(
          new Request(`https://collab.scientifica.aulenor.com/api/rooms/${room.roomId}/sync`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              inviteCode: room.inviteCode,
              memberName: "PI",
              publications: [{ id: `pub-${i}`, title: `Stress Paper ${i}` }],
            }),
          }),
          backend,
        ),
      );
    }

    const results = await Promise.all(ops);
    for (const r of results) {
      expect(r.status).toBeLessThan(300);
    }

    // Anonymous / empty reviewer MUST see 0 blind votes
    const anonSnapRes = await handleCollabRequest(
      new Request(`https://collab.scientifica.aulenor.com/api/rooms/${room.roomId}/snapshot`, {
        headers: { "X-Scientifica-Invite": room.inviteCode },
      }),
      backend,
    );
    const anonSnap = (await anonSnapRes.json()) as { prismaVotes: PrismaVoteRecord[]; comments: unknown[]; publications: unknown[] };
    expect(anonSnap.prismaVotes).toHaveLength(0);
    expect(anonSnap.comments).toHaveLength(50);
    expect(anonSnap.publications).toHaveLength(50);

    // Dr. Alice sees exactly 10 deduplicated votes (case-insensitive dedup across 50 submissions)
    const aliceSnapRes = await handleCollabRequest(
      new Request(`https://collab.scientifica.aulenor.com/api/rooms/${room.roomId}/snapshot?reviewer=DR.%20ALICE`, {
        headers: { "X-Scientifica-Invite": room.inviteCode },
      }),
      backend,
    );
    const aliceSnap = (await aliceSnapRes.json()) as { prismaVotes: PrismaVoteRecord[] };
    expect(aliceSnap.prismaVotes).toHaveLength(10);
  });

  it("generates 500 unique invite codes with zero collisions and validates invalid JSON/methods", async () => {
    const codes = new Set<string>();
    for (let i = 0; i < 500; i++) {
      codes.add(generateInviteCode());
    }
    expect(codes.size).toBe(500);

    const backend = createHardenedMemoryBackend();
    const badJson = await handleCollabRequest(
      new Request("https://collab.scientifica.aulenor.com/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{broken json",
      }),
      backend,
    );
    expect(badJson.status).toBe(400);

    const arrayJson = await handleCollabRequest(
      new Request("https://collab.scientifica.aulenor.com/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "[1,2,3]",
      }),
      backend,
    );
    expect(arrayJson.status).toBe(400);

    // Blind filter stress on 2,000 votes (1,000 paired papers across Reviewer A & B)
    const votes: PrismaVoteRecord[] = Array.from({ length: 2000 }, (_, i) => ({
      id: `v-${i}`,
      publicationKey: `10.1000/k${Math.floor(i / 2)}`,
      reviewerName: i % 2 === 0 ? "Reviewer A" : "Reviewer B",
      decision: "Include",
      exclusionReason: null,
      rationale: "",
      votedAt: "2026-12-29T10:00:00Z",
    }));
    const t0 = performance.now();
    const filteredA = filterBlindPrismaVotes(votes, true, "reviewer a");
    const filteredC = filterBlindPrismaVotes(votes, true, "reviewer c");
    expect(filteredA.length).toBe(2000);
    expect(filteredC.length).toBe(0);
    expect(performance.now() - t0).toBeLessThan(150);
  });
});
