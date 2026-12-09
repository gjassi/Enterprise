import { defineApp } from '../os/appDef';

const AutomatonIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
    <rect x="3" y="3" width="18" height="18" />
    <rect x="10" y="5.5" width="3.5" height="3.5" fill="currentColor" />
    <rect x="13.5" y="9" width="3.5" height="3.5" fill="currentColor" />
    <rect x="6.5" y="12.5" width="3.5" height="3.5" fill="currentColor" />
    <rect x="10" y="12.5" width="3.5" height="3.5" fill="currentColor" />
    <rect x="13.5" y="12.5" width="3.5" height="3.5" fill="currentColor" />
  </svg>
);

/** Dev tool, behind the devTools flag (DEV_TOOLS=true). */
export const automatonApp = defineApp({
  id: 'automaton',
  title: 'Automaton Sandbox',
  label: 'Automaton\nSandbox',
  Icon: AutomatonIcon,
  defaultSize: { w: 1240, h: 780 },
  minSize: { w: 720, h: 480 },
  load: () => import('./AutomatonApp').then((m) => m.AutomatonApp),
});
