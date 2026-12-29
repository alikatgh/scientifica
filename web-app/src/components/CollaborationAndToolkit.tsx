// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import { useState } from "react";
import { RefreshCw, Copy, Download, Upload, Send } from "lucide-react";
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
import type { LabEntry, LabRoom, Publication, RebuttalProject, RemoteRoomSnapshot, ScreeningRecord } from "../engines/types";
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
  screeningRecords: ScreeningRecord[];
  labEntries: LabEntry[];
  rebuttalProjects: RebuttalProject[];
  researcherName: string;
  researcherORCID: string;
  onSaveRoom: (room: LabRoom) => void;
  onImportPack: (data: { publications?: Publication[]; screeningRecords?: ScreeningRecord[]; labEntries?: LabEntry[]; rebuttalProjects?: RebuttalProject[] }) => void;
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
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-5 py-3">
        <div>
          <h2 className="text-sm font-semibold">Dual-Mode Scientific Collaboration</h2>
          <p className="text-xs text-[var(--muted)]">Live Cloudflare SQLite Durable Object Lab Rooms + zero-cloud .scientifica-pack interchange with macOS/iOS/Linux CLI</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => {
              const pack = {
                schemaVersion: 1,
                exportedAt: new Date().toISOString(),
                containsCredentials: false,
                publications,
                screeningRecords,
                labEntries,
                rebuttalProjects,
              };
              downloadTextFile("scientifica-research-pack.json", JSON.stringify(pack, null, 2), "application/json");
              onToast("Exported zero-credential .scientifica-pack JSON.");
            }}
            className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--surface-alt)]"
          >
            <Download className="h-3.5 w-3.5" /> Export Research Pack
          </button>
          <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-[var(--border)] px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--surface-alt)]">
            <Upload className="h-3.5 w-3.5" /> Import Pack
            <input
              type="file"
              accept="application/json"
              className="hidden"
              onChange={async e => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  const parsed = JSON.parse(await f.text());
                  onImportPack(parsed);
                  onToast("Imported Research Pack into local IndexedDB.");
                } catch {
                  onToast("Invalid JSON Research Pack.");
                }
              }}
            />
          </label>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-3">
        <div className="overflow-y-auto border-r border-[var(--border)] p-4 space-y-4">
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Create Live Lab Room</h3>
            <input value={roomName} onChange={e => setRoomName(e.target.value)} placeholder="e.g. Oncology Meta-Analysis" className="w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs" />
            <input value={serverURL} onChange={e => setServerURL(e.target.value)} className="w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 font-mono text-[11px]" />
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={blind} onChange={e => setBlind(e.target.checked)} />
              Server-enforced blind PRISMA voting
            </label>
            <button
              disabled={busy || !roomName.trim()}
              onClick={async () => {
                setBusy(true);
                try {
                  const room = await createLabRoomAPI({ serverBaseURL: serverURL, name: roomName.trim(), memberName: researcherName, memberORCID: researcherORCID, blindScreening: blind });
                  onSaveRoom(room);
                  setSelectedRoomID(room.id);
                  setRoomName("");
                  await refresh(room);
                } catch (e) {
                  onToast(`Create failed: ${e instanceof Error ? e.message : String(e)}`);
                } finally { setBusy(false); }
              }}
              className="w-full rounded bg-[var(--accent)] py-1.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              Create Lab Room
            </button>
          </div>

          <div className="space-y-2 border-t border-[var(--border)] pt-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Join via Invite Code</h3>
            <input value={inviteCode} onChange={e => setInviteCode(e.target.value)} placeholder="SCI-XXXX-XXXX" className="w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 font-mono text-xs uppercase" />
            <button
              disabled={busy || !inviteCode.trim()}
              onClick={async () => {
                setBusy(true);
                try {
                  const room = await joinLabRoomAPI({ serverBaseURL: serverURL, inviteCode, memberName: researcherName, memberORCID: researcherORCID, role: "Co-Author" });
                  onSaveRoom(room);
                  setSelectedRoomID(room.id);
                  setInviteCode("");
                  await refresh(room);
                } catch (e) {
                  onToast(`Join failed: ${e instanceof Error ? e.message : String(e)}`);
                } finally { setBusy(false); }
              }}
              className="w-full rounded border border-[var(--border)] py-1.5 text-xs font-medium hover:bg-[var(--surface-alt)] disabled:opacity-50"
            >
              Join Room
            </button>
          </div>

          {rooms.length > 0 && (
            <div className="space-y-1.5 border-t border-[var(--border)] pt-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Your Rooms</h3>
              {rooms.map(r => (
                <button
                  key={r.id}
                  onClick={() => { setSelectedRoomID(r.id); refresh(r); }}
                  className={`w-full rounded-lg border p-2 text-left ${activeRoom?.id === r.id ? "border-[var(--accent)] bg-[var(--accent)]/10" : "border-[var(--border)] bg-[var(--surface)]"}`}
                >
                  <div className="text-xs font-semibold">{r.name}</div>
                  <div className="font-mono text-[11px] text-[var(--muted)]">{r.inviteCode}</div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="overflow-y-auto p-5 md:col-span-2 space-y-4">
          {activeRoom ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <div>
                  <h3 className="font-serif-editorial text-base font-semibold">{activeRoom.name}</h3>
                  <div className="mt-0.5 flex items-center gap-2 font-mono text-xs text-[var(--accent)]">
                    <span>Invite: {activeRoom.inviteCode}</span>
                    <button onClick={() => { navigator.clipboard?.writeText(activeRoom.inviteCode); onToast("Copied invite code."); }} className="hover:underline"><Copy className="inline h-3 w-3" /></button>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await syncPublicationsToRoomAPI(activeRoom, publications);
                        await refresh(activeRoom);
                      } catch (e) { onToast(`Sync failed: ${e instanceof Error ? e.message : String(e)}`); }
                      finally { setBusy(false); }
                    }}
                    className="rounded border border-[var(--border)] px-3 py-1.5 text-xs font-medium"
                  >
                    Sync {publications.length} Papers
                  </button>
                  <button disabled={busy} onClick={() => refresh(activeRoom)} className="inline-flex items-center gap-1 rounded bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white">
                    <RefreshCw className="h-3.5 w-3.5" /> Refresh
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2">
                <div className="text-xs font-semibold text-[var(--muted)]">Post PDF-Page Anchored Discussion Note</div>
                <div className="flex gap-2">
                  <select value={commentPubID} onChange={e => setCommentPubID(e.target.value)} className="flex-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs">
                    {publications.map(p => <option key={p.id} value={p.id}>{p.citekey} — {p.title.slice(0, 44)}</option>)}
                  </select>
                  <input value={commentPage} onChange={e => setCommentPage(e.target.value)} placeholder="Page #" className="w-20 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs" />
                </div>
                <div className="flex gap-2">
                  <input value={commentBody} onChange={e => setCommentBody(e.target.value)} placeholder="Methodological critique, replication check, or question…" className="flex-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs" />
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
                        setCommentBody(""); setCommentPage("");
                        await refresh(activeRoom);
                      } catch (e) { onToast(String(e)); }
                      finally { setBusy(false); }
                    }}
                    className="inline-flex items-center gap-1 rounded bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <Send className="h-3.5 w-3.5" /> Post
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--muted)]">
                  Room Thread ({snapshot?.comments.length ?? 0}) · Members ({snapshot?.members.length ?? 1})
                </div>
                {(snapshot?.comments ?? []).map(c => (
                  <div key={c.id} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">{c.authorName}</span>
                      <span className="font-mono text-[11px] text-[var(--accent)]">{c.publicationKey}{c.pageNumber ? ` · p. ${c.pageNumber}` : ""}</span>
                    </div>
                    <p className="mt-1">{c.body}</p>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="text-xs text-[var(--muted)]">Create or join a live Lab Room on the left—rooms created here sync immediately with Scientifica on macOS, iOS, and Android.</p>
          )}
        </div>
      </div>
    </div>
  );
}

// MARK: - Progressive-Disclosure 510+ Scientific Toolkit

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
  const [tp, setTp] = useState(42), [fp, setFp] = useState(8), [fn, setFn] = useState(6), [tn, setTn] = useState(94);
  const [pDist, setPDist] = useState("0.5, 0.3, 0.2"), [qDist, setQDist] = useState("0.33, 0.33, 0.34");
  const [paramsB, setParamsB] = useState(14), [bytesW, setBytesW] = useState(2);
  const [grimM, setGrimM] = useState(3.45), [grimN, setGrimN] = useState(18);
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

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-5 py-3">
        <div>
          <h2 className="text-sm font-semibold">Scientific Toolkit ({TOTAL_INDEXED_CAPABILITIES}+ Offline Capabilities)</h2>
          <p className="text-xs text-[var(--muted)]">Press ⌘K / Ctrl+K anywhere for instant inline lookup</p>
        </div>
        <div className="flex flex-wrap rounded-md border border-[var(--border)] bg-[var(--surface-alt)] p-0.5 text-xs">
          {[["chemistry", "Chemistry"], ["physics", "Physics & Units"], ["genomics", "Genomics"], ["epidemiology", "ANOVA & 2×2"], ["ml", "ML & VRAM"], ["integrity", "Integrity & GRIM"]].map(([k, l]) => (
            <button key={k} onClick={() => onTabChange(k!)} className={`rounded px-2.5 py-1 font-medium ${activeTab === k ? "bg-[var(--surface)] shadow-xs" : "text-[var(--muted)]"}`}>
              {l}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-4">
        {activeTab === "chemistry" && (
          <>
            <Panel title="Molecular Formula & Hydrate Molar Mass Parser">
              <div className="flex items-center gap-3">
                <input value={formula} onChange={e => setFormula(e.target.value)} className="flex-1 rounded border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 font-mono text-xs" />
                {fRes && <span className="font-mono text-sm font-semibold text-[var(--accent)]">{fRes.molarMass.toFixed(4)} g/mol</span>}
              </div>
              {fRes && <div className="mt-2 font-mono text-[11px] text-[var(--muted)]">{fRes.percents.map(p => `${p.symbol}${p.count}: ${p.percent.toFixed(2)}%`).join(" · ")}</div>}
            </Panel>
            <Panel title="IUPAC Periodic Table (118 Elements)">
              <input value={elFilter} onChange={e => setElFilter(e.target.value)} placeholder="Filter by symbol, name, atomic # or category…" className="mb-3 w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs" />
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                {ELEMENTS.filter(e => !elFilter || e.symbol.toLowerCase().includes(elFilter.toLowerCase()) || e.name.toLowerCase().includes(elFilter.toLowerCase()) || String(e.z) === elFilter).slice(0, 24).map(el => (
                  <div key={el.z} className="rounded border border-[var(--border)] bg-[var(--bg)] p-2">
                    <div className="flex justify-between font-mono text-xs font-bold text-[var(--accent)]"><span>{el.z} {el.symbol}</span><span>{el.mass.toFixed(2)}</span></div>
                    <div className="text-xs font-medium">{el.name}</div>
                    <div className="text-[10px] text-[var(--muted)]">{el.category}</div>
                  </div>
                ))}
              </div>
            </Panel>
          </>
        )}

        {activeTab === "physics" && (
          <>
            <Panel title="Dimensional Unit & Photon Dispersion Converter (112 Units)">
              <input value={unitQ} onChange={e => setUnitQ(e.target.value)} className="w-full rounded border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 font-mono text-xs" />
              <div className="mt-2 font-mono text-sm font-semibold text-[var(--accent)]">{uRes?.formatted ?? "Format: <value> <unit> to <unit> (e.g. 532 nm to eV, 37 C to K)"}</div>
            </Panel>
            <Panel title={`CODATA 2022 Fundamental Constants (${CODATA_2022.length})`}>
              <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border)] text-xs">
                {CODATA_2022.map(c => (
                  <div key={c.symbol} className="flex items-center justify-between py-1.5">
                    <span><strong className="font-mono text-[var(--accent)]">{c.symbol}</strong> — {c.name}</span>
                    <span className="font-mono">{c.value} {c.unit}</span>
                  </div>
                ))}
              </div>
            </Panel>
          </>
        )}

        {activeTab === "genomics" && (
          <>
            <Panel title="DNA Analyzer (GC%, Salt Tm, Reverse Complement & Frame-1 Translation)">
              <textarea value={dna} onChange={e => setDna(e.target.value)} rows={2} className="w-full rounded border border-[var(--border)] bg-[var(--bg)] p-2 font-mono text-xs" />
              {dnaRes && (
                <div className="mt-2 space-y-1 font-mono text-xs">
                  <div className="font-semibold text-[var(--accent)]">{dnaRes.length} bp · GC {dnaRes.gcPercent.toFixed(1)}% · Salt Tm {dnaRes.saltTmC.toFixed(1)} °C · MW {dnaRes.mw.toFixed(1)} Da</div>
                  <div className="break-all text-[var(--muted)]">RevComp: {dnaRes.reverseComplement}</div>
                  <div className="break-all">Frame 1: {dnaRes.frame1}</div>
                </div>
              )}
            </Panel>
            <Panel title="Protein Analytics (MW, Isoelectric Point pI, ε₂₈₀, GRAVY)">
              <textarea value={prot} onChange={e => setProt(e.target.value)} rows={2} className="w-full rounded border border-[var(--border)] bg-[var(--bg)] p-2 font-mono text-xs" />
              {protRes && <div className="mt-2 font-mono text-xs font-semibold text-[var(--accent)]">{protRes.length} aa · MW {(protRes.mw / 1000).toFixed(2)} kDa · pI {protRes.pI.toFixed(2)} · ε₂₈₀ {protRes.extReduced} · GRAVY {protRes.gravy.toFixed(3)}</div>}
            </Panel>
            <Panel title="Needleman-Wunsch Global Sequence Alignment">
              <div className="grid grid-cols-2 gap-2">
                <input value={alnA} onChange={e => setAlnA(e.target.value)} className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 font-mono text-xs" />
                <input value={alnB} onChange={e => setAlnB(e.target.value)} className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 font-mono text-xs" />
              </div>
              {alnRes && <pre className="mt-2 font-mono text-xs text-[var(--accent)]">Score {alnRes.score} · Identity {alnRes.identityPercent.toFixed(1)}%{"\n"}{alnRes.alignedA}{"\n"}{alnRes.alignedB}</pre>}
            </Panel>
          </>
        )}

        {activeTab === "epidemiology" && (
          <>
            <Panel title="One-Way ANOVA (One Group per Line)">
              <textarea value={anovaRaw} onChange={e => setAnovaRaw(e.target.value)} rows={3} className="w-full rounded border border-[var(--border)] bg-[var(--bg)] p-2 font-mono text-xs" />
              {anovaRes && <div className="mt-2 font-mono text-xs font-semibold text-[var(--accent)]">F({anovaRes.dfB}, {anovaRes.dfW}) = {anovaRes.f.toFixed(4)} · p = {anovaRes.p.toExponential(3)} · η² = {anovaRes.eta2.toFixed(3)}</div>}
            </Panel>
            <Panel title="Clinical 2×2 Diagnostic Matrix & Fisher's Exact Test">
              <div className="grid max-w-md grid-cols-4 gap-2 text-xs">
                <label>TP<input type="number" value={tp} onChange={e => setTp(Number(e.target.value))} className="mt-0.5 w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1" /></label>
                <label>FP<input type="number" value={fp} onChange={e => setFp(Number(e.target.value))} className="mt-0.5 w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1" /></label>
                <label>FN<input type="number" value={fn} onChange={e => setFn(Number(e.target.value))} className="mt-0.5 w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1" /></label>
                <label>TN<input type="number" value={tn} onChange={e => setTn(Number(e.target.value))} className="mt-0.5 w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1" /></label>
              </div>
              {diagRes && (
                <div className="mt-2 font-mono text-xs text-[var(--accent)]">
                  Sens {(diagRes.sens * 100).toFixed(1)}% · Spec {(diagRes.spec * 100).toFixed(1)}% · F1 {diagRes.f1.toFixed(3)} · MCC {diagRes.mcc.toFixed(3)} · OR {diagRes.or.toFixed(2)} · Fisher p = {diagRes.fisherP.toExponential(3)}
                </div>
              )}
            </Panel>
          </>
        )}

        {activeTab === "ml" && (
          <>
            <Panel title="Information Theory (Entropy, KL & Jensen-Shannon Divergence)">
              <div className="grid grid-cols-2 gap-2">
                <input value={pDist} onChange={e => setPDist(e.target.value)} className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 font-mono text-xs" />
                <input value={qDist} onChange={e => setQDist(e.target.value)} className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 font-mono text-xs" />
              </div>
              {infoRes && <div className="mt-2 font-mono text-xs font-semibold text-[var(--accent)]">H(P) = {infoRes.hP.toFixed(4)} bits (PPL {infoRes.ppl.toFixed(2)}) · KL(P∥Q) = {infoRes.kl.toFixed(4)} · JS = {infoRes.js.toFixed(4)}</div>}
            </Panel>
            <Panel title="Transformer VRAM & KV-Cache Estimator (8192 ctx)">
              <div className="flex gap-3 text-xs">
                <label>Params (B)<input type="number" value={paramsB} onChange={e => setParamsB(Number(e.target.value))} className="ml-2 w-20 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1" /></label>
                <label>Precision<select value={bytesW} onChange={e => setBytesW(Number(e.target.value))} className="ml-2 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1"><option value={4}>FP32 (4B)</option><option value={2}>BF16 (2B)</option><option value={1}>INT8 (1B)</option><option value={0.55}>Q4 (0.55B)</option></select></label>
              </div>
              <div className="mt-2 font-mono text-xs font-semibold text-[var(--accent)]">
                Weights: {vramRes.weightsGB.toFixed(1)} GB · Inference: {vramRes.infGB.toFixed(1)} GB · LoRA/QLoRA: {vramRes.loraGB.toFixed(1)} GB · Full AdamW: {vramRes.fullAdamGB.toFixed(1)} GB
              </div>
            </Panel>
          </>
        )}

        {activeTab === "integrity" && (
          <>
            <Panel title="GRIM Test — Peer-Review Mean Granularity Forensics">
              <div className="flex gap-3 text-xs">
                <label>Mean<input type="number" step="0.01" value={grimM} onChange={e => setGrimM(Number(e.target.value))} className="ml-2 w-24 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1" /></label>
                <label>n<input type="number" value={grimN} onChange={e => setGrimN(Number(e.target.value))} className="ml-2 w-20 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1" /></label>
              </div>
              {grimRes && <div className={`mt-2 text-xs font-semibold ${grimRes.isPossible ? "text-emerald-600 dark:text-emerald-400" : "text-red-600"}`}>{grimRes.explanation}</div>}
            </Panel>
            <Panel title="EQUATOR / Preclinical / AI Reporting Checklists">
              <select value={chkCode} onChange={e => setChkCode(e.target.value)} className="mb-3 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-xs">
                {REPORTING_CHECKLISTS.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}
              </select>
              <div className="space-y-1.5 text-xs">
                {checklist.items.map(item => {
                  const key = `${checklist.code}:${item}`;
                  return (
                    <label key={key} className="flex items-start gap-2">
                      <input type="checkbox" checked={Boolean(checked[key])} onChange={e => setChecked({ ...checked, [key]: e.target.checked })} className="mt-0.5" />
                      <span>{item}</span>
                    </label>
                  );
                })}
              </div>
            </Panel>
            <Panel title="CITATION.cff v1.2.0 Generator">
              <button
                onClick={() => {
                  const cff = generateCitationCFF("Scientifica", "2.0.0", researcherName, "https://github.com/alikatgh/scientifica");
                  navigator.clipboard?.writeText(cff).catch(() => {});
                  onToast("Copied CITATION.cff v1.2.0 to clipboard.");
                }}
                className="rounded bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white"
              >
                Copy CITATION.cff
              </button>
            </Panel>
          </>
        )}
      </div>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{title}</div>
      {children}
    </div>
  );
}
