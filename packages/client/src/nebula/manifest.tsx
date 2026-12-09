import { defineApp } from '../os/appDef';

const NebulaIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <rect x="3" y="5" width="18" height="12" rx="1.5" />
    <path d="M9 5v12M15 5v12" />
    <path d="M7 21h10" strokeLinecap="square" />
    <circle cx="6" cy="11" r="1" fill="currentColor" /><circle cx="12" cy="11" r="1" fill="currentColor" /><circle cx="18" cy="11" r="1" fill="currentColor" />
  </svg>
);

export const nebulaApp = defineApp({
  id: 'nebula',
  title: 'Lucky Nebula',
  label: 'Lucky\nNebula',
  Icon: NebulaIcon,
  defaultSize: { w: 560, h: 640 },
  minSize: { w: 420, h: 480 },
  store: {
    publisher: 'Starlight Gaming Ltd.',
    summary: 'A small casino played with CosmoCoin: a three-reel slot machine paying up to 100\u00d7 your bet, and blackjack against the dealer. Needs a CosmoBank account.',
    uninstallNote: 'Wins and losses already settled stay in your CosmoBank statement.',
    sizeKb: 6_900,
  },
  load: () => import('./NebulaApp').then((m) => m.NebulaApp),
});
