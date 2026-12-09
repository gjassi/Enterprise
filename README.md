# Enterprise

A single-player, real-time space mining company sim played through a green-on-black terminal portal, running inside **COS-9**, a retro desktop OS "provided by Cosmos Astro-Logic Corp.".
See the design doc for the vision. This repo is the development prototype covering roadmap milestones **M1 to M4**, currently at **v1.0.1**.

## Quick start

Requires Node 22+ and Docker.

```bash
npm install
cp .env.example .env        # first time only
npm run db:up               # Postgres 17 in Docker on localhost:5433
npm run dev                 # API :4100, worker, and web :5173
```

Open http://localhost:5173 for the Enterprise sign-in. Register: COS-9 boots (by default it can't be skipped; press Enter once it finishes; `BOOT_*` in `.env` changes all that), then shows the desktop. Found a company from the Terminal. Migrations run automatically when the API or worker starts.

## Time multiplier

The multiplier is game minutes per real minute. At `30`, a 30-minute survey takes 1 real minute and a game day takes 48 real minutes.

- `TIME_SCALE=30` in `.env` only seeds it. The live value is stored in the database (`dev_settings`), so the API and worker always agree and it survives restarts.
- With `DEV_TOOLS=true`, change it from the **TIME x** box in the top bar (Enter to apply) or with `timescale <n>` (0.1 to 10000). Without dev tools it is shown read-only.
- Changing it is safe mid-game: everything due is resolved first, then running jobs, billing, insolvency clocks, extraction cycles and price events are rescaled around "now". Game time never jumps; remaining game time just passes faster or slower.
- `.env` is read at startup, so restart `npm run dev` after editing it.

## Layout

| Path | What |
| --- | --- |
| `packages/shared` | Rules shared by server and client: balance numbers, seeded RNG, world generation, command specs, state types |
| `packages/server/src/game/engine.ts` | Job resolver, daily billing, insolvency and bankruptcy, company founding |
| `packages/server/src/commands/index.ts` | The single command layer. Every UI button and typed command goes through `executeCommand` |
| `packages/server/src/game/snapshot.ts` | The state snapshot the portal renders (hidden values never leave the server) |
| `packages/server/src/app.ts` | Fastify routes: auth, `GET /api/me`, `GET /api/state`, `POST /api/command` (`api.ts` starts it) |
| `packages/server/src/modules.ts` | Every other route area (COS-9 state, CosmoBank, Customs, casino, ...), one line each, and how each feature flag is decided |
| `packages/server/src/os.ts` | COS-9 desktop state and wallpaper endpoints |
| `packages/shared/src/os.ts` | COS-9 state shape, defaults, sanitizer, themes, scales and wallpaper limits |
| `packages/server/src/worker.ts` | Simulation worker: resolves due jobs for every active company each tick |
| `packages/server/src/db/schema.ts` | Drizzle schema; migrations in `packages/server/drizzle` |
| `packages/client/src/os` | COS-9: boot, lock screen, desktop, windows, bar, Settings, themes; `apps.ts` lists every app's manifest (`<app>/manifest.tsx`) |
| `packages/client/src/enterprise` | The Enterprise Terminal app (the game portal) |

## How the simulation works

- Every action is a **job** with real start and end timestamps. The resolver processes due jobs and daily billing **in time order**. It runs on the worker tick and at the start of every API request, so offline and online play use the same code.
- Each company's resolve runs under a Postgres advisory lock, and finished jobs are marked done, so running it twice is safe.
- Outpost extraction is computed lazily from `last_extract_at` in 10-game-minute cycles. Results are exact, because only hauls remove ore.
- Each company gets its own seeded star system. Restarting after bankruptcy generates a new one.
- Haul queues: when a hauler delivers, the resolver starts its next queued trip at that same game moment and pays fuel then. A trip that can't start (no funds, outpost not built) is skipped with an inbox notice so the queue never stalls.
- Commands run in a savepoint: a rule violation rolls back the command but keeps the progress resolved before it.

## Commands

`help` lists everything. The main loop:

```
survey send probe-1 <WORLD>
claim <WORLD>/deposit-<n>
outpost build <WORLD>/deposit-<n>
haul ship-1 outpost-1 station-alpha
haul ship-1 outpost-1,outpost-2 station-alpha     # multi-stop: load at each outpost in order
queue haul ship-1 outpost-1,outpost-2 station-alpha   # starts now if ship-1 is free, else joins its queue (FIFO)
3 queue haul ship-1 outpost-1 station-alpha       # the same trip 3 times (1-20); a free ship starts the first now
queue                    # every hauler: current trip, queue length, next up
queue ship-1             # one ship: current trip plus numbered queue (1 = next)
queue remove ship-1 2    # drop trip #2;  queue clear ship-1 drops them all
market sell <commodity> all station-alpha
finance loan 5000 | finance repay 5000
fleet buy hauler
company dissolve            # shows what you'd lose; nothing happens yet
company dissolve confirm    # closes the company for good; then: company found [name]
```

`haul` on a busy ship doesn't fail: it asks `Queue this trip for ship-1 (outpost-1 -> station-alpha)? (y/n)`, and the prompt reads `(y/n)` until you answer. `y` runs the matching `queue haul` (shown in the console), `n` cancels, and typing any other command drops the question. Answers stay out of the Up/Down history. The route is checked before asking. `3 haul ...` works too: on a free ship it starts one trip and queues two; on a busy one it asks to queue all three. Tab completion works after the leading number.

Dissolving records the company in your history ("Hall of failures") with cause "Voluntarily dissolved", keeps your saved names, and lets you found a new company with a fresh star system straight away. The Overview panel has a two-click DISSOLVE button for the same thing.

### Ships, parts and the yard

Haulers are built from five parts. Each wears on every trip and does something different when worn (effects start below 70%):

| Part | Wears from | When worn |
| --- | --- | --- |
| Hull | Distance | At 0% the ship is grounded. Hazards will hit a weak hull harder. |
| Engines | Distance, most of all | Every leg takes longer, up to +60%. Grounded at 0%. |
| Reactor | Distance | Fuel costs more, up to +80%. Grounded at 0%. |
| Cargo hold | Ore carried | Less of the hold is usable, down to half. |
| Navigation | Distance | Routes detour, legs up to +30% longer. Will raise hazard odds. |

The ship's condition is a weighted average (hull 3, reactor 2.5, engines 2, hold and navigation 1), capped at 39% while any part is under 25%, so one broken part always shows. Wear varies ±30% per trip from the trip's seed. Effects are fixed when a trip launches; wear lands on delivery, with an inbox warning when a part drops below 40% or fails.

```
ship ship-1                 # parts, condition, max, current effect, and the price and time of every service
repair ship-1 engines       # cheap: recovers 60% of the lost condition, but the part's max drops 3 points (never below 40%)
restore ship-1 all          # dearer and slower: every part back to its current max
replace ship-1 hull         # most expensive: a new part, 100% with max 100%
```

Service needs the ship idle and docked at a station. It's a job like a haul: the ship sits in the yard until it's done, and queued trips start when it's out. `all` works for repair and restore (parts that need nothing are skipped); replace is one part at a time. All the rules and numbers are in `packages/shared/src/ships.ts`. To add a part, add it there, then give it a shape in `packages/client/src/ships/ShipDiagram.tsx`; existing ships get it as new. Probes have no parts yet.

**Blueprints.** The Fleet panel shows the selected hauler's blueprint under the ship list (click a row to switch), and **Drydock** (a COS-9 app, also opened from the Fleet panel) shows the whole fleet at full size. Each part is its own outlined shape that fills to its condition, with a dashed line at its max, coloured by band (good, worn, poor, failed). The hull is the frame, and its plates drop out as it wears. Click a part for what it does; the service buttons show live prices and run the same commands you'd type.

### Saved names

```
save st station-alpha                         # save any text under a name
save r1 outpost-1,outpost-2                   # fragments work, including inside comma lists
save go queue haul ship-1 r1 st               # names can use other names
go                                            # runs: queue haul ship-1 outpost-1,outpost-2 station-alpha
vars                                          # list names and values (pinnable)
save st station-beta                          # asks before replacing (y/n); "save -f st ..." skips the question
rename r1 route                               # go is updated to use "route"
delete go
```

A name is replaced wherever it appears as a whole word or comma-list item; the console shows what you typed, not the expansion. Names are per account and survive bankruptcy. A name can't be a command or subcommand word, a commodity, an existing or future-looking ship/outpost/station/world handle, or another saved name. `unsave` still works as another name for `delete`. Deleting a name that others use leaves it as plain text in them, and the console says which.

### Pinned pages

`pin <command>` adds the command's output as a live page under PINNED in the menu (darker green, × to unpin). It re-runs every 2 seconds while open. Only read-only commands can be pinned: `help`, `vars`, `status`, `jobs`, `queue [ship]`, `market [station]`, `finance`, `fleet`, `survey list`, `outpost list`, `messages`, `history`, `timescale`. `unpin <page>` or `unpin *` removes pages; unpinning the open page returns to the page you were on before. Pins are stored in the browser.

### Portal

Client-side commands: `clear`, `open <panel|pinned page>`, `run <starmap|fleet-monitor|market-ticker|ledger>`, `pin`, `unpin`, `exit`. Use Up and Down for history, Tab to complete (commands, handles and saved names), and Alt+1..7 to switch panels while the window is in front. **Esc** or **Ctrl+K** (Cmd+K on a Mac) focuses the prompt; Ctrl+K also opens or restores the Terminal if it's closed or minimized.

`exit` previews what closing does; `exit confirm` (or the **exit** button in the top bar) saves desktop state and closes the window. You stay logged in and the company keeps running; the console clears and pinned pages are removed, but saved names are kept. Use **logout** to sign out. Text size is now the COS-9 UI scale (Settings).

## COS-9

The game runs as an app inside COS-9. It's one React app: the desktop is the root and each app is a component in a window (no iframes), each wrapped in its own error boundary.

- **Boot:** by default about 25 s and unskippable; once the prompt prints, only **Enter** continues, so you can sit on it as long as you like. All of that is adjustable in `.env` (see **Settings in .env** below). The screen powers on like a CRT (a dot, a bright line, then the picture) and collapses back to a dot on continue (`BOOT_CRT_ON`, `BOOT_CRT_OFF`). Then the Cosmos Astro-Logic header and its fine print, then ten system checks. Most checks wake an instrument panel (`BootPanels.tsx`, `BootInstruments.tsx`), each in a fixed place so nothing shifts, and each keeps running after the boot is done: kernel and memory map across the top of the bay on the right, the stellar reference the full width of the bay under them, then a low row at one height: under the checks, with space between, firmware signature, session and compositor in three tall columns (each switches to a stacked drawing when its panel is narrow: hash and bytes over the seal, the print over its readouts, the screen over its frame times); beside them the relay network across the bay. A **telemetry** strip of 40 live channels (temperatures, fans, rails, power, coolant, atmosphere, radio, entropy and more) runs across the whole bottom from the first check, showing as many as fit. It's all sized to the screen, so nothing runs off the bottom (laptops get a two-column bay and smaller text on short screens; only narrow screens scroll). Peripherals is built but shelved for now (`SHELVED` in `Boot.tsx`; its check runs as a quick plain line). The panels: **kernel threads** (128 cores coming online, a heat map, threads hopping between cores, a load trace); **firmware signature** (a hash resolving character by character over scrolling hex, then a turning seal with the four sigils; it re-verifies every half minute or so); **compositor** (your saved windows as an exploded wireframe, a refresh sweep, and this panel's real frame times); **relay network** (a scope trace locking as buoys answer, packets on the mesh, buoys dropping out and coming back); **peripherals** (devices checking in, an unknown one quarantined, later knocks refused; `pokePeripheral()` can light a device, for wiring real input later); **session** (the operator hashed into a mirrored fingerprint of sigils, with the session's countdown); a **memory map** where a probe tests the banks, a random handful of bad sectors (two on average, different every boot) flash and get remapped, and then the probe scrubs forever while other processes read and write. A fast log under the map records both, each line with the local time to the millisecond and the time since the map was fully probed: checks (probe hash, address, PASS / BUSY / REMAP) and processes (client hash, address, operation and size; clients come back now and then); and the **stellar reference** clock, where stars drawn as the Calendar's sigils (ring, triangle, diamond, cross, mixed together) wander at random for a while, then one by one fall into a chaotic attractor (a Clifford map) whose settings slowly drift, so the shape keeps refolding. Where the drift starts comes from the day number, so each day opens on its own shape, the same for everyone (starts that would collapse the shape to a few dots are passed over, and the drift races through any collapse it meets later); each star hops from point to point along it, and once locked the attractor shows as a faint cloud; each kind wakes in reading order, and once locked they flare in that order now and then. Today's long name from the Calendar (`dayName`, e.g. "Orryxir Prime ⟁ 2nd Vigil of Trakethan Hollow") sits small and right-aligned just above the checks, but only once the stellar reference locks; while it slips the name goes a touch subtler, and dimmer still if the slip lasts more than 2.5 s. The boot plays only when you sign in or register (going full screen) and on **Reboot**; reloading the page skips it and goes straight to the desktop, or to the sign-in if you're signed out. After a sign-in the session check runs during it. Once the prompt prints, the colour chips rest for 1.5 s, then pulse slowly one after another until you continue (still if the system asks for reduced motion). **Reboot** (Settings → System) replays it without reloading the page: the desktop is saved first and comes back as it was, with Settings minimized (a checkbox beside the button, on by default and remembered on this browser, turns that off).
- **Sign-in lockdown:** signed out, the Enterprise sign-in fills the screen as a maximized window with no controls; there's no desktop to reach.
- **Shut down:** click **COS-9** at the left of the bar for Reboot, Log out and **Shut down** (also in Settings → System). Shut down saves the desktop, collapses the screen like a CRT switching off, leaves full screen and closes the window where the browser allows it (only windows a script opened can be closed; otherwise a dark "COS-9 HALTED" screen says it's safe to close, with **POWER ON** to boot again). You stay signed in. **With `DEV_TOOLS=true`** it can also stop things on this machine, ticked in Settings → System (remembered on this browser): the dev servers (on by default; stops `concurrently` from `npm run dev`, which takes the API, worker and web with it, or just the API's `tsx watch` if it was started alone), the database and Navigator containers (on by default; `docker compose down`, volumes kept, so no data is lost), and Docker Desktop itself (off by default; `docker desktop stop`, which stops every container on the machine). The API does this through `POST /api/dev/shutdown` (`server/src/dev/shutdown.ts`): registered only with dev tools, accepted only from this machine (loopback) and a signed-in user. It replies first, then a detached script waits a second and stops servers, then containers, then Docker; its output goes to `enterprise-shutdown.log` in the OS temp folder. The halted screen shows what's stopping and the command to start again.
- **Desktop:** Enterprise Terminal, Settings, CosmoStore and Drydock icons on a grid, plus any installed store apps. Drag to move (snaps; dropping onto another icon swaps them), double-click or Enter to open. Right-click an icon (or a search result) for Run/Open, Close if running, Pin/Unpin, Add to/Remove from desktop, and, for store apps, Uninstall… (asks once more). A removed icon stays off (`offDesk` in the saved state) until added back or the app is reinstalled. Right-click the wallpaper for **Enter/Exit full screen** (browser full screen) and **Change wallpaper**. COS-9 goes full screen on every boot: a reboot switches when you click Reboot, and signing in when you submit, before the boot sequence starts. A page reload has no boot, so it stays windowed; use the wallpaper menu to go full screen.
- **Bar:** an app search on the left (after the COS-9 mark) over the apps you own: type to filter, arrows to move, Enter or the Run button to run; a running app shows Open and is brought forward instead. Esc clears, then closes. Pinned apps in the centre (drag to reorder, right-click for Open/Unpin), open unpinned apps after them, a small indicator under open apps, and the in-game clock on the right once a company exists.
- **Windows:** drag by the title bar, resize from any edge or corner, minimize, full-window (also double-click the title) and close. Click to bring to front. Geometry is remembered per app.
- **Settings** has four pages:
  - **Appearance:** wallpaper (four built-ins or upload your own PNG/JPEG/WebP/GIF up to 4 MB), theme (Default phosphor, Beige/Grey 90s, Dark Sci-fi), UI scale (85–150%, the only text-size control), and a Display button to enter or exit full screen.
  - **System:** Reboot and Shut down, plus (with dev tools) what Shut down also stops on this machine.
  - **Account:** who's signed in, and Log out.
  - **About COS-9:** version text and keyboard shortcuts.

  Each page is a file in `packages/client/src/os/settings/`. To add one, write its component, list it in `SECTIONS` in `settings/Settings.tsx`, and add its id to `SettingsSection` in `os/store.ts`.
- **Keys:** Esc closes a menu, otherwise focuses the Terminal prompt. Ctrl/Cmd+K focuses the prompt in every browser and mode. In browser full screen, COS-9 uses the Keyboard Lock API where supported (Chromium), so Esc still focuses the prompt and holding Esc leaves full screen.

**Settings in .env.** Boot behaviour and which apps exist are `.env` settings, listed with their defaults and explanations in `.env.example` (types and parsing: `packages/shared/src/config.ts`). They apply to everyone on the server. In development the API re-reads `.env` on every `GET /api/config`, so an edit applies on the next page load or Reboot without a restart; a signed-in desktop also picks up app switches within a minute.

- **Boot:** `BOOT_ON_SIGN_IN`, `BOOT_ON_RELOAD` (Reboot always plays it), `BOOT_SPEED` (2 = twice as fast; the CRT effects keep their pace), `BOOT_CRT_ON`, `BOOT_CRT_OFF`, `BOOT_FULLSCREEN`, `BOOT_SKIPPABLE` (Esc jumps to the end), `BOOT_EXIT` (`enter`, `any` key or click, or `auto` after `BOOT_AUTO_EXIT_MS`), `BOOT_PANEL_<NAME>` for each instrument (kernel, memory, signature, clock, compositor, relay, session; an off panel's check runs as a quick line, and with the clock off today's name shows right after the header) and `BOOT_TELEMETRY`.
- **Apps:** `APP_<ID>=off` (e.g. `APP_NEBULA=off`) hides an app everywhere, CosmoStore included, the same way the Navigator's flag does: it gives up its icon, pin and window. Installs, data and window sizes are kept, so switching it back on restores it. The Enterprise Terminal and Settings can't be switched off.

**Theming.** Every colour and chrome metric is a CSS variable in `packages/client/src/os/themes.css`; the Enterprise app reads the `--term-*` ones. To add a theme, copy a block, give it a new `data-theme` name and add the id to `THEMES` in `packages/shared/src/os.ts`.

**State.** Icon positions, pinned bar apps and order, open windows with size and position, theme, UI scale and wallpaper are stored per user on the server and restored on every sign-in. Changes save 0.7 s after they settle, and once more when the page is hidden.

| Endpoint | |
| --- | --- |
| `GET /api/me` | Who's signed in, company name and founding time, time scale, server clock |
| `GET /api/os/state` | Desktop state (defaults if never saved) |
| `PUT /api/os/state` | `{ state }`, sanitized on the server, 32 KB cap |
| `PUT /api/os/wallpaper` | Raw image body; the type is checked from the file's bytes and must match `content-type`; 4 MB cap |
| `GET` / `DELETE /api/os/wallpaper` | Serve or remove the uploaded image |

**Performance.** Window and icon drags write a CSS transform once per animation frame and never re-render React; geometry is committed once on release. Minimized windows, windows covered by a full-window app, and hidden tabs stop the game's polling and clock. Wallpapers and CRT effects are static CSS. In dev, `window.__renders` counts renders per component.

Measured in Chrome (headless, 1440×900 at 2×, real mouse input over the DevTools protocol, DevTools trace plus in-page frame timing) with Enterprise open, a company running and the game polling three times during each 6 s gesture:

| Build | Gesture | Avg fps | Worst frame | Frames > 20 ms | Long animation frames | Main thread |
| --- | --- | --- | --- | --- | --- | --- |
| Production | Window drag | 60 | 16.8 ms | 0 | 0 | 7.3% busy, longest task 8.4 ms |
| Production | Window resize | 60 | 16.8 ms | 0 | 0 | (same trace) |
| Dev | Window drag | 60 | 16.8 ms | 0 | 0 | 7.4% busy, longest task 14.6 ms |

The game's background refreshes render as React transitions, so a poll landing mid-drag is rendered in yielding slices instead of one 60 ms block.

## Calendar

A built-in app that looks like a simple calendar and isn't. Days are numbered from **Day 0** (1 Dec 2026, local time); the span runs from Day −1,000 to Day 4,004, and today is worked out from your clock. The left side is a sky of named stars, sigils, strings and marginalia; the right side is a plain day panel with ‹ / Today / ›, what happened on the day, and a list of marked days.

- **Getting around:** the buttons, ← / → (T or Home for today), or a marked day. Or pick stars in the sky: once your strings meet, they take you to a day. Esc or "untie" lets go.
- **The sky moves:** clusters drift and breathe, stars wobble and shy away from the cursor, and strings stay tied to the stars they hang from. Scroll to zoom toward the cursor, drag to pan, double-click empty sky to reset. All motion stops while the window is unfocused or hidden, and with reduced motion on the sky stays still.
- **What it means** is left for the operator to work out. Star names, positions and the strings are seeded and identical for everyone.
- Rules and marked days: `packages/shared/src/calendar.ts`. The sky's layout: `packages/client/src/calendar/sky.ts`; its motion, zoom and pan: `packages/client/src/calendar/motion.ts` (writes positions straight to the SVG, no React re-render). Purely client-side; nothing is stored.

## CosmoStore and store apps

Built-in apps (Enterprise Terminal, Settings, CosmoStore, Calendar, Drydock, and the Navigator when its flag is on) are always there. **Store apps** (`source: 'store'` in `APP_CATALOG`, `packages/shared/src/os.ts`: CosmoBank, Customs, Sticky Notes, Comet, Static, Lucky Nebula, Halting Bureau and Calculator) are absent until installed from CosmoStore, which is also the only place to uninstall them.

- **Install.** **Get** starts a simulated download: speed wobbles around a nominal line rate with the odd stall, sized by a made-up package size per app (`store.sizeKb` in the app's manifest, never shown), then a short install step. A download can be cancelled; installing can't. Downloads keep going with the store window closed, and are dropped on logout or reboot.
- **State.** `installed` is part of the saved desktop state. When it changes the desktop is refitted with the same rule as feature flags: a removed app gives up its icon, pin and window (its size is kept); a new one takes the first empty cell.
- **Uninstall** asks for confirmation. Data held on the server stays: uninstalling CosmoBank keeps the account and balance.
- **Adding an app** (store or built-in): a line in `APP_CATALOG` (`packages/shared/src/os.ts`), a manifest at `packages/client/src/<app>/manifest.tsx` (title, icon, sizes, and for a store app its listing and package size), a line in `APPS` (`packages/client/src/os/apps.ts`), and for server state a line in `MODULES` (`packages/server/src/modules.ts`). Each app's code is its own chunk, fetched in the background once the page is idle. Details: [docs/context/cos9-apps.md](docs/context/cos9-apps.md).

**Comet** is a small arcade game: steer with arrows or WASD, sweep up stardust to grow your tail, catch novas (worth five) before they fade, and don't cross your own tail. Edges wrap; it speeds up as you score. Space or P pauses, and it pauses itself when the window loses focus. The best score is kept in the browser.

**Static** is a minesweeper-style game: clear a screen of static without touching a dead pixel. Click to clear, right-click to mark, click a number whose marks are all placed to clear around it. The first click is always safe. Three sizes; best time per size is kept in the browser.

**Sticky Notes** puts paper notes on the desktop, under every window. New notes come from the app window or the desktop's right-click menu (placed where you clicked). Drag by the top strip, click the dot to change colour, × to delete (asks first if the note has text). Text saves 0.6 s after you stop typing. Notes are stored on the server (`notes` table, `/api/notes`, up to 40 notes of 2,000 characters), so uninstalling the app hides them without deleting them.

**Customs** sells themes and wallpapers for CosmoCoin (`CUSTOMS_ITEMS` in `packages/shared/src/customs.ts`): Amber Phosphor and Ice Terminal (CC 40 each), Aurora and Scanlines (CC 15 each), and five premium wallpapers drawn as static SVGs (`packages/client/src/os/wallpapers/`): Remnant (CC 120), Ringed Giant (CC 140), Warp Lane (CC 160), Dyson Swarm (CC 200) and Event Horizon (CC 250). A bought item is kept for good (`owned_items`) and can be applied from Customs or Settings, where unbought ones show a lock and price and open Customs when clicked.

- **Pricing** goes through one function, `quote()` in `packages/server/src/customs/pricing.ts`. Today it returns the list price; making prices dynamic means changing only that function. The client sends the price it showed; if the quote has moved, nothing is charged and the request gets a 409 with fresh prices.
- **Buying** grants the item and debits CosmoBank (`purchase` entry) in one transaction, so a refused payment grants nothing. It needs an open CosmoBank account.
- **Enforced on the server:** saving desktop state with a theme or wallpaper you don't own falls back to Default/Horizon.

## Lucky Nebula (casino)

A store app: a small casino played with CosmoCoin, which needs a CosmoBank account. It opens on a menu with one panel per game (Slots, Blackjack), each in its own colours, and the CosmoCoin balance; every game has a **‹ Casino** button back to the menu. If a blackjack hand is in play, the app opens straight into it. More games go in `GAMES` in `packages/client/src/nebula/NebulaApp.tsx`.

### Slots

A 3-reel, 1-line slot machine. Pick a chip (1, 5, 10 or 25 CC) and spin (button, Space or Enter). Three of a kind on the middle line wins:

| Line | Pays | Chance (fair) |
| --- | --- | --- |
| Nebula | 100× | 1 in 1,429 |
| Rocket | 40× | 1 in 500 |
| Comet | 20× | 1 in 167 |
| Ringed Planet | 10× | 1 in 56 |
| Moon | 5× | 1 in 20 |
| Stardust | 3× | 1 in 10 |

- **Odds are exact.** The server picks the outcome first: each winning line has a share of the total return, and at house edge *e* its chance is share × (1 − *e*) / multiplier, so the expected return is exactly 1 − *e*. A loss shows a random non-matching combination (no staged near-misses). Rules live in `packages/shared/src/nebula.ts`; the app's **Odds & payouts** table shows the live chances.
- **House edge** comes from `SLOTS_HOUSE_EDGE` in `.env` (0 to 0.5, default 0 = fair; bad values mean fair). It's read on every request.
- **Settlement.** `POST /api/nebula/spin { bet }` draws with `crypto.randomInt`, checks the balance covers the bet with the account row locked, and posts one net line through the ledger (kind `slots`, e.g. "bet 5, won 20 (Comet ×3)" for +CC 15), all in one transaction. A bet the balance can't cover is refused. There's no bailout: broke is broke. `GET /api/nebula` returns the chips, edge, odds and balance.
- **Look.** Its own neon palette regardless of the COS-9 theme. The reels start the moment you spin and stop left to right on the server's result.

### Blackjack

One player against the dealer from a 6-deck shoe. Rules live in `packages/shared/src/blackjack.ts`:

- Dealer stands on all 17s, including a 17 counting an ace as 11. Blackjack pays 3:2; other wins (doubled and split hands too) pay 1:1; a push returns the bet. No insurance, even money or surrender.
- **Peek.** Under an ace or 10-value up card the dealer checks for blackjack (a short scan on the hole card). A dealer blackjack turns over at once and ends the round: you lose only the opening bet, or push with your own blackjack. A player blackjack (dealer none) is paid at once.
- **Double** on any first two cards, after a split too: one more card, then the hand stands.
- **Split** any pair, including any two 10-value cards (K + Q), up to 4 hands. Hands play left to right (the active one is outlined), and each split hand gets its second card when its turn comes. Split aces get one card each and can't be split again; ace + 10 after a split is 21 paid 1:1, not blackjack.
- A hand reaching 21 stands by itself. If every hand busted, the dealer turns the hole card over and draws nothing.
- **Betting.** Chips of 1, 5, 10 and 25 CC. Pick one (it sits under your hand) and **Place bet** to deal. Afterwards **Rebet** deals the same chip again and **Rebet ×2** two of them stacked; splits and doubles add a matching stack. Double and Split grey out when the balance can't cover another bet of the same size. Keys: H hit, S stand, D double, P split, Enter deal.
- **Table.** Cards slide from the shoe in US order (player, dealer up, player, dealer hole face down), with a short pause before each dealer card; click the table during the dealer's turn to skip ahead. Totals follow each hand: "7 / 17" while an ace can still count 11, one number otherwise, and BLACKJACK, BUST and 21 each have their own badge. Lost bets are swept away.

**Server-authoritative.** The server owns the shoe and every outcome (`packages/server/src/nebula/blackjack.ts`). Each shoe is 6 decks shuffled with Fisher–Yates using `crypto.randomInt`; `shuffle()` takes the random function, so tests pass the seeded `Rng` for a fixed shoe. Once half a shoe or fewer cards are left before a deal, a fresh shuffled shoe is appended under them. The browser only gets a public view: face-up cards, the hole card as `null` until the dealer plays, and a count of cards left. The shoe and any hand in play are kept per user in `blackjack_tables`, so a reload or reopen resumes exactly.

- `GET /api/nebula/blackjack` returns the view (round, balance, chips, cards left).
- `POST /api/nebula/blackjack/deal { chip, stack }` (stack 1 or 2) and `POST /api/nebula/blackjack/action { action, step }` (`hit`, `stand`, `double`, `split`) return the new view plus the events to act out (cards, peek, reveal, split, double, shuffle). `step` must match the round's, so a repeated click gets a 409 with the current view instead of acting twice; so does dealing while a hand is in play.
- **Money.** The bet, each split and each double are debited the moment they're made, with the account row locked (a bet the balance can't cover is refused, so the balance never goes negative); a settled round pays back in one line. Ledger kind `blackjack`, memos like "bet 10", "split 10", "double 10", "paid CC 40.00 (win, win)".

## Halting Bureau (TALLY-6 bounties)

A store app: the Department of Decidable Affairs pays CosmoCoin bounties for reasoning about programs for **TALLY-6**, a six-instruction counter machine (`INC`, `DEC`, `JZ`, `JMP`, `OUT`, `HLT`; registers A–D). A docket on the left lists the cases; the open case sits above a sandbox where you edit, step, play or run programs and watch the registers and output tape.

- **Trace** cases ask what a program files for an input far too big to run; run small inputs and find the pattern. **Halt** cases ask about running time or whether it stops (the Collatz one pays only for admitting nobody knows). **Golf** cases ask for the shortest program meeting a spec; each length tier pays once.
- The machine is `packages/shared/src/tally.ts`, the cases `packages/shared/src/halting.ts`. Answers live only on the server (`packages/server/src/halting/answers.ts`). `POST /api/halting/file { id, answer | source }` checks a filing; golf programs are run on the shown tests plus hidden random ones. Bounties post through the ledger (kind `bounty`) with refs `halt:<case>` / `golf:<case>:<tier>`, so each pays once, and `GET /api/halting` reads the paid ones back from those refs. A wrong answer closes the case for 20 s. Filing needs a CosmoBank account.
- Design, balance and how to add cases: [docs/features/halting-bureau.md](docs/features/halting-bureau.md). All design docs: [docs/](docs/README.md).

## Calculator

A store app: a calculator with a paper tape that you can drive entirely from the keyboard (digits and operators, Enter to evaluate, Esc to clear, Backspace, `x` for ×, `A` for Ans, `N` for ±, ↑/↓ to recall, copy and paste). It handles brackets, powers, percent and implicit multiplication, and shows a live preview while you type. Evaluation and every input rule are pure functions in `packages/shared/src/calc.ts` (`calcReduce`); the tape is kept on the browser. Details: [docs/features/calculator.md](docs/features/calculator.md).

## Automaton sandbox (dev tool)

A built-in app shown only with `DEV_TOOLS=true` (the `devTools` feature flag; `APP_AUTOMATON=off` hides it too). It's a workbench for the planned census plots: write a Life-like rule (`B3/S23`, with a toggle table) or a coded one (a JavaScript expression, dev only), paint or load a start pattern (a library, seeded soups, RLE import and export), and step, play or run it on a torus or bounded grid. The census panel finds the start pattern's cycle (transient and period) and works out what a census every N ticks would pay: live cells per census, CC per hour net of rent, resonance across offsets, and a sweep of intervals 1–32. The maths is `packages/shared/src/automaton.ts`. Design and details: [docs/tools/automaton-sandbox.md](docs/tools/automaton-sandbox.md).

## CosmoBank (personal CosmoCoin account)

A COS-9 app holding the user's personal **CosmoCoin (CC)** account, separate from company credits: neither can be moved into the other, and it survives bankruptcy and dissolving. Install it from CosmoStore, open it, click **Open account**, and the opening deposit (CC 100.00) is credited. The window shows the account number, balance and a statement (newest first, 50 at a time), refreshing every 15 s while it's in front.

- **Units.** Amounts are integer minor units everywhere (1 CC = 100); only `formatCC` turns them into text. Rules and labels live in `packages/shared/src/wallet.ts`.
- **One way in.** `packages/server/src/wallet/ledger.ts` is the only code that changes a balance: `post(tx, userId, { amount, kind, memo, ref })`. It locks the account row, refuses anything that would go below zero (the database also checks), and writes an append-only statement line with the balance after it. A `ref` makes a posting idempotent per user. Callers pass their own transaction, so a purchase commits together with what it buys.
- **Adding a feature that earns or spends CC:** add its entry kind to `WALLET_KINDS`, work out the amount however you like (a fixed price today, a dynamic one later: the ledger only sees the number), call `post` inside your transaction, then call `refreshWallet()` on the client.
- **Dev tools.** With `DEV_TOOLS=true` the app shows a DEV row to credit or debit by hand (`POST /api/wallet/adjust`, not registered otherwise).

| Endpoint | |
| --- | --- |
| `GET /api/wallet?before=<id>` | Account (or null) and a page of entries |
| `POST /api/wallet/open` | Open the account; opening twice changes nothing |
| `POST /api/wallet/adjust` | Dev only: `{ amount, memo }`, amount in minor units |

## COSMOS Navigator (real browser)

A third COS-9 app: a real Chromium running in Docker, streamed into its window. A personal experiment, separate from the game (which will get a fictional in-universe web later).

**How it works.** Opening the app makes the API start two containers (`docker/browser/compose.yml`), then bridges one WebSocket (`/api/browser/ws`) to Chromium's DevTools protocol:

- **browser:** headless Chromium (`chromedp/headless-shell`) on a Docker network with **no route out**.
- **egress:** the only way out, a small HTTP proxy (`docker/browser/egress.mjs`) that resolves every host itself and refuses loopback, private, link-local, CGNAT, multicast and reserved addresses (IPv4 and IPv6), then connects to the exact address it checked. Pages can't reach your Postgres, the API, Docker's host or your home network. It also relays the DevTools port to `127.0.0.1` only.
- Frames are JPEG screencast frames drawn on a canvas, one in flight at a time (the next frame is produced only after the last is drawn), so a busy machine drops frames instead of queueing them. Input (mouse, wheel, keys, paste) is validated (`packages/shared/src/browser.ts`) before it reaches Chromium.

**Memory.** Measured with `docker stats` (cap 1 GB; the egress proxy uses ~16 MB):

| State | Browser container |
| --- | --- |
| Not open | 0 (containers stopped) |
| Home page | ~100–180 MB |
| Wikipedia article | ~260–330 MB |
| YouTube home | ~420 MB |
| Minimized | ~180 MB, then 0 after 5 minutes |

- The containers start when the window opens (~1 s once images are pulled) and stop 15 s after it closes, or after 5 minutes minimized or in a hidden tab. Closing the API stops them too.
- `BROWSER_MEMORY` (default `1g`) is a hard cap. A page that blows past it restarts the browser instead of slowing your Mac; Docker Desktop's own memory limit (Settings → Resources) caps everything.
- Chromium runs with at most 2 renderer processes, no site isolation, no back/forward cache and no background services, at 1× resolution.
- Logins and cookies live in a Docker volume, so they survive restarts. `npm run browser:reset` wipes them.

**Using it.** Address bar takes URLs, bare hosts (`example.com`) or searches (DuckDuckGo). Alt+L focuses it. While the page has focus, keys go to the page (Esc included); Ctrl/Cmd+K still jumps to the Terminal. Cmd shortcuts are sent as Ctrl (the remote is Linux), so Cmd+A/Z work. Copy and paste work both ways for text. Pop-ups and `target=_blank` links open in the same tab; `alert`/`confirm`/`prompt` show as in-window dialogs. Downloads are refused.

**Known limits (phase 1).** No sound; video is choppy (screencast frames, not a video stream); the cursor shape doesn't change over links; no file uploads; some sites (Google sign-in, some Cloudflare checks) block headless browsers; no DRM video; the image lacks CJK fonts. Phase 2 swaps the frame stream and input for neko (WebRTC video + audio) while keeping the window, address bar, lifecycle and network sealing.

`npm run browser:pull` pre-fetches the images (~850 MB). `npm run browser:down` removes the containers (keeps logins). The app only exists with `BROWSER_APP=on` **and** `DEV_TOOLS=true` (never with `NODE_ENV=production`); otherwise it's hidden and its socket route isn't registered at all. Restart the API after changing either.

When it's switched off, its desktop icon gives up its grid cell (another icon can take it), it's removed from the bar, and an open window closes (its size is kept). When it's switched back on, its icon goes into the first empty cell, filling columns top to bottom, unpinned. Same rule for any app behind a flag.

## Tests

```bash
npm test        # shared unit tests + server integration tests (needs the Docker DB running)
npm run typecheck
```

## Decisions taken for the design doc's open questions

All numbers live in `packages/shared/src/balance.ts`.

| Question | Prototype answer |
| --- | --- |
| Starting loan, rate, ship | CR 5,000 capital + CR 20,000 loan at 1.2%/game day (rating B); one Mule hauler (150 units) and one Mk1 probe (±35%) |
| Clock pace | Configurable `TIME_SCALE` |
| Trace of bankrupt companies | Kept in `company_history`, shown as the "Hall of failures" on the founding screen |
| Email/push alerts | Not yet. In-portal inbox only |
| Email verification and reset | Not yet |
| Company names | Free text, or blank for a generated corporate name |

Credit limit: your balance may go negative down to the limit set by your rating (B = -5,000). Player spending stops at the limit. Daily bills can push you past it, which starts a 24-game-hour liquidation clock.

## Ideas held for later

- **Haul automation (not started).** Very barebones and player-customizable: e.g. rules like "when outpost-1 storage > 400, queue haul ship-1 outpost-1 station-alpha". Should build on the existing command layer, haul queues and saved names rather than a separate system.
- Contracts are deliberately out of scope for now.

## Not in this prototype

Hazards and refining (v1.1; ship wear and repairs are in); more systems, licences and upgrades (v2); deployment config; email verification and password reset.
