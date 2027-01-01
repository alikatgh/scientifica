// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import { useEffect, useState } from "react";
import { ShieldCheck, ShieldAlert, Plus, Download, Copy, Trash2, Check, X } from "lucide-react";
import { EXCLUSION_REASONS } from "../engines/scientificData";
import {
  adjustPValues,
  canonicalLabEntryHash,
  cohensKappa,
  computeROCAUC,
  contingency2x2Exact,
  correlationAndRegression,
  derSimonianLaird,
  eggerBiasTest,
  exportBlandAltmanSVG,
  exportForestPlotSVG,
  exportFunnelPlotSVG,
  exportKaplanMeierSVG,
  exportPrismaSVG,
  exportRebuttalLaTeX,
  exportRegressionSVG,
  exportRocSVG,
  inverseStandardNormal,
  kaplanMeierLogRank,
  mannWhitneyU,
  oneWayANOVATukey,
  pairedTWilcoxonBlandAltman,
  parseNumbers,
  welchTTest,
  type MetaStudyInput,
  type SurvivalObs,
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
  const [queueFilter, setQueueFilter] = useState<"all" | "undecided" | "conflicts">("all");

  const getRec = (pubID: string): ScreeningRecord =>
    records.find(r => r.publicationID === pubID) ?? {
      publicationID: pubID,
      stage: "Title & Abstract",
      finalDecision: "Undecided",
      votes: [],
      updatedAt: new Date().toISOString(),
    };

  const isConflict = (rec: ScreeningRecord) => {
    const decs = new Set(rec.votes.map(v => v.decision).filter(d => d === "Include" || d === "Exclude"));
    return decs.size > 1;
  };
  const conflictCount = publications.filter(p => isConflict(getRec(p.id))).length;
  const visiblePubs = publications.filter(p => {
    const rec = getRec(p.id);
    if (queueFilter === "undecided") return rec.finalDecision === "Undecided";
    if (queueFilter === "conflicts") return isConflict(rec);
    return true;
  });

  const selectedPub = visiblePubs.find(p => p.id === selectedID) ?? visiblePubs[0] ?? publications[0];
  const selectedRec = selectedPub ? getRec(selectedPub.id) : null;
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
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg)]">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 sm:px-5 sm:py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="font-serif text-[15px] font-semibold text-[var(--ink)]">PRISMA 2020 Systematic Review</h2>
          <div className="flex items-center gap-1 font-mono text-[11px] tabular-nums">
            <span className="rounded-[3px] border border-[var(--border)] bg-[var(--surface-alt)] px-2 py-0.5 text-[var(--muted)]">
              Identified <strong className="text-[var(--ink)]">{publications.length}</strong>
            </span>
            <span className="rounded-[3px] bg-[var(--ok-subtle)] px-2 py-0.5 text-[var(--ok)]">
              Included <strong>{includedCount}</strong>
            </span>
            <span className="rounded-[3px] bg-[var(--danger-subtle)] px-2 py-0.5 text-[var(--danger)]">
              Excluded <strong>{excludedCount}</strong>
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              const csvRows = [
                ["citekey", "title", "year", "stage", "finalDecision", "exclusionReason", "votes"].join(","),
                ...publications.map(p => {
                  const rec = getRec(p.id);
                  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
                  return [
                    esc(p.citekey),
                    esc(p.title),
                    p.year ?? "",
                    esc(rec.stage),
                    esc(rec.finalDecision),
                    esc(rec.finalExclusionReason ?? ""),
                    rec.votes.length,
                  ].join(",");
                }),
              ].join("\n");
              downloadTextFile("prisma-2020-screening.csv", csvRows, "text/csv;charset=utf-8");
              onToast("Exported PRISMA 2020 screening log (.csv).");
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--accent)]"
          >
            <Download className="h-3.5 w-3.5 text-[var(--muted)]" />
            <span>CSV</span>
          </button>
          <button
            onClick={() => {
              downloadTextFile(
                "prisma-2020-flow.svg",
                exportPrismaSVG({ identified: publications.length, screened: publications.length, excluded: excludedCount, included: includedCount }),
                "image/svg+xml"
              );
              onToast("Downloaded PRISMA 2020 SVG diagram.");
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export PRISMA SVG</span>
          </button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-3">
        <div className="overflow-y-auto border-b border-[var(--border)] bg-[var(--panel-bg)] p-2.5 md:border-b-0 md:border-r">
          <div className="mb-2 flex items-center gap-1 font-mono text-[10.5px]">
            {(
              [
                ["all", `All (${publications.length})`],
                ["undecided", "Undecided"],
                ["conflicts", `Conflicts (${conflictCount})`],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setQueueFilter(k)}
                className={`rounded px-2 py-1 transition-colors ${
                  queueFilter === k
                    ? "bg-[var(--accent-subtle)] font-semibold text-[var(--accent)]"
                    : "text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <div className="space-y-1">
            {visiblePubs.map(p => {
              const rec = getRec(p.id);
              const active = selectedPub?.id === p.id;
              return (
                <button
                  key={p.id}
                  onClick={() => setSelectedID(p.id)}
                  className={`w-full rounded-md border p-2.5 text-left transition-colors ${
                    active
                      ? "border-[var(--accent)]/40 bg-[var(--accent-subtle)] shadow-[inset_2px_0_0_var(--accent)]"
                      : "border-transparent hover:bg-[var(--surface-alt)]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="line-clamp-1 text-xs font-medium text-[var(--ink)]">{p.title}</span>
                    <DecisionPill decision={rec.finalDecision} />
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
                    <span className="truncate">{p.authors}</span>
                    <span className="shrink-0 font-mono tabular-nums">
                      {rec.votes.length} {rec.votes.length === 1 ? "vote" : "votes"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="min-h-0 overflow-y-auto p-5 md:col-span-2">
          <div className="mx-auto max-w-3xl space-y-4">
            {selectedPub && (
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-[var(--accent)]">{selectedPub.citekey}</span>
                    {selectedRec && <DecisionPill decision={selectedRec.finalDecision} />}
                  </div>
                  <h3 className="mt-1 text-[15px] font-semibold leading-snug text-[var(--ink)]">{selectedPub.title}</h3>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    {selectedPub.authors} ({selectedPub.year ?? "n.d."})
                  </p>
                </div>

                <p className="max-w-prose text-xs leading-relaxed text-[var(--muted)]">
                  {selectedPub.abstractText || "No abstract available for this record."}
                </p>

                <div className="grid grid-cols-1 gap-2.5 border-t border-[var(--border)] pt-4 sm:grid-cols-2">
                  <div>
                    <label className="text-[11px] font-medium text-[var(--muted)]">Exclusion criterion</label>
                    <select
                      value={reason}
                      onChange={e => setReason(e.target.value)}
                      className="mt-1 h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    >
                      {EXCLUSION_REASONS.map(r => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-[var(--muted)]">PICO note / rationale</label>
                    <input
                      value={rationale}
                      onChange={e => setRationale(e.target.value)}
                      placeholder="Optional screening justification…"
                      className="mt-1 h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => vote(selectedPub.id, "Include")}
                    className="h-9 rounded-md bg-[var(--ok)] px-4 text-xs font-medium text-white transition-opacity hover:opacity-90"
                  >
                    Include
                  </button>
                  <button
                    onClick={() => vote(selectedPub.id, "Maybe")}
                    className="h-9 rounded-md border border-[var(--border)] bg-[var(--bg)] px-4 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)]"
                  >
                    Maybe
                  </button>
                  <button
                    onClick={() => vote(selectedPub.id, "Exclude")}
                    className="h-9 rounded-md bg-[var(--danger)] px-4 text-xs font-medium text-white transition-opacity hover:opacity-90"
                  >
                    Exclude
                  </button>
                </div>

                {selectedRec && selectedRec.votes.length > 0 && (
                  <div className="border-t border-[var(--border)] pt-3">
                    <div className="mb-1.5 text-[11px] font-medium text-[var(--muted)]">Recorded votes</div>
                    <div className="space-y-1">
                      {selectedRec.votes.map(v => (
                        <div key={v.id} className="flex items-center justify-between rounded-md bg-[var(--bg)] px-2.5 py-1.5 text-xs">
                          <span className="font-medium text-[var(--ink)]">{v.reviewerName}</span>
                          <div className="flex items-center gap-2">
                            {v.exclusionReason && <span className="text-[11px] text-[var(--muted)]">{v.exclusionReason}</span>}
                            <DecisionPill decision={v.decision} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Dual-Reviewer Cohen's Kappa Readout */}
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-[13px] font-semibold text-[var(--ink)]">Inter-Rater Reliability (Cohen's κ)</h4>
                {kappa && (
                  <span className="rounded-md bg-[var(--accent-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                    {kappa.interpretation}
                  </span>
                )}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                <input
                  value={revA}
                  onChange={e => setRevA(e.target.value)}
                  aria-label="Reviewer A"
                  className="h-8 w-40 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
                <span className="text-[var(--muted)]">vs.</span>
                <input
                  value={revB}
                  onChange={e => setRevB(e.target.value)}
                  aria-label="Reviewer B"
                  className="h-8 w-40 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              {kappa ? (
                <div className="mt-4 grid grid-cols-3 gap-2.5">
                  <StatCard label="Cohen's κ" value={kappa.kappa.toFixed(3)} accent />
                  <StatCard label="Observed Po" value={`${(kappa.po * 100).toFixed(1)}%`} />
                  <StatCard label="Paired studies (n)" value={String(kappa.paired)} />
                </div>
              ) : (
                <p className="mt-3 text-xs text-[var(--muted)]">
                  Record Include or Exclude decisions under two reviewer names to compute exact Cohen's κ.
                </p>
              )}
            </div>

            {/* Live PRISMA 2020 Flow Diagram Preview */}
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h4 className="text-[13px] font-semibold text-[var(--ink)]">Live PRISMA 2020 Flow Diagram</h4>
                <span className="font-mono text-[10.5px] text-[var(--muted)]">Updates as votes are recorded</span>
              </div>
              <svg viewBox="0 0 600 230" className="w-full max-w-[560px]" role="img" aria-label="PRISMA 2020 flow diagram preview">
                <rect x="20" y="14" width="260" height="44" rx="5" fill="var(--bg)" stroke="var(--accent)" strokeWidth="1.4" />
                <text x="150" y="33" textAnchor="middle" fontSize="11.5" fontWeight="600" fill="var(--ink)">Records Identified</text>
                <text x="150" y="49" textAnchor="middle" fontSize="10.5" fontFamily="JetBrains Mono, monospace" fill="var(--muted)">n = {publications.length}</text>
                <line x1="150" y1="58" x2="150" y2="86" stroke="var(--muted)" strokeWidth="1.4" />
                <rect x="20" y="86" width="260" height="44" rx="5" fill="var(--bg)" stroke="var(--border-strong)" strokeWidth="1.4" />
                <text x="150" y="105" textAnchor="middle" fontSize="11.5" fontWeight="600" fill="var(--ink)">Records Screened</text>
                <text x="150" y="121" textAnchor="middle" fontSize="10.5" fontFamily="JetBrains Mono, monospace" fill="var(--muted)">n = {publications.length} ({conflictCount} conflicts)</text>
                <line x1="280" y1="108" x2="340" y2="108" stroke="var(--danger)" strokeWidth="1.4" />
                <rect x="340" y="86" width="235" height="44" rx="5" fill="var(--bg)" stroke="var(--danger)" strokeWidth="1.4" />
                <text x="457" y="105" textAnchor="middle" fontSize="11.5" fontWeight="600" fill="var(--danger)">Records Excluded</text>
                <text x="457" y="121" textAnchor="middle" fontSize="10.5" fontFamily="JetBrains Mono, monospace" fill="var(--muted)">n = {excludedCount}</text>
                <line x1="150" y1="130" x2="150" y2="162" stroke="var(--ok)" strokeWidth="1.4" />
                <rect x="20" y="162" width="260" height="46" rx="5" fill="var(--ok-subtle)" stroke="var(--ok)" strokeWidth="1.6" />
                <text x="150" y="182" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="var(--ok)">Studies Included in Review</text>
                <text x="150" y="198" textAnchor="middle" fontSize="10.5" fontFamily="JetBrains Mono, monospace" fill="var(--ink)">n = {includedCount}</text>
              </svg>
            </div>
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

  const isSelectedVerified = selected ? Boolean(selected.witnessSHA256 && verifiedMap[selected.id]) : false;
  const isSelectedModified = selected ? Boolean(selected.witnessSHA256 && !verifiedMap[selected.id]) : false;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 sm:px-5 sm:py-3">
        <div>
          <h2 className="font-serif text-[15px] font-semibold text-[var(--ink)]">Electronic Lab Notebook</h2>
          <p className="text-xs text-[var(--muted)]">
            Tamper-evident protocol ledger with local Web Crypto SHA-256 witness seals
          </p>
        </div>
        <button
          onClick={createNew}
          className="inline-flex h-8 items-center gap-1.5 rounded-[3px] bg-[var(--accent)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New Entry</span>
        </button>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-3">
        <div className="overflow-y-auto border-b border-[var(--border)] bg-[var(--panel-bg)] p-2.5 md:border-b-0 md:border-r">
          {entries.length === 0 ? (
            <div className="p-4 text-xs text-[var(--muted)]">No experiments logged yet.</div>
          ) : (
            <div className="space-y-1">
              {entries.map(e => {
                const active = selected?.id === e.id;
                const verified = Boolean(e.witnessSHA256 && verifiedMap[e.id]);
                return (
                  <button
                    key={e.id}
                    onClick={() => setSelectedID(e.id)}
                    className={`w-full rounded-md border p-2.5 text-left transition-colors ${
                      active
                        ? "border-[var(--accent)]/40 bg-[var(--accent-subtle)] shadow-[inset_2px_0_0_var(--accent)]"
                        : "border-transparent hover:bg-[var(--surface-alt)]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-[var(--accent)]">{e.projectCode}</span>
                      {e.witnessSHA256 ? (
                        verified ? (
                          <span className="inline-flex items-center gap-1 rounded bg-[var(--ok-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--ok)]">
                            <ShieldCheck className="h-3 w-3" /> VERIFIED
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded bg-[var(--warn-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--warn)]">
                            <ShieldAlert className="h-3 w-3" /> MODIFIED
                          </span>
                        )
                      ) : (
                        <span className="rounded bg-[var(--surface-alt)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
                          DRAFT
                        </span>
                      )}
                    </div>
                    <div className="mt-1 truncate text-xs font-medium text-[var(--ink)]">{e.title}</div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="min-h-0 overflow-y-auto p-5 md:col-span-2">
          {selected ? (
            <div className="mx-auto max-w-3xl space-y-4">
              {/* Cryptographic Witness Seal Panel */}
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {isSelectedVerified ? (
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-[var(--ok-subtle)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--ok)]">
                          <ShieldCheck className="h-3.5 w-3.5" /> VERIFIED
                        </span>
                      ) : isSelectedModified ? (
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-[var(--warn-subtle)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--warn)]">
                          <ShieldAlert className="h-3.5 w-3.5" /> MODIFIED
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-md bg-[var(--surface-alt)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--muted)]">
                          UNSEALED DRAFT
                        </span>
                      )}
                      {selected.witnessedAt && (
                        <span className="font-mono text-[11px] tabular-nums text-[var(--muted)]">
                          Sealed {new Date(selected.witnessedAt).toLocaleString()}
                        </span>
                      )}
                    </div>
                    {selected.witnessSHA256 ? (
                      <div className="flex items-center gap-2">
                        <code className="truncate rounded bg-[var(--bg)] px-2 py-1 font-mono text-[11px] text-[var(--ink)]">
                          sha256:{selected.witnessSHA256}
                        </code>
                        <button
                          onClick={() => {
                            navigator.clipboard?.writeText(selected.witnessSHA256 ?? "").catch(() => {});
                            onToast("Copied SHA-256 witness digest.");
                          }}
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--border)] text-[var(--muted)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
                          title="Copy SHA-256 digest"
                          aria-label="Copy SHA-256 digest"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--muted)]">
                        Seal this entry with a canonical SHA-256 hash once your protocol and observations are recorded.
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      onClick={async () => {
                        try {
                          const { renderLabEntryPdf } = await import("./pdf/pdfExporter");
                          const bytes = await renderLabEntryPdf(selected);
                          const copy = new Uint8Array(bytes.byteLength);
                          copy.set(bytes);
                          const url = URL.createObjectURL(new Blob([copy.buffer], { type: "application/pdf" }));
                          const a = document.createElement("a");
                          a.href = url;
                          a.download = `${selected.projectCode.toLowerCase().replace(/[^a-z0-9_-]/g, "-") || "eln"}-witnessed.pdf`;
                          document.body.appendChild(a);
                          a.click();
                          a.remove();
                          setTimeout(() => URL.revokeObjectURL(url), 1000);
                          onToast(`Exported camera-ready ELN PDF (${selected.projectCode}).`);
                        } catch (err) {
                          onToast(err instanceof Error ? err.message : "ELN PDF export failed.");
                        }
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)]"
                    >
                      <Download className="h-3.5 w-3.5 text-[var(--muted)]" />
                      <span>Export PDF</span>
                    </button>
                    <button
                      onClick={() => seal(selected)}
                      className="h-8 rounded-md bg-[var(--accent)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
                    >
                      {selected.witnessSHA256 ? "Re-Seal Witness" : "Seal SHA-256"}
                    </button>
                    <button
                      onClick={() => onDeleteEntry(selected.id)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border)] text-[var(--muted)] transition-colors hover:bg-[var(--danger-subtle)] hover:text-[var(--danger)]"
                      aria-label="Delete entry"
                      title="Delete entry"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Structured Entry Form */}
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div>
                    <label className="text-[11px] font-medium text-[var(--muted)]">Experiment code</label>
                    <input
                      value={selected.projectCode}
                      onChange={e => onSaveEntry({ ...selected, projectCode: e.target.value })}
                      className="mt-1 h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-[11px] font-medium text-[var(--muted)]">Title</label>
                    <input
                      value={selected.title}
                      onChange={e => onSaveEntry({ ...selected, title: e.target.value })}
                      className="mt-1 h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs font-medium text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-[var(--muted)]">Hypothesis status</label>
                    <select
                      value={selected.hypothesisStatus}
                      onChange={e =>
                        onSaveEntry({
                          ...selected,
                          hypothesisStatus: e.target.value as LabEntry["hypothesisStatus"],
                        })
                      }
                      className="mt-1 h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    >
                      {(["Proposed", "Under Investigation", "Supported", "Refuted", "Inconclusive"] as const).map(s => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-medium text-[var(--ink)]">Hypothesis</label>
                  <textarea
                    value={selected.hypothesis}
                    onChange={e => onSaveEntry({ ...selected, hypothesis: e.target.value })}
                    rows={2}
                    placeholder="State the falsifiable hypothesis and primary endpoint…"
                    className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 text-xs leading-relaxed text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-[var(--ink)]">Protocol &amp; Methods</label>
                  <textarea
                    value={selected.protocolSteps}
                    onChange={e => onSaveEntry({ ...selected, protocolSteps: e.target.value })}
                    rows={4}
                    placeholder="Reagents, controls, instrument settings, step-by-step protocol…"
                    className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 text-xs leading-relaxed text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-[var(--ink)]">Observations &amp; Results</label>
                  <textarea
                    value={selected.observations}
                    onChange={e => onSaveEntry({ ...selected, observations: e.target.value })}
                    rows={4}
                    placeholder="Quantitative measurements, anomalies, deviations, raw outputs…"
                    className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 text-xs leading-relaxed text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="flex h-full min-h-[260px] flex-col items-center justify-center text-center">
              <p className="text-sm font-semibold text-[var(--ink)]">No lab notebook entries yet</p>
              <p className="mt-1 max-w-sm text-xs text-[var(--muted)]">
                Create an experiment entry to record protocols and generate a tamper-evident SHA-256 witness hash.
              </p>
              <button
                onClick={createNew}
                className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-md bg-[var(--accent)] px-4 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create First Entry</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// MARK: - 3. Biostatistics & SVG Forest Plot Studio

export function BiostatisticsStudio() {
  const [tab, setTab] = useState<"welch" | "paired" | "contingency" | "meta" | "regress" | "anova" | "fdr" | "roc" | "km" | "power">("meta");
  const [gA, setGA] = useState("12.4, 13.1, 11.8, 14.0, 12.9, 13.5, 12.2");
  const [gB, setGB] = useState("10.2, 9.8, 11.1, 10.5, 9.9, 10.8, 10.1");
  const [pairedPre, setPairedPre] = useState("100, 110, 120, 130, 140, 150, 160, 170");
  const [pairedPost, setPairedPost] = useState("104, 115, 126, 134, 146, 155, 166, 174");
  const [cellA, setCellA] = useState(18);
  const [cellB, setCellB] = useState(7);
  const [cellC, setCellC] = useState(6);
  const [cellD, setCellD] = useState(19);
  const [studies, setStudies] = useState<MetaStudyInput[]>([
    { id: "1", label: "Chen et al. (2022)", effect: 0.42, se: 0.14 },
    { id: "2", label: "Patel et al. (2023)", effect: 0.58, se: 0.18 },
    { id: "3", label: "Lindqvist et al. (2024)", effect: 0.25, se: 0.12 },
    { id: "4", label: "Okonkwo et al. (2025)", effect: 0.61, se: 0.16 },
  ]);
  const [newLabel, setNewLabel] = useState("");
  const [newES, setNewES] = useState("");
  const [newSE, setNewSE] = useState("");
  const [regRaw, setRegRaw] = useState("1.0, 2.2\n2.0, 3.9\n3.0, 6.1\n4.0, 8.2\n5.0, 9.8\n6.0, 12.3\n7.0, 14.1");
  const [anovaRaw, setAnovaRaw] = useState(
    "Control: 10.1, 9.8, 10.4, 10.0, 9.9\nLow Dose: 12.3, 12.7, 11.9, 12.4, 12.1\nHigh Dose: 16.0, 15.6, 16.5, 16.2, 15.9"
  );
  const [fdrRaw, setFdrRaw] = useState("Endpoint 1, 0.004\nEndpoint 2, 0.018\nEndpoint 3, 0.041\nEndpoint 4, 0.120\nEndpoint 5, 0.430");
  const [rocRaw, setRocRaw] = useState("0.96, 1\n0.91, 1\n0.84, 1\n0.77, 1\n0.68, 0\n0.62, 1\n0.51, 0\n0.44, 0\n0.33, 0\n0.19, 0");
  const [kmArmA, setKmArmA] = useState("2, 1\n3, 1\n5, 1\n6, 0\n7, 1\n9, 1\n11, 0");
  const [kmArmB, setKmArmB] = useState("10, 1\n14, 0\n17, 1\n20, 0\n23, 1\n26, 0\n30, 0");
  const [dPower, setDPower] = useState(0.5);
  const [alpha, setAlpha] = useState(0.05);
  const [power, setPower] = useState(0.8);

  const valsA = parseNumbers(gA);
  const valsB = parseNumbers(gB);
  const welch = welchTTest(valsA, valsB);
  const mannWhitney = mannWhitneyU(valsA, valsB);
  const preVals = parseNumbers(pairedPre);
  const postVals = parseNumbers(pairedPost);
  const pairedPairs = Array.from({ length: Math.min(preVals.length, postVals.length) }, (_, i) => ({
    pre: preVals[i]!,
    post: postVals[i]!,
  }));
  const pairedRes = pairedTWilcoxonBlandAltman(preVals, postVals);
  const c2x2 = contingency2x2Exact(cellA, cellB, cellC, cellD);
  const meta = derSimonianLaird(studies);
  const egger = eggerBiasTest(studies);
  const regPoints = regRaw
    .split(/\r?\n/)
    .map(l => {
      const parts = l.split(/[,;\s]+/).map(s => s.trim()).filter(Boolean);
      if (parts.length < 2) return null;
      const x = Number(parts[0]), y = Number(parts[1]);
      return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
    })
    .filter((p): p is { x: number; y: number } => Boolean(p));
  const regression = correlationAndRegression(regPoints.map(p => p.x), regPoints.map(p => p.y));
  const anovaGroups = anovaRaw
    .split(/\r?\n/)
    .map((line, i) => {
      const colon = line.indexOf(":");
      if (colon >= 0) {
        const label = line.slice(0, colon).trim() || `Group ${i + 1}`;
        return { label, values: parseNumbers(line.slice(colon + 1)) };
      }
      return { label: `Group ${i + 1}`, values: parseNumbers(line) };
    })
    .filter(g => g.values.length >= 2);
  const anova = oneWayANOVATukey(anovaGroups);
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
  const roc = computeROCAUC(
    rocRaw
      .split(/\r?\n/)
      .map(l => {
        const parts = l.split(/[,;\s]+/).map(s => s.trim()).filter(Boolean);
        if (parts.length < 2) return null;
        const score = Number(parts[0]);
        const positive = ["1", "true", "pos", "+"].includes(parts[1]!.toLowerCase());
        return Number.isFinite(score) ? { score, positive } : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
  );
  const parseKmArm = (raw: string, group: 0 | 1): SurvivalObs[] =>
    raw
      .split(/\r?\n/)
      .map(l => {
        const parts = l.split(/[,;\s]+/).map(s => s.trim()).filter(Boolean);
        if (parts.length < 2) return null;
        const time = Number(parts[0]);
        const event = ["1", "true", "event", "e"].includes(parts[1]!.toLowerCase());
        return Number.isFinite(time) && time >= 0 ? { time, event, group } : null;
      })
      .filter((x): x is SurvivalObs => Boolean(x));
  const km = kaplanMeierLogRank([...parseKmArm(kmArmA, 0), ...parseKmArm(kmArmB, 1)]);
  const safeAlpha = Number.isFinite(alpha) ? Math.min(0.9999, Math.max(1e-6, alpha)) : 0.05;
  const safePower = Number.isFinite(power) ? Math.min(0.9999, Math.max(0.05, power)) : 0.8;
  const safeD = Number.isFinite(dPower) ? Math.max(0.05, Math.abs(dPower)) : 0.5;
  const nPerGroup = Math.max(
    2,
    Math.ceil(2 * ((inverseStandardNormal(1 - safeAlpha / 2) + inverseStandardNormal(safePower)) / safeD) ** 2)
  );

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg)]">
      <div className="flex flex-col gap-2.5 border-b border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 sm:px-5 sm:py-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="shrink-0">
          <h2 className="font-serif text-[15px] font-semibold text-[var(--ink)]">Biostatistics &amp; Meta-Analysis</h2>
          <p className="text-xs text-[var(--muted)]">Offline statistical checks, random-effects synthesis, and power analysis</p>
        </div>
        <div
          role="tablist"
          aria-label="Biostatistics calculators"
          className="no-scrollbar flex max-w-full items-center gap-0.5 overflow-x-auto rounded-[3px] border border-[var(--border)] bg-[var(--surface-alt)] p-0.5 text-[11.5px]"
        >
          {(
            [
              ["meta", "Meta-Analysis"],
              ["welch", "Two-Sample"],
              ["paired", "Paired / B–A"],
              ["contingency", "2×2 Fisher"],
              ["regress", "Regression"],
              ["anova", "ANOVA"],
              ["fdr", "Multiple Testing"],
              ["roc", "ROC-AUC"],
              ["km", "Survival (KM)"],
              ["power", "Power & n"],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={`h-7 shrink-0 whitespace-nowrap rounded-[2px] px-2.5 font-medium transition-colors ${
                tab === k
                  ? "bg-[var(--surface)] text-[var(--ink)] ring-1 ring-[var(--border-strong)]/45"
                  : "text-[var(--muted)] hover:text-[var(--ink)]"
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
        <div className="mx-auto max-w-5xl space-y-4">
          {tab === "meta" && meta && (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatCard
                  label="Pooled DL-RE (95% CI)"
                  value={`${meta.randomEffect.toFixed(3)} [${meta.ciLow.toFixed(2)}, ${meta.ciHigh.toFixed(2)}]`}
                  accent
                />
                <StatCard
                  label={`Two-tailed p (z = ${meta.z.toFixed(2)})`}
                  value={meta.p < 0.0001 ? "< 0.0001" : meta.p.toFixed(4)}
                />
                <StatCard label="Heterogeneity I²" value={`${meta.i2.toFixed(1)}%`} />
                <StatCard label="τ² / Cochran Q" value={`${meta.tau2.toFixed(4)} / ${meta.q.toFixed(2)}`} />
              </div>

              {/* Publication-Grade Inline SVG Forest Plot */}
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[13px] font-semibold text-[var(--ink)]">Forest Plot</h3>
                    <p className="text-[11.5px] text-[var(--muted)]">DerSimonian–Laird random-effects model with 95% confidence intervals</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] tabular-nums text-[var(--muted)]">
                      k = {meta.studies.length} studies
                    </span>
                    <button
                      type="button"
                      onClick={() => downloadTextFile("forest-plot.svg", exportForestPlotSVG(meta), "image/svg+xml")}
                      className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10.5px] text-[var(--ink)] hover:border-[var(--accent)]"
                    >
                      <Download className="h-3 w-3" />
                      <span>Download SVG</span>
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <svg
                    viewBox={`0 0 740 ${(meta.studies.length + 2) * 32 + 44}`}
                    className="min-w-[600px] w-full"
                    role="img"
                    aria-label="DerSimonian-Laird random effects forest plot"
                  >
                    {(() => {
                      const rawMin = Math.min(0, meta.ciLow, ...meta.studies.map(s => s.effect - 1.96 * s.se));
                      const rawMax = Math.max(0, meta.ciHigh, ...meta.studies.map(s => s.effect + 1.96 * s.se));
                      const pad = Math.max(0.15, (rawMax - rawMin) * 0.12);
                      const minV = rawMin - pad;
                      const maxV = rawMax + pad;
                      const plotLeft = 185;
                      const plotWidth = 345;
                      const x = (v: number) => plotLeft + ((v - minV) / Math.max(0.01, maxV - minV)) * plotWidth;
                      const zeroX = x(0);
                      const headerY = 18;
                      const firstRowY = 44;
                      const pooledY = firstRowY + meta.studies.length * 32 + 12;
                      const axisY = pooledY + 24;
                      const ticks = [minV, 0, (minV + maxV) / 2, maxV]
                        .filter((v, idx, arr) => arr.findIndex(o => Math.abs(o - v) < 0.08) === idx)
                        .sort((a, b) => a - b);

                      return (
                        <>
                          {/* Column headers */}
                          <text x={4} y={headerY} fontSize="11" fontWeight="600" fill="var(--muted)">Study</text>
                          <text x={plotLeft + plotWidth / 2} y={headerY} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--muted)">
                            Effect Size (95% CI)
                          </text>
                          <text x={665} y={headerY} textAnchor="end" fontSize="11" fontWeight="600" fill="var(--muted)">Estimate [95% CI]</text>
                          <text x={734} y={headerY} textAnchor="end" fontSize="11" fontWeight="600" fill="var(--muted)">Wt</text>
                          <line x1={0} y1={headerY + 8} x2={740} y2={headerY + 8} stroke="var(--border)" strokeWidth="1" />

                          {/* Null effect vertical dashed reference */}
                          <line
                            x1={zeroX}
                            y1={headerY + 8}
                            x2={zeroX}
                            y2={axisY}
                            stroke="var(--muted)"
                            strokeOpacity="0.45"
                            strokeWidth="1"
                            strokeDasharray="4 3"
                          />

                          {/* Individual studies */}
                          {meta.studies.map((s, i) => {
                            const y = firstRowY + i * 32;
                            const lo = s.effect - 1.96 * s.se;
                            const hi = s.effect + 1.96 * s.se;
                            const wt = meta.weightsPct[i] ?? 0;
                            const sq = Math.max(6, Math.min(13, Math.sqrt(wt) * 1.9));
                            return (
                              <g key={s.id}>
                                <text x={4} y={y + 4} fontSize="11.5" fill="var(--ink)">{s.label}</text>
                                <line x1={x(lo)} y1={y} x2={x(hi)} y2={y} stroke="var(--ink)" strokeOpacity="0.65" strokeWidth="1.5" />
                                <line x1={x(lo)} y1={y - 3.5} x2={x(lo)} y2={y + 3.5} stroke="var(--ink)" strokeOpacity="0.65" strokeWidth="1.25" />
                                <line x1={x(hi)} y1={y - 3.5} x2={x(hi)} y2={y + 3.5} stroke="var(--ink)" strokeOpacity="0.65" strokeWidth="1.25" />
                                <rect x={x(s.effect) - sq / 2} y={y - sq / 2} width={sq} height={sq} rx="1.5" fill="var(--accent)" />
                                <text x={665} y={y + 4} textAnchor="end" fontSize="11" fontFamily="JetBrains Mono, monospace" fill="var(--ink)">
                                  {s.effect.toFixed(2)} [{lo.toFixed(2)}, {hi.toFixed(2)}]
                                </text>
                                <text x={734} y={y + 4} textAnchor="end" fontSize="11" fontFamily="JetBrains Mono, monospace" fill="var(--muted)">
                                  {wt.toFixed(0)}%
                                </text>
                              </g>
                            );
                          })}

                          {/* Summary separator & pooled diamond */}
                          <line x1={0} y1={pooledY - 18} x2={740} y2={pooledY - 18} stroke="var(--border)" strokeWidth="1" />
                          <text x={4} y={pooledY + 4} fontSize="12" fontWeight="700" fill="var(--ink)">Pooled (DL-RE)</text>
                          <polygon
                            points={`${x(meta.ciLow)},${pooledY} ${x(meta.randomEffect)},${pooledY - 7} ${x(meta.ciHigh)},${pooledY} ${x(meta.randomEffect)},${pooledY + 7}`}
                            fill="var(--accent)"
                          />
                          <text x={665} y={pooledY + 4} textAnchor="end" fontSize="11.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="var(--accent)">
                            {meta.randomEffect.toFixed(2)} [{meta.ciLow.toFixed(2)}, {meta.ciHigh.toFixed(2)}]
                          </text>
                          <text x={734} y={pooledY + 4} textAnchor="end" fontSize="11" fontWeight="600" fontFamily="JetBrains Mono, monospace" fill="var(--ink)">
                            100%
                          </text>

                          {/* X-Axis */}
                          <line x1={plotLeft} y1={axisY} x2={plotLeft + plotWidth} y2={axisY} stroke="var(--border)" strokeWidth="1" />
                          {ticks.map((t, ti) => (
                            <g key={ti}>
                              <line x1={x(t)} y1={axisY} x2={x(t)} y2={axisY + 4} stroke="var(--muted)" strokeWidth="1" />
                              <text x={x(t)} y={axisY + 15} textAnchor="middle" fontSize="10" fontFamily="JetBrains Mono, monospace" fill="var(--muted)">
                                {t.toFixed(2)}
                              </text>
                            </g>
                          ))}
                        </>
                      );
                    })()}
                  </svg>
                </div>
              </div>

              {/* Funnel Plot & Egger's Publication Bias Test */}
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[13px] font-semibold text-[var(--ink)]">Publication Bias Funnel Plot &amp; Egger's Test</h3>
                    <p className="text-[11.5px] text-[var(--muted)]">
                      {egger
                        ? `Egger's regression intercept = ${egger.intercept >= 0 ? "+" : ""}${egger.intercept.toFixed(3)} (SE = ${egger.se.toFixed(3)}, t = ${egger.tStat.toFixed(2)}, df = ${egger.df}, p = ${egger.pTwoTailed < 0.0001 ? "< 0.0001" : egger.pTwoTailed.toFixed(4)})`
                        : "Add at least 3 studies to compute Egger's funnel asymmetry regression test."}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadTextFile("funnel-plot.svg", exportFunnelPlotSVG(meta, egger), "image/svg+xml")}
                    className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10.5px] text-[var(--ink)] hover:border-[var(--accent)]"
                  >
                    <Download className="h-3 w-3" />
                    <span>Download Funnel SVG</span>
                  </button>
                </div>
                <svg viewBox="0 0 530 250" className="w-full max-w-[540px]" role="img" aria-label="Publication bias funnel plot">
                  {(() => {
                    const l = 52, t = 14, w = 440, h = 195;
                    const maxSE = Math.max(0.05, ...meta.studies.map(s => s.se)) * 1.15;
                    const minX = Math.min(meta.randomEffect - 1.96 * maxSE, ...meta.studies.map(s => s.effect)) - 0.1;
                    const maxX = Math.max(meta.randomEffect + 1.96 * maxSE, ...meta.studies.map(s => s.effect)) + 0.1;
                    const spanX = Math.max(0.01, maxX - minX);
                    const sx = (es: number) => l + ((es - minX) / spanX) * w;
                    const sy = (se: number) => t + (se / maxSE) * h;
                    const apexX = sx(meta.randomEffect);
                    return (
                      <>
                        <rect x={l} y={t} width={w} height={h} fill="var(--bg)" stroke="var(--border)" />
                        <polygon
                          points={`${apexX},${t} ${sx(meta.randomEffect - 1.959964 * maxSE)},${t + h} ${sx(meta.randomEffect + 1.959964 * maxSE)},${t + h}`}
                          fill="var(--accent)"
                          fillOpacity="0.09"
                          stroke="var(--muted)"
                          strokeOpacity="0.45"
                          strokeDasharray="4 3"
                        />
                        <line x1={apexX} y1={t} x2={apexX} y2={t + h} stroke="var(--accent)" strokeWidth="1.4" />
                        {meta.studies.map(s => (
                          <circle key={s.id} cx={sx(s.effect)} cy={sy(s.se)} r="4.5" fill="var(--accent)" stroke="var(--surface)" strokeWidth="1.3">
                            <title>{`${s.label}: ES=${s.effect.toFixed(2)}, SE=${s.se.toFixed(2)}`}</title>
                          </circle>
                        ))}
                        <text x={l + w / 2} y={t + h + 28} textAnchor="middle" fontSize="10.5" fill="var(--muted)">
                          Effect Size (vertical line = Pooled DL-RE {meta.randomEffect.toFixed(3)})
                        </text>
                        <text x={15} y={t + h / 2} textAnchor="middle" fontSize="10.5" fill="var(--muted)" transform={`rotate(-90 15 ${t + h / 2})`}>
                          Std Error (0 at top)
                        </text>
                      </>
                    );
                  })()}
                </svg>
              </div>

              {/* Study Input Bar */}
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="mb-2.5 text-xs font-semibold text-[var(--ink)]">Add study to synthesis</div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={newLabel}
                    onChange={e => setNewLabel(e.target.value)}
                    placeholder="Study label (e.g. Kim et al., 2026)"
                    className="h-9 min-w-[200px] flex-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                  <input
                    value={newES}
                    onChange={e => setNewES(e.target.value)}
                    placeholder="Effect size"
                    className="h-9 w-28 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-xs tabular-nums text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                  <input
                    value={newSE}
                    onChange={e => setNewSE(e.target.value)}
                    placeholder="Std Error"
                    className="h-9 w-28 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-xs tabular-nums text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                  <button
                    onClick={() => {
                      const es = Number(newES);
                      const se = Number(newSE);
                      if (Number.isFinite(es) && se > 0) {
                        setStudies([...studies, { id: crypto.randomUUID(), label: newLabel || `Study ${studies.length + 1}`, effect: es, se }]);
                        setNewLabel("");
                        setNewES("");
                        setNewSE("");
                      }
                    }}
                    className="h-9 rounded-md bg-[var(--accent)] px-4 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
                  >
                    Add Study
                  </button>
                </div>
                {studies.length > 2 && (
                  <div className="mt-3 flex flex-wrap gap-1.5 border-t border-[var(--border)] pt-3">
                    {studies.map(s => (
                      <span
                        key={s.id}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[11px] text-[var(--ink)]"
                      >
                        <span>{s.label}</span>
                        <button
                          onClick={() => setStudies(prev => prev.filter(x => x.id !== s.id))}
                          className="text-[var(--muted)] hover:text-[var(--danger)]"
                          aria-label={`Remove ${s.label}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {tab === "welch" && (
            <div className="space-y-4">
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label className="text-xs font-semibold text-[var(--ink)]">Group A observations</label>
                    <textarea
                      value={gA}
                      onChange={e => setGA(e.target.value)}
                      rows={3}
                      className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[var(--ink)]">Group B observations</label>
                    <textarea
                      value={gB}
                      onChange={e => setGB(e.target.value)}
                      rows={3}
                      className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                </div>
              </div>
              {welch && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  <StatCard label="Welch t" value={welch.t.toFixed(4)} />
                  <StatCard label="Degrees of freedom" value={welch.df.toFixed(2)} />
                  <StatCard label="Two-tailed p" value={welch.p < 0.0001 ? "< 0.0001" : welch.p.toFixed(4)} accent />
                  <StatCard label="Cohen's d" value={welch.cohensD.toFixed(3)} />
                  <StatCard label="Hedges' g" value={welch.hedgesG.toFixed(3)} />
                </div>
              )}
              {mannWhitney && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <StatCard label="Mann–Whitney U" value={mannWhitney.uStat.toFixed(1)} />
                  <StatCard label="Tie-Corrected Z" value={`${mannWhitney.zScore >= 0 ? "+" : ""}${mannWhitney.zScore.toFixed(3)}`} />
                  <StatCard
                    label="Non-Parametric p"
                    value={mannWhitney.pTwoTailed < 0.0001 ? "< 0.0001" : mannWhitney.pTwoTailed.toFixed(4)}
                    accent
                  />
                  <StatCard label="Rank-Biserial r" value={`${mannWhitney.rankBiserialR >= 0 ? "+" : ""}${mannWhitney.rankBiserialR.toFixed(3)}`} />
                </div>
              )}
            </div>
          )}

          {tab === "regress" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
                  <label className="text-xs font-semibold text-[var(--ink)]">
                    Paired observations (x, y per line)
                  </label>
                  <textarea
                    value={regRaw}
                    onChange={e => setRegRaw(e.target.value)}
                    rows={7}
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                  {regression && (
                    <div className="grid grid-cols-2 gap-2.5 pt-1">
                      <StatCard
                        label="OLS Regression"
                        value={`y = ${regression.slope.toFixed(3)}x ${regression.intercept >= 0 ? "+" : "−"} ${Math.abs(regression.intercept).toFixed(3)}`}
                        accent
                      />
                      <StatCard label="Slope 95% CI" value={`[${regression.slopeCI95Low.toFixed(3)}, ${regression.slopeCI95High.toFixed(3)}]`} />
                      <StatCard
                        label={`Pearson r (R²=${regression.rSquared.toFixed(3)})`}
                        value={`${regression.pearsonR.toFixed(4)} (p=${regression.pearsonP < 0.0001 ? "<0.0001" : regression.pearsonP.toFixed(4)})`}
                      />
                      <StatCard
                        label="Spearman ρ (Rank)"
                        value={`${regression.spearmanRho.toFixed(4)} (p=${regression.spearmanP < 0.0001 ? "<0.0001" : regression.spearmanP.toFixed(4)})`}
                      />
                    </div>
                  )}
                </div>

                {regression && regPoints.length >= 3 && (
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h3 className="text-[13px] font-semibold text-[var(--ink)]">OLS Scatter &amp; Fitted Line</h3>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] text-[var(--muted)]">n={regression.n} · SE={regression.residualSE.toFixed(3)}</span>
                        <button
                          type="button"
                          onClick={() => downloadTextFile("ols-regression.svg", exportRegressionSVG(regPoints, regression), "image/svg+xml")}
                          className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10.5px] text-[var(--ink)] hover:border-[var(--accent)]"
                        >
                          <Download className="h-3 w-3" />
                          <span>SVG</span>
                        </button>
                      </div>
                    </div>
                    <svg viewBox="0 0 380 280" className="w-full max-w-[390px]" role="img" aria-label="OLS linear regression scatter plot">
                      {(() => {
                        const l = 42, t = 14, w = 315, h = 225;
                        const xs = regPoints.map(p => p.x), ys = regPoints.map(p => p.y);
                        const minX = Math.min(...xs), maxX = Math.max(...xs);
                        const minY = Math.min(...ys), maxY = Math.max(...ys);
                        const padX = Math.max(0.25, (maxX - minX) * 0.1), padY = Math.max(0.25, (maxY - minY) * 0.12);
                        const x0 = minX - padX, x1 = maxX + padX, y0 = minY - padY, y1 = maxY + padY;
                        const sx = (v: number) => l + ((v - x0) / Math.max(1e-6, x1 - x0)) * w;
                        const sy = (v: number) => t + (1 - (v - y0) / Math.max(1e-6, y1 - y0)) * h;
                        return (
                          <>
                            <rect x={l} y={t} width={w} height={h} fill="var(--bg)" stroke="var(--border)" />
                            <line
                              x1={sx(x0)}
                              y1={sy(regression.intercept + regression.slope * x0)}
                              x2={sx(x1)}
                              y2={sy(regression.intercept + regression.slope * x1)}
                              stroke="var(--accent)"
                              strokeWidth="2.2"
                            />
                            {regPoints.map((pt, idx) => (
                              <circle key={idx} cx={sx(pt.x)} cy={sy(pt.y)} r="4" fill="var(--ink)" />
                            ))}
                            <text x={l + w / 2} y={t + h + 28} textAnchor="middle" fontSize="10.5" fill="var(--muted)">
                              X (Residual SE = {regression.residualSE.toFixed(3)})
                            </text>
                          </>
                        );
                      })()}
                    </svg>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "anova" && (
            <div className="space-y-4">
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
                <label className="text-xs font-semibold text-[var(--ink)]">
                  One-Way ANOVA groups (`Group Label: v1, v2, v3, …` per line)
                </label>
                <textarea
                  value={anovaRaw}
                  onChange={e => setAnovaRaw(e.target.value)}
                  rows={4}
                  className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              {anova && (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <StatCard label={`F(${anova.dfB}, ${anova.dfW})`} value={anova.f.toFixed(3)} accent />
                    <StatCard label="Omnibus p-value" value={anova.p < 0.0001 ? "< 0.0001" : anova.p.toFixed(4)} />
                    <StatCard label="Effect size η²" value={anova.eta2.toFixed(4)} />
                    <StatCard label="Unbiased ω²" value={anova.omega2.toFixed(4)} />
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="bg-[var(--surface-alt)] text-[11px] text-[var(--muted)]">
                        <tr>
                          <th className="px-3.5 py-2.5 font-semibold">Pairwise Comparison</th>
                          <th className="px-3.5 py-2.5 text-right font-semibold">Mean Diff (Δ)</th>
                          <th className="px-3.5 py-2.5 text-right font-semibold">Tukey–Kramer q</th>
                          <th className="px-3.5 py-2.5 text-right font-semibold">Raw p</th>
                          <th className="px-3.5 py-2.5 text-right font-semibold">Holm-Adjusted p</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)] font-mono tabular-nums">
                        {anova.pairwise.map((pw, idx) => (
                          <tr key={idx} className="hover:bg-[var(--surface-alt)]/45">
                            <td className="px-3.5 py-2.5 font-sans font-medium text-[var(--ink)]">
                              {pw.groupA} vs {pw.groupB}
                            </td>
                            <td className="px-3.5 py-2.5 text-right text-[var(--ink)]">{pw.meanDiff >= 0 ? "+" : ""}{pw.meanDiff.toFixed(3)}</td>
                            <td className="px-3.5 py-2.5 text-right text-[var(--muted)]">{pw.tukeyQ.toFixed(3)}</td>
                            <td className="px-3.5 py-2.5 text-right text-[var(--muted)]">{pw.rawP < 0.0001 ? "< 0.0001" : pw.rawP.toFixed(4)}</td>
                            <td className="px-3.5 py-2.5 text-right">
                              <span
                                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-semibold ${
                                  pw.holmP < 0.05 ? "bg-[var(--ok-subtle)] text-[var(--ok)]" : "text-[var(--ink)]"
                                }`}
                              >
                                {pw.holmP < 0.05 && <Check className="h-3 w-3" />}
                                {pw.holmP < 0.0001 ? "< 0.0001" : pw.holmP.toFixed(4)}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {tab === "fdr" && (
            <div className="space-y-4">
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
                <label className="text-xs font-semibold text-[var(--ink)]">Hypotheses &amp; raw p-values (label, p per line)</label>
                <textarea
                  value={fdrRaw}
                  onChange={e => setFdrRaw(e.target.value)}
                  rows={5}
                  className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-[var(--surface-alt)] text-[11px] text-[var(--muted)]">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold">Hypothesis</th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">Raw p</th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">Bonferroni</th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">Holm</th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">BH FDR (q)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)] font-mono tabular-nums">
                    {fdrRows.map(r => (
                      <tr key={r.idx} className="hover:bg-[var(--surface-alt)]/45">
                        <td className="px-3.5 py-2.5 font-sans font-medium text-[var(--ink)]">{r.label}</td>
                        <td className="px-3.5 py-2.5 text-right text-[var(--muted)]">{r.rawP.toFixed(4)}</td>
                        <td className="px-3.5 py-2.5 text-right text-[var(--muted)]">{r.bonferroni.toFixed(4)}</td>
                        <td className="px-3.5 py-2.5 text-right text-[var(--muted)]">{r.holm.toFixed(4)}</td>
                        <td className="px-3.5 py-2.5 text-right">
                          <span
                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-semibold ${
                              r.bhFDR < 0.05 ? "bg-[var(--ok-subtle)] text-[var(--ok)]" : "text-[var(--ink)]"
                            }`}
                          >
                            {r.bhFDR < 0.05 && <Check className="h-3 w-3" />}
                            {r.bhFDR.toFixed(4)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "roc" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
                  <label className="text-xs font-semibold text-[var(--ink)]">
                    Classifier scores &amp; ground-truth labels (score, 1|0 per line)
                  </label>
                  <textarea
                    value={rocRaw}
                    onChange={e => setRocRaw(e.target.value)}
                    rows={8}
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                  {roc && (
                    <div className="grid grid-cols-2 gap-2.5 pt-1">
                      <StatCard label="ROC-AUC (95% CI)" value={`${roc.auc.toFixed(3)} [${roc.ci95Low.toFixed(2)}, ${roc.ci95High.toFixed(2)}]`} accent />
                      <StatCard label="Hanley-McNeil SE" value={roc.seHanleyMcNeil.toFixed(4)} />
                      <StatCard label={`Optimal Threshold (J=${roc.optimalYoudenJ.toFixed(2)})`} value={roc.optimalThreshold.toFixed(3)} />
                      <StatCard label="Sens / Spec" value={`${(roc.optimalSensitivity * 100).toFixed(0)}% / ${(roc.optimalSpecificity * 100).toFixed(0)}%`} />
                    </div>
                  )}
                </div>

                {roc && (
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h3 className="text-[13px] font-semibold text-[var(--ink)]">Receiver Operating Characteristic</h3>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] text-[var(--muted)]">n+={roc.nPos} · n−={roc.nNeg}</span>
                        <button
                          type="button"
                          onClick={() => downloadTextFile("roc-curve.svg", exportRocSVG(roc), "image/svg+xml")}
                          className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10.5px] text-[var(--ink)] hover:border-[var(--accent)]"
                        >
                          <Download className="h-3 w-3" />
                          <span>SVG</span>
                        </button>
                      </div>
                    </div>
                    <svg viewBox="0 0 340 310" className="w-full max-w-[360px]" role="img" aria-label="ROC curve">
                      {(() => {
                        const l = 42, t = 16, s = 248;
                        const px = (fpr: number) => l + fpr * s;
                        const py = (tpr: number) => t + (1 - tpr) * s;
                        const pts = roc.curve.map(pt => `${px(pt.fpr).toFixed(1)},${py(pt.tpr).toFixed(1)}`).join(" ");
                        const area = `${l},${t + s} ${pts} ${l + s},${t + s}`;
                        const optX = px(1 - roc.optimalSpecificity);
                        const optY = py(roc.optimalSensitivity);
                        return (
                          <>
                            <rect x={l} y={t} width={s} height={s} fill="var(--bg)" stroke="var(--border)" />
                            <line x1={l} y1={t + s} x2={l + s} y2={t} stroke="var(--muted)" strokeOpacity="0.45" strokeDasharray="4 3" />
                            <polygon points={area} fill="var(--accent)" fillOpacity="0.12" />
                            <polyline points={pts} fill="none" stroke="var(--accent)" strokeWidth="2.2" />
                            <circle cx={optX} cy={optY} r="4.5" fill="var(--ok)" stroke="white" strokeWidth="1.5" />
                            <text x={l + s / 2} y={t + s + 30} textAnchor="middle" fontSize="11" fill="var(--muted)">False Positive Rate (1 − Specificity)</text>
                            <text x={14} y={t + s / 2} textAnchor="middle" fontSize="11" fill="var(--muted)" transform={`rotate(-90 14 ${t + s / 2})`}>True Positive Rate (Sensitivity)</text>
                            {[0, 0.5, 1].map(v => (
                              <g key={v}>
                                <text x={px(v)} y={t + s + 14} textAnchor="middle" fontSize="9.5" fontFamily="JetBrains Mono, monospace" fill="var(--muted)">{v.toFixed(1)}</text>
                                <text x={l - 6} y={py(v) + 3} textAnchor="end" fontSize="9.5" fontFamily="JetBrains Mono, monospace" fill="var(--muted)">{v.toFixed(1)}</text>
                              </g>
                            ))}
                          </>
                        );
                      })()}
                    </svg>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "km" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
                  <label className="text-xs font-semibold text-[var(--ink)]">Control / Arm A (time, event 1|0 per line)</label>
                  <textarea
                    value={kmArmA}
                    onChange={e => setKmArmA(e.target.value)}
                    rows={5}
                    className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
                  <label className="text-xs font-semibold text-[var(--ink)]">Treatment / Arm B (optional — time, event 1|0)</label>
                  <textarea
                    value={kmArmB}
                    onChange={e => setKmArmB(e.target.value)}
                    rows={5}
                    className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>
              {km && (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <StatCard label={`Arm A Median (n=${km.groupA.n})`} value={km.groupA.medianSurvival !== null ? km.groupA.medianSurvival.toFixed(1) : "NR"} />
                    <StatCard label={`Arm B Median (n=${km.groupB?.n ?? 0})`} value={km.groupB?.medianSurvival !== null && km.groupB?.medianSurvival !== undefined ? km.groupB.medianSurvival.toFixed(1) : "NR"} />
                    <StatCard
                      label={`Log-Rank χ² = ${km.logRankChi2 !== null ? km.logRankChi2.toFixed(2) : "—"}`}
                      value={km.logRankP !== null ? (km.logRankP < 0.0001 ? "p < 0.0001" : `p = ${km.logRankP.toFixed(4)}`) : "1-arm"}
                      accent
                    />
                    <StatCard label="Approx HR (B / A)" value={km.hazardRatioApprox !== null ? km.hazardRatioApprox.toFixed(3) : "—"} />
                  </div>
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-[13px] font-semibold text-[var(--ink)]">Kaplan–Meier Survival Curve</h3>
                      <div className="flex items-center gap-3 font-mono text-[10.5px]">
                        <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded-xs bg-[#2563eb]" />Arm A</span>
                        {km.groupB && <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded-xs bg-[#16a34a]" />Arm B</span>}
                        <button
                          type="button"
                          onClick={() => downloadTextFile("kaplan-meier.svg", exportKaplanMeierSVG(km), "image/svg+xml")}
                          className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10.5px] text-[var(--ink)] hover:border-[var(--accent)]"
                        >
                          <Download className="h-3 w-3" />
                          <span>Download SVG</span>
                        </button>
                      </div>
                    </div>
                    <svg viewBox="0 0 640 270" className="w-full" role="img" aria-label="Kaplan-Meier survival plot">
                      {(() => {
                        const l = 48, t = 16, w = 560, h = 210;
                        const allT = [...km.groupA.points, ...(km.groupB?.points ?? [])].map(p => p.time);
                        const maxT = Math.max(1, ...allT);
                        const sx = (v: number) => l + (v / maxT) * w;
                        const sy = (s: number) => t + (1 - s) * h;
                        const stepPath = (pts: typeof km.groupA.points) => {
                          if (pts.length === 0) return "";
                          let d = `M ${sx(pts[0]!.time).toFixed(1)} ${sy(pts[0]!.survival).toFixed(1)}`;
                          for (let i = 1; i < pts.length; i++) {
                            const prev = pts[i - 1]!;
                            const cur = pts[i]!;
                            d += ` L ${sx(cur.time).toFixed(1)} ${sy(prev.survival).toFixed(1)} L ${sx(cur.time).toFixed(1)} ${sy(cur.survival).toFixed(1)}`;
                          }
                          return d;
                        };
                        return (
                          <>
                            <rect x={l} y={t} width={w} height={h} fill="var(--bg)" stroke="var(--border)" />
                            <line x1={l} y1={sy(0.5)} x2={l + w} y2={sy(0.5)} stroke="var(--muted)" strokeOpacity="0.35" strokeDasharray="4 3" />
                            <path d={stepPath(km.groupA.points)} fill="none" stroke="#2563eb" strokeWidth="2.2" />
                            {km.groupA.points.filter(p => p.censored > 0).map((p, idx) => (
                              <line key={`ca-${idx}`} x1={sx(p.time)} y1={sy(p.survival) - 4} x2={sx(p.time)} y2={sy(p.survival) + 4} stroke="#2563eb" strokeWidth="1.6" />
                            ))}
                            {km.groupB && (
                              <>
                                <path d={stepPath(km.groupB.points)} fill="none" stroke="#16a34a" strokeWidth="2.2" />
                                {km.groupB.points.filter(p => p.censored > 0).map((p, idx) => (
                                  <line key={`cb-${idx}`} x1={sx(p.time)} y1={sy(p.survival) - 4} x2={sx(p.time)} y2={sy(p.survival) + 4} stroke="#16a34a" strokeWidth="1.6" />
                                ))}
                              </>
                            )}
                            {[0, 0.25, 0.5, 0.75, 1].map(v => (
                              <text key={v} x={l - 7} y={sy(v) + 3} textAnchor="end" fontSize="9.5" fontFamily="JetBrains Mono, monospace" fill="var(--muted)">
                                {(v * 100).toFixed(0)}%
                              </text>
                            ))}
                            {[0, 0.25, 0.5, 0.75, 1].map(f => (
                              <text key={f} x={sx(f * maxT)} y={t + h + 15} textAnchor="middle" fontSize="9.5" fontFamily="JetBrains Mono, monospace" fill="var(--muted)">
                                {(f * maxT).toFixed(1)}
                              </text>
                            ))}
                            <text x={l + w / 2} y={t + h + 32} textAnchor="middle" fontSize="11" fill="var(--muted)">Time (vertical ticks = censored)</text>
                          </>
                        );
                      })()}
                    </svg>
                  </div>
                </>
              )}
            </div>
          )}

          {tab === "paired" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
                  <label className="text-xs font-semibold text-[var(--ink)]">Baseline / Method A (comma or space separated)</label>
                  <textarea
                    value={pairedPre}
                    onChange={e => setPairedPre(e.target.value)}
                    rows={3}
                    className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
                  <label className="text-xs font-semibold text-[var(--ink)]">Post / Method B (paired 1-to-1 with A)</label>
                  <textarea
                    value={pairedPost}
                    onChange={e => setPairedPost(e.target.value)}
                    rows={3}
                    className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>
              {pairedRes && (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <StatCard
                      label={`Mean Δ (95% CI · n=${pairedRes.nPairs})`}
                      value={`${pairedRes.meanDiff >= 0 ? "+" : ""}${pairedRes.meanDiff.toFixed(3)} [${pairedRes.diffCI95Low.toFixed(2)}, ${pairedRes.diffCI95High.toFixed(2)}]`}
                      accent
                    />
                    <StatCard
                      label={`Paired t(df=${pairedRes.df.toFixed(0)}) = ${pairedRes.tStat.toFixed(2)}`}
                      value={pairedRes.tPTwoTailed < 0.0001 ? "p < 0.0001" : `p = ${pairedRes.tPTwoTailed.toFixed(4)}`}
                    />
                    <StatCard
                      label={`Wilcoxon W+ = ${pairedRes.wilcoxonWPlus.toFixed(0)} (r=${pairedRes.rankBiserialR >= 0 ? "+" : ""}${pairedRes.rankBiserialR.toFixed(2)})`}
                      value={pairedRes.wilcoxonP < 0.0001 ? "p < 0.0001" : `p = ${pairedRes.wilcoxonP.toFixed(4)}`}
                    />
                    <StatCard
                      label={`Bland–Altman 95% LoA (SD=${pairedRes.baSd.toFixed(2)})`}
                      value={`[${pairedRes.baLoaLow.toFixed(2)}, ${pairedRes.baLoaHigh.toFixed(2)}]`}
                    />
                  </div>
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-[13px] font-semibold text-[var(--ink)]">Bland–Altman Method Agreement Plot</h3>
                        <p className="text-[11px] text-[var(--muted)]">
                          Cohen&apos;s d<sub>z</sub> = {pairedRes.cohensDz.toFixed(3)}
                          {pairedRes.proportionalBiasSlope !== null && pairedRes.proportionalBiasP !== null
                            ? ` · Proportional bias slope = ${pairedRes.proportionalBiasSlope.toFixed(4)} (p = ${pairedRes.proportionalBiasP.toFixed(4)})`
                            : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => downloadTextFile("bland-altman.svg", exportBlandAltmanSVG(pairedPairs, pairedRes), "image/svg+xml")}
                        className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10.5px] text-[var(--ink)] hover:border-[var(--accent)]"
                      >
                        <Download className="h-3 w-3" />
                        <span>Download Bland–Altman SVG</span>
                      </button>
                    </div>
                    <svg viewBox="0 0 460 260" className="w-full max-w-[560px]" role="img" aria-label="Bland-Altman agreement plot">
                      {(() => {
                        const l = 52, t = 16, w = 380, h = 200;
                        const means = pairedPairs.map(p => 0.5 * (p.pre + p.post));
                        const diffs = pairedPairs.map(p => p.post - p.pre);
                        const minX = Math.min(...means), maxX = Math.max(...means);
                        const padX = Math.max(0.5, (maxX - minX) * 0.1);
                        const x0 = minX - padX, x1 = maxX + padX;
                        const rawMinY = Math.min(pairedRes.baLoaLow, ...diffs);
                        const rawMaxY = Math.max(pairedRes.baLoaHigh, ...diffs);
                        const padY = Math.max(0.5, (rawMaxY - rawMinY) * 0.18);
                        const y0 = rawMinY - padY, y1 = rawMaxY + padY;
                        const sx = (v: number) => l + ((v - x0) / Math.max(1e-6, x1 - x0)) * w;
                        const sy = (v: number) => t + (1 - (v - y0) / Math.max(1e-6, y1 - y0)) * h;
                        return (
                          <>
                            <rect x={l} y={t} width={w} height={h} fill="var(--bg)" stroke="var(--border)" />
                            <line x1={l} y1={sy(pairedRes.baBias)} x2={l + w} y2={sy(pairedRes.baBias)} stroke="var(--accent)" strokeWidth="1.8" />
                            <line x1={l} y1={sy(pairedRes.baLoaHigh)} x2={l + w} y2={sy(pairedRes.baLoaHigh)} stroke="#ea580c" strokeWidth="1.3" strokeDasharray="5 3" />
                            <line x1={l} y1={sy(pairedRes.baLoaLow)} x2={l + w} y2={sy(pairedRes.baLoaLow)} stroke="#ea580c" strokeWidth="1.3" strokeDasharray="5 3" />
                            {means.map((m, idx) => (
                              <circle key={idx} cx={sx(m)} cy={sy(diffs[idx]!)} r="4" fill="var(--ink)" />
                            ))}
                            <text x={l + w / 2} y={t + h + 26} textAnchor="middle" fontSize="10.5" fill="var(--muted)">Mean of A &amp; B</text>
                            <text x={l - 6} y={sy(pairedRes.baBias) + 3} textAnchor="end" fontSize="9.5" fontFamily="JetBrains Mono, monospace" fill="var(--accent)">{pairedRes.baBias.toFixed(1)}</text>
                            <text x={l - 6} y={sy(pairedRes.baLoaHigh) + 3} textAnchor="end" fontSize="9.5" fontFamily="JetBrains Mono, monospace" fill="#ea580c">{pairedRes.baLoaHigh.toFixed(1)}</text>
                            <text x={l - 6} y={sy(pairedRes.baLoaLow) + 3} textAnchor="end" fontSize="9.5" fontFamily="JetBrains Mono, monospace" fill="#ea580c">{pairedRes.baLoaLow.toFixed(1)}</text>
                          </>
                        );
                      })()}
                    </svg>
                  </div>
                </>
              )}
            </div>
          )}

          {tab === "contingency" && (
            <div className="space-y-4">
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
                <h3 className="mb-3 text-[13px] font-semibold text-[var(--ink)]">2×2 Clinical Contingency Table (Exact Fisher&apos;s, χ², OR &amp; RR 95% CIs)</h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    ["Exposed + Event (a / TP)", cellA, setCellA],
                    ["Exposed + No Event (b / FP)", cellB, setCellB],
                    ["Unexposed + Event (c / FN)", cellC, setCellC],
                    ["Unexposed + No Event (d / TN)", cellD, setCellD],
                  ].map(([lbl, val, setter]) => (
                    <div key={lbl as string}>
                      <label className="text-[11px] font-medium text-[var(--muted)]">{lbl as string}</label>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={val as number}
                        onChange={e => (setter as (n: number) => void)(Math.max(0, Math.round(Number(e.target.value) || 0)))}
                        className="mt-1 h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-xs tabular-nums text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                  ))}
                </div>
              </div>
              {c2x2 && (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <StatCard
                      label={`Fisher's Exact (2-tail · N=${c2x2.totalN})`}
                      value={c2x2.fisherExactP < 0.0001 ? "p < 0.0001" : `p = ${c2x2.fisherExactP.toFixed(4)}`}
                      accent
                    />
                    <StatCard
                      label={`Pearson χ²=${c2x2.chi2Pearson.toFixed(2)} (Yates ${c2x2.chi2Yates.toFixed(2)})`}
                      value={c2x2.chi2PearsonP < 0.0001 ? "p < 0.0001" : `p = ${c2x2.chi2PearsonP.toFixed(4)}`}
                    />
                    <StatCard
                      label={`Odds Ratio (Woolf 95% CI${c2x2.haldaneCorrected ? " · +0.5" : ""})`}
                      value={`${c2x2.oddsRatio.toFixed(2)} [${c2x2.orCI95Low.toFixed(2)}, ${c2x2.orCI95High.toFixed(2)}]`}
                    />
                    <StatCard
                      label="Risk Ratio (Katz 95% CI)"
                      value={`${c2x2.riskRatio.toFixed(2)} [${c2x2.rrCI95Low.toFixed(2)}, ${c2x2.rrCI95High.toFixed(2)}]`}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <StatCard label="Sensitivity / Specificity" value={`${(c2x2.sensitivity * 100).toFixed(1)}% / ${(c2x2.specificity * 100).toFixed(1)}%`} />
                    <StatCard label="PPV / NPV" value={`${(c2x2.ppv * 100).toFixed(1)}% / ${(c2x2.npv * 100).toFixed(1)}%`} />
                    <StatCard label="ARR / NNT" value={`${c2x2.arr >= 0 ? "+" : ""}${c2x2.arr.toFixed(3)} / ${c2x2.nnt !== null ? c2x2.nnt.toFixed(1) : "∞"}`} />
                    <StatCard label="Matthews MCC" value={`${c2x2.mcc >= 0 ? "+" : ""}${c2x2.mcc.toFixed(3)}`} />
                  </div>
                </>
              )}
            </div>
          )}

          {tab === "power" && (
            <div className="max-w-xl space-y-4">
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="text-xs font-medium text-[var(--muted)]">Effect size (Cohen's d)</label>
                    <input
                      type="number"
                      step="0.05"
                      value={dPower}
                      onChange={e => setDPower(Number(e.target.value))}
                      className="mt-1 h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-xs tabular-nums text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-[var(--muted)]">Two-sided α</label>
                    <input
                      type="number"
                      step="0.01"
                      value={alpha}
                      onChange={e => setAlpha(Number(e.target.value))}
                      className="mt-1 h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-xs tabular-nums text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-[var(--muted)]">Target power (1−β)</label>
                    <input
                      type="number"
                      step="0.05"
                      value={power}
                      onChange={e => setPower(Number(e.target.value))}
                      className="mt-1 h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-xs tabular-nums text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <StatCard label="Required n per group" value={String(nPerGroup)} accent />
                <StatCard label="Total 2-arm sample size" value={String(nPerGroup * 2)} />
              </div>
            </div>
          )}
        </div>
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

  const addComment = () => {
    if (!selected) return;
    const nextIdx = selected.comments.length + 1;
    onSaveProject({
      ...selected,
      comments: [
        ...selected.comments,
        {
          id: crypto.randomUUID(),
          reviewerLabel: "Reviewer 1",
          commentCode: `R1.${nextIdx}`,
          severity: "Major",
          status: "Open",
          assignee: researcherName,
          reviewerComment: "",
          authorResponse: "",
          manuscriptChange: "",
          evidenceCitekeys: [],
        },
      ],
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-5 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--ink)]">Peer Review &amp; Rebuttals</h2>
            <p className="text-xs text-[var(--muted)]">Point-by-point referee responses with linked library citekeys and LaTeX export</p>
          </div>
          {projects.length > 1 && (
            <select
              value={selected?.id ?? ""}
              onChange={e => setSelectedID(e.target.value)}
              className="h-8 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
            >
              {projects.map(p => (
                <option key={p.id} value={p.id}>
                  {p.manuscriptTitle} ({p.roundLabel})
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={createProject}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)]"
          >
            <Plus className="h-3.5 w-3.5 text-[var(--muted)]" />
            <span>New Revision</span>
          </button>
          {selected && (
            <>
              <button
                onClick={async () => {
                  try {
                    const { renderRebuttalPdf } = await import("./pdf/pdfExporter");
                    const bytes = await renderRebuttalPdf(selected);
                    const copy = new Uint8Array(bytes.byteLength);
                    copy.set(bytes);
                    const url = URL.createObjectURL(new Blob([copy.buffer], { type: "application/pdf" }));
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `rebuttal-${selected.roundLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.pdf`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                    onToast("Exported camera-ready Rebuttal PDF.");
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : "Rebuttal PDF export failed.");
                  }
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)]"
              >
                <Download className="h-3.5 w-3.5 text-[var(--muted)]" />
                <span>Export PDF</span>
              </button>
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(exportRebuttalLaTeX(selected)).catch(() => {});
                  onToast("Copied LaTeX rebuttal to clipboard.");
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Copy LaTeX Rebuttal</span>
              </button>
            </>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        {!selected ? (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center text-center">
            <p className="text-sm font-semibold text-[var(--ink)]">No revision projects yet</p>
            <p className="mt-1 max-w-sm text-xs text-[var(--muted)]">
              Start a structured point-by-point response to track referee comments, link citations, and export clean LaTeX.
            </p>
            <button
              onClick={createProject}
              className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-md bg-[var(--accent)] px-4 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Create Revision Project</span>
            </button>
          </div>
        ) : (
          <div className="mx-auto max-w-4xl space-y-4">
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-medium text-[var(--muted)]">Manuscript title</label>
                  <input
                    value={selected.manuscriptTitle}
                    onChange={e => onSaveProject({ ...selected, manuscriptTitle: e.target.value })}
                    className="mt-1 h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 text-xs font-semibold text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-[var(--muted)]">Target journal</label>
                  <input
                    value={selected.targetJournal}
                    onChange={e => onSaveProject({ ...selected, targetJournal: e.target.value })}
                    className="mt-1 h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-[var(--muted)]">Round</label>
                  <input
                    value={selected.roundLabel}
                    onChange={e => onSaveProject({ ...selected, roundLabel: e.target.value })}
                    className="mt-1 h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--ink)]">
                Referee comments <span className="ml-1 font-mono tabular-nums text-[var(--muted)]">({selected.comments.length})</span>
              </span>
              <button
                onClick={addComment}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-alt)]"
              >
                <Plus className="h-3.5 w-3.5 text-[var(--muted)]" />
                <span>Add Comment</span>
              </button>
            </div>

            {selected.comments.map((c, idx) => (
              <div key={c.id} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-md bg-[var(--surface-alt)] px-2 py-0.5 font-mono font-semibold text-[var(--ink)]">
                      {c.commentCode}
                    </span>
                    <span className="font-medium text-[var(--ink)]">{c.reviewerLabel}</span>
                    <select
                      value={c.status}
                      onChange={e => {
                        const next = [...selected.comments];
                        next[idx] = { ...c, status: e.target.value as typeof c.status };
                        onSaveProject({ ...selected, comments: next });
                      }}
                      className="h-8 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    >
                      {["Open", "Drafting", "Experiment Running", "Resolved"].map(s => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                  <select
                    value=""
                    onChange={e => {
                      if (!e.target.value || c.evidenceCitekeys.includes(e.target.value)) return;
                      const next = [...selected.comments];
                      next[idx] = { ...c, evidenceCitekeys: [...c.evidenceCitekeys, e.target.value] };
                      onSaveProject({ ...selected, comments: next });
                    }}
                    className="h-8 max-w-xs rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  >
                    <option value="">+ Cite paper from library…</option>
                    {publications.map(p => (
                      <option key={p.id} value={p.citekey}>
                        {p.citekey} — {p.title.slice(0, 36)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-medium text-[var(--muted)]">Reviewer comment</label>
                  <textarea
                    value={c.reviewerComment}
                    onChange={e => {
                      const next = [...selected.comments];
                      next[idx] = { ...c, reviewerComment: e.target.value };
                      onSaveProject({ ...selected, comments: next });
                    }}
                    rows={2}
                    placeholder="Paste verbatim reviewer comment…"
                    className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 text-xs leading-relaxed text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-medium text-[var(--muted)]">Author response</label>
                  <textarea
                    value={c.authorResponse}
                    onChange={e => {
                      const next = [...selected.comments];
                      next[idx] = { ...c, authorResponse: e.target.value };
                      onSaveProject({ ...selected, comments: next });
                    }}
                    rows={3}
                    placeholder="Draft point-by-point response and manuscript revisions…"
                    className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 text-xs leading-relaxed text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>

                {c.evidenceCitekeys.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1 font-mono text-[11px]">
                    {c.evidenceCitekeys.map(k => (
                      <span
                        key={k}
                        className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-subtle)] px-2 py-0.5 text-[var(--accent)]"
                      >
                        <span>\cite{"{"}{k}{"}"}</span>
                        <button
                          onClick={() => {
                            const next = [...selected.comments];
                            next[idx] = { ...c, evidenceCitekeys: c.evidenceCitekeys.filter(x => x !== k) };
                            onSaveProject({ ...selected, comments: next });
                          }}
                          className="opacity-70 hover:opacity-100"
                          aria-label={`Remove citation ${k}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function DecisionPill({ decision }: { decision: ScreeningDecision }) {
  if (decision === "Include") {
    return (
      <span className="shrink-0 rounded-md bg-[var(--ok-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--ok)]">
        Include
      </span>
    );
  }
  if (decision === "Exclude") {
    return (
      <span className="shrink-0 rounded-md bg-[var(--danger-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--danger)]">
        Exclude
      </span>
    );
  }
  if (decision === "Maybe") {
    return (
      <span className="shrink-0 rounded-md bg-[var(--warn-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--warn)]">
        Maybe
      </span>
    );
  }
  return (
    <span className="shrink-0 rounded-md bg-[var(--surface-alt)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--muted)]">
      Undecided
    </span>
  );
}

function StatCard({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-[4px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5">
      <div className="font-mono text-[10px] font-medium uppercase tracking-[0.04em] text-[var(--muted)]">{label}</div>
      <div className={`mt-1 font-mono text-[15px] font-semibold tabular-nums ${accent ? "text-[var(--accent)]" : "text-[var(--ink)]"}`}>
        {value}
      </div>
    </div>
  );
}
