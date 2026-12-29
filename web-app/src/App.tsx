// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import { useEffect, useState } from "react";
import {
  BookOpen,
  Star,
  Bookmark,
  CheckSquare,
  FlaskConical,
  BarChart3,
  MessageSquareText,
  Users,
  Wrench,
  Search,
  Plus,
  Moon,
  Sun,
  Shield,
  LogOut,
  PanelLeft,
  ExternalLink,
  HardDrive,
} from "lucide-react";
import { CommandPalette } from "./components/CommandPalette";
import { LibraryWorkspace } from "./components/LibraryWorkspace";
import { BiostatisticsStudio, LabNotebookStudio, PrismaStudio, RebuttalStudio } from "./components/ResearchStudios";
import { CollaborationStudio, ScientificToolkit } from "./components/CollaborationAndToolkit";
import { TOTAL_INDEXED_CAPABILITIES } from "./engines/scientificData";
import type { AuthSession, LabEntry, LabRoom, Publication, RebuttalProject, ScreeningRecord } from "./engines/types";
import { fetchAulenorSession, logoutAulenor, resolveDOIorArxiv, securityHubURL, startAulenorOAuth } from "./services/network";
import { loadWorkspace, saveWorkspace, STARTER_PUBLICATIONS } from "./services/storage";

type NavDest = "all" | "favorites" | "queue" | "prisma" | "eln" | "stats" | "rebuttal" | "collab" | "toolkit";

const DEST_TITLES: Record<NavDest, string> = {
  all: "Library · All Papers",
  favorites: "Library · Favorites",
  queue: "Library · Reading Queue",
  prisma: "PRISMA 2020 Systematic Review",
  eln: "Electronic Lab Notebook (SHA-256)",
  stats: "Biostatistics & Forest Plots",
  rebuttal: "Peer Review & Rebuttals",
  collab: "Lab Rooms & .scientifica-pack",
  toolkit: "510+ Offline Scientific Toolkit",
};

export default function App() {
  const [loaded, setLoaded] = useState(false);
  const [publications, setPublications] = useState<Publication[]>(STARTER_PUBLICATIONS);
  const [screeningRecords, setScreeningRecords] = useState<ScreeningRecord[]>([]);
  const [labEntries, setLabEntries] = useState<LabEntry[]>([]);
  const [rebuttalProjects, setRebuttalProjects] = useState<RebuttalProject[]>([]);
  const [labRooms, setLabRooms] = useState<LabRoom[]>([]);
  const [researcherName, setResearcherName] = useState("Researcher");
  const [researcherORCID, setResearcherORCID] = useState("");

  const [dest, setDest] = useState<NavDest>("all");
  const [toolkitTab, setToolkitTab] = useState("chemistry");
  const [selectedPubID, setSelectedPubID] = useState<string | null>(STARTER_PUBLICATIONS[0]?.id ?? null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [dark, setDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("scientifica-theme");
      if (saved) return saved === "dark";
      return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
    } catch {
      return false;
    }
  });
  const [toast, setToast] = useState<string | null>(null);

  const [showAddDOI, setShowAddDOI] = useState(false);
  const [doiInput, setDoiInput] = useState("");
  const [resolvingDOI, setResolvingDOI] = useState(false);

  const [auth, setAuth] = useState<AuthSession>({ authenticated: false });
  const [authMenuOpen, setAuthMenuOpen] = useState(false);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(curr => (curr === msg ? null : curr)), 4000);
  };

  useEffect(() => {
    loadWorkspace().then(snap => {
      setPublications(snap.publications);
      setScreeningRecords(snap.screeningRecords);
      setLabEntries(snap.labEntries);
      setRebuttalProjects(snap.rebuttalProjects);
      setLabRooms(snap.labRooms);
      setResearcherName(snap.researcherName);
      setResearcherORCID(snap.researcherORCID);
      setSelectedPubID(snap.publications[0]?.id ?? null);
      setLoaded(true);
    });
    fetchAulenorSession().then(sess => {
      setAuth(sess);
      if (sess.authenticated && sess.user?.name) {
        setResearcherName(curr => (curr === "Researcher" ? sess.user!.name : curr));
      }
    });
  }, []);

  useEffect(() => {
    if (!loaded) return;
    saveWorkspace({ publications, screeningRecords, labEntries, rebuttalProjects, labRooms, researcherName, researcherORCID });
  }, [loaded, publications, screeningRecords, labEntries, rebuttalProjects, labRooms, researcherName, researcherORCID]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    try {
      localStorage.setItem("scientifica-theme", dark ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
  }, [dark]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen(o => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const handleResolveDOI = async () => {
    if (!doiInput.trim()) return;
    setResolvingDOI(true);
    try {
      const pub = await resolveDOIorArxiv(doiInput);
      setPublications(prev => [pub, ...prev]);
      setSelectedPubID(pub.id);
      setDest("all");
      setDoiInput("");
      setShowAddDOI(false);
      notify(`Resolved '${pub.title.slice(0, 48)}' (${pub.integrityStatus}).`);
    } catch (e) {
      notify(`Lookup failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setResolvingDOI(false);
    }
  };

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[var(--bg)] text-[var(--ink)]">
      {/* Precision Top Instrument Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-3">
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setSidebarOpen(s => !s)}
            className="rounded-md p-1.5 text-[var(--muted)] transition hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            aria-label="Toggle navigation rail"
            title="Toggle navigation rail"
          >
            <PanelLeft className="h-4 w-4" />
          </button>
          <a href="https://scientifica.aulenor.com" className="flex items-center gap-2 text-[var(--ink)] hover:opacity-90" title="Scientifica Home">
            <img src="/favicon.svg" alt="Scientifica reticle mark" className="h-6 w-6 rounded-md" />
            <span className="text-[14px] font-bold tracking-tight">Scientifica</span>
          </a>
          <span className="hidden items-center gap-1.5 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--muted)] lg:inline-flex">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--ok)]" />
            {loaded ? "Local IndexedDB" : "Loading vault…"}
          </span>
        </div>

        {/* Precision ⌘K Omni-Trigger */}
        <button
          onClick={() => setPaletteOpen(true)}
          className="group flex w-full max-w-lg items-center justify-between rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--muted)] transition hover:border-[var(--accent)] hover:text-[var(--ink)]"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span className="truncate">Search library or calculate (532 nm to eV, MW CuSO4·5H2O, grim)…</span>
          </span>
          <span className="ml-2 flex shrink-0 items-center gap-1.5">
            <span className="hidden font-mono text-[10px] text-[var(--muted)] sm:inline">{TOTAL_INDEXED_CAPABILITIES}+</span>
            <kbd className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--ink)]">⌘K</kbd>
          </span>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setShowAddDOI(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[var(--accent-hover)] active:translate-y-px"
          >
            <Plus className="h-3.5 w-3.5" /> Add DOI
          </button>
          <button
            onClick={() => setDark(d => !d)}
            className="rounded-md border border-transparent p-1.5 text-[var(--muted)] transition hover:border-[var(--border)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            aria-label="Toggle dark instrument mode"
            title={dark ? "Switch to light porcelain mode" : "Switch to dark obsidian mode"}
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {/* Optional Aulenor Unified SSO & Opt-In 2FA Hub */}
          <div className="relative">
            <button
              onClick={() => setAuthMenuOpen(o => !o)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:bg-[var(--surface-alt)]"
            >
              {auth.authenticated ? (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--ok)]" />
                  <span>{auth.user?.name?.split(" ")[0] ?? "Account"}</span>
                </>
              ) : (
                "Sign In"
              )}
            </button>
            {authMenuOpen && (
              <div className="absolute right-0 top-10 z-40 w-64 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs shadow-2xl">
                {auth.authenticated ? (
                  <div className="space-y-1.5">
                    <div className="border-b border-[var(--border)] px-2 py-2">
                      <div className="font-semibold text-[var(--ink)]">{auth.user?.name}</div>
                      <div className="truncate font-mono text-[11px] text-[var(--muted)]">{auth.user?.email}</div>
                      <div className="mt-1.5 inline-flex items-center gap-1.5 rounded bg-[var(--surface-alt)] px-2 py-0.5 font-mono text-[10px] text-[var(--accent)]">
                        2FA: {auth.user?.totpEnabled ? "Active (TOTP)" : "Not enabled (opt-in)"}
                      </div>
                    </div>
                    <a
                      href={securityHubURL()}
                      className="flex items-center gap-2 rounded-md px-2 py-1.5 font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                    >
                      <Shield className="h-3.5 w-3.5 text-[var(--accent)]" /> Set up / Manage 2FA
                    </a>
                    <button
                      onClick={async () => {
                        await logoutAulenor();
                        setAuth({ authenticated: false });
                        setAuthMenuOpen(false);
                        notify("Signed out of Aulenor SSO.");
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left font-medium text-red-600 hover:bg-red-500/10 dark:text-red-400"
                    >
                      <LogOut className="h-3.5 w-3.5" /> Sign Out
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div className="px-2 py-1.5 text-[11px] text-[var(--muted)]">Optional Aulenor SSO. Full local mode requires no account.</div>
                    <button onClick={() => startAulenorOAuth("google")} className="w-full rounded-md px-2.5 py-1.5 text-left font-medium hover:bg-[var(--surface-alt)]">Continue with Google</button>
                    <button onClick={() => startAulenorOAuth("github")} className="w-full rounded-md px-2.5 py-1.5 text-left font-medium hover:bg-[var(--surface-alt)]">Continue with GitHub</button>
                    <button onClick={() => startAulenorOAuth("apple")} className="w-full rounded-md px-2.5 py-1.5 text-left font-medium hover:bg-[var(--surface-alt)]">Continue with Apple</button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main 3-Pane Instrument Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {sidebarOpen && (
          <nav className="flex w-56 shrink-0 flex-col justify-between overflow-y-auto border-r border-[var(--border)] bg-[var(--surface)] p-2.5 text-xs">
            <div>
              <div className="mb-1.5 px-2.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">Library</div>
              <SideItem icon={<BookOpen className="h-3.5 w-3.5" />} label="All Papers" count={publications.length} active={dest === "all"} onClick={() => setDest("all")} />
              <SideItem icon={<Star className="h-3.5 w-3.5" />} label="Favorites" count={publications.filter(p => p.isFavorite).length} active={dest === "favorites"} onClick={() => setDest("favorites")} />
              <SideItem icon={<Bookmark className="h-3.5 w-3.5" />} label="Reading Queue" count={publications.filter(p => p.inReadingQueue).length} active={dest === "queue"} onClick={() => setDest("queue")} />

              <div className="mb-1.5 mt-5 px-2.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">Research Studio</div>
              <SideItem icon={<CheckSquare className="h-3.5 w-3.5" />} label="PRISMA Review" count={screeningRecords.length} active={dest === "prisma"} onClick={() => setDest("prisma")} />
              <SideItem icon={<FlaskConical className="h-3.5 w-3.5" />} label="Lab Notebook" count={labEntries.length} active={dest === "eln"} onClick={() => setDest("eln")} />
              <SideItem icon={<BarChart3 className="h-3.5 w-3.5" />} label="Biostatistics" active={dest === "stats"} onClick={() => setDest("stats")} />
              <SideItem icon={<MessageSquareText className="h-3.5 w-3.5" />} label="Peer Review" count={rebuttalProjects.length} active={dest === "rebuttal"} onClick={() => setDest("rebuttal")} />
              <SideItem icon={<Users className="h-3.5 w-3.5" />} label="Collaboration" count={labRooms.length} active={dest === "collab"} onClick={() => setDest("collab")} />
              <SideItem icon={<Wrench className="h-3.5 w-3.5" />} label="510+ Toolkit" active={dest === "toolkit"} onClick={() => setDest("toolkit")} />
            </div>

            <div className="mt-6 space-y-2 border-t border-[var(--border)] pt-3">
              <button
                onClick={() => setPaletteOpen(true)}
                className="flex w-full items-center justify-between rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-2 text-left text-[11px] font-medium text-[var(--muted)] transition hover:border-[var(--accent)] hover:text-[var(--ink)]"
              >
                <span>Quick Calculate</span>
                <kbd className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[10px]">⌘K</kbd>
              </button>
              <div className="space-y-1 px-1.5 pt-1 text-[11px] text-[var(--muted)]">
                <a href="https://scientifica.aulenor.com/roadmap.html" target="_blank" rel="noreferrer" className="flex items-center justify-between py-0.5 hover:text-[var(--accent)]">
                  <span>Native macOS · Linux CLI</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a href="https://retypeset.aulenor.com/app.html" target="_blank" rel="noreferrer" className="flex items-center justify-between py-0.5 hover:text-[var(--accent)]">
                  <span>Retypeset PDF Restorer</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          </nav>
        )}

        <main className="min-w-0 flex-1 overflow-hidden">
          {(dest === "all" || dest === "favorites" || dest === "queue") && (
            <LibraryWorkspace
              publications={publications}
              filter={dest}
              selectedID={selectedPubID}
              onSelect={setSelectedPubID}
              onUpdatePub={pub => setPublications(prev => prev.map(p => (p.id === pub.id ? pub : p)))}
              onDeletePub={id => {
                setPublications(prev => prev.filter(p => p.id !== id));
                notify("Removed publication from local library.");
              }}
              onToast={notify}
            />
          )}
          {dest === "prisma" && (
            <PrismaStudio
              publications={publications}
              records={screeningRecords}
              reviewerName={researcherName}
              onSaveRecord={rec =>
                setScreeningRecords(prev => {
                  const idx = prev.findIndex(r => r.publicationID === rec.publicationID);
                  return idx >= 0 ? prev.map((r, i) => (i === idx ? rec : r)) : [...prev, rec];
                })
              }
              onToast={notify}
            />
          )}
          {dest === "eln" && (
            <LabNotebookStudio
              entries={labEntries}
              researcherName={researcherName}
              onSaveEntry={e =>
                setLabEntries(prev => {
                  const idx = prev.findIndex(x => x.id === e.id);
                  return idx >= 0 ? prev.map((x, i) => (i === idx ? e : x)) : [e, ...prev];
                })
              }
              onDeleteEntry={id => setLabEntries(prev => prev.filter(x => x.id !== id))}
              onToast={notify}
            />
          )}
          {dest === "stats" && <BiostatisticsStudio />}
          {dest === "rebuttal" && (
            <RebuttalStudio
              projects={rebuttalProjects}
              publications={publications}
              researcherName={researcherName}
              onSaveProject={p =>
                setRebuttalProjects(prev => {
                  const idx = prev.findIndex(x => x.id === p.id);
                  return idx >= 0 ? prev.map((x, i) => (i === idx ? p : x)) : [p, ...prev];
                })
              }
              onToast={notify}
            />
          )}
          {dest === "collab" && (
            <CollaborationStudio
              rooms={labRooms}
              publications={publications}
              screeningRecords={screeningRecords}
              labEntries={labEntries}
              rebuttalProjects={rebuttalProjects}
              researcherName={researcherName}
              researcherORCID={researcherORCID}
              onSaveRoom={r =>
                setLabRooms(prev => {
                  const idx = prev.findIndex(x => x.id === r.id);
                  return idx >= 0 ? prev.map((x, i) => (i === idx ? r : x)) : [r, ...prev];
                })
              }
              onImportPack={pack => {
                if (pack.publications) setPublications(pack.publications);
                if (pack.screeningRecords) setScreeningRecords(pack.screeningRecords);
                if (pack.labEntries) setLabEntries(pack.labEntries);
                if (pack.rebuttalProjects) setRebuttalProjects(pack.rebuttalProjects);
              }}
              onToast={notify}
            />
          )}
          {dest === "toolkit" && (
            <ScientificToolkit activeTab={toolkitTab} onTabChange={setToolkitTab} researcherName={researcherName} onToast={notify} />
          )}
        </main>
      </div>

      {/* Precision Bottom Status Bar */}
      <footer className="flex h-7 shrink-0 items-center justify-between border-t border-[var(--border)] bg-[var(--surface)] px-3 font-mono text-[10.5px] text-[var(--muted)]">
        <div className="flex items-center gap-3 truncate">
          <span className="font-semibold text-[var(--ink)]">{DEST_TITLES[dest]}</span>
          <span className="hidden sm:inline">·</span>
          <span className="hidden items-center gap-1 sm:inline-flex">
            <HardDrive className="h-3 w-3" /> {publications.length} papers · {labEntries.length} ELN · {screeningRecords.length} PRISMA
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden md:inline">0 telemetry · {TOTAL_INDEXED_CAPABILITIES}+ offline instruments</span>
          <button onClick={() => setPaletteOpen(true)} className="font-semibold text-[var(--accent)] hover:underline">
            ⌘K Palette
          </button>
        </div>
      </footer>

      {/* Add DOI Modal */}
      {showAddDOI && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 backdrop-blur-[2px]" onClick={() => setShowAddDOI(false)}>
          <div className="w-full max-w-md rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[var(--accent)]">Crossref · OpenAlex · arXiv</div>
            <h3 className="mt-1 text-base font-bold">Add Paper by DOI, arXiv ID, or Title</h3>
            <p className="mt-1 text-xs text-[var(--muted)]">Resolves live bibliographic metadata and retraction status directly from public open registries.</p>
            <input
              autoFocus
              value={doiInput}
              onChange={e => setDoiInput(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") handleResolveDOI(); }}
              placeholder="10.1038/s41586-021-03819-2"
              className="mt-3.5 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-xs outline-none focus:border-[var(--accent)]"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={() => setShowAddDOI(false)} className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--surface-alt)]">Cancel</button>
              <button disabled={resolvingDOI} onClick={handleResolveDOI} className="rounded-md bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50">
                {resolvingDOI ? "Resolving…" : "Resolve & Add"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Precision ⌘K Command Palette */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        publications={publications}
        onNavigate={(d, sub) => {
          setDest(d === "library" ? "all" : (d as NavDest));
          if (sub) setToolkitTab(sub);
        }}
        onOpenPaper={id => {
          setSelectedPubID(id);
          setDest("all");
        }}
        onToast={notify}
      />

      {/* Quiet Status Toast */}
      {toast && (
        <div className="fixed bottom-10 right-4 z-50 rounded-md border border-[var(--border)] bg-[var(--ink)] px-3.5 py-2 text-xs font-medium text-[var(--bg)] shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}

function SideItem({ icon, label, count, active, onClick }: { icon: React.ReactNode; label: string; count?: number; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`relative mb-0.5 flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left transition ${
        active
          ? "bg-[var(--accent)]/12 font-semibold text-[var(--accent)] before:absolute before:inset-y-1 before:left-0 before:w-0.5 before:rounded-full before:bg-[var(--accent)]"
          : "text-[var(--ink)] hover:bg-[var(--surface-alt)]"
      }`}
    >
      <span className="flex items-center gap-2.5">{icon}<span>{label}</span></span>
      {count !== undefined && count > 0 && (
        <span className="tabular-nums rounded bg-[var(--surface-alt)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">{count}</span>
      )}
    </button>
  );
}
