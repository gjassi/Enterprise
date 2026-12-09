import { defineApp } from '../os/appDef';

const CustomsIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
    <path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.2-1-1.5-1-2.6 0-1 .8-1.7 1.9-1.7H17a3.5 3.5 0 0 0 3.5-3.5c0-4.2-3.8-7.5-8.5-7.5z" />
    <circle cx="7.8" cy="11" r="1.1" fill="currentColor" stroke="none" />
    <circle cx="10.5" cy="7.4" r="1.1" fill="currentColor" stroke="none" />
    <circle cx="15" cy="7.6" r="1.1" fill="currentColor" stroke="none" />
  </svg>
);

export const customsApp = defineApp({
  id: 'customs',
  title: 'Customs',
  label: 'Customs',
  Icon: CustomsIcon,
  defaultSize: { w: 820, h: 600 },
  minSize: { w: 480, h: 340 },
  store: {
    publisher: 'Cosmos Astro-Logic Corp.',
    summary: 'Themes and wallpapers for COS-9, paid in CosmoCoin. Needs a CosmoBank account to buy.',
    uninstallNote: 'Everything you bought stays yours and stays applied.',
    sizeKb: 4_100,
  },
  load: () => import('./CustomsApp').then((m) => m.CustomsApp),
});
