import type { VercelRequest, VercelResponse } from '@vercel/node';
import { batchExecute, executeSql, queryAll } from './_db.js';

async function ensureTable() {
  await executeSql(`
    CREATE TABLE IF NOT EXISTS study_todos (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      paper_tag TEXT NOT NULL DEFAULT 'GENERAL',
      duration_min INTEGER NOT NULL DEFAULT 15,
      remind_at TEXT,
      completed INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'AI_PLAN',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    await ensureTable();

    if (req.method === 'GET') {
      const todos = await queryAll(`SELECT * FROM study_todos ORDER BY completed ASC, created_at DESC LIMIT 50`);
      return res.status(200).json({ todos });
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};

    if (req.method === 'POST') {
      const items = Array.isArray(body.items) ? body.items : [body];
      const stmts = items
        .filter((it: Record<string, unknown>) => it && String(it.title || '').trim())
        .map((it: Record<string, unknown>, idx: number) => ({
          sql: `INSERT OR REPLACE INTO study_todos (id, title, paper_tag, duration_min, remind_at, completed, source)
                VALUES (?, ?, ?, ?, ?, ?, ?)`,
          args: [
            String(it.id || `todo_${Date.now()}_${idx}`),
            String(it.title).trim(),
            String(it.paper_tag || 'GENERAL'),
            Number(it.duration_min || 15),
            it.remind_at ? String(it.remind_at) : null,
            it.completed ? 1 : 0,
            String(it.source || 'AI_PLAN'),
          ],
        }));

      if (stmts.length > 0) await batchExecute(stmts);
      const todos = await queryAll(`SELECT * FROM study_todos ORDER BY completed ASC, created_at DESC LIMIT 50`);
      return res.status(200).json({ ok: true, added: stmts.length, todos });
    }

    if (req.method === 'PATCH') {
      const id = String(body.id || '');
      if (!id) return res.status(400).json({ error: 'id required' });
      await executeSql(`UPDATE study_todos SET completed = ? WHERE id = ?`, [body.completed ? 1 : 0, id]);
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'DELETE') {
      const id = typeof req.query.id === 'string' ? req.query.id : String(body.id || '');
      if (id === 'ALL_COMPLETED') {
        await executeSql(`DELETE FROM study_todos WHERE completed = 1`);
      } else if (id) {
        await executeSql(`DELETE FROM study_todos WHERE id = ?`, [id]);
      }
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Todo error' });
  }
}
