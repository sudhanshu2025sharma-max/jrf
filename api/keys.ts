import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { InValue } from '@libsql/client';
import { batchExecute, executeSql } from './_db.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;

    // Single question key update
    if (body.question_id && body.correct_option) {
      const opt = Number(body.correct_option);
      if (![1, 2, 3, 4].includes(opt)) {
        return res.status(400).json({ error: 'correct_option must be 1, 2, 3, or 4' });
      }
      await executeSql(
        `UPDATE questions SET correct_option = ?, answer_source = ?, explanation = COALESCE(?, explanation) WHERE id = ?`,
        [opt, body.answer_source || 'USER_VERIFIED', body.explanation || null, body.question_id]
      );
      return res.status(200).json({ ok: true, updated: 1 });
    }

    // Bulk import for a Paper 1 shift: { paper_id, keys: { "1": 3, "2": 1, ... } } or text lines "1:3\n2:1"
    const paperId: string | undefined = body.paper_id;
    let keyMap: Record<string, number> = {};

    if (body.keys && typeof body.keys === 'object') {
      for (const [k, v] of Object.entries(body.keys)) {
        const opt = Number(v);
        if ([1, 2, 3, 4].includes(opt)) keyMap[String(Number(k))] = opt;
      }
    } else if (typeof body.raw_text === 'string') {
      const matches = body.raw_text.matchAll(/(\d{1,2})\s*[:=\-\.\)\s]\s*\(?([1-4A-Da-d])\)?/g);
      for (const m of matches) {
        const qn = String(Number(m[1]));
        const raw = m[2].toUpperCase();
        const opt = raw === 'A' ? 1 : raw === 'B' ? 2 : raw === 'C' ? 3 : raw === 'D' ? 4 : Number(raw);
        if ([1, 2, 3, 4].includes(opt)) keyMap[qn] = opt;
      }
    }

    if (!paperId || Object.keys(keyMap).length === 0) {
      return res.status(400).json({ error: 'paper_id and valid keys mapping required' });
    }

    const stmts: Array<{ sql: string; args: InValue[] }> = Object.entries(keyMap).map(([qnum, opt]) => ({
      sql: `UPDATE questions SET correct_option = ?, answer_source = 'IMPORTED_KEY' WHERE paper_id = ? AND q_number = ?`,
      args: [opt, paperId, Number(qnum)],
    }));

    stmts.push({
      sql: `UPDATE papers SET has_answer_key = 1 WHERE id = ?`,
      args: [paperId],
    });

    await batchExecute(stmts);
    return res.status(200).json({ ok: true, paper_id: paperId, updated: Object.keys(keyMap).length });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Key import failed' });
  }
}
