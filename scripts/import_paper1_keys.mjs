import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';

// Usage: node scripts/import_paper1_keys.mjs <keys.json>
// keys.json format: { "<paper_id>": { "1": 3, "2": 1, ... }, ... }
const filePath = process.argv[2];
if (!filePath || !fs.existsSync(filePath)) {
  console.error('Usage: node scripts/import_paper1_keys.mjs <path-to-keys.json>');
  process.exit(1);
}

const payload = JSON.parse(fs.readFileSync(filePath, 'utf8'));
const db = new DatabaseSync(path.resolve(process.cwd(), 'db', 'ugc_net.db'));
const updQ = db.prepare(
  `UPDATE questions SET correct_option = ?, answer_source = 'IMPORTED_KEY' WHERE paper_id = ? AND q_number = ?`
);
const updP = db.prepare(`UPDATE papers SET has_answer_key = 1 WHERE id = ?`);

let updated = 0;
db.exec('BEGIN');
try {
  for (const [paperId, keyMap] of Object.entries(payload)) {
    for (const [qNum, opt] of Object.entries(keyMap)) {
      const n = Number(opt);
      if ([1, 2, 3, 4].includes(n)) {
        const info = updQ.run(n, paperId, Number(qNum));
        updated += Number(info.changes ?? 0);
      }
    }
    updP.run(paperId);
  }
  db.exec('COMMIT');
} catch (err) {
  db.exec('ROLLBACK');
  throw err;
}
console.log(`Imported ${updated} Paper 1 answer keys into db/ugc_net.db.`);
