// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Unified Adobe Acrobat Pro Document Tools Modal (zero toolbar clutter):
// 1. Watermark  2. Headers, Footers & Bates  3. Crop Margins
// 4. Metadata & Double-Blind Sanitizer  5. Fill Forms (AcroForm)  6. Export PNG / Text / Images→PDF

import { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  Check,
  Crop,
  Download,
  FileImage,
  FileSpreadsheet,
  FileText,
  Hash,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Stamp,
  Upload,
  X,
} from "lucide-react";
import { auditDoubleBlind } from "../../engines/manuscriptEngine";
import type { PageAnnotation } from "./pdfAnnotations";
import {
  applyHeaderFooterAndBates,
  applyWatermarkToPdf,
  createPdfFromImages,
  cropPdfPages,
  fillAcroFormPdf,
  inspectAcroFormFields,
  optimizePdfDocument,
  preflightPdfDocument,
  readPdfMetadata,
  updatePdfMetadata,
  type AcroFormFieldInfo,
  type PdfMetadataFields,
  type PdfPreflightReport,
  type PreflightProfile,
} from "./pdfExporter";
import { parsePageRange } from "./pdfGeometry";

export type DocumentToolTab = "watermark" | "bates" | "crop" | "metadata" | "forms" | "preflight" | "export";

interface PDFDocumentToolsModalProps {
  doc: PDFDocumentProxy;
  pdfBlob: Blob;
  baseFilename: string;
  extractedPages: Array<{ page: number; text: string }>;
  initialTab?: DocumentToolTab;
  onReplaceActivePDF: (file: File) => Promise<void>;
  onQueueBulkRedactions?: (redactions: PageAnnotation[]) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function PDFDocumentToolsModal({
  doc,
  pdfBlob,
  baseFilename,
  extractedPages,
  initialTab = "watermark",
  onReplaceActivePDF,
  onQueueBulkRedactions,
  onClose,
  onToast,
}: PDFDocumentToolsModalProps) {
  const [tab, setTab] = useState<DocumentToolTab>(initialTab);
  const [busy, setBusy] = useState(false);

  // Watermark state
  const [wmText, setWmText] = useState("CONFIDENTIAL — DRAFT");
  const [wmOpacity, setWmOpacity] = useState(0.16);
  const [wmSize, setWmSize] = useState(44);
  const [wmAngle, setWmAngle] = useState(45);
  const [wmTiled, setWmTiled] = useState(false);
  const [wmPages, setWmPages] = useState("all");

  // Header / Footer / Bates state
  const [headerLeft, setHeaderLeft] = useState("");
  const [headerCenter, setHeaderCenter] = useState("");
  const [headerRight, setHeaderRight] = useState("{date}");
  const [footerLeft, setFooterLeft] = useState("");
  const [footerCenter, setFooterCenter] = useState("Page {page} of {total}");
  const [footerRight, setFooterRight] = useState("");
  const [batesPrefix, setBatesPrefix] = useState("STUDY-");
  const [batesStart, setBatesStart] = useState(1);
  const [batesDigits, setBatesDigits] = useState(4);
  const [enableBates, setEnableBates] = useState(true);
  const [skipFirst, setSkipFirst] = useState(false);
  const [batesPages, setBatesPages] = useState("all");

  // Crop Margins state (%)
  const [cropTop, setCropTop] = useState(5);
  const [cropBottom, setCropBottom] = useState(5);
  const [cropLeft, setCropLeft] = useState(6);
  const [cropRight, setCropRight] = useState(6);
  const [cropPages, setCropPages] = useState("all");

  // Metadata & Double-Blind Sanitizer state
  const [meta, setMeta] = useState<PdfMetadataFields>({
    title: "",
    author: "",
    subject: "",
    keywords: "",
    creator: "",
    producer: "",
  });
  const [blindDeny, setBlindDeny] = useState("");
  const [redactTermsInput, setRedactTermsInput] = useState("");

  const handleBulkSearchAndRedact = async (terms: string[]) => {
    const clean = terms.map(t => t.trim()).filter(t => t.length >= 2);
    if (clean.length === 0 || !onQueueBulkRedactions) {
      onToast("Enter at least one term (≥2 chars) to search & redact.");
      return;
    }
    setBusy(true);
    try {
      const lowers = clean.map(c => c.toLowerCase());
      const found: PageAnnotation[] = [];
      const MAX_BULK = 250;
      let hitCap = false;
      const now = new Date().toISOString();
      for (let p = 1; p <= doc.numPages && !hitCap; p++) {
        const page = await doc.getPage(p);
        const vp = page.getViewport({ scale: 1, rotation: page.rotate || 0 });
        const tc = await page.getTextContent();
        // Reconstruct visual lines so multi-word phrases split across TextItems match reliably
        type LineGlyph = { str: string; x: number; y: number; w: number; h: number };
        const glyphs: LineGlyph[] = [];
        for (const item of tc.items) {
          if (!("str" in item) || typeof item.str !== "string" || !item.str.trim()) continue;
          const tx = pdfjsLib.Util.transform(vp.transform, item.transform);
          const xPx = tx[4]!;
          const yPx = tx[5]!;
          const hPx = Math.max(8, Math.hypot(tx[2]!, tx[3]!) || item.height || 10);
          const wPx = Math.max(4, item.width || item.str.length * (hPx * 0.52));
          glyphs.push({ str: item.str, x: xPx, y: yPx, w: wPx, h: hPx });
        }
        glyphs.sort((a, b) => a.y - b.y || a.x - b.x);
        const lines: LineGlyph[][] = [];
        for (const g of glyphs) {
          const lastLine = lines[lines.length - 1];
          if (lastLine && Math.abs(g.y - lastLine[0]!.y) <= Math.max(4, lastLine[0]!.h * 0.45)) {
            lastLine.push(g);
          } else {
            lines.push([g]);
          }
        }
        for (const line of lines) {
          line.sort((a, b) => a.x - b.x);
          let joined = "";
          const spans: Array<{ start: number; end: number; g: LineGlyph }> = [];
          for (let i = 0; i < line.length; i++) {
            const g = line[i]!;
            if (i > 0) {
              const prev = line[i - 1]!;
              const gap = g.x - (prev.x + prev.w);
              if (gap > Math.max(1.5, g.h * 0.14) && !joined.endsWith(" ") && !g.str.startsWith(" ")) {
                joined += " ";
              }
            }
            const start = joined.length;
            joined += g.str;
            spans.push({ start, end: joined.length, g });
          }
          const lowerLine = joined.toLowerCase();
          for (const term of lowers) {
            let from = 0;
            while (from < lowerLine.length) {
              const idx = lowerLine.indexOf(term, from);
              if (idx < 0) break;
              const matchEnd = idx + term.length;
              from = matchEnd;
              const covered = spans.filter(s => s.end > idx && s.start < matchEnd);
              if (covered.length === 0) continue;
              const firstSpan = covered[0]!;
              const lastSpan = covered[covered.length - 1]!;
              const fracStart = Math.max(0, (idx - firstSpan.start) / Math.max(1, firstSpan.end - firstSpan.start));
              const fracEnd = Math.min(1, (matchEnd - lastSpan.start) / Math.max(1, lastSpan.end - lastSpan.start));
              const x1 = firstSpan.g.x + firstSpan.g.w * fracStart;
              const x2 = lastSpan.g.x + lastSpan.g.w * fracEnd;
              const maxH = Math.max(...covered.map(c => c.g.h));
              const minTop = Math.min(...covered.map(c => c.g.y - c.g.h));
              const maxBot = Math.max(...covered.map(c => c.g.y + c.g.h * 0.25));
              const rx = Math.max(0, Math.min(0.98, x1 / vp.width - 0.003));
              const ry = Math.max(0, Math.min(0.98, minTop / vp.height - 0.002));
              const rw = Math.min(1 - rx, Math.max(12, x2 - x1) / vp.width + 0.006);
              const rh = Math.min(1 - ry, Math.max(maxH * 1.2, maxBot - minTop) / vp.height + 0.004);
              found.push({
                id: `ann-bulk-redact-${p}-${found.length}-${Date.now()}`,
                kind: "redaction",
                page: p,
                color: "red",
                rect: { x: rx, y: ry, w: rw, h: rh },
                overlayText: "[REDACTED]",
                author: "Double-Blind Bulk Redact",
                createdAt: now,
              });
              if (found.length >= MAX_BULK) {
                hitCap = true;
                break;
              }
            }
            if (hitCap) break;
          }
          if (hitCap) break;
        }
      }
      if (found.length === 0) {
        onToast("No matching text spans found across the PDF.");
      } else {
        onQueueBulkRedactions(found);
        if (hitCap) {
          onToast(`Queued first ${MAX_BULK} redaction matches (limit reached — narrow terms to catch remaining occurrences).`);
        }
        onClose();
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Bulk Search & Redact failed.");
    } finally {
      setBusy(false);
    }
  };

  // AcroForm state
  const [formFields, setFormFields] = useState<AcroFormFieldInfo[]>([]);
  const [formValues, setFormValues] = useState<Record<string, string | boolean>>({});
  const [flattenForm, setFlattenForm] = useState(false);

  // Export Images / Create PDF from Images state
  const [exportDpi, setExportDpi] = useState<150 | 300>(300);
  const [exportRange, setExportRange] = useState("1");
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  // Journal Preflight & Optimizer state
  const [preflightProfile, setPreflightProfile] = useState<PreflightProfile>("ieee");
  const [preflightReport, setPreflightReport] = useState<PdfPreflightReport | null>(null);
  const [optimizeStripMeta, setOptimizeStripMeta] = useState(false);

  useEffect(() => {
    if (tab !== "preflight") return;
    let cancelled = false;
    (async () => {
      try {
        const bytes = new Uint8Array(await pdfBlob.arrayBuffer());
        const rep = await preflightPdfDocument(bytes, extractedPages, preflightProfile);
        if (!cancelled) setPreflightReport(rep);
      } catch {
        // ignore preflight errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, pdfBlob, extractedPages, preflightProfile]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const bytes = new Uint8Array(await pdfBlob.arrayBuffer());
        const [m, fields] = await Promise.all([readPdfMetadata(bytes), inspectAcroFormFields(bytes)]);
        if (cancelled) return;
        setMeta(m);
        setFormFields(fields);
        const initVals: Record<string, string | boolean> = {};
        for (const f of fields) initVals[f.name] = f.value;
        setFormValues(initVals);
      } catch {
        // ignore malformed PDFs
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pdfBlob]);

  const cleanStem = baseFilename.replace(/\.pdf$/i, "");

  const downloadBytes = (bytes: Uint8Array, name: string, mime = "application/pdf") => {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  };

  const finalizeBytes = async (bytes: Uint8Array, suffix: string, mode: "download" | "replace", msg: string) => {
    if (mode === "download") {
      downloadBytes(bytes, `${cleanStem}-${suffix}.pdf`);
      onToast(msg);
    } else {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const file = new File([copy.buffer], baseFilename, { type: "application/pdf" });
      await onReplaceActivePDF(file);
      onToast(msg);
      onClose();
    }
  };

  const fullText = extractedPages.map(p => p.text).join("\n\n");
  const blindAudit = tab === "metadata" ? auditDoubleBlind(fullText, blindDeny.split(",").map(s => s.trim()).filter(Boolean)) : null;

  const handleExportPagesAsPng = async () => {
    setBusy(true);
    try {
      const pages = parsePageRange(exportRange, doc.numPages);
      if (pages.length === 0) throw new Error("Specify valid page numbers (e.g. 1 or 1-3).");
      const scale = exportDpi / 72;
      const capped = pages.slice(0, 25);
      for (const p of capped) {
        const page = await doc.getPage(p);
        const vp = page.getViewport({ scale, rotation: page.rotate });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.floor(vp.width));
        canvas.height = Math.max(1, Math.floor(vp.height));
        const ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) continue;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
        const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, "image/png"));
        if (blob) {
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `${cleanStem}-p${p}-${exportDpi}dpi.png`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
        canvas.width = 0;
        canvas.height = 0;
      }
      onToast(
        pages.length > 25
          ? `Exported first 25 of ${pages.length} requested pages at ${exportDpi} DPI PNG.`
          : `Exported ${capped.length} page(s) at ${exportDpi} DPI PNG.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to export PNG.");
    } finally {
      setBusy(false);
    }
  };

  const handleExportPlainText = (asMarkdown: boolean) => {
    const content = asMarkdown
      ? extractedPages.map(p => `## Page ${p.page}\n\n${p.text}`).join("\n\n---\n\n")
      : extractedPages.map(p => `--- Page ${p.page} ---\n${p.text}`).join("\n\n");
    const bytes = new TextEncoder().encode(content);
    downloadBytes(bytes, `${cleanStem}.${asMarkdown ? "md" : "txt"}`, "text/plain;charset=utf-8");
    onToast(`Exported ${extractedPages.length} pages as ${asMarkdown ? "Markdown" : "Plain Text"}.`);
  };

  const handleCreatePdfFromImages = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      const items: Array<{ bytes: Uint8Array; mime: string }> = [];
      for (const f of Array.from(files)) {
        items.push({ bytes: new Uint8Array(await f.arrayBuffer()), mime: f.type });
      }
      const out = await createPdfFromImages(items);
      downloadBytes(out, `images-compiled-${items.length}p.pdf`);
      onToast(`Created standalone PDF from ${items.length} image(s).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not build PDF from images.");
    } finally {
      setBusy(false);
      if (imageInputRef.current) imageInputRef.current.value = "";
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="PDF Studio Document Tools"
    >
      <div
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded border border-[var(--border-strong)] bg-[var(--bg)] shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2.5">
          <div>
            <h2 className="font-serif text-sm font-semibold text-[var(--ink)]">PDF Document Tools</h2>
            <p className="text-[11px] text-[var(--muted)]">
              100% local binary PDF engineering via pdf-lib · {doc.numPages} pages · zero uploads
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Document Tools"
            className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--bg)] hover:text-[var(--ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap gap-1 border-b border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 font-mono text-[11px]">
          {(
            [
              ["watermark", "Watermark", Stamp],
              ["bates", "Header / Bates", Hash],
              ["crop", "Crop Margins", Crop],
              ["metadata", "Metadata & Blind", ShieldCheck],
              ["forms", `Forms (${formFields.length})`, FileSpreadsheet],
              ["preflight", "Preflight & Opt", ShieldAlert],
              ["export", "Export / Images→PDF", FileImage],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 ${
                tab === id
                  ? "border-[var(--accent)] bg-[var(--accent-subtle)] font-semibold text-[var(--accent)]"
                  : "border-transparent text-[var(--muted)] hover:border-[var(--border)] hover:text-[var(--ink)]"
              }`}
            >
              <Icon className="h-3 w-3" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4 text-xs">
          {tab === "watermark" && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="font-mono text-[10.5px] text-[var(--muted)]">Watermark Text</span>
                  <input
                    value={wmText}
                    onChange={e => setWmText(e.target.value)}
                    className="h-8 w-full rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2 text-xs text-[var(--ink)]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-mono text-[10.5px] text-[var(--muted)]">Pages (e.g. all, 1-3, 5)</span>
                  <input
                    value={wmPages}
                    onChange={e => setWmPages(e.target.value)}
                    className="h-8 w-full rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2 font-mono text-xs text-[var(--ink)]"
                  />
                </label>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <label className="block space-y-1">
                  <span className="font-mono text-[10.5px] text-[var(--muted)]">Opacity ({Math.round(wmOpacity * 100)}%)</span>
                  <input type="range" min={0.06} max={0.6} step={0.02} value={wmOpacity} onChange={e => setWmOpacity(Number(e.target.value))} className="w-full" />
                </label>
                <label className="block space-y-1">
                  <span className="font-mono text-[10.5px] text-[var(--muted)]">Font Size ({wmSize} pt)</span>
                  <input type="range" min={18} max={84} step={2} value={wmSize} onChange={e => setWmSize(Number(e.target.value))} className="w-full" />
                </label>
                <label className="block space-y-1">
                  <span className="font-mono text-[10.5px] text-[var(--muted)]">Angle ({wmAngle}°)</span>
                  <input type="range" min={-60} max={60} step={5} value={wmAngle} onChange={e => setWmAngle(Number(e.target.value))} className="w-full" />
                </label>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-[var(--ink)]">
                <input type="checkbox" checked={wmTiled} onChange={e => setWmTiled(e.target.checked)} />
                <span>Tile repeating pattern across entire page</span>
              </label>
              <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--border)] pt-3">
                {(["download", "replace"] as const).map(mode => (
                  <button
                    key={mode}
                    type="button"
                    disabled={busy || !wmText.trim()}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        const src = new Uint8Array(await pdfBlob.arrayBuffer());
                        const out = await applyWatermarkToPdf(src, {
                          text: wmText,
                          opacity: wmOpacity,
                          fontSize: wmSize,
                          angleDeg: wmAngle,
                          tiled: wmTiled,
                          pageRange: wmPages,
                        });
                        await finalizeBytes(out, "watermarked", mode, `Applied "${wmText}" watermark.`);
                      } catch (err) {
                        onToast(err instanceof Error ? err.message : "Watermark failed.");
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className={
                      mode === "replace"
                        ? "inline-flex h-8 items-center gap-1.5 rounded bg-[var(--accent)] px-3 font-mono text-[11px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-40"
                        : "inline-flex h-8 items-center gap-1.5 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-3 font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-40"
                    }
                  >
                    {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : mode === "replace" ? <Check className="h-3 w-3" /> : <Download className="h-3 w-3" />}
                    <span>{mode === "replace" ? "Apply to Active PDF" : "Download Watermarked PDF"}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {tab === "bates" && (
            <div className="space-y-3">
              <p className="text-[11px] text-[var(--muted)]">
                Tokens: <code>{"{page}"}</code>, <code>{"{total}"}</code>, <code>{"{date}"}</code>, <code>{"{title}"}</code>
              </p>
              <div className="grid grid-cols-3 gap-2">
                <input value={headerLeft} onChange={e => setHeaderLeft(e.target.value)} placeholder="Header Left" className="h-8 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2 text-xs" />
                <input value={headerCenter} onChange={e => setHeaderCenter(e.target.value)} placeholder="Header Center" className="h-8 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2 text-xs" />
                <input value={headerRight} onChange={e => setHeaderRight(e.target.value)} placeholder="Header Right" className="h-8 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2 text-xs" />
                <input value={footerLeft} onChange={e => setFooterLeft(e.target.value)} placeholder="Footer Left" className="h-8 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2 text-xs" />
                <input value={footerCenter} onChange={e => setFooterCenter(e.target.value)} placeholder="Footer Center" className="h-8 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2 text-xs" />
                <input value={footerRight} onChange={e => setFooterRight(e.target.value)} placeholder="Footer Right" className="h-8 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2 text-xs" />
              </div>

              <div className="rounded border border-[var(--border)] bg-[var(--surface-alt)] p-3 space-y-2">
                <label className="inline-flex items-center gap-2 font-medium text-[var(--ink)]">
                  <input type="checkbox" checked={enableBates} onChange={e => setEnableBates(e.target.checked)} />
                  <span>Include Sequential Bates Numbering (e.g. {batesPrefix}{String(batesStart).padStart(batesDigits, "0")})</span>
                </label>
                {enableBates && (
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <label className="space-y-1">
                      <span className="font-mono text-[10px] text-[var(--muted)]">Prefix</span>
                      <input value={batesPrefix} onChange={e => setBatesPrefix(e.target.value)} className="h-7 w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-xs" />
                    </label>
                    <label className="space-y-1">
                      <span className="font-mono text-[10px] text-[var(--muted)]">Start #</span>
                      <input type="number" min={0} value={batesStart} onChange={e => setBatesStart(Number(e.target.value) || 1)} className="h-7 w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-xs" />
                    </label>
                    <label className="space-y-1">
                      <span className="font-mono text-[10px] text-[var(--muted)]">Zero-Pad Digits</span>
                      <input type="number" min={1} max={8} value={batesDigits} onChange={e => setBatesDigits(Number(e.target.value) || 4)} className="h-7 w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-xs" />
                    </label>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={skipFirst} onChange={e => setSkipFirst(e.target.checked)} />
                  <span>Skip Page 1 (cover page)</span>
                </label>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10.5px] text-[var(--muted)]">Pages:</span>
                  <input value={batesPages} onChange={e => setBatesPages(e.target.value)} className="h-7 w-28 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2 font-mono text-xs" />
                </div>
              </div>

              {/* Live Visual Miniature Page Preview */}
              {(() => {
                const today = new Date().toISOString().slice(0, 10);
                const docTitle = meta.title || cleanStem;
                const previewPage = skipFirst && doc.numPages > 1 ? 2 : 1;
                const expand = (s: string) =>
                  s
                    .replace(/\{page\}/g, String(previewPage))
                    .replace(/\{total\}/g, String(doc.numPages))
                    .replace(/\{date\}/g, today)
                    .replace(/\{title\}/g, docTitle);
                const batesSample = enableBates
                  ? `${batesPrefix}${String(batesStart).padStart(batesDigits, "0")}`
                  : "";
                const resolvedFooterRight = [expand(footerRight), batesSample].filter(Boolean).join("  ");
                return (
                  <div className="rounded border border-[var(--border)] bg-[var(--surface-alt)] p-3">
                    <div className="mb-1.5 font-mono text-[10px] uppercase tracking-wide text-[var(--muted)]">
                      Live Page {previewPage} Margin Preview
                    </div>
                    <div className="mx-auto flex h-32 max-w-md flex-col justify-between rounded border border-[var(--border-strong)] bg-white p-2.5 font-mono text-[9.5px] text-neutral-700 shadow-xs">
                      <div className="grid grid-cols-3 gap-1 border-b border-dashed border-neutral-200 pb-1">
                        <span className="truncate text-left">{expand(headerLeft)}</span>
                        <span className="truncate text-center">{expand(headerCenter)}</span>
                        <span className="truncate text-right">{expand(headerRight)}</span>
                      </div>
                      <div className="flex flex-col items-center justify-center gap-1 opacity-30">
                        <div className="h-1.5 w-3/4 rounded bg-neutral-400" />
                        <div className="h-1.5 w-2/3 rounded bg-neutral-300" />
                        <div className="h-1.5 w-1/2 rounded bg-neutral-300" />
                      </div>
                      <div className="grid grid-cols-3 gap-1 border-t border-dashed border-neutral-200 pt-1">
                        <span className="truncate text-left">{expand(footerLeft)}</span>
                        <span className="truncate text-center">{expand(footerCenter)}</span>
                        <span className="truncate text-right font-semibold text-blue-700">{resolvedFooterRight}</span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--border)] pt-3">
                {(["download", "replace"] as const).map(mode => (
                  <button
                    key={mode}
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        const src = new Uint8Array(await pdfBlob.arrayBuffer());
                        const out = await applyHeaderFooterAndBates(src, {
                          headerLeft,
                          headerCenter,
                          headerRight,
                          footerLeft,
                          footerCenter,
                          footerRight,
                          batesPrefix: enableBates ? batesPrefix : undefined,
                          batesStart: enableBates ? batesStart : undefined,
                          batesDigits: enableBates ? batesDigits : undefined,
                          skipFirstPage: skipFirst,
                          pageRange: batesPages,
                          documentTitle: meta.title || cleanStem,
                        });
                        await finalizeBytes(out, "bates", mode, "Stamped headers, footers & Bates numbering.");
                      } catch (err) {
                        onToast(err instanceof Error ? err.message : "Failed to stamp headers/Bates.");
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className={
                      mode === "replace"
                        ? "inline-flex h-8 items-center gap-1.5 rounded bg-[var(--accent)] px-3 font-mono text-[11px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-40"
                        : "inline-flex h-8 items-center gap-1.5 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-3 font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-40"
                    }
                  >
                    {mode === "replace" ? <Check className="h-3 w-3" /> : <Download className="h-3 w-3" />}
                    <span>{mode === "replace" ? "Apply to Active PDF" : "Download Numbered PDF"}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {tab === "crop" && (
            <div className="space-y-3">
              <p className="text-[11px] text-[var(--muted)]">
                Trim oversized journal printer margins by adjusting the standard PDF <code>/CropBox</code>. Ideal for dense 2-column articles and tablet/e-ink reading.
              </p>
              <div className="flex flex-wrap gap-1.5 font-mono text-[10.5px]">
                <button type="button" onClick={() => { setCropTop(6); setCropBottom(6); setCropLeft(7); setCropRight(7); }} className="rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2 py-1 hover:border-[var(--accent)]">Journal Trim (6% / 7%)</button>
                <button type="button" onClick={() => { setCropTop(9); setCropBottom(9); setCropLeft(11); setCropRight(11); }} className="rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2 py-1 hover:border-[var(--accent)]">Wide Margin Proof (9% / 11%)</button>
                <button type="button" onClick={() => { setCropTop(0); setCropBottom(0); setCropLeft(0); setCropRight(0); }} className="rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2 py-1 hover:border-[var(--accent)]">Reset (0%)</button>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {(
                  [
                    ["Top", cropTop, setCropTop],
                    ["Bottom", cropBottom, setCropBottom],
                    ["Left", cropLeft, setCropLeft],
                    ["Right", cropRight, setCropRight],
                  ] as const
                ).map(([label, val, setter]) => (
                  <label key={label} className="space-y-1">
                    <span className="font-mono text-[10.5px] text-[var(--muted)]">{label}: {val}%</span>
                    <input type="range" min={0} max={25} step={1} value={val} onChange={e => setter(Number(e.target.value))} className="w-full" />
                  </label>
                ))}
              </div>
              <label className="inline-flex items-center gap-2">
                <span className="font-mono text-[10.5px] text-[var(--muted)]">Pages:</span>
                <input value={cropPages} onChange={e => setCropPages(e.target.value)} className="h-7 w-32 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2 font-mono text-xs" />
              </label>
              <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--border)] pt-3">
                {(["download", "replace"] as const).map(mode => (
                  <button
                    key={mode}
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        const src = new Uint8Array(await pdfBlob.arrayBuffer());
                        const out = await cropPdfPages(src, {
                          top: cropTop,
                          bottom: cropBottom,
                          left: cropLeft,
                          right: cropRight,
                          pageRange: cropPages,
                        });
                        await finalizeBytes(out, "cropped", mode, "Cropped PDF page margins.");
                      } catch (err) {
                        onToast(err instanceof Error ? err.message : "Crop failed.");
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className={
                      mode === "replace"
                        ? "inline-flex h-8 items-center gap-1.5 rounded bg-[var(--accent)] px-3 font-mono text-[11px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-40"
                        : "inline-flex h-8 items-center gap-1.5 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-3 font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-40"
                    }
                  >
                    {mode === "replace" ? <Check className="h-3 w-3" /> : <Download className="h-3 w-3" />}
                    <span>{mode === "replace" ? "Crop Active PDF" : "Download Cropped PDF"}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {tab === "metadata" && (
            <div className="space-y-4">
              {/* Double-Blind Pre-Submission Sanitizer Box */}
              <div className="rounded border border-[var(--border-strong)] bg-[var(--surface-alt)] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-[var(--ink)]">
                    {blindAudit && blindAudit.length > 0 ? (
                      <ShieldAlert className="h-4 w-4 text-[var(--danger)]" />
                    ) : (
                      <ShieldCheck className="h-4 w-4 text-[var(--ok)]" />
                    )}
                    <span>Double-Blind PDF Sanitizer &amp; Leak Scanner</span>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        const src = new Uint8Array(await pdfBlob.arrayBuffer());
                        const out = await updatePdfMetadata(src, meta, true);
                        downloadBytes(out, `${cleanStem}-blinded-sanitized.pdf`);
                        onToast("Stripped all Info & XMP metadata and exported double-blind PDF.");
                      } catch (err) {
                        onToast(err instanceof Error ? err.message : "Sanitization failed.");
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded bg-[var(--accent)] px-2.5 font-mono text-[10.5px] font-medium text-white hover:bg-[var(--accent-hover)]"
                  >
                    <ShieldCheck className="h-3 w-3" />
                    <span>Strip Metadata &amp; Export Blinded PDF</span>
                  </button>
                </div>
                <input
                  value={blindDeny}
                  onChange={e => setBlindDeny(e.target.value)}
                  placeholder="Optional custom deny terms (e.g. Smith, Stanford, R01-GM123456)…"
                  className="h-7 w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 text-xs"
                />
                {blindAudit && (
                  <div className="font-mono text-[10.5px] text-[var(--muted)]">
                    Text scan: <strong className={blindAudit.length > 0 ? "text-[var(--danger)]" : "text-[var(--ok)]"}>{blindAudit.length} potential identity leak(s)</strong> · Binary Author field:{" "}
                    <strong className={meta.author ? "text-[var(--warn)]" : "text-[var(--ok)]"}>{meta.author || "empty"}</strong>
                    {blindAudit.slice(0, 4).map((f, i) => (
                      <div key={i} className="mt-1 truncate text-[10px] text-[var(--danger)]">
                        • [{f.category}] {f.excerpt}
                      </div>
                    ))}
                  </div>
                )}
                {onQueueBulkRedactions && (
                  <div className="mt-2 border-t border-[var(--border)] pt-2 space-y-1.5">
                    <div className="font-mono text-[10.5px] font-semibold text-[var(--ink)]">
                      Acrobat Pro Bulk Search &amp; Redact (All Pages)
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <input
                        value={redactTermsInput}
                        onChange={e => setRedactTermsInput(e.target.value)}
                        placeholder="Terms to redact across all pages (e.g. Smith, Stanford, @uni.edu)…"
                        className="h-7 min-w-[220px] flex-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 text-xs"
                      />
                      <button
                        type="button"
                        disabled={busy || !redactTermsInput.trim()}
                        onClick={() => handleBulkSearchAndRedact(redactTermsInput.split(","))}
                        className="inline-flex h-7 items-center gap-1 rounded border border-[var(--danger)] bg-[var(--danger)]/10 px-2.5 font-mono text-[10.5px] font-medium text-[var(--danger)] hover:bg-[var(--danger)] hover:text-white disabled:opacity-40"
                      >
                        Queue Matches
                      </button>
                      {blindAudit && blindAudit.length > 0 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleBulkSearchAndRedact(
                              Array.from(new Set(blindAudit.map(b => b.matched).filter(Boolean)))
                            )
                          }
                          className="inline-flex h-7 items-center gap-1 rounded bg-[var(--danger)] px-2.5 font-mono text-[10.5px] font-medium text-white hover:opacity-90 disabled:opacity-40"
                        >
                          Auto-Redact {blindAudit.length} Leak(s)
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Editable PDF Info Metadata */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {(
                  [
                    ["title", "Title"],
                    ["author", "Author"],
                    ["subject", "Subject"],
                    ["keywords", "Keywords (comma-separated)"],
                    ["creator", "Creator"],
                    ["producer", "Producer"],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="space-y-1">
                    <span className="font-mono text-[10.5px] text-[var(--muted)]">{label}</span>
                    <input
                      value={meta[key]}
                      onChange={e => setMeta(prev => ({ ...prev, [key]: e.target.value }))}
                      className="h-8 w-full rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2 text-xs text-[var(--ink)]"
                    />
                  </label>
                ))}
              </div>
              <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const src = new Uint8Array(await pdfBlob.arrayBuffer());
                      const out = await updatePdfMetadata(src, meta, false);
                      await finalizeBytes(out, "metadata", "replace", "Updated embedded PDF Info metadata.");
                    } catch (err) {
                      onToast(err instanceof Error ? err.message : "Failed to save metadata.");
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded bg-[var(--accent)] px-3 font-mono text-[11px] font-medium text-white hover:bg-[var(--accent-hover)]"
                >
                  <Check className="h-3 w-3" />
                  <span>Save Metadata to PDF</span>
                </button>
              </div>
            </div>
          )}

          {tab === "forms" && (
            <div className="space-y-3">
              {formFields.length === 0 ? (
                <div className="rounded border border-dashed border-[var(--border)] p-6 text-center text-xs text-[var(--muted)]">
                  This PDF has no interactive AcroForm fields. Use <strong>Annotate &rarr; Text (T)</strong> or{" "}
                  <strong>Fill &amp; Sign</strong> to fill flat/non-interactive IRB, COI, or copyright forms directly on the page.
                </div>
              ) : (
                <>
                  <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                    {formFields.map(f => (
                      <div key={f.name} className="grid grid-cols-[180px_1fr] items-center gap-2 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-1.5">
                        <span className="truncate font-mono text-[10.5px] font-medium text-[var(--ink)]" title={f.name}>
                          {f.name}
                        </span>
                        {f.type === "checkbox" ? (
                          <label className="inline-flex items-center gap-2">
                            <input
                              type="checkbox"
                              disabled={f.readOnly}
                              checked={Boolean(formValues[f.name])}
                              onChange={e => setFormValues(prev => ({ ...prev, [f.name]: e.target.checked }))}
                            />
                            <span className="text-[11px] text-[var(--muted)]">Checked</span>
                          </label>
                        ) : f.type === "dropdown" || f.type === "radio" ? (
                          <select
                            disabled={f.readOnly}
                            value={String(formValues[f.name] ?? "")}
                            onChange={e => setFormValues(prev => ({ ...prev, [f.name]: e.target.value }))}
                            className="h-7 rounded border border-[var(--border)] bg-[var(--bg)] px-2 text-xs"
                          >
                            <option value="">—</option>
                            {(f.options ?? []).map(o => (
                              <option key={o} value={o}>{o}</option>
                            ))}
                          </select>
                        ) : (
                          <input
                            disabled={f.readOnly}
                            value={String(formValues[f.name] ?? "")}
                            onChange={e => setFormValues(prev => ({ ...prev, [f.name]: e.target.value }))}
                            className="h-7 rounded border border-[var(--border)] bg-[var(--bg)] px-2 text-xs text-[var(--ink)]"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                    <label className="inline-flex items-center gap-2 text-xs">
                      <input type="checkbox" checked={flattenForm} onChange={e => setFlattenForm(e.target.checked)} />
                      <span>Flatten fields (make permanent / non-editable)</span>
                    </label>
                    <div className="flex gap-2">
                      {(["download", "replace"] as const).map(mode => (
                        <button
                          key={mode}
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              const src = new Uint8Array(await pdfBlob.arrayBuffer());
                              const out = await fillAcroFormPdf(src, formValues, flattenForm);
                              await finalizeBytes(out, "filled", mode, "Saved filled AcroForm PDF.");
                            } catch (err) {
                              onToast(err instanceof Error ? err.message : "Form fill failed.");
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className={
                            mode === "replace"
                              ? "inline-flex h-8 items-center gap-1.5 rounded bg-[var(--accent)] px-3 font-mono text-[11px] font-medium text-white hover:bg-[var(--accent-hover)]"
                              : "inline-flex h-8 items-center gap-1.5 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-3 font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)]"
                          }
                        >
                          {mode === "replace" ? <Check className="h-3 w-3" /> : <Download className="h-3 w-3" />}
                          <span>{mode === "replace" ? "Save Filled PDF" : "Download Filled PDF"}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {tab === "preflight" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-[var(--ink)]">Journal Submission PDF Preflight</div>
                <div className="flex flex-wrap gap-1 font-mono text-[10.5px]">
                  {(
                    [
                      ["ieee", "IEEE PDF eXpress"],
                      ["nih", "NIH eRA"],
                      ["nature", "Nature / Science"],
                      ["blind", "Double-Blind"],
                      ["general", "General"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPreflightProfile(id)}
                      className={`rounded border px-2 py-0.5 ${
                        preflightProfile === id
                          ? "border-[var(--accent)] bg-[var(--accent)] font-medium text-white"
                          : "border-[var(--border)] bg-[var(--surface-alt)] text-[var(--ink)] hover:border-[var(--accent)]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {preflightReport ? (
                <div className="space-y-2 rounded border border-[var(--border-strong)] bg-[var(--surface-alt)] p-3">
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span
                      className={`font-semibold ${
                        preflightReport.passed ? "text-[var(--ok)]" : "text-[var(--danger)]"
                      }`}
                    >
                      {preflightReport.passed
                        ? `PREFLIGHT PASS (${preflightReport.warnCount} warning(s))`
                        : `PREFLIGHT FAIL — ${preflightReport.failCount} blocker(s), ${preflightReport.warnCount} warning(s)`}
                    </span>
                    <span className="text-[var(--muted)]">
                      {preflightReport.pageCount} pp. · {(preflightReport.fileBytes / 1024).toFixed(1)} KB
                    </span>
                  </div>
                  <div className="divide-y divide-[var(--border)]">
                    {preflightReport.checks.map(c => (
                      <div key={c.code} className="flex items-start gap-2.5 py-1.5">
                        <span
                          className={`mt-0.5 inline-block w-11 shrink-0 rounded px-1 py-0.5 text-center font-mono text-[9.5px] font-bold uppercase ${
                            c.severity === "fail"
                              ? "bg-red-100 text-red-700"
                              : c.severity === "warn"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {c.severity}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-[var(--ink)]">{c.title}</div>
                          <div className="text-[11px] text-[var(--muted)]">{c.detail}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-[var(--muted)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Running binary PDF preflight checks…</span>
                </div>
              )}

              <div className="space-y-2.5 rounded border border-[var(--border)] bg-[var(--surface-alt)] p-3">
                <div className="font-semibold text-[var(--ink)]">Optimize &amp; Compress PDF (PDF 1.5 Object Streams)</div>
                <p className="text-[11px] text-[var(--muted)]">
                  Clones reachable pages into a fresh PDF 1.5 compressed object-stream container, removing stale incremental revisions and orphan objects locally.
                </p>
                <label className="inline-flex items-center gap-2 text-[11px] text-[var(--ink)]">
                  <input
                    type="checkbox"
                    checked={optimizeStripMeta}
                    onChange={e => setOptimizeStripMeta(e.target.checked)}
                  />
                  <span>Also strip PDF Info metadata (Author / Creator / Producer)</span>
                </label>
                <div className="flex flex-wrap justify-end gap-2 pt-1">
                  {(["download", "replace"] as const).map(mode => (
                    <button
                      key={mode}
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const src = new Uint8Array(await pdfBlob.arrayBuffer());
                          const res = await optimizePdfDocument(src, optimizeStripMeta);
                          const msg = `Optimized PDF: ${(res.originalBytes / 1024).toFixed(1)} KB → ${(res.optimizedBytes / 1024).toFixed(1)} KB (${res.savedPercent >= 0 ? `saved ${res.savedPercent.toFixed(1)}%` : "repacked"}).`;
                          await finalizeBytes(res.bytes, "optimized", mode, msg);
                        } catch (err) {
                          onToast(err instanceof Error ? err.message : "Optimization failed.");
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className={
                        mode === "replace"
                          ? "inline-flex h-8 items-center gap-1.5 rounded bg-[var(--accent)] px-3 font-mono text-[11px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-40"
                          : "inline-flex h-8 items-center gap-1.5 rounded border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-40"
                      }
                    >
                      {mode === "replace" ? <Check className="h-3 w-3" /> : <Download className="h-3 w-3" />}
                      <span>{mode === "replace" ? "Optimize Active PDF" : "Download Optimized PDF"}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === "export" && (
            <div className="space-y-4">
              <div className="rounded border border-[var(--border)] bg-[var(--surface-alt)] p-3 space-y-2.5">
                <div className="font-semibold text-[var(--ink)]">Export PDF Pages as High-DPI PNG</div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                    <span className="text-[var(--muted)]">Pages:</span>
                    <input value={exportRange} onChange={e => setExportRange(e.target.value)} className="h-7 w-24 rounded border border-[var(--border)] bg-[var(--bg)] px-2 text-xs" />
                  </label>
                  <select value={exportDpi} onChange={e => setExportDpi(Number(e.target.value) as 150 | 300)} className="h-7 rounded border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[11px]">
                    <option value={150}>150 DPI (Slides)</option>
                    <option value={300}>300 DPI (Publication)</option>
                  </select>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleExportPagesAsPng}
                    className="inline-flex h-7 items-center gap-1 rounded bg-[var(--accent)] px-3 font-mono text-[11px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-40"
                  >
                    {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <FileImage className="h-3 w-3" />}
                    <span>Export PNG</span>
                  </button>
                </div>
              </div>

              <div className="rounded border border-[var(--border)] bg-[var(--surface-alt)] p-3 space-y-2">
                <div className="font-semibold text-[var(--ink)]">Export Extracted Document Text</div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleExportPlainText(false)}
                    className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)]"
                  >
                    <FileText className="h-3 w-3" />
                    <span>Download .txt</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportPlainText(true)}
                    className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)]"
                  >
                    <FileText className="h-3 w-3" />
                    <span>Download .md</span>
                  </button>
                </div>
              </div>

              <div className="rounded border border-[var(--border)] bg-[var(--surface-alt)] p-3 space-y-2">
                <div className="font-semibold text-[var(--ink)]">Create Standalone PDF from Images (PNG / JPEG)</div>
                <p className="text-[11px] text-[var(--muted)]">
                  Combine microscope figures, gel photos, or scanned lab sheets into a clean multi-page PDF locally.
                </p>
                <input
                  ref={imageInputRef}
                  type="file"
                  multiple
                  accept="image/png,image/jpeg"
                  className="hidden"
                  onChange={e => handleCreatePdfFromImages(e.target.files)}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => imageInputRef.current?.click()}
                  className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)]"
                >
                  <Upload className="h-3 w-3" />
                  <span>Select Images &amp; Build PDF…</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
