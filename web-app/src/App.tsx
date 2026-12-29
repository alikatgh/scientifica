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
} from "lucide-react";
import { CommandPalette } from "./components/CommandPalette";
import { LibraryWorkspace } from "./components/LibraryWorkspace";
import { BiostatisticsStudio, LabNotebookStudio, PrismaStudio, RebuttalStudio } from "./components/ResearchStudios";
import { CollaborationStudio, ScientificToolkit } from "./components/CollaborationAndToolkit";
import type { AuthSession, LabEntry, LabRoom, Publication, RebuttalProject, ScreeningRecord } from "./engines/types";
import { fetchAulenorSession, logoutAulenor, resolveDOIorArxiv, securityHubURL, startAulenorOAuth } from "./services/network";
import { loadWorkspace, saveWorkspace, STARTER_PUBLICATIONS } from "./services/storage";

type NavDest = "all" | "favorites" | "queue" | "prisma" | "eln" | "stats" | "rebuttal" | "collab" | "toolkit";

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
  const [dark, setDark] = useState(false);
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
      {/* Quiet Top Bar */}
      <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-3">
        <div className="flex items-center gap-2">
          <button onClick={() => setSidebarOpen(s => !s)} className="rounded p-1.5 text-[var(--muted)] hover:bg-[var(--surface-alt)]" aria-label="Toggle sidebar">
            <PanelLeft className="h-4 w-4" />
          </button>
          <span className="inline-flex h-6 w-6 items-center justify-center rounded bg-[var(--accent)] text-xs font-bold text-white">S</span>
          <span className="font-serif-editorial text-sm font-bold">Scientifica</span>
          <span className="hidden rounded bg-[var(--surface-alt)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)] sm:inline">Browser · Local-First</span>
        </div>

        {/* Quiet ⌘K Omni-Trigger */}
        <button
          onClick={() => setPaletteOpen(true)}
          className="flex w-full max-w-md items-center justify-between rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-1 text-xs text-[var(--muted)] transition hover:border-[var(--accent)]"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="h-3.5 w-3.5" />
            <span>Search papers, 510+ scientific tools, units, formulas…</span>
          </span>
          <kbd className="rounded bg-[var(--surface-alt)] px-1.5 py-0.5 font-mono text-[10px]">⌘K</kbd>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setShowAddDOI(true)}
            className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-2.5 py-1 text-xs font-semibold text-white hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" /> Add DOI
          </button>
          <button onClick={() => setDark(d => !d)} className="rounded p-1.5 text-[var(--muted)] hover:bg-[var(--surface-alt)]" aria-label="Toggle theme">
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {/* Optional Aulenor Unified SSO & 2FA Hub */}
          <div className="relative">
            <button
              onClick={() => setAuthMenuOpen(o => !o)}
              className="rounded-md border border-[var(--border)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--surface-alt)]"
            >
              {auth.authenticated ? auth.user?.name?.split(" ")[0] ?? "Account" : "Sign In"}
            </button>
            {authMenuOpen && (
              <div className="absolute right-0 top-9 z-40 w-60 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 shadow-xl text-xs">
                {auth.authenticated ? (
                  <div className="space-y-1.5">
                    <div className="border-b border-[var(--border)] px-2 py-1.5">
                      <div className="font-semibold">{auth.user?.name}</div>
                      <div className="truncate text-[11px] text-[var(--muted)]">{auth.user?.email}</div>
                      <div className="mt-1 text-[10px] text-[var(--accent)]">
                        2FA Status: {auth.user?.totpEnabled ? "Enabled" : "Not enabled (opt-in)"}
                      </div>
                    </div>
                    <a
                      href={securityHubURL()}
                      className="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-[var(--surface-alt)]"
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
                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-red-600 hover:bg-red-500/10"
                    >
                      <LogOut className="h-3.5 w-3.5" /> Sign Out
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div className="px-2 py-1 text-[11px] text-[var(--muted)]">Optional Aulenor SSO (local mode needs no account)</div>
                    <button onClick={() => startAulenorOAuth("google")} className="w-full rounded px-2 py-1.5 text-left hover:bg-[var(--surface-alt)]">Continue with Google</button>
                    <button onClick={() => startAulenorOAuth("github")} className="w-full rounded px-2 py-1.5 text-left hover:bg-[var(--surface-alt)]">Continue with GitHub</button>
                    <button onClick={() => startAulenorOAuth("apple")} className="w-full rounded px-2 py-1.5 text-left hover:bg-[var(--surface-alt)]">Continue with Apple</button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main 3-Pane Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {sidebarOpen && (
          <nav className="w-52 shrink-0 overflow-y-auto border-r border-[var(--border)] bg-[var(--surface)]/70 p-2.5 text-xs">
            <div className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">Library</div>
            <SideItem icon={<BookOpen className="h-3.5 w-3.5" />} label="All Papers" count={publications.length} active={dest === "all"} onClick={() => setDest("all")} />
            <SideItem icon={<Star className="h-3.5 w-3.5" />} label="Favorites" count={publications.filter(p => p.isFavorite).length} active={dest === "favorites"} onClick={() => setDest("favorites")} />
            <SideItem icon={<Bookmark className="h-3.5 w-3.5" />} label="Reading Queue" count={publications.filter(p => p.inReadingQueue).length} active={dest === "queue"} onClick={() => setDest("queue")} />

            <div className="mb-1 mt-4 px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">Research Studio</div>
            <SideItem icon={<CheckSquare className="h-3.5 w-3.5" />} label="PRISMA Review" count={screeningRecords.length} active={dest === "prisma"} onClick={() => setDest("prisma")} />
            <SideItem icon={<FlaskConical className="h-3.5 w-3.5" />} label="Lab Notebook" count={labEntries.length} active={dest === "eln"} onClick={() => setDest("eln")} />
            <SideItem icon={<BarChart3 className="h-3.5 w-3.5" />} label="Biostatistics" active={dest === "stats"} onClick={() => setDest("stats")} />
            <SideItem icon={<MessageSquareText className="h-3.5 w-3.5" />} label="Peer Review" count={rebuttalProjects.length} active={dest === "rebuttal"} onClick={() => setDest("rebuttal")} />
            <SideItem icon={<Users className="h-3.5 w-3.5" />} label="Collaboration" count={labRooms.length} active={dest === "collab"} onClick={() => setDest("collab")} />
            <SideItem icon={<Wrench className="h-3.5 w-3.5" />} label="Toolkit (⌘K)" active={dest === "toolkit"} onClick={() => setDest("toolkit")} />

            <div className="mt-6 border-t border-[var(--border)] pt-3 px-2 text-[11px] text-[var(--muted)]">
              <a href="https://scientifica.aulenor.com/roadmap.html" target="_blank" rel="noreferrer" className="hover:text-[var(--accent)] hover:underline">
                Native macOS · iOS · Android · Linux CLI →
              </a>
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

      {/* Add DOI Modal */}
      {showAddDOI && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 px-4" onClick={() => setShowAddDOI(false)}>
          <div className="w-full max-w-md rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-2xl" onClick={e => e.stopPropagation()}>
            <h3 className="text-sm font-semibold">Add Paper by DOI, arXiv ID, or Title</h3>
            <p className="mt-1 text-xs text-[var(--muted)]">Resolves live metadata &amp; retraction status directly via Crossref / OpenAlex.</p>
            <input
              autoFocus
              value={doiInput}
              onChange={e => setDoiInput(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") handleResolveDOI(); }}
              placeholder="e.g. 10.1038/s41586-021-03819-2"
              className="mt-3 w-full rounded border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-xs outline-none focus:border-[var(--accent)]"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={() => setShowAddDOI(false)} className="rounded border border-[var(--border)] px-3 py-1.5 text-xs">Cancel</button>
              <button disabled={resolvingDOI} onClick={handleResolveDOI} className="rounded bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                {resolvingDOI ? "Resolving…" : "Resolve & Add"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quiet ⌘K Command Palette */}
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
        <div className="fixed bottom-4 right-4 z-50 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs font-medium shadow-lg">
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
      className={`mb-0.5 flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left transition ${
        active ? "bg-[var(--accent)]/12 font-semibold text-[var(--accent)]" : "text-[var(--ink)] hover:bg-[var(--surface-alt)]"
      }`}
    >
      <span className="flex items-center gap-2">{icon}<span>{label}</span></span>
      {count !== undefined && count > 0 && <span className="font-mono text-[10px] text-[var(--muted)]">{count}</span>}
    </button>
  );
}
