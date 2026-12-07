import { NOTE_COLORS, type Note, type NoteColor } from '@enterprise/shared';
import { createStore } from '../os/store';

/**
 * Sticky notes for the signed-in user. Changes show at once and are sent to
 * the server in the background; typing is debounced per note.
 */
export interface NotesState { list: Note[]; loaded: boolean; error: string }
export const notes = createStore<NotesState>({ list: [], loaded: false, error: '' });

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error ?? `Request failed (${r.status})`);
  return data as T;
}
const fail = (e: Error) => notes.set((s) => ({ ...s, error: e.message }));

let loading: Promise<void> | null = null;
/** Load once per sign-in (later calls are no-ops). */
export function loadNotes(): Promise<void> {
  if (notes.get().loaded) return Promise.resolve();
  loading ??= call<{ notes: Note[] }>('GET', '/api/notes')
    .then((r) => notes.set({ list: r.notes, loaded: true, error: '' }), fail)
    .finally(() => { loading = null; });
  return loading;
}

export async function createNote(x: number, y: number): Promise<number | null> {
  const color = NOTE_COLORS[notes.get().list.length % NOTE_COLORS.length]!;
  try {
    const { note } = await call<{ note: Note }>('POST', '/api/notes', { x: Math.round(x), y: Math.round(y), color });
    notes.set((s) => ({ ...s, list: [...s.list, note], error: '' }));
    return note.id;
  } catch (e) {
    fail(e as Error);
    return null;
  }
}

const textTimers = new Map<number, ReturnType<typeof setTimeout>>();
const local = (id: number, patch: Partial<Note>) =>
  notes.set((s) => ({ ...s, list: s.list.map((n) => (n.id === id ? { ...n, ...patch } : n)) }));

export function setNoteText(id: number, text: string) {
  local(id, { text });
  clearTimeout(textTimers.get(id));
  textTimers.set(id, setTimeout(() => {
    textTimers.delete(id);
    call('PATCH', `/api/notes/${id}`, { text }).catch(fail);
  }, 600));
}

export function moveNote(id: number, x: number, y: number) {
  local(id, { x: Math.round(x), y: Math.round(y) });
  call('PATCH', `/api/notes/${id}`, { x: Math.round(x), y: Math.round(y) }).catch(fail);
}

export function cycleNoteColor(id: number) {
  const cur = notes.get().list.find((n) => n.id === id);
  if (!cur) return;
  const color: NoteColor = NOTE_COLORS[(NOTE_COLORS.indexOf(cur.color) + 1) % NOTE_COLORS.length]!;
  local(id, { color });
  call('PATCH', `/api/notes/${id}`, { color }).catch(fail);
}

export function deleteNote(id: number) {
  clearTimeout(textTimers.get(id));
  textTimers.delete(id);
  notes.set((s) => ({ ...s, list: s.list.filter((n) => n.id !== id) }));
  call('DELETE', `/api/notes/${id}`).catch(fail);
}

/** Send pending text now (before logout or reboot). */
export async function flushNotes() {
  const pending = [...textTimers.keys()];
  for (const id of pending) {
    clearTimeout(textTimers.get(id));
    textTimers.delete(id);
    const n = notes.get().list.find((x) => x.id === id);
    if (n) await call('PATCH', `/api/notes/${id}`, { text: n.text }).catch(() => {});
  }
}

export function resetNotes() {
  for (const t of textTimers.values()) clearTimeout(t);
  textTimers.clear();
  notes.set({ list: [], loaded: false, error: '' });
}
