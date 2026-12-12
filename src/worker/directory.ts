import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';

const windows = {
  create: { limit: 10, duration: 3_600_000 },
  join: { limit: 10, duration: 60_000 },
  socket: { limit: 120, duration: 60_000 },
  agent: { limit: 20, duration: 1_000 },
} as const;

export class Directory extends DurableObject<Env> {
  private sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec('CREATE TABLE IF NOT EXISTS limits (kind TEXT PRIMARY KEY, times TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
  }

  consume(kind: keyof typeof windows) {
    const { duration, limit } = windows[kind];
    const now = Date.now();
    const row = this.sql.exec<{ times: string }>('SELECT times FROM limits WHERE kind = ?', kind).toArray()[0];
    const times = ((row ? JSON.parse(row.times) : []) as number[]).filter((time) => time > now - duration);
    if (times.length >= limit) return false;
    times.push(now);
    this.sql.exec('INSERT OR REPLACE INTO limits VALUES (?, ?)', kind, JSON.stringify(times));
    return true;
  }

  reserve(code: string, expires: number, limit: number | null) {
    this.sql.exec('DELETE FROM rooms WHERE expires <= ?', Date.now());
    const count = this.sql.exec<{ count: number }>('SELECT count(*) AS count FROM rooms').one().count;
    if (limit !== null && count >= limit) return false;
    this.sql.exec('INSERT OR REPLACE INTO rooms VALUES (?, ?)', code, expires);
    return true;
  }

  remove(code: string) {
    this.sql.exec('DELETE FROM rooms WHERE code = ?', code);
  }

  list() {
    return this.sql.exec<{ code: string }>('SELECT code FROM rooms WHERE expires > ?', Date.now()).toArray();
  }
}
