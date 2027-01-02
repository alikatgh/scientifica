// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Interactive Keyboard Shortcuts Reference Modal (? key).

import { Keyboard, X } from "lucide-react";

interface ShortcutGroup {
  title: string;
  items: Array<{ keys: string[]; label: string }>;
}

const GROUPS: ShortcutGroup[] = [
  {
    title: "Global & Tab Navigation",
    items: [
      { keys: ["⌘", "K"], label: "Omni Command Palette & Offline Calculators" },
      { keys: ["⌘", "1–9"], label: "Switch directly between Library & open PDF tabs" },
      { keys: ["Alt", "W"], label: "Close active PDF or scientific file tab" },
      { keys: ["⌘", "\\"], label: "Toggle Left Sidebar / Slim Icon Rail (or [)" },
      { keys: ["⌘", "O"], label: "Open local PDF or scientific file (20+ formats)" },
      { keys: ["n"], label: "Add paper by DOI / arXiv ID (or ⌘I)" },
      { keys: ["g", "l / g / d"], label: "Jump to Library, Knowledge Graph, or Find Papers" },
      { keys: ["g", "p / e / s"], label: "Jump to PRISMA, Lab Notebook, or Biostatistics" },
      { keys: ["?"], label: "Open / close Keyboard Shortcuts reference" },
    ],
  },
  {
    title: "Library Table Triage (Zero-Mouse)",
    items: [
      { keys: ["/"], label: "Focus Library search & full-text PDF filter" },
      { keys: ["j", "k"], label: "Select next / previous paper (auto-scrolls)" },
      { keys: ["Enter", "o"], label: "Open selected paper in PDF Studio" },
      { keys: ["f"], label: "Fetch OA PDF or open Built-in Article Browser" },
      { keys: ["s", "q"], label: "Toggle Favorite star / Reading Queue bookmark" },
      { keys: ["x", "Space"], label: "Toggle multi-select checkbox on current row" },
      { keys: ["c", "C", "A"], label: "Copy \\cite{key}, BibTeX, or formatted APA 7th" },
      { keys: ["1–4"], label: "Switch Inspector tab (Info / Lineage / AI / Cite)" },
      { keys: ["m", "e"], label: "Toggle List ↔ Evidence Matrix / Edit metadata" },
    ],
  },
  {
    title: "PDF Studio Reading",
    items: [
      { keys: ["j", "k"], label: "Smooth scroll down / up inside PDF" },
      { keys: ["←", "→"], label: "Previous / Next page (or Space / Shift+Space)" },
      { keys: ["+", "−", "w", "0"], label: "Zoom In, Zoom Out, Fit Width, Fit Page" },
      { keys: ["/", "⌘F"], label: "Search full text inside active PDF" },
      { keys: ["g"], label: "Open / close Citation Knowledge Graph modal" },
      { keys: ["]"], label: "Toggle Right Inspector Panel" },
      { keys: ["Alt", "←/→"], label: "Jump back / forward in citation history" },
      { keys: ["Shift", "F"], label: "Toggle Zen Focus Reading Mode" },
    ],
  },
  {
    title: "PDF Acrobat Markup Tools",
    items: [
      { keys: ["V", "H"], label: "Text Selection tool / Hand Pan tool" },
      { keys: ["P", "B"], label: "Freehand Ink Pen / Callout Box" },
      { keys: ["N", "T"], label: "Sticky Note Pin / Direct Text Callout" },
      { keys: ["E", "R"], label: "Eraser / Rotate page 90° CW" },
      { keys: ["⌘", "Z"], label: "Undo / ⌘⇧Z Redo PDF annotations" },
      { keys: ["Esc"], label: "Exit tool, close modal, or clear search" },
    ],
  },
];

export function KeyboardShortcutsModal({ onClose }: { onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-4 py-3">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-[var(--accent)]" />
            <div>
              <h2 className="text-sm font-semibold text-[var(--ink)]">Keyboard Shortcuts</h2>
              <p className="font-mono text-[10.5px] text-[var(--muted)]">
                On Windows/Linux use Ctrl instead of ⌘
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Keyboard Shortcuts"
            className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid flex-1 gap-4 overflow-y-auto p-4 text-xs sm:grid-cols-2">
          {GROUPS.map(g => (
            <div key={g.title} className="space-y-2 rounded border border-[var(--border)] bg-[var(--surface)] p-3">
              <h3 className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[var(--accent)]">
                {g.title}
              </h3>
              <ul className="divide-y divide-[var(--border)]">
                {g.items.map(item => (
                  <li key={item.label} className="flex items-center justify-between gap-2 py-1.5">
                    <span className="text-[11.5px] text-[var(--ink-2)]">{item.label}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      {item.keys.map(k => (
                        <kbd
                          key={k}
                          className="rounded border border-[var(--border-strong)] bg-[var(--surface-alt)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--ink)]"
                        >
                          {k}
                        </kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
