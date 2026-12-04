# Enterprise

A single-player, real-time space mining company sim played through a green-on-black terminal portal.
See the design doc for the vision. This repo is the development prototype covering roadmap milestones **M1 to M4**.

## Quick start

Requires Node 22+ and Docker.

```bash
npm install
cp .env.example .env        # first time only
npm run db:up               # Postgres 17 in Docker on localhost:5433
npm run dev                 # API :4100, worker, and web :5173
```

Open http://localhost:5173, register, and found a company. Migrations run automatically when the API or worker starts.

## Time scale

`TIME_SCALE` in `.env` is game minutes per real minute. The default `60` makes a 30-minute survey take 30 seconds and a game day 24 real minutes. Set it to `1` for the designed real-time pace. Don't change it while companies are mid-job: durations already scheduled keep their real end times.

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
```

Client-side commands: `clear`, `open <panel>`, `run <starmap|fleet-monitor|market-ticker|ledger>`. Use Up and Down for history, Tab to complete, Alt+1..7 to switch panels, and Esc to focus the prompt.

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

## Not in this prototype

Hazards, wear, repairs and refining (v1.1); more systems, licences and upgrades (v2); deployment config; email verification and password reset.
