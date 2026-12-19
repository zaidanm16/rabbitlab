import {readFileSync} from 'node:fs';
import pg from 'pg';
import type {PoolClient} from 'pg';

export function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Konfigurasi wajib: ${name}`);
  return value;
}
export const readJSON = (file: string) => JSON.parse(readFileSync(new URL('../../../contracts/' + file, import.meta.url), 'utf8'));
export const port = Number(process.env.PORT || 8080);
export function database() {
  const db = new pg.Pool({
    connectionString: required('DATABASE_URL'), max: 5, connectionTimeoutMillis: 3000,
    statement_timeout: 5000, lock_timeout: 2000, idle_in_transaction_session_timeout: 8000
  });
  db.on('error', () => console.error(JSON.stringify({level:'error', message:'idle database connection lost'})));
  return db;
}
export async function transaction<T>(db: pg.Pool, run: (db: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  let discard = false;
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { discard = true; }
    throw error;
  } finally {
    client.release(discard);
  }
}
