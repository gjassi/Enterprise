import { defineApp } from '../os/appDef';

const StoreIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square">
    <path d="M4 8h16l-1.2 12.5H5.2z" />
    <path d="M8.5 8V6.5a3.5 3.5 0 0 1 7 0V8" />
    <path d="M12 11.5v5M9.6 14.2L12 16.6l2.4-2.4" />
  </svg>
);

export const storeApp = defineApp({
  id: 'store',
  title: 'CosmoStore',
  label: 'CosmoStore',
  Icon: StoreIcon,
  defaultSize: { w: 720, h: 520 },
  minSize: { w: 480, h: 320 },
  load: () => import('./StoreApp').then((m) => m.StoreApp),
});
