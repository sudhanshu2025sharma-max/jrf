import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { InValue } from '@libsql/client';
import { batchExecute, dbMode, queryAll, queryOne } from './_db.js';

const execFileAsync = promisify(execFile);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (req.method === 'DELETE') {
      const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
      if (!id) {
        return res.status(400).json({ error: 'Paper id is required.' });
      }
      const existing = await queryOne<{ id: string; title: string }>(
        `SELECT id, title FROM papers WHERE id = ?`,
        [id]
      );
      if (!existing) {
        return res.status(404).json({ error: 'Paper not found.' });
      }

      await batchExecute([
        { sql: `DELETE FROM bookmarks WHERE question_id IN (SELECT id FROM questions WHERE paper_id = ?)`, args: [id] },
        { sql: `DELETE FROM attempt_answers WHERE question_id IN (SELECT id FROM questions WHERE paper_id = ?)`, args: [id] },
        { sql: `DELETE FROM questions WHERE paper_id = ?`, args: [id] },
        { sql: `DELETE FROM passages WHERE paper_id = ?`, args: [id] },
        { sql: `DELETE FROM papers WHERE id = ?`, args: [id] },
      ]);

      if (!process.env.VERCEL && (await dbMode()) === 'turso') {
        const { DatabaseSync } = await import('node:sqlite');
        const local = new DatabaseSync(path.resolve(process.cwd(), 'db', 'ugc_net.db'));
        local.prepare(`DELETE FROM bookmarks WHERE question_id IN (SELECT id FROM questions WHERE paper_id = ?)`).run(id);
        local.prepare(`DELETE FROM attempt_answers WHERE question_id IN (SELECT id FROM questions WHERE paper_id = ?)`).run(id);
        local.prepare(`DELETE FROM questions WHERE paper_id = ?`).run(id);
        local.prepare(`DELETE FROM passages WHERE paper_id = ?`).run(id);
        local.prepare(`DELETE FROM papers WHERE id = ?`).run(id);
      }

      return res.status(200).json({ ok: true, deleted_paper_id: id, title: existing.title });
    }

    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};

      // Import pre-parsed JSON pack (works both locally and on Vercel Turso)
      if (body.action === 'import_json_pack' && body.pack) {
        const pack = body.pack as {
          papers?: Array<Record<string, unknown>>;
          passages?: Array<Record<string, unknown>>;
          questions?: Array<Record<string, unknown>>;
        };
        const stmts: Array<{ sql: string; args: InValue[] }> = [];
        for (const p of pack.papers || []) {
          stmts.push({
            sql: `INSERT OR REPLACE INTO papers (id, paper_type, subject, title, cycle, exam_date, shift, source_file, total_questions, has_answer_key)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            args: [
              String(p.id), String(p.paper_type || 'PAPER_2'), String(p.subject || 'Library and Information Science'),
              String(p.title), (p.cycle as string) ?? null, (p.exam_date as string) ?? null,
              (p.shift as string) ?? null, String(p.source_file || 'json_import'),
              Number(p.total_questions || (pack.questions || []).length), Number(p.has_answer_key || 0),
            ],
          });
        }
        for (const ps of pack.passages || []) {
          stmts.push({
            sql: `INSERT OR REPLACE INTO passages (id, paper_id, passage_type, title, content_text, table_json, image_url)
                  VALUES (?, ?, ?, ?, ?, ?, ?)`,
            args: [
              String(ps.id), String(ps.paper_id), String(ps.passage_type || 'RC_PASSAGE'),
              (ps.title as string) ?? null, String(ps.content_text || ''), (ps.table_json as string) ?? null,
              (ps.image_url as string) ?? null,
            ],
          });
        }
        for (const q of pack.questions || []) {
          stmts.push({
            sql: `INSERT OR REPLACE INTO questions (id, paper_id, paper_type, q_number, question_pattern, topic_id, subtopic, passage_id, question_stem, structured_json, option_1, option_2, option_3, option_4, correct_option, answer_source, explanation, reference_url, image_url, difficulty, source_page)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            args: [
              String(q.id), String(q.paper_id), String(q.paper_type || 'PAPER_2'), Number(q.q_number || 1),
              String(q.question_pattern || 'MCQ'), (q.topic_id as string) ?? null, (q.subtopic as string) ?? null,
              (q.passage_id as string) ?? null, String(q.question_stem), (q.structured_json as string) ?? null,
              String(q.option_1), String(q.option_2), String(q.option_3), String(q.option_4),
              q.correct_option != null ? Number(q.correct_option) : null, (q.answer_source as string) ?? null,
              (q.explanation as string) ?? null, (q.reference_url as string) ?? null, (q.image_url as string) ?? null,
              String(q.difficulty || 'MEDIUM'), q.source_page != null ? Number(q.source_page) : null,
            ],
          });
        }
        for (let i = 0; i < stmts.length; i += 100) {
          await batchExecute(stmts.slice(i, i + 100));
        }
        return res.status(200).json({
          ok: true,
          extraction_method: 'JSON_PACK',
          questions_imported: (pack.questions || []).length,
          questions_keyed: (pack.questions || []).filter((q) => q.correct_option != null).length,
          imported_questions: pack.questions || [],
        });
      }

      // Strict PDF / OCR Import (Local environment with Python + Windows OCR)
      if (process.env.VERCEL) {
        return res.status(400).json({
          error: 'PDF OCR runs locally on Windows. Run npm run dev locally to import PDFs (they sync to Turso automatically), or upload a .json Paper Pack here.',
        });
      }

      const pdfBase64 = String(body.pdf_base64 || '');
      const title = String(body.title || '').trim();
      const paperType = String(body.paper_type || 'PAPER_2');
      const cycle = String(body.cycle || 'Custom Import').trim();
      const strictOcr = body.strict_ocr ? '1' : '0';
      const keyPdfBase64 = body.key_pdf_base64 ? String(body.key_pdf_base64) : '';
      const topicId = body.topic_id ? String(body.topic_id).trim() : '';

      if (!pdfBase64 || !title) {
        return res.status(400).json({ error: 'PDF file and paper title are required.' });
      }

      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'netforge_pdf_'));
      const pdfPath = path.join(tmpDir, 'upload.pdf');
      const cleanB64 = pdfBase64.includes(',') ? pdfBase64.split(',', 2)[1] : pdfBase64;
      fs.writeFileSync(pdfPath, Buffer.from(cleanB64, 'base64'));

      const args = [
        '-u',
        path.resolve(process.cwd(), 'scripts', 'import_single_pdf.py'),
        '--pdf', pdfPath,
        '--title', title,
        '--paper-type', paperType,
        '--cycle', cycle,
        '--strict-ocr', strictOcr,
      ];
      if (topicId) {
        args.push('--topic-id', topicId);
      }

      if (keyPdfBase64) {
        const keyPath = path.join(tmpDir, 'key.pdf');
        const cleanKeyB64 = keyPdfBase64.includes(',') ? keyPdfBase64.split(',', 2)[1] : keyPdfBase64;
        fs.writeFileSync(keyPath, Buffer.from(cleanKeyB64, 'base64'));
        args.push('--key-pdf', keyPath);
      }

      try {
        const { stdout } = await execFileAsync('python', args, {
          cwd: process.cwd(),
          maxBuffer: 25 * 1024 * 1024,
        });
        const marker = '__REPORT_JSON__';
        const idx = stdout.lastIndexOf(marker);
        if (idx < 0) {
          throw new Error('Parser completed without summary report output.');
        }
        const report = JSON.parse(stdout.slice(idx + marker.length).trim());

        // If Turso is configured locally, also mirror this newly imported paper to Turso!
        if ((await dbMode()) === 'turso' && report.ok && report.paper_id) {
          const { DatabaseSync } = await import('node:sqlite');
          const local = new DatabaseSync(path.resolve(process.cwd(), 'db', 'ugc_net.db'), { readOnly: true });
          const pRow = local.prepare('SELECT * FROM papers WHERE id = ?').get(report.paper_id) as Record<string, unknown> | undefined;
          const psRows = local.prepare('SELECT * FROM passages WHERE paper_id = ?').all(report.paper_id) as Array<Record<string, unknown>>;
          const qRows = local.prepare('SELECT * FROM questions WHERE paper_id = ?').all(report.paper_id) as Array<Record<string, unknown>>;
          const stmts: Array<{ sql: string; args: InValue[] }> = [];
          if (pRow) {
            stmts.push({
              sql: `INSERT OR REPLACE INTO papers (id, paper_type, subject, title, cycle, exam_date, shift, source_file, total_questions, has_answer_key)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              args: [
                String(pRow.id), String(pRow.paper_type), String(pRow.subject), String(pRow.title),
                (pRow.cycle as string) ?? null, (pRow.exam_date as string) ?? null, (pRow.shift as string) ?? null,
                String(pRow.source_file), Number(pRow.total_questions), Number(pRow.has_answer_key),
              ],
            });
          }
          for (const ps of psRows) {
            stmts.push({
              sql: `INSERT OR REPLACE INTO passages (id, paper_id, passage_type, title, content_text, table_json, image_url) VALUES (?, ?, ?, ?, ?, ?, ?)`,
              args: [String(ps.id), String(ps.paper_id), String(ps.passage_type), (ps.title as string) ?? null, String(ps.content_text), (ps.table_json as string) ?? null, (ps.image_url as string) ?? null],
            });
          }
          for (const q of qRows) {
            stmts.push({
              sql: `INSERT OR REPLACE INTO questions (id, paper_id, paper_type, q_number, question_pattern, topic_id, subtopic, passage_id, question_stem, structured_json, option_1, option_2, option_3, option_4, correct_option, answer_source, explanation, reference_url, image_url, difficulty, source_page)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              args: [
                String(q.id), String(q.paper_id), String(q.paper_type), Number(q.q_number), String(q.question_pattern),
                (q.topic_id as string) ?? null, (q.subtopic as string) ?? null, (q.passage_id as string) ?? null,
                String(q.question_stem), (q.structured_json as string) ?? null, String(q.option_1), String(q.option_2),
                String(q.option_3), String(q.option_4), q.correct_option != null ? Number(q.correct_option) : null,
                (q.answer_source as string) ?? null, (q.explanation as string) ?? null, (q.reference_url as string) ?? null,
                (q.image_url as string) ?? null, String(q.difficulty || 'MEDIUM'), q.source_page != null ? Number(q.source_page) : null,
              ],
            });
          }
          for (let i = 0; i < stmts.length; i += 100) {
            await batchExecute(stmts.slice(i, i + 100));
          }
          report.turso_synced = true;
        }

        return res.status(200).json(report);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }

    // GET handlers
    const downloadId = typeof req.query.download === 'string' ? req.query.download : null;
    const downloadIds = typeof req.query.download_ids === 'string' ? req.query.download_ids.split(',').filter(Boolean) : null;

    if (downloadId || (downloadIds && downloadIds.length > 0)) {
      const ids = downloadId ? [downloadId] : downloadIds!;
      const placeholders = ids.map(() => '?').join(',');
      const papers = await queryAll(`SELECT * FROM papers WHERE id IN (${placeholders})`, ids);
      const passages = await queryAll(`SELECT * FROM passages WHERE paper_id IN (${placeholders})`, ids);
      const questions = await queryAll(
        `SELECT q.*, t.name AS topic_name, t.short_name AS topic_short_name, t.unit_number
         FROM questions q
         LEFT JOIN topics t ON q.topic_id = t.id
         WHERE q.paper_id IN (${placeholders})
         ORDER BY q.paper_id, q.q_number`,
        ids
      );
      const topics = await queryAll(`SELECT * FROM topics ORDER BY paper_type, unit_number`);
      res.setHeader('Content-Disposition', `attachment; filename="ugc_net_offline_pack.json"`);
      return res.status(200).json({
        pack_version: 1,
        exported_at: new Date().toISOString(),
        papers,
        passages,
        questions,
        topics,
      });
    }

    const paperType = typeof req.query.paper_type === 'string' ? req.query.paper_type : null;
    const cycle = typeof req.query.cycle === 'string' ? req.query.cycle : null;
    const where: string[] = [];
    const args: string[] = [];
    if (paperType && (paperType === 'PAPER_1' || paperType === 'PAPER_2')) {
      where.push('p.paper_type = ?');
      args.push(paperType);
    }
    if (cycle) {
      where.push('p.cycle = ?');
      args.push(cycle);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const papers = await queryAll(
      `SELECT p.*,
              (SELECT COUNT(*) FROM questions q WHERE q.paper_id = p.id AND q.correct_option IS NOT NULL) AS keyed_count
       FROM papers p
       ${whereSql}
       ORDER BY p.paper_type ASC, COALESCE(p.exam_date, p.cycle) DESC, p.title ASC`,
      args
    );

    const topics = await queryAll(
      `SELECT t.*,
              (SELECT COUNT(*) FROM questions q WHERE q.topic_id = t.id) AS question_count
       FROM topics t
       ORDER BY t.paper_type, t.unit_number`
    );

    const summary = await queryOne(`
      SELECT
        COUNT(*) AS total_papers,
        SUM(total_questions) AS total_questions
      FROM papers
    `);

    return res.status(200).json({ papers, topics, summary });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to handle papers' });
  }
}
