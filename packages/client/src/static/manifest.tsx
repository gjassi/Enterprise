import { defineApp } from '../os/appDef';

const StaticIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <rect x="3.5" y="5" width="17" height="12.5" />
    <path d="M9 21h6M12 17.5V21" />
    <path d="M6.5 8.5h2M11 8.5h1.5M15 8.5h2.5M6.5 11.5h3.5M12.5 11.5h1M16 11.5h1.5M6.5 14.5h1.5M10.5 14.5h3M15.5 14.5h2" strokeWidth="1.6" />
  </svg>
);

export const staticApp = defineApp({
  id: 'static',
  title: 'Static',
  label: 'Static',
  Icon: StaticIcon,
  defaultSize: { w: 640, h: 560 },
  minSize: { w: 360, h: 320 },
  store: {
    publisher: 'Halfbit Arcade',
    summary: 'Clear a screen of static without touching a dead pixel. Numbers tell you how many are next door.',
    sizeKb: 1_700,
  },
  load: () => import('./StaticApp').then((m) => m.StaticApp),
});
