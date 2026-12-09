import { defineApp } from '../os/appDef';

const BankIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square">
    <path d="M3 9.5L12 4l9 5.5" />
    <path d="M5 10.5v7M9.7 10.5v7M14.3 10.5v7M19 10.5v7" />
    <path d="M3 20.5h18" />
  </svg>
);

export const walletApp = defineApp({
  id: 'wallet',
  title: 'CosmoBank',
  label: 'CosmoBank',
  Icon: BankIcon,
  defaultSize: { w: 760, h: 560 },
  minSize: { w: 460, h: 320 },
  store: {
    publisher: 'Cosmos Astro-Logic Corp.',
    summary: 'Your personal CosmoCoin account: balance, account details and a full statement. Separate from any company you run.',
    uninstallNote: 'Your account and balance are kept; reinstall to see them again.',
    sizeKb: 5_800,
  },
  load: () => import('./WalletApp').then((m) => m.WalletApp),
});
