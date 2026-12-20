import type { VercelRequest, VercelResponse } from '@vercel/node';
import { dbMode, queryOne } from './_db.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const mode = await dbMode();
    const counts = await queryOne<{
      papers_count: number;
      p1_papers: number;
      p2_papers: number;
      questions_count: number;
      p1_questions: number;
      p2_questions: number;
      keyed_questions: number;
      attempts_count: number;
    }>(`
      SELECT
        (SELECT COUNT(*) FROM papers) AS papers_count,
        (SELECT COUNT(*) FROM papers WHERE paper_type = 'PAPER_1') AS p1_papers,
        (SELECT COUNT(*) FROM papers WHERE paper_type = 'PAPER_2') AS p2_papers,
        (SELECT COUNT(*) FROM questions) AS questions_count,
        (SELECT COUNT(*) FROM questions WHERE paper_type = 'PAPER_1') AS p1_questions,
        (SELECT COUNT(*) FROM questions WHERE paper_type = 'PAPER_2') AS p2_questions,
        (SELECT COUNT(*) FROM questions WHERE correct_option IS NOT NULL) AS keyed_questions,
        (SELECT COUNT(*) FROM mock_attempts) AS attempts_count
    `);
    res.status(200).json({ ok: true, mode, ...(counts || {}) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Database error' });
  }
}
