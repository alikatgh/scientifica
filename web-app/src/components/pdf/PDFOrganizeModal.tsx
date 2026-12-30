// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Adobe Acrobat Pro-style Organize Pages Studio:
// Rotate individual pages, reorder, delete, extract selected pages, and merge additional PDFs locally.

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Download,
  FilePlus2,
  Loader2,
  RotateCw,
  Scissors,
  Trash2,
  X,
} from "lucide-react";
import { mergePdfDocuments, organizePdfPages, type PageOperation } from "./pdfExporter";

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
    let cancelled = false;
    let task: RenderTask | null = null;
    (async () => {
      try {
        const page = await doc.getPage(sourcePage);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1, rotation: rotateDelta });
        const sc = Math.min(140 / base.width, 180 / base.height, 0.35);
        const vp = page.getViewport({ scale: sc, rotation: rotateDelta });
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
    };
  }, [doc, sourcePage, rotateDelta]);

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
  onReplaceActivePDF: (file: File) => Promise<void>;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function PDFOrganizeModal({
  doc,
  pdfBlob,
  baseFilename,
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
  const mergeInputRef = useRef<HTMLInputElement | null>(null);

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

  const deleteCard = (index: number) => {
    if (cards.length <= 1) {
      onToast("Cannot delete the last remaining page.");
      return;
    }
    setCards(prev => prev.filter((_, i) => i !== index));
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
    const ops = (mode === "extract" ? cards.filter(c => c.selected) : cards).map(c => ({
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
        await onReplaceActivePDF(file);
        onToast(`Saved organized PDF (${ops.length} pages) to local vault.`);
        onClose();
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to organize PDF.");
    } finally {
      setBusy(null);
    }
  };

  const handleMergeExtraPDF = async (file: File | null | undefined) => {
    if (!file) return;
    setBusy("merge");
    try {
      const baseBytes = new Uint8Array(await pdfBlob.arrayBuffer());
      const organized = await organizePdfPages(
        baseBytes,
        cards.map(c => ({ sourcePage: c.sourcePage, rotateDelta: c.rotateDelta }))
      );
      const extraBytes = new Uint8Array(await file.arrayBuffer());
      const merged = await mergePdfDocuments([organized, extraBytes]);
      const copy = new Uint8Array(merged.byteLength);
      copy.set(merged);
      const outFile = new File([copy.buffer], baseFilename, { type: "application/pdf" });
      await onReplaceActivePDF(outFile);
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

        {/* Header & Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2.5">
          <div>
            <h2 className="font-serif text-sm font-semibold text-[var(--ink)]">
              Organize Pages · {cards.length} {cards.length === 1 ? "page" : "pages"}
            </h2>
            <p className="text-[11px] text-[var(--muted)]">
              Rotate individual pages, reorder, delete, extract subsets, or merge Supplementary Information PDFs locally.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => mergeInputRef.current?.click()}
              className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-40"
            >
              {busy === "merge" ? <Loader2 className="h-3 w-3 animate-spin" /> : <FilePlus2 className="h-3 w-3" />}
              <span>Append PDF…</span>
            </button>
            <button
              type="button"
              disabled={busy !== null || selectedCount === 0}
              onClick={() => handleBuild("extract")}
              className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-40"
            >
              <Scissors className="h-3 w-3" />
              <span>Extract ({selectedCount})</span>
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => handleBuild("download")}
              className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-40"
            >
              <Download className="h-3 w-3" />
              <span>Download .pdf</span>
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => handleBuild("replace")}
              className="inline-flex h-7 items-center gap-1 rounded bg-[var(--accent)] px-3 font-mono text-[11px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-40"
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

        {/* Visual Page Grid */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {cards.map((card, idx) => (
              <div
                key={card.uid}
                className={`flex flex-col rounded border p-2 transition-colors ${
                  card.selected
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
                      {card.sourcePage !== idx + 1 && (
                        <span className="text-[var(--muted)]"> (orig {card.sourcePage})</span>
                      )}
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
