import { defineApp } from '../appDef';

const SettingsIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="12" cy="12" r="3.2" />
    <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" strokeLinecap="square" />
  </svg>
);

export const settingsApp = defineApp({
  id: 'settings',
  title: 'Settings',
  label: 'Settings',
  Icon: SettingsIcon,
  defaultSize: { w: 720, h: 540 },
  minSize: { w: 460, h: 320 },
  load: () => import('./Settings').then((m) => m.Settings),
});
