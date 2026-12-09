/**
 * The app registry: one line per app. Everything about an app lives in its
 * manifest (`<app>/manifest.tsx`); the catalogue entry that says whether it's
 * built in or from CosmoStore is in `packages/shared/src/os.ts` (APP_CATALOG).
 * The type below makes a missing or mismatched manifest a compile error.
 */
import type { AppId } from '@enterprise/shared';
import { registerSizing } from './store';
import type { AppDef } from './appDef';
import { enterpriseApp } from '../enterprise/manifest';
import { settingsApp } from './settings/manifest';
import { storeApp } from '../cosmostore/manifest';
import { drydockApp } from '../drydock/manifest';
import { browserApp } from '../browser/manifest';
import { walletApp } from '../wallet/manifest';
import { cometApp } from '../comet/manifest';
import { notesApp } from '../notes/manifest';
import { customsApp } from '../customs/manifest';
import { staticApp } from '../static/manifest';
import { nebulaApp } from '../nebula/manifest';
import { calendarApp } from '../calendar/manifest';
import { haltingApp } from '../halting/manifest';
import { calculatorApp } from '../calculator/manifest';
import { automatonApp } from '../automaton/manifest';

export type { AppDef, AppProps } from './appDef';

export const APPS: { [Id in AppId]: AppDef<Id> } = {
  enterprise: enterpriseApp,
  settings: settingsApp,
  store: storeApp,
  drydock: drydockApp,
  browser: browserApp,
  wallet: walletApp,
  comet: cometApp,
  notes: notesApp,
  customs: customsApp,
  static: staticApp,
  nebula: nebulaApp,
  calendar: calendarApp,
  halting: haltingApp,
  calculator: calculatorApp,
  automaton: automatonApp,
};

for (const app of Object.values(APPS)) registerSizing(app.id, app);

/**
 * Apps' code is split out of the first load, then fetched in the background
 * once the page is idle (during the boot sequence), so a first open doesn't wait.
 */
const idle = (fn: () => void) =>
  'requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 4000 }) : setTimeout(fn, 1500);
idle(() => { for (const app of Object.values(APPS)) void app.preload().catch(() => {}); });
