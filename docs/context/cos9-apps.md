# Adding a COS-9 app

COS-9 is one React app. The desktop is the root, and each app is a component in a window, with no iframes, each wrapped in its own `ErrorBoundary`.

## Files a new app touches

Everything about an app is in one manifest; the rest is one line in each of two lists.

| Step | File | What |
|---|---|---|
| 1 | `packages/shared/src/os.ts` | One line in `APP_CATALOG`: `{ source: 'builtin' \| 'store', flag? }`. Its position is the app's desktop order (and CosmoStore's listing order). `APP_IDS`, `STORE_APPS` and the `AppId` / `StoreAppId` types are derived from it. |
| 2 | `packages/client/src/<app>/` | `<App>App.tsx` (takes `AppProps` from `os/appDef`) and `<app>.css`. Keep app code in its own folder. |
| 3 | `packages/client/src/<app>/manifest.tsx` | `defineApp({ ... })`: `title`, `label` (`\n` for two lines), a 24 × 24 stroke `Icon` (`currentColor`), `defaultSize`, `minSize`, `load: () => import('./<App>App').then((m) => m.<App>App)`, and for a store app `store: { publisher, summary, uninstallNote?, sizeKb }` (publisher is a fictional in-world company; `sizeKb` only sets how long the fake download takes). |
| 4 | `packages/client/src/os/apps.ts` | Import the manifest and add it to `APPS`. |
| 5 (server) | `packages/server/src/<app>/routes.ts` | `register<App>Routes(app, requireUser)` (type `RequireUser` from `server/src/http.ts`), added to `MODULES` in `packages/server/src/modules.ts`. |
| 6 | `README.md` and `docs/` | A README section for how it works, and a design doc in `docs/features/`. |

TypeScript enforces steps 1, 3 and 4: `APPS` is typed over every `AppId`, a store app's manifest must have `store` and a built-in's must not, and the manifest's `id` must match its key. A missing or mismatched entry fails `npm run typecheck`.

**Loading.** Manifests are small and load with the page; each app's component is its own chunk, fetched in the background once the page is idle (during the boot sequence) and rendered under `<Suspense>` in its window. So keep heavy imports in the component, not the manifest, and don't import an app's component from outside its folder (that pulls it back into the main bundle).

## AppProps

```ts
{ active: boolean; focused: boolean; close: () => void }
```
- `active`: the window is open, not minimized, not covered, and the tab is visible. **Poll and animate only while it's true.**
- `focused`: for keyboard handling.

## Availability

`appAvailable` in `shared/src/os.ts` decides what shows: store apps once installed, an app with a `flag` only while the server has that flag on (`/api/me` → `features`), and never an app switched off in `.env` (`APP_<ID>=off`, sent in `GET /api/config` as `appsOff`; Enterprise and Settings can't be). A new app gets its switch for free: the key is derived from its id (`appEnvKey`); add a line for it to `.env.example`. To put an app behind a new switch: add the name to `FEATURE_FLAGS` (shared), say how the server decides it in `FLAGS` in `server/src/modules.ts`, and give the app (and its server module, if any) `flag: '<name>'`. A flagged server module isn't registered at all while the flag is off. Flags today: `browser` (the Navigator) and `devTools` (`DEV_TOOLS=true`, never in production; gates dev-only apps such as the Automaton sandbox, and dev-only server modules such as `dev/shutdown.ts`, which stops the dev servers and containers on Shut down). Desktop cells, pins and windows are reconciled automatically when availability changes.

## Talking to the server

- `call<T>(path, body?)` in `client/src/nebula/api.ts`: JSON, with errors thrown as `Error(message)`. It's generic; move it to `client/src/os/api.ts` when convenient.
- Server routes: `const userId = await requireUser(req, reply); if (!userId) return;`, then do the work in `db.transaction`. User-facing refusals are thrown as an error class and sent back as `400 { error }`.
- After anything that changes CC, call `refreshWallet()` (`client/src/wallet/store.ts`) so CosmoBank and the other apps update.

## Local state

Small per-browser things (drafts, preferences) go in `localStorage`, under keys prefixed with the app id (`halting:draft:<id>`). Anything that matters across devices goes on the server.

## Settings in .env

COS-9's own knobs (boot behaviour, apps switched off) are `.env` settings, server-wide, defaulting to how COS-9 behaves without them. To add one: a field and default in `BootConfig` / `OsConfig` and a line in `parseOsConfig` (`shared/src/config.ts`, bad values fall back to the default), a documented line in `.env.example`, then read it on the client from the `osConfig` store (`client/src/os/store.ts`). The API re-reads `.env` per request in development (`server/src/config.ts`), so no restart is needed; the client loads it on page load, Reboot, and once a minute while signed in. The boot reads its settings once when it starts.

