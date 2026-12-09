# Adding a COS-9 app

COS-9 is one React app. The desktop is the root, and each app is a component in a window, with no iframes, each wrapped in its own `ErrorBoundary`.

## Files a new app touches

| Step | File | What |
|---|---|---|
| 1 | `packages/shared/src/os.ts` | Add the id to `APP_IDS`. For a store app, also add it to `STORE_APPS`. |
| 2 | `packages/client/src/<app>/` | `<App>App.tsx` (takes `AppProps`) and `<app>.css`. Keep app code in its own folder. |
| 3 | `packages/client/src/os/apps.tsx` | Import the component, draw a 24 × 24 stroke icon (`currentColor`), add an `APPS` entry: `title`, `label` (`\n` for two lines), `defaultSize`, `minSize`. |
| 4 (store apps) | `packages/client/src/cosmostore/StoreApp.tsx` | `LISTING` entry: publisher (a fictional in-world company), summary, `uninstallNote`. |
| 5 (store apps) | `packages/client/src/cosmostore/installer.ts` | `SIZE_KB`: only sets how long the fake download takes. |
| 6 (server) | `packages/server/src/<app>/routes.ts` | `register<App>Routes(app, requireUser)`, called from `packages/server/src/app.ts`. |
| 7 | `README.md` and `docs/` | A README section for how it works, and a design doc in `docs/features/`. |

TypeScript enforces steps 3–5: `APPS`, `LISTING` and `SIZE_KB` are `Record`s over the id unions, so a missing entry fails `npm run typecheck`.

## AppProps

```ts
{ active: boolean; focused: boolean; close: () => void }
```
- `active`: the window is open, not minimized, not covered, and the tab is visible. **Poll and animate only while it's true.**
- `focused`: for keyboard handling.

## Availability

`appAvailable` in `client/src/os/store.ts` decides what shows: store apps once installed, and the browser behind a server feature flag (`/api/me` → `features`). A dev-only app gets a flag the same way: add it to `Features`, then extend `appAvailable`. Desktop cells, pins and windows are reconciled automatically when availability changes.

## Talking to the server

- `call<T>(path, body?)` in `client/src/nebula/api.ts`: JSON, with errors thrown as `Error(message)`. It's generic; move it to `client/src/os/api.ts` when convenient.
- Server routes: `const userId = await requireUser(req, reply); if (!userId) return;`, then do the work in `db.transaction`. User-facing refusals are thrown as an error class and sent back as `400 { error }`.
- After anything that changes CC, call `refreshWallet()` (`client/src/wallet/store.ts`) so CosmoBank and the other apps update.

## Local state

Small per-browser things (drafts, preferences) go in `localStorage`, under keys prefixed with the app id (`halting:draft:<id>`). Anything that matters across devices goes on the server.
