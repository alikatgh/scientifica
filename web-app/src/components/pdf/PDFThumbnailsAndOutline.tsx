// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Left collapsible PDF navigation sidebar: Page Thumbnails (GPU-memory safe + auto-scroll),
// Collapsible Embedded Outline (TOC) & Persistent Bookmarks.

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { Bookmark, BookOpen, ChevronDown, ChevronRight, Grid2X2, ListTree, Plus, Trash2, X } from "lucide-react";
import type { PdfBookmark } from "./pdfAnnotations";
import type { OutlineNode } from "./pdfTypes";

interface PDFThumbnailsAndOutlineProps {
  doc: PDFDocumentProxy;
  numPages: number;
  currentPage: number;
  pageLabels?: string[] | null;
  outline: OutlineNode[];
  bookmarks: PdfBookmark[];
  rotation: number;
  onSelectPage: (page: number) => void;
  onAddBookmark: (page: number, label: string) => void;
  onDeleteBookmark: (id: string) => void;
  onSaveBookmarksToPdfOutlines?: () => void;
  onAutoDetectAndEmbedOutlines?: () => void;
  onClose: () => void;
}

function LazyThumbnail({
  doc,
  pageNumber,
  pageLabel,
  active,
  rotation,
  onClick,
}: {
  doc: PDFDocumentProxy;
  pageNumber: number;
  pageLabel?: string | null;
  active: boolean;
  rotation: number;
  onClick: () => void;
}) {
  const containerRef = useRef<HTMLButtonElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [inView, setInView] = useState(pageNumber <= 8);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      entries => {
        for (const e of entries) {
          setInView(e.isIntersecting);
        }
      },
      { rootMargin: "320px 0px" }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Auto-scroll active thumbnail gently into view
  useEffect(() => {
    if (active && containerRef.current) {
      containerRef.current.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [active]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!inView) {
      if (canvas && (canvas.width > 0 || canvas.height > 0)) {
        canvas.width = 0;
        canvas.height = 0;
      }
      return;
    }
    let cancelled = false;
    let task: RenderTask | null = null;
    (async () => {
      try {
        const page = await doc.getPage(pageNumber);
        if (cancelled) return;
        // P0 FIX: Honor intrinsic page.rotate + view rotation!
        const totalRot = ((page.rotate || 0) + rotation) % 360;
        const baseVp = page.getViewport({ scale: 1, rotation: totalRot });
        const thumbScale = Math.min(136 / baseVp.width, 0.35);
        const vp = page.getViewport({ scale: thumbScale, rotation: totalRot });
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
        {pageLabel && pageLabel !== String(pageNumber) ? `${pageLabel} (${pageNumber})` : pageNumber}
      </span>
    </button>
  );
}

function OutlineItem({
  node,
  depth,
  currentPage,
  onSelectPage,
}: {
  node: OutlineNode;
  depth: number;
  currentPage: number;
  onSelectPage: (page: number) => void;
}) {
  const [expanded, setExpanded] = useState(depth < 1);
  const hasChildren = node.children.length > 0;
  const isCurrent = node.pageNumber === currentPage;

  return (
    <div>
      <div
        style={{ paddingLeft: `${4 + depth * 12}px` }}
        className={`flex items-start gap-1 rounded pr-1.5 ${
          isCurrent ? "bg-[var(--accent-subtle)] text-[var(--accent)]" : "hover:bg-[var(--surface-alt)]"
        }`}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={() => setExpanded(v => !v)}
            aria-label={expanded ? "Collapse section" : "Expand section"}
            className="mt-1.5 inline-flex h-4 w-4 shrink-0 items-center justify-center text-[var(--muted)] hover:text-[var(--ink)]"
          >
            {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
          </button>
        ) : (
          <span className="w-4 shrink-0" />
        )}
        <button
          type="button"
          disabled={node.pageNumber === null}
          onClick={() => node.pageNumber && onSelectPage(node.pageNumber)}
          className="flex min-w-0 flex-1 items-start justify-between gap-2 py-1.5 text-left text-[11.5px] leading-snug disabled:opacity-50"
        >
          <span className={`line-clamp-2 ${isCurrent ? "font-semibold" : "text-[var(--ink)]"}`}>{node.title}</span>
          {node.pageNumber !== null && (
            <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--muted)]">{node.pageNumber}</span>
          )}
        </button>
      </div>
      {hasChildren && expanded && (
        <div className="space-y-0.5">
          {node.children.map(child => (
            <OutlineItem
              key={child.id}
              node={child}
              depth={depth + 1}
              currentPage={currentPage}
              onSelectPage={onSelectPage}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function PDFThumbnailsAndOutline({
  doc,
  numPages,
  currentPage,
  pageLabels,
  outline,
  bookmarks,
  rotation,
  onSelectPage,
  onAddBookmark,
  onDeleteBookmark,
  onSaveBookmarksToPdfOutlines,
  onAutoDetectAndEmbedOutlines,
  onClose,
}: PDFThumbnailsAndOutlineProps) {
  const [tab, setTab] = useState<"thumbs" | "outline" | "bookmarks">(
    outline.length > 0 ? "outline" : "thumbs"
  );
  const userPickedTabRef = useRef(false);
  const [bmLabel, setBmLabel] = useState("");

  // Auto-select TOC when async outline resolves (unless user manually picked a tab)
  useEffect(() => {
    if (!userPickedTabRef.current && outline.length > 0) {
      setTab("outline");
    }
  }, [outline]);

  const chooseTab = (next: "thumbs" | "outline" | "bookmarks") => {
    userPickedTabRef.current = true;
    setTab(next);
  };

  return (
    <aside className="flex w-[220px] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--bg)]">
      <div className="flex items-center justify-between gap-1 border-b border-[var(--border)] bg-[var(--surface-alt)] px-1.5 py-1.5">
        <div className="flex items-center gap-0.5 font-mono text-[10px]">
          <button
            type="button"
            onClick={() => chooseTab("thumbs")}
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
            onClick={() => chooseTab("outline")}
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
            onClick={() => chooseTab("bookmarks")}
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
              pageLabel={pageLabels?.[p - 1]}
              active={p === currentPage}
              rotation={rotation}
              onClick={() => onSelectPage(p)}
            />
          ))}
        </div>
      ) : tab === "outline" ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {outline.length === 0 ? (
            <div className="space-y-2.5 rounded border border-dashed border-[var(--border)] p-4 text-center text-[11px] text-[var(--muted)]">
              <BookOpen className="mx-auto h-4 w-4 text-[var(--muted)]" />
              <p>
                No embedded outline in this PDF. Use <strong>Pages</strong>, <strong>Bookmarks</strong>, or auto-detect headings below.
              </p>
              {onAutoDetectAndEmbedOutlines && (
                <button
                  type="button"
                  onClick={onAutoDetectAndEmbedOutlines}
                  className="inline-flex h-7 w-full items-center justify-center gap-1 rounded bg-[var(--accent)] px-2 font-mono text-[10px] font-medium text-white hover:bg-[var(--accent-hover)]"
                >
                  <ListTree className="h-3 w-3" />
                  <span>Auto-Detect TOC → PDF</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-0.5">
              {outline.map(node => (
                <OutlineItem
                  key={node.id}
                  node={node}
                  depth={0}
                  currentPage={currentPage}
                  onSelectPage={onSelectPage}
                />
              ))}
            </div>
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
            {bookmarks.length > 0 && onSaveBookmarksToPdfOutlines && (
              <button
                type="button"
                onClick={onSaveBookmarksToPdfOutlines}
                className="inline-flex h-7 w-full items-center justify-center gap-1 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2 font-mono text-[10px] font-medium text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                <ListTree className="h-3 w-3" />
                <span>Embed TOC into PDF (/Outlines)</span>
              </button>
            )}
            {onAutoDetectAndEmbedOutlines && (
              <button
                type="button"
                onClick={onAutoDetectAndEmbedOutlines}
                className="inline-flex h-7 w-full items-center justify-center gap-1 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2 font-mono text-[10px] font-medium text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                <ListTree className="h-3 w-3" />
                <span>Auto-Detect Headings → TOC</span>
              </button>
            )}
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
