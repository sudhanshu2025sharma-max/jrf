import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { InValue } from '@libsql/client';
import { queryAll } from './_db.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const mode = typeof req.query.mode === 'string' ? req.query.mode : 'browse';
    const paperId = typeof req.query.paper_id === 'string' ? req.query.paper_id : null;
    const paperType = typeof req.query.paper_type === 'string' ? req.query.paper_type : null;
    const topicId = typeof req.query.topic_id === 'string' ? req.query.topic_id : null;
    const pattern = typeof req.query.pattern === 'string' ? req.query.pattern : null;
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : null;
    const keyedOnly = req.query.keyed_only === '1' || req.query.keyed_only === 'true';
    const limit = Math.min(Math.max(Number(req.query.limit || 50), 1), 1200);
    const offset = Math.max(Number(req.query.offset || 0), 0);

    // Intelligent Mock Builders
    if (mode === 'full_300_mock') {
      // 50 Paper 1 questions (from a complete paper or balanced across all 10 units) + 100 Paper 2 keyed questions
      const p1PaperRow = paperId
        ? [{ id: paperId }]
        : await queryAll<{ id: string }>(
            `SELECT id FROM papers WHERE paper_type = 'PAPER_1' AND total_questions >= 45 ORDER BY RANDOM() LIMIT 1`
          );
      const p1Id = p1PaperRow[0]?.id;
      const p1Questions = p1Id
        ? await queryAll(
            `SELECT q.*, t.name AS topic_name, t.short_name AS topic_short_name, t.unit_number,
                    p.title AS paper_title, p.cycle, ps.passage_type, ps.content_text AS passage_text,
                    ps.table_json AS passage_table_json, ps.image_url AS passage_image_url
             FROM questions q
             LEFT JOIN topics t ON q.topic_id = t.id
             LEFT JOIN papers p ON q.paper_id = p.id
             LEFT JOIN passages ps ON q.passage_id = ps.id
             WHERE q.paper_id = ?
             ORDER BY q.q_number`,
            [p1Id]
          )
        : [];

      const p2Questions = await queryAll(
        `SELECT q.*, t.name AS topic_name, t.short_name AS topic_short_name, t.unit_number,
                p.title AS paper_title, p.cycle, ps.passage_type, ps.content_text AS passage_text,
                ps.table_json AS passage_table_json, ps.image_url AS passage_image_url
         FROM questions q
         LEFT JOIN topics t ON q.topic_id = t.id
         LEFT JOIN papers p ON q.paper_id = p.id
         LEFT JOIN passages ps ON q.passage_id = ps.id
         WHERE q.paper_type = 'PAPER_2' AND q.correct_option IS NOT NULL
         ORDER BY RANDOM()
         LIMIT 100`
      );

      return res.status(200).json({
        mode,
        title: 'Full NTA 300-Mark Mock (50 Paper 1 + 100 Paper 2)',
        questions: [...p1Questions, ...p2Questions],
      });
    }

    if (mode === 'weak_repair') {
      // Prioritize topics with lowest historical accuracy + unattempted keyed questions
      const targetPaperType = paperType === 'PAPER_1' || paperType === 'PAPER_2' ? paperType : null;
      const weakTopics = await queryAll<{ topic_id: string }>(
        `SELECT t.id AS topic_id,
                COALESCE(SUM(CASE WHEN aa.is_correct = 1 THEN 1 ELSE 0 END) * 1.0 / NULLIF(COUNT(aa.id), 0), 0.35) AS acc
         FROM topics t
         LEFT JOIN attempt_answers aa ON aa.topic_id = t.id
         ${targetPaperType ? 'WHERE t.paper_type = ?' : ''}
         GROUP BY t.id
         ORDER BY acc ASC, RANDOM()
         LIMIT 5`,
        targetPaperType ? [targetPaperType] : []
      );
      const tids = weakTopics.map((w) => w.topic_id);
      if (tids.length > 0) {
        const ph = tids.map(() => '?').join(',');
        const qs = await queryAll(
          `SELECT q.*, t.name AS topic_name, t.short_name AS topic_short_name, t.unit_number,
                  p.title AS paper_title, p.cycle, ps.passage_type, ps.content_text AS passage_text,
                  ps.table_json AS passage_table_json, ps.image_url AS passage_image_url
           FROM questions q
           LEFT JOIN topics t ON q.topic_id = t.id
           LEFT JOIN papers p ON q.paper_id = p.id
           LEFT JOIN passages ps ON q.passage_id = ps.id
           WHERE q.topic_id IN (${ph})
             AND q.id NOT IN (SELECT question_id FROM attempt_answers WHERE is_correct = 1)
             ${keyedOnly ? 'AND q.correct_option IS NOT NULL' : ''}
           ORDER BY CASE WHEN q.correct_option IS NOT NULL THEN 0 ELSE 1 END, RANDOM()
           LIMIT ?`,
          [...tids, limit]
        );
        return res.status(200).json({ mode, weak_topic_ids: tids, questions: qs });
      }
    }

    // Standard Browse / Paper Mock / Topic Drill
    const where: string[] = [];
    const args: InValue[] = [];
    if (paperId) {
      where.push('q.paper_id = ?');
      args.push(paperId);
    }
    if (paperType && (paperType === 'PAPER_1' || paperType === 'PAPER_2')) {
      where.push('q.paper_type = ?');
      args.push(paperType);
    }
    if (topicId) {
      where.push('q.topic_id = ?');
      args.push(topicId);
    }
    if (pattern) {
      where.push('q.question_pattern = ?');
      args.push(pattern);
    }
    if (keyedOnly) {
      where.push('q.correct_option IS NOT NULL');
    }
    if (search) {
      where.push('(q.question_stem LIKE ? OR q.option_1 LIKE ? OR q.option_2 LIKE ? OR q.option_3 LIKE ? OR q.option_4 LIKE ?)');
      const pat = `%${search}%`;
      args.push(pat, pat, pat, pat, pat);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const orderSql = mode === 'random_drill' ? 'ORDER BY RANDOM()' : 'ORDER BY q.paper_id, q.q_number';

    const questions = await queryAll(
      `SELECT q.*, t.name AS topic_name, t.short_name AS topic_short_name, t.unit_number,
              p.title AS paper_title, p.cycle, ps.passage_type, ps.content_text AS passage_text,
              ps.table_json AS passage_table_json, ps.image_url AS passage_image_url
       FROM questions q
       LEFT JOIN topics t ON q.topic_id = t.id
       LEFT JOIN papers p ON q.paper_id = p.id
       LEFT JOIN passages ps ON q.passage_id = ps.id
       ${whereSql}
       ${orderSql}
       LIMIT ? OFFSET ?`,
      [...args, limit, offset]
    );

    const countRows = await queryAll<{ total: number }>(
      `SELECT COUNT(*) AS total FROM questions q ${whereSql}`,
      args
    );

    return res.status(200).json({
      questions,
      total: Number(countRows[0]?.total ?? questions.length),
      limit,
      offset,
    });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Query error' });
  }
}
