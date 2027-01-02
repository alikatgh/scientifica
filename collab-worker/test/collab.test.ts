import { describe, expect, it } from "vitest";
import {
  handleOAPdfProxy,
  isAllowedOAPdfUrl,
  parseArxivAtomXml,
} from "../src/oaProxy.js";
import {
  filterBlindPrismaVotes,
  generateInviteCode,
  handleCollabRequest,
  normalizeISO8601,
  timingSafeEqualStrings,
  type CollabBackend,
  type PaperDiscussionCommentDTO,
  type PrismaVoteRecord,
  type SharedRoomMemberDTO,
} from "../src/engine.js";

function createInMemoryBackend(): CollabBackend {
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
      members.set(input.memberName, {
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
      room.members.set(input.memberName, {
        memberName: input.memberName,
        memberORCID: input.memberORCID,
        role: input.role,
        joinedAt: input.now,
      });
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
      room.comments.set(input.comment.id, input.comment);
      return { status: "ok", id: input.comment.id };
    },
    async submitPrismaVote(input) {
      const room = await authRoom(input.roomId, input.inviteCode);
      if (room === "not_found" || room === "forbidden") return { status: room };
      room.votes.set(`${input.vote.publicationKey}:${input.vote.reviewerName}`, input.vote);
      return { status: "ok", votedAt: input.vote.votedAt };
    },
  };
}

describe("scientifica-collab-worker", () => {
  it("generates unambiguous crypto invite codes and Swift-compatible ISO8601 dates", () => {
    const code = generateInviteCode();
    expect(code).toMatch(/^SCI-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(normalizeISO8601("2026-12-29T11:15:30.456Z")).toBe("2026-12-29T11:15:30Z");
  });

  it("enforces blind PRISMA vote masking until requesting reviewer votes", () => {
    const votes: PrismaVoteRecord[] = [
      { id: "v1", publicationKey: "10.1000/a", reviewerName: "Dr. Alice", decision: "Include", exclusionReason: null, rationale: "RCT", votedAt: "2026-12-29T10:00:00Z" },
      { id: "v2", publicationKey: "10.1000/b", reviewerName: "Dr. Alice", decision: "Exclude", exclusionReason: "Wrong Population / Cohort", rationale: "Pediatric only", votedAt: "2026-12-29T10:01:00Z" },
      { id: "v3", publicationKey: "10.1000/a", reviewerName: "Dr. Bob", decision: "Exclude", exclusionReason: "Wrong Outcome Measure", rationale: "Surrogate endpoint", votedAt: "2026-12-29T10:02:00Z" },
    ];

    const bobVisible = filterBlindPrismaVotes(votes, true, "Dr. Bob");
    expect(bobVisible.map((v) => v.id).sort()).toEqual(["v1", "v3"]);

    const unblinded = filterBlindPrismaVotes(votes, false, "Dr. Carol");
    expect(unblinded).toHaveLength(3);
  });

  it("runs full Lab Room lifecycle: create, join, sync papers, anchor comment, blind PRISMA vote, reject bad invite", async () => {
    const backend = createInMemoryBackend();

    const healthRes = await handleCollabRequest(new Request("https://collab.scientifica.aulenor.com/health"), backend);
    expect(healthRes.status).toBe(200);

    const createRes = await handleCollabRequest(
      new Request("https://collab.scientifica.aulenor.com/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Oncology Meta-Analysis", memberName: "Dr. Alice", memberORCID: "0000-0002-1825-0097", blindScreening: true }),
      }),
      backend
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { roomId: string; inviteCode: string; blindScreening: boolean };
    expect(created.blindScreening).toBe(true);

    const joinRes = await handleCollabRequest(
      new Request("https://collab.scientifica.aulenor.com/api/rooms/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inviteCode: created.inviteCode, memberName: "Dr. Bob", role: "Reviewer" }),
      }),
      backend
    );
    expect(joinRes.status).toBe(200);

    const syncRes = await handleCollabRequest(
      new Request(`https://collab.scientifica.aulenor.com/api/rooms/${created.roomId}/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inviteCode: created.inviteCode,
          memberName: "Dr. Alice",
          publications: [{ id: "pub-1", title: "Adaptive Trial Design", doi: "10.1000/trial1" }],
        }),
      }),
      backend
    );
    expect(syncRes.status).toBe(200);

    const commentRes = await handleCollabRequest(
      new Request(`https://collab.scientifica.aulenor.com/api/rooms/${created.roomId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inviteCode: created.inviteCode,
          comment: {
            id: "c-1",
            roomID: created.roomId,
            publicationKey: "10.1000/trial1",
            publicationTitle: "Adaptive Trial Design",
            pageNumber: 7,
            quotedPassage: "Hazard ratio 0.72 (95% CI 0.58-0.89)",
            authorName: "Dr. Alice",
            body: "Check primary endpoint censoring sensitivity in Supplement Table 3.",
            createdAt: "2026-12-29T10:15:00Z",
          },
        }),
      }),
      backend
    );
    expect(commentRes.status).toBe(201);

    const voteRes = await handleCollabRequest(
      new Request(`https://collab.scientifica.aulenor.com/api/rooms/${created.roomId}/prisma-vote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inviteCode: created.inviteCode,
          publicationKey: "10.1000/trial1",
          reviewerName: "Dr. Alice",
          decision: "Include",
          rationale: "Meets PICO criteria.",
        }),
      }),
      backend
    );
    expect(voteRes.status).toBe(200);

    // Bob fetches snapshot BEFORE voting using X-Scientifica-Invite header -> must NOT see Alice's vote (blind mode!)
    const bobSnapBefore = await handleCollabRequest(
      new Request(`https://collab.scientifica.aulenor.com/api/rooms/${created.roomId}/snapshot?reviewer=Dr.%20Bob`, {
        headers: { "X-Scientifica-Invite": created.inviteCode },
      }),
      backend
    );
    expect(bobSnapBefore.status).toBe(200);
    const snapJson = (await bobSnapBefore.json()) as { members: unknown[]; publications: unknown[]; comments: unknown[]; prismaVotes: unknown[] };
    expect(snapJson.members).toHaveLength(2);
    expect(snapJson.publications).toHaveLength(1);
    expect(snapJson.comments).toHaveLength(1);
    expect(snapJson.prismaVotes).toHaveLength(0);

    // Passing ?inviteCode= in URL query string is rejected (400) so bearer codes never hit URL logs
    const queryInviteRes = await handleCollabRequest(
      new Request(`https://collab.scientifica.aulenor.com/api/rooms/${created.roomId}/snapshot?inviteCode=${created.inviteCode}&reviewer=Dr.%20Bob`),
      backend
    );
    expect(queryInviteRes.status).toBe(400);

    // Unauthorized invite code in header returns 403
    const badRes = await handleCollabRequest(
      new Request(`https://collab.scientifica.aulenor.com/api/rooms/${created.roomId}/snapshot?reviewer=Dr.%20Bob`, {
        headers: { "X-Scientifica-Invite": "SCI-WRONG-CODE" },
      }),
      backend
    );
    expect(badRes.status).toBe(403);
  });

  it("enforces strict OA PDF allowlist, SSRF/redirect guards, %PDF- magic bytes & arXiv XML parsing", async () => {
    // Allowlisted legal OA hosts pass
    expect(isAllowedOAPdfUrl("https://arxiv.org/pdf/1706.03762.pdf")).not.toBeNull();
    expect(isAllowedOAPdfUrl("https://europepmc.org/backend/ptpmcrender.fcgi?accid=PMC8371605&blobtype=pdf")).not.toBeNull();
    expect(isAllowedOAPdfUrl("https://www.nature.com/articles/s41586-021-03819-2.pdf")).not.toBeNull();

    // Non-HTTPS, IP literals, metadata IPs, credentials, and unauthorized hosts are strictly rejected
    expect(isAllowedOAPdfUrl("http://arxiv.org/pdf/1706.03762.pdf")).toBeNull();
    expect(isAllowedOAPdfUrl("https://127.0.0.1/secret.pdf")).toBeNull();
    expect(isAllowedOAPdfUrl("https://169.254.169.254/latest/meta-data")).toBeNull();
    expect(isAllowedOAPdfUrl("https://user:pass@arxiv.org/pdf/1706.03762.pdf")).toBeNull();
    expect(isAllowedOAPdfUrl("https://evil.example.com/arxiv.org/paper.pdf")).toBeNull();

    // Redirect to non-allowlisted domain is blocked (403)
    const redirectRes = await handleOAPdfProxy(
      "https://arxiv.org/pdf/1706.03762.pdf",
      {},
      async () => new Response(null, { status: 302, headers: { Location: "https://evil.example.com/steal" } })
    );
    expect(redirectRes.status).toBe(403);

    // HTML paywall/login response is rejected with 422 (never streamed as PDF)
    const htmlRes = await handleOAPdfProxy(
      "https://www.nature.com/articles/gated.pdf",
      {},
      async () => new Response("<html><body>Sign in to access</body></html>", { status: 200 })
    );
    expect(htmlRes.status).toBe(422);

    // Valid %PDF- payload streams back cleanly as application/pdf
    const okRes = await handleOAPdfProxy(
      "https://arxiv.org/pdf/1706.03762.pdf",
      { "Access-Control-Allow-Origin": "https://app.scientifica.aulenor.com" },
      async () => new Response("%PDF-1.7\n%scientifica test\n", { status: 200 })
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("content-type")).toBe("application/pdf");

    // University institutional OA repositories (.edu, .ac.uk, .ethz.ch) allowed while HTTP/IP/localhost remain strictly blocked
    expect(isAllowedOAPdfUrl("https://ideals.illinois.edu/items/123/bitstreams/456/data.pdf")).not.toBeNull();
    expect(isAllowedOAPdfUrl("https://people.eecs.berkeley.edu/~wainwrig/Papers/WaiJor08_FTML.pdf")).not.toBeNull();
    expect(isAllowedOAPdfUrl("https://mlg.eng.cam.ac.uk/pub/pdf/test.pdf")).not.toBeNull();
    expect(isAllowedOAPdfUrl("http://ideals.illinois.edu/test.pdf")).toBeNull();
    expect(isAllowedOAPdfUrl("https://127.0.0.1/test.pdf")).toBeNull();
    expect(isAllowedOAPdfUrl("https://evil.example.com/test.pdf")).toBeNull();

    // arXiv Atom XML parser extracts clean structured DTOs
    const xml = `<feed><entry>
      <id>http://arxiv.org/abs/1706.03762v7</id>
      <published>2017-06-12T17:57:34Z</published>
      <title>Attention Is All You Need</title>
      <summary>The dominant sequence transduction models...</summary>
      <author><name>Ashish Vaswani</name></author>
      <author><name>Noam Shazeer</name></author>
      <arxiv:primary_category term="cs.CL" />
    </entry></feed>`;
    const parsed = parseArxivAtomXml(xml);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.arxivID).toBe("1706.03762");
    expect(parsed[0]?.year).toBe(2017);
    expect(parsed[0]?.pdfUrl).toBe("https://arxiv.org/pdf/1706.03762.pdf");
    expect(parsed[0]?.authors).toBe("Ashish Vaswani, Noam Shazeer");
  });
});
