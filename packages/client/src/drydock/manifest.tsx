import { defineApp } from '../os/appDef';

const DrydockIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
    <path d="M3 9h12l5 3-5 3H3z" />
    <path d="M7 9v6M11 9v6" strokeWidth="1.4" />
    <path d="M2 19.5h20M5 19.5v-2M19 19.5v-2" strokeLinecap="square" />
  </svg>
);

export const drydockApp = defineApp({
  id: 'drydock',
  title: 'Drydock',
  label: 'Drydock',
  Icon: DrydockIcon,
  defaultSize: { w: 1060, h: 720 },
  minSize: { w: 620, h: 420 },
  load: () => import('./DrydockApp').then((m) => m.DrydockApp),
});
