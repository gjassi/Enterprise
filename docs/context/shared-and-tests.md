# Shared logic and tests

## What goes in `packages/shared`

Pure TypeScript that both the client and the server need: rules, odds, interpreters, catalogues, types and formatting. Examples: `nebula.ts` (exact slot odds), `blackjack.ts`, `tally.ts` (TALLY-6 machine), `halting.ts` (case catalogue), `calc.ts` (calculator grammar and input reducer), `automaton.ts` (cellular automata, cycles, census maths), `wallet.ts` (CC formatting and kinds), `os.ts` (desktop state and sanitizing), `rng.ts` (seeded `Rng`, `hashSeed`).

- No I/O, no DOM, no database. Export everything from `shared/src/index.ts`.
- **The server is authoritative.** The client may run the same code for previews (sandbox runs, local golf checks), but anything that pays is decided on the server.
- **Secrets stay on the server.** Answers, unrevealed outcomes and hidden test inputs never go in `shared`; anything there ships in the browser bundle.

## Tests

| Where | Runs with | Database |
|---|---|---|
| `packages/shared/src/*.test.ts` | `npm test -w @enterprise/shared` | no |
| `packages/server/src/*.test.ts` | `npm test -w @enterprise/server` (reads `../../.env`) | yes, for files that use `buildApp`/`db` |

- Keep database-free server checks in their own file, like `halting.test.ts`, so they run without Postgres: `npx tsx --test src/halting.test.ts`.
- Endpoint tests sign up a throwaway user (`<feature>-${Date.now()}@enterprise.test`), drive routes with `app.inject`, and delete the user in `after`.
- After any CC movement, check `entriesTotal(tx, userId) === balance`.
- The database comes from Docker (`npm run db:up`). Typecheck everything with `npm run typecheck`.
