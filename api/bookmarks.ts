import type { VercelRequest, VercelResponse } from '@vercel/node';
import { executeSql, queryAll } from './_db.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (req.method === 'GET') {
      const rows = await queryAll(`
        SELECT b.*, q.paper_type, q.q_number, q.question_stem, q.question_pattern,
               q.option_1, q.option_2, q.option_3, q.option_4, q.correct_option, q.explanation,
               t.name AS topic_name, p.title AS paper_title
        FROM bookmarks b
        JOIN questions q ON b.question_id = q.id
        LEFT JOIN topics t ON q.topic_id = t.id
        LEFT JOIN papers p ON q.paper_id = p.id
        ORDER BY b.updated_at DESC
      `);
      return res.status(200).json({ bookmarks: rows });
    }

    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      const qid: string = body.question_id;
      if (!qid) return res.status(400).json({ error: 'question_id required' });

      if (body.remove) {
        await executeSql(`DELETE FROM bookmarks WHERE question_id = ?`, [qid]);
        return res.status(200).json({ ok: true, removed: true });
      }

      await executeSql(
        `INSERT OR REPLACE INTO bookmarks (question_id, tag, note, updated_at)
         VALUES (?, ?, ?, ?)`,
        [qid, body.tag || 'REVISIT', body.note || null, new Date().toISOString()]
      );
      return res.status(200).json({ ok: true, saved: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Bookmark error' });
  }
}
