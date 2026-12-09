import { defineApp } from '../os/appDef';

const CalendarIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square">
    <rect x="3.5" y="5" width="17" height="15" />
    <path d="M3.5 9.5h17M8 3v4M16 3v4" />
    <path d="M8 13h2M12 13h2M16 13h1M8 16.5h2M12 16.5h2" />
  </svg>
);

export const calendarApp = defineApp({
  id: 'calendar',
  title: 'Calendar',
  label: 'Calendar',
  Icon: CalendarIcon,
  defaultSize: { w: 1100, h: 700 },
  minSize: { w: 640, h: 420 },
  load: () => import('./CalendarApp').then((m) => m.CalendarApp),
});
