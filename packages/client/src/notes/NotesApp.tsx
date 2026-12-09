import { useEffect } from 'react';
import { NOTE_MAX_COUNT } from '@enterprise/shared';
import type { AppProps } from '../os/appDef';
import { useStore } from '../os/store';
import { nextNoteSpot } from './NotesLayer';
import { createNote, deleteNote, loadNotes, notes } from './store';
import './notes.css';

/** Sticky Notes: notes live on the desktop; this window adds them and lists them. */
export function NotesApp(_: AppProps) {
  const { list, error } = useStore(notes, (s) => s);
  useEffect(() => { loadNotes(); }, []);
  const add = () => { const p = nextNoteSpot(); createNote(p.x, p.y); };
  return (
    <div className="notes-app">
      <div className="notes-top">
        <button className="cos-btn" onClick={add} disabled={list.length >= NOTE_MAX_COUNT}>New note</button>
        <span className="notes-dim">{list.length} of {NOTE_MAX_COUNT}</span>
      </div>
      <p className="notes-dim notes-help">Notes sit on your desktop under your windows. Drag them by the top strip; right-click the desktop to put one where you click.</p>
      {error && <p className="notes-error">{error}</p>}
      <ul className="notes-list">
        {list.map((n) => (
          <li key={n.id}>
            <span className={`notes-chip note-${n.color}`} />
            <span className="notes-first">{n.text.split('\n').find((l) => l.trim()) ?? <em>Empty</em>}</span>
            <button className="cos-btn" onClick={() => deleteNote(n.id)}>Delete</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
