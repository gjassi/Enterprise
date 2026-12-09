import { defineApp } from '../os/appDef';

const TerminalIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square">
    <path d="M4 7l5 5-5 5" /><path d="M12 18h8" />
  </svg>
);

export const enterpriseApp = defineApp({
  id: 'enterprise',
  title: 'Enterprise Terminal',
  label: 'Enterprise\nTerminal',
  Icon: TerminalIcon,
  defaultSize: { w: 1240, h: 780 },
  minSize: { w: 560, h: 380 },
  load: () => import('./EnterpriseApp').then((m) => m.EnterpriseApp),
});
