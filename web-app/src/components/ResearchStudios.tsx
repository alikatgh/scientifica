// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import { useEffect, useState } from "react";
import { ShieldCheck, ShieldAlert, Plus, Download, Copy, Trash2 } from "lucide-react";
import { EXCLUSION_REASONS } from "../engines/scientificData";
import {
  adjustPValues,
  canonicalLabEntryHash,
  cohensKappa,
  derSimonianLaird,
  exportPrismaSVG,
  exportRebuttalLaTeX,
  inverseStandardNormal,
  parseNumbers,
  welchTTest,
  type MetaStudyInput,
} from "../engines/scientificMath";
import type { LabEntry, Publication, RebuttalProject, ScreeningDecision, ScreeningRecord } from "../engines/types";
import { downloadTextFile } from "../services/storage";

// MARK: - 1. PRISMA 2020 Systematic Review Studio

export function PrismaStudio({
  publications,
  records,
  reviewerName,
  onSaveRecord,
  onToast,
}: {
  publications: Publication[];
  records: ScreeningRecord[];
  reviewerName: string;
  onSaveRecord: (rec: ScreeningRecord) => void;
  onToast: (msg: string) => void;
}) {
  const [selectedID, setSelectedID] = useState<string>(publications[0]?.id ?? "");
  const [reason, setReason] = useState(EXCLUSION_REASONS[4]!);
  const [rationale, setRationale] = useState("");
  const [revA, setRevA] = useState(reviewerName);
  const [revB, setRevB] = useState("Reviewer 2");

  const getRec = (pubID: string): ScreeningRecord =>
    records.find(r => r.publicationID === pubID) ?? {
      publicationID: pubID,
      stage: "Title & Abstract",
      finalDecision: "Undecided",
      votes: [],
      updatedAt: new Date().toISOString(),
    };

  const selectedPub = publications.find(p => p.id === selectedID) ?? publications[0];
  const includedCount = records.filter(r => r.finalDecision === "Include").length;
  const excludedCount = records.filter(r => r.finalDecision === "Exclude").length;
  const kappa = cohensKappa(records, revA, revB);

  const vote = (pubID: string, decision: ScreeningDecision) => {
    const rec = getRec(pubID);
    const nextVotes = rec.votes.filter(v => v.reviewerName.toLowerCase() !== reviewerName.toLowerCase());
    nextVotes.push({
      id: crypto.randomUUID(),
      reviewerName,
      decision,
      exclusionReason: decision === "Exclude" ? reason : undefined,
      rationale,
      votedAt: new Date().toISOString(),
    });
    const subs = new Set(nextVotes.map(v => v.decision).filter(d => d === "Include" || d === "Exclude"));
    const finalDecision: ScreeningDecision = subs.size === 1 ? ([...subs][0] as ScreeningDecision) : "Undecided";
    onSaveRecord({
      ...rec,
      votes: nextVotes,
      finalDecision,
      finalExclusionReason: finalDecision === "Exclude" ? reason : undefined,
      stage: finalDecision === "Include" ? "Included" : finalDecision === "Exclude" ? "Excluded" : "Title & Abstract",
      updatedAt: new Date().toISOString(),
    });
    setRationale("");
    onToast(`Recorded ${reviewerName}'s PRISMA vote: ${decision}`);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-5 py-3">
        <div>
          <h2 className="text-sm font-semibold">PRISMA 2020 Systematic Review</h2>
          <p className="text-xs text-[var(--muted)]">
            Identified: {publications.length} · Included: {includedCount} · Excluded: {excludedCount}
          </p>
        </div>
        <button
          onClick={() => {
            downloadTextFile(
              "prisma-2020-flow.svg",
              exportPrismaSVG({ identified: publications.length, screened: publications.length, excluded: excludedCount, included: includedCount }),
              "image/svg+xml"
            );
            onToast("Downloaded PRISMA 2020 SVG diagram.");
          }}
          className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white"
        >
          <Download className="h-3.5 w-3.5" /> Export PRISMA SVG
        </button>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-3">
        <div className="overflow-y-auto border-r border-[var(--border)] p-3 space-y-1.5">
          {publications.map(p => {
            const rec = getRec(p.id);
            return (
              <button
                key={p.id}
                onClick={() => setSelectedID(p.id)}
                className={`w-full rounded-lg border p-2.5 text-left transition ${
                  selectedPub?.id === p.id ? "border-[var(--accent)] bg-[var(--accent)]/10" : "border-[var(--border)] bg-[var(--surface)]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="line-clamp-1 text-xs font-semibold">{p.title}</span>
                  <span className="shrink-0 rounded bg-[var(--surface-alt)] px-1.5 py-0.5 text-[10px] font-medium">{rec.finalDecision}</span>
                </div>
                <div className="mt-1 text-[11px] text-[var(--muted)]">{p.authors} · {rec.votes.length} vote(s)</div>
              </button>
            );
          })}
        </div>

        <div className="overflow-y-auto p-5 md:col-span-2 space-y-4">
          {selectedPub && (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
              <h3 className="font-serif-editorial text-base font-semibold">{selectedPub.title}</h3>
              <p className="text-xs text-[var(--muted)]">{selectedPub.abstractText || "No abstract available."}</p>
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <select value={reason} onChange={e => setReason(e.target.value)} className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs">
                  {EXCLUSION_REASONS.map(r => <option key={r} value={r}>{r}</option>)}
                </select>
                <input
                  value={rationale}
                  onChange={e => setRationale(e.target.value)}
                  placeholder="Rationale / PICO note (optional)…"
                  className="flex-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-xs"
                />
              </div>
              <div className="flex gap-2">
                <button onClick={() => vote(selectedPub.id, "Include")} className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white">Include</button>
                <button onClick={() => vote(selectedPub.id, "Maybe")} className="rounded border border-[var(--border)] px-3 py-1.5 text-xs font-medium">Maybe</button>
                <button onClick={() => vote(selectedPub.id, "Exclude")} className="rounded bg-red-600 px-3 py-1.5 text-xs font-semibold text-white">Exclude</button>
              </div>
            </div>
          )}

          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Inter-Rater Reliability (Cohen's κ)</h4>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <input value={revA} onChange={e => setRevA(e.target.value)} className="w-36 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1" />
              <span>vs.</span>
              <input value={revB} onChange={e => setRevB(e.target.value)} className="w-36 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1" />
            </div>
            {kappa ? (
              <p className="mt-2 font-mono text-xs text-[var(--accent)]">
                κ = {kappa.kappa.toFixed(3)} · Observed Po = {(kappa.po * 100).toFixed(1)}% · Paired n = {kappa.paired} ({kappa.interpretation})
              </p>
            ) : (
              <p className="mt-2 text-xs text-[var(--muted)]">Record Include/Exclude votes under two reviewer names to compute exact Cohen's κ.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// MARK: - 2. Reproducible Electronic Lab Notebook (Web Crypto SHA-256 Witness)

export function LabNotebookStudio({
  entries,
  researcherName,
  onSaveEntry,
  onDeleteEntry,
  onToast,
}: {
  entries: LabEntry[];
  researcherName: string;
  onSaveEntry: (entry: LabEntry) => void;
  onDeleteEntry: (id: string) => void;
  onToast: (msg: string) => void;
}) {
  const [selectedID, setSelectedID] = useState<string>(entries[0]?.id ?? "");
  const [verifiedMap, setVerifiedMap] = useState<Record<string, boolean>>({});
  const selected = entries.find(e => e.id === selectedID) ?? entries[0];

  useEffect(() => {
    Promise.all(
      entries.map(async e => {
        if (!e.witnessSHA256) return [e.id, false] as const;
        const h = await canonicalLabEntryHash(e);
        return [e.id, h === e.witnessSHA256] as const;
      })
    ).then(pairs => setVerifiedMap(Object.fromEntries(pairs)));
  }, [entries]);

  const createNew = () => {
    const entry: LabEntry = {
      id: crypto.randomUUID(),
      projectCode: `EXP-${String(entries.length + 1).padStart(3, "0")}`,
      title: `Experiment ${entries.length + 1}`,
      authorName: researcherName,
      hypothesis: "",
      hypothesisStatus: "Proposed",
      protocolSteps: "",
      observations: "",
      parameters: [],
      supportingPubIDs: [],
      contradictingPubIDs: [],
      updatedAt: new Date().toISOString(),
    };
    onSaveEntry(entry);
    setSelectedID(entry.id);
  };

  const seal = async (e: LabEntry) => {
    const hash = await canonicalLabEntryHash(e);
    onSaveEntry({ ...e, witnessSHA256: hash, witnessedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    onToast(`Sealed SHA-256 witness: ${hash.slice(0, 16)}…`);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-5 py-3">
        <div>
          <h2 className="text-sm font-semibold">Electronic Lab Notebook (ELN)</h2>
          <p className="text-xs text-[var(--muted)]">Hypotheses, protocols, parameters &amp; tamper-evident Web Crypto SHA-256 witness seals</p>
        </div>
        <button onClick={createNew} className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white">
          <Plus className="h-3.5 w-3.5" /> New Entry
        </button>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-3">
        <div className="overflow-y-auto border-r border-[var(--border)] p-3 space-y-1.5">
          {entries.length === 0 && <p className="p-3 text-xs text-[var(--muted)]">Click "New Entry" to log an experiment.</p>}
          {entries.map(e => (
            <button
              key={e.id}
              onClick={() => setSelectedID(e.id)}
              className={`w-full rounded-lg border p-2.5 text-left ${
                selected?.id === e.id ? "border-[var(--accent)] bg-[var(--accent)]/10" : "border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-semibold text-[var(--accent)]">{e.projectCode}</span>
                {e.witnessSHA256 ? (
                  verifiedMap[e.id] ? <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> : <ShieldAlert className="h-3.5 w-3.5 text-amber-500" />
                ) : (
                  <span className="text-[10px] text-[var(--muted)]">Draft</span>
                )}
              </div>
              <div className="mt-1 truncate text-xs font-medium">{e.title}</div>
            </button>
          ))}
        </div>

        <div className="overflow-y-auto p-5 md:col-span-2">
          {selected ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] p-3">
                <div className="min-w-0 text-xs">
                  {selected.witnessSHA256 ? (
                    <>
                      <div className={`font-semibold ${verifiedMap[selected.id] ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600"}`}>
                        {verifiedMap[selected.id] ? "Witnessed & Cryptographically Verified" : "Edited Since Last Seal — Re-seal Required"}
                      </div>
                      <div className="truncate font-mono text-[10px] text-[var(--muted)]">SHA-256: {selected.witnessSHA256}</div>
                    </>
                  ) : (
                    <span className="text-[var(--muted)]">Draft entry — seal a SHA-256 content hash when finalized.</span>
                  )}
                </div>
                <div className="flex gap-2">
                  <button onClick={() => seal(selected)} className="rounded bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white">
                    {selected.witnessSHA256 ? "Re-Seal Witness" : "Seal SHA-256 Witness"}
                  </button>
                  <button onClick={() => onDeleteEntry(selected.id)} className="rounded border border-[var(--border)] p-1.5 text-[var(--muted)] hover:text-red-500">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <input value={selected.projectCode} onChange={e => onSaveEntry({ ...selected, projectCode: e.target.value })} className="rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 font-mono text-xs" />
                <input value={selected.title} onChange={e => onSaveEntry({ ...selected, title: e.target.value })} className="col-span-2 rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium" />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-[var(--muted)]">Hypothesis</label>
                <textarea value={selected.hypothesis} onChange={e => onSaveEntry({ ...selected, hypothesis: e.target.value })} rows={2} className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--surface)] p-2 text-xs" />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--muted)]">Protocol &amp; Methods</label>
                <textarea value={selected.protocolSteps} onChange={e => onSaveEntry({ ...selected, protocolSteps: e.target.value })} rows={4} className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--surface)] p-2 text-xs" />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--muted)]">Observations &amp; Results</label>
                <textarea value={selected.observations} onChange={e => onSaveEntry({ ...selected, observations: e.target.value })} rows={4} className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--surface)] p-2 text-xs" />
              </div>
            </div>
          ) : (
            <p className="text-xs text-[var(--muted)]">Select or create an experiment entry.</p>
          )}
        </div>
      </div>
    </div>
  );
}

// MARK: - 3. Biostatistics & SVG Forest Plot Studio

export function BiostatisticsStudio() {
  const [tab, setTab] = useState<"welch" | "meta" | "fdr" | "power">("meta");
  const [gA, setGA] = useState("12.4, 13.1, 11.8, 14.0, 12.9, 13.5, 12.2");
  const [gB, setGB] = useState("10.2, 9.8, 11.1, 10.5, 9.9, 10.8, 10.1");
  const [studies, setStudies] = useState<MetaStudyInput[]>([
    { id: "1", label: "Chen et al. (2022)", effect: 0.42, se: 0.14 },
    { id: "2", label: "Patel et al. (2023)", effect: 0.58, se: 0.18 },
    { id: "3", label: "Lindqvist et al. (2024)", effect: 0.25, se: 0.12 },
    { id: "4", label: "Okonkwo et al. (2025)", effect: 0.61, se: 0.16 },
  ]);
  const [newLabel, setNewLabel] = useState("");
  const [newES, setNewES] = useState("");
  const [newSE, setNewSE] = useState("");
  const [fdrRaw, setFdrRaw] = useState("Endpoint 1, 0.004\nEndpoint 2, 0.018\nEndpoint 3, 0.041\nEndpoint 4, 0.120\nEndpoint 5, 0.430");
  const [dPower, setDPower] = useState(0.5);
  const [alpha, setAlpha] = useState(0.05);
  const [power, setPower] = useState(0.8);

  const welch = welchTTest(parseNumbers(gA), parseNumbers(gB));
  const meta = derSimonianLaird(studies);
  const fdrRows = adjustPValues(
    fdrRaw
      .split(/\r?\n/)
      .map((l, i) => {
        const p = l.split(",").map(s => s.trim());
        const num = Number(p.length >= 2 ? p[1] : p[0]);
        return Number.isFinite(num) ? { label: p.length >= 2 ? p[0]! : `Test ${i + 1}`, p: num } : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
  );
  const nPerGroup = Math.max(2, Math.ceil(2 * ((inverseStandardNormal(1 - alpha / 2) + inverseStandardNormal(power)) / Math.max(0.05, dPower)) ** 2));

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-5 py-3">
        <div>
          <h2 className="text-sm font-semibold">Biostatistics &amp; Meta-Analysis Workbench</h2>
          <p className="text-xs text-[var(--muted)]">100% offline verified numerics for reading checks, peer review &amp; systematic synthesis</p>
        </div>
        <div className="flex rounded-md border border-[var(--border)] bg-[var(--surface-alt)] p-0.5 text-xs">
          {([["meta", "Meta-Analysis & Forest Plot"], ["welch", "Welch t & Effect Size"], ["fdr", "Multiple Testing (FDR)"], ["power", "Power & Sample Size"]] as const).map(([k, lbl]) => (
            <button key={k} onClick={() => setTab(k)} className={`rounded px-2.5 py-1 font-medium ${tab === k ? "bg-[var(--surface)] shadow-xs" : "text-[var(--muted)]"}`}>
              {lbl}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-4">
        {tab === "meta" && meta && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard label="Pooled (DL-RE)" value={`${meta.randomEffect.toFixed(3)} [${meta.ciLow.toFixed(2)}, ${meta.ciHigh.toFixed(2)}]`} accent />
              <StatCard label={`p-value (z=${meta.z.toFixed(2)})`} value={meta.p < 0.0001 ? "< 0.0001" : meta.p.toFixed(4)} />
              <StatCard label="Heterogeneity I²" value={`${meta.i2.toFixed(1)}%`} />
              <StatCard label="τ² / Cochran Q" value={`${meta.tau2.toFixed(4)} / ${meta.q.toFixed(2)}`} />
            </div>

            {/* Inline SVG Forest Plot */}
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="mb-2 text-xs font-semibold text-[var(--muted)]">Forest Plot (DerSimonian-Laird Random Effects, 95% CI)</div>
              <svg viewBox={`0 0 680 ${(meta.studies.length + 2) * 32}`} className="w-full">
                {(() => {
                  const minV = Math.min(0, meta.ciLow, ...meta.studies.map(s => s.effect - 1.96 * s.se)) - 0.15;
                  const maxV = Math.max(0, meta.ciHigh, ...meta.studies.map(s => s.effect + 1.96 * s.se)) + 0.15;
                  const x = (v: number) => 170 + ((v - minV) / Math.max(0.01, maxV - minV)) * 340;
                  const zeroX = x(0);
                  const pooledY = (meta.studies.length + 1) * 30;
                  return (
                    <>
                      <line x1={zeroX} y1={10} x2={zeroX} y2={pooledY + 14} stroke="currentColor" strokeOpacity="0.35" strokeDasharray="4 3" />
                      {meta.studies.map((s, i) => {
                        const y = 26 + i * 30;
                        const lo = s.effect - 1.96 * s.se, hi = s.effect + 1.96 * s.se;
                        const sq = Math.max(6, Math.min(13, Math.sqrt(meta.weightsPct[i] ?? 20) * 1.9));
                        return (
                          <g key={s.id}>
                            <text x={4} y={y + 4} fontSize="11.5" fill="currentColor">{s.label}</text>
                            <line x1={x(lo)} y1={y} x2={x(hi)} y2={y} stroke="currentColor" strokeOpacity="0.7" strokeWidth="1.5" />
                            <rect x={x(s.effect) - sq / 2} y={y - sq / 2} width={sq} height={sq} fill="#0F766E" />
                            <text x={674} y={y + 4} textAnchor="end" fontSize="11" fontFamily="monospace" fill="currentColor" opacity="0.75">
                              {s.effect.toFixed(2)} [{lo.toFixed(2)}, {hi.toFixed(2)}]
                            </text>
                          </g>
                        );
                      })}
                      <text x={4} y={pooledY + 4} fontSize="12" fontWeight="700" fill="currentColor">Pooled (RE)</text>
                      <polygon
                        points={`${x(meta.ciLow)},${pooledY} ${x(meta.randomEffect)},${pooledY - 7} ${x(meta.ciHigh)},${pooledY} ${x(meta.randomEffect)},${pooledY + 7}`}
                        fill="#0F766E"
                      />
                      <text x={674} y={pooledY + 4} textAnchor="end" fontSize="11.5" fontWeight="700" fontFamily="monospace" fill="currentColor">
                        {meta.randomEffect.toFixed(2)} [{meta.ciLow.toFixed(2)}, {meta.ciHigh.toFixed(2)}]
                      </text>
                    </>
                  );
                })()}
              </svg>
            </div>

            <div className="flex flex-wrap gap-2">
              <input value={newLabel} onChange={e => setNewLabel(e.target.value)} placeholder="Study label" className="rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs" />
              <input value={newES} onChange={e => setNewES(e.target.value)} placeholder="Effect size" className="w-28 rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs" />
              <input value={newSE} onChange={e => setNewSE(e.target.value)} placeholder="Std Error" className="w-28 rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs" />
              <button
                onClick={() => {
                  const es = Number(newES), se = Number(newSE);
                  if (Number.isFinite(es) && se > 0) {
                    setStudies([...studies, { id: crypto.randomUUID(), label: newLabel || `Study ${studies.length + 1}`, effect: es, se }]);
                    setNewLabel(""); setNewES(""); setNewSE("");
                  }
                }}
                className="rounded bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white"
              >
                Add Study
              </button>
            </div>
          </>
        )}

        {tab === "welch" && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label className="text-xs font-semibold">Group A</label>
                <textarea value={gA} onChange={e => setGA(e.target.value)} rows={3} className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--surface)] p-2 font-mono text-xs" />
              </div>
              <div>
                <label className="text-xs font-semibold">Group B</label>
                <textarea value={gB} onChange={e => setGB(e.target.value)} rows={3} className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--surface)] p-2 font-mono text-xs" />
              </div>
            </div>
            {welch && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <StatCard label="Welch t" value={welch.t.toFixed(4)} />
                <StatCard label="df" value={welch.df.toFixed(2)} />
                <StatCard label="Two-tailed p" value={welch.p < 0.0001 ? "< 0.0001" : welch.p.toFixed(4)} accent />
                <StatCard label="Cohen's d" value={welch.cohensD.toFixed(3)} />
                <StatCard label="Hedges' g" value={welch.hedgesG.toFixed(3)} />
              </div>
            )}
          </div>
        )}

        {tab === "fdr" && (
          <div className="space-y-3">
            <textarea value={fdrRaw} onChange={e => setFdrRaw(e.target.value)} rows={4} className="w-full rounded border border-[var(--border)] bg-[var(--surface)] p-2 font-mono text-xs" />
            <table className="w-full border-collapse rounded-lg border border-[var(--border)] bg-[var(--surface)] text-left font-mono text-xs">
              <thead className="bg-[var(--surface-alt)] text-[11px]">
                <tr><th className="p-2">Hypothesis</th><th className="p-2">Raw p</th><th className="p-2">Bonferroni</th><th className="p-2">Holm</th><th className="p-2">BH FDR (q)</th></tr>
              </thead>
              <tbody>
                {fdrRows.map(r => (
                  <tr key={r.idx} className="border-t border-[var(--border)]">
                    <td className="p-2 font-sans">{r.label}</td>
                    <td className="p-2">{r.rawP.toFixed(4)}</td>
                    <td className="p-2">{r.bonferroni.toFixed(4)}</td>
                    <td className="p-2">{r.holm.toFixed(4)}</td>
                    <td className={`p-2 font-semibold ${r.bhFDR < 0.05 ? "text-emerald-600 dark:text-emerald-400" : ""}`}>{r.bhFDR.toFixed(4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "power" && (
          <div className="space-y-4">
            <div className="grid max-w-lg grid-cols-3 gap-3 text-xs">
              <label>Cohen's d<input type="number" step="0.05" value={dPower} onChange={e => setDPower(Number(e.target.value))} className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-1" /></label>
              <label>Two-sided α<input type="number" step="0.01" value={alpha} onChange={e => setAlpha(Number(e.target.value))} className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-1" /></label>
              <label>Power (1−β)<input type="number" step="0.05" value={power} onChange={e => setPower(Number(e.target.value))} className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-1" /></label>
            </div>
            <div className="grid max-w-lg grid-cols-2 gap-3">
              <StatCard label="Required n / Group" value={String(nPerGroup)} accent />
              <StatCard label="Total 2-Arm Sample Size" value={String(nPerGroup * 2)} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// MARK: - 4. Peer Review & Rebuttal Studio

export function RebuttalStudio({
  projects,
  publications,
  researcherName,
  onSaveProject,
  onToast,
}: {
  projects: RebuttalProject[];
  publications: Publication[];
  researcherName: string;
  onSaveProject: (p: RebuttalProject) => void;
  onToast: (msg: string) => void;
}) {
  const [selectedID, setSelectedID] = useState(projects[0]?.id ?? "");
  const selected = projects.find(p => p.id === selectedID) ?? projects[0];

  const createProject = () => {
    const p: RebuttalProject = {
      id: crypto.randomUUID(),
      manuscriptTitle: "Untitled Manuscript Revision",
      targetJournal: "Nature Methods",
      roundLabel: "Revision 1",
      coverLetterOpening: "We thank the Editor and Reviewers for their constructive feedback. Below we provide a point-by-point response.",
      comments: [
        {
          id: crypto.randomUUID(),
          reviewerLabel: "Reviewer 1",
          commentCode: "R1.1",
          severity: "Major",
          status: "Open",
          assignee: researcherName,
          reviewerComment: "Please report statistical power and sensitivity analyses for the primary endpoint.",
          authorResponse: "",
          manuscriptChange: "",
          evidenceCitekeys: [],
        },
      ],
      updatedAt: new Date().toISOString(),
    };
    onSaveProject(p);
    setSelectedID(p.id);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-5 py-3">
        <div>
          <h2 className="text-sm font-semibold">Peer Review &amp; Reviewer Rebuttal Studio</h2>
          <p className="text-xs text-[var(--muted)]">Point-by-point referee tracking, linked library citekeys &amp; clean LaTeX/Markdown export</p>
        </div>
        <div className="flex gap-2">
          <button onClick={createProject} className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-3 py-1.5 text-xs font-medium">
            <Plus className="h-3.5 w-3.5" /> New Revision
          </button>
          {selected && (
            <button
              onClick={() => {
                navigator.clipboard?.writeText(exportRebuttalLaTeX(selected)).catch(() => {});
                onToast("Copied LaTeX rebuttal to clipboard.");
              }}
              className="inline-flex items-center gap-1 rounded bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white"
            >
              <Copy className="h-3.5 w-3.5" /> Copy LaTeX Rebuttal
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-4">
        {!selected ? (
          <p className="text-xs text-[var(--muted)]">Click "New Revision" to create a structured point-by-point response to reviewers.</p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input value={selected.manuscriptTitle} onChange={e => onSaveProject({ ...selected, manuscriptTitle: e.target.value })} className="sm:col-span-2 rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold" />
              <input value={selected.targetJournal} onChange={e => onSaveProject({ ...selected, targetJournal: e.target.value })} className="rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs" />
            </div>

            {selected.comments.map((c, idx) => (
              <div key={c.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded bg-[var(--surface-alt)] px-2 py-0.5 font-mono font-semibold">{c.commentCode}</span>
                  <span className="font-medium">{c.reviewerLabel}</span>
                  <select
                    value={c.status}
                    onChange={e => {
                      const next = [...selected.comments];
                      next[idx] = { ...c, status: e.target.value as typeof c.status };
                      onSaveProject({ ...selected, comments: next });
                    }}
                    className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-xs"
                  >
                    {["Open", "Drafting", "Experiment Running", "Resolved"].map(s => <option key={s}>{s}</option>)}
                  </select>
                  <select
                    value=""
                    onChange={e => {
                      if (!e.target.value || c.evidenceCitekeys.includes(e.target.value)) return;
                      const next = [...selected.comments];
                      next[idx] = { ...c, evidenceCitekeys: [...c.evidenceCitekeys, e.target.value] };
                      onSaveProject({ ...selected, comments: next });
                    }}
                    className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-xs"
                  >
                    <option value="">+ Cite Paper from Library…</option>
                    {publications.map(p => <option key={p.id} value={p.citekey}>{p.citekey} — {p.title.slice(0, 32)}</option>)}
                  </select>
                </div>
                <textarea
                  value={c.reviewerComment}
                  onChange={e => {
                    const next = [...selected.comments];
                    next[idx] = { ...c, reviewerComment: e.target.value };
                    onSaveProject({ ...selected, comments: next });
                  }}
                  rows={2}
                  placeholder="Reviewer comment…"
                  className="w-full rounded border border-[var(--border)] bg-[var(--bg)] p-2 text-xs italic"
                />
                <textarea
                  value={c.authorResponse}
                  onChange={e => {
                    const next = [...selected.comments];
                    next[idx] = { ...c, authorResponse: e.target.value };
                    onSaveProject({ ...selected, comments: next });
                  }}
                  rows={3}
                  placeholder="Author response…"
                  className="w-full rounded border border-[var(--border)] bg-[var(--bg)] p-2 text-xs"
                />
                {c.evidenceCitekeys.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 font-mono text-[11px] text-[var(--accent)]">
                    {c.evidenceCitekeys.map(k => <span key={k} className="rounded bg-[var(--accent)]/10 px-2 py-0.5">\cite{"{"}{k}{"}"}</span>)}
                  </div>
                )}
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

function StatCard({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
      <div className="text-[10px] text-[var(--muted)]">{label}</div>
      <div className={`font-mono text-sm font-semibold ${accent ? "text-[var(--accent)]" : ""}`}>{value}</div>
    </div>
  );
}
