import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  FileUp,
  FolderPlus,
  KeyRound,
  Play,
  Plus,
  ScanText,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import Stepper, { Step } from '@/components/reactbits/Stepper/Stepper';
import SpotlightCard from '@/components/reactbits/SpotlightCard/SpotlightCard';
import { QuestionRenderer } from '@/components/QuestionRenderer';
import { api } from '@/lib/api';
import type { PaperSet, TopicUnit } from '@/types';

interface Props {
  theme: 'light' | 'dark';
  papers: PaperSet[];
  topics?: TopicUnit[];
  onKeysUpdated: () => void;
  onStartImportedPaper?: (paperId: string, title: string, paperType: 'PAPER_1' | 'PAPER_2') => void;
  onDeletePaper?: (paper: PaperSet) => Promise<void>;
}

type ImportReport = Awaited<ReturnType<typeof api.importPaperPdf>>;

async function readFileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read PDF file.'));
    reader.readAsDataURL(file);
  });
}

export const KeyImporterView: React.FC<Props> = ({
  theme,
  papers,
  topics = [],
  onKeysUpdated,
  onStartImportedPaper,
  onDeletePaper,
}) => {
  const isLight = theme === 'light';
  const [mode, setMode] = useState<'pdf' | 'keys'>('pdf');

  // --- PDF Importer State ---
  const [title, setTitle] = useState('');
  const [paperType, setPaperType] = useState<'PAPER_2' | 'PAPER_1' | 'MATHS'>('PAPER_2');
  const [cycle, setCycle] = useState('Custom Import 2026');
  const [selectedTopicId, setSelectedTopicId] = useState('');
  const [showNewTopic, setShowNewTopic] = useState(false);
  const [newTopicName, setNewTopicName] = useState('');
  const [newTopicTrack, setNewTopicTrack] = useState<'PAPER_1' | 'PAPER_2'>('PAPER_1');
  const [creatingTopic, setCreatingTopic] = useState(false);
  const [strictOcr, setStrictOcr] = useState(true);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [keyPdfFile, setKeyPdfFile] = useState<File | null>(null);
  const [importingPdf, setImportingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);

  const trackTopics = useMemo(() => {
    const targetPaperType = paperType === 'PAPER_2' ? 'PAPER_2' : 'PAPER_1';
    return topics.filter((t) => t.paper_type === targetPaperType);
  }, [topics, paperType]);

  const customTopics = useMemo(() => topics.filter((t) => t.id.includes('_custom_')), [topics]);
  const uploadedPapers = useMemo(
    () => papers.filter((p) => p.id.includes('_imp_') || p.id.includes('_avneesh_')),
    [papers],
  );
  const [deletingPaperId, setDeletingPaperId] = useState<string | null>(null);

  // --- Key Stepper State ---
  const keyTargetPapers = useMemo(
    () => papers.filter((p) => p.paper_type === 'PAPER_1' || (p.keyed_count ?? 0) < p.total_questions),
    [papers],
  );
  const [selectedPaperId, setSelectedPaperId] = useState(keyTargetPapers[0]?.id || '');
  const [rawText, setRawText] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selectedPaper = keyTargetPapers.find((p) => p.id === selectedPaperId) || keyTargetPapers[0];

  const handleCreateTopic = async () => {
    if (!newTopicName.trim()) return;
    setCreatingTopic(true);
    setPdfError(null);
    try {
      const res = await api.createTopic({
        paper_type: newTopicTrack,
        name: newTopicName.trim(),
      });
      setPaperType(newTopicTrack);
      setSelectedTopicId(res.topic.id);
      setCycle(res.topic.name);
      setNewTopicName('');
      setShowNewTopic(false);
      onKeysUpdated();
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Failed to create topic');
    } finally {
      setCreatingTopic(false);
    }
  };

  const handleImportPdf = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pdfFile) {
      setPdfError('Please select a Question PDF file to import.');
      return;
    }
    setImportingPdf(true);
    setPdfError(null);
    setReport(null);
    try {
      const pdfBase64 = await readFileBase64(pdfFile);
      const keyPdfBase64 = keyPdfFile ? await readFileBase64(keyPdfFile) : undefined;
      const effectiveTitle = title.trim() || pdfFile.name.replace(/\.pdf$/i, '');

      const res = await api.importPaperPdf({
        title: effectiveTitle,
        paper_type: paperType,
        cycle: cycle.trim() || 'Custom Upload',
        strict_ocr: strictOcr,
        pdf_base64: pdfBase64,
        key_pdf_base64: keyPdfBase64,
        topic_id: selectedTopicId || undefined,
      });
      setReport(res);
      onKeysUpdated();
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'PDF import failed');
    } finally {
      setImportingPdf(false);
    }
  };

  const handleImportKeys = async () => {
    if (!selectedPaper) return;
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.importKeys({
        paper_id: selectedPaper.id,
        raw_text: rawText,
      });
      setStatusMsg(`Successfully imported ${res.updated} answer keys for ${selectedPaper.title}.`);
      onKeysUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to import keys');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5 pb-28 sm:pb-24">
      {/* Mode Switcher */}
      <div
        className={`inline-flex rounded-xl border p-1 ${
          isLight ? 'border-slate-200 bg-white' : 'border-zinc-800 bg-zinc-900'
        }`}
      >
        <button
          type="button"
          onClick={() => setMode('pdf')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
            mode === 'pdf'
              ? 'bg-indigo-600 text-white shadow-xs'
              : isLight
              ? 'text-slate-600 hover:bg-slate-50'
              : 'text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          <FileUp className="h-3.5 w-3.5" />
          Add Paper PDF (Strict OCR)
        </button>
        <button
          type="button"
          onClick={() => setMode('keys')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
            mode === 'keys'
              ? 'bg-indigo-600 text-white shadow-xs'
              : isLight
              ? 'text-slate-600 hover:bg-slate-50'
              : 'text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          <KeyRound className="h-3.5 w-3.5" />
          Attach Answer Keys
        </button>
      </div>

      {mode === 'pdf' ? (
        <div className="space-y-5">
          <SpotlightCard
            theme={theme}
            className="rounded-2xl p-4 sm:p-6"
            spotlightColor="#6366f1"
            intensity={isLight ? 0.12 : 0.18}
          >
            <div className="space-y-1.5 mb-5">
              <div className={`inline-flex items-center gap-1.5 text-xs font-semibold ${isLight ? 'text-indigo-700' : 'text-violet-300'}`}>
                <ScanText className="h-4 w-4" />
                <span>Add New PYQ / Maths PDF Paper</span>
              </div>
              <h2 className={`text-lg sm:text-xl font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                Upload Question PDF with Strict OCR Verification
              </h2>
              <p className={`text-xs sm:text-sm ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                Automatically extracts questions, options (1)–(4) / (A)–(D), Matching Lists, and Assertions using text layer
                or Windows WinRT OCR on image PDFs, filters out non-question noise, saves directly into SQLite/Turso, and generates a summary report.
              </p>
            </div>

            <form onSubmit={handleImportPdf} className="space-y-4">
              <div className="grid sm:grid-cols-3 gap-3">
                <div className="sm:col-span-1">
                  <label className={`block text-xs font-semibold mb-1 ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
                    Paper Track
                  </label>
                  <select
                    value={paperType}
                    onChange={(e) => setPaperType(e.target.value as 'PAPER_2' | 'PAPER_1' | 'MATHS')}
                    className={`w-full rounded-xl border px-3 py-2 text-xs sm:text-sm outline-none ${
                      isLight
                        ? 'border-slate-200 bg-white text-slate-900 focus:border-indigo-500'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-100 focus:border-violet-500'
                    }`}
                  >
                    <option value="PAPER_2">Paper 2 (LIS)</option>
                    <option value="PAPER_1">Paper 1 (General)</option>
                    <option value="MATHS">Maths Topic Sheet</option>
                  </select>
                </div>

                <div className="sm:col-span-1">
                  <label className={`block text-xs font-semibold mb-1 ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
                    Exam Paper Title
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., WBSET 2025 or Ratio & Proportion"
                    className={`w-full rounded-xl border px-3 py-2 text-xs sm:text-sm outline-none ${
                      isLight
                        ? 'border-slate-200 bg-white text-slate-900 focus:border-indigo-500'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-100 focus:border-violet-500'
                    }`}
                  />
                </div>

                <div className="sm:col-span-1">
                  <label className={`block text-xs font-semibold mb-1 ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
                    Cycle / Volume Group
                  </label>
                  <input
                    type="text"
                    value={cycle}
                    onChange={(e) => setCycle(e.target.value)}
                    placeholder="e.g., Volume 9 or June 2025"
                    className={`w-full rounded-xl border px-3 py-2 text-xs sm:text-sm outline-none ${
                      isLight
                        ? 'border-slate-200 bg-white text-slate-900 focus:border-indigo-500'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-100 focus:border-violet-500'
                    }`}
                  />
                </div>
              </div>

              {/* Subject / Topic Selector + Quick Add Subject */}
              <div
                className={`rounded-xl border p-3.5 space-y-3 ${
                  isLight ? 'border-slate-200 bg-slate-50/70' : 'border-zinc-800 bg-zinc-900/50'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className={`text-xs font-semibold ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
                    Assign Subject / Topic (e.g., Reasoning, English, Maths)
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowNewTopic((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 border border-indigo-200 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                    {showNewTopic ? 'Close' : '+ Add Subject / Topic'}
                  </button>
                </div>

                <select
                  value={selectedTopicId}
                  onChange={(e) => setSelectedTopicId(e.target.value)}
                  className={`w-full rounded-xl border px-3 py-2 text-xs sm:text-sm outline-none ${
                    isLight
                      ? 'border-slate-200 bg-white text-slate-900 focus:border-indigo-500'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-100 focus:border-violet-500'
                  }`}
                >
                  <option value="">Auto-detect topic from question text</option>
                  {trackTopics.map((t) => (
                    <option key={t.id} value={t.id}>
                      Unit {t.unit_number}: {t.name} ({t.question_count ?? 0} Qs)
                    </option>
                  ))}
                </select>

                {showNewTopic && (
                  <div className="grid sm:grid-cols-4 gap-2 pt-1">
                    <input
                      type="text"
                      value={newTopicName}
                      onChange={(e) => setNewTopicName(e.target.value)}
                      placeholder="e.g., Reasoning or English"
                      className={`sm:col-span-2 rounded-xl border px-3 py-2 text-xs outline-none ${
                        isLight
                          ? 'border-slate-200 bg-white text-slate-900 focus:border-indigo-500'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-100'
                      }`}
                    />
                    <select
                      value={newTopicTrack}
                      onChange={(e) => setNewTopicTrack(e.target.value as 'PAPER_1' | 'PAPER_2')}
                      className={`rounded-xl border px-2.5 py-2 text-xs outline-none ${
                        isLight ? 'border-slate-200 bg-white text-slate-900' : 'border-zinc-800 bg-zinc-900 text-zinc-100'
                      }`}
                    >
                      <option value="PAPER_1">Paper 1 / Subject</option>
                      <option value="PAPER_2">Paper 2 (LIS)</option>
                    </select>
                    <button
                      type="button"
                      disabled={creatingTopic || !newTopicName.trim()}
                      onClick={handleCreateTopic}
                      className="inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {creatingTopic ? 'Adding...' : 'Create Subject'}
                    </button>
                  </div>
                )}

                {customTopics.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className={`text-[11px] font-medium ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                      Custom Subjects:
                    </span>
                    {customTopics.map((ct) => (
                      <span
                        key={ct.id}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold ${
                          selectedTopicId === ct.id
                            ? 'border-indigo-400 bg-indigo-100 text-indigo-800'
                            : isLight
                            ? 'border-slate-200 bg-white text-slate-700'
                            : 'border-zinc-700 bg-zinc-800 text-zinc-200'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setPaperType(ct.paper_type);
                            setSelectedTopicId(ct.id);
                            setCycle(ct.name);
                          }}
                        >
                          {ct.name} ({ct.question_count ?? 0})
                        </button>
                        <button
                          type="button"
                          title="Delete custom subject"
                          onClick={async () => {
                            await api.deleteTopic(ct.id);
                            if (selectedTopicId === ct.id) setSelectedTopicId('');
                            onKeysUpdated();
                          }}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <label
                  className={`rounded-xl border-2 border-dashed p-3.5 cursor-pointer transition flex items-start gap-3 ${
                    pdfFile
                      ? isLight
                        ? 'border-indigo-400 bg-indigo-50/70'
                        : 'border-indigo-500/60 bg-indigo-500/10'
                      : isLight
                      ? 'border-slate-200 bg-slate-50/70 hover:border-indigo-300'
                      : 'border-zinc-800 bg-zinc-900/50 hover:border-zinc-700'
                  }`}
                >
                  <FileText className="h-5 w-5 text-indigo-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className={`text-xs font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                      Question Paper PDF *
                    </div>
                    <div className={`text-[11px] truncate ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                      {pdfFile ? `${pdfFile.name} (${(pdfFile.size / 1024).toFixed(0)} KB)` : 'Tap to choose .pdf file'}
                    </div>
                  </div>
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    className="hidden"
                    onChange={(e) => setPdfFile(e.target.files?.[0] || null)}
                  />
                </label>

                <label
                  className={`rounded-xl border-2 border-dashed p-3.5 cursor-pointer transition flex items-start gap-3 ${
                    keyPdfFile
                      ? isLight
                        ? 'border-emerald-400 bg-emerald-50/70'
                        : 'border-emerald-500/60 bg-emerald-500/10'
                      : isLight
                      ? 'border-slate-200 bg-slate-50/70 hover:border-emerald-300'
                      : 'border-zinc-800 bg-zinc-900/50 hover:border-zinc-700'
                  }`}
                >
                  <KeyRound className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className={`text-xs font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                      Answer Key PDF (Optional)
                    </div>
                    <div className={`text-[11px] truncate ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                      {keyPdfFile
                        ? `${keyPdfFile.name} (${(keyPdfFile.size / 1024).toFixed(0)} KB)`
                        : 'Optional NTA / key sheet PDF'}
                    </div>
                  </div>
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    className="hidden"
                    onChange={(e) => setKeyPdfFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>

              <label
                className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs cursor-pointer ${
                  isLight ? 'border-slate-200 bg-slate-50 text-slate-700' : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                }`}
              >
                <input
                  type="checkbox"
                  checked={strictOcr}
                  onChange={(e) => setStrictOcr(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded accent-indigo-600"
                />
                <span>
                  <strong className={isLight ? 'text-slate-900' : 'text-white'}>
                    Strict PDF OCR & Validation Mode
                  </strong>{' '}
                  — Rejects author intros/TOC noise, fixes OCR glitches (`List-Il` → `List-II`), validates at least 4 clean
                  options per MCQ, and automatically triggers Windows WinRT OCR on scanned image PDFs.
                </span>
              </label>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className={`text-[11px] ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                  Note: PDF OCR runs on your local server (`npm run dev`) and syncs automatically to Turso if configured.
                </p>
                <button
                  type="submit"
                  disabled={importingPdf || !pdfFile}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {importingPdf ? 'Scanning & Importing PDF...' : 'Scan PDF & Import'}
                </button>
              </div>

              {pdfError && (
                <div
                  className={`rounded-xl border p-3 text-xs flex items-start gap-2 ${
                    isLight ? 'border-rose-300 bg-rose-50 text-rose-800' : 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                  }`}
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{pdfError}</span>
                </div>
              )}
            </form>
          </SpotlightCard>

          {/* Import Summary Report + Imported Questions Preview */}
          {report && (
            <div className="space-y-4">
              <div
                className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${
                  isLight ? 'border-emerald-200 bg-white shadow-xs' : 'border-emerald-500/30 bg-zinc-900/70'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600">
                      <CheckCircle2 className="h-4 w-4" />
                      Import Complete — Summary Report
                    </div>
                    <h3 className={`text-base sm:text-lg font-bold mt-0.5 ${isLight ? 'text-slate-900' : 'text-white'}`}>
                      {report.title}
                    </h3>
                    <div className={`text-xs mt-0.5 ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                      {report.paper_type} • {report.cycle} • Method: <strong>{report.extraction_method}</strong>
                      {report.turso_synced && (
                        <span className="ml-2 inline-flex items-center rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                          Turso Synced
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {onStartImportedPaper && report.questions_imported > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          onStartImportedPaper(
                            report.paper_id,
                            report.title,
                            report.paper_type === 'PAPER_2' ? 'PAPER_2' : 'PAPER_1',
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Start Mock Test
                      </button>
                    )}
                    {onDeletePaper && report.paper_id && (
                      <button
                        type="button"
                        disabled={deletingPaperId === report.paper_id}
                        onClick={async () => {
                          if (!window.confirm(`Remove "${report.title}" (${report.questions_imported} Qs) from database?`)) return;
                          setDeletingPaperId(report.paper_id);
                          try {
                            await onDeletePaper({
                              id: report.paper_id,
                              paper_type: report.paper_type === 'PAPER_2' ? 'PAPER_2' : 'PAPER_1',
                              subject: '',
                              title: report.title,
                              cycle: report.cycle,
                              exam_date: null,
                              shift: null,
                              total_questions: report.questions_imported,
                              has_answer_key: report.questions_keyed > 0 ? 1 : 0,
                            });
                            setReport(null);
                          } finally {
                            setDeletingPaperId(null);
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                          isLight
                            ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                            : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                        }`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {deletingPaperId === report.paper_id ? 'Removing...' : 'Remove Paper'}
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {[
                    { label: 'Pages Scanned', val: report.pages_scanned },
                    { label: 'Detected', val: report.questions_detected },
                    { label: 'Imported', val: report.questions_imported, accent: 'text-indigo-600' },
                    { label: 'Answer Keyed', val: report.questions_keyed, accent: 'text-emerald-600' },
                    { label: 'Skipped Blocks', val: report.skipped_blocks, accent: 'text-amber-600' },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className={`rounded-xl border p-2.5 text-center ${
                        isLight ? 'border-slate-200 bg-slate-50' : 'border-zinc-800 bg-zinc-950'
                      }`}
                    >
                      <div className={`text-lg font-extrabold tabular-nums ${stat.accent || (isLight ? 'text-slate-900' : 'text-white')}`}>
                        {stat.val}
                      </div>
                      <div className={`text-[10px] font-semibold uppercase tracking-wide ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                        {stat.label}
                      </div>
                    </div>
                  ))}
                </div>

                {report.warnings && report.warnings.length > 0 && (
                  <div
                    className={`rounded-xl border p-3 text-xs space-y-1 ${
                      isLight ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                    }`}
                  >
                    <div className="font-bold">Strict Parser Warnings:</div>
                    {report.warnings.map((w, i) => (
                      <div key={i}>• {w}</div>
                    ))}
                  </div>
                )}
              </div>

              {/* Imported Questions Preview */}
              {report.imported_questions.length > 0 && (
                <div
                  className={`rounded-2xl border p-4 sm:p-5 space-y-3 ${
                    isLight ? 'border-slate-200 bg-white' : 'border-zinc-800 bg-zinc-900/60'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <h4 className={`text-sm font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                      Imported Results Preview ({report.imported_questions.length} Questions)
                    </h4>
                    <span className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                      Verify parsed stems, tables & options
                    </span>
                  </div>

                  <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
                    {report.imported_questions.map((q) => (
                      <div
                        key={q.id}
                        className={`rounded-xl border p-3.5 space-y-2.5 ${
                          isLight ? 'border-slate-200 bg-slate-50/70' : 'border-zinc-800 bg-zinc-950/70'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="rounded-md bg-indigo-100 px-2 py-0.5 font-bold text-indigo-800">
                              Q.{q.q_number}
                            </span>
                            <span className={`rounded-md px-2 py-0.5 font-medium ${isLight ? 'bg-slate-200/80 text-slate-700' : 'bg-zinc-800 text-zinc-300'}`}>
                              {q.question_pattern}
                            </span>
                            <span className={`text-[11px] ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                              {q.topic_id}
                            </span>
                          </div>
                          {q.correct_option ? (
                            <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                              Key: Option {q.correct_option}
                            </span>
                          ) : (
                            <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                              Unkeyed
                            </span>
                          )}
                        </div>

                        <QuestionRenderer
                          theme={theme}
                          question={{
                            id: q.id,
                            paper_id: report.paper_id,
                            paper_type: report.paper_type === 'PAPER_2' ? 'PAPER_2' : 'PAPER_1',
                            cycle: report.cycle,
                            paper_title: report.title,
                            q_number: q.q_number,
                            topic_id: q.topic_id,
                            subtopic: null,
                            passage_id: null,
                            question_pattern: q.question_pattern as any,
                            question_stem: q.question_stem,
                            structured_json: null,
                            option_1: q.option_1,
                            option_2: q.option_2,
                            option_3: q.option_3,
                            option_4: q.option_4,
                            correct_option: q.correct_option,
                            answer_source: null,
                            explanation: null,
                            reference_url: null,
                            image_url: null,
                          }}
                          showAnswer={true}
                          selectedOption={q.correct_option}
                          compact={true}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Uploaded / Custom Papers Management List */}
          {uploadedPapers.length > 0 && (
            <div
              className={`rounded-2xl border p-4 sm:p-5 space-y-3 ${
                isLight ? 'border-slate-200 bg-white shadow-xs' : 'border-zinc-800 bg-zinc-900/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className={`text-sm font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                    Uploaded Papers ({uploadedPapers.length})
                  </h3>
                  <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                    Remove any uploaded PDF paper from local SQLite & Turso in one click.
                  </p>
                </div>
              </div>
              <div className="space-y-2">
                {uploadedPapers.map((p) => (
                  <div
                    key={p.id}
                    className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 ${
                      isLight ? 'border-slate-200 bg-slate-50/70' : 'border-zinc-800 bg-zinc-950/70'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className={`text-xs sm:text-sm font-semibold truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>
                        {p.title}
                      </div>
                      <div className={`text-[11px] ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                        {p.paper_type} · {p.cycle} · {p.total_questions} Qs ({p.keyed_count ?? 0} keyed)
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {onStartImportedPaper && (
                        <button
                          type="button"
                          onClick={() => onStartImportedPaper(p.id, p.title, p.paper_type)}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                        >
                          <Play className="h-3 w-3" /> Mock
                        </button>
                      )}
                      {onDeletePaper && (
                        <button
                          type="button"
                          disabled={deletingPaperId === p.id}
                          onClick={async () => {
                            if (!window.confirm(`Remove "${p.title}" (${p.total_questions} Qs) permanently?`)) return;
                            setDeletingPaperId(p.id);
                            try {
                              await onDeletePaper(p);
                            } finally {
                              setDeletingPaperId(null);
                            }
                          }}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                            isLight
                              ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                              : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                          }`}
                        >
                          <Trash2 className="h-3 w-3" />
                          {deletingPaperId === p.id ? 'Removing...' : 'Remove'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <SpotlightCard
          theme={theme}
          className="rounded-2xl p-4 sm:p-6"
          spotlightColor="#6366f1"
          intensity={isLight ? 0.14 : 0.2}
        >
          <div className="space-y-2 mb-6">
            <div className={`inline-flex items-center gap-1.5 text-xs font-semibold ${isLight ? 'text-indigo-700' : 'text-violet-300'}`}>
              <KeyRound className="h-4 w-4" />
              <span>Answer Key Importer</span>
            </div>
            <h2 className={`text-lg sm:text-xl font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
              Attach Answer Keys to Paper Sets or Maths Topic Sheets
            </h2>
            <p className={`text-xs sm:text-sm ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
              Use this wizard to attach or update answer keys for Maths topic sheets, Paper 1 shifts, or any newly uploaded PDFs.
            </p>
          </div>

          <Stepper
            theme={theme}
            accentColor="#6366f1"
            completeButtonText={saving ? 'Saving...' : 'Import Keys to DB'}
            onFinalStepCompleted={handleImportKeys}
            className="w-full"
          >
            <Step title="Select Set" description="Pick Paper / Maths">
              <div className="space-y-3 py-2">
                <label className={`block text-xs font-semibold ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
                  Target Paper / Maths Topic Sheet
                </label>
                <select
                  value={selectedPaper?.id || ''}
                  onChange={(e) => setSelectedPaperId(e.target.value)}
                  className={`w-full rounded-xl border px-3 py-2.5 text-sm outline-none ${
                    isLight
                      ? 'border-slate-200 bg-white text-slate-900 focus:border-indigo-500'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-100 focus:border-violet-500'
                  }`}
                >
                  {keyTargetPapers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.paper_type} • {p.cycle} — {p.title} ({p.keyed_count ?? 0}/{p.total_questions} keyed)
                    </option>
                  ))}
                </select>
              </div>
            </Step>

            <Step title="Paste Key" description="Q-number to option 1-4 or A-D">
              <div className="space-y-3 py-2">
                <label className={`block text-xs font-medium ${isLight ? 'text-slate-600' : 'text-zinc-300'}`}>
                  Paste answer pairs (supports <code className="text-indigo-600">1:3, 2:1</code> or{' '}
                  <code className="text-indigo-600">1 (d), 2 (c)</code>)
                </label>
                <textarea
                  rows={7}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder={'1: d\n2: c\n3: c\n4: a\n5: d\n...'}
                  className={`w-full rounded-xl border p-3 font-mono text-xs outline-none ${
                    isLight
                      ? 'border-slate-200 bg-slate-50 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-100 placeholder:text-zinc-600 focus:border-violet-500'
                  }`}
                />
              </div>
            </Step>

            <Step title="Confirm" description="Sync to SQLite / Turso">
              <div className={`space-y-2 py-2 text-sm ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
                <p>
                  Target: <strong className={isLight ? 'text-slate-900' : 'text-white'}>{selectedPaper?.title}</strong>
                </p>
                <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                  Click <strong>Import Keys to DB</strong> below to save directly into SQLite / Turso.
                </p>
                {statusMsg && (
                  <div
                    className={`rounded-xl border p-3 text-xs flex items-center gap-2 ${
                      isLight
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                    }`}
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    {statusMsg}
                  </div>
                )}
                {errorMsg && (
                  <div
                    className={`rounded-xl border p-3 text-xs ${
                      isLight ? 'border-rose-300 bg-rose-50 text-rose-800' : 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                    }`}
                  >
                    {errorMsg}
                  </div>
                )}
              </div>
            </Step>
          </Stepper>
        </SpotlightCard>
      )}
    </div>
  );
};
