import path from 'path';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { dbMode, executeSql, queryAll, queryOne } from './_db.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (req.method === 'GET') {
      const topics = await queryAll(
        `SELECT t.*,
                (SELECT COUNT(*) FROM questions q WHERE q.topic_id = t.id) AS question_count
         FROM topics t
         ORDER BY t.paper_type, t.unit_number`
      );
      return res.status(200).json({ topics });
    }

    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
      const paperType = body.paper_type === 'PAPER_2' ? 'PAPER_2' : 'PAPER_1';
      const name = String(body.name || '').trim();
      const shortName = String(body.short_name || name.slice(0, 22)).trim();
      const subtopics = Array.isArray(body.subtopics)
        ? body.subtopics.map((s: unknown) => String(s).trim()).filter(Boolean)
        : [name];
      const weightageMarks = Math.max(2, Math.min(50, Number(body.weightage_marks || 10)));

      if (!name) {
        return res.status(400).json({ error: 'Topic / subject name is required.' });
      }

      const slug = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
      const prefix = paperType === 'PAPER_2' ? 'p2' : 'p1';
      const id = `${prefix}_custom_${slug || Date.now()}`;

      const existing = await queryOne<{ id: string }>(`SELECT id FROM topics WHERE id = ?`, [id]);
      if (existing) {
        const topic = await queryOne(`SELECT * FROM topics WHERE id = ?`, [id]);
        return res.status(200).json({ ok: true, topic, already_existed: true });
      }

      const maxRow = await queryOne<{ max_u: number | null }>(
        `SELECT MAX(unit_number) AS max_u FROM topics WHERE paper_type = ?`,
        [paperType]
      );
      const unitNumber = Number(maxRow?.max_u ?? 10) + 1;
      const subtopicsJson = JSON.stringify(subtopics.length ? subtopics : [name]);

      await executeSql(
        `INSERT INTO topics (id, paper_type, unit_number, name, short_name, subtopics_json, weightage_marks)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, paperType, unitNumber, name, shortName, subtopicsJson, weightageMarks]
      );

      // Keep local sqlite synced too when running dev with Turso so Python PDF importer satisfies FK
      if (!process.env.VERCEL && (await dbMode()) === 'turso') {
        const { DatabaseSync } = await import('node:sqlite');
        const local = new DatabaseSync(path.resolve(process.cwd(), 'db', 'ugc_net.db'));
        local
          .prepare(
            `INSERT OR REPLACE INTO topics (id, paper_type, unit_number, name, short_name, subtopics_json, weightage_marks)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(id, paperType, unitNumber, name, shortName, subtopicsJson, weightageMarks);
      }

      const topic = await queryOne(`SELECT *, 0 AS question_count FROM topics WHERE id = ?`, [id]);
      return res.status(200).json({ ok: true, topic });
    }

    if (req.method === 'DELETE') {
      const id = typeof req.query.id === 'string' ? req.query.id : '';
      if (!id || !id.includes('_custom_')) {
        return res.status(400).json({ error: 'Only custom topics can be deleted.' });
      }
      await executeSql(`UPDATE questions SET topic_id = NULL WHERE topic_id = ?`, [id]);
      await executeSql(`DELETE FROM topics WHERE id = ?`, [id]);
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Topics API error' });
  }
}
