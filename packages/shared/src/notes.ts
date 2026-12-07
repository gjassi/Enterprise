/** Sticky notes: small text notes placed on the COS-9 desktop, stored per user. */

export const NOTE_COLORS = ['yellow', 'pink', 'blue', 'green'] as const;
export type NoteColor = (typeof NOTE_COLORS)[number];

export const NOTE_MAX_TEXT = 2000;
export const NOTE_MAX_COUNT = 40;

export interface Note {
  id: number;
  text: string;
  /** Top-left on the desk, in CSS px. */
  x: number;
  y: number;
  color: NoteColor;
  updatedAt: number;
}

/** A partial update; anything invalid is dropped. */
export function sanitizeNotePatch(v: unknown): Partial<Pick<Note, 'text' | 'x' | 'y' | 'color'>> {
  if (typeof v !== 'object' || v === null) return {};
  const o = v as Record<string, unknown>;
  const out: Partial<Pick<Note, 'text' | 'x' | 'y' | 'color'>> = {};
  if (typeof o.text === 'string') out.text = o.text.slice(0, NOTE_MAX_TEXT);
  const pos = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(Math.min(20000, Math.max(0, n))) : undefined);
  const x = pos(o.x), y = pos(o.y);
  if (x !== undefined) out.x = x;
  if (y !== undefined) out.y = y;
  if ((NOTE_COLORS as readonly unknown[]).includes(o.color)) out.color = o.color as NoteColor;
  return out;
}
