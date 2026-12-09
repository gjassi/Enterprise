import { defineApp } from '../os/appDef';

const NotesIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
    <path d="M4 4h16v11l-5 5H4z" />
    <path d="M15 20v-5h5" />
    <path d="M8 9h8M8 12.5h5" strokeLinecap="square" />
  </svg>
);

export const notesApp = defineApp({
  id: 'notes',
  title: 'Sticky Notes',
  label: 'Sticky\nNotes',
  Icon: NotesIcon,
  defaultSize: { w: 460, h: 420 },
  minSize: { w: 320, h: 260 },
  store: {
    publisher: 'Paperweight Software',
    summary: 'Sticky notes for your desktop. Drag them anywhere; they stay where you leave them.',
    uninstallNote: 'Your notes are kept and come back if you reinstall.',
    sizeKb: 1_200,
  },
  load: () => import('./NotesApp').then((m) => m.NotesApp),
});
