// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Adobe Acrobat Pro-Style Fill & Sign Modal:
// Draw (Hi-DPI smooth canvas), Type (editorial script), or Upload PNG signature with local reuse.

import { useEffect, useRef, useState } from "react";
import { Check, PenTool, RotateCcw, Trash2, Type, Upload, X } from "lucide-react";
import { loadSavedSignatures, saveSavedSignatures, type SavedSignature } from "./pdfAnnotations";

interface PDFSignatureModalProps {
  defaultSignerName?: string;
  onSelectSignature: (sig: SavedSignature) => void;
  onClose: () => void;
}

export function PDFSignatureModal({
  defaultSignerName = "",
  onSelectSignature,
  onClose,
}: PDFSignatureModalProps) {
  const [tab, setTab] = useState<"draw" | "type" | "upload">("draw");
  const [saved, setSaved] = useState<SavedSignature[]>(() => loadSavedSignatures());
  const [typedName, setTypedName] = useState(defaultSignerName || "Dr. A. Researcher");
  const [inkColor, setInkColor] = useState<"#222222" | "#0265dc">("#222222");
  const [hasStroke, setHasStroke] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setHasStroke(false);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = 480 * dpr;
    canvas.height = 150 * dpr;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
    }
  }, [tab]);

  const clearPad = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  };

  const getPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * 480,
      y: ((e.clientY - rect.top) / rect.height) * 150,
    };
  };

  const commitSignature = (dataUrl: string, name: string) => {
    const sig: SavedSignature = {
      id: `sig-${Date.now()}`,
      name: name.trim() || "Signature",
      dataUrl,
      createdAt: new Date().toISOString(),
    };
    const next = [sig, ...saved].slice(0, 8);
    setSaved(next);
    saveSavedSignatures(next);
    onSelectSignature(sig);
    onClose();
  };

  const handleSaveDrawn = () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasStroke) return;
    commitSignature(canvas.toDataURL("image/png"), defaultSignerName || "Drawn Signature");
  };

  const handleSaveTyped = () => {
    const clean = typedName.trim();
    if (!clean) return;
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 180;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = inkColor;
    ctx.font = 'italic 54px Georgia, "Times New Roman", serif';
    ctx.textBaseline = "middle";
    ctx.fillText(clean, 24, 92, c.width - 48);
    const url = c.toDataURL("image/png");
    c.width = 0;
    c.height = 0;
    commitSignature(url, clean);
  };

  const handleUploadPng = async (file: File | null | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        commitSignature(reader.result, file.name.replace(/\.[^.]+$/, ""));
      }
    };
    reader.readAsDataURL(file);
  };

  const deleteSaved = (id: string) => {
    const next = saved.filter(s => s.id !== id);
    setSaved(next);
    saveSavedSignatures(next);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Fill and Sign PDF"
    >
      <div
        className="w-full max-w-xl rounded border border-[var(--border-strong)] bg-[var(--bg)] shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2.5">
          <div>
            <h2 className="font-serif text-sm font-semibold text-[var(--ink)]">Fill &amp; Sign</h2>
            <p className="text-[11px] text-[var(--muted)]">
              Create or choose a local signature (saved offline in browser storage), then click any PDF page to place it.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Fill and Sign"
            className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--bg)] hover:text-[var(--ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          {saved.length > 0 && (
            <div>
              <div className="mb-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                Saved Local Signatures
              </div>
              <div className="grid grid-cols-2 gap-2">
                {saved.map(sig => (
                  <div
                    key={sig.id}
                    className="flex items-center justify-between gap-2 rounded border border-[var(--border)] bg-white p-2"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSignature(sig);
                        onClose();
                      }}
                      className="flex min-w-0 flex-1 items-center justify-center overflow-hidden"
                      title={`Use "${sig.name}"`}
                    >
                      <img src={sig.dataUrl} alt={sig.name} className="max-h-10 object-contain" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteSaved(sig.id)}
                      aria-label="Delete saved signature"
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--muted)] hover:text-[var(--danger)]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Mode Tabs & Ink Color */}
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex rounded border border-[var(--border)] bg-[var(--surface-alt)] p-0.5 font-mono text-[11px]">
              {(
                [
                  ["draw", "Draw", PenTool],
                  ["type", "Type", Type],
                  ["upload", "Upload PNG", Upload],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`inline-flex items-center gap-1 rounded px-2.5 py-1 ${
                    tab === id ? "bg-[var(--bg)] font-semibold text-[var(--ink)]" : "text-[var(--muted)] hover:text-[var(--ink)]"
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {tab !== "upload" && (
              <div className="flex items-center gap-1.5 font-mono text-[10.5px] text-[var(--muted)]">
                <span>Ink:</span>
                {(
                  [
                    ["#222222", "Black"],
                    ["#0265dc", "Spectrum Blue"],
                  ] as const
                ).map(([hex, label]) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setInkColor(hex)}
                    className={`h-4 w-4 rounded-full border border-black/20 ${
                      inkColor === hex ? "ring-2 ring-[var(--accent)] ring-offset-1" : "opacity-70"
                    }`}
                    style={{ backgroundColor: hex }}
                    title={label}
                  />
                ))}
              </div>
            )}
          </div>

          {tab === "draw" && (
            <div className="space-y-2">
              <div className="relative overflow-hidden rounded border border-[var(--border-strong)] bg-white">
                <canvas
                  ref={canvasRef}
                  style={{ width: "100%", height: "150px" }}
                  className="block cursor-crosshair touch-none"
                  onPointerDown={e => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    drawingRef.current = true;
                    lastPtRef.current = getPt(e);
                  }}
                  onPointerMove={e => {
                    if (!drawingRef.current || !lastPtRef.current) return;
                    const ctx = canvasRef.current?.getContext("2d");
                    if (!ctx) return;
                    const pt = getPt(e);
                    ctx.strokeStyle = inkColor;
                    ctx.lineWidth = 2.4;
                    ctx.beginPath();
                    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
                    ctx.lineTo(pt.x, pt.y);
                    ctx.stroke();
                    lastPtRef.current = pt;
                    setHasStroke(true);
                  }}
                  onPointerUp={() => {
                    drawingRef.current = false;
                    lastPtRef.current = null;
                  }}
                />
                <div className="pointer-events-none absolute bottom-4 left-6 right-6 border-b border-dashed border-neutral-300" />
              </div>
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={clearPad}
                  className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 font-mono text-[11px] text-[var(--ink)] hover:border-[var(--border-strong)]"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Clear</span>
                </button>
                <button
                  type="button"
                  disabled={!hasStroke}
                  onClick={handleSaveDrawn}
                  className="inline-flex h-7 items-center gap-1 rounded bg-[var(--accent)] px-3 font-mono text-[11px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-40"
                >
                  <Check className="h-3 w-3" />
                  <span>Use Signature</span>
                </button>
              </div>
            </div>
          )}

          {tab === "type" && (
            <div className="space-y-3">
              <input
                value={typedName}
                onChange={e => setTypedName(e.target.value)}
                placeholder="Type your name or initials…"
                className="h-8 w-full rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              />
              <div
                className="flex h-24 items-center justify-center rounded border border-[var(--border)] bg-white px-4 font-serif text-3xl italic"
                style={{ color: inkColor }}
              >
                {typedName || "Your Signature"}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!typedName.trim()}
                  onClick={handleSaveTyped}
                  className="inline-flex h-7 items-center gap-1 rounded bg-[var(--accent)] px-3 font-mono text-[11px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-40"
                >
                  <Check className="h-3 w-3" />
                  <span>Use Typed Signature</span>
                </button>
              </div>
            </div>
          )}

          {tab === "upload" && (
            <div className="rounded border border-dashed border-[var(--border-strong)] bg-[var(--surface-alt)] p-6 text-center">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg"
                className="hidden"
                onChange={e => handleUploadPng(e.target.files?.[0])}
              />
              <p className="text-xs text-[var(--muted)]">
                Upload a transparent PNG or scanned signature image. Stored locally in your browser only.
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-3 inline-flex h-8 items-center gap-1.5 rounded bg-[var(--accent)] px-3 font-mono text-[11px] font-medium text-white hover:bg-[var(--accent-hover)]"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Choose Image…</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
