# Automaton sandbox

**Status:** Planned. A development tool, behind `DEV_TOOLS=true`.

A workbench for designing the **census plot** feature: you rent a small grid that evolves under a Life-like rule, and a census every N ticks pays per live cell. The sandbox lets you write rules, paint patterns, run them, and see what a census interval pays, so the feature's rules and economy can be tuned before anything touches CosmoCoin.

It's a tool first. If it turns out fun, the same core becomes the player feature.

## What it does

**Rules**
- **Life-like notation:** `B3/S23`, `B36/S23` and so on (birth and survival neighbour counts, Moore neighbourhood).
- **Rule table editor:** a 2 × 9 grid of toggles (dead/alive × 0–8 neighbours), kept in sync with the notation.
- **Coded rules (dev only):** a small expression like `alive ? n == 2 || n == 3 : n == 3`. It's evaluated with `n` (live neighbours), `alive`, `x`, `y`, `t` and `nw…se` (each neighbour). Compiled with `new Function` because this is a local dev tool. It must never ship to players or reach the server.
- **Topology:** torus or bounded edges.

**Patterns**
- Paint and erase on a canvas grid. Seeded random "soup" at a given density, using `Rng`/`hashSeed` from `shared/rng.ts`, so a soup can be shared by its seed.
- Import and export as RLE (run-length encoding, the standard pattern text format), plus a small built-in library to start from.

**Simulation**
- Step, Play (speed: 1× / 20× / max), Run N, Reset. These are the same controls as the TALLY-6 sandbox.
- **Period detection:** hash every generation's grid. When a hash repeats, report the transient length and period (still life = period 1, blinker = 2, and so on).
- A population-over-time trace across the bottom.

**Census (the economics)**
- Settings: **census interval** N ticks, **census offset**, **pay per live cell**, **rent per tick**, **ticks per real hour**, and plot size.
- Readouts: each census's count, then yield per census, yield per hour, net after rent, and **resonance**. Resonance is the census yield of the detected cycle at every offset, which shows whether this pattern peaks on census ticks.
- A sweep table: for intervals 1..32, the average yield of the current pattern once it settles. This is the main tuning view. Look for intervals where oscillators clearly beat still lifes, without one pattern dominating.

## Implementation

| File | Role |
|---|---|
| `packages/shared/src/automaton.ts` | Core, pure: `parseRule('B3/S23')`, `ruleToString`, `stepGrid(grid, rule, topology)` on a `Uint8Array`, `gridHash`, `findCycle(grid, rule, maxGen)` → `{ transient, period }`, `censusYield(cycle, interval, offset, payPerCell)`, RLE `encodeRle`/`decodeRle`. The server will reuse this file for real census settlement later. |
| `packages/shared/src/automaton.test.ts` | Known patterns: block (period 1), blinker (2), pulsar (3), glider on a torus (returns after 4 × width), RLE round trip, census arithmetic. |
| `packages/client/src/automaton/AutomatonApp.tsx` | Layout: rule panel, canvas, census panel. |
| `packages/client/src/automaton/Grid.tsx` | Canvas rendering (one `ImageData` per frame), painting, zoom. Use `requestAnimationFrame` only while `active`, as the Calendar sky does. |
| `packages/client/src/automaton/RulePanel.tsx` | Notation box, toggle table, coded-rule box (dev). |
| `packages/client/src/automaton/CensusPanel.tsx` | Settings, readouts, sweep table, population trace. |
| `packages/client/src/automaton/automaton.css` | Terminal look (see [Look and feel](../context/look-and-feel.md)). |

**Reused**
- Controls and readout patterns from `client/src/halting/Sandbox.tsx` (Step/Play/Run/Reset, speed segment, status lamp). Pull them into a shared `client/src/os/sim-controls.tsx` when the second sandbox lands, not before.
- `hashSeed` / `Rng` from `shared/rng.ts` for soups.
- Drafts in `localStorage` as the Halting Bureau does it (`automaton:draft`).

**App wiring**
- A built-in app `automaton` (not a store app), shown only with dev tools on: add `devTools` to `Features` in `client/src/os/store.ts` (it already comes from `/api/me`) and extend `appAvailable`. See [Adding a COS-9 app](../context/cos9-apps.md).
- No server or ledger changes for the tool.

## Path to the player feature (later)
1. Fix rule, plot size and interval from what the sweep shows.
2. Add a server module (`server/src/census/`) that stores each user's plot, steps it lazily on read (from the last stepped tick to now, capped), and settles each census through the ledger with ref `census:<plotId>:<tick>`.
3. Charge rent as a negative posting per census (or per day), so an empty plot loses money.
4. Use a non-standard rule, so the known Game of Life pattern catalogues don't apply.

## Open questions
- Should a coded rule ever be allowed for players? Only as a restricted expression language parsed in `shared`, never `new Function`.
- Should the census count cells, or weight them by age (older cells pay more)? Age weighting rewards stability over flashy oscillators.
- Plot size versus server cost of lazy stepping: 64 × 64 for 10⁴ ticks is about 4 × 10⁷ cell updates per catch-up. Cap the catch-up, or jump ahead by the detected cycle.
