import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';

const dbPath = path.resolve(process.cwd(), 'db', 'ugc_net.db');
const schemaPath = path.resolve(process.cwd(), 'scripts', 'schema.sql');
const outPath = path.resolve(process.cwd(), 'db', 'ugc_net.sql');

const db = new DatabaseSync(dbPath, { readOnly: true });

function sqlEscape(val) {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number' || typeof val === 'bigint') return String(val);
  return "'" + String(val).replace(/'/g, "''") + "'";
}

const out = fs.createWriteStream(outPath, { encoding: 'utf8' });
const schema = fs
  .readFileSync(schemaPath, 'utf8')
  .split(/\r?\n/)
  .filter((l) => !l.trim().toUpperCase().startsWith('PRAGMA'))
  .join('\n');

out.write('-- NETForge 200+ SQLite/Turso Export\n');
out.write(schema + '\n\n');

const tables = [
  { name: 'papers', cols: ['id', 'paper_type', 'subject', 'title', 'cycle', 'exam_date', 'shift', 'source_file', 'total_questions', 'has_answer_key', 'created_at'] },
  { name: 'passages', cols: ['id', 'paper_id', 'passage_type', 'title', 'content_text', 'table_json', 'image_url'] },
  { name: 'questions', cols: ['id', 'paper_id', 'paper_type', 'q_number', 'question_pattern', 'topic_id', 'subtopic', 'passage_id', 'question_stem', 'structured_json', 'option_1', 'option_2', 'option_3', 'option_4', 'correct_option', 'answer_source', 'explanation', 'reference_url', 'image_url', 'difficulty', 'source_page'] },
];

for (const t of tables) {
  const rows = db.prepare(`SELECT ${t.cols.join(', ')} FROM ${t.name}`).all();
  console.log(`Exporting ${rows.length} rows from ${t.name}...`);
  for (const r of rows) {
    const vals = t.cols.map((c) => sqlEscape(r[c])).join(', ');
    out.write(`INSERT OR REPLACE INTO ${t.name} (${t.cols.join(', ')}) VALUES (${vals});\n`);
  }
}

out.end(() => {
  const mb = (fs.statSync(outPath).size / (1024 * 1024)).toFixed(2);
  console.log(`Exported SQL dump -> ${outPath} (${mb} MB)`);
});
