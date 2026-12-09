import { defineApp } from '../os/appDef';

const NavigatorIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="12" cy="12" r="8.5" />
    <ellipse cx="12" cy="12" rx="3.6" ry="8.5" />
    <path d="M3.5 12h17" />
    <path d="M2 8.5c6-3 14-3 20 0" strokeWidth="1.4" opacity="0.7" />
  </svg>
);

export const browserApp = defineApp({
  id: 'browser',
  title: 'COSMOS Navigator',
  label: 'COSMOS\nNavigator',
  Icon: NavigatorIcon,
  defaultSize: { w: 1180, h: 760 },
  minSize: { w: 480, h: 320 },
  load: () => import('./BrowserApp').then((m) => m.BrowserApp),
});
