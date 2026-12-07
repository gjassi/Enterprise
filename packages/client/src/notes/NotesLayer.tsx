import { memo, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { Note } from '@enterprise/shared';
import { deskSize, useStore } from '../os/store';
import { cycleNoteColor, deleteNote, loadNotes, moveNote, notes, setNoteText } from './store';
import './notes.css';

/** Note width in rem; matches .note in notes.css. */
const W_REM = 13;

/** Sticky notes drawn on the desk, under every window. Shown while the app is installed. */
export function NotesLayer() {
  const list = useStore(notes, (s) => s.list);
  useEffect(() => { loadNotes(); }, []);
  return <>{list.map((n) => <StickyNote key={n.id} note={n} />)}</>;
}

/** Keep a note's title bar on the desk, whatever the window size. */
function clamp(x: number, y: number) {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 13;
  const d = deskSize();
  return {
    x: Math.max(0, Math.min(x, d.w - W_REM * rem)),
    y: Math.max(0, Math.min(y, d.h - 2 * rem)),
  };
}

const StickyNote = memo(function StickyNote({ note }: { note: Note }) {
  const ref = useRef<HTMLDivElement>(null);
  const [confirming, setConfirming] = useState(false);
  const pos = clamp(note.x, note.y);

  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 3000);
    return () => clearTimeout(t);
  }, [confirming]);

  function onDown(e: RPointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const el = ref.current!;
    const sx = e.clientX, sy = e.clientY;
    let dx = 0, dy = 0, raf = 0;
    el.classList.add('dragging');
    const paintAt = (x: number, y: number) => { el.style.transform = `translate3d(${x}px, ${y}px, 0)`; };
    const paint = () => { raf = 0; el.style.transform = `translate3d(${pos.x + dx}px, ${pos.y + dy}px, 0)`; };
    const move = (ev: PointerEvent) => { dx = ev.clientX - sx; dy = ev.clientY - sy; if (!raf) raf = requestAnimationFrame(paint); };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      if (raf) cancelAnimationFrame(raf);
      el.classList.remove('dragging');
      if (Math.hypot(dx, dy) < 3) { paintAt(pos.x, pos.y); return; }
      const p = clamp(pos.x + dx, pos.y + dy);
      paintAt(p.x, p.y);
      moveNote(note.id, p.x, p.y);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  }

  function onDelete() {
    if (!note.text.trim() || confirming) return deleteNote(note.id);
    setConfirming(true);
  }

  return (
    <div ref={ref} className={`note note-${note.color}`} style={{ transform: `translate3d(${pos.x}px, ${pos.y}px, 0)` }}
      onContextMenu={(e) => e.stopPropagation()}>
      <div className="note-head" onPointerDown={onDown}>
        <button className="note-dot" title="Change colour" aria-label="Change colour" onClick={() => cycleNoteColor(note.id)} />
        <span className="note-grip" />
        <button className={`note-del ${confirming ? 'confirm' : ''}`} onClick={onDelete} aria-label={confirming ? 'Confirm delete' : 'Delete note'}>
          {confirming ? 'Delete?' : '×'}
        </button>
      </div>
      <textarea value={note.text} onChange={(e) => setNoteText(note.id, e.target.value)} placeholder="Write something…"
        maxLength={2000} spellCheck={false} aria-label="Note text" />
    </div>
  );
});

/** Where a new note goes when it isn't placed by a click: cascading from the top right. */
export function nextNoteSpot(): { x: number; y: number } {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 13;
  const k = notes.get().list.length % 8;
  return clamp(deskSize().w - (W_REM + 1.5) * rem - k * 1.6 * rem, 1.5 * rem + k * 1.6 * rem);
}
