import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpenCheck, CheckCircle2, Clock, Flag, Grid3X3, Pause, Play, Send, Sparkles, Trophy, X } from 'lucide-react';
import SpotlightCard from '@/components/reactbits/SpotlightCard/SpotlightCard';
import CountUp from '@/components/reactbits/CountUp/CountUp';
import { QuestionRenderer } from './QuestionRenderer';
import type { QuestionRecord } from '@/types';

export interface ActiveSession {
  id: string;
  title: string;
  mode: string;
  paper_ids: string[];
  questions: QuestionRecord[];
  durationMinutes: number;
  studyMode: boolean;
}

interface Props {
  theme: 'light' | 'dark';
  session: ActiveSession;
  bookmarkedIds: Set<string>;
  onToggleBookmark: (q: QuestionRecord) => void;
  onSubmitAttempt: (payload: {
    id: string;
    mode: string;
    title: string;
    paper_ids: string[];
    started_at: string;
    submitted_at: string;
    duration_seconds: number;
    answers: Array<{
      question_id: string;
      selected_option: number | null;
      marked_for_review: boolean;
      time_spent_sec: number;
    }>;
  }) => Promise<{ attempt: Record<string, unknown>; offlineQueued?: boolean }>;
  onExit: () => void;
}

export const ArenaView: React.FC<Props> = ({
  theme,
  session,
  bookmarkedIds,
  onToggleBookmark,
  onSubmitAttempt,
  onExit,
}) => {
  const isLight = theme === 'light';
  const [idx, setIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number | null>>({});
  const [marked, setMarked] = useState<Record<string, boolean>>({});
  const [visited, setVisited] = useState<Record<string, boolean>>({ [session.questions[0]?.id || '']: true });
  const [timeSpent, setTimeSpent] = useState<Record<string, number>>({});
  const [secondsLeft, setSecondsLeft] = useState(session.durationMinutes * 60);
  const [showAllSolutions, setShowAllSolutions] = useState(false);
  const [reviewFilter, setReviewFilter] = useState<'ALL' | 'INCORRECT' | 'EXPLAINED'>('ALL');
  const [paused, setPaused] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<Record<string, unknown> | null>(null);
  const [offlineSaved, setOfflineSaved] = useState(false);
  const [mobilePaletteOpen, setMobilePaletteOpen] = useState(false);
  const [startedAt] = useState(() => new Date().toISOString());

  const currentQ = session.questions[idx];

  useEffect(() => {
    if (submitted || paused || !currentQ) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
      setTimeSpent((prev) => ({
        ...prev,
        [currentQ.id]: (prev[currentQ.id] || 0) + 1,
      }));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [submitted, paused, currentQ]);

  const goTo = (nextIdx: number) => {
    if (nextIdx < 0 || nextIdx >= session.questions.length) return;
    const q = session.questions[nextIdx];
    setVisited((v) => ({ ...v, [q.id]: true }));
    setIdx(nextIdx);
    setMobilePaletteOpen(false);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (!currentQ || submitted) return;
      if (['1', '2', '3', '4'].includes(e.key)) {
        setAnswers((prev) => ({ ...prev, [currentQ.id]: Number(e.key) }));
      } else if (e.key.toLowerCase() === 'n' || e.key === 'ArrowRight') {
        goTo(idx + 1);
      } else if (e.key.toLowerCase() === 'p' || e.key === 'ArrowLeft') {
        goTo(idx - 1);
      } else if (e.key.toLowerCase() === 'm') {
        setMarked((prev) => ({ ...prev, [currentQ.id]: !prev[currentQ.id] }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentQ, idx, submitted]);

  const handleSubmit = async () => {
    if (submitting || submitted) return;
    setSubmitting(true);
    try {
      const totalElapsed = session.durationMinutes * 60 - secondsLeft;
      const res = await onSubmitAttempt({
        id: session.id,
        mode: session.mode,
        title: session.title,
        paper_ids: session.paper_ids,
        started_at: startedAt,
        submitted_at: new Date().toISOString(),
        duration_seconds: Math.max(0, totalElapsed),
        answers: session.questions.map((q) => ({
          question_id: q.id,
          selected_option: answers[q.id] ?? null,
          marked_for_review: Boolean(marked[q.id]),
          time_spent_sec: timeSpent[q.id] || 0,
        })),
      });
      setSubmitResult(res.attempt);
      setOfflineSaved(Boolean(res.offlineQueued));
      setSubmitted(true);
    } finally {
      setSubmitting(false);
    }
  };

  const summary = useMemo(() => {
    let attempted = 0;
    let correct = 0;
    let incorrect = 0;
    let keyed = 0;
    const byTopic: Record<string, { name: string; total: number; correct: number }> = {};

    for (const q of session.questions) {
      const sel = answers[q.id] ?? null;
      if (sel !== null) attempted++;
      if (q.correct_option !== null && q.correct_option !== undefined) {
        keyed++;
        const tkey = q.topic_id || 'other';
        if (!byTopic[tkey]) {
          byTopic[tkey] = { name: q.topic_short_name || tkey, total: 0, correct: 0 };
        }
        byTopic[tkey].total++;
        if (sel !== null) {
          if (sel === q.correct_option) {
            correct++;
            byTopic[tkey].correct++;
          } else {
            incorrect++;
          }
        }
      }
    }
    return {
      attempted,
      correct,
      incorrect,
      keyed,
      scoreMarks: correct * 2,
      maxMarks: (keyed || session.questions.length) * 2,
      topics: Object.values(byTopic),
    };
  }, [session.questions, answers]);

  const formatTimer = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return h > 0
      ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
      : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const answeredCount = Object.values(answers).filter((v) => v != null).length;

  const renderPaletteGrid = () => (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className={`text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
          <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
          NTA Palette
        </span>
        <span className={`text-xs font-mono ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
          {answeredCount}/{session.questions.length}
        </span>
      </div>

      <div className="grid grid-cols-6 sm:grid-cols-8 lg:grid-cols-5 gap-1.5 max-h-[340px] overflow-y-auto pr-1">
        {session.questions.map((q, qIdx) => {
          const ans = answers[q.id];
          const isMark = marked[q.id];
          const isVis = visited[q.id];
          const isCurrent = qIdx === idx;

          let tileCls = isLight
            ? 'bg-slate-100 text-slate-600 border-slate-200'
            : 'bg-zinc-900 text-zinc-400 border-zinc-800';
          if (submitted && q.correct_option) {
            if (ans === q.correct_option) {
              tileCls = isLight ? 'bg-emerald-100 text-emerald-800 border-emerald-400' : 'bg-emerald-500/25 text-emerald-200 border-emerald-500/50';
            } else if (ans != null) {
              tileCls = isLight ? 'bg-rose-100 text-rose-800 border-rose-400' : 'bg-rose-500/25 text-rose-200 border-rose-500/50';
            }
          } else {
            if (ans != null && isMark) {
              tileCls = isLight ? 'bg-indigo-100 text-indigo-800 border-indigo-400' : 'bg-violet-500/25 text-violet-200 border-violet-500/60';
            } else if (ans != null) {
              tileCls = isLight ? 'bg-emerald-100 text-emerald-800 border-emerald-400' : 'bg-emerald-500/25 text-emerald-200 border-emerald-500/50';
            } else if (isMark) {
              tileCls = isLight ? 'bg-amber-100 text-amber-800 border-amber-400' : 'bg-amber-500/20 text-amber-200 border-amber-500/50';
            } else if (isVis) {
              tileCls = isLight ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-rose-500/15 text-rose-300 border-rose-500/30';
            }
          }

          return (
            <button
              key={q.id}
              type="button"
              onClick={() => goTo(qIdx)}
              className={`h-9 rounded-lg border font-mono text-xs font-semibold transition ${tileCls} ${
                isCurrent ? `ring-2 ring-sky-500 ring-offset-1 ${isLight ? 'ring-offset-white' : 'ring-offset-zinc-950'}` : ''
              }`}
            >
              {qIdx + 1}
            </button>
          );
        })}
      </div>

      <div className={`grid grid-cols-2 gap-2 text-[11px] pt-2 border-t ${isLight ? 'text-slate-500 border-slate-200' : 'text-zinc-400 border-zinc-800/80'}`}>
        <div className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-emerald-500/30 border border-emerald-500/60" /> Answered
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-rose-500/20 border border-rose-500/40" /> Not Answered
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-amber-500/25 border border-amber-500/50" /> Marked
        </div>
        <div className="flex items-center gap-1.5">
          <span className={`h-3 w-3 rounded border ${isLight ? 'bg-slate-100 border-slate-300' : 'bg-zinc-900 border-zinc-700'}`} /> Not Visited
        </div>
      </div>
    </div>
  );

  if (!currentQ) {
    return (
      <div className={`p-8 text-center ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
        No questions loaded for this session.{' '}
        <button type="button" onClick={onExit} className="text-emerald-600 underline font-semibold">
          Go back
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-32 lg:pb-24">
      {/* Sticky Top Bar */}
      <div
        className={`sticky top-14 sm:top-16 z-20 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border backdrop-blur-md px-3.5 sm:px-4 py-2.5 ${
          isLight ? 'border-slate-200 bg-white/95 shadow-sm' : 'border-zinc-800 bg-zinc-950/90'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={onExit}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold shrink-0 ${
              isLight ? 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100' : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white'
            }`}
          >
            ← Exit
          </button>
          <div className="min-w-0">
            <div className={`text-xs sm:text-sm font-bold truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>
              {session.title}
            </div>
            <div className={`text-[11px] font-mono ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
              Q{idx + 1}/{session.questions.length} · +2 / 0
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setMobilePaletteOpen((o) => !o)}
            className={`lg:hidden inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold ${
              isLight ? 'border-slate-200 bg-slate-50 text-slate-700' : 'border-zinc-800 bg-zinc-900 text-zinc-200'
            }`}
          >
            <Grid3X3 className="h-3.5 w-3.5" />
            {answeredCount}/{session.questions.length}
          </button>

          {!submitted && (
            <>
              <div
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 sm:px-3 py-1.5 font-mono text-xs sm:text-sm font-semibold ${
                  isLight ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-zinc-800 bg-zinc-900 text-emerald-300'
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                {formatTimer(secondsLeft)}
              </div>
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                className={`hidden sm:inline-flex rounded-xl border p-2 ${
                  isLight ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50' : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white'
                }`}
                title={paused ? 'Resume' : 'Pause'}
              >
                {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmit}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-500 transition shadow-xs"
              >
                <Send className="h-3.5 w-3.5" />
                {submitting ? '...' : 'Submit'}
              </button>
            </>
          )}
          {submitted && (
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold ${
                isLight ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Review {offlineSaved ? '(Offline)' : ''}
            </span>
          )}
        </div>
      </div>

      {/* Mobile Collapsible Palette */}
      {mobilePaletteOpen && (
        <div
          className={`lg:hidden rounded-2xl border p-4 shadow-lg ${
            isLight ? 'border-slate-200 bg-white' : 'border-zinc-800 bg-zinc-950'
          }`}
        >
          <div className="flex justify-end mb-2">
            <button type="button" onClick={() => setMobilePaletteOpen(false)} className="text-xs text-slate-500 inline-flex items-center gap-1">
              <X className="h-4 w-4" /> Close
            </button>
          </div>
          {renderPaletteGrid()}
        </div>
      )}

      {/* Post-Submit Scorecard */}
      {submitted && (
        <SpotlightCard theme={theme} className="rounded-2xl p-5 sm:p-6" spotlightColor="#10b981" intensity={isLight ? 0.14 : 0.22}>
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="space-y-1">
              <div className={`inline-flex items-center gap-1.5 text-xs font-semibold ${isLight ? 'text-emerald-700' : 'text-emerald-300'}`}>
                <Trophy className="h-4 w-4" />
                Mock Test Scorecard
              </div>
              <div className="flex items-baseline gap-2">
                <span className={`text-3xl sm:text-4xl font-extrabold font-mono ${isLight ? 'text-slate-900' : 'text-white'}`}>
                  <CountUp to={summary.scoreMarks} />
                </span>
                <span className={`text-base sm:text-lg font-mono ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                  / {summary.maxMarks} Marks
                </span>
              </div>
              <p className={`text-xs ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                Attempted: {summary.attempted}/{session.questions.length} · Correct: {summary.correct} · Incorrect:{' '}
                {summary.incorrect}
                {typeof submitResult?.projected_300_score === 'number' && (
                  <> · Projected: <strong className="text-emerald-600">{submitResult.projected_300_score}/300</strong></>
                )}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {summary.topics.map((t) => {
                const pct = t.total > 0 ? Math.round((t.correct / t.total) * 100) : 0;
                return (
                  <div
                    key={t.name}
                    className={`rounded-xl border px-3 py-2 text-xs ${
                      pct >= 70
                        ? isLight
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                        : pct >= 50
                        ? isLight
                          ? 'border-amber-200 bg-amber-50 text-amber-800'
                          : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                        : isLight
                        ? 'border-rose-200 bg-rose-50 text-rose-800'
                        : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                    }`}
                  >
                    <div className="font-semibold">{t.name}</div>
                    <div className="font-mono">
                      {t.correct}/{t.total} ({pct}%)
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-200/70 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
            <span className={`text-xs ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
              Answers and explanations are now unlocked below each question and in the full solution sheet.
            </span>
            <button
              type="button"
              onClick={() => setShowAllSolutions((s) => !s)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              <BookOpenCheck className="h-3.5 w-3.5" />
              {showAllSolutions ? 'Hide Full Explanations Sheet' : `Review All Solutions & Explanations (${session.questions.length})`}
            </button>
          </div>
        </SpotlightCard>
      )}

      {/* Full Post-Submission Solution & Explanation Sheet */}
      {submitted && showAllSolutions && (
        <div
          className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${
            isLight ? 'border-indigo-200 bg-white shadow-xs' : 'border-zinc-800 bg-zinc-950'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className={`text-sm sm:text-base font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
              Submitted Solutions &amp; Notes
            </h3>
            <div className="flex items-center gap-1.5">
              {(['ALL', 'INCORRECT', 'EXPLAINED'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setReviewFilter(f)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    reviewFilter === f
                      ? 'bg-indigo-600 text-white'
                      : isLight
                      ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      : 'bg-zinc-800 text-zinc-300'
                  }`}
                >
                  {f === 'ALL' ? 'All' : f === 'INCORRECT' ? 'Incorrect' : 'With Notes'}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-4 max-h-[650px] overflow-y-auto pr-1">
            {session.questions
              .filter((q) => {
                if (reviewFilter === 'INCORRECT') {
                  const sel = answers[q.id];
                  return sel != null && q.correct_option != null && sel !== q.correct_option;
                }
                if (reviewFilter === 'EXPLAINED') {
                  return Boolean(q.explanation);
                }
                return true;
              })
              .map((q) => (
                <div
                  key={q.id}
                  className={`rounded-xl border p-3.5 ${
                    isLight ? 'border-slate-200 bg-slate-50/60' : 'border-zinc-800 bg-zinc-900/50'
                  }`}
                >
                  <QuestionRenderer
                    theme={theme}
                    question={q}
                    selectedOption={answers[q.id] ?? null}
                    showAnswer={true}
                    compact={true}
                  />
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Main Split: Question Area + Desktop Palette */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div
          className={`lg:col-span-8 xl:col-span-9 rounded-2xl border p-4 sm:p-6 space-y-5 ${
            isLight ? 'border-slate-200 bg-white shadow-xs' : 'border-zinc-800 bg-zinc-950'
          }`}
        >
          <QuestionRenderer
            theme={theme}
            question={currentQ}
            selectedOption={answers[currentQ.id] ?? null}
            onSelectOption={
              submitted
                ? undefined
                : (opt) => setAnswers((prev) => ({ ...prev, [currentQ.id]: opt }))
            }
            showAnswer={submitted || (session.studyMode && answers[currentQ.id] != null)}
            onBookmark={onToggleBookmark}
            isBookmarked={bookmarkedIds.has(currentQ.id)}
          />

          {/* Desktop Controls */}
          <div className={`hidden lg:flex items-center justify-between gap-3 pt-4 border-t ${isLight ? 'border-slate-200' : 'border-zinc-800/80'}`}>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => goTo(idx - 1)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold disabled:opacity-40 ${
                  isLight ? 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100' : 'border-zinc-800 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
                }`}
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Prev (P)
              </button>
              {!submitted && (
                <>
                  <button
                    type="button"
                    onClick={() => setMarked((prev) => ({ ...prev, [currentQ.id]: !prev[currentQ.id] }))}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                      marked[currentQ.id]
                        ? isLight
                          ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                          : 'border-violet-500/50 bg-violet-500/15 text-violet-200'
                        : isLight
                        ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                    }`}
                  >
                    <Flag className="h-3.5 w-3.5" /> {marked[currentQ.id] ? 'Marked' : 'Mark Review (M)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnswers((prev) => ({ ...prev, [currentQ.id]: null }))}
                    className={`rounded-xl border px-3 py-2 text-xs ${
                      isLight ? 'border-slate-200 bg-white text-slate-500 hover:text-slate-800' : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Clear
                  </button>
                </>
              )}
            </div>

            <button
              type="button"
              disabled={idx === session.questions.length - 1}
              onClick={() => goTo(idx + 1)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-semibold disabled:opacity-40 ${
                isLight ? 'bg-sky-600 border-sky-600 text-white hover:bg-sky-500' : 'bg-sky-500/20 border-sky-500/40 text-sky-200 hover:bg-sky-500/30'
              }`}
            >
              Save &amp; Next (N) <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Desktop NTA Question Palette */}
        <div
          className={`hidden lg:block lg:col-span-4 xl:col-span-3 rounded-2xl border p-4 h-fit ${
            isLight ? 'border-slate-200 bg-white shadow-xs' : 'border-zinc-800 bg-zinc-950'
          }`}
        >
          {renderPaletteGrid()}
        </div>
      </div>

      {/* Mobile Sticky Action Bar */}
      <div
        className={`lg:hidden fixed bottom-16 md:bottom-4 left-3 right-3 z-30 flex items-center justify-between gap-2 rounded-2xl border p-2 shadow-xl backdrop-blur-md ${
          isLight ? 'border-slate-200 bg-white/95' : 'border-zinc-800 bg-zinc-950/95'
        }`}
      >
        <button
          type="button"
          disabled={idx === 0}
          onClick={() => goTo(idx - 1)}
          className={`flex-1 inline-flex items-center justify-center gap-1 rounded-xl border py-2.5 text-xs font-semibold disabled:opacity-40 ${
            isLight ? 'border-slate-200 bg-slate-50 text-slate-800' : 'border-zinc-800 bg-zinc-900 text-zinc-200'
          }`}
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Prev
        </button>
        {!submitted && (
          <button
            type="button"
            onClick={() => setMarked((prev) => ({ ...prev, [currentQ.id]: !prev[currentQ.id] }))}
            className={`inline-flex items-center justify-center gap-1 rounded-xl border px-3 py-2.5 text-xs font-semibold ${
              marked[currentQ.id]
                ? isLight
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                  : 'border-violet-500/50 bg-violet-500/20 text-violet-200'
                : isLight
                ? 'border-slate-200 bg-white text-slate-600'
                : 'border-zinc-800 bg-zinc-900 text-zinc-300'
            }`}
          >
            <Flag className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          disabled={idx === session.questions.length - 1}
          onClick={() => goTo(idx + 1)}
          className={`flex-1 inline-flex items-center justify-center gap-1 rounded-xl py-2.5 text-xs font-semibold disabled:opacity-40 ${
            isLight ? 'bg-sky-600 text-white' : 'bg-sky-500/25 border border-sky-500/40 text-sky-200'
          }`}
        >
          Next <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
