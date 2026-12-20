import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Calculator, CheckCircle2, Clock, Play, RotateCcw, Send, Trophy, XCircle } from 'lucide-react';
import SpotlightCard from '@/components/reactbits/SpotlightCard/SpotlightCard';
import CountUp from '@/components/reactbits/CountUp/CountUp';

type DrillCategory = 'TABLES' | 'SQUARES' | 'CUBES' | 'FRACTIONS' | 'MIXED';

interface SpeedQuestion {
  id: string;
  category: DrillCategory;
  prompt: string;
  options: string[];
  correctIdx: number; // 0..3
  breakdown: string;
}

const FRACTION_CARDS: Array<{ frac: string; pct: string; dec: string; tip: string }> = [
  { frac: '1/2', pct: '50%', dec: '0.50', tip: 'Half of 100' },
  { frac: '1/3', pct: '33.33%', dec: '0.333', tip: '33 1/3%' },
  { frac: '1/4', pct: '25%', dec: '0.25', tip: 'Half of 50%' },
  { frac: '1/5', pct: '20%', dec: '0.20', tip: '100 / 5' },
  { frac: '1/6', pct: '16.67%', dec: '0.167', tip: '16 2/3% (half of 1/3)' },
  { frac: '1/7', pct: '14.28%', dec: '0.143', tip: '14 2/7%' },
  { frac: '1/8', pct: '12.5%', dec: '0.125', tip: 'Half of 25%' },
  { frac: '1/9', pct: '11.11%', dec: '0.111', tip: '11 1/9%' },
  { frac: '1/10', pct: '10%', dec: '0.10', tip: '100 / 10' },
  { frac: '1/11', pct: '9.09%', dec: '0.091', tip: '9 1/11%' },
  { frac: '1/12', pct: '8.33%', dec: '0.083', tip: '8 1/3% (half of 1/6)' },
];

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function makeNumericOptions(ans: number): { options: string[]; correctIdx: number } {
  const set = new Set<number>([ans]);
  const deltas = [-20, -12, -10, -8, -4, -2, -1, 1, 2, 4, 8, 10, 12, 20];
  let guard = 0;
  while (set.size < 4 && guard < 80) {
    guard++;
    const d = deltas[Math.floor(Math.random() * deltas.length)];
    const cand = ans + d;
    if (cand > 0 && cand !== ans) {
      set.add(cand);
    }
  }
  while (set.size < 4) {
    set.add(ans + set.size * 7);
  }
  const ordered = shuffle(Array.from(set));
  return {
    options: ordered.map((n) => n.toLocaleString('en-IN')),
    correctIdx: ordered.indexOf(ans),
  };
}

function generateSpeedQuestions(
  category: DrillCategory,
  count: number,
  tableMin: number,
  tableMax: number,
  sqMax: number,
  cubeMax: number
): SpeedQuestion[] {
  const qs: SpeedQuestion[] = [];
  const usedPrompts = new Set<string>();

  const pickCat = (): Exclude<DrillCategory, 'MIXED'> => {
    if (category !== 'MIXED') return category;
    const pool: Array<Exclude<DrillCategory, 'MIXED'>> = ['TABLES', 'SQUARES', 'CUBES', 'FRACTIONS'];
    return pool[Math.floor(Math.random() * pool.length)];
  };

  let attempts = 0;
  while (qs.length < count && attempts < count * 20) {
    attempts++;
    const cat = pickCat();

    if (cat === 'TABLES') {
      const a = Math.floor(Math.random() * (tableMax - tableMin + 1)) + tableMin;
      const b = Math.floor(Math.random() * 19) + 2; // x2 to x20
      const prompt = `What is ${a} × ${b} ?`;
      if (usedPrompts.has(prompt)) continue;
      usedPrompts.add(prompt);
      const ans = a * b;
      const tens = Math.floor(b / 10) * 10;
      const ones = b % 10;
      const breakdown =
        b >= 10
          ? `Break ${b} into (${tens} + ${ones}): (${a} × ${tens}) + (${a} × ${ones}) = ${a * tens} + ${a * ones} = ${ans}`
          : `${a} × ${b} = ${ans}`;
      const { options, correctIdx } = makeNumericOptions(ans);
      qs.push({ id: `sp_${qs.length}`, category: 'TABLES', prompt, options, correctIdx, breakdown });
    } else if (cat === 'SQUARES') {
      const n = Math.floor(Math.random() * (sqMax - 2 + 1)) + 2;
      const prompt = `What is the square of ${n} (${n}²) ?`;
      if (usedPrompts.has(prompt)) continue;
      usedPrompts.add(prompt);
      const ans = n * n;
      const t = Math.floor(n / 10) * 10;
      const u = n % 10;
      const breakdown =
        n >= 10
          ? `Use (a + b)² = a² + 2ab + b²: (${t} + ${u})² = ${t * t} + ${2 * t * u} + ${u * u} = ${ans}`
          : `${n} × ${n} = ${ans}`;
      const { options, correctIdx } = makeNumericOptions(ans);
      qs.push({ id: `sp_${qs.length}`, category: 'SQUARES', prompt, options, correctIdx, breakdown });
    } else if (cat === 'CUBES') {
      const n = Math.floor(Math.random() * (cubeMax - 2 + 1)) + 2;
      const prompt = `What is the cube of ${n} (${n}³) ?`;
      if (usedPrompts.has(prompt)) continue;
      usedPrompts.add(prompt);
      const ans = n * n * n;
      const breakdown = `${n}² = ${n * n}; then ${n * n} × ${n} = (${n * n} × ${Math.floor(n / 10) * 10}) + (${n * n} × ${n % 10}) = ${ans}`;
      const { options, correctIdx } = makeNumericOptions(ans);
      qs.push({ id: `sp_${qs.length}`, category: 'CUBES', prompt, options, correctIdx, breakdown });
    } else {
      const item = FRACTION_CARDS[Math.floor(Math.random() * FRACTION_CARDS.length)];
      const prompt = `What is the percentage equivalent of the fraction ${item.frac} ?`;
      if (usedPrompts.has(prompt)) continue;
      usedPrompts.add(prompt);
      const distractors = shuffle(FRACTION_CARDS.filter((x) => x.frac !== item.frac))
        .slice(0, 3)
        .map((x) => x.pct);
      const opts = shuffle([item.pct, ...distractors]);
      qs.push({
        id: `sp_${qs.length}`,
        category: 'FRACTIONS',
        prompt,
        options: opts,
        correctIdx: opts.indexOf(item.pct),
        breakdown: `${item.frac} × 100 = ${item.pct} (${item.tip})`,
      });
    }
  }

  return qs;
}

interface Props {
  theme: 'light' | 'dark';
}

export const SpeedMathView: React.FC<Props> = ({ theme }) => {
  const isLight = theme === 'light';
  const [category, setCategory] = useState<DrillCategory>('MIXED');
  const [count, setCount] = useState<number>(15);
  const [tableMin, setTableMin] = useState(12);
  const [tableMax, setTableMax] = useState(25);
  const [sqMax, setSqMax] = useState(30);
  const [cubeMax, setCubeMax] = useState(15);
  const [showRef, setShowRef] = useState(false);
  const [refTab, setRefTab] = useState<'TABLES' | 'SQUARES' | 'CUBES' | 'FRACTIONS'>('SQUARES');

  // Test state
  const [questions, setQuestions] = useState<SpeedQuestion[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [submitted, setSubmitted] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!questions || submitted) return;
    const t = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [questions, submitted]);

  const startTest = () => {
    const qs = generateSpeedQuestions(category, count, tableMin, tableMax, sqMax, cubeMax);
    setQuestions(qs);
    setIdx(0);
    setAnswers({});
    setSubmitted(false);
    setElapsedSec(0);
  };

  const retryMissed = () => {
    if (!questions) return;
    const missed = questions.filter((q) => answers[q.id] !== q.correctIdx);
    if (missed.length === 0) {
      startTest();
      return;
    }
    setQuestions(missed);
    setIdx(0);
    setAnswers({});
    setSubmitted(false);
    setElapsedSec(0);
  };

  const results = useMemo(() => {
    if (!questions) return { correct: 0, attempted: 0, total: 0 };
    let correct = 0;
    let attempted = 0;
    for (const q of questions) {
      if (answers[q.id] !== undefined) {
        attempted++;
        if (answers[q.id] === q.correctIdx) correct++;
      }
    }
    return { correct, attempted, total: questions.length };
  }, [questions, answers]);

  const cardSurface = isLight ? 'bg-white border-slate-200 shadow-xs' : 'bg-zinc-950 border-zinc-800';

  if (questions) {
    const q = questions[idx];
    const selected = answers[q.id];

    return (
      <div className="max-w-3xl mx-auto space-y-4 pb-24">
        {/* Top Test Header — Strict No-Reveal Until Submit */}
        <div className={`rounded-2xl border p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 ${cardSurface}`}>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setQuestions(null)}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                isLight ? 'border-slate-200 bg-slate-50 text-slate-700' : 'border-zinc-800 bg-zinc-900 text-zinc-300'
              }`}
            >
              ← Setup
            </button>
            <div>
              <div className={`text-sm font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                Speed Math MCQ Test ({category})
              </div>
              <div className={`text-xs font-mono ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                Question {idx + 1} / {questions.length} · {!submitted ? 'Answers locked until submit' : 'Submitted'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 font-mono text-xs font-semibold ${
                isLight ? 'border-indigo-200 bg-indigo-50 text-indigo-700' : 'border-zinc-800 bg-zinc-900 text-indigo-300'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              {Math.floor(elapsedSec / 60)}:{String(elapsedSec % 60).padStart(2, '0')}
            </span>
            {!submitted && (
              <button
                type="button"
                onClick={() => setSubmitted(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                <Send className="h-3.5 w-3.5" />
                Submit Test
              </button>
            )}
          </div>
        </div>

        {/* Post-Submit Scorecard & Full Review */}
        {submitted && (
          <SpotlightCard theme={theme} className="rounded-2xl p-5 space-y-4" spotlightColor="#4f46e5" intensity={0.12}>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600">
                  <Trophy className="h-4 w-4" />
                  Speed Drill Results
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className={`text-3xl font-extrabold font-mono ${isLight ? 'text-slate-900' : 'text-white'}`}>
                    <CountUp to={results.correct} /> / {results.total}
                  </span>
                  <span className={`text-sm font-mono ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                    ({Math.round((results.correct / Math.max(1, results.total)) * 100)}% ·{' '}
                    {(elapsedSec / Math.max(1, results.total)).toFixed(1)}s/Q)
                  </span>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={retryMissed}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Retry Missed ({results.total - results.correct})
                </button>
                <button
                  type="button"
                  onClick={startTest}
                  className={`rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                    isLight ? 'border-slate-200 bg-white text-slate-700' : 'border-zinc-700 bg-zinc-900 text-zinc-200'
                  }`}
                >
                  New Set
                </button>
              </div>
            </div>

            <div className="space-y-2.5 pt-3 border-t border-slate-200/80 dark:border-zinc-800">
              {questions.map((item, i) => {
                const userAns = answers[item.id];
                const isRight = userAns === item.correctIdx;
                return (
                  <div
                    key={item.id}
                    className={`rounded-xl border p-3.5 text-xs sm:text-sm ${
                      isRight
                        ? isLight
                          ? 'border-emerald-200 bg-emerald-50/70'
                          : 'border-emerald-500/30 bg-emerald-500/10'
                        : isLight
                        ? 'border-rose-200 bg-rose-50/70'
                        : 'border-rose-500/30 bg-rose-500/10'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 font-semibold">
                      <span>
                        Q{i + 1}. {item.prompt}
                      </span>
                      {isRight ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                      ) : (
                        <XCircle className="h-4 w-4 shrink-0 text-rose-500" />
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-3 text-xs">
                      <span>
                        Your answer:{' '}
                        <strong>{userAns !== undefined ? item.options[userAns] : 'Skipped'}</strong>
                      </span>
                      <span>
                        Correct answer: <strong className="text-emerald-700">{item.options[item.correctIdx]}</strong>
                      </span>
                    </div>
                    <div className={`mt-1.5 text-xs font-mono ${isLight ? 'text-slate-600' : 'text-zinc-300'}`}>
                      Step-by-step: {item.breakdown}
                    </div>
                  </div>
                );
              })}
            </div>
          </SpotlightCard>
        )}

        {/* Active Question Card (Only shown while testing) */}
        {!submitted && (
          <div className={`rounded-2xl border p-5 sm:p-6 space-y-5 ${cardSurface}`}>
            <div className="flex items-center justify-between text-xs">
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono font-semibold border ${
                  isLight ? 'bg-indigo-50 text-indigo-700 border-indigo-200' : 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
                }`}
              >
                {q.category}
              </span>
              <span className={`font-mono ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                {Object.keys(answers).length}/{questions.length} answered
              </span>
            </div>

            <div className={`text-xl sm:text-2xl font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>{q.prompt}</div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {q.options.map((opt, oi) => {
                const active = selected === oi;
                return (
                  <button
                    key={oi}
                    type="button"
                    onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: oi }))}
                    className={`rounded-xl border px-4 py-3.5 text-left font-mono text-base font-semibold transition flex items-center gap-3 ${
                      active
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-900 shadow-xs'
                        : isLight
                        ? 'border-slate-200 bg-white hover:border-indigo-300 text-slate-800'
                        : 'border-zinc-800 bg-zinc-900 hover:border-zinc-700 text-zinc-100'
                    }`}
                  >
                    <span className="h-6 w-6 rounded-md border border-current/25 flex items-center justify-center text-xs">
                      ({oi + 1})
                    </span>
                    <span>{opt}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-200/70">
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => setIdx((i) => Math.max(0, i - 1))}
                className={`rounded-xl border px-4 py-2 text-xs font-semibold disabled:opacity-40 ${
                  isLight ? 'border-slate-200 bg-slate-50 text-slate-700' : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                }`}
              >
                ← Prev
              </button>
              <div className="flex gap-2">
                {idx < questions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setIdx((i) => i + 1)}
                    className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                  >
                    Save &amp; Next →
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSubmitted(true)}
                    className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    Submit &amp; Check Answers
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-24">
      <div className={`rounded-2xl border p-5 sm:p-6 space-y-5 ${cardSurface}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600">
              <Calculator className="h-4 w-4" />
              <span>Mental Speed Builder · No Answer Reveal Until Submit</span>
            </div>
            <h2 className={`mt-1 text-xl font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
              Tables, Squares, Cubes &amp; Fraction-% MCQ Trainer
            </h2>
            <p className={`text-xs sm:text-sm ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
              Practice multiplication tables, squares, cubes, and 1/2–1/12 percentage shortcuts in strict MCQ test mode.
              Answers and tens-and-ones breakdowns unlock only after submission.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowRef((s) => !s)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold shrink-0 ${
              isLight ? 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100' : 'border-zinc-800 bg-zinc-900 text-zinc-200'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5 text-indigo-600" />
            {showRef ? 'Hide Study Sheet' : 'View Reference Sheet'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className={`block text-xs font-semibold mb-1 ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
              Drill Mode
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as DrillCategory)}
              className={`w-full rounded-xl border px-3 py-2.5 text-sm outline-none ${
                isLight ? 'border-slate-200 bg-white text-slate-900' : 'border-zinc-800 bg-zinc-900 text-zinc-100'
              }`}
            >
              <option value="MIXED">Mixed (Tables + Sq + Cubes + %)</option>
              <option value="TABLES">Multiplication Tables</option>
              <option value="SQUARES">Squares (n²)</option>
              <option value="CUBES">Cubes (n³)</option>
              <option value="FRACTIONS">Fraction to % (1/2 – 1/12)</option>
            </select>
          </div>

          <div>
            <label className={`block text-xs font-semibold mb-1 ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
              Questions (Weekday Cap = 15)
            </label>
            <select
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className={`w-full rounded-xl border px-3 py-2.5 text-sm outline-none ${
                isLight ? 'border-slate-200 bg-white text-slate-900' : 'border-zinc-800 bg-zinc-900 text-zinc-100'
              }`}
            >
              <option value={10}>10 Questions (Quick)</option>
              <option value={15}>15 Questions (Weekday Cap)</option>
              <option value={25}>25 Questions</option>
              <option value={40}>40 Questions (Weekend)</option>
            </select>
          </div>

          <div>
            <label className={`block text-xs font-semibold mb-1 ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
              Tables Range
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={2}
                max={29}
                value={tableMin}
                onChange={(e) => setTableMin(Math.max(2, Number(e.target.value)))}
                className={`w-full rounded-xl border px-3 py-2 text-sm font-mono ${
                  isLight ? 'border-slate-200 bg-white text-slate-900' : 'border-zinc-800 bg-zinc-900 text-zinc-100'
                }`}
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="number"
                min={tableMin}
                max={30}
                value={tableMax}
                onChange={(e) => setTableMax(Math.min(30, Math.max(tableMin, Number(e.target.value))))}
                className={`w-full rounded-xl border px-3 py-2 text-sm font-mono ${
                  isLight ? 'border-slate-200 bg-white text-slate-900' : 'border-zinc-800 bg-zinc-900 text-zinc-100'
                }`}
              />
            </div>
          </div>

          <div>
            <label className={`block text-xs font-semibold mb-1 ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
              Max Square / Cube
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={10}
                max={50}
                value={sqMax}
                onChange={(e) => setSqMax(Math.min(50, Math.max(10, Number(e.target.value))))}
                title="Max Square"
                className={`w-full rounded-xl border px-3 py-2 text-sm font-mono ${
                  isLight ? 'border-slate-200 bg-white text-slate-900' : 'border-zinc-800 bg-zinc-900 text-zinc-100'
                }`}
              />
              <span className="text-xs text-slate-400">/</span>
              <input
                type="number"
                min={5}
                max={25}
                value={cubeMax}
                onChange={(e) => setCubeMax(Math.min(25, Math.max(5, Number(e.target.value))))}
                title="Max Cube"
                className={`w-full rounded-xl border px-3 py-2 text-sm font-mono ${
                  isLight ? 'border-slate-200 bg-white text-slate-900' : 'border-zinc-800 bg-zinc-900 text-zinc-100'
                }`}
              />
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={startTest}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white hover:bg-indigo-500 transition shadow-sm"
        >
          <Play className="h-4 w-4" />
          Start MCQ Drill ({count} Questions)
        </button>
      </div>

      {/* Collapsible Study Sheet */}
      {showRef && (
        <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${cardSurface}`}>
          <div className="flex flex-wrap gap-2">
            {(['SQUARES', 'CUBES', 'FRACTIONS', 'TABLES'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setRefTab(t)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  refTab === t
                    ? 'bg-indigo-600 text-white'
                    : isLight
                    ? 'bg-slate-100 text-slate-700'
                    : 'bg-zinc-900 text-zinc-300'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {refTab === 'SQUARES' && (
            <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-2 font-mono text-xs">
              {Array.from({ length: 30 }, (_, i) => i + 1).map((n) => (
                <div
                  key={n}
                  className={`rounded-lg border px-2.5 py-2 text-center ${
                    isLight ? 'border-slate-200 bg-slate-50' : 'border-zinc-800 bg-zinc-900'
                  }`}
                >
                  <span className="text-slate-500">{n}² = </span>
                  <strong className={isLight ? 'text-indigo-700' : 'text-indigo-300'}>{n * n}</strong>
                </div>
              ))}
            </div>
          )}

          {refTab === 'CUBES' && (
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 font-mono text-xs">
              {Array.from({ length: 20 }, (_, i) => i + 1).map((n) => (
                <div
                  key={n}
                  className={`rounded-lg border px-2.5 py-2 text-center ${
                    isLight ? 'border-slate-200 bg-slate-50' : 'border-zinc-800 bg-zinc-900'
                  }`}
                >
                  <span className="text-slate-500">{n}³ = </span>
                  <strong className={isLight ? 'text-emerald-700' : 'text-emerald-300'}>{n * n * n}</strong>
                </div>
              ))}
            </div>
          )}

          {refTab === 'FRACTIONS' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 text-xs">
              {FRACTION_CARDS.map((f) => (
                <div
                  key={f.frac}
                  className={`rounded-lg border px-3 py-2 ${
                    isLight ? 'border-slate-200 bg-slate-50' : 'border-zinc-800 bg-zinc-900'
                  }`}
                >
                  <div className="font-mono font-bold text-indigo-600">
                    {f.frac} = {f.pct}
                  </div>
                  <div className="text-[11px] text-slate-500">{f.tip}</div>
                </div>
              ))}
            </div>
          )}

          {refTab === 'TABLES' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 font-mono text-xs">
              {[12, 13, 14, 15, 16, 17, 18, 19].map((base) => (
                <div
                  key={base}
                  className={`rounded-xl border p-3 ${
                    isLight ? 'border-slate-200 bg-slate-50' : 'border-zinc-800 bg-zinc-900'
                  }`}
                >
                  <div className="font-bold text-indigo-600 mb-1.5">Table of {base}</div>
                  <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
                    {Array.from({ length: 10 }, (_, k) => k + 1).map((m) => (
                      <div key={m}>
                        {base}×{m}={base * m}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
