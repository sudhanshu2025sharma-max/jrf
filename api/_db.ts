import path from 'path';
import type { Client, InValue } from '@libsql/client';
import { loadLocalEnv } from './_env.js';

loadLocalEnv();

type Row = Record<string, unknown>;
type LocalInput = null | number | bigint | string | NodeJS.ArrayBufferView;

function toLocalParams(params: InValue[]): LocalInput[] {
  return params.map((v) => {
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (v === undefined) return null;
    return v as LocalInput;
  });
}

let tursoClient: Client | null = null;
let localDb: import('node:sqlite').DatabaseSync | null = null;

async function getTurso(): Promise<Client | null> {
  const url = process.env.TURSO_DATABASE_URL;
  if (!url) return null;
  if (!tursoClient) {
    const { createClient } = await import('@libsql/client');
    tursoClient = createClient({
      url,
      authToken: process.env.TURSO_AUTH_TOKEN || undefined,
    });
  }
  return tursoClient;
}

async function getLocalDb() {
  if (!localDb) {
    const { DatabaseSync } = await import('node:sqlite');
    const dbPath = process.env.LOCAL_SQLITE_PATH || path.resolve(process.cwd(), 'db', 'ugc_net.db');
    localDb = new DatabaseSync(dbPath);
    localDb.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  }
  return localDb;
}

export async function dbMode(): Promise<'turso' | 'local'> {
  return process.env.TURSO_DATABASE_URL ? 'turso' : 'local';
}

export async function queryAll<T = Row>(sql: string, params: InValue[] = []): Promise<T[]> {
  const client = await getTurso();
  if (client) {
    const res = await client.execute({ sql, args: params });
    return res.rows as unknown as T[];
  }
  const db = await getLocalDb();
  return db.prepare(sql).all(...toLocalParams(params)) as T[];
}

export async function queryOne<T = Row>(sql: string, params: InValue[] = []): Promise<T | null> {
  const rows = await queryAll<T>(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

export async function executeSql(sql: string, params: InValue[] = []): Promise<{ changes: number }> {
  const client = await getTurso();
  if (client) {
    const res = await client.execute({ sql, args: params });
    return { changes: Number(res.rowsAffected ?? 0) };
  }
  const db = await getLocalDb();
  const info = db.prepare(sql).run(...toLocalParams(params));
  return { changes: Number(info.changes ?? 0) };
}

export async function batchExecute(statements: Array<{ sql: string; args?: InValue[] }>): Promise<void> {
  const client = await getTurso();
  if (client) {
    await client.batch(
      statements.map((s) => ({ sql: s.sql, args: s.args ?? [] })),
      'write'
    );
    return;
  }
  const db = await getLocalDb();
  db.exec('BEGIN');
  try {
    for (const s of statements) {
      db.prepare(s.sql).run(...toLocalParams(s.args ?? []));
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
