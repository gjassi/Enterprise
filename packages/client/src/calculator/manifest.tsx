import { defineApp } from '../os/appDef';

const CalculatorIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square">
    <rect x="5" y="2.5" width="14" height="19" />
    <path d="M8 6.5h8v3H8z" strokeWidth="1.6" />
    <path d="M8.5 13h1M12 13h1M15.5 13h0.01M8.5 17h1M12 17h1M15.5 17h0.01" strokeWidth="2.2" />
  </svg>
);

export const calculatorApp = defineApp({
  id: 'calculator',
  title: 'Calculator',
  label: 'Calculator',
  Icon: CalculatorIcon,
  defaultSize: { w: 620, h: 500 },
  minSize: { w: 300, h: 420 },
  store: {
    publisher: 'Paperweight Software',
    summary: 'A calculator with a paper tape. Type straight from the keyboard: brackets, powers, percent and the previous answer.',
    uninstallNote: 'The tape is kept on this browser and comes back if you reinstall.',
    sizeKb: 800,
  },
  load: () => import('./CalculatorApp').then((m) => m.CalculatorApp),
});
