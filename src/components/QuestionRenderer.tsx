import React, { useEffect, useState } from 'react';
import { Bookmark, Bot, ExternalLink, CheckCircle2, XCircle, Sparkles, ShieldCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { MarkdownView } from './MarkdownView';
import type { QuestionRecord } from '@/types';

interface Props {
  question: QuestionRecord;
  selectedOption?: number | null;
  onSelectOption?: (opt: number) => void;
  showAnswer?: boolean;
  onBookmark?: (q: QuestionRecord) => void;
  isBookmarked?: boolean;
  compact?: boolean;
  theme?: 'light' | 'dark';
}

function parseJsonSafe(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export const QuestionRenderer: React.FC<Props> = ({
  question,
  selectedOption = null,
  onSelectOption,
  showAnswer = false,
  onBookmark,
  isBookmarked = false,
  compact = false,
  theme = 'light',
}) => {
  const isLight = theme === 'light';
  const [tutorText, setTutorText] = useState<string | null>(null);
  const [tutorMeta, setTutorMeta] = useState<{ modelUsed: string; codeVerified: boolean } | null>(null);
  const [tutorLoading, setTutorLoading] = useState(false);
  const [tutorError, setTutorError] = useState<string | null>(null);

  useEffect(() => {
    setTutorText(null);
    setTutorMeta(null);
    setTutorError(null);
  }, [question.id]);

  const askTutor = async () => {
    setTutorLoading(true);
    setTutorError(null);
    try {
      const res = await api.tutorExplain({
        question_id: question.id,
        selected_option: selectedOption ?? null,
      });
      setTutorText(res.text);
      setTutorMeta({ modelUsed: res.modelUsed, codeVerified: res.codeVerified });
    } catch (err) {
      setTutorError(err instanceof Error ? err.message : 'Unable to reach Gemini Tutor');
    } finally {
      setTutorLoading(false);
    }
  };
  const structured = parseJsonSafe(question.structured_json);
  const passageTable = parseJsonSafe(question.passage_table_json) as unknown as string[][] | null;
  const inlineTable = Array.isArray(structured?.table) ? (structured!.table as string[][]) : null;
  const activeTable = passageTable || inlineTable;
  const imgUrl = question.image_url || question.passage_image_url;

  const renderMatchColumns = (stem: string) => {
    const lines = stem.split('\n').map((l) => l.trim()).filter(Boolean);
    let pairs: Array<[string, string]> = [];
    const introLines: string[] = [];
    const footerLines: string[] = [];

    // Strategy 1: Tab-delimited rows
    const tabRows = lines.filter((l) => l.includes('\t')).map((l) => l.split('\t'));
    if (tabRows.length >= 2) {
      for (const l of lines) {
        if (l.includes('\t')) {
          const cols = l.split('\t').map((c) => c.trim());
          pairs.push([cols[0] || '', cols.slice(1).join(' ')]);
        } else if (pairs.length === 0) {
          introLines.push(l);
        } else {
          footerLines.push(l);
        }
      }
    } else {
      // Strategy 2: Same-line "(a) X (i) Y" or "A. X I. Y" or "P. X 1. Y"
      const sameLineRe =
        /^(\(?[A-Da-dP-Sp-s]\)?[.)]?)\s+(.+?)\s+(\((?:i{1,3}|iv|v|1|2|3|4)\)|(?:I{1,3}|IV|i{1,3}|iv)[.)]|\b[1-4]\.)\s*(.+)$/i;
      const listHeaderRe = /^(list[\s\-–—]*(?:i|1)\b.*?)\s+(list[\s\-–—]*(?:ii|il|11|2)\b.*)$/i;

      const leftList: string[] = [];
      const rightList: string[] = [];
      let section: 'INTRO' | 'L1' | 'L2' | 'FOOTER' = 'INTRO';

      for (const l of lines) {
        const hm = l.match(listHeaderRe);
        if (hm) {
          pairs.push([hm[1].trim(), hm[2].trim()]);
          continue;
        }
        const sm = l.match(sameLineRe);
        if (sm) {
          pairs.push([`${sm[1]} ${sm[2].trim()}`, `${sm[3]} ${sm[4].trim()}`]);
          continue;
        }
        if (/^list[\s\-–—]*(?:i|1)\b/i.test(l)) {
          section = 'L1';
          continue;
        }
        if (/^list[\s\-–—]*(?:ii|il|11|2)\b/i.test(l)) {
          section = 'L2';
          continue;
        }
        if (/^(?:codes|choose\s+the\s+correct)/i.test(l)) {
          section = 'FOOTER';
          footerLines.push(l);
          continue;
        }
        if (section === 'L1' && /^\(?[A-Da-dP-Sp-s]\)?[.)]?\s+/.test(l)) {
          leftList.push(l);
          continue;
        }
        if (section === 'L2' && /^(?:\(?[ivIV1-4]{1,3}\)?[.)]?)\s+/.test(l)) {
          rightList.push(l);
          continue;
        }
        if (pairs.length === 0 && leftList.length === 0) introLines.push(l);
        else footerLines.push(l);
      }

      if (pairs.length <= 1 && leftList.length >= 2 && rightList.length >= 2) {
        pairs = [['List - I', 'List - II']];
        const count = Math.max(leftList.length, rightList.length);
        for (let k = 0; k < count; k++) {
          pairs.push([leftList[k] || '', rightList[k] || '']);
        }
      }
    }

    if (pairs.length >= 2) {
      const hasHeader = /list/i.test(pairs[0][0]) || /list/i.test(pairs[0][1]);
      const headerRow: [string, string] = hasHeader ? pairs[0] : ['List - I', 'List - II'];
      const bodyRows = hasHeader ? pairs.slice(1) : pairs;

      return (
        <div className="space-y-3">
          {introLines.length > 0 && (
            <p className={`whitespace-pre-line font-medium ${isLight ? 'text-slate-800' : 'text-zinc-200'}`}>
              {introLines.join('\n')}
            </p>
          )}
          <div
            className={`overflow-x-auto rounded-xl border ${
              isLight ? 'border-slate-200 bg-white' : 'border-zinc-800 bg-zinc-900/60'
            }`}
          >
            <table className="w-full text-left text-xs sm:text-sm">
              <thead>
                <tr className={isLight ? 'bg-indigo-50 text-indigo-900 font-bold' : 'bg-zinc-800/80 text-emerald-300 font-semibold'}>
                  <th className="px-3.5 py-2.5 w-1/2">{headerRow[0]}</th>
                  <th className={`px-3.5 py-2.5 w-1/2 border-l ${isLight ? 'border-slate-200' : 'border-zinc-700'}`}>
                    {headerRow[1]}
                  </th>
                </tr>
              </thead>
              <tbody>
                {bodyRows.map((cols, idx) => (
                  <tr
                    key={idx}
                    className={`border-t ${
                      isLight ? 'border-slate-200/80 odd:bg-slate-50/50' : 'border-zinc-800/80 odd:bg-zinc-900/40'
                    }`}
                  >
                    <td className={`px-3.5 py-2.5 align-top ${isLight ? 'text-slate-800' : 'text-zinc-200'}`}>{cols[0]}</td>
                    <td
                      className={`px-3.5 py-2.5 align-top border-l ${
                        isLight ? 'border-slate-200/80 text-slate-800' : 'border-zinc-800/80 text-zinc-200'
                      }`}
                    >
                      {cols[1]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {footerLines.length > 0 && (
            <p className={`text-xs font-medium ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
              {footerLines.join(' ')}
            </p>
          )}
        </div>
      );
    }

    return (
      <p className={`whitespace-pre-line leading-relaxed ${isLight ? 'text-slate-800' : 'text-zinc-100'}`}>{stem}</p>
    );
  };

  const renderStem = () => {
    if (structured?.pattern === 'STATEMENT_I_II' && structured.statement_1 && structured.statement_2) {
      return (
        <div className="space-y-2.5">
          <div
            className={`rounded-xl border p-3.5 ${
              isLight ? 'border-sky-200 bg-sky-50/60' : 'border-zinc-800 bg-zinc-900/70'
            }`}
          >
            <span className={`text-xs font-bold uppercase tracking-wider ${isLight ? 'text-sky-700' : 'text-sky-400'}`}>
              Statement I
            </span>
            <p className={`mt-1 leading-relaxed ${isLight ? 'text-slate-800' : 'text-zinc-100'}`}>
              {String(structured.statement_1)}
            </p>
          </div>
          <div
            className={`rounded-xl border p-3.5 ${
              isLight ? 'border-indigo-200 bg-indigo-50/60' : 'border-zinc-800 bg-zinc-900/70'
            }`}
          >
            <span
              className={`text-xs font-bold uppercase tracking-wider ${isLight ? 'text-indigo-700' : 'text-violet-400'}`}
            >
              Statement II
            </span>
            <p className={`mt-1 leading-relaxed ${isLight ? 'text-slate-800' : 'text-zinc-100'}`}>
              {String(structured.statement_2)}
            </p>
          </div>
          <p className={`text-xs italic ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
            In light of the above statements, choose the most appropriate answer from the options given below:
          </p>
        </div>
      );
    }

    if (structured?.pattern === 'ASSERTION_REASON' && structured.assertion && structured.reason) {
      return (
        <div className="space-y-2.5">
          <div
            className={`rounded-xl border p-3.5 ${
              isLight ? 'border-amber-200 bg-amber-50/70' : 'border-amber-500/20 bg-amber-500/5'
            }`}
          >
            <span
              className={`text-xs font-bold uppercase tracking-wider ${isLight ? 'text-amber-800' : 'text-amber-300'}`}
            >
              Assertion (A)
            </span>
            <p className={`mt-1 leading-relaxed ${isLight ? 'text-slate-800' : 'text-zinc-100'}`}>
              {String(structured.assertion)}
            </p>
          </div>
          <div
            className={`rounded-xl border p-3.5 ${
              isLight ? 'border-emerald-200 bg-emerald-50/70' : 'border-emerald-500/20 bg-emerald-50/5'
            }`}
          >
            <span
              className={`text-xs font-bold uppercase tracking-wider ${isLight ? 'text-emerald-800' : 'text-emerald-300'}`}
            >
              Reason (R)
            </span>
            <p className={`mt-1 leading-relaxed ${isLight ? 'text-slate-800' : 'text-zinc-100'}`}>
              {String(structured.reason)}
            </p>
          </div>
        </div>
      );
    }

    if (
      question.question_pattern === 'MATCH_LIST' ||
      (/list[\s\-–—]*(?:i|1)\b/i.test(question.question_stem) && /list[\s\-–—]*(?:ii|il|11|2)\b/i.test(question.question_stem))
    ) {
      return renderMatchColumns(question.question_stem);
    }

    return (
      <p className={`whitespace-pre-line leading-relaxed ${isLight ? 'text-slate-900 font-medium' : 'text-zinc-100'}`}>
        {question.question_stem}
      </p>
    );
  };

  const options = [
    { idx: 1, text: question.option_1 },
    { idx: 2, text: question.option_2 },
    { idx: 3, text: question.option_3 },
    { idx: 4, text: question.option_4 },
  ];

  return (
    <div className="space-y-4">
      {/* Meta Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] sm:text-xs">
          <span
            className={`rounded-full px-2.5 py-0.5 font-mono font-semibold border ${
              isLight
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25'
            }`}
          >
            {question.paper_type === 'PAPER_1' ? 'PAPER 1' : 'PAPER 2 (LIS)'} · Q{question.q_number}
          </span>
          {question.topic_short_name && (
            <span
              className={`rounded-full px-2.5 py-0.5 border font-medium ${
                isLight ? 'bg-slate-100 text-slate-700 border-slate-200' : 'bg-zinc-800 text-zinc-300 border-zinc-700'
              }`}
            >
              U{question.unit_number}: {question.topic_short_name}
            </span>
          )}
          <span
            className={`rounded-full px-2.5 py-0.5 border font-medium ${
              isLight ? 'bg-sky-50 text-sky-700 border-sky-200' : 'bg-sky-500/10 text-sky-300 border-sky-500/20'
            }`}
          >
            {question.question_pattern.replace(/_/g, ' ')}
          </span>
          {question.subtopic && (
            <span
              className={`rounded-full px-2.5 py-0.5 border font-medium ${
                isLight
                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  : 'bg-violet-500/10 text-violet-300 border-violet-500/20'
              }`}
            >
              {question.subtopic}
            </span>
          )}
        </div>
        {onBookmark && (
          <button
            type="button"
            onClick={() => onBookmark(question)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium border transition min-h-[34px] ${
              isBookmarked
                ? isLight
                  ? 'bg-amber-50 text-amber-700 border-amber-300'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                : isLight
                ? 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200'
            }`}
          >
            <Bookmark className="h-3.5 w-3.5" />
            {isBookmarked ? 'Saved' : 'Bookmark'}
          </button>
        )}
      </div>

      {/* Passage / DI Table / Image */}
      {!compact && (question.passage_text || activeTable || imgUrl) && (
        <div
          className={`rounded-xl border p-3.5 sm:p-4 space-y-3 ${
            isLight ? 'border-slate-200 bg-slate-50/90' : 'border-zinc-800 bg-zinc-900/70'
          }`}
        >
          {question.passage_text && !question.question_stem.includes(question.passage_text.slice(0, 60)) && (
            <p
              className={`text-xs sm:text-sm whitespace-pre-line leading-relaxed max-h-56 overflow-y-auto pr-2 ${
                isLight ? 'text-slate-700' : 'text-zinc-300'
              }`}
            >
              {question.passage_text}
            </p>
          )}
          {activeTable && activeTable.length > 0 && (
            <div
              className={`overflow-x-auto rounded-lg border ${
                isLight ? 'border-slate-200 bg-white' : 'border-zinc-700/70'
              }`}
            >
              <table className="w-full text-xs sm:text-sm text-left">
                <thead className={isLight ? 'bg-emerald-50 text-emerald-900' : 'bg-zinc-800/90 text-emerald-300'}>
                  <tr>
                    {activeTable[0].map((cell, ci) => (
                      <th
                        key={ci}
                        className={`px-3 py-2 font-semibold border-r last:border-r-0 ${
                          isLight ? 'border-slate-200' : 'border-zinc-700/60'
                        }`}
                      >
                        {cell}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {activeTable.slice(1).map((row, ri) => (
                    <tr
                      key={ri}
                      className={`border-t ${
                        isLight ? 'border-slate-200 odd:bg-slate-50/60' : 'border-zinc-800 odd:bg-zinc-900/40'
                      }`}
                    >
                      {row.map((cell, ci) => (
                        <td
                          key={ci}
                          className={`px-3 py-2 border-r last:border-r-0 ${
                            isLight ? 'text-slate-800 border-slate-200/70' : 'text-zinc-200 border-zinc-800/60'
                          }`}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {imgUrl && (
            <div className="rounded-lg overflow-hidden border border-slate-200 bg-white p-2 inline-block max-w-full">
              <img src={imgUrl} alt="Question diagram" className="max-h-72 max-w-full object-contain" />
            </div>
          )}
        </div>
      )}

      {/* Question Stem */}
      <div className="text-sm sm:text-base">{renderStem()}</div>

      {/* Options (1)-(4) */}
      <div className="grid grid-cols-1 gap-2.5">
        {options.map((opt) => {
          const isSelected = selectedOption === opt.idx;
          const isCorrect = showAnswer && question.correct_option === opt.idx;
          const isWrongSelected =
            showAnswer && isSelected && question.correct_option !== null && question.correct_option !== opt.idx;

          let cls = isLight
            ? 'border-slate-200 bg-white hover:border-emerald-300 hover:bg-emerald-50/30 text-slate-800 shadow-xs'
            : 'border-zinc-800 bg-zinc-900/60 hover:border-zinc-700 hover:bg-zinc-900 text-zinc-200';
          if (isCorrect) {
            cls = isLight
              ? 'border-emerald-500 bg-emerald-50 text-emerald-950 font-medium shadow-xs'
              : 'border-emerald-500/60 bg-emerald-500/15 text-emerald-100';
          } else if (isWrongSelected) {
            cls = isLight
              ? 'border-rose-400 bg-rose-50 text-rose-950'
              : 'border-rose-500/60 bg-rose-500/15 text-rose-100';
          } else if (isSelected) {
            cls = isLight
              ? 'border-sky-500 bg-sky-50 text-sky-950 font-medium shadow-sm shadow-sky-500/10'
              : 'border-sky-500/70 bg-sky-500/15 text-sky-100 shadow-sm shadow-sky-500/10';
          }

          return (
            <button
              key={opt.idx}
              type="button"
              disabled={!onSelectOption}
              onClick={() => onSelectOption?.(opt.idx)}
              className={`w-full text-left rounded-xl border px-3.5 py-3 min-h-[48px] text-sm transition flex items-start gap-3 active:scale-[0.995] ${cls}`}
            >
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-current/25 font-mono text-xs font-semibold">
                ({opt.idx})
              </span>
              <span className="flex-1 leading-relaxed">{opt.text}</span>
              {isCorrect && <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 mt-0.5" />}
              {isWrongSelected && <XCircle className="h-5 w-5 shrink-0 text-rose-500 mt-0.5" />}
            </button>
          );
        })}
      </div>

      {/* Answer & Explanation */}
      {showAnswer && (
        <div
          className={`rounded-xl border p-4 space-y-2 text-sm ${
            isLight ? 'border-slate-200 bg-slate-50' : 'border-zinc-800 bg-zinc-900/80'
          }`}
        >
          {question.correct_option ? (
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span
                className={`font-semibold flex items-center gap-1.5 ${
                  isLight ? 'text-emerald-700' : 'text-emerald-300'
                }`}
              >
                <Sparkles className="h-4 w-4" />
                Official Answer: Option ({question.correct_option})
              </span>
              {question.answer_source && (
                <span className={`text-xs font-mono ${isLight ? 'text-slate-500' : 'text-zinc-500'}`}>
                  Source: {question.answer_source}
                </span>
              )}
            </div>
          ) : (
            <div className={`text-xs font-medium ${isLight ? 'text-amber-700' : 'text-amber-300'}`}>
              Practice Question — answer key not yet attached (use Key Importer to attach keys anytime).
            </div>
          )}
          {question.explanation && (
            <p
              className={`leading-relaxed pt-2 border-t ${
                isLight ? 'text-slate-700 border-slate-200' : 'text-zinc-300 border-zinc-800/80'
              }`}
            >
              <strong className={isLight ? 'text-slate-900' : 'text-zinc-200'}>Explanation:</strong>{' '}
              {question.explanation}
            </p>
          )}
          {question.reference_url && (
            <a
              href={question.reference_url}
              target="_blank"
              rel="noreferrer"
              className={`inline-flex items-center gap-1 text-xs hover:underline ${
                isLight ? 'text-sky-600' : 'text-sky-400'
              }`}
            >
              Reference <ExternalLink className="h-3 w-3" />
            </a>
          )}

          {/* Strict Gemini AI Tutor — ONLY available when showAnswer is true (post-submit or study mode) */}
          <div className="pt-2 border-t border-slate-200/70 dark:border-zinc-800/80 space-y-2.5">
            {!tutorText && (
              <button
                type="button"
                disabled={tutorLoading}
                onClick={askTutor}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  isLight
                    ? 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                    : 'border-indigo-500/30 bg-indigo-500/15 text-indigo-300 hover:bg-indigo-500/25'
                }`}
              >
                <Bot className="h-3.5 w-3.5" />
                {tutorLoading ? 'Verifying with Gemini + Code Execution...' : 'Explain with Strict AI Tutor (Elimination + Math Check)'}
              </button>
            )}
            {tutorError && (
              <div className="text-xs text-rose-600">{tutorError}</div>
            )}
            {tutorText && (
              <div
                className={`rounded-xl border p-3.5 space-y-2 text-xs sm:text-sm ${
                  isLight ? 'border-indigo-200 bg-white text-slate-800' : 'border-indigo-500/30 bg-zinc-950 text-zinc-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600">
                    <Bot className="h-3.5 w-3.5" />
                    Strict UGC NET AI Tutor
                  </span>
                  {tutorMeta && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5">
                      <ShieldCheck className="h-3 w-3" />
                      {tutorMeta.codeVerified ? 'Code-Verified Math · ' : ''}
                      {tutorMeta.modelUsed}
                    </span>
                  )}
                </div>
                <MarkdownView content={tutorText} theme={theme} />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
