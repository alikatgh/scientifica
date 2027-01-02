// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Native Scientific File Studio — Dedicated offline viewers for .ipynb, .csv/.tsv,
// .fasta/.fastq, .pdb/.cif (interactive rotatable 3D backbone), .sdf/.mol (2D chemical SVG),
// and .tex/.qmd/.typ/.md manuscripts (live statcheck & double-blind audit).

import { useMemo, useState } from "react";
import {
  Atom,
  BookOpen,
  Code2,
  Copy,
  Dna,
  Download,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  FolderOpen,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import type { ParsedScientificFile } from "../engines/scientificFiles";
import { downloadTextFile } from "../services/storage";

interface ScientificFileStudioProps {
  file: ParsedScientificFile;
  onClose?: () => void;
  onOpenAnotherFile?: () => void;
  onToast: (msg: string) => void;
}

const CHAIN_COLORS = ["#0265dc", "#007a4d", "#ae5900", "#d7373f", "#7a3ff2", "#0f7a8a"];

function elementColor(el: string): string {
  switch (el.toUpperCase()) {
    case "O":
      return "#c82829";
    case "N":
      return "#0265dc";
    case "S":
      return "#9a6700";
    case "P":
      return "#c25900";
    case "F":
    case "CL":
      return "#1f5f3b";
    case "BR":
      return "#7f1d1d";
    default:
      return "var(--ink)";
  }
}

function baseColor(ch: string): string {
  switch (ch) {
    case "A":
      return "#1f5f3b";
    case "T":
    case "U":
      return "#8a2c2c";
    case "G":
      return "#8a5a1e";
    case "C":
      return "#0265dc";
    default:
      return "var(--muted)";
  }
}

export function ScientificFileStudio({
  file,
  onClose,
  onOpenAnotherFile,
  onToast,
}: ScientificFileStudioProps) {
  const [tableFilter, setTableFilter] = useState("");
  const [sortCol, setSortCol] = useState<number | null>(null);
  const [sortAsc, setSortAsc] = useState(true);
  const [rotY, setRotY] = useState(0.55);
  const [rotX, setRotX] = useState(0.32);
  const [dragging3d, setDragging3d] = useState<{ x: number; y: number; rx: number; ry: number } | null>(null);
  const [showRevComp, setShowRevComp] = useState(false);

  const filteredTableRows = useMemo(() => {
    if (!file.tabular) return [];
    const q = tableFilter.trim().toLowerCase();
    let rows = q
      ? file.tabular.rows.filter(r => r.some(cell => cell.toLowerCase().includes(q)))
      : file.tabular.rows;
    if (sortCol !== null) {
      rows = [...rows].sort((a, b) => {
        const av = a[sortCol] ?? "";
        const bv = b[sortCol] ?? "";
        const na = Number(av);
        const nb = Number(bv);
        const cmp =
          av !== "" && bv !== "" && Number.isFinite(na) && Number.isFinite(nb)
            ? na - nb
            : av.localeCompare(bv);
        return sortAsc ? cmp : -cmp;
      });
    }
    return rows.slice(0, 200);
  }, [file.tabular, tableFilter, sortCol, sortAsc]);

  const projectedBackbone = useMemo(() => {
    const pts = file.structure?.backbonePoints ?? [];
    if (pts.length === 0) return null;
    let cx = 0, cy = 0, cz = 0;
    for (const p of pts) {
      cx += p.x;
      cy += p.y;
      cz += p.z;
    }
    cx /= pts.length;
    cy /= pts.length;
    cz /= pts.length;

    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);
    const cosX = Math.cos(rotX);
    const sinX = Math.sin(rotX);

    const projected = pts.map(p => {
      const dx = p.x - cx;
      const dy = p.y - cy;
      const dz = p.z - cz;
      const x1 = dx * cosY + dz * sinY;
      const z1 = -dx * sinY + dz * cosY;
      const y2 = dy * cosX - z1 * sinX;
      const z2 = dy * sinX + z1 * cosX;
      return { x: x1, y: y2, z: z2, chain: p.chain };
    });

    const maxExtent = Math.max(
      1,
      ...projected.map(p => Math.max(Math.abs(p.x), Math.abs(p.y)))
    );
    const scale = 120 / maxExtent;
    const byChain = new Map<string, Array<{ sx: number; sy: number }>>();
    for (const p of projected) {
      const arr = byChain.get(p.chain) ?? [];
      arr.push({ sx: 180 + p.x * scale, sy: 140 - p.y * scale });
      byChain.set(p.chain, arr);
    }
    return Array.from(byChain.entries());
  }, [file.structure, rotX, rotY]);

  const kindIcon =
    file.kind === "tabular" ? (
      <FileSpreadsheet className="h-4 w-4 text-[var(--accent)]" />
    ) : file.kind === "notebook" ? (
      <Code2 className="h-4 w-4 text-[var(--accent)]" />
    ) : file.kind === "fasta" || file.kind === "fastq" ? (
      <Dna className="h-4 w-4 text-[var(--accent)]" />
    ) : file.kind === "pdb" || file.kind === "cif" ? (
      <Atom className="h-4 w-4 text-[var(--accent)]" />
    ) : file.kind === "chemistry" ? (
      <FlaskConical className="h-4 w-4 text-[var(--accent)]" />
    ) : (
      <FileText className="h-4 w-4 text-[var(--accent)]" />
    );

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg)] text-[var(--ink)]">
      {/* Calm Native Scientific File Bar */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg)] px-3">
        <div className="flex min-w-0 items-center gap-2">
          {kindIcon}
          <span className="truncate font-serif text-[13.5px] font-semibold text-[var(--ink)]">
            {file.filename}
          </span>
          <span className="hidden rounded bg-[var(--surface-alt)] px-1.5 py-0.5 font-mono text-[10.5px] uppercase text-[var(--muted)] sm:inline">
            .{file.extension || "file"}
          </span>
          <span className="hidden truncate font-mono text-[11px] text-[var(--muted)] lg:inline">
            {file.summary}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {file.rawText && (
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(file.rawText ?? "");
                onToast(`Copied ${file.filename} contents to clipboard.`);
              }}
              className="inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            >
              <Copy className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Copy</span>
            </button>
          )}
          {file.notebook && (
            <button
              type="button"
              onClick={() => {
                const md = file.notebook!.cells
                  .map(c =>
                    c.cellType === "markdown"
                      ? c.source
                      : `\`\`\`${file.notebook!.language}\n${c.source}\n\`\`\``
                  )
                  .join("\n\n");
                downloadTextFile(`${file.filename.replace(/\.ipynb$/i, "")}.md`, md, "text/markdown");
                onToast("Exported Jupyter notebook to Markdown (.md).");
              }}
              className="inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Export .md</span>
            </button>
          )}
          {onOpenAnotherFile && (
            <button
              type="button"
              onClick={onOpenAnotherFile}
              className="inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent-subtle)]"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Open File</span>
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close scientific file tab"
              className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Format-Specific Native Scientific Viewer */}
      <div className="min-h-0 flex-1 overflow-auto p-4 sm:p-5">
        {/* 1. CSV / TSV Tabular Scientific Data */}
        {file.tabular && (
          <div className="mx-auto max-w-6xl space-y-4">
            {file.tabular.numericSummaries.length > 0 && (
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {file.tabular.numericSummaries.map(ns => (
                  <div
                    key={ns.column}
                    className="rounded border border-[var(--border)] bg-[var(--surface-alt)]/55 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-xs font-semibold text-[var(--ink)]">
                        {ns.column}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(ns.values.join(", "));
                          onToast(`Copied ${ns.n} numeric values from '${ns.column}' for Biostatistics.`);
                        }}
                        className="rounded px-1.5 py-0.5 font-mono text-[10px] text-[var(--accent)] hover:bg-[var(--accent-subtle)]"
                      >
                        Copy values
                      </button>
                    </div>
                    <div className="mt-1.5 grid grid-cols-3 gap-1 font-mono text-[11px] tabular-nums text-[var(--muted)]">
                      <div>
                        Mean <span className="font-semibold text-[var(--ink)]">{ns.mean.toFixed(3)}</span>
                      </div>
                      <div>
                        SD <span className="font-semibold text-[var(--ink)]">{ns.sd.toFixed(3)}</span>
                      </div>
                      <div>
                        N <span className="font-semibold text-[var(--ink)]">{ns.n}</span>
                      </div>
                      <div>
                        Med <span className="text-[var(--ink)]">{ns.median.toFixed(3)}</span>
                      </div>
                      <div>
                        IQR <span className="text-[var(--ink)]">{ns.iqr.toFixed(3)}</span>
                      </div>
                      <div>
                        [{ns.min.toFixed(2)}, {ns.max.toFixed(2)}]
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                <input
                  value={tableFilter}
                  onChange={e => setTableFilter(e.target.value)}
                  placeholder="Filter rows…"
                  className="h-8 w-60 rounded border border-[var(--border)] bg-[var(--bg)] pl-8 pr-2.5 text-xs outline-none focus:border-[var(--accent)]"
                />
              </div>
              <span className="font-mono text-[11px] text-[var(--muted)]">
                Showing {filteredTableRows.length} of {file.tabular.rowCount} rows · Delimiter:{" "}
                {file.tabular.delimiter}
              </span>
            </div>

            <div className="overflow-x-auto rounded border border-[var(--border)]">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr>
                    <th className="w-10 px-2.5 py-2 font-mono text-[10.5px] text-[var(--muted)]">#</th>
                    {file.tabular.headers.map((h, idx) => (
                      <th key={`${h}-${idx}`} className="px-2.5 py-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (sortCol === idx) setSortAsc(a => !a);
                            else {
                              setSortCol(idx);
                              setSortAsc(true);
                            }
                          }}
                          className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[var(--ink)] hover:text-[var(--accent)]"
                        >
                          <span>{h || `col_${idx + 1}`}</span>
                          {sortCol === idx && <span>{sortAsc ? "↑" : "↓"}</span>}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredTableRows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-[var(--surface-alt)]/55">
                      <td className="px-2.5 py-1.5 font-mono text-[10.5px] tabular-nums text-[var(--muted)]">
                        {rIdx + 1}
                      </td>
                      {file.tabular!.headers.map((_, cIdx) => (
                        <td
                          key={cIdx}
                          className="max-w-[240px] truncate px-2.5 py-1.5 font-mono text-[11.5px] tabular-nums text-[var(--ink)]"
                        >
                          {row[cIdx] ?? ""}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 2. Jupyter Notebook (.ipynb) */}
        {file.notebook && (
          <div className="mx-auto max-w-4xl space-y-3">
            <div className="flex flex-wrap items-center gap-2 rounded border border-[var(--border)] bg-[var(--surface-alt)]/60 px-3 py-2 font-mono text-[11px] text-[var(--muted)]">
              <span className="font-semibold text-[var(--ink)]">{file.notebook.kernelName}</span>
              <span>·</span>
              <span>nbformat v{file.notebook.nbformat}</span>
              <span>·</span>
              <span>{file.notebook.codeCells} code</span>
              <span>·</span>
              <span>{file.notebook.markdownCells} markdown</span>
            </div>

            {file.notebook.cells.map(cell => (
              <div
                key={cell.index}
                className="overflow-hidden rounded border border-[var(--border)] bg-[var(--surface)]"
              >
                <div className="flex items-center justify-between border-b border-[var(--border)]/70 bg-[var(--surface-alt)]/55 px-3 py-1 font-mono text-[10.5px] text-[var(--muted)]">
                  <span>
                    {cell.cellType === "code"
                      ? `In [${cell.executionCount ?? " "}]`
                      : cell.cellType.toUpperCase()}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(cell.source);
                      onToast(`Copied cell #${cell.index + 1}.`);
                    }}
                    className="hover:text-[var(--ink)]"
                  >
                    Copy
                  </button>
                </div>
                {cell.cellType === "markdown" ? (
                  <div className="whitespace-pre-wrap px-4 py-3 font-serif text-[13.5px] leading-relaxed text-[var(--ink)]">
                    {cell.source}
                  </div>
                ) : (
                  <pre className="m-0 overflow-x-auto border-0 bg-[var(--bg-code)] px-4 py-3 font-mono text-[12px] leading-relaxed text-[var(--ink)]">
                    {cell.source}
                  </pre>
                )}
                {cell.outputs.length > 0 && (
                  <div className="space-y-2 border-t border-[var(--border)] bg-[var(--bg)] px-4 py-2.5">
                    {cell.outputs.map((out, oi) =>
                      out.kind === "image" ? (
                        <img
                          key={oi}
                          src={out.content}
                          alt={`Cell ${cell.index + 1} plot`}
                          className="max-h-[420px] rounded border border-[var(--border)] bg-white"
                        />
                      ) : out.kind === "error" ? (
                        <pre
                          key={oi}
                          className="m-0 overflow-x-auto border-[var(--danger)]/40 bg-[var(--danger-subtle)] p-2 font-mono text-[11px] text-[var(--danger)]"
                        >
                          {out.content}
                        </pre>
                      ) : (
                        <pre
                          key={oi}
                          className="m-0 overflow-x-auto border-0 bg-transparent p-0 font-mono text-[11.5px] text-[var(--ink-2)]"
                        >
                          {out.content}
                        </pre>
                      )
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* 3. Bioinformatics FASTA / FASTQ */}
        {file.sequences && (
          <div className="mx-auto max-w-5xl space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs text-[var(--muted)]">
                {file.sequences.length} sequence record(s)
              </span>
              <button
                type="button"
                onClick={() => setShowRevComp(v => !v)}
                className={`rounded border px-2.5 py-1 font-mono text-[11px] ${
                  showRevComp
                    ? "border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent)]"
                    : "border-[var(--border)] text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                }`}
              >
                {showRevComp ? "Showing Reverse Complement" : "Toggle Reverse Complement"}
              </button>
            </div>
            {file.sequences.slice(0, 60).map((rec, idx) => {
              const shown = showRevComp && rec.reverseComplement ? rec.reverseComplement : rec.sequence;
              return (
                <div key={`${rec.id}-${idx}`} className="rounded border border-[var(--border)] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs font-semibold text-[var(--ink)]">&gt;{rec.id}</span>
                      {rec.description && (
                        <span className="ml-2 text-xs text-[var(--muted)]">{rec.description}</span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10.5px] tabular-nums">
                      <span className="rounded bg-[var(--accent-subtle)] px-1.5 py-0.5 font-semibold text-[var(--accent)]">
                        {rec.alphabet}
                      </span>
                      <span className="rounded bg-[var(--surface-alt)] px-1.5 py-0.5">
                        {rec.length.toLocaleString()} {rec.alphabet === "Protein" ? "aa" : "bp"}
                      </span>
                      {rec.gcPercent !== undefined && (
                        <span className="rounded bg-[var(--surface-alt)] px-1.5 py-0.5">
                          GC {rec.gcPercent.toFixed(1)}%
                        </span>
                      )}
                      {rec.tmCelsius !== undefined && (
                        <span className="rounded bg-[var(--surface-alt)] px-1.5 py-0.5">
                          Tm {rec.tmCelsius.toFixed(1)} °C
                        </span>
                      )}
                      {rec.meanPhred !== undefined && (
                        <span className="rounded bg-[var(--ok-subtle)] px-1.5 py-0.5 text-[var(--ok)]">
                          Q̄ {rec.meanPhred.toFixed(1)} (Q30 {rec.q30Percent?.toFixed(0)}%)
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="mt-2.5 max-h-40 overflow-auto rounded bg-[var(--bg-code)] p-2.5 font-mono text-[11.5px] leading-relaxed break-all tracking-wider">
                    {rec.alphabet === "DNA" || rec.alphabet === "RNA"
                      ? Array.from(shown.slice(0, 1200)).map((ch, ci) => (
                          <span key={ci} style={{ color: baseColor(ch) }}>
                            {ch}
                          </span>
                        ))
                      : shown.slice(0, 1200)}
                    {shown.length > 1200 && (
                      <span className="text-[var(--muted)]"> … (+{shown.length - 1200} more)</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* 4. PDB / mmCIF Macromolecular Structure (with interactive rotatable 3D C-alpha backbone SVG) */}
        {file.structure && (
          <div className="mx-auto grid max-w-5xl gap-4 lg:grid-cols-[1fr_320px]">
            <div className="flex flex-col rounded border border-[var(--border)] bg-[var(--surface-alt)]/40 p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-mono text-[11px] font-semibold text-[var(--ink)]">
                  Interactive 3D Cα Backbone Projection (drag to rotate)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setRotX(0.32);
                    setRotY(0.55);
                  }}
                  className="font-mono text-[10.5px] text-[var(--accent)] hover:underline"
                >
                  Reset View
                </button>
              </div>
              {projectedBackbone && projectedBackbone.length > 0 ? (
                <svg
                  viewBox="0 0 360 280"
                  className="h-[340px] w-full cursor-grab rounded border border-[var(--border)] bg-[var(--bg)] active:cursor-grabbing"
                  onMouseDown={e => setDragging3d({ x: e.clientX, y: e.clientY, rx: rotX, ry: rotY })}
                  onMouseMove={e => {
                    if (!dragging3d) return;
                    setRotY(dragging3d.ry + (e.clientX - dragging3d.x) * 0.01);
                    setRotX(dragging3d.rx + (e.clientY - dragging3d.y) * 0.01);
                  }}
                  onMouseUp={() => setDragging3d(null)}
                  onMouseLeave={() => setDragging3d(null)}
                >
                  {projectedBackbone.map(([chain, pts], ci) => (
                    <polyline
                      key={chain}
                      fill="none"
                      stroke={CHAIN_COLORS[ci % CHAIN_COLORS.length]}
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={pts.map(p => `${p.sx.toFixed(1)},${p.sy.toFixed(1)}`).join(" ")}
                    />
                  ))}
                </svg>
              ) : (
                <div className="flex h-[260px] items-center justify-center rounded border border-dashed border-[var(--border)] text-xs text-[var(--muted)]">
                  No Cα backbone coordinates present in this structure record.
                </div>
              )}
            </div>

            <div className="space-y-3 rounded border border-[var(--border)] p-4 text-xs">
              <h3 className="font-serif text-sm font-semibold text-[var(--ink)]">{file.structure.title}</h3>
              <dl className="space-y-1.5 font-mono text-[11px]">
                <div className="flex justify-between">
                  <dt className="text-[var(--muted)]">Method</dt>
                  <dd className="text-right font-medium text-[var(--ink)]">{file.structure.method}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--muted)]">Resolution</dt>
                  <dd className="font-medium text-[var(--ink)]">
                    {file.structure.resolutionAngstrom ? `${file.structure.resolutionAngstrom.toFixed(2)} Å` : "n/a"}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--muted)]">Atoms / Residues</dt>
                  <dd className="tabular-nums text-[var(--ink)]">
                    {file.structure.atomCount.toLocaleString()} / {file.structure.residueCount.toLocaleString()}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--muted)]">Chains</dt>
                  <dd className="text-[var(--ink)]">{file.structure.chains.join(", ") || "—"}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--muted)]">Helices / Sheets</dt>
                  <dd className="tabular-nums text-[var(--ink)]">
                    {file.structure.helixCount} / {file.structure.sheetCount}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--muted)]">Ligands (HETATM)</dt>
                  <dd className="text-right text-[var(--accent)]">
                    {file.structure.ligands.join(", ") || "None"}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        )}

        {/* 5. Chemistry SDF / MOL (2D Vector Structure Renderer + Exact IUPAC MW) */}
        {file.molecules && (
          <div className="mx-auto grid max-w-5xl gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {file.molecules.slice(0, 30).map((mol, idx) => {
              const xs = mol.atoms.map(a => a.x);
              const ys = mol.atoms.map(a => a.y);
              const minX = Math.min(...xs, 0);
              const maxX = Math.max(...xs, 1);
              const minY = Math.min(...ys, 0);
              const maxY = Math.max(...ys, 1);
              const span = Math.max(maxX - minX, maxY - minY, 1);
              const mapPt = (x: number, y: number) => ({
                sx: 35 + ((x - minX) / span) * 190,
                sy: 155 - ((y - minY) / span) * 120,
              });
              return (
                <div key={idx} className="rounded border border-[var(--border)] p-3.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <h4 className="truncate font-serif text-sm font-semibold text-[var(--ink)]">{mol.name}</h4>
                    <span className="font-mono text-xs font-semibold text-[var(--accent)]">{mol.formula}</span>
                  </div>
                  <div className="mt-1 font-mono text-[10.5px] text-[var(--muted)]">
                    {mol.atoms.length} atoms · {mol.bonds.length} bonds
                    {mol.molarMass ? ` · MW ${mol.molarMass.toFixed(3)} g/mol` : ""}
                  </div>
                  <svg viewBox="0 0 260 190" className="mt-2.5 h-44 w-full rounded bg-[var(--surface-alt)]/50">
                    {mol.bonds.map((b, bi) => {
                      const p1 = mapPt(mol.atoms[b.from].x, mol.atoms[b.from].y);
                      const p2 = mapPt(mol.atoms[b.to].x, mol.atoms[b.to].y);
                      const dx = p2.sx - p1.sx;
                      const dy = p2.sy - p1.sy;
                      const len = Math.hypot(dx, dy) || 1;
                      const nx = (-dy / len) * 2.5;
                      const ny = (dx / len) * 2.5;
                      return (
                        <g key={bi}>
                          <line
                            x1={p1.sx}
                            y1={p1.sy}
                            x2={p2.sx}
                            y2={p2.sy}
                            stroke="var(--ink-2)"
                            strokeWidth={1.6}
                          />
                          {b.order >= 2 && (
                            <line
                              x1={p1.sx + nx}
                              y1={p1.sy + ny}
                              x2={p2.sx + nx}
                              y2={p2.sy + ny}
                              stroke="var(--ink-2)"
                              strokeWidth={1.3}
                            />
                          )}
                          {b.order >= 3 && (
                            <line
                              x1={p1.sx - nx}
                              y1={p1.sy - ny}
                              x2={p2.sx - nx}
                              y2={p2.sy - ny}
                              stroke="var(--ink-2)"
                              strokeWidth={1.3}
                            />
                          )}
                        </g>
                      );
                    })}
                    {mol.atoms.map((a, ai) => {
                      const p = mapPt(a.x, a.y);
                      return (
                        <g key={ai}>
                          <circle cx={p.sx} cy={p.sy} r={9} fill="var(--bg)" />
                          <text
                            x={p.sx}
                            y={p.sy + 3.5}
                            textAnchor="middle"
                            fontSize="10"
                            fontFamily="var(--font-mono)"
                            fontWeight="600"
                            fill={elementColor(a.element)}
                          >
                            {a.element}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              );
            })}
          </div>
        )}

        {/* 6. Manuscript (.tex, .qmd, .rmd, .typ, .md) with Live statcheck & Double-Blind Audit */}
        {file.manuscript && (
          <div className="mx-auto grid max-w-5xl gap-4 lg:grid-cols-[1fr_280px]">
            <pre className="m-0 max-h-[75vh] overflow-auto rounded border border-[var(--border)] bg-[var(--bg-code)] p-4 font-mono text-[12px] leading-relaxed text-[var(--ink)]">
              {file.manuscript.rawText}
            </pre>
            <div className="space-y-3 rounded border border-[var(--border)] p-3.5 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-[var(--ink)]">
                <BookOpen className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Manuscript Diagnostics</span>
              </div>
              <div className="space-y-1.5 font-mono text-[11px]">
                <div className="flex justify-between">
                  <span className="text-[var(--muted)]">Words / Lines</span>
                  <span className="tabular-nums">
                    {file.manuscript.wordCount.toLocaleString()} / {file.manuscript.lineCount.toLocaleString()}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--muted)]">statcheck p-values</span>
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      file.manuscript.statcheckErrors > 0 ? "text-[var(--danger)]" : "text-[var(--ok)]"
                    }`}
                  >
                    {file.manuscript.statcheckErrors > 0 ? (
                      <ShieldAlert className="h-3 w-3" />
                    ) : (
                      <ShieldCheck className="h-3 w-3" />
                    )}
                    {file.manuscript.statcheckCount} ({file.manuscript.statcheckErrors} err)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--muted)]">Double-blind leaks</span>
                  <span
                    className={
                      file.manuscript.blindLeakCount > 0
                        ? "font-semibold text-[var(--warn)]"
                        : "text-[var(--ok)]"
                    }
                  >
                    {file.manuscript.blindLeakCount}
                  </span>
                </div>
              </div>

              {file.manuscript.headings.length > 0 && (
                <div className="border-t border-[var(--border)] pt-2.5">
                  <div className="font-mono text-[10.5px] font-semibold uppercase text-[var(--muted)]">
                    Outline ({file.manuscript.headings.length})
                  </div>
                  <ul className="mt-1.5 space-y-1 text-[11.5px] text-[var(--ink-2)]">
                    {file.manuscript.headings.slice(0, 20).map((h, i) => (
                      <li key={i} className="truncate">
                        {h}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {file.manuscript.citekeys.length > 0 && (
                <div className="border-t border-[var(--border)] pt-2.5">
                  <div className="font-mono text-[10.5px] font-semibold uppercase text-[var(--muted)]">
                    Citations ({file.manuscript.citekeys.length})
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {file.manuscript.citekeys.slice(0, 30).map(k => (
                      <span
                        key={k}
                        className="rounded bg-[var(--accent-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--accent)]"
                      >
                        {k}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Fallback Raw Text Viewer */}
        {!file.tabular &&
          !file.notebook &&
          !file.sequences &&
          !file.structure &&
          !file.molecules &&
          !file.manuscript && (
            <pre className="mx-auto max-w-4xl overflow-auto rounded border border-[var(--border)] bg-[var(--bg-code)] p-4 font-mono text-xs leading-relaxed">
              {file.rawText || "(Binary file)"}
            </pre>
          )}
      </div>
    </div>
  );
}
