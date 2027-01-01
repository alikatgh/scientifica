// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Adobe Acrobat Pro-style Organize Pages Studio:
// Rotate (individual/batch), reorder, delete, duplicate, insert blank pages, reverse order,
// select all/odd/even/invert, extract selected subsets, merge PDFs & remap annotations cleanly.

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Check,
  CopyPlus,
  Download,
  FilePlus,
  FilePlus2,
  Loader2,
  RotateCw,
  Scissors,
  Trash2,
  X,
} from "lucide-react";
import { mergePdfDocuments, organizePdfPages, splitPdfByRanges, type PageOperation } from "./pdfExporter";
import { parsePageRange } from "./pdfGeometry";

interface PageCardState extends PageOperation {
  uid: string;
  selected: boolean;
}

function OrganizerPageThumb({
  doc,
  sourcePage,
  rotateDelta,
}: {
  doc: PDFDocumentProxy;
  sourcePage: number;
  rotateDelta: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (sourcePage <= 0) return;
    let cancelled = false;
    let task: RenderTask | null = null;
    (async () => {
      try {
        const page = await doc.getPage(sourcePage);
        if (cancelled) return;
        // P0 FIX: Honor intrinsic page.rotate + rotateDelta so preview matches saved PDF!
        const totalRot = ((page.rotate || 0) + rotateDelta) % 360;
        const base = page.getViewport({ scale: 1, rotation: totalRot });
        const sc = Math.min(140 / base.width, 180 / base.height, 0.35);
        const vp = page.getViewport({ scale: sc, rotation: totalRot });
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.max(1, Math.floor(vp.width * dpr));
        canvas.height = Math.max(1, Math.floor(vp.height * dpr));
        canvas.style.width = `${Math.floor(vp.width)}px`;
        canvas.style.height = `${Math.floor(vp.height)}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, vp.width, vp.height);
        task = page.render({ canvasContext: ctx, viewport: vp, canvas });
        await task.promise;
      } catch {
        // ignore cancel
      }
    })();
    return () => {
      cancelled = true;
      if (task) {
        try {
          task.cancel();
        } catch {
          // ignore
        }
      }
      const c = canvasRef.current;
      if (c) {
        c.width = 0;
        c.height = 0;
      }
    };
  }, [doc, sourcePage, rotateDelta]);

  if (sourcePage <= 0) {
    return (
      <div className="flex h-[170px] items-center justify-center border border-dashed border-[var(--border-strong)] bg-white font-mono text-[10.5px] text-[var(--muted)]">
        Blank Page
      </div>
    );
  }

  return (
    <div className="flex h-[170px] items-center justify-center overflow-hidden border border-[var(--border)] bg-white">
      <canvas ref={canvasRef} className="block" />
    </div>
  );
}

interface PDFOrganizeModalProps {
  doc: PDFDocumentProxy;
  pdfBlob: Blob;
  baseFilename: string;
  detectedHeadings?: Array<{ title: string; page: number }>;
  onReplaceActivePDF: (file: File, operations?: PageOperation[]) => Promise<void>;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function PDFOrganizeModal({
  doc,
  pdfBlob,
  baseFilename,
  detectedHeadings = [],
  onReplaceActivePDF,
  onClose,
  onToast,
}: PDFOrganizeModalProps) {
  const [cards, setCards] = useState<PageCardState[]>(() =>
    Array.from({ length: doc.numPages }, (_, i) => ({
      uid: `pg-${i + 1}`,
      sourcePage: i + 1,
      rotateDelta: 0,
      selected: false,
    }))
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [rangeInput, setRangeInput] = useState("");
  const [batchSplitInput, setBatchSplitInput] = useState("");
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dropIdx, setDropIdx] = useState<number | null>(null);
  const mergeInputRef = useRef<HTMLInputElement | null>(null);

  const reorderCard = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= cards.length || to >= cards.length) return;
    setCards(prev => {
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item!);
      return next;
    });
  };

  const selectedCount = cards.filter(c => c.selected).length;

  const moveCard = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= cards.length) return;
    setCards(prev => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item!);
      return next;
    });
  };

  const rotateCard = (index: number) => {
    setCards(prev =>
      prev.map((c, i) => (i === index ? { ...c, rotateDelta: (c.rotateDelta + 90) % 360 } : c))
    );
  };

  const duplicateCard = (index: number) => {
    setCards(prev => {
      const src = prev[index]!;
      const next = [...prev];
      next.splice(index + 1, 0, {
        ...src,
        uid: `dup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        selected: false,
      });
      return next;
    });
  };

  const insertBlankPage = (atIndex?: number) => {
    const blank: PageCardState = {
      uid: `blank-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sourcePage: 0,
      rotateDelta: 0,
      selected: false,
    };
    setCards(prev => {
      const next = [...prev];
      if (atIndex !== undefined && atIndex >= 0 && atIndex <= next.length) {
        next.splice(atIndex, 0, blank);
      } else {
        next.push(blank);
      }
      return next;
    });
  };

  const deleteCard = (index: number) => {
    if (cards.length <= 1) {
      onToast("Cannot delete the last remaining page.");
      return;
    }
    setCards(prev => prev.filter((_, i) => i !== index));
  };

  const batchRotateSelected = () => {
    if (selectedCount === 0) return;
    setCards(prev =>
      prev.map(c => (c.selected ? { ...c, rotateDelta: (c.rotateDelta + 90) % 360 } : c))
    );
  };

  const triggerDownload = (bytes: Uint8Array, name: string) => {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleBuild = async (mode: "replace" | "download" | "extract") => {
    const ops: PageOperation[] = (mode === "extract" ? cards.filter(c => c.selected) : cards).map(c => ({
      sourcePage: c.sourcePage,
      rotateDelta: c.rotateDelta,
    }));
    if (ops.length === 0) {
      onToast("Select at least one page to extract.");
      return;
    }
    setBusy(mode);
    try {
      const srcBytes = new Uint8Array(await pdfBlob.arrayBuffer());
      const outBytes = await organizePdfPages(srcBytes, ops);
      const cleanStem = baseFilename.replace(/\.pdf$/i, "");
      if (mode === "extract") {
        triggerDownload(outBytes, `${cleanStem}-extracted-${ops.length}p.pdf`);
        onToast(`Extracted ${ops.length} page(s) as standalone PDF.`);
      } else if (mode === "download") {
        triggerDownload(outBytes, `${cleanStem}-organized.pdf`);
        onToast(`Exported organized PDF (${ops.length} pages).`);
      } else {
        const copy = new Uint8Array(outBytes.byteLength);
        copy.set(outBytes);
        const file = new File([copy.buffer], baseFilename, { type: "application/pdf" });
        await onReplaceActivePDF(file, ops);
        onToast(`Saved organized PDF (${ops.length} pages) and remapped annotations.`);
        onClose();
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to organize PDF.");
    } finally {
      setBusy(null);
    }
  };

  const handleSplitSelected = async () => {
    const picked = cards.filter(c => c.selected);
    const list = picked.length > 0 ? picked : cards.slice(0, 10);
    if (list.length === 0) return;
    setBusy("split");
    try {
      const srcBytes = new Uint8Array(await pdfBlob.arrayBuffer());
      const cleanStem = baseFilename.replace(/\.pdf$/i, "");
      const capped = list.slice(0, 12);
      for (let i = 0; i < capped.length; i++) {
        const c = capped[i]!;
        const single = await organizePdfPages(srcBytes, [{ sourcePage: c.sourcePage, rotateDelta: c.rotateDelta }]);
        triggerDownload(single, `${cleanStem}-page-${c.sourcePage === 0 ? `blank-${i + 1}` : c.sourcePage}.pdf`);
      }
      onToast(`Split ${capped.length} individual page PDF(s) locally.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to split PDF.");
    } finally {
      setBusy(null);
    }
  };

  const handleBatchSplitRanges = async (mode: "custom" | "headings") => {
    setBusy("split-ranges");
    try {
      const srcBytes = new Uint8Array(await pdfBlob.arrayBuffer());
      const cleanStem = baseFilename.replace(/\.pdf$/i, "");
      let specs: Array<{ label: string; pages: number[] }> = [];
      if (mode === "headings") {
        const distinct = detectedHeadings
          .filter((h, i, arr) => i === 0 || h.page > arr[i - 1]!.page)
          .slice(0, 12);
        for (let i = 0; i < distinct.length; i++) {
          const start = distinct[i]!.page;
          const end = i + 1 < distinct.length ? distinct[i + 1]!.page - 1 : doc.numPages;
          const pages = Array.from({ length: Math.max(1, end - start + 1) }, (_, k) => start + k);
          specs.push({
            label: distinct[i]!.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || `section-${i + 1}`,
            pages,
          });
        }
      } else {
        const groups = batchSplitInput.split(";").map(s => s.trim()).filter(Boolean).slice(0, 12);
        specs = groups.map((g, idx) => ({
          label: `part-${idx + 1}-${g.replace(/[^0-9-]+/g, "_")}`,
          pages: parsePageRange(g, doc.numPages),
        })).filter(s => s.pages.length > 0);
      }
      if (specs.length === 0) {
        onToast(mode === "headings" ? "Need headings on ≥2 distinct pages to split by section." : "Enter semicolon-separated ranges like 1-2; 3-5.");
        return;
      }
      const parts = await splitPdfByRanges(srcBytes, specs);
      for (const p of parts) {
        triggerDownload(p.bytes, `${cleanStem}-${p.label}.pdf`);
      }
      onToast(`Batch-split PDF into ${parts.length} section file(s) locally.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Batch range split failed.");
    } finally {
      setBusy(null);
    }
  };

  const handleMergeExtraPDF = async (file: File | null | undefined) => {
    if (!file) return;
    setBusy("merge");
    try {
      const ops: PageOperation[] = cards.map(c => ({ sourcePage: c.sourcePage, rotateDelta: c.rotateDelta }));
      const baseBytes = new Uint8Array(await pdfBlob.arrayBuffer());
      const organized = await organizePdfPages(baseBytes, ops);
      const extraBytes = new Uint8Array(await file.arrayBuffer());
      const merged = await mergePdfDocuments([organized, extraBytes]);
      const copy = new Uint8Array(merged.byteLength);
      copy.set(merged);
      const outFile = new File([copy.buffer], baseFilename, { type: "application/pdf" });
      await onReplaceActivePDF(outFile, ops);
      onToast(`Merged "${file.name}" into local PDF.`);
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not merge PDF.");
    } finally {
      setBusy(null);
      if (mergeInputRef.current) mergeInputRef.current.value = "";
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Organize PDF Pages"
    >
      <div
        className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded border border-[var(--border-strong)] bg-[var(--bg)] shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <input
          ref={mergeInputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={e => handleMergeExtraPDF(e.target.files?.[0])}
        />

        {/* Header & Primary Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2.5">
          <div>
            <h2 className="font-serif text-sm font-semibold text-[var(--ink)]">
              Organize Pages · {cards.length} {cards.length === 1 ? "page" : "pages"}
            </h2>
            <p className="text-[11px] text-[var(--muted)]">
              Rotate, reorder, duplicate, insert blank pages, extract subsets, or merge PDFs locally (annotations remap automatically).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => insertBlankPage()}
              className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10.5px] text-[var(--ink)] hover:border-[var(--accent)]"
            >
              <FilePlus className="h-3 w-3" />
              <span>Blank Page</span>
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => mergeInputRef.current?.click()}
              className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10.5px] text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-40"
            >
              {busy === "merge" ? <Loader2 className="h-3 w-3 animate-spin" /> : <FilePlus2 className="h-3 w-3" />}
              <span>Append PDF…</span>
            </button>
            <button
              type="button"
              disabled={busy !== null || selectedCount === 0}
              onClick={() => handleBuild("extract")}
              className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10.5px] text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-40"
            >
              <Scissors className="h-3 w-3" />
              <span>Extract ({selectedCount})</span>
            </button>
            <button
              type="button"
              disabled={busy !== null || selectedCount === 0}
              onClick={handleSplitSelected}
              title="Split each selected page into its own standalone 1-page PDF"
              className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10.5px] text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-40"
            >
              <span>Split ({Math.min(selectedCount, 12)})</span>
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => handleBuild("download")}
              className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[10.5px] text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-40"
            >
              <Download className="h-3 w-3" />
              <span>Download</span>
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => handleBuild("replace")}
              className="inline-flex h-7 items-center gap-1 rounded bg-[var(--accent)] px-3 font-mono text-[10.5px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-40"
            >
              {busy === "replace" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
              <span>Save to Library</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Organize Pages"
              className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--bg)] hover:text-[var(--ink)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Batch Selection & Quick Order Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-1.5 font-mono text-[10.5px]">
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 text-[var(--muted)]">Select:</span>
            <button type="button" onClick={() => setCards(p => p.map(c => ({ ...c, selected: true })))} className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 hover:border-[var(--accent)]">All</button>
            <button type="button" onClick={() => setCards(p => p.map(c => ({ ...c, selected: false })))} className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 hover:border-[var(--accent)]">None</button>
            <button type="button" onClick={() => setCards(p => p.map((c, i) => ({ ...c, selected: i % 2 === 0 })))} className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 hover:border-[var(--accent)]">Odd</button>
            <button type="button" onClick={() => setCards(p => p.map((c, i) => ({ ...c, selected: i % 2 === 1 })))} className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 hover:border-[var(--accent)]">Even</button>
            <button type="button" onClick={() => setCards(p => p.map(c => ({ ...c, selected: !c.selected })))} className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 hover:border-[var(--accent)]">Invert</button>
            <form
              onSubmit={e => {
                e.preventDefault();
                const picked = new Set(parsePageRange(rangeInput, cards.length));
                if (picked.size === 0) {
                  onToast("Enter a valid page range (e.g. 1-3, 5).");
                  return;
                }
                setCards(p => p.map((c, i) => ({ ...c, selected: picked.has(i + 1) })));
              }}
              className="ml-1 inline-flex items-center gap-1"
            >
              <input
                value={rangeInput}
                onChange={e => setRangeInput(e.target.value)}
                placeholder="Range e.g. 1-3, 5"
                aria-label="Select page range"
                className="h-6 w-28 rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 font-mono text-[10.5px] text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              />
              <button
                type="submit"
                className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 text-[var(--ink)] hover:border-[var(--accent)]"
              >
                Pick
              </button>
            </form>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <form
              onSubmit={e => {
                e.preventDefault();
                void handleBatchSplitRanges("custom");
              }}
              className="inline-flex items-center gap-1"
            >
              <input
                value={batchSplitInput}
                onChange={e => setBatchSplitInput(e.target.value)}
                placeholder="Split e.g. 1-2; 3-5"
                aria-label="Batch split range groups"
                className="h-6 w-32 rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 font-mono text-[10.5px] text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              />
              <button
                type="submit"
                disabled={busy !== null || !batchSplitInput.trim()}
                className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-40"
              >
                Split Ranges
              </button>
            </form>
            {detectedHeadings.length >= 2 && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleBatchSplitRanges("headings")}
                title="Split PDF into separate files at each detected heading page"
                className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-40"
              >
                Split by Headings
              </button>
            )}
            {selectedCount > 0 && (
              <button
                type="button"
                onClick={batchRotateSelected}
                className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[var(--ink)] hover:border-[var(--accent)]"
              >
                <RotateCw className="h-3 w-3" />
                <span>Rotate Selected ({selectedCount})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setCards(p => [...p].reverse())}
              className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[var(--ink)] hover:border-[var(--accent)]"
            >
              <ArrowLeftRight className="h-3 w-3" />
              <span>Reverse Order</span>
            </button>
          </div>
        </div>

        {/* Visual Page Grid (supports Drag-and-Drop reordering + button controls) */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {cards.map((card, idx) => (
              <div
                key={card.uid}
                draggable
                onDragStart={() => setDragIdx(idx)}
                onDragOver={e => {
                  e.preventDefault();
                  if (dropIdx !== idx) setDropIdx(idx);
                }}
                onDragLeave={() => {
                  if (dropIdx === idx) setDropIdx(null);
                }}
                onDrop={e => {
                  e.preventDefault();
                  if (dragIdx !== null) reorderCard(dragIdx, idx);
                  setDragIdx(null);
                  setDropIdx(null);
                }}
                onDragEnd={() => {
                  setDragIdx(null);
                  setDropIdx(null);
                }}
                className={`flex cursor-grab flex-col rounded border p-2 transition-colors active:cursor-grabbing ${
                  dropIdx === idx && dragIdx !== null && dragIdx !== idx
                    ? "border-2 border-[var(--accent)] ring-2 ring-[var(--accent)]/30"
                    : card.selected
                      ? "border-[var(--accent)] bg-[var(--accent-subtle)]"
                      : "border-[var(--border)] bg-[var(--surface-alt)]"
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between gap-1 font-mono text-[10.5px]">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[var(--ink)]">
                    <input
                      type="checkbox"
                      checked={card.selected}
                      onChange={e =>
                        setCards(prev =>
                          prev.map((c, i) => (i === idx ? { ...c, selected: e.target.checked } : c))
                        )
                      }
                    />
                    <span>
                      #{idx + 1}
                      {card.sourcePage === 0 ? (
                        <span className="text-[var(--accent)]"> (blank)</span>
                      ) : card.sourcePage !== idx + 1 ? (
                        <span className="text-[var(--muted)]"> (orig {card.sourcePage})</span>
                      ) : null}
                    </span>
                  </label>
                  {card.rotateDelta !== 0 && (
                    <span className="text-[10px] text-[var(--accent)]">{card.rotateDelta}°</span>
                  )}
                </div>

                <OrganizerPageThumb
                  doc={doc}
                  sourcePage={card.sourcePage}
                  rotateDelta={card.rotateDelta}
                />

                <div className="mt-2 flex items-center justify-between gap-1">
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveCard(idx, -1)}
                      title="Move Left"
                      className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-30"
                    >
                      <ArrowLeft className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === cards.length - 1}
                      onClick={() => moveCard(idx, 1)}
                      title="Move Right"
                      className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-30"
                    >
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => duplicateCard(idx)}
                      title="Duplicate page"
                      className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--accent)]"
                    >
                      <CopyPlus className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => rotateCard(idx)}
                      title="Rotate 90° clockwise"
                      className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--accent)]"
                    >
                      <RotateCw className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteCard(idx)}
                      title="Delete page"
                      className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:border-[var(--danger)] hover:text-[var(--danger)]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
