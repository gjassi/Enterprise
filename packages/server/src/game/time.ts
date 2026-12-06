import { sql } from 'drizzle-orm';
import { GAME_DAY_MINUTES } from '@enterprise/shared';
import type { Tx } from '../db/client.js';

/**
 * Game minutes per real minute. The live value is stored in the database
 * (dev_settings.time_scale) so the API and worker agree; TIME_SCALE in .env
 * only seeds it the first time. Call syncScale() after taking a company lock.
 */
export const MIN_SCALE = 0.1;
export const MAX_SCALE = 10_000;
export function clampScale(n: number) {
  return Number.isFinite(n) ? Math.min(MAX_SCALE, Math.max(MIN_SCALE, n)) : 30;
}

let scale = clampScale(Number(process.env.TIME_SCALE ?? 30));

export const getScale = () => scale;
export const setScaleLocal = (n: number) => { scale = clampScale(n); };

export async function syncScale(tx: Tx): Promise<number> {
  // Plain read; insert the seed only the first time (no row lock on the hot path).
  let r = await tx.execute<{ value: string }>(sql`select value from dev_settings where key = 'time_scale'`);
  if (!r.rows.length) {
    await tx.execute(sql`insert into dev_settings (key, value) values ('time_scale', ${String(scale)}) on conflict (key) do nothing`);
    r = await tx.execute<{ value: string }>(sql`select value from dev_settings where key = 'time_scale'`);
  }
  scale = clampScale(Number(r.rows[0]!.value));
  return scale;
}

/** Game minutes -> real milliseconds at the current scale. */
export const gm = (minutes: number) => Math.max(1, Math.round((minutes * 60_000) / scale));
export const dayMs = () => gm(GAME_DAY_MINUTES);

/** Real milliseconds -> "1h 05m" of game time. */
export function fmtGameDuration(realMs: number): string {
  const mins = Math.max(0, Math.round((realMs * scale) / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}

export const fmtCr = (n: number) => `${n < 0 ? '-' : ''}CR ${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
