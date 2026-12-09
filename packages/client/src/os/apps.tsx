import type { ComponentType } from 'react';
import type { AppId } from '@enterprise/shared';
import { registerSizing } from './store';
import { EnterpriseApp } from '../enterprise/EnterpriseApp';
import { Settings } from './settings/Settings';
import { BrowserApp } from '../browser/BrowserApp';
import { WalletApp } from '../wallet/WalletApp';
import { StoreApp } from '../cosmostore/StoreApp';
import { CometApp } from '../comet/CometApp';
import { NotesApp } from '../notes/NotesApp';
import { CustomsApp } from '../customs/CustomsApp';
import { NebulaApp } from '../nebula/NebulaApp';
import { StaticApp } from '../static/StaticApp';
import { DrydockApp } from '../drydock/DrydockApp';
import { CalendarApp } from '../calendar/CalendarApp';
import { HaltingApp } from '../halting/HaltingApp';
import { CalculatorApp } from '../calculator/CalculatorApp';

/** What every app receives from its window. */
export interface AppProps {
  /** Window is open, not minimized, not covered, and the tab is visible: poll and animate only when true. */
  active: boolean;
  focused: boolean;
  close: () => void;
}

export interface AppDef {
  id: AppId;
  title: string;
  label: string;
  Icon: ComponentType;
  component: ComponentType<AppProps>;
  defaultSize: { w: number; h: number };
  minSize: { w: number; h: number };
}

const TerminalIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square">
    <path d="M4 7l5 5-5 5" /><path d="M12 18h8" />
  </svg>
);
const SettingsIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="12" cy="12" r="3.2" />
    <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" strokeLinecap="square" />
  </svg>
);

const NavigatorIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="12" cy="12" r="8.5" />
    <ellipse cx="12" cy="12" rx="3.6" ry="8.5" />
    <path d="M3.5 12h17" />
    <path d="M2 8.5c6-3 14-3 20 0" strokeWidth="1.4" opacity="0.7" />
  </svg>
);

const BankIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square">
    <path d="M3 9.5L12 4l9 5.5" />
    <path d="M5 10.5v7M9.7 10.5v7M14.3 10.5v7M19 10.5v7" />
    <path d="M3 20.5h18" />
  </svg>
);

const StoreIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square">
    <path d="M4 8h16l-1.2 12.5H5.2z" />
    <path d="M8.5 8V6.5a3.5 3.5 0 0 1 7 0V8" />
    <path d="M12 11.5v5M9.6 14.2L12 16.6l2.4-2.4" />
  </svg>
);
const CometIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <circle cx="16.5" cy="7.5" r="3" fill="currentColor" />
    <path d="M14 10L4.5 19.5M12.2 7.6L6 13.8M16.4 11.8L10.2 18" />
  </svg>
);

const DrydockIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
    <path d="M3 9h12l5 3-5 3H3z" />
    <path d="M7 9v6M11 9v6" strokeWidth="1.4" />
    <path d="M2 19.5h20M5 19.5v-2M19 19.5v-2" strokeLinecap="square" />
  </svg>
);

const NotesIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
    <path d="M4 4h16v11l-5 5H4z" />
    <path d="M15 20v-5h5" />
    <path d="M8 9h8M8 12.5h5" strokeLinecap="square" />
  </svg>
);
const CustomsIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
    <path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.2-1-1.5-1-2.6 0-1 .8-1.7 1.9-1.7H17a3.5 3.5 0 0 0 3.5-3.5c0-4.2-3.8-7.5-8.5-7.5z" />
    <circle cx="7.8" cy="11" r="1.1" fill="currentColor" stroke="none" />
    <circle cx="10.5" cy="7.4" r="1.1" fill="currentColor" stroke="none" />
    <circle cx="15" cy="7.6" r="1.1" fill="currentColor" stroke="none" />
  </svg>
);
const CalendarIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square">
    <rect x="3.5" y="5" width="17" height="15" />
    <path d="M3.5 9.5h17M8 3v4M16 3v4" />
    <path d="M8 13h2M12 13h2M16 13h1M8 16.5h2M12 16.5h2" />
  </svg>
);
const NebulaIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <rect x="3" y="5" width="18" height="12" rx="1.5" />
    <path d="M9 5v12M15 5v12" />
    <path d="M7 21h10" strokeLinecap="square" />
    <circle cx="6" cy="11" r="1" fill="currentColor" /><circle cx="12" cy="11" r="1" fill="currentColor" /><circle cx="18" cy="11" r="1" fill="currentColor" />
  </svg>
);
const StaticIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <rect x="3.5" y="5" width="17" height="12.5" />
    <path d="M9 21h6M12 17.5V21" />
    <path d="M6.5 8.5h2M11 8.5h1.5M15 8.5h2.5M6.5 11.5h3.5M12.5 11.5h1M16 11.5h1.5M6.5 14.5h1.5M10.5 14.5h3M15.5 14.5h2" strokeWidth="1.6" />
  </svg>
);

const HaltingIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square">
    <rect x="3.5" y="3.5" width="17" height="17" />
    <path d="M7.5 8.5h3M7.5 12h6M7.5 15.5h2" />
    <path d="M15.5 14.5l2.5 2.5M18 14.5l-2.5 2.5" strokeWidth="1.6" />
  </svg>
);

const CalculatorIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square">
    <rect x="5" y="2.5" width="14" height="19" />
    <path d="M8 6.5h8v3H8z" strokeWidth="1.6" />
    <path d="M8.5 13h1M12 13h1M15.5 13h0.01M8.5 17h1M12 17h1M15.5 17h0.01" strokeWidth="2.2" />
  </svg>
);

export const APPS: Record<AppId, AppDef> = {
  enterprise: {
    id: 'enterprise',
    title: 'Enterprise Terminal',
    label: 'Enterprise\nTerminal',
    Icon: TerminalIcon,
    component: EnterpriseApp,
    defaultSize: { w: 1240, h: 780 },
    minSize: { w: 560, h: 380 },
  },
  settings: {
    id: 'settings',
    title: 'Settings',
    label: 'Settings',
    Icon: SettingsIcon,
    component: Settings,
    defaultSize: { w: 720, h: 540 },
    minSize: { w: 460, h: 320 },
  },
  drydock: {
    id: 'drydock',
    title: 'Drydock',
    label: 'Drydock',
    Icon: DrydockIcon,
    component: DrydockApp,
    defaultSize: { w: 1060, h: 720 },
    minSize: { w: 620, h: 420 },
  },
  browser: {
    id: 'browser',
    title: 'COSMOS Navigator',
    label: 'COSMOS\nNavigator',
    Icon: NavigatorIcon,
    component: BrowserApp,
    defaultSize: { w: 1180, h: 760 },
    minSize: { w: 480, h: 320 },
  },
  store: {
    id: 'store',
    title: 'CosmoStore',
    label: 'CosmoStore',
    Icon: StoreIcon,
    component: StoreApp,
    defaultSize: { w: 720, h: 520 },
    minSize: { w: 480, h: 320 },
  },
  comet: {
    id: 'comet',
    title: 'Comet',
    label: 'Comet',
    Icon: CometIcon,
    component: CometApp,
    defaultSize: { w: 760, h: 540 },
    minSize: { w: 420, h: 320 },
  },
  notes: {
    id: 'notes',
    title: 'Sticky Notes',
    label: 'Sticky\nNotes',
    Icon: NotesIcon,
    component: NotesApp,
    defaultSize: { w: 460, h: 420 },
    minSize: { w: 320, h: 260 },
  },
  customs: {
    id: 'customs',
    title: 'Customs',
    label: 'Customs',
    Icon: CustomsIcon,
    component: CustomsApp,
    defaultSize: { w: 820, h: 600 },
    minSize: { w: 480, h: 340 },
  },
  static: {
    id: 'static',
    title: 'Static',
    label: 'Static',
    Icon: StaticIcon,
    component: StaticApp,
    defaultSize: { w: 640, h: 560 },
    minSize: { w: 360, h: 320 },
  },
  nebula: {
    id: 'nebula',
    title: 'Lucky Nebula',
    label: 'Lucky\nNebula',
    Icon: NebulaIcon,
    component: NebulaApp,
    defaultSize: { w: 560, h: 640 },
    minSize: { w: 420, h: 480 },
  },
  calendar: {
    id: 'calendar',
    title: 'Calendar',
    label: 'Calendar',
    Icon: CalendarIcon,
    component: CalendarApp,
    defaultSize: { w: 1100, h: 700 },
    minSize: { w: 640, h: 420 },
  },
  halting: {
    id: 'halting',
    title: 'Halting Bureau',
    label: 'Halting\nBureau',
    Icon: HaltingIcon,
    component: HaltingApp,
    defaultSize: { w: 1080, h: 740 },
    minSize: { w: 620, h: 460 },
  },
  calculator: {
    id: 'calculator',
    title: 'Calculator',
    label: 'Calculator',
    Icon: CalculatorIcon,
    component: CalculatorApp,
    defaultSize: { w: 620, h: 500 },
    minSize: { w: 300, h: 420 },
  },
  wallet: {
    id: 'wallet',
    title: 'CosmoBank',
    label: 'CosmoBank',
    Icon: BankIcon,
    component: WalletApp,
    defaultSize: { w: 760, h: 560 },
    minSize: { w: 460, h: 320 },
  },
};

for (const app of Object.values(APPS)) registerSizing(app.id, app);
