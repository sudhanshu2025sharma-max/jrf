import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { InValue } from '@libsql/client';
import { batchExecute, queryAll, queryOne } from './_db.js';

interface SubmitAnswerInput {
  question_id: string;
  selected_option: number | null;
  marked_for_review?: boolean;
  time_spent_sec?: number;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (req.method === 'GET') {
      const attemptId = typeof req.query.id === 'string' ? req.query.id : null;
      if (attemptId) {
        const attempt = await queryOne(`SELECT * FROM mock_attempts WHERE id = ?`, [attemptId]);
        if (!attempt) return res.status(404).json({ error: 'Attempt not found' });
        const answers = await queryAll(
          `SELECT aa.*, q.q_number, q.paper_type, q.question_pattern, q.question_stem, q.structured_json,
                  q.option_1, q.option_2, q.option_3, q.option_4, q.correct_option, q.explanation,
                  q.reference_url, q.image_url, t.name AS topic_name, t.short_name AS topic_short_name,
                  ps.content_text AS passage_text, ps.table_json AS passage_table_json
           FROM attempt_answers aa
           JOIN questions q ON aa.question_id = q.id
           LEFT JOIN topics t ON aa.topic_id = t.id
           LEFT JOIN passages ps ON q.passage_id = ps.id
           WHERE aa.attempt_id = ?
           ORDER BY q.paper_type, q.q_number`,
          [attemptId]
        );
        return res.status(200).json({ attempt, answers });
      }

      const attempts = await queryAll(
        `SELECT * FROM mock_attempts ORDER BY COALESCE(submitted_at, started_at) DESC LIMIT 50`
      );
      return res.status(200).json({ attempts });
    }

    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      const attemptId: string = body.id || `att_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const mode: string = body.mode || 'PRACTICE';
      const title: string = body.title || 'Mock Test';
      const paperIds: string[] = Array.isArray(body.paper_ids) ? body.paper_ids : [];
      const startedAt: string = body.started_at || new Date().toISOString();
      const submittedAt: string = body.submitted_at || new Date().toISOString();
      const durationSeconds: number = Number(body.duration_seconds || 0);
      const answers: SubmitAnswerInput[] = Array.isArray(body.answers) ? body.answers : [];

      if (answers.length === 0) {
        return res.status(400).json({ error: 'answers array is required' });
      }

      const qIds = answers.map((a) => a.question_id);
      const ph = qIds.map(() => '?').join(',');
      const qRows = await queryAll<{ id: string; correct_option: number | null; topic_id: string | null; paper_type: string }>(
        `SELECT id, correct_option, topic_id, paper_type FROM questions WHERE id IN (${ph})`,
        qIds
      );
      const qMap = new Map(qRows.map((r) => [r.id, r]));

      let attempted = 0;
      let correct = 0;
      let incorrect = 0;
      let p1Correct = 0;
      let p1Keyed = 0;
      let p2Correct = 0;
      let p2Keyed = 0;

      const statements: Array<{ sql: string; args: InValue[] }> = [];

      const enrichedAnswers = answers.map((a, idx) => {
        const meta = qMap.get(a.question_id);
        const sel = a.selected_option ?? null;
        if (sel !== null) attempted++;

        let isCorrect: number | null = null;
        if (meta && meta.correct_option !== null && meta.correct_option !== undefined) {
          if (meta.paper_type === 'PAPER_1') p1Keyed++;
          else p2Keyed++;

          if (sel !== null) {
            isCorrect = sel === Number(meta.correct_option) ? 1 : 0;
            if (isCorrect === 1) {
              correct++;
              if (meta.paper_type === 'PAPER_1') p1Correct++;
              else p2Correct++;
            } else {
              incorrect++;
            }
          }
        }

        const ansId = `${attemptId}_a${idx + 1}`;
        statements.push({
          sql: `INSERT OR REPLACE INTO attempt_answers
                (id, attempt_id, question_id, selected_option, is_correct, marked_for_review, time_spent_sec, topic_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            ansId,
            attemptId,
            a.question_id,
            sel,
            isCorrect,
            a.marked_for_review ? 1 : 0,
            Number(a.time_spent_sec || 0),
            meta?.topic_id ?? null,
          ],
        });

        return { question_id: a.question_id, selected_option: sel, is_correct: isCorrect, correct_option: meta?.correct_option ?? null };
      });

      const scoreMarks = correct * 2;
      const maxMarks = (p1Keyed + p2Keyed) * 2 || answers.length * 2;
      const p1Proj = p1Keyed > 0 ? (p1Correct / p1Keyed) * 100 : null;
      const p2Proj = p2Keyed > 0 ? (p2Correct / p2Keyed) * 200 : null;
      let projected300: number | null = null;
      if (p1Proj !== null && p2Proj !== null) projected300 = Math.round(p1Proj + p2Proj);
      else if (p2Proj !== null) projected300 = Math.round(p2Proj * 1.5);
      else if (p1Proj !== null) projected300 = Math.round(p1Proj * 3);

      const attemptStmt = {
        sql: `INSERT OR REPLACE INTO mock_attempts
              (id, user_profile, mode, title, paper_ids_json, started_at, submitted_at, duration_seconds,
               total_questions, attempted_count, correct_count, incorrect_count, score_marks, max_marks, projected_300_score)
              VALUES (?, 'default', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          attemptId,
          mode,
          title,
          JSON.stringify(paperIds),
          startedAt,
          submittedAt,
          durationSeconds,
          answers.length,
          attempted,
          correct,
          incorrect,
          scoreMarks,
          maxMarks,
          projected300,
        ],
      };

      await batchExecute([attemptStmt, ...statements]);

      return res.status(200).json({
        ok: true,
        attempt: {
          id: attemptId,
          mode,
          title,
          total_questions: answers.length,
          attempted_count: attempted,
          correct_count: correct,
          incorrect_count: incorrect,
          score_marks: scoreMarks,
          max_marks: maxMarks,
          projected_300_score: projected300,
        },
        answers: enrichedAnswers,
      });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Attempt error' });
  }
}
