import React, { useEffect, useState } from 'react';
import { Bookmark, Search, SlidersHorizontal, Eye, EyeOff } from 'lucide-react';
import SpotlightCard from '@/components/reactbits/SpotlightCard/SpotlightCard';
import { QuestionRenderer } from './QuestionRenderer';
import { api } from '@/lib/api';
import type { QuestionRecord, TopicUnit } from '@/types';

interface Props {
  theme: 'light' | 'dark';
  topics: TopicUnit[];
  bookmarkedIds: Set<string>;
  onToggleBookmark: (q: QuestionRecord) => void;
}

const PATTERNS = [
  'ALL',
  'MCQ',
  'MATCH_LIST',
  'STATEMENT_I_II',
  'ASSERTION_REASON',
  'MULTI_STATEMENT',
  'SEQUENCE',
  'DATA_INTERPRETATION',
  'COMPREHENSION',
];

export const ExplorerView: React.FC<Props> = ({ theme, topics, bookmarkedIds, onToggleBookmark }) => {
  const isLight = theme === 'light';
  const [paperType, setPaperType] = useState<'ALL' | 'PAPER_1' | 'PAPER_2'>('PAPER_2');
  const [topicId, setTopicId] = useState<string>('ALL');
  const [pattern, setPattern] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [onlyBookmarks, setOnlyBookmarks] = useState(false);
  const [showAnswers, setShowAnswers] = useState(true);
  const [questions, setQuestions] = useState<QuestionRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [selectedOpts, setSelectedOpts] = useState<Record<string, number>>({});

  const visibleTopics = topics.filter((t) => paperType === 'ALL' || t.paper_type === paperType);

  const load = async (nextOffset = 0) => {
    setLoading(true);
    try {
      if (onlyBookmarks) {
        const res = await api.bookmarks();
        const bqs = res.bookmarks as unknown as QuestionRecord[];
        setQuestions(bqs);
        setTotal(bqs.length);
        setOffset(0);
        return;
      }
      const res = await api.questions({
        paper_type: paperType === 'ALL' ? undefined : paperType,
        topic_id: topicId === 'ALL' ? undefined : topicId,
        pattern: pattern === 'ALL' ? undefined : pattern,
        q: search.trim() || undefined,
        limit: 20,
        offset: nextOffset,
      });
      setQuestions(res.questions);
      setTotal(res.total || res.questions.length);
      setOffset(nextOffset);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(0);
  }, [paperType, topicId, pattern, onlyBookmarks]);

  return (
    <div className="space-y-5 pb-28 sm:pb-24">
      <SpotlightCard theme={theme} className="rounded-2xl p-4 sm:p-5" spotlightColor="#0284c7" intensity={isLight ? 0.14 : 0.18}>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className={`text-lg sm:text-xl font-bold flex items-center gap-2 ${isLight ? 'text-slate-900' : 'text-white'}`}>
              <SlidersHorizontal className="h-5 w-5 text-sky-500" />
              PYQ Bank Explorer &amp; Pattern Filter
            </h2>
            <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
              Browse exact NTA patterns across Paper 1, Paper 2 (LIS), and Maths topic sheets.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAnswers((s) => !s)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium ${
                isLight ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50' : 'border-zinc-800 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
              }`}
            >
              {showAnswers ? <Eye className="h-3.5 w-3.5 text-emerald-500" /> : <EyeOff className="h-3.5 w-3.5" />}
              {showAnswers ? 'Answers Visible' : 'Answers Hidden'}
            </button>
            <button
              type="button"
              onClick={() => setOnlyBookmarks((b) => !b)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                onlyBookmarks
                  ? isLight
                    ? 'border-amber-300 bg-amber-50 text-amber-800'
                    : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : isLight
                  ? 'border-slate-200 bg-white text-slate-700'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-300'
              }`}
            >
              <Bookmark className="h-3.5 w-3.5" />
              Bookmarks ({bookmarkedIds.size})
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          <select
            value={paperType}
            onChange={(e) => {
              setPaperType(e.target.value as 'ALL' | 'PAPER_1' | 'PAPER_2');
              setTopicId('ALL');
            }}
            className={`rounded-xl border px-3 py-2.5 text-xs sm:text-sm outline-none ${
              isLight ? 'border-slate-200 bg-white text-slate-800 focus:border-sky-500' : 'border-zinc-800 bg-zinc-900 text-zinc-200 focus:border-sky-500'
            }`}
          >
            <option value="ALL">All Papers (P1 + P2 + Maths)</option>
            <option value="PAPER_1">Paper 1 &amp; Maths</option>
            <option value="PAPER_2">Paper 2 (LIS)</option>
          </select>

          <select
            value={topicId}
            onChange={(e) => setTopicId(e.target.value)}
            className={`rounded-xl border px-3 py-2.5 text-xs sm:text-sm outline-none ${
              isLight ? 'border-slate-200 bg-white text-slate-800 focus:border-sky-500' : 'border-zinc-800 bg-zinc-900 text-zinc-200 focus:border-sky-500'
            }`}
          >
            <option value="ALL">All 20 Syllabus Units</option>
            {visibleTopics.map((t) => (
              <option key={t.id} value={t.id}>
                {t.paper_type === 'PAPER_1' ? 'P1' : 'P2'} U{t.unit_number}: {t.short_name} ({t.question_count ?? 0})
              </option>
            ))}
          </select>

          <select
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            className={`rounded-xl border px-3 py-2.5 text-xs sm:text-sm outline-none ${
              isLight ? 'border-slate-200 bg-white text-slate-800 focus:border-sky-500' : 'border-zinc-800 bg-zinc-900 text-zinc-200 focus:border-sky-500'
            }`}
          >
            {PATTERNS.map((pt) => (
              <option key={pt} value={pt}>
                {pt === 'ALL' ? 'All NTA Patterns' : pt.replace(/_/g, ' ')}
              </option>
            ))}
          </select>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              load(0);
            }}
            className="relative flex gap-1.5"
          >
            <div className="relative flex-1">
              <Search className={`h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 ${isLight ? 'text-slate-400' : 'text-zinc-500'}`} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search keyword..."
                className={`w-full rounded-xl border pl-9 pr-3 py-2.5 text-xs sm:text-sm outline-none ${
                  isLight
                    ? 'border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 focus:border-sky-500'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-100 placeholder:text-zinc-500 focus:border-sky-500'
                }`}
              />
            </div>
            <button
              type="submit"
              className={`rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                isLight ? 'bg-sky-600 border-sky-600 text-white hover:bg-sky-500' : 'bg-sky-500/20 border-sky-500/40 text-sky-200 hover:bg-sky-500/30'
              }`}
            >
              Go
            </button>
          </form>
        </div>
      </SpotlightCard>

      <div className={`flex items-center justify-between text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
        <span>
          Showing {questions.length} of <strong className={`font-mono ${isLight ? 'text-slate-900' : 'text-zinc-200'}`}>{total}</strong> matching PYQs
        </span>
        {!onlyBookmarks && total > 20 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={offset === 0 || loading}
              onClick={() => load(Math.max(0, offset - 20))}
              className={`rounded-lg border px-3 py-1.5 disabled:opacity-40 ${
                isLight ? 'border-slate-200 bg-white text-slate-700' : 'border-zinc-800 bg-zinc-900'
              }`}
            >
              Prev
            </button>
            <span className="font-mono">
              {offset + 1}–{Math.min(offset + 20, total)}
            </span>
            <button
              type="button"
              disabled={offset + 20 >= total || loading}
              onClick={() => load(offset + 20)}
              className={`rounded-lg border px-3 py-1.5 disabled:opacity-40 ${
                isLight ? 'border-slate-200 bg-white text-slate-700' : 'border-zinc-800 bg-zinc-900'
              }`}
            >
              Next
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div className={`p-12 text-center text-sm ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>Loading PYQs...</div>
      ) : (
        <div className="space-y-4">
          {questions.map((q) => (
            <div
              key={q.id}
              className={`rounded-2xl border p-4 sm:p-5 ${
                isLight ? 'border-slate-200 bg-white shadow-xs' : 'border-zinc-800 bg-zinc-950'
              }`}
            >
              {q.paper_title && (
                <div className={`text-[11px] font-mono mb-2 ${isLight ? 'text-slate-400' : 'text-zinc-500'}`}>
                  Source: {q.paper_title} ({q.cycle})
                </div>
              )}
              <QuestionRenderer
                theme={theme}
                question={q}
                selectedOption={selectedOpts[q.id] ?? null}
                onSelectOption={(opt) => setSelectedOpts((prev) => ({ ...prev, [q.id]: opt }))}
                showAnswer={showAnswers || selectedOpts[q.id] != null}
                onBookmark={onToggleBookmark}
                isBookmarked={bookmarkedIds.has(q.id)}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
