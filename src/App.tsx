import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Calculator,
  Compass,
  KeyRound,
  LayoutDashboard,
  Moon,
  RefreshCw,
  Sun,
  Wifi,
  WifiOff,
} from 'lucide-react';
import AnimatedContent from '@/components/reactbits/AnimatedContent/AnimatedContent';
import { DashboardView, type TodoItem } from '@/components/DashboardView';
import { PapersView } from '@/components/PapersView';
import { ArenaView, type ActiveSession } from '@/components/ArenaView';
import { ExplorerView } from '@/components/ExplorerView';
import { KeyImporterView } from '@/components/KeyImporterView';
import { SpeedMathView } from '@/components/SpeedMathView';
import { api } from '@/lib/api';
import { scheduleTodoNotifications } from '@/lib/notifications';
import { deleteOfflinePack, listOfflinePacks, saveOfflinePack, type StoredPackEntry } from '@/lib/offlineDb';
import type { AnalyticsResponse, HealthStats, OfflinePack, PaperSet, QuestionRecord, TopicUnit } from '@/types';

type TabKey = 'dashboard' | 'papers' | 'speed' | 'explorer' | 'keys' | 'arena';

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('netforge_theme') : null;
    return saved === 'dark' ? 'dark' : 'light';
  });
  const isLight = theme === 'light';

  const [tab, setTab] = useState<TabKey>('dashboard');
  const [papersTab, setPapersTab] = useState<'PAPER_2' | 'PAPER_1' | 'MATHS'>('PAPER_2');
  const [online, setOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [health, setHealth] = useState<HealthStats | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [papers, setPapers] = useState<PaperSet[]>([]);
  const [topics, setTopics] = useState<TopicUnit[]>([]);
  const [offlinePacks, setOfflinePacks] = useState<StoredPackEntry[]>([]);
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set());
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [activeSession, setActiveSession] = useState<ActiveSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === 'light' ? 'dark' : 'light';
      window.localStorage.setItem('netforge_theme', next);
      return next;
    });
  };

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3500);
  };

  const refreshTodos = useCallback(async () => {
    try {
      const res = await api.todos();
      setTodos(res.todos);
      scheduleTodoNotifications(res.todos);
    } catch {
      // Ignore when offline
    }
  }, []);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const packs = await listOfflinePacks();
    setOfflinePacks(packs);

    try {
      const synced = await api.syncPendingAttempts();
      if (synced > 0) notify(`Synced ${synced} offline mock attempt(s) to database.`);

      const [h, pRes, aRes, bRes, tRes] = await Promise.all([
        api.health(),
        api.papers(),
        api.analytics(),
        api.bookmarks(),
        api.todos().catch(() => ({ todos: [] })),
      ]);
      setHealth(h);
      setPapers(pRes.papers);
      setTopics(pRes.topics);
      setAnalytics(aRes);
      setBookmarkedIds(new Set(bRes.bookmarks.map((b) => String(b.question_id))));
      setTodos(tRes.todos);
      scheduleTodoNotifications(tRes.todos);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach /api';
      if (packs.length > 0) {
        setPapers(packs.flatMap((x) => x.pack.papers));
        setTopics(packs[0]?.pack.topics || []);
        setLoadError(`Offline mode active (${packs.length} pack(s) available locally).`);
      } else {
        setLoadError(`Failed to load database (${msg}). Ensure npm run dev or Turso env vars are active.`);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAll();
    const onOnline = () => {
      setOnline(true);
      refreshAll();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [refreshAll]);

  const launchFullMock = async () => {
    try {
      const res = await api.questions({ mode: 'full_300_mock' });
      setActiveSession({
        id: `att_${Date.now()}`,
        title: res.title || 'Full NTA 300-Mark Mock',
        mode: 'FULL_300_MOCK',
        paper_ids: Array.from(new Set(res.questions.map((q) => q.paper_id))),
        questions: res.questions,
        durationMinutes: 180,
        studyMode: false,
      });
      setTab('arena');
    } catch {
      notify('Connect online or launch an Offline Pack from Test Series.');
    }
  };

  const launchWeakSprint = async (topicId?: string) => {
    try {
      const res = topicId
        ? await api.questions({ topic_id: topicId, mode: 'random_drill', keyed_only: '1', limit: 15 })
        : await api.questions({ mode: 'weak_repair', keyed_only: '1', limit: 15 });
      let qs = res.questions;
      if (qs.length === 0 && topicId) {
        const fallback = await api.questions({ topic_id: topicId, mode: 'random_drill', limit: 15 });
        qs = fallback.questions;
      }
      setActiveSession({
        id: `att_${Date.now()}`,
        title: topicId ? `Targeted Unit Drill (${qs.length} Qs)` : 'Weekday 15-Q Weak-Topic Sprint',
        mode: topicId ? 'TOPIC_DRILL' : 'WEAK_TOPIC_REPAIR',
        paper_ids: Array.from(new Set(qs.map((q) => q.paper_id))),
        questions: qs,
        durationMinutes: 20,
        studyMode: false,
      });
      setTab('arena');
    } catch {
      notify('Offline: launch any saved Offline Pack from Test Series.');
    }
  };

  const startPaperMock = async (paper: PaperSet, studyMode: boolean) => {
    try {
      const res = await api.questions({ paper_id: paper.id, limit: 1200 });
      setActiveSession({
        id: `att_${Date.now()}`,
        title: paper.title,
        mode: paper.paper_type === 'PAPER_1' ? 'PAPER_1_MOCK' : 'PAPER_2_MOCK',
        paper_ids: [paper.id],
        questions: res.questions,
        durationMinutes: paper.total_questions <= 50 ? 60 : 120,
        studyMode,
      });
      setTab('arena');
    } catch {
      const local = offlinePacks.find((p) => p.id === paper.id);
      if (local) {
        startOfflinePack(local);
      } else {
        notify('Offline: please save this paper offline first.');
      }
    }
  };

  const startOfflinePack = (entry: StoredPackEntry) => {
    setActiveSession({
      id: `att_${Date.now()}`,
      title: `${entry.title} (Offline)`,
      mode: 'OFFLINE_SYNC',
      paper_ids: entry.pack.papers.map((p) => p.id),
      questions: entry.pack.questions,
      durationMinutes: entry.question_count <= 50 ? 60 : 120,
      studyMode: false,
    });
    setTab('arena');
  };

  const handleSaveOffline = async (paper: PaperSet) => {
    const pack = await api.downloadPack([paper.id]);
    await saveOfflinePack({
      id: paper.id,
      title: paper.title,
      paper_type: paper.paper_type,
      saved_at: new Date().toISOString(),
      question_count: pack.questions.length,
      pack,
    });
    setOfflinePacks(await listOfflinePacks());
    notify(`Saved "${paper.title}" (${pack.questions.length} Qs) for offline use.`);
  };

  const handleDownloadJson = async (paper: PaperSet) => {
    const pack = await api.downloadPack([paper.id]);
    const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${paper.id}_offline_pack.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify(`Downloaded ${paper.title} JSON pack.`);
  };

  const handleDeletePaper = async (paper: PaperSet) => {
    await api.deletePaper(paper.id);
    await deleteOfflinePack(paper.id).catch(() => {});
    notify(`Removed "${paper.title}" from database.`);
    await refreshAll();
  };

  const handleImportOfflineFile = async (pack: OfflinePack) => {
    const firstPaper = pack.papers[0];
    const id = firstPaper?.id || `pack_${Date.now()}`;
    const title = firstPaper?.title || `Imported Pack (${pack.questions.length} Qs)`;
    await saveOfflinePack({
      id,
      title,
      paper_type: firstPaper?.paper_type || 'PAPER_2',
      saved_at: new Date().toISOString(),
      question_count: pack.questions.length,
      pack,
    });
    setOfflinePacks(await listOfflinePacks());
    notify(`Loaded "${title}" into Offline Vault.`);
  };

  const handleToggleBookmark = async (q: QuestionRecord) => {
    const exists = bookmarkedIds.has(q.id);
    setBookmarkedIds((prev) => {
      const next = new Set(prev);
      if (exists) next.delete(q.id);
      else next.add(q.id);
      return next;
    });
    try {
      await api.toggleBookmark({ question_id: q.id, remove: exists, tag: 'REVISIT' });
    } catch {
      notify('Bookmarks require online connection.');
    }
  };

  const navItems: Array<{ key: TabKey; label: string; mobileLabel: string; icon: React.ReactNode }> = [
    { key: 'dashboard', label: 'Home', mobileLabel: 'Home', icon: <LayoutDashboard className="h-4 w-4" /> },
    { key: 'papers', label: 'Test Series', mobileLabel: 'Tests', icon: <BookOpen className="h-4 w-4" /> },
    { key: 'speed', label: 'Tables & Squares', mobileLabel: 'Speed', icon: <Calculator className="h-4 w-4" /> },
    { key: 'explorer', label: 'PYQ Bank', mobileLabel: 'PYQs', icon: <Compass className="h-4 w-4" /> },
    { key: 'keys', label: 'Add Paper & Keys', mobileLabel: 'Import', icon: <KeyRound className="h-4 w-4" /> },
  ];

  return (
    <div className={`min-h-screen transition-colors ${isLight ? 'bg-[#F8FAFC] text-slate-900' : 'bg-zinc-950 text-zinc-100'}`}>
      {/* Clean Academic Top Header (Unacademy / Adda247 style) */}
      <header
        className={`border-b sticky top-0 z-30 backdrop-blur-md ${
          isLight ? 'border-slate-200 bg-white/95' : 'border-zinc-900 bg-zinc-950/95'
        }`}
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-5 h-14 flex items-center justify-between gap-3">
          {/* Brand */}
          <button
            type="button"
            onClick={() => setTab('dashboard')}
            className="flex items-center gap-2.5 shrink-0 text-left"
          >
            <img src="/favicon.svg" alt="NETForge" className="h-8 w-8 rounded-lg shadow-xs" />
            <div className="leading-tight">
              <div className={`font-extrabold tracking-tight text-sm sm:text-base ${isLight ? 'text-slate-900' : 'text-white'}`}>
                NETForge <span className="text-indigo-600">JRF</span>
              </div>
              <div className={`text-[10px] font-medium hidden sm:block ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                UGC NET Paper 1 &amp; Paper 2 (LIS)
              </div>
            </div>
          </button>

          {/* Desktop Navigation Tabs */}
          <nav className="hidden md:flex items-center gap-1">
            {navItems.map((item) => {
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold transition ${
                    active
                      ? isLight
                        ? 'bg-indigo-50 text-indigo-700 border border-indigo-200/80'
                        : 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                      : isLight
                      ? 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Status & Theme Toggle */}
          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold border ${
                online
                  ? isLight
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : isLight
                  ? 'border-amber-200 bg-amber-50 text-amber-700'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
              }`}
            >
              {online ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              <span className="hidden sm:inline">{online ? 'Synced' : 'Offline'}</span>
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle Light/Dark theme"
              className={`rounded-xl border p-2 transition ${
                isLight
                  ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white'
              }`}
            >
              {isLight ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-3 sm:px-5 pt-4 sm:pt-6">
        {loadError && (
          <div
            className={`mb-4 rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm ${
              isLight ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
            }`}
          >
            <span>{loadError}</span>
            <button
              type="button"
              onClick={refreshAll}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Retry
            </button>
          </div>
        )}

        {loading && !health ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 py-12">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className={`h-28 rounded-2xl animate-pulse ${isLight ? 'bg-slate-200/70' : 'bg-zinc-900'}`}
              />
            ))}
          </div>
        ) : (
          <AnimatedContent key={tab} trigger="mount" distance={8} duration={0.22}>
            {tab === 'dashboard' && (
              <DashboardView
                theme={theme}
                health={health}
                analytics={analytics}
                todos={todos}
                onRefreshTodos={refreshTodos}
                onNotify={notify}
                onLaunchFullMock={launchFullMock}
                onLaunchWeakSprint={launchWeakSprint}
                onOpenPapers={(nextSub = 'PAPER_2') => {
                  setPapersTab(nextSub);
                  setTab('papers');
                }}
                onOpenSpeedMath={() => setTab('speed')}
                onOpenKeyImporter={() => setTab('keys')}
              />
            )}
            {tab === 'papers' && (
              <PapersView
                key={papersTab}
                theme={theme}
                initialTab={papersTab}
                papers={papers}
                offlinePacks={offlinePacks}
                onStartPaperMock={startPaperMock}
                onStartOfflinePack={startOfflinePack}
                onSaveOffline={handleSaveOffline}
                onDownloadJson={handleDownloadJson}
                onDeleteOffline={async (id) => {
                  await deleteOfflinePack(id);
                  setOfflinePacks(await listOfflinePacks());
                }}
                onImportOfflineFile={handleImportOfflineFile}
                onDeletePaper={handleDeletePaper}
              />
            )}
            {tab === 'speed' && <SpeedMathView theme={theme} />}
            {tab === 'arena' && activeSession && (
              <ArenaView
                theme={theme}
                session={activeSession}
                bookmarkedIds={bookmarkedIds}
                onToggleBookmark={handleToggleBookmark}
                onSubmitAttempt={async (payload) => {
                  const res = await api.submitAttempt(payload);
                  refreshAll();
                  return res;
                }}
                onExit={() => setTab('dashboard')}
              />
            )}
            {tab === 'explorer' && (
              <ExplorerView
                theme={theme}
                topics={topics}
                bookmarkedIds={bookmarkedIds}
                onToggleBookmark={handleToggleBookmark}
              />
            )}
            {tab === 'keys' && (
              <KeyImporterView
                theme={theme}
                papers={papers}
                topics={topics}
                onKeysUpdated={refreshAll}
                onDeletePaper={handleDeletePaper}
                onStartImportedPaper={async (paperId, title, paperType) => {
                  try {
                    const res = await api.questions({ paper_id: paperId, limit: 1200 });
                    setActiveSession({
                      id: `att_${Date.now()}`,
                      title,
                      mode: paperType === 'PAPER_1' ? 'PAPER_1_MOCK' : 'PAPER_2_MOCK',
                      paper_ids: [paperId],
                      questions: res.questions,
                      durationMinutes: res.questions.length <= 50 ? 60 : 120,
                      studyMode: false,
                    });
                    setTab('arena');
                  } catch {
                    notify('Unable to start mock for imported paper.');
                  }
                }}
              />
            )}
          </AnimatedContent>
        )}
      </main>

      {/* Toast */}
      {toast && (
        <div
          className={`fixed top-16 right-3 sm:right-5 z-50 rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-lg ${
            isLight ? 'border-emerald-300 bg-white text-emerald-800' : 'border-emerald-500/40 bg-zinc-900 text-emerald-200'
          }`}
        >
          {toast}
        </div>
      )}

      {/* Mobile-First Bottom Tab Bar (< md) */}
      <nav
        className={`md:hidden fixed bottom-0 left-0 right-0 z-40 border-t backdrop-blur-md grid grid-cols-5 ${
          isLight ? 'border-slate-200 bg-white/95 text-slate-600' : 'border-zinc-800 bg-zinc-950/95 text-zinc-400'
        }`}
      >
        {navItems.map((item) => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`flex flex-col items-center justify-center py-2.5 text-[10px] font-semibold gap-0.5 transition ${
                active
                  ? 'text-indigo-600'
                  : isLight
                  ? 'text-slate-500 hover:text-slate-900'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              {item.icon}
              <span>{item.mobileLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export default App;
