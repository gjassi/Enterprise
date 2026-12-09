import { defineApp } from '../os/appDef';

const HaltingIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square">
    <rect x="3.5" y="3.5" width="17" height="17" />
    <path d="M7.5 8.5h3M7.5 12h6M7.5 15.5h2" />
    <path d="M15.5 14.5l2.5 2.5M18 14.5l-2.5 2.5" strokeWidth="1.6" />
  </svg>
);

export const haltingApp = defineApp({
  id: 'halting',
  title: 'Halting Bureau',
  label: 'Halting\nBureau',
  Icon: HaltingIcon,
  defaultSize: { w: 1080, h: 740 },
  minSize: { w: 620, h: 460 },
  store: {
    publisher: 'Department of Decidable Affairs',
    summary: 'Bounties for reasoning about tiny programs: say what they file, how long they run, whether they stop at all, or write the shortest one that works. Comes with a TALLY-6 sandbox. Pays in CosmoCoin.',
    uninstallNote: 'Bounties already paid stay in your CosmoBank statement; drafts stay on this browser.',
    sizeKb: 2_900,
  },
  load: () => import('./HaltingApp').then((m) => m.HaltingApp),
});
