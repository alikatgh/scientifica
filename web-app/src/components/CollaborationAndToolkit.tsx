// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import { useState } from "react";
import { RefreshCw, Copy, Download, Upload, Send, CheckCircle2, AlertTriangle } from "lucide-react";
import { CODATA_2022, ELEMENTS, REPORTING_CHECKLISTS, TOTAL_INDEXED_CAPABILITIES } from "../engines/scientificData";
import {
  analyze2x2,
  analyzeDNA,
  analyzeFormula,
  analyzeInfoTheory,
  analyzeProtein,
  estimateTransformerVRAM,
  evaluateInlineConversion,
  generateCitationCFF,
  grimTest,
  needlemanWunsch,
  oneWayANOVA,
  parseNumbers,
} from "../engines/scientificMath";
import type { LabEntry, LabRoom, PDFHighlight, Publication, RebuttalProject, RemoteRoomSnapshot, ScreeningRecord, UserCollection } from "../engines/types";
import { loadPageAnnotations, loadPdfBookmarks, savePageAnnotations, savePdfBookmarks, type PageAnnotation, type PdfBookmark } from "./pdf/pdfAnnotations";
import {
  createLabRoomAPI,
  DEFAULT_COLLAB_SERVER,
  fetchRoomSnapshotAPI,
  joinLabRoomAPI,
  postRoomCommentAPI,
  syncPublicationsToRoomAPI,
} from "../services/network";
import { downloadTextFile } from "../services/storage";

// MARK: - Dual-Mode Collaboration Studio (Live Cloudflare Lab Rooms + .scientifica-pack JSON)

export function CollaborationStudio({
  rooms,
  publications,
  collections = [],
  highlights = [],
  screeningRecords,
  labEntries,
  rebuttalProjects,
  researcherName,
  researcherORCID,
  onSaveRoom,
  onImportPack,
  onToast,
}: {
  rooms: LabRoom[];
  publications: Publication[];
  collections?: UserCollection[];
  highlights?: PDFHighlight[];
  screeningRecords: ScreeningRecord[];
  labEntries: LabEntry[];
  rebuttalProjects: RebuttalProject[];
  researcherName: string;
  researcherORCID: string;
  onSaveRoom: (room: LabRoom) => void;
  onImportPack: (data: {
    publications?: Publication[];
    collections?: UserCollection[];
    highlights?: PDFHighlight[];
    screeningRecords?: ScreeningRecord[];
    labEntries?: LabEntry[];
    rebuttalProjects?: RebuttalProject[];
    pdfAnnotations?: Record<string, PageAnnotation[]>;
    pdfBookmarks?: Record<string, PdfBookmark[]>;
  }) => void;
  onToast: (msg: string) => void;
}) {
  const [selectedRoomID, setSelectedRoomID] = useState(rooms[0]?.id ?? "");
  const [snapshot, setSnapshot] = useState<RemoteRoomSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [roomName, setRoomName] = useState("");
  const [blind, setBlind] = useState(true);
  const [inviteCode, setInviteCode] = useState("");
  const [serverURL, setServerURL] = useState(DEFAULT_COLLAB_SERVER);
  const [commentBody, setCommentBody] = useState("");
  const [commentPage, setCommentPage] = useState("");
  const [commentPubID, setCommentPubID] = useState(publications[0]?.id ?? "");

  const activeRoom = rooms.find(r => r.id === selectedRoomID) ?? rooms[0];

  const refresh = async (room: LabRoom) => {
    setBusy(true);
    try {
      const snap = await fetchRoomSnapshotAPI(room);
      setSnapshot(snap);
      onToast(`Synced '${snap.roomName}': ${snap.members.length} member(s), ${snap.comments.length} comment(s).`);
    } catch (e) {
      onToast(`Sync error: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg)]">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border)] bg-[var(--surface)] px-5 py-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--ink)]">Lab Rooms &amp; Research Packs</h2>
          <p className="text-xs text-[var(--muted)]">
            Live Cloudflare Durable Object rooms and zero-credential .scientifica-pack JSON interchange
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              const pdfAnnotations: Record<string, PageAnnotation[]> = {};
              const pdfBookmarks: Record<string, PdfBookmark[]> = {};
              for (const pub of publications) {
                const anns = loadPageAnnotations(pub.id);
                if (anns.length > 0) pdfAnnotations[pub.id] = anns;
                const bms = loadPdfBookmarks(pub.id);
                if (bms.length > 0) pdfBookmarks[pub.id] = bms;
              }
              const pack = {
                schemaVersion: 2,
                exportedAt: new Date().toISOString(),
                containsCredentials: false,
                publications,
                collections,
                highlights,
                screeningRecords,
                labEntries,
                rebuttalProjects,
                pdfAnnotations,
                pdfBookmarks,
              };
              downloadTextFile("scientifica-workspace-backup.json", JSON.stringify(pack, null, 2), "application/json");
              onToast(`Exported full zero-credential workspace backup (${publications.length} papers, ${highlights.length} highlights, ${Object.keys(pdfAnnotations).length} annotated PDFs).`);
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)]"
          >
            <Download className="h-3.5 w-3.5 text-[var(--muted)]" />
            <span>Full Backup</span>
          </button>
          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)]">
            <Upload className="h-3.5 w-3.5 text-[var(--muted)]" />
            <span>Restore / Import</span>
            <input
              type="file"
              accept="application/json"
              className="hidden"
              onChange={async e => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  const parsed = JSON.parse(await f.text());
                  if (parsed?.pdfAnnotations && typeof parsed.pdfAnnotations === "object") {
                    for (const [pubId, list] of Object.entries(parsed.pdfAnnotations)) {
                      if (Array.isArray(list)) savePageAnnotations(pubId, list as PageAnnotation[]);
                    }
                  }
                  if (parsed?.pdfBookmarks && typeof parsed.pdfBookmarks === "object") {
                    for (const [pubId, list] of Object.entries(parsed.pdfBookmarks)) {
                      if (Array.isArray(list)) savePdfBookmarks(pubId, list as PdfBookmark[]);
                    }
                  }
                  onImportPack(parsed);
                  onToast("Restored Research Pack / Workspace Backup into local storage.");
                } catch {
                  onToast("Invalid JSON Research Pack or Backup file.");
                }
              }}
            />
          </label>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-3">
        <div className="overflow-y-auto border-b border-[var(--border)] bg-[var(--surface)] p-4 space-y-5 md:border-b-0 md:border-r">
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold text-[var(--ink)]">Create live Lab Room</h3>
            <input
              value={roomName}
              onChange={e => setRoomName(e.target.value)}
              placeholder="e.g. Oncology Meta-Analysis"
              className="h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
            />
            <input
              value={serverURL}
              onChange={e => setServerURL(e.target.value)}
              aria-label="Collaboration server URL"
              className="h-8 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-[11px] text-[var(--muted)] outline-none focus:border-[var(--accent)]"
            />
            <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--ink)]">
              <input type="checkbox" checked={blind} onChange={e => setBlind(e.target.checked)} className="rounded" />
              <span>Server-enforced blind PRISMA voting</span>
            </label>
            <button
              disabled={busy || !roomName.trim()}
              onClick={async () => {
                setBusy(true);
                try {
                  const room = await createLabRoomAPI({
                    serverBaseURL: serverURL,
                    name: roomName.trim(),
                    memberName: researcherName,
                    memberORCID: researcherORCID,
                    blindScreening: blind,
                  });
                  onSaveRoom(room);
                  setSelectedRoomID(room.id);
                  setRoomName("");
                  await refresh(room);
                } catch (e) {
                  onToast(`Create failed: ${e instanceof Error ? e.message : String(e)}`);
                } finally {
                  setBusy(false);
                }
              }}
              className="h-9 w-full rounded-md bg-[var(--accent)] text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              Create Lab Room
            </button>
          </div>

          <div className="space-y-2.5 border-t border-[var(--border)] pt-4">
            <h3 className="text-xs font-semibold text-[var(--ink)]">Join via invite code</h3>
            <input
              value={inviteCode}
              onChange={e => setInviteCode(e.target.value)}
              placeholder="SCI-XXXX-XXXX"
              className="h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs uppercase text-[var(--ink)] outline-none focus:border-[var(--accent)]"
            />
            <button
              disabled={busy || !inviteCode.trim()}
              onClick={async () => {
                setBusy(true);
                try {
                  const room = await joinLabRoomAPI({
                    serverBaseURL: serverURL,
                    inviteCode,
                    memberName: researcherName,
                    memberORCID: researcherORCID,
                    role: "Co-Author",
                  });
                  onSaveRoom(room);
                  setSelectedRoomID(room.id);
                  setInviteCode("");
                  await refresh(room);
                } catch (e) {
                  onToast(`Join failed: ${e instanceof Error ? e.message : String(e)}`);
                } finally {
                  setBusy(false);
                }
              }}
              className="h-9 w-full rounded-md border border-[var(--border)] bg-[var(--surface)] text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)] disabled:opacity-50"
            >
              Join Room
            </button>
          </div>

          {rooms.length > 0 && (
            <div className="space-y-1.5 border-t border-[var(--border)] pt-4">
              <h3 className="text-xs font-semibold text-[var(--ink)]">Your rooms</h3>
              {rooms.map(r => {
                const active = activeRoom?.id === r.id;
                return (
                  <button
                    key={r.id}
                    onClick={() => {
                      setSelectedRoomID(r.id);
                      refresh(r);
                    }}
                    className={`w-full rounded-md border p-2.5 text-left transition-colors ${
                      active
                        ? "border-[var(--accent)]/40 bg-[var(--accent-subtle)] shadow-[inset_2px_0_0_var(--accent)]"
                        : "border-transparent hover:bg-[var(--surface-alt)]"
                    }`}
                  >
                    <div className="text-xs font-semibold text-[var(--ink)]">{r.name}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-[var(--muted)]">{r.inviteCode}</div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="min-h-0 overflow-y-auto p-5 md:col-span-2">
          <div className="mx-auto max-w-3xl space-y-4">
            {activeRoom ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
                  <div>
                    <h3 className="text-[15px] font-semibold text-[var(--ink)]">{activeRoom.name}</h3>
                    <div className="mt-1 flex items-center gap-2 font-mono text-xs text-[var(--accent)]">
                      <span>{activeRoom.inviteCode}</span>
                      <button
                        onClick={() => {
                          navigator.clipboard?.writeText(activeRoom.inviteCode);
                          onToast("Copied invite code.");
                        }}
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--muted)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
                        title="Copy invite code"
                        aria-label="Copy invite code"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await syncPublicationsToRoomAPI(activeRoom, publications);
                          await refresh(activeRoom);
                        } catch (e) {
                          onToast(`Sync failed: ${e instanceof Error ? e.message : String(e)}`);
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="h-8 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)] disabled:opacity-50"
                    >
                      Sync <span className="font-mono tabular-nums">{publications.length}</span> Papers
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => refresh(activeRoom)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
                      <span>Refresh</span>
                    </button>
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5">
                  <div className="text-xs font-semibold text-[var(--ink)]">Post PDF-page anchored note</div>
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={commentPubID}
                      onChange={e => setCommentPubID(e.target.value)}
                      className="h-9 min-w-[200px] flex-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    >
                      {publications.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.citekey} — {p.title.slice(0, 48)}
                        </option>
                      ))}
                    </select>
                    <input
                      value={commentPage}
                      onChange={e => setCommentPage(e.target.value)}
                      placeholder="Page #"
                      className="h-9 w-24 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-xs tabular-nums text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={commentBody}
                      onChange={e => setCommentBody(e.target.value)}
                      placeholder="Methodological critique, replication check, or question…"
                      className="h-9 flex-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    />
                    <button
                      disabled={busy || !commentBody.trim()}
                      onClick={async () => {
                        const pub = publications.find(p => p.id === commentPubID) ?? publications[0];
                        if (!pub) return;
                        setBusy(true);
                        try {
                          await postRoomCommentAPI(activeRoom, {
                            publicationKey: pub.doi ?? pub.citekey,
                            publicationTitle: pub.title,
                            pageNumber: commentPage ? Number(commentPage) || null : null,
                            quotedPassage: "",
                            body: commentBody.trim(),
                          });
                          setCommentBody("");
                          setCommentPage("");
                          await refresh(activeRoom);
                        } catch (e) {
                          onToast(String(e));
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[var(--accent)] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Post</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-[var(--ink)]">Room thread</h4>
                    <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-[var(--muted)]">
                      <span>{snapshot?.comments.length ?? 0} notes</span>
                      <span className="h-3 w-px bg-[var(--border)]" aria-hidden="true" />
                      <span>{snapshot?.members.length ?? 1} members</span>
                    </div>
                  </div>
                  {(snapshot?.comments ?? []).length === 0 ? (
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-xs text-[var(--muted)]">
                      No discussion notes in this room yet.
                    </div>
                  ) : (
                    (snapshot?.comments ?? []).map(c => (
                      <div key={c.id} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--ink)]">{c.authorName}</span>
                          <div className="flex items-center gap-1.5 font-mono text-[11px]">
                            <span className="rounded bg-[var(--accent-subtle)] px-1.5 py-0.5 text-[var(--accent)]">
                              {c.publicationKey}
                            </span>
                            {c.pageNumber && (
                              <span className="rounded bg-[var(--surface-alt)] px-1.5 py-0.5 tabular-nums text-[var(--muted)]">
                                p. {c.pageNumber}
                              </span>
                            )}
                          </div>
                        </div>
                        <p className="mt-1.5 leading-relaxed text-[var(--ink)]">{c.body}</p>
                      </div>
                    ))
                  )}
                </div>
              </>
            ) : (
              <div className="flex min-h-[260px] flex-col items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
                <p className="text-sm font-semibold text-[var(--ink)]">No Lab Room selected</p>
                <p className="mt-1 max-w-md text-xs leading-relaxed text-[var(--muted)]">
                  Create or join a live Lab Room on the left to sync papers, PDF-anchored notes, and blind PRISMA votes across web, macOS, iOS, and Android.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// MARK: - Progressive-Disclosure 510+ Scientific Toolkit

const DISCIPLINE_TABS = [
  ["chemistry", "Chemistry"],
  ["physics", "Physics & Units"],
  ["genomics", "Genomics"],
  ["epidemiology", "ANOVA & 2×2"],
  ["ml", "ML & VRAM"],
  ["integrity", "Integrity & GRIM"],
] as const;

export function ScientificToolkit({
  activeTab,
  onTabChange,
  researcherName,
  onToast,
}: {
  activeTab: string;
  onTabChange: (t: string) => void;
  researcherName: string;
  onToast: (msg: string) => void;
}) {
  const [formula, setFormula] = useState("CuSO4·5H2O");
  const [elFilter, setElFilter] = useState("");
  const [unitQ, setUnitQ] = useState("532 nm to eV");
  const [dna, setDna] = useState("ATGGCCATTGTAATGGGCCGCTGAAAGGGTGCCCGATAG");
  const [prot, setProt] = useState("MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQAPILSRVGDGTQDNLSG");
  const [alnA, setAlnA] = useState("GATTACA");
  const [alnB, setAlnB] = useState("GCATGCU");
  const [anovaRaw, setAnovaRaw] = useState("10.2, 11.1, 10.8, 11.4\n14.5, 15.2, 14.9, 15.8\n18.9, 19.4, 20.1, 19.0");
  const [tp, setTp] = useState(42);
  const [fp, setFp] = useState(8);
  const [fn, setFn] = useState(6);
  const [tn, setTn] = useState(94);
  const [pDist, setPDist] = useState("0.5, 0.3, 0.2");
  const [qDist, setQDist] = useState("0.33, 0.33, 0.34");
  const [paramsB, setParamsB] = useState(14);
  const [bytesW, setBytesW] = useState(2);
  const [grimM, setGrimM] = useState(3.45);
  const [grimN, setGrimN] = useState(18);
  const [chkCode, setChkCode] = useState("CONSORT-2010");
  const [checked, setChecked] = useState<Record<string, boolean>>({});

  const fRes = analyzeFormula(formula);
  const uRes = evaluateInlineConversion(unitQ);
  const dnaRes = analyzeDNA(dna);
  const protRes = analyzeProtein(prot);
  const alnRes = needlemanWunsch(alnA, alnB);
  const anovaRes = oneWayANOVA(anovaRaw.split(/\r?\n/).map(parseNumbers));
  const diagRes = analyze2x2(tp, fp, fn, tn);
  const infoRes = analyzeInfoTheory(parseNumbers(pDist), parseNumbers(qDist));
  const vramRes = estimateTransformerVRAM(paramsB, bytesW, 8192);
  const grimRes = grimTest(grimM, grimN);
  const checklist = REPORTING_CHECKLISTS.find(c => c.code === chkCode) ?? REPORTING_CHECKLISTS[0]!;
  const completedChecklistCount = checklist.items.filter(item => Boolean(checked[`${checklist.code}:${item}`])).length;

  const filteredElements = ELEMENTS.filter(
    e =>
      !elFilter ||
      e.symbol.toLowerCase().includes(elFilter.toLowerCase()) ||
      e.name.toLowerCase().includes(elFilter.toLowerCase()) ||
      e.category.toLowerCase().includes(elFilter.toLowerCase()) ||
      String(e.z) === elFilter.trim()
  );

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg)]">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border)] bg-[var(--surface)] px-5 py-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--ink)]">
            Scientific Toolkit <span className="font-mono text-xs font-normal tabular-nums text-[var(--muted)]">({TOTAL_INDEXED_CAPABILITIES}+ offline)</span>
          </h2>
          <p className="text-xs text-[var(--muted)]">Press ⌘K anywhere for instant inline calculations</p>
        </div>
        <div className="flex flex-wrap items-center rounded-md border border-[var(--border)] bg-[var(--surface-alt)] p-0.5 text-xs">
          {DISCIPLINE_TABS.map(([k, l]) => (
            <button
              key={k}
              onClick={() => onTabChange(k)}
              className={`h-7 rounded px-2.5 font-medium transition-colors ${
                activeTab === k
                  ? "bg-[var(--surface)] text-[var(--ink)] shadow-xs"
                  : "text-[var(--muted)] hover:text-[var(--ink)]"
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        <div className="mx-auto max-w-5xl space-y-4">
          {activeTab === "chemistry" && (
            <>
              <Panel title="Molecular Formula & Hydrate Molar Mass Parser">
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    value={formula}
                    onChange={e => setFormula(e.target.value)}
                    aria-label="Chemical formula"
                    className="h-9 min-w-[200px] flex-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                  {fRes && (
                    <div className="flex h-9 items-center rounded-md border border-[var(--border)] bg-[var(--bg)] px-3.5 font-mono text-sm font-semibold tabular-nums text-[var(--accent)]">
                      {fRes.molarMass.toFixed(4)} g/mol
                    </div>
                  )}
                </div>
                {fRes && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {fRes.percents.map(p => (
                      <div
                        key={p.symbol}
                        className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 font-mono text-[11px] tabular-nums"
                      >
                        <span className="font-semibold text-[var(--ink)]">
                          {p.symbol}
                          {p.count > 1 ? p.count : ""}
                        </span>{" "}
                        <span className="text-[var(--muted)]">{p.percent.toFixed(2)}%</span>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>

              <Panel title="IUPAC Periodic Table (118 Elements)">
                <input
                  value={elFilter}
                  onChange={e => setElFilter(e.target.value)}
                  placeholder="Filter by symbol, name, atomic number, or category…"
                  className="mb-3.5 h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
                {filteredElements.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[var(--muted)]">No matching elements for "{elFilter}".</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-6">
                    {filteredElements.slice(0, 24).map(el => (
                      <div key={el.z} className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5">
                        <div className="flex items-baseline justify-between font-mono text-xs tabular-nums">
                          <span className="font-semibold text-[var(--accent)]">
                            {el.z} {el.symbol}
                          </span>
                          <span className="text-[11px] text-[var(--muted)]">{el.mass.toFixed(2)}</span>
                        </div>
                        <div className="mt-1 text-xs font-medium text-[var(--ink)]">{el.name}</div>
                        <div className="truncate text-[10.5px] text-[var(--muted)]">{el.category}</div>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            </>
          )}

          {activeTab === "physics" && (
            <>
              <Panel title="Dimensional Unit & Photon Dispersion Converter (112 Units)">
                <input
                  value={unitQ}
                  onChange={e => setUnitQ(e.target.value)}
                  aria-label="Unit conversion query"
                  className="h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
                <div className="mt-3 rounded-md border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 font-mono text-sm font-semibold tabular-nums text-[var(--accent)]">
                  {uRes?.formatted ?? "Format: <value> <unit> to <unit> (e.g. 532 nm to eV, 37 C to K)"}
                </div>
              </Panel>

              <Panel title={`CODATA 2022 Fundamental Constants (${CODATA_2022.length})`}>
                <div className="max-h-80 overflow-y-auto rounded-md border border-[var(--border)]">
                  <table className="w-full border-collapse text-left text-xs">
                    <tbody className="divide-y divide-[var(--border)] bg-[var(--bg)]">
                      {CODATA_2022.map(c => (
                        <tr
                          key={c.symbol}
                          onClick={() => {
                            navigator.clipboard?.writeText(`${c.value} ${c.unit}`).catch(() => {});
                            onToast(`Copied ${c.symbol} = ${c.value} ${c.unit}`);
                          }}
                          className="cursor-pointer transition-colors hover:bg-[var(--surface-alt)]"
                          title="Click to copy value"
                        >
                          <td className="w-24 px-3 py-2 font-mono font-semibold text-[var(--accent)]">{c.symbol}</td>
                          <td className="px-3 py-2 text-[var(--ink)]">{c.name}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--ink)]">
                            {c.value} <span className="text-[var(--muted)]">{c.unit}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </>
          )}

          {activeTab === "genomics" && (
            <>
              <Panel title="DNA Sequence Analyzer">
                <textarea
                  value={dna}
                  onChange={e => setDna(e.target.value)}
                  rows={2}
                  aria-label="DNA sequence"
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
                {dnaRes && (
                  <div className="mt-3 space-y-2.5">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <MetricCell label="Length" value={`${dnaRes.length} bp`} accent />
                      <MetricCell label="GC content" value={`${dnaRes.gcPercent.toFixed(1)}%`} />
                      <MetricCell label="Salt Tm" value={`${dnaRes.saltTmC.toFixed(1)} °C`} />
                      <MetricCell label="Molecular weight" value={`${dnaRes.mw.toFixed(1)} Da`} />
                    </div>
                    <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-3 font-mono text-xs space-y-1">
                      <div className="break-all text-[var(--muted)]">
                        <span className="font-semibold text-[var(--ink)]">RevComp:</span> {dnaRes.reverseComplement}
                      </div>
                      <div className="break-all text-[var(--ink)]">
                        <span className="font-semibold text-[var(--muted)]">Frame 1:</span> {dnaRes.frame1}
                      </div>
                    </div>
                  </div>
                )}
              </Panel>

              <Panel title="Protein Analytics">
                <textarea
                  value={prot}
                  onChange={e => setProt(e.target.value)}
                  rows={2}
                  aria-label="Protein sequence"
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
                {protRes && (
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                    <MetricCell label="Length" value={`${protRes.length} aa`} />
                    <MetricCell label="MW" value={`${(protRes.mw / 1000).toFixed(2)} kDa`} accent />
                    <MetricCell label="Isoelectric pI" value={protRes.pI.toFixed(2)} />
                    <MetricCell label="ε₂₈₀ (reduced)" value={String(protRes.extReduced)} />
                    <MetricCell label="GRAVY" value={protRes.gravy.toFixed(3)} />
                  </div>
                )}
              </Panel>

              <Panel title="Needleman–Wunsch Global Alignment">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <input
                    value={alnA}
                    onChange={e => setAlnA(e.target.value)}
                    aria-label="Sequence A"
                    className="h-9 rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                  <input
                    value={alnB}
                    onChange={e => setAlnB(e.target.value)}
                    aria-label="Sequence B"
                    className="h-9 rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
                {alnRes && (
                  <div className="mt-3 rounded-md border border-[var(--border)] bg-[var(--bg)] p-3">
                    <div className="mb-2 flex items-center gap-4 font-mono text-xs tabular-nums">
                      <span className="font-semibold text-[var(--accent)]">Score {alnRes.score}</span>
                      <span className="text-[var(--muted)]">Identity {alnRes.identityPercent.toFixed(1)}%</span>
                    </div>
                    <pre className="overflow-x-auto font-mono text-xs leading-relaxed text-[var(--ink)]">
                      {alnRes.alignedA}
                      {"\n"}
                      {alnRes.alignedB}
                    </pre>
                  </div>
                )}
              </Panel>
            </>
          )}

          {activeTab === "epidemiology" && (
            <>
              <Panel title="One-Way ANOVA (one group per line)">
                <textarea
                  value={anovaRaw}
                  onChange={e => setAnovaRaw(e.target.value)}
                  rows={3}
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
                {anovaRes && (
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <MetricCell label={`F(${anovaRes.dfB}, ${anovaRes.dfW})`} value={anovaRes.f.toFixed(4)} accent />
                    <MetricCell label="p-value" value={anovaRes.p.toExponential(3)} />
                    <MetricCell label="Effect size η²" value={anovaRes.eta2.toFixed(3)} />
                  </div>
                )}
              </Panel>

              <Panel title="Clinical 2×2 Diagnostic Matrix & Fisher's Exact Test">
                <div className="grid max-w-md grid-cols-4 gap-2.5 text-xs">
                  {(
                    [
                      ["TP", tp, setTp],
                      ["FP", fp, setFp],
                      ["FN", fn, setFn],
                      ["TN", tn, setTn],
                    ] as const
                  ).map(([lbl, val, setter]) => (
                    <label key={lbl} className="block">
                      <span className="text-[11px] font-medium text-[var(--muted)]">{lbl}</span>
                      <input
                        type="number"
                        value={val}
                        onChange={e => setter(Number(e.target.value))}
                        className="mt-1 h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-xs tabular-nums text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                  ))}
                </div>
                {diagRes && (
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                    <MetricCell label="Sensitivity" value={`${(diagRes.sens * 100).toFixed(1)}%`} />
                    <MetricCell label="Specificity" value={`${(diagRes.spec * 100).toFixed(1)}%`} />
                    <MetricCell label="F1 score" value={diagRes.f1.toFixed(3)} />
                    <MetricCell label="MCC" value={diagRes.mcc.toFixed(3)} />
                    <MetricCell label="Odds ratio" value={diagRes.or.toFixed(2)} />
                    <MetricCell label="Fisher exact p" value={diagRes.fisherP.toExponential(2)} accent />
                  </div>
                )}
              </Panel>
            </>
          )}

          {activeTab === "ml" && (
            <>
              <Panel title="Information Theory (Entropy, KL & Jensen–Shannon Divergence)">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="text-[11px] font-medium text-[var(--muted)]">Distribution P</label>
                    <input
                      value={pDist}
                      onChange={e => setPDist(e.target.value)}
                      className="mt-1 h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-[var(--muted)]">Distribution Q</label>
                    <input
                      value={qDist}
                      onChange={e => setQDist(e.target.value)}
                      className="mt-1 h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                </div>
                {infoRes && (
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <MetricCell label="Entropy H(P)" value={`${infoRes.hP.toFixed(4)} bits`} accent />
                    <MetricCell label="Perplexity" value={infoRes.ppl.toFixed(2)} />
                    <MetricCell label="KL(P ∥ Q)" value={infoRes.kl.toFixed(4)} />
                    <MetricCell label="JS divergence" value={infoRes.js.toFixed(4)} />
                  </div>
                )}
              </Panel>

              <Panel title="Transformer VRAM & KV-Cache Estimator (8,192 ctx)">
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--muted)]">Parameters (billions)</label>
                    <input
                      type="number"
                      value={paramsB}
                      onChange={e => setParamsB(Number(e.target.value))}
                      className="mt-1 h-9 w-32 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-xs tabular-nums text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--muted)]">Weight precision</label>
                    <select
                      value={bytesW}
                      onChange={e => setBytesW(Number(e.target.value))}
                      className="mt-1 h-9 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    >
                      <option value={4}>FP32 (4 B)</option>
                      <option value={2}>BF16 (2 B)</option>
                      <option value={1}>INT8 (1 B)</option>
                      <option value={0.55}>Q4 (0.55 B)</option>
                    </select>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <MetricCell label="Raw weights" value={`${vramRes.weightsGB.toFixed(1)} GB`} />
                  <MetricCell label="Inference (+KV)" value={`${vramRes.infGB.toFixed(1)} GB`} accent />
                  <MetricCell label="LoRA / QLoRA" value={`${vramRes.loraGB.toFixed(1)} GB`} />
                  <MetricCell label="Full AdamW" value={`${vramRes.fullAdamGB.toFixed(1)} GB`} />
                </div>
              </Panel>
            </>
          )}

          {activeTab === "integrity" && (
            <>
              <Panel title="GRIM Test — Mean Granularity Forensics">
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--muted)]">Reported mean</label>
                    <input
                      type="number"
                      step="0.01"
                      value={grimM}
                      onChange={e => setGrimM(Number(e.target.value))}
                      className="mt-1 h-9 w-32 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-xs tabular-nums text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--muted)]">Sample size (n)</label>
                    <input
                      type="number"
                      value={grimN}
                      onChange={e => setGrimN(Number(e.target.value))}
                      className="mt-1 h-9 w-28 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-xs tabular-nums text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                </div>
                {grimRes && (
                  <div
                    className={`mt-3 flex items-start gap-2 rounded-md px-3 py-2.5 text-xs font-medium ${
                      grimRes.isPossible
                        ? "bg-[var(--ok-subtle)] text-[var(--ok)]"
                        : "bg-[var(--danger-subtle)] text-[var(--danger)]"
                    }`}
                  >
                    {grimRes.isPossible ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    )}
                    <span>{grimRes.explanation}</span>
                  </div>
                )}
              </Panel>

              <Panel title="EQUATOR, Preclinical & AI Reporting Checklists">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <select
                    value={chkCode}
                    onChange={e => setChkCode(e.target.value)}
                    className="h-9 rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  >
                    {REPORTING_CHECKLISTS.map(c => (
                      <option key={c.code} value={c.code}>{c.name}</option>
                    ))}
                  </select>
                  <span className="font-mono text-[11px] tabular-nums text-[var(--muted)]">
                    {completedChecklistCount} / {checklist.items.length} checked
                  </span>
                </div>
                <div className="space-y-1.5 text-xs">
                  {checklist.items.map(item => {
                    const key = `${checklist.code}:${item}`;
                    const isDone = Boolean(checked[key]);
                    return (
                      <label
                        key={key}
                        className="flex cursor-pointer items-start gap-2.5 rounded-md border border-transparent px-2 py-1.5 transition-colors hover:bg-[var(--bg)]"
                      >
                        <input
                          type="checkbox"
                          checked={isDone}
                          onChange={e => setChecked({ ...checked, [key]: e.target.checked })}
                          className="mt-0.5 rounded"
                        />
                        <span className={isDone ? "text-[var(--muted)] line-through" : "text-[var(--ink)]"}>{item}</span>
                      </label>
                    );
                  })}
                </div>
              </Panel>

              <Panel title="CITATION.cff v1.2.0 Generator">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-[var(--muted)]">
                    Generates a valid software citation manifest for GitHub and Zenodo repositories.
                  </p>
                  <button
                    onClick={() => {
                      const cff = generateCitationCFF("Scientifica", "2.0.0", researcherName, "https://github.com/alikatgh/scientifica");
                      navigator.clipboard?.writeText(cff).catch(() => {});
                      onToast("Copied CITATION.cff v1.2.0 to clipboard.");
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy CITATION.cff</span>
                  </button>
                </div>
              </Panel>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
      <h3 className="mb-3 text-[13px] font-semibold text-[var(--ink)]">{title}</h3>
      {children}
    </section>
  );
}

function MetricCell({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2">
      <div className="text-[11px] text-[var(--muted)]">{label}</div>
      <div className={`mt-0.5 font-mono text-xs font-semibold tabular-nums ${accent ? "text-[var(--accent)]" : "text-[var(--ink)]"}`}>
        {value}
      </div>
    </div>
  );
}
