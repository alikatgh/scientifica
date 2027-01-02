// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Interactive Keyboard Shortcuts Reference Modal (? key).

import { Keyboard, X } from "lucide-react";

interface ShortcutGroup {
  title: string;
  items: Array<{ keys: string[]; label: string }>;
}

const GROUPS: ShortcutGroup[] = [
  {
    title: "Global Workbench",
    items: [
      { keys: ["⌘", "K"], label: "Omni Command Palette & Offline Calculators" },
      { keys: ["⌘", "O"], label: "Open local PDF or scientific file (20+ formats)" },
      { keys: ["⌘", "⌥", "C"], label: "Copy formatted APA 7th citation for active paper" },
      { keys: ["?"], label: "Open / close Keyboard Shortcuts reference" },
      { keys: ["Esc"], label: "Close active dialog, search bar, or exit Zen Focus" },
    ],
  },
  {
    title: "Library List & Matrix Triage",
    items: [
      { keys: ["j", "k"], label: "Select next / previous paper in list" },
      { keys: ["Enter"], label: "Open selected paper in PDF Studio" },
      { keys: ["f"], label: "Toggle Favorite star on selected paper" },
      { keys: ["q"], label: "Toggle Reading Queue bookmark" },
      { keys: ["c"], label: "Copy LaTeX \\cite{citekey} command" },
    ],
  },
  {
    title: "PDF Studio Navigation",
    items: [
      { keys: ["←", "→"], label: "Previous / Next page" },
      { keys: ["+", "−"], label: "Zoom in / Zoom out" },
      { keys: ["⌘", "F"], label: "Search full text inside active PDF" },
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
      { keys: ["E"], label: "Eraser (click any markup to remove)" },
      { keys: ["⌘", "Z"], label: "Undo / ⌘⇧Z Redo PDF annotations" },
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
