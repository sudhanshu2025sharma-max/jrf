import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { createClient } from '@libsql/client';

// Auto-load .env if present
const envPath = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

const url = process.env.TURSO_DATABASE_URL;
const authToken = process.env.TURSO_AUTH_TOKEN;

if (!url || !authToken) {
  console.error('Error: Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN environment variables first.');
  process.exit(1);
}

const dbPath = path.resolve(process.cwd(), 'db', 'ugc_net.db');
const schemaPath = path.resolve(process.cwd(), 'scripts', 'schema.sql');
const local = new DatabaseSync(dbPath, { readOnly: true });
const turso = createClient({ url, authToken });

async function main() {
  console.log('Applying schema to Turso...');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  const stmts = schemaSql
    .split(/;\s*\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.toUpperCase().startsWith('PRAGMA'));

  for (const s of stmts) {
    await turso.execute(s);
  }
  console.log(`Applied ${stmts.length} schema/seed statements.`);

  const pushTable = async (table, cols, batchSize = 200) => {
    const rows = local.prepare(`SELECT ${cols.join(', ')} FROM ${table}`).all();
    console.log(`Pushing ${rows.length} rows to ${table}...`);
    const placeholders = cols.map(() => '?').join(', ');
    const sql = `INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`;
    for (let i = 0; i < rows.length; i += batchSize) {
      const slice = rows.slice(i, i + batchSize);
      await turso.batch(
        slice.map((r) => ({ sql, args: cols.map((c) => r[c] ?? null) })),
        'write'
      );
      if ((i + slice.length) % 1000 === 0 || i + slice.length === rows.length) {
        console.log(`  ${table}: ${i + slice.length}/${rows.length}`);
      }
    }
  };

  await pushTable('topics', [
    'id', 'paper_type', 'unit_number', 'name', 'short_name', 'subtopics_json', 'weightage_marks',
  ]);

  await pushTable('papers', [
    'id', 'paper_type', 'subject', 'title', 'cycle', 'exam_date', 'shift',
    'source_file', 'total_questions', 'has_answer_key', 'created_at',
  ]);

  await pushTable('passages', [
    'id', 'paper_id', 'passage_type', 'title', 'content_text', 'table_json', 'image_url',
  ]);

  await pushTable('questions', [
    'id', 'paper_id', 'paper_type', 'q_number', 'question_pattern', 'topic_id', 'subtopic',
    'passage_id', 'question_stem', 'structured_json', 'option_1', 'option_2', 'option_3',
    'option_4', 'correct_option', 'answer_source', 'explanation', 'reference_url',
    'image_url', 'difficulty', 'source_page',
  ], 150);

  console.log('Turso sync complete!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
