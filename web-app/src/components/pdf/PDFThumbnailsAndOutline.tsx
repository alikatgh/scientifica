// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Left collapsible PDF navigation sidebar: Page Thumbnails, Embedded Outline (TOC) & Persistent Bookmarks.

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { Bookmark, BookOpen, Grid2X2, ListTree, Plus, Trash2, X } from "lucide-react";
import type { PdfBookmark } from "./pdfAnnotations";
import type { OutlineNode } from "./pdfTypes";

interface PDFThumbnailsAndOutlineProps {
  doc: PDFDocumentProxy;
  numPages: number;
  currentPage: number;
  outline: OutlineNode[];
  bookmarks: PdfBookmark[];
  rotation: number;
  onSelectPage: (page: number) => void;
  onAddBookmark: (page: number, label: string) => void;
  onDeleteBookmark: (id: string) => void;
  onClose: () => void;
}

function LazyThumbnail({
  doc,
  pageNumber,
  active,
  rotation,
  onClick,
}: {
  doc: PDFDocumentProxy;
  pageNumber: number;
  active: boolean;
  rotation: number;
  onClick: () => void;
}) {
  const containerRef = useRef<HTMLButtonElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [inView, setInView] = useState(pageNumber <= 8);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || inView) return;
    const obs = new IntersectionObserver(
      entries => {
        if (entries.some(e => e.isIntersecting)) {
          setInView(true);
          obs.disconnect();
        }
      },
      { rootMargin: "240px 0px" }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [inView]);

  useEffect(() => {
    if (!inView) return;
    let cancelled = false;
    let task: RenderTask | null = null;
    (async () => {
      try {
        const page = await doc.getPage(pageNumber);
        if (cancelled) return;
        const baseVp = page.getViewport({ scale: 1, rotation });
        const thumbScale = Math.min(136 / baseVp.width, 0.35);
        const vp = page.getViewport({ scale: thumbScale, rotation });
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
        // ignore cancellation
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
  }, [doc, pageNumber, rotation, inView]);

  return (
    <button
      ref={containerRef}
      type="button"
      onClick={onClick}
      className={`group flex w-full flex-col items-center rounded border p-2 transition-colors ${
        active
          ? "border-[var(--accent)] bg-[var(--accent-subtle)]"
          : "border-transparent hover:border-[var(--border)] hover:bg-[var(--surface-alt)]"
      }`}
    >
      <div className="flex min-h-[140px] items-center justify-center overflow-hidden border border-[var(--border)] bg-white">
        <canvas ref={canvasRef} className="block" />
      </div>
      <span
        className={`mt-1.5 font-mono text-[10.5px] tabular-nums ${
          active ? "font-semibold text-[var(--accent)]" : "text-[var(--muted)]"
        }`}
      >
        {pageNumber}
      </span>
    </button>
  );
}

function OutlineTree({
  nodes,
  depth,
  onSelectPage,
}: {
  nodes: OutlineNode[];
  depth: number;
  onSelectPage: (page: number) => void;
}) {
  return (
    <div className="space-y-0.5">
      {nodes.map(node => (
        <div key={node.id}>
          <button
            type="button"
            disabled={node.pageNumber === null}
            onClick={() => node.pageNumber && onSelectPage(node.pageNumber)}
            style={{ paddingLeft: `${8 + depth * 12}px` }}
            className="flex w-full items-start justify-between gap-2 rounded py-1.5 pr-2 text-left text-[11.5px] leading-snug text-[var(--ink)] hover:bg-[var(--surface-alt)] disabled:opacity-50"
          >
            <span className="line-clamp-2">{node.title}</span>
            {node.pageNumber !== null && (
              <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-[var(--muted)]">
                {node.pageNumber}
              </span>
            )}
          </button>
          {node.children.length > 0 && (
            <OutlineTree nodes={node.children} depth={depth + 1} onSelectPage={onSelectPage} />
          )}
        </div>
      ))}
    </div>
  );
}

export function PDFThumbnailsAndOutline({
  doc,
  numPages,
  currentPage,
  outline,
  bookmarks,
  rotation,
  onSelectPage,
  onAddBookmark,
  onDeleteBookmark,
  onClose,
}: PDFThumbnailsAndOutlineProps) {
  const [tab, setTab] = useState<"thumbs" | "outline" | "bookmarks">(
    outline.length > 0 ? "outline" : "thumbs"
  );
  const [bmLabel, setBmLabel] = useState("");

  return (
    <aside className="flex w-[216px] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--bg)]">
      <div className="flex items-center justify-between gap-1 border-b border-[var(--border)] bg-[var(--surface-alt)] px-1.5 py-1.5">
        <div className="flex items-center gap-0.5 font-mono text-[10px]">
          <button
            type="button"
            onClick={() => setTab("thumbs")}
            className={`inline-flex items-center gap-1 rounded px-1.5 py-1 font-medium ${
              tab === "thumbs"
                ? "border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                : "text-[var(--muted)] hover:text-[var(--ink)]"
            }`}
          >
            <Grid2X2 className="h-3 w-3" />
            <span>Pages</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("outline")}
            className={`inline-flex items-center gap-1 rounded px-1.5 py-1 font-medium ${
              tab === "outline"
                ? "border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                : "text-[var(--muted)] hover:text-[var(--ink)]"
            }`}
          >
            <ListTree className="h-3 w-3" />
            <span>TOC</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("bookmarks")}
            className={`inline-flex items-center gap-1 rounded px-1.5 py-1 font-medium ${
              tab === "bookmarks"
                ? "border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                : "text-[var(--muted)] hover:text-[var(--ink)]"
            }`}
          >
            <Bookmark className="h-3 w-3" />
            <span>{bookmarks.length}</span>
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Close pages sidebar"
          aria-label="Close pages sidebar"
          className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--bg)] hover:text-[var(--ink)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {tab === "thumbs" ? (
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2">
          {Array.from({ length: numPages }, (_, i) => i + 1).map(p => (
            <LazyThumbnail
              key={p}
              doc={doc}
              pageNumber={p}
              active={p === currentPage}
              rotation={rotation}
              onClick={() => onSelectPage(p)}
            />
          ))}
        </div>
      ) : tab === "outline" ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {outline.length === 0 ? (
            <div className="rounded border border-dashed border-[var(--border)] p-4 text-center text-[11px] text-[var(--muted)]">
              <BookOpen className="mx-auto mb-1.5 h-4 w-4 text-[var(--muted)]" />
              No embedded outline in this PDF. Use <strong>Pages</strong>, <strong>Bookmarks</strong>, or{" "}
              <strong>Panel &rarr; Audit</strong>.
            </div>
          ) : (
            <OutlineTree nodes={outline} depth={0} onSelectPage={onSelectPage} />
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <form
            onSubmit={e => {
              e.preventDefault();
              onAddBookmark(currentPage, bmLabel.trim() || `Page ${currentPage}`);
              setBmLabel("");
            }}
            className="space-y-1.5 border-b border-[var(--border)] p-2"
          >
            <input
              value={bmLabel}
              onChange={e => setBmLabel(e.target.value)}
              placeholder={`Label for p. ${currentPage}…`}
              className="h-7 w-full rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
            />
            <button
              type="submit"
              className="inline-flex h-7 w-full items-center justify-center gap-1 rounded bg-[var(--accent)] px-2 font-mono text-[10.5px] font-medium text-white hover:bg-[var(--accent-hover)]"
            >
              <Plus className="h-3 w-3" />
              <span>Bookmark p. {currentPage}</span>
            </button>
          </form>
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
            {bookmarks.length === 0 ? (
              <p className="p-3 text-center text-[11px] text-[var(--muted)]">
                No page bookmarks yet.
              </p>
            ) : (
              bookmarks.map(bm => (
                <div
                  key={bm.id}
                  className="group flex items-center justify-between gap-1 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2 py-1.5 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => onSelectPage(bm.page)}
                    className="min-w-0 flex-1 truncate text-left text-[11.5px] text-[var(--ink)] hover:text-[var(--accent)]"
                  >
                    <span className="mr-1.5 font-mono text-[10.5px] font-semibold text-[var(--accent)]">
                      p.{bm.page}
                    </span>
                    {bm.label}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteBookmark(bm.id)}
                    aria-label="Delete bookmark"
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--muted)] hover:text-[var(--danger)]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
