import { defineApp } from '../os/appDef';

const CometIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <circle cx="16.5" cy="7.5" r="3" fill="currentColor" />
    <path d="M14 10L4.5 19.5M12.2 7.6L6 13.8M16.4 11.8L10.2 18" />
  </svg>
);

export const cometApp = defineApp({
  id: 'comet',
  title: 'Comet',
  label: 'Comet',
  Icon: CometIcon,
  defaultSize: { w: 760, h: 540 },
  minSize: { w: 420, h: 320 },
  store: {
    publisher: 'Halfbit Arcade',
    summary: 'Steer a comet through the dark, sweep up stardust and grow your tail. Don’t cross it.',
    sizeKb: 2_300,
  },
  load: () => import('./CometApp').then((m) => m.CometApp),
});
