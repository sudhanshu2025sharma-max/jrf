import React, { useState } from 'react';
import {
  Award,
  Bell,
  BookOpen,
  Bot,
  Calculator,
  Calendar,
  CheckCircle2,
  Clock,
  GraduationCap,
  ListTodo,
  Play,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import SpotlightCard from '@/components/reactbits/SpotlightCard/SpotlightCard';
import CountUp from '@/components/reactbits/CountUp/CountUp';
import { MarkdownView } from './MarkdownView';
import { api } from '@/lib/api';
import {
  downloadTodosIcs,
  fireStudyNotification,
  parsePlanToTodos,
  requestNotificationPermission,
  scheduleTodoNotifications,
} from '@/lib/notifications';
import type { AnalyticsResponse, HealthStats, TopicAnalytics } from '@/types';

export interface TodoItem {
  id: string;
  title: string;
  paper_tag: string;
  duration_min: number;
  remind_at: string | null;
  completed: number;
}

interface Props {
  theme: 'light' | 'dark';
  health: HealthStats | null;
  analytics: AnalyticsResponse | null;
  todos: TodoItem[];
  onRefreshTodos: () => Promise<void>;
  onNotify: (msg: string) => void;
  onLaunchFullMock: () => void;
  onLaunchWeakSprint: (topicId?: string) => void;
  onOpenPapers: (tab?: 'PAPER_2' | 'PAPER_1' | 'MATHS') => void;
  onOpenSpeedMath: () => void;
  onOpenKeyImporter: () => void;
}

export const DashboardView: React.FC<Props> = ({
  theme,
  health,
  analytics,
  todos,
  onRefreshTodos,
  onNotify,
  onLaunchFullMock,
  onLaunchWeakSprint,
  onOpenPapers,
  onOpenSpeedMath,
  onOpenKeyImporter,
}) => {
  const isLight = theme === 'light';
  const [unitTab, setUnitTab] = useState<'PAPER_1' | 'PAPER_2'>('PAPER_1');
  const [dayType, setDayType] = useState<'weekday' | 'weekend'>('weekday');
  const [planText, setPlanText] = useState<string | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [remindStart, setRemindStart] = useState('21:00');
  const [convertingTodos, setConvertingTodos] = useState(false);

  const proj = analytics?.projected ?? {
    paper_1_of_100: 0,
    paper_2_of_200: 0,
    total_of_300: 0,
    target_marks: 200,
    gap_to_200: 200,
  };

  const p1Units = (analytics?.topics || []).filter((t) => t.paper_type === 'PAPER_1');
  const p2Units = (analytics?.topics || []).filter((t) => t.paper_type === 'PAPER_2');
  const activeUnits = unitTab === 'PAPER_1' ? p1Units : p2Units;
  const topWeakUnits = (analytics?.roi_priority_units || []).slice(0, 3);

  const generatePlan = async () => {
    setPlanLoading(true);
    setPlanError(null);
    try {
      const res = await api.tutorStudyPlan({ day_type: dayType });
      setPlanText(res.text);
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : 'Unable to generate study plan');
    } finally {
      setPlanLoading(false);
    }
  };

  const handleConvertPlanToTodos = async () => {
    if (!planText) return;
    setConvertingTodos(true);
    try {
      const items = parsePlanToTodos(planText, remindStart);
      await api.saveTodos(items);
      await onRefreshTodos();
      const perm = await requestNotificationPermission();
      if (perm === 'granted') {
        const cnt = scheduleTodoNotifications(items);
        await fireStudyNotification(
          'NETForge Study Plan Activated',
          `${items.length} study tasks added (${cnt} browser alert(s) scheduled starting ${remindStart}).`
        );
        onNotify(`Added ${items.length} todo tasks & enabled browser notifications!`);
      } else {
        onNotify(`Added ${items.length} todo tasks. Download the .ics calendar file for phone alerts!`);
      }
    } finally {
      setConvertingTodos(false);
    }
  };

  const cardSurface = isLight ? 'bg-white border-slate-200/90 shadow-xs' : 'bg-zinc-950 border-zinc-800';

  return (
    <div className="space-y-6 pb-24 md:pb-12">
      {/* Academic Exam Readiness Banner (Unacademy / Adda247 style) */}
      <div
        className={`rounded-2xl border p-5 sm:p-7 ${
          isLight
            ? 'border-indigo-200/80 bg-gradient-to-br from-indigo-600 via-indigo-700 to-slate-900 text-white shadow-md'
            : 'border-zinc-800 bg-gradient-to-br from-indigo-950 via-zinc-900 to-zinc-950 text-white'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-indigo-100">
              <GraduationCap className="h-3.5 w-3.5" />
              <span>UGC NET JRF · Working Professional Track (1.5h Weekday / 6h Weekend)</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-snug">
              Paper 1 + Paper 2 (Library &amp; Information Science)
            </h1>
            <p className="text-xs sm:text-sm text-indigo-100/90 leading-relaxed">
              Practice official NTA shift papers, Maths topic sheets, and tables/squares/cubes with elimination-first AI
              tutoring — focused on crossing 200+ / 300 marks.
            </p>
            <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => onLaunchWeakSprint()}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 transition shadow-sm"
              >
                <Play className="h-4 w-4" />
                Start 15-Q Weak-Topic Sprint
              </button>
              <button
                type="button"
                onClick={onLaunchFullMock}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-white/15 border border-white/25 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/25 transition"
              >
                Full 300-Mark NTA Mock
              </button>
            </div>
          </div>

          {/* Projected Score Card */}
          <div className="rounded-2xl bg-white/10 border border-white/20 backdrop-blur-sm p-5 min-w-[240px] shrink-0">
            <div className="flex items-center justify-between text-xs text-indigo-100">
              <span className="font-semibold uppercase tracking-wider">Projected Score</span>
              <Award className="h-4 w-4 text-emerald-300" />
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-4xl font-extrabold font-mono text-white">
                <CountUp to={proj.total_of_300} duration={1.0} />
              </span>
              <span className="text-base font-mono text-indigo-200">/ 300</span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg bg-white/10 px-2.5 py-1.5">
                <div className="text-indigo-200 text-[11px]">Paper 1</div>
                <div className="font-mono font-bold text-white">{proj.paper_1_of_100} / 100</div>
              </div>
              <div className="rounded-lg bg-white/10 px-2.5 py-1.5">
                <div className="text-indigo-200 text-[11px]">Paper 2 LIS</div>
                <div className="font-mono font-bold text-emerald-300">{proj.paper_2_of_200} / 200</div>
              </div>
            </div>
            <div className="mt-3 text-xs flex items-center gap-1.5 text-amber-200 font-medium">
              <TrendingUp className="h-3.5 w-3.5" />
              {proj.gap_to_200 > 0 ? `+${proj.gap_to_200} marks to reach 200+ JRF zone` : '200+ Target Zone Reached'}
            </div>
          </div>
        </div>
      </div>

      {/* 4 Clean Study Modules (Academic Track Cards) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <SpotlightCard
          theme={theme}
          className={`rounded-2xl p-4 cursor-pointer transition hover:-translate-y-0.5 ${cardSurface}`}
          spotlightColor="#4f46e5"
          intensity={0.1}
          onClick={() => onOpenPapers('PAPER_1')}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-indigo-600">
            <span>Paper 1 Shifts</span>
            <BookOpen className="h-4 w-4" />
          </div>
          <div className={`mt-2 text-2xl sm:text-3xl font-extrabold font-mono ${isLight ? 'text-slate-900' : 'text-white'}`}>
            <CountUp to={7346} separator="," />
          </div>
          <div className={`mt-1 text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>147 NTA shifts · 7,124 keyed</div>
        </SpotlightCard>

        <SpotlightCard
          theme={theme}
          className={`rounded-2xl p-4 cursor-pointer transition hover:-translate-y-0.5 ${cardSurface}`}
          spotlightColor="#059669"
          intensity={0.1}
          onClick={() => onOpenPapers('PAPER_2')}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-600">
            <span>Paper 2 (LIS)</span>
            <CheckCircle2 className="h-4 w-4" />
          </div>
          <div className={`mt-2 text-2xl sm:text-3xl font-extrabold font-mono ${isLight ? 'text-slate-900' : 'text-white'}`}>
            <CountUp to={health?.p2_questions ?? 8441} separator="," />
          </div>
          <div className={`mt-1 text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
            {health?.p2_papers ?? 72} solved INSIGNIA sets
          </div>
        </SpotlightCard>

        <SpotlightCard
          theme={theme}
          className={`rounded-2xl p-4 cursor-pointer transition hover:-translate-y-0.5 ${cardSurface}`}
          spotlightColor="#0284c7"
          intensity={0.1}
          onClick={() => onOpenPapers('MATHS')}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-sky-600">
            <span>Maths Topics</span>
            <Target className="h-4 w-4" />
          </div>
          <div className={`mt-2 text-2xl sm:text-3xl font-extrabold font-mono ${isLight ? 'text-slate-900' : 'text-white'}`}>
            <CountUp to={292} />
          </div>
          <div className={`mt-1 text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>Percentage, Ratio &amp; more</div>
        </SpotlightCard>

        <SpotlightCard
          theme={theme}
          className={`rounded-2xl p-4 cursor-pointer transition hover:-translate-y-0.5 ${cardSurface}`}
          spotlightColor="#d97706"
          intensity={0.1}
          onClick={onOpenSpeedMath}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-amber-600">
            <span>Tables / Sq / Cubes</span>
            <Calculator className="h-4 w-4" />
          </div>
          <div className={`mt-2 text-xl sm:text-2xl font-extrabold ${isLight ? 'text-slate-900' : 'text-white'}`}>
            Speed Drill
          </div>
          <div className={`mt-1 text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>MCQ test (no hint till submit)</div>
        </SpotlightCard>
      </div>

      {/* Gemini Strict Study Planner + Priority Weak Units */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Today's AI Paced Plan (1.5h Weekday / 6h Weekend) */}
        <div className={`lg:col-span-5 rounded-2xl border p-5 space-y-4 ${cardSurface}`}>
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600">
                <Bot className="h-4 w-4" />
                <span>Gemini Strict Tutor Planner</span>
              </div>
              <h2 className={`text-base font-bold mt-0.5 ${isLight ? 'text-slate-900' : 'text-white'}`}>
                Today&apos;s Syllabus-Locked Study Plan
              </h2>
            </div>
            <Calendar className={`h-4 w-4 ${isLight ? 'text-slate-400' : 'text-zinc-500'}`} />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDayType('weekday')}
              className={`flex-1 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                dayType === 'weekday'
                  ? 'bg-indigo-600 border-indigo-600 text-white'
                  : isLight
                  ? 'border-slate-200 bg-slate-50 text-slate-700'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-300'
              }`}
            >
              Weekday (1.5h Cap)
            </button>
            <button
              type="button"
              onClick={() => setDayType('weekend')}
              className={`flex-1 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                dayType === 'weekend'
                  ? 'bg-indigo-600 border-indigo-600 text-white'
                  : isLight
                  ? 'border-slate-200 bg-slate-50 text-slate-700'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-300'
              }`}
            >
              Weekend (6h Cap)
            </button>
          </div>

          <button
            type="button"
            disabled={planLoading}
            onClick={generatePlan}
            className={`w-full inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-xs sm:text-sm font-semibold transition ${
              isLight
                ? 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                : 'border-indigo-500/30 bg-indigo-500/15 text-indigo-300 hover:bg-indigo-500/25'
            }`}
          >
            <Sparkles className="h-4 w-4" />
            {planLoading ? 'Generating Syllabus-Locked Plan...' : 'Generate Today’s AI Plan'}
          </button>

          {planError && <div className="text-xs text-rose-600">{planError}</div>}

          {planText ? (
            <div className="space-y-3">
              <div
                className={`rounded-xl border p-4 max-h-80 overflow-y-auto ${
                  isLight ? 'border-slate-200 bg-slate-50/70' : 'border-zinc-800 bg-zinc-900/70'
                }`}
              >
                <MarkdownView content={planText} theme={theme} />
              </div>

              {/* Ask to Convert AI Plan into Todo List + Notifications */}
              <div
                className={`rounded-xl border p-3.5 space-y-2.5 ${
                  isLight ? 'border-emerald-200 bg-emerald-50/60' : 'border-emerald-500/30 bg-emerald-500/10'
                }`}
              >
                <div className={`text-xs font-bold flex items-center gap-1.5 ${isLight ? 'text-emerald-900' : 'text-emerald-200'}`}>
                  <ListTodo className="h-4 w-4 text-emerald-600" />
                  Convert this AI Plan into your Todo List &amp; Study Notifications?
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-[11px] font-medium text-slate-600 dark:text-zinc-300">
                    Start alert at:
                  </label>
                  <input
                    type="time"
                    value={remindStart}
                    onChange={(e) => setRemindStart(e.target.value)}
                    className={`rounded-lg border px-2 py-1 text-xs font-mono ${
                      isLight ? 'border-slate-300 bg-white text-slate-900' : 'border-zinc-700 bg-zinc-900 text-white'
                    }`}
                  />
                  <button
                    type="button"
                    disabled={convertingTodos}
                    onClick={handleConvertPlanToTodos}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition"
                  >
                    <Bell className="h-3.5 w-3.5" />
                    {convertingTodos ? 'Saving...' : 'Convert to Todo & Notify'}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className={`rounded-xl border p-3.5 text-xs space-y-1.5 ${isLight ? 'border-slate-200 bg-slate-50 text-slate-600' : 'border-zinc-800 bg-zinc-900 text-zinc-400'}`}>
              <div className="font-semibold">Guardrails Active:</div>
              <ul className="list-disc pl-4 space-y-1">
                <li>Max 1 math concept + 15 practice problems on weekdays</li>
                <li>Strictly excludes out-of-syllabus topics (Geometry, Trig, P&amp;C, Banking Puzzles)</li>
                <li>Prioritizes your lowest-accuracy units first</li>
              </ul>
            </div>
          )}

          {/* Actionable Study Todo List + Notification Controls */}
          <div className="space-y-2.5 pt-3 border-t border-slate-200/80 dark:border-zinc-800">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className={`text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${isLight ? 'text-slate-600' : 'text-zinc-300'}`}>
                <ListTodo className="h-3.5 w-3.5 text-indigo-600" />
                Study Todo List ({todos.filter((t) => !t.completed).length} Pending)
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={async () => {
                    const perm = await requestNotificationPermission();
                    if (perm === 'granted') {
                      await fireStudyNotification('NETForge Test Alert', 'Study reminders are enabled on this device!');
                      onNotify('Notification sent!');
                    } else {
                      onNotify('Please allow notifications in your browser, or export .ics below.');
                    }
                  }}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                    isLight ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50' : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                  }`}
                >
                  <Bell className="h-3 w-3 text-indigo-500" />
                  Test Alert
                </button>
                {todos.length > 0 && (
                  <button
                    type="button"
                    onClick={() => downloadTodosIcs(todos)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                      isLight ? 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100' : 'border-indigo-500/30 bg-indigo-500/15 text-indigo-300'
                    }`}
                  >
                    <Calendar className="h-3 w-3" />
                    .ics Alert
                  </button>
                )}
              </div>
            </div>

            {todos.length === 0 ? (
              <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                Generate an AI Study Plan above and convert it into timed reminders.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {todos.map((t) => (
                  <div
                    key={t.id}
                    className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                      t.completed
                        ? isLight
                          ? 'border-slate-200/60 bg-slate-50/50 opacity-60'
                          : 'border-zinc-800/50 bg-zinc-900/30 opacity-60'
                        : isLight
                        ? 'border-slate-200 bg-white'
                        : 'border-zinc-800 bg-zinc-900/70'
                    }`}
                  >
                    <label className="flex items-start gap-2 cursor-pointer flex-1 min-w-0">
                      <input
                        type="checkbox"
                        checked={Boolean(t.completed)}
                        onChange={async (e) => {
                          await api.toggleTodo(t.id, e.target.checked);
                          await onRefreshTodos();
                        }}
                        className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span className={t.completed ? 'line-through' : ''}>
                        <span className="font-medium">{t.title}</span>
                        <span className="ml-1.5 font-mono text-[10px] text-indigo-600">({t.duration_min}m)</span>
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.deleteTodo(t.id);
                        await onRefreshTodos();
                      }}
                      className="text-slate-400 hover:text-rose-600 p-0.5 shrink-0"
                      title="Delete todo"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Priority Top 3 Weak Units */}
          {topWeakUnits.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-200/80 dark:border-zinc-800">
              <div className={`text-xs font-bold uppercase tracking-wider ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                Priority Focus Units
              </div>
              {topWeakUnits.map((u) => (
                <div
                  key={u.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                    isLight ? 'border-slate-200 bg-white' : 'border-zinc-800 bg-zinc-900/60'
                  }`}
                >
                  <div className="min-w-0">
                    <div className={`font-semibold truncate ${isLight ? 'text-slate-800' : 'text-zinc-100'}`}>
                      {u.paper_type === 'PAPER_1' ? 'P1' : 'P2'} U{u.unit_number}. {u.short_name}
                    </div>
                    <div className="text-[11px] text-amber-600 font-mono">+{u.potential_gain_marks} marks gainable</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onLaunchWeakSprint(u.id)}
                    className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 shrink-0"
                  >
                    Drill 15 Qs
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: Clean Syllabus Mastery Matrix */}
        <div className={`lg:col-span-7 rounded-2xl border p-5 space-y-4 ${cardSurface}`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className={`text-base font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                Official NTA Syllabus Mastery
              </h2>
              <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                Tap any unit&apos;s Practice button to run a 15-question focused session.
              </p>
            </div>
            <div className={`inline-flex rounded-xl border p-1 ${isLight ? 'border-slate-200 bg-slate-50' : 'border-zinc-800 bg-zinc-900'}`}>
              <button
                type="button"
                onClick={() => setUnitTab('PAPER_1')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  unitTab === 'PAPER_1'
                    ? 'bg-indigo-600 text-white'
                    : isLight
                    ? 'text-slate-600 hover:text-slate-900'
                    : 'text-zinc-400'
                }`}
              >
                Paper 1 (100M)
              </button>
              <button
                type="button"
                onClick={() => setUnitTab('PAPER_2')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  unitTab === 'PAPER_2'
                    ? 'bg-emerald-600 text-white'
                    : isLight
                    ? 'text-slate-600 hover:text-slate-900'
                    : 'text-zinc-400'
                }`}
              >
                Paper 2 LIS (200M)
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {activeUnits.map((u: TopicAnalytics) => {
              const pct = u.accuracy_pct ?? 0;
              const barCls =
                u.status === 'STRONG'
                  ? 'bg-emerald-500'
                  : u.status === 'MODERATE'
                  ? 'bg-amber-500'
                  : u.status === 'WEAK'
                  ? 'bg-rose-500'
                  : isLight
                  ? 'bg-slate-300'
                  : 'bg-zinc-700';

              return (
                <div
                  key={u.id}
                  className={`rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                    isLight ? 'border-slate-200/80 bg-slate-50/60' : 'border-zinc-800 bg-zinc-900/50'
                  }`}
                >
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className={`font-semibold truncate ${isLight ? 'text-slate-800' : 'text-zinc-100'}`}>
                        Unit {u.unit_number}: {u.name}
                      </span>
                      <span className="font-mono shrink-0 text-[11px] text-slate-500">
                        {u.total_bank} Qs · {u.accuracy_pct !== null ? `${pct}%` : 'Unassessed'}
                      </span>
                    </div>
                    <div className={`h-1.5 w-full rounded-full overflow-hidden ${isLight ? 'bg-slate-200' : 'bg-zinc-800'}`}>
                      <div
                        className={`h-full rounded-full ${barCls}`}
                        style={{ width: `${u.accuracy_pct !== null ? Math.max(6, pct) : 4}%` }}
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onLaunchWeakSprint(u.id)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold shrink-0 transition ${
                      isLight
                        ? 'border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50'
                        : 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
                    }`}
                  >
                    Practice
                  </button>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-200/80 dark:border-zinc-800 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" />
              Mocks Completed: <strong className="font-mono">{health?.attempts_count ?? 0}</strong>
            </span>
            <button type="button" onClick={onOpenKeyImporter} className="text-indigo-600 font-semibold hover:underline">
              Manage Answer Keys →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
