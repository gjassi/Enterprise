# Enterprise

A single-player, real-time space mining company sim played through a green-on-black terminal portal.
See the design doc for the vision. This repo is the development prototype covering roadmap milestones **M1 to M4**, currently at **v1.0.1**.

## Quick start

Requires Node 22+ and Docker.

```bash
npm install
cp .env.example .env        # first time only
npm run db:up               # Postgres 17 in Docker on localhost:5433
npm run dev                 # API :4100, worker, and web :5173
```

Open http://localhost:5173, register, and found a company. Migrations run automatically when the API or worker starts.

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
| `packages/server/src/api.ts` | Fastify API: auth, `GET /api/state`, `POST /api/command` |
| `packages/server/src/worker.ts` | Simulation worker: resolves due jobs for every active company each tick |
| `packages/server/src/db/schema.ts` | Drizzle schema; migrations in `packages/server/drizzle` |
| `packages/client` | React + Vite terminal portal |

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
queue                    # every hauler: current trip, queue length, next up
queue ship-1             # one ship: current trip plus numbered queue (1 = next)
queue remove ship-1 2    # drop trip #2;  queue clear ship-1 drops them all
market sell <commodity> all station-alpha
finance loan 5000 | finance repay 5000
fleet buy hauler
company dissolve            # shows what you'd lose; nothing happens yet
company dissolve confirm    # closes the company for good; then: company found [name]
```

Dissolving records the company in your history ("Hall of failures") with cause "Voluntarily dissolved", keeps your saved names, and lets you found a new company with a fresh star system straight away. The Overview panel has a two-click DISSOLVE button for the same thing.

### Saved names

```
save st station-alpha                         # save any text under a name
save r1 outpost-1,outpost-2                   # fragments work, including inside comma lists
save go queue haul ship-1 r1 st               # names can use other names
go                                            # runs: queue haul ship-1 outpost-1,outpost-2 station-alpha
vars                                          # list names and values (pinnable)
unsave go
```

A name is replaced wherever it appears as a whole word or comma-list item; the console shows what you typed, not the expansion. Names are per account and survive bankruptcy. A name can't be a command or subcommand word, a commodity, an existing or future-looking ship/outpost/station/world handle, or an existing saved name.

### Pinned pages

`pin <command>` adds the command's output as a live page under PINNED in the menu (darker green, × to unpin). It re-runs every 2 seconds while open. Only read-only commands can be pinned: `help`, `vars`, `status`, `jobs`, `queue [ship]`, `market [station]`, `finance`, `fleet`, `survey list`, `outpost list`, `messages`, `history`, `timescale`. `unpin <page>` or `unpin *` removes pages; unpinning the open page returns to the page you were on before. Pins are stored in the browser.

### Portal

Client-side commands: `clear`, `open <panel|pinned page>`, `run <starmap|fleet-monitor|market-ticker|ledger>`, `pin`, `unpin`. Use Up and Down for history, Tab to complete (commands, handles and saved names), Alt+1..7 to switch panels, and Esc to focus the prompt. The `−`/`+` buttons in the top bar change text size in six steps; the whole layout scales with it.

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

Hazards, wear, repairs and refining (v1.1); more systems, licences and upgrades (v2); deployment config; email verification and password reset.
