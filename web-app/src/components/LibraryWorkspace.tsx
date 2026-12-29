// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import { useEffect, useState } from "react";
import { FileText, Star, Bookmark, Copy, Upload, Download, Trash2, CheckCircle2, AlertTriangle, ExternalLink } from "lucide-react";
import type { Publication } from "../engines/types";
import { exportBibTeX } from "../engines/scientificMath";
import { downloadTextFile, loadPDFBlob, savePDFBlob } from "../services/storage";

interface Props {
  publications: Publication[];
  filter: "all" | "favorites" | "queue";
  selectedID: string | null;
  onSelect: (id: string | null) => void;
  onUpdatePub: (pub: Publication) => void;
  onDeletePub: (id: string) => void;
  onToast: (msg: string) => void;
}

export function LibraryWorkspace({
  publications,
  filter,
  selectedID,
  onSelect,
  onUpdatePub,
  onDeletePub,
  onToast,
}: Props) {
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState<"list" | "matrix" | "pdf">("list");
  const [pdfObjectURL, setPdfObjectURL] = useState<string | null>(null);

  const filtered = publications.filter(p => {
    if (filter === "favorites" && !p.isFavorite) return false;
    if (filter === "queue" && !p.inReadingQueue) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.title.toLowerCase().includes(q) ||
      p.authors.toLowerCase().includes(q) ||
      p.venue.toLowerCase().includes(q) ||
      p.citekey.toLowerCase().includes(q) ||
      p.tags.some(t => t.toLowerCase().includes(q))
    );
  });

  const selected = publications.find(p => p.id === selectedID) ?? filtered[0] ?? null;

  useEffect(() => {
    let activeURL: string | null = null;
    setPdfObjectURL(null);
    if (selected?.hasLocalPDF) {
      loadPDFBlob(selected.id).then(blob => {
        if (blob) {
          activeURL = URL.createObjectURL(blob);
          setPdfObjectURL(activeURL);
        }
      });
    }
    return () => {
      if (activeURL) URL.revokeObjectURL(activeURL);
    };
  }, [selected?.id, selected?.hasLocalPDF]);

  const attachLocalPDF = async (pub: Publication, file: File) => {
    await savePDFBlob(pub.id, file);
    onUpdatePub({ ...pub, hasLocalPDF: true, localPDFName: file.name });
    setMode("pdf");
    onToast(`Stored '${file.name}' locally in IndexedDB (offline ready).`);
  };

  const copyText = (txt: string, label: string) => {
    navigator.clipboard?.writeText(txt).catch(() => {});
    onToast(`Copied ${label}`);
  };

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden">
      {/* Main Center Pane */}
      <div className="flex min-w-0 flex-1 flex-col border-r border-[var(--border)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2.5">
          <div className="flex items-center gap-2">
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Filter library (title, author, venue, tag)…"
              className="w-64 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-xs outline-none focus:border-[var(--accent)]"
            />
            <div className="flex rounded-md border border-[var(--border)] bg-[var(--surface-alt)] p-0.5 text-xs">
              {(["list", "matrix", "pdf"] as const).map(m => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  className={`rounded px-2.5 py-1 font-medium capitalize transition ${
                    mode === m ? "bg-[var(--surface)] text-[var(--ink)] shadow-xs" : "text-[var(--muted)]"
                  }`}
                >
                  {m === "matrix" ? "Evidence Matrix" : m === "pdf" ? "PDF Reader" : "List"}
                </button>
              ))}
            </div>
          </div>

          <button
            onClick={() => {
              downloadTextFile("scientifica-references.bib", exportBibTeX(filtered));
              onToast(`Exported ${filtered.length} BibTeX entries.`);
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--surface-alt)]"
          >
            <Download className="h-3.5 w-3.5" /> Export .bib
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          {mode === "list" && (
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-[var(--surface-alt)] text-[11px] text-[var(--muted)]">
                <tr>
                  <th className="border-b border-[var(--border)] px-3 py-2 font-semibold">Title</th>
                  <th className="border-b border-[var(--border)] px-3 py-2 font-semibold">Authors</th>
                  <th className="border-b border-[var(--border)] px-3 py-2 font-semibold w-16">Year</th>
                  <th className="border-b border-[var(--border)] px-3 py-2 font-semibold w-36">Venue</th>
                  <th className="border-b border-[var(--border)] px-3 py-2 font-semibold w-20">Status</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(p => {
                  const active = selected?.id === p.id;
                  return (
                    <tr
                      key={p.id}
                      onClick={() => onSelect(p.id)}
                      className={`cursor-pointer border-b border-[var(--border)]/60 transition ${
                        active ? "bg-[var(--accent)]/10" : "hover:bg-[var(--surface-alt)]/60"
                      }`}
                    >
                      <td className="px-3 py-2.5 font-medium text-[var(--ink)]">
                        <div className="flex items-center gap-1.5">
                          {p.hasLocalPDF && <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />}
                          <span className="line-clamp-1">{p.title}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-[var(--muted)] max-w-[180px] truncate">{p.authors}</td>
                      <td className="px-3 py-2.5 font-mono text-[var(--muted)]">{p.year ?? "—"}</td>
                      <td className="px-3 py-2.5 text-[var(--muted)] truncate max-w-[140px]">{p.venue || "—"}</td>
                      <td className="px-3 py-2.5">
                        {p.integrityStatus === "retracted" ? (
                          <span className="inline-flex items-center gap-1 rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-red-600 dark:text-red-400">
                            <AlertTriangle className="h-3 w-3" /> Retracted
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="h-3 w-3" /> OK
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {mode === "matrix" && (
            <div className="p-4">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-xs text-[var(--muted)]">
                  Compare Research Question, Method, Dataset/Cohort, Key Result, and Limitations across your papers.
                </p>
                <button
                  onClick={() => {
                    const md = [
                      "| Citekey | Research Question | Method | Dataset | Key Result | Limitations |",
                      "| --- | --- | --- | --- | --- | --- |",
                      ...filtered.map(
                        p =>
                          `| ${p.citekey} | ${p.evidence.researchQuestion} | ${p.evidence.method} | ${p.evidence.datasetOrCohort} | ${p.evidence.keyResult} | ${p.evidence.limitations} |`
                      ),
                    ].join("\n");
                    copyText(md, "Evidence Matrix Markdown");
                  }}
                  className="rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--surface-alt)]"
                >
                  Copy Matrix Markdown
                </button>
              </div>
              <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-[var(--surface-alt)] text-[11px] text-[var(--muted)]">
                    <tr>
                      <th className="p-2.5 font-semibold">Paper</th>
                      <th className="p-2.5 font-semibold">Question</th>
                      <th className="p-2.5 font-semibold">Method</th>
                      <th className="p-2.5 font-semibold">Dataset</th>
                      <th className="p-2.5 font-semibold">Key Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map(p => (
                      <tr key={p.id} onClick={() => onSelect(p.id)} className="cursor-pointer border-t border-[var(--border)] hover:bg-[var(--surface-alt)]/50">
                        <td className="p-2.5 font-mono text-[11px] font-semibold text-[var(--accent)]">{p.citekey}</td>
                        <td className="p-2.5 text-[var(--ink)]">{p.evidence.researchQuestion || "—"}</td>
                        <td className="p-2.5 text-[var(--muted)]">{p.evidence.method || "—"}</td>
                        <td className="p-2.5 text-[var(--muted)]">{p.evidence.datasetOrCohort || "—"}</td>
                        <td className="p-2.5 text-[var(--ink)]">{p.evidence.keyResult || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {mode === "pdf" && (
            <div className="flex h-full flex-col">
              {selected && pdfObjectURL ? (
                <iframe src={pdfObjectURL} title={selected.title} className="h-full w-full border-0" />
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
                  <FileText className="h-10 w-10 text-[var(--muted)]" />
                  <p className="text-sm font-medium">No local PDF attached to "{selected?.title ?? "this record"}" yet.</p>
                  <p className="max-w-md text-xs text-[var(--muted)]">
                    Attach a local PDF file to read it right here inside the browser—stored 100% locally in your browser's IndexedDB vault (never uploaded to any server).
                  </p>
                  {selected && (
                    <label className="cursor-pointer rounded-md bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90">
                      Attach Local PDF…
                      <input
                        type="file"
                        accept="application/pdf"
                        className="hidden"
                        onChange={e => {
                          const f = e.target.files?.[0];
                          if (f) attachLocalPDF(selected, f);
                        }}
                      />
                    </label>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right Research Inspector */}
      {selected && (
        <aside className="hidden w-80 shrink-0 overflow-y-auto bg-[var(--surface)] p-4 lg:block">
          <div className="mb-3 flex items-start justify-between gap-2">
            <span className="rounded bg-[var(--accent)]/12 px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--accent)]">
              \cite{"{"}
              {selected.citekey}
              {"}"}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => onUpdatePub({ ...selected, isFavorite: !selected.isFavorite })}
                className="rounded p-1 hover:bg-[var(--surface-alt)]"
                title="Toggle Favorite"
              >
                <Star className={`h-3.5 w-3.5 ${selected.isFavorite ? "fill-amber-400 text-amber-500" : "text-[var(--muted)]"}`} />
              </button>
              <button
                onClick={() => onUpdatePub({ ...selected, inReadingQueue: !selected.inReadingQueue })}
                className="rounded p-1 hover:bg-[var(--surface-alt)]"
                title="Toggle Reading Queue"
              >
                <Bookmark className={`h-3.5 w-3.5 ${selected.inReadingQueue ? "fill-[var(--accent)] text-[var(--accent)]" : "text-[var(--muted)]"}`} />
              </button>
              <button
                onClick={() => onDeletePub(selected.id)}
                className="rounded p-1 text-[var(--muted)] hover:bg-red-500/10 hover:text-red-500"
                title="Delete Paper"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <h2 className="font-serif-editorial text-base font-semibold leading-snug">{selected.title}</h2>
          <p className="mt-1 text-xs text-[var(--muted)]">{selected.authors}</p>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            {selected.venue || "Unspecified venue"} · {selected.year ?? "n.d."}
          </p>

          <div className="mt-3 flex flex-wrap gap-1.5">
            <button
              onClick={() => copyText(`\\cite{${selected.citekey}}`, "\\cite command")}
              className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-2 py-1 text-[11px] hover:bg-[var(--surface-alt)]"
            >
              <Copy className="h-3 w-3" /> \cite
            </button>
            <button
              onClick={() => copyText(exportBibTeX([selected]), "BibTeX")}
              className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-2 py-1 text-[11px] hover:bg-[var(--surface-alt)]"
            >
              <Copy className="h-3 w-3" /> BibTeX
            </button>
            {selected.doi && (
              <a
                href={`https://doi.org/${selected.doi}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-2 py-1 text-[11px] text-[var(--accent)] hover:bg-[var(--surface-alt)]"
              >
                <ExternalLink className="h-3 w-3" /> DOI
              </a>
            )}
            <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-[var(--border)] px-2 py-1 text-[11px] hover:bg-[var(--surface-alt)]">
              <Upload className="h-3 w-3" /> {selected.hasLocalPDF ? "Replace PDF" : "Attach PDF"}
              <input
                type="file"
                accept="application/pdf"
                className="hidden"
                onChange={e => {
                  const f = e.target.files?.[0];
                  if (f) attachLocalPDF(selected, f);
                }}
              />
            </label>
          </div>

          {selected.abstractText && (
            <div className="mt-4">
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Abstract</h3>
              <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">{selected.abstractText}</p>
            </div>
          )}

          <div className="mt-4 space-y-2 border-t border-[var(--border)] pt-3">
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Evidence Matrix</h3>
            {(
              [
                ["researchQuestion", "Research Question"],
                ["method", "Method"],
                ["datasetOrCohort", "Dataset / Cohort"],
                ["keyResult", "Key Result"],
                ["limitations", "Limitations"],
              ] as const
            ).map(([field, label]) => (
              <div key={field}>
                <label className="text-[10px] font-medium text-[var(--muted)]">{label}</label>
                <input
                  value={selected.evidence[field]}
                  onChange={e =>
                    onUpdatePub({
                      ...selected,
                      evidence: { ...selected.evidence, [field]: e.target.value },
                    })
                  }
                  className="mt-0.5 w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs outline-none focus:border-[var(--accent)]"
                />
              </div>
            ))}
          </div>

          <div className="mt-4 border-t border-[var(--border)] pt-3">
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Research Notes</h3>
            <textarea
              value={selected.notes}
              onChange={e => onUpdatePub({ ...selected, notes: e.target.value })}
              rows={4}
              placeholder="Markdown observations, critiques, replication notes…"
              className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--bg)] p-2 text-xs outline-none focus:border-[var(--accent)]"
            />
          </div>
        </aside>
      )}
    </div>
  );
}
