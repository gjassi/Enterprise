import type { ComponentType } from 'react';
import type { AppId } from '@enterprise/shared';
import { registerSizing } from './store';
import { EnterpriseApp } from '../enterprise/EnterpriseApp';
import { Settings } from './Settings';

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
};

for (const app of Object.values(APPS)) registerSizing(app.id, app);
