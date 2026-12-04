import { GAME_DAY_MINUTES } from '@enterprise/shared';

/** Game minutes per real minute. */
export const TIME_SCALE = Math.max(0.01, Number(process.env.TIME_SCALE ?? 60));

/** Game minutes -> real milliseconds. */
export const gm = (minutes: number) => Math.max(1, Math.round((minutes * 60_000) / TIME_SCALE));
export const DAY_MS = gm(GAME_DAY_MINUTES);

/** Real milliseconds -> "1h 05m" of game time. */
export function fmtGameDuration(realMs: number): string {
  const mins = Math.max(0, Math.round((realMs * TIME_SCALE) / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}

export const fmtCr = (n: number) => `${n < 0 ? '-' : ''}CR ${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
