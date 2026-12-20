import type { AnalyticsResponse, HealthStats, OfflinePack, PaperSet, QuestionRecord, TopicUnit } from '@/types';
import { listPendingAttempts, queuePendingAttempt, removePendingAttempt } from './offlineDb';

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(txt || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => fetchJson<HealthStats>('/api/health'),
  papers: (paperType?: string) =>
    fetchJson<{ papers: PaperSet[]; topics: TopicUnit[]; summary: { total_papers: number; total_questions: number } }>(
      `/api/papers${paperType ? `?paper_type=${encodeURIComponent(paperType)}` : ''}`
    ),
  downloadPack: (paperIds: string[]) =>
    fetchJson<OfflinePack>(`/api/papers?download_ids=${encodeURIComponent(paperIds.join(','))}`),
  questions: (params: Record<string, string | number | boolean | undefined>) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') qs.set(k, String(v));
    }
    return fetchJson<{ questions: QuestionRecord[]; total?: number; title?: string; weak_topic_ids?: string[] }>(
      `/api/questions?${qs.toString()}`
    );
  },
  analytics: () => fetchJson<AnalyticsResponse>('/api/analytics'),
  submitAttempt: async (payload: {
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
  }) => {
    try {
      return await fetchJson<{ ok: boolean; attempt: Record<string, unknown>; answers: Array<Record<string, unknown>> }>(
        '/api/attempts',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
    } catch {
      await queuePendingAttempt(payload);
      return { ok: true, offlineQueued: true, attempt: payload, answers: [] };
    }
  },
  syncPendingAttempts: async () => {
    const pending = await listPendingAttempts();
    let synced = 0;
    for (const item of pending) {
      try {
        await fetchJson('/api/attempts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item),
        });
        await removePendingAttempt(String(item.id));
        synced++;
      } catch {
        // Still offline
      }
    }
    return synced;
  },
  attemptDetail: (id: string) => fetchJson<{ attempt: Record<string, unknown>; answers: Array<Record<string, unknown>> }>(`/api/attempts?id=${encodeURIComponent(id)}`),
  importKeys: (payload: { paper_id?: string; raw_text?: string; keys?: Record<string, number>; question_id?: string; correct_option?: number }) =>
    fetchJson<{ ok: boolean; updated: number }>('/api/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  bookmarks: () => fetchJson<{ bookmarks: Array<Record<string, unknown>> }>('/api/bookmarks'),
  toggleBookmark: (payload: { question_id: string; tag?: string; note?: string; remove?: boolean }) =>
    fetchJson<{ ok: boolean }>('/api/bookmarks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  tutorExplain: (payload: { question_id: string; selected_option: number | null; followup?: string }) =>
    fetchJson<{ ok: boolean; text: string; modelUsed: string; codeVerified: boolean }>('/api/tutor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'explain_mcq', ...payload }),
    }),
  tutorStudyPlan: (payload: { day_type: 'weekday' | 'weekend' }) =>
    fetchJson<{ ok: boolean; text: string; modelUsed: string }>('/api/tutor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'study_plan', ...payload }),
    }),
  todos: () =>
    fetchJson<{
      todos: Array<{
        id: string;
        title: string;
        paper_tag: string;
        duration_min: number;
        remind_at: string | null;
        completed: number;
      }>;
    }>('/api/todos'),
  saveTodos: (
    items: Array<{ id: string; title: string; paper_tag: string; duration_min: number; remind_at: string | null }>
  ) =>
    fetchJson<{ ok: boolean; added: number; todos: Array<Record<string, unknown>> }>('/api/todos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    }),
  toggleTodo: (id: string, completed: boolean) =>
    fetchJson<{ ok: boolean }>('/api/todos', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, completed }),
    }),
  deleteTodo: (id: string) =>
    fetchJson<{ ok: boolean }>(`/api/todos?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  importPaperPdf: (payload: {
    title: string;
    paper_type: 'PAPER_1' | 'PAPER_2' | 'MATHS';
    cycle: string;
    strict_ocr: boolean;
    pdf_base64: string;
    key_pdf_base64?: string;
    topic_id?: string;
  }) =>
    fetchJson<{
      ok: boolean;
      paper_id: string;
      title: string;
      paper_type: string;
      cycle: string;
      extraction_method: string;
      pages_scanned: number;
      questions_detected: number;
      questions_imported: number;
      questions_keyed: number;
      skipped_blocks: number;
      warnings: string[];
      turso_synced?: boolean;
      imported_questions: Array<{
        id: string;
        q_number: number;
        question_pattern: string;
        topic_id: string;
        question_stem: string;
        option_1: string;
        option_2: string;
        option_3: string;
        option_4: string;
        correct_option: number | null;
      }>;
    }>('/api/papers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'import_pdf', ...payload }),
    }),
  createTopic: (payload: {
    paper_type: 'PAPER_1' | 'PAPER_2';
    name: string;
    short_name?: string;
    weightage_marks?: number;
  }) =>
    fetchJson<{ ok: boolean; topic: TopicUnit; already_existed?: boolean }>('/api/topics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deleteTopic: (id: string) =>
    fetchJson<{ ok: boolean }>(`/api/topics?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  deletePaper: (id: string) =>
    fetchJson<{ ok: boolean; deleted_paper_id: string; title: string }>(`/api/papers?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
};
