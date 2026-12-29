// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Browser network services: Crossref/OpenAlex DOI lookup, Live Cloudflare Lab Rooms & Aulenor Unified SSO/2FA.

import type { AuthSession, LabRoom, Publication, RemoteRoomSnapshot } from "../engines/types";

export const AUTH_BASE = "https://auth.aulenor.com";
export const DEFAULT_COLLAB_SERVER = "https://collab.scientifica.aulenor.com";

// MARK: - Aulenor Unified SSO + Opt-In 2FA Security Hub

export async function fetchAulenorSession(): Promise<AuthSession> {
  try {
    const res = await fetch(`${AUTH_BASE}/api/session`, { credentials: "include" });
    if (!res.ok) return { authenticated: false };
    const data = (await res.json()) as AuthSession;
    return data;
  } catch {
    return { authenticated: false };
  }
}

export function startAulenorOAuth(provider: "google" | "github" | "apple") {
  const clean = new URL(window.location.href);
  clean.searchParams.delete("auth_status");
  clean.searchParams.delete("auth_error");
  clean.searchParams.delete("auth_provider");
  window.location.assign(`${AUTH_BASE}/oauth/${provider}/start?return_to=${encodeURIComponent(clean.toString())}`);
}

export function securityHubURL(): string {
  return `${AUTH_BASE}/security?return_to=${encodeURIComponent(window.location.href)}`;
}

export async function logoutAulenor(): Promise<void> {
  await fetch(`${AUTH_BASE}/api/logout`, { method: "POST", credentials: "include" }).catch(() => {});
}

// MARK: - Crossref / OpenAlex Live Scholarly DOI Resolver (CORS-open!)

export async function resolveDOIorArxiv(rawInput: string): Promise<Publication> {
  const cleaned = rawInput.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "");
  // Try Crossref first for DOIs
  if (cleaned.startsWith("10.")) {
    const res = await fetch(`https://api.crossref.org/works/${encodeURIComponent(cleaned)}`);
    if (!res.ok) throw new Error(`Crossref returned HTTP ${res.status}`);
    const json = (await res.json()) as {
      message?: {
        title?: string[];
        author?: Array<{ given?: string; family?: string }>;
        issued?: { "date-parts"?: number[][] };
        "container-title"?: string[];
        abstract?: string;
        DOI?: string;
        "update-to"?: Array<{ type?: string }>;
      };
    };
    const m = json.message;
    if (!m) throw new Error("Empty Crossref metadata");
    const title = m.title?.[0] ?? cleaned;
    const authors = (m.author ?? []).map(a => [a.family, a.given].filter(Boolean).join(", ")).join("; ") || "Unknown Author";
    const year = m.issued?.["date-parts"]?.[0]?.[0] ?? null;
    const venue = m["container-title"]?.[0] ?? "";
    const firstFamily = (m.author?.[0]?.family ?? "paper").toLowerCase().replace(/[^a-z0-9]/g, "");
    const citekey = `${firstFamily}${year ?? ""}${title.split(/\s+/)[0]?.toLowerCase().replace(/[^a-z0-9]/g, "") ?? ""}`;
    const abstractText = (m.abstract ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const isRetracted = (m["update-to"] ?? []).some(u => (u.type ?? "").toLowerCase().includes("retraction"));

    return {
      id: crypto.randomUUID(),
      title,
      authors,
      year,
      venue,
      doi: m.DOI ?? cleaned,
      citekey,
      abstractText,
      tags: ["resolved-doi"],
      isFavorite: false,
      inReadingQueue: true,
      integrityStatus: isRetracted ? "retracted" : "verified",
      integrityNote: isRetracted ? "Retraction notice detected in Crossref." : "Verified via Crossref.",
      evidence: { researchQuestion: "", method: "", datasetOrCohort: "", keyResult: "", limitations: "" },
      notes: "",
      createdAt: new Date().toISOString(),
    };
  }

  // OpenAlex search fallback (works for arXiv IDs, titles, PMIDs!)
  const oaRes = await fetch(`https://api.openalex.org/works?search=${encodeURIComponent(cleaned)}&per-page=1`);
  if (!oaRes.ok) throw new Error(`OpenAlex returned HTTP ${oaRes.status}`);
  const oa = (await oaRes.json()) as {
    results?: Array<{
      title?: string;
      publication_year?: number;
      doi?: string;
      is_retracted?: boolean;
      primary_location?: { source?: { display_name?: string } };
      authorships?: Array<{ author?: { display_name?: string } }>;
    }>;
  };
  const hit = oa.results?.[0];
  if (!hit) throw new Error("No matching scholarly work found.");
  const authors = (hit.authorships ?? []).slice(0, 6).map(a => a.author?.display_name).filter(Boolean).join(", ") || "Unknown";
  const year = hit.publication_year ?? null;
  const title = hit.title ?? cleaned;
  const firstWord = authors.split(/\s+/)[0]?.toLowerCase().replace(/[^a-z0-9]/g, "") ?? "work";
  return {
    id: crypto.randomUUID(),
    title,
    authors,
    year,
    venue: hit.primary_location?.source?.display_name ?? "",
    doi: hit.doi?.replace(/^https?:\/\/doi\.org\//i, ""),
    citekey: `${firstWord}${year ?? ""}`,
    abstractText: "",
    tags: ["openalex"],
    isFavorite: false,
    inReadingQueue: true,
    integrityStatus: hit.is_retracted ? "retracted" : "verified",
    integrityNote: hit.is_retracted ? "Flagged retracted in OpenAlex." : "Resolved via OpenAlex.",
    evidence: { researchQuestion: "", method: "", datasetOrCohort: "", keyResult: "", limitations: "" },
    notes: "",
    createdAt: new Date().toISOString(),
  };
}

// MARK: - Live Cloudflare Lab Rooms Client (`collab.scientifica.aulenor.com`)

export async function createLabRoomAPI(input: {
  serverBaseURL: string;
  name: string;
  memberName: string;
  memberORCID: string;
  blindScreening: boolean;
}): Promise<LabRoom> {
  const base = input.serverBaseURL.replace(/\/+$/, "");
  const res = await fetch(`${base}/api/rooms`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: input.name,
      memberName: input.memberName,
      memberORCID: input.memberORCID,
      blindScreening: input.blindScreening,
    }),
  });
  if (!res.ok) throw new Error(await res.text());
  const data = (await res.json()) as { roomId: string; name: string; inviteCode: string; blindScreening: boolean };
  return {
    id: data.roomId,
    name: data.name,
    inviteCode: data.inviteCode,
    serverBaseURL: base,
    memberName: input.memberName,
    memberORCID: input.memberORCID,
    role: "PI / Admin",
    blindScreeningEnabled: data.blindScreening,
    lastSyncedAt: new Date().toISOString(),
  };
}

export async function joinLabRoomAPI(input: {
  serverBaseURL: string;
  inviteCode: string;
  memberName: string;
  memberORCID: string;
  role: string;
}): Promise<LabRoom> {
  const base = input.serverBaseURL.replace(/\/+$/, "");
  const res = await fetch(`${base}/api/rooms/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      inviteCode: input.inviteCode.trim().toUpperCase(),
      memberName: input.memberName,
      memberORCID: input.memberORCID,
      role: input.role,
    }),
  });
  if (!res.ok) throw new Error(await res.text());
  const data = (await res.json()) as { roomId: string; name: string; inviteCode: string; blindScreening: boolean };
  return {
    id: data.roomId,
    name: data.name,
    inviteCode: data.inviteCode,
    serverBaseURL: base,
    memberName: input.memberName,
    memberORCID: input.memberORCID,
    role: input.role,
    blindScreeningEnabled: data.blindScreening,
    lastSyncedAt: new Date().toISOString(),
  };
}

export async function fetchRoomSnapshotAPI(room: LabRoom): Promise<RemoteRoomSnapshot> {
  const base = room.serverBaseURL.replace(/\/+$/, "");
  const u = new URL(`${base}/api/rooms/${room.id}/snapshot`);
  u.searchParams.set("inviteCode", room.inviteCode);
  u.searchParams.set("reviewer", room.memberName);
  const res = await fetch(u.toString());
  if (!res.ok) throw new Error(await res.text());
  return (await res.json()) as RemoteRoomSnapshot;
}

export async function syncPublicationsToRoomAPI(room: LabRoom, pubs: Publication[]): Promise<void> {
  const base = room.serverBaseURL.replace(/\/+$/, "");
  const res = await fetch(`${base}/api/rooms/${room.id}/sync`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ inviteCode: room.inviteCode, memberName: room.memberName, publications: pubs.slice(0, 200) }),
  });
  if (!res.ok) throw new Error(await res.text());
}

export async function postRoomCommentAPI(
  room: LabRoom,
  comment: { publicationKey: string; publicationTitle: string; pageNumber: number | null; quotedPassage: string; body: string }
): Promise<void> {
  const base = room.serverBaseURL.replace(/\/+$/, "");
  const res = await fetch(`${base}/api/rooms/${room.id}/comments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      inviteCode: room.inviteCode,
      comment: {
        id: crypto.randomUUID(),
        roomID: room.id,
        ...comment,
        authorName: room.memberName,
        authorORCID: room.memberORCID,
        createdAt: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
      },
    }),
  });
  if (!res.ok) throw new Error(await res.text());
}
