import React, { useMemo, useRef, useState } from 'react';
import {
  Calculator,
  CheckCircle2,
  Download,
  FolderOpen,
  HardDriveDownload,
  KeyRound,
  Play,
  Search,
  Trash2,
  Upload,
  WifiOff,
} from 'lucide-react';
import type { OfflinePack, PaperSet } from '@/types';
import type { StoredPackEntry } from '@/lib/offlineDb';

type PaperTab = 'PAPER_2' | 'PAPER_1' | 'MATHS';

interface Props {
  theme: 'light' | 'dark';
  initialTab?: PaperTab;
  papers: PaperSet[];
  offlinePacks: StoredPackEntry[];
  onStartPaperMock: (paper: PaperSet, practiceMode: boolean) => void;
  onStartOfflinePack: (entry: StoredPackEntry) => void;
  onSaveOffline: (paper: PaperSet) => Promise<void>;
  onDownloadJson: (paper: PaperSet) => Promise<void>;
  onDeleteOffline: (id: string) => Promise<void>;
  onImportOfflineFile: (pack: OfflinePack) => Promise<void>;
  onDeletePaper?: (paper: PaperSet) => Promise<void>;
}

const PAGE_SIZE = 20;

export const PapersView: React.FC<Props> = ({
  theme,
  initialTab = 'PAPER_2',
  papers,
  offlinePacks,
  onStartPaperMock,
  onStartOfflinePack,
  onSaveOffline,
  onDownloadJson,
  onDeleteOffline,
  onImportOfflineFile,
  onDeletePaper,
}) => {
  const isLight = theme === 'light';
  const [tab, setTab] = useState<PaperTab>(initialTab);
  const [cycleFilter, setCycleFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const savedSetIds = useMemo(() => new Set(offlinePacks.map((p) => p.id)), [offlinePacks]);
  const mathsPapers = useMemo(() => papers.filter((p) => p.cycle === 'Maths Topic-Wise'), [papers]);
  const p1Papers = useMemo(
    () => papers.filter((p) => p.paper_type === 'PAPER_1' && p.cycle !== 'Maths Topic-Wise'),
    [papers]
  );
  const p2Papers = useMemo(() => papers.filter((p) => p.paper_type === 'PAPER_2'), [papers]);

  const tabPapers = tab === 'MATHS' ? mathsPapers : tab === 'PAPER_1' ? p1Papers : p2Papers;

  const cycles = useMemo(() => {
    const set = new Set<string>();
    tabPapers.forEach((p) => p.cycle && set.add(p.cycle));
    const arr = Array.from(set).sort((a, b) => {
      if (a === 'UGC NET Official') return -1;
      if (b === 'UGC NET Official') return 1;
      return a.localeCompare(b, undefined, { numeric: true });
    });
    return ['ALL', ...arr];
  }, [tabPapers]);

  const cycleCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of tabPapers) {
      if (p.cycle) counts.set(p.cycle, (counts.get(p.cycle) || 0) + 1);
    }
    return counts;
  }, [tabPapers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tabPapers.filter((p) => {
      if (cycleFilter !== 'ALL' && p.cycle !== cycleFilter) return false;
      if (q && !p.title.toLowerCase().includes(q) && !(p.cycle || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [tabPapers, cycleFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const visible = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const handleSave = async (p: PaperSet) => {
    setBusyId(p.id);
    try {
      await onSaveOffline(p);
    } finally {
      setBusyId(null);
    }
  };

  const handleDownload = async (p: PaperSet) => {
    setBusyId(p.id);
    try {
      await onDownloadJson(p);
    } finally {
      setBusyId(null);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      const parsed = JSON.parse(txt) as OfflinePack;
      if (!Array.isArray(parsed.questions)) throw new Error('Invalid offline pack JSON');
      await onImportOfflineFile(parsed);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to parse offline pack');
    } finally {
      e.target.value = '';
    }
  };

  const cardSurface = isLight ? 'bg-white border-slate-200/90 shadow-xs' : 'bg-zinc-950 border-zinc-800';

  return (
    <div className="space-y-5 pb-24 md:pb-12">
      {/* Offline Pack Vault */}
      <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${cardSurface}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className={`inline-flex items-center gap-1.5 text-xs font-bold ${isLight ? 'text-emerald-700' : 'text-emerald-300'}`}>
              <WifiOff className="h-3.5 w-3.5" />
              <span>Offline Test Pack Vault ({offlinePacks.length} Saved)</span>
            </div>
            <h2 className={`text-base sm:text-lg font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
              Download Paper Sets for Offline Commutes
            </h2>
            <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
              Tap <strong>Offline</strong> on any test paper below to cache it in your browser, or export/load a `.json` file.
            </p>
          </div>

          <div className="shrink-0">
            <input ref={fileInputRef} type="file" accept=".json,application/json" className="hidden" onChange={handleFileChange} />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold transition ${
                isLight
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
              }`}
            >
              <Upload className="h-4 w-4" />
              Load Offline Pack (.json)
            </button>
          </div>
        </div>

        {offlinePacks.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-3 border-t border-slate-200/80 dark:border-zinc-800">
            {offlinePacks.map((entry) => (
              <div
                key={entry.id}
                className={`rounded-xl border p-3 flex items-center justify-between gap-3 ${
                  isLight ? 'border-slate-200 bg-slate-50/80' : 'border-zinc-800 bg-zinc-900/75'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-mono font-semibold text-emerald-600">{entry.paper_type}</div>
                  <div className={`text-sm font-semibold truncate ${isLight ? 'text-slate-900' : 'text-zinc-100'}`}>
                    {entry.title}
                  </div>
                  <div className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                    {entry.question_count} Qs saved
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onStartOfflinePack(entry)}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    Launch
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteOffline(entry.id)}
                    className={`rounded-lg border p-1.5 ${
                      isLight ? 'border-slate-200 text-slate-400 hover:text-rose-600' : 'border-zinc-800 text-zinc-400 hover:text-rose-400'
                    }`}
                    title="Remove from offline cache"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Category Tabs + Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className={`grid grid-cols-3 sm:inline-flex rounded-xl border p-1 gap-1 ${isLight ? 'border-slate-200 bg-white' : 'border-zinc-800 bg-zinc-900'}`}>
          <button
            type="button"
            onClick={() => {
              setTab('PAPER_2');
              setCycleFilter('ALL');
              setPage(0);
            }}
            className={`rounded-lg px-2.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold transition ${
              tab === 'PAPER_2'
                ? 'bg-emerald-600 text-white'
                : isLight
                ? 'text-slate-600 hover:text-slate-900'
                : 'text-zinc-400'
            }`}
          >
            Paper 2 ({p2Papers.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('PAPER_1');
              setCycleFilter('ALL');
              setPage(0);
            }}
            className={`rounded-lg px-2.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold transition ${
              tab === 'PAPER_1'
                ? 'bg-indigo-600 text-white'
                : isLight
                ? 'text-slate-600 hover:text-slate-900'
                : 'text-zinc-400'
            }`}
          >
            Paper 1 ({p1Papers.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('MATHS');
              setCycleFilter('ALL');
              setPage(0);
            }}
            className={`inline-flex items-center justify-center gap-1 rounded-lg px-2.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold transition ${
              tab === 'MATHS'
                ? 'bg-sky-600 text-white'
                : isLight
                ? 'text-slate-600 hover:text-slate-900'
                : 'text-zinc-400'
            }`}
          >
            <Calculator className="h-3.5 w-3.5 hidden sm:inline" />
            Maths ({mathsPapers.length})
          </button>
        </div>

        <div className="grid grid-cols-1 sm:flex items-center gap-2">
          {cycles.length > 2 && (
            <select
              value={cycleFilter}
              onChange={(e) => {
                setCycleFilter(e.target.value);
                setPage(0);
              }}
              className={`rounded-xl border px-3 py-2 text-xs sm:text-sm outline-none ${
                isLight ? 'border-slate-200 bg-white text-slate-800' : 'border-zinc-800 bg-zinc-900 text-zinc-200'
              }`}
            >
              {cycles.map((c) => (
                <option key={c} value={c}>
                  {c === 'ALL' ? 'All Cycles / Volumes' : c}
                </option>
              ))}
            </select>
          )}

          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
              placeholder="Search shift, date, topic..."
              className={`w-full sm:w-56 rounded-xl border pl-9 pr-3 py-2 text-xs sm:text-sm outline-none ${
                isLight
                  ? 'border-slate-200 bg-white text-slate-900 placeholder:text-slate-400'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-100 placeholder:text-zinc-500'
              }`}
            />
          </div>
        </div>
      </div>

      {/* Folder / Cycle Quick Filter Bar (especially prominent for UGC NET Official Paper 2 Folder) */}
      {cycles.length > 2 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {cycles.map((c) => {
            const active = cycleFilter === c;
            const isUgcFolder = c === 'UGC NET Official';
            return (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setCycleFilter(c);
                  setPage(0);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition shrink-0 ${
                  active
                    ? isUgcFolder
                      ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                      : 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                    : isUgcFolder
                    ? isLight
                      ? 'border-indigo-300 bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
                      : 'border-indigo-500/40 bg-indigo-500/15 text-indigo-200 hover:bg-indigo-500/25'
                    : isLight
                    ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                {isUgcFolder && <FolderOpen className="h-3.5 w-3.5" />}
                <span>{c === 'ALL' ? `All (${tabPapers.length})` : `${c} (${cycleCounts.get(c) || 0})`}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Clean Full-Width Test Series Cards */}
      <div className="space-y-3">
        {visible.map((paper) => {
          const isSaved = savedSetIds.has(paper.id);
          const isBusy = busyId === paper.id;
          const keyed = (paper.keyed_count ?? 0) > 0 || paper.has_answer_key === 1;

          return (
            <div
              key={paper.id}
              className={`w-full rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 transition ${
                isLight
                  ? 'border-slate-200 bg-white hover:border-indigo-300 shadow-2xs'
                  : 'border-zinc-800 bg-zinc-950 hover:border-zinc-700'
              }`}
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`text-sm sm:text-base font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                    {paper.title}
                  </span>
                  {keyed ? (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                        isLight
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          : 'bg-emerald-500/15 border-emerald-500/25 text-emerald-300'
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3" /> {paper.keyed_count ?? paper.total_questions} Keyed
                    </span>
                  ) : (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                        isLight
                          ? 'bg-amber-50 border-amber-200 text-amber-700'
                          : 'bg-amber-500/10 border-amber-500/25 text-amber-300'
                      }`}
                    >
                      <KeyRound className="h-3 w-3" /> Practice Sheet
                    </span>
                  )}
                </div>
                <div className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                  {paper.cycle} · <span className="font-mono font-semibold">{paper.total_questions} Qs</span> (
                  {paper.total_questions * 2} Marks)
                </div>
              </div>

              <div className="grid grid-cols-2 sm:flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onStartPaperMock(paper, false)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition"
                >
                  <Play className="h-3.5 w-3.5" />
                  Mock Test
                </button>
                <button
                  type="button"
                  onClick={() => onStartPaperMock(paper, true)}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    isLight
                      ? 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
                  }`}
                >
                  Study Mode
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleSave(paper)}
                  className={`inline-flex items-center justify-center gap-1 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                    isSaved
                      ? isLight
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                        : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : isLight
                      ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-300'
                  }`}
                >
                  <HardDriveDownload className="h-3.5 w-3.5" />
                  {isBusy ? 'Saving...' : isSaved ? 'Saved' : 'Offline'}
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleDownload(paper)}
                  className={`inline-flex items-center justify-center gap-1 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                    isLight
                      ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-300'
                  }`}
                  title="Download portable JSON pack"
                >
                  <Download className="h-3.5 w-3.5" />
                  JSON
                </button>
                {onDeletePaper && (paper.id.includes('_imp_') || paper.id.includes('_avneesh_')) && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={async () => {
                      if (!window.confirm(`Remove uploaded paper "${paper.title}" and its ${paper.total_questions} questions from the database?`)) return;
                      setBusyId(paper.id);
                      try {
                        await onDeletePaper(paper);
                      } finally {
                        setBusyId(null);
                      }
                    }}
                    className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-medium transition ${
                      isLight
                        ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                        : 'border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                    }`}
                    title="Remove uploaded paper from database"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-slate-500 pt-2">
          <span>
            Showing {safePage * PAGE_SIZE + 1}–{Math.min((safePage + 1) * PAGE_SIZE, filtered.length)} of{' '}
            <strong className="font-mono">{filtered.length}</strong> sets
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className={`rounded-lg border px-3 py-1.5 font-semibold disabled:opacity-40 ${
                isLight ? 'border-slate-200 bg-white text-slate-700' : 'border-zinc-800 bg-zinc-900 text-zinc-300'
              }`}
            >
              Prev
            </button>
            <span className="font-mono">
              {safePage + 1} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage + 1 >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className={`rounded-lg border px-3 py-1.5 font-semibold disabled:opacity-40 ${
                isLight ? 'border-slate-200 bg-white text-slate-700' : 'border-zinc-800 bg-zinc-900 text-zinc-300'
              }`}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
