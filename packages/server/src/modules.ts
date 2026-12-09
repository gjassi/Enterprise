/**
 * The API's feature areas. Each exports one register function; this list is
 * the only place they're wired in. To add an area (usually a COS-9 app with
 * server state), write `<area>/routes.ts` exporting `register<Area>Routes(app,
 * requireUser)` and add a line here. The game's own routes (auth, state,
 * command, me) stay in app.ts.
 */
import type { FastifyInstance } from 'fastify';
import type { FeatureFlag, Features } from '@enterprise/shared';
import { FEATURE_FLAGS } from '@enterprise/shared';
import type { RequireUser } from './http.js';
import { registerOsRoutes } from './os.js';
import { registerWalletRoutes } from './wallet/routes.js';
import { registerNotesRoutes } from './notes.js';
import { registerCustomsRoutes } from './customs/routes.js';
import { registerNebulaRoutes } from './nebula/routes.js';
import { registerBlackjackRoutes } from './nebula/blackjack.js';
import { registerHaltingRoutes } from './halting/routes.js';
import { browserEnabled } from './browser/host.js';
import { devToolsEnabled } from './game/dev.js';
import { registerBrowserRoutes } from './browser/routes.js';
import { registerDevShutdownRoutes } from './dev/shutdown.js';

/** How the server decides each switch in APP_CATALOG. Read on every /api/me. */
const FLAGS: Record<FeatureFlag, () => boolean> = {
  browser: browserEnabled,
  devTools: devToolsEnabled,
};

export const features = (): Features =>
  Object.fromEntries(FEATURE_FLAGS.map((f) => [f, FLAGS[f]()])) as Features;

interface ServerModule {
  register: (app: FastifyInstance, requireUser: RequireUser) => void | Promise<void>;
  /** A module behind a switch isn't registered at all while it's off (checked at startup). */
  flag?: FeatureFlag;
}

const MODULES: ServerModule[] = [
  { register: registerOsRoutes },
  { register: registerWalletRoutes },
  { register: registerNotesRoutes },
  { register: registerCustomsRoutes },
  { register: registerNebulaRoutes },
  { register: registerBlackjackRoutes },
  { register: registerHaltingRoutes },
  { register: registerBrowserRoutes, flag: 'browser' },
  { register: registerDevShutdownRoutes, flag: 'devTools' },
];

export async function registerModules(app: FastifyInstance, requireUser: RequireUser) {
  for (const m of MODULES) if (!m.flag || FLAGS[m.flag]()) await m.register(app, requireUser);
}
