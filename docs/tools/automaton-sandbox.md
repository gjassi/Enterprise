# Automaton sandbox

**Status:** Built. Built-in app `automaton`, behind the `devTools` flag (`DEV_TOOLS=true`, never in production).

A workbench for designing the **census plot** feature: you rent a small grid that evolves under a Life-like rule, and a census every N ticks pays per live cell. The sandbox lets you write rules, paint patterns, run them, and see what a census interval pays, so the feature's rules and economy can be tuned before anything touches CosmoCoin.

It's a tool first. If it turns out fun, the same core becomes the player feature.

## What it does

**Rules** (left column)
- **Life-like:** notation such as `B3/S23` or `B36/S23` (birth and survival neighbour counts, Moore neighbourhood), kept in sync with a 2 × 9 toggle table.
- **Coded:** a JavaScript expression that returns true for a live cell next generation. In scope: `alive`, `n` (live neighbours), `x`, `y`, `t` (generation) and each neighbour as 0/1: `nw nn ne ee se ss sw ww`.
  - Compiled with `new Function` in the browser (`client/src/automaton/codedRule.ts`) and tried on two sample cells, so typos show at once.
  - A rule that throws mid-run pauses with the generation it failed at.
  - Never sent to the server or offered to players.
  - If the expression reads `t`, a warning says the census analysis may be wrong, because a repeated grid no longer means a repeating future.
- **Edges:** torus or bounded.

**Plot and patterns**
- Width and height from 4 to 256. Resizing keeps the pattern centred.
- **Clear**, a library of 11 patterns (still lifes, oscillators up to period 15, glider, spaceship, R-pentomino, Gosper gun) placed in the centre, and a seeded **soup** (density, seed, Next seed).
- **RLE** (run-length encoding, the standard pattern text format):
  - **Export** writes the start pattern, trimmed to its live cells, with the rule.
  - **Import** places a pasted pattern in the centre (growing the plot if needed) and takes its rule when the text gives one.

**Simulation** (centre)
- Step, Play (1× / 10× / MAX), Run N generations, Rewind, and zoom (3–16 px cells).
- Drag on the canvas to paint; starting on a live cell erases. Fast drags fill the line between pointer events.
- **Generation 0 is the start pattern.** Painting always edits the start and rewinds to it, so the census panel always describes what you see at generation 0.

**Census** (right column)
- Settings: **interval**, **offset**, **pay per live cell**, **rent per tick**, **ticks per hour**.
- Readouts: transient length, period, live cells per settled census, censuses per hour, gross, rent and **net CC per hour**.
- **Trace:** population from generation 0, with the transient shaded and census ticks marked.
- **Resonance:** live cells per census at each offset within the cycle. Click a bar to use that offset.
- **Sweep:** settled live cells per census and per tick for intervals 1–32, with the best interval named. Click a row to use that interval. This is the main tuning view: look for intervals where oscillators clearly beat still lifes, without one pattern dominating.
- **Analysis cost:** it runs on the start pattern 350 ms after any change. It is capped at 4,000 generations and at 25 million cell-generations (`CYCLE_BUDGET`), so a 96 × 96 plot tries about 2,700 generations in roughly 0.4 s. "No repeat within N generations" means it is still evolving.

Everything (rule, plot, start pattern, census settings, zoom, soup settings) is saved in `localStorage` under `automaton:draft`.

## Implementation

| File | Role |
|---|---|
| `packages/shared/src/automaton.ts` | The core, pure. **Rules:** `parseRule`, `ruleToString`. **Stepping:** `stepGrid`, with a lookup-table fast path for Life-like rules and a general path for cell functions. **Cycles:** `gridHash` (two FNV-1a hashes), `findCycle` returning `{ transient, period, pops }`, `cycleLimit`. **Census:** `populationAt`, `censusSteady`, `censusReport`, `censusResonance`, `censusSweep`. **Patterns:** `soup`, `encodeRle`/`decodeRle`, `stamp`, `resizeGrid`, `AUTOMATON_PATTERNS`. The server will reuse this file for real census settlement. |
| `packages/shared/src/automaton.test.ts` | Known periods (block 1, blinker 2, pulsar 3, pentadecathlon 15), a glider on a torus returning after 4 × side generations, the fast path matching the general stepper, RLE round trips, census arithmetic, seeded soups. |
| `packages/client/src/automaton/manifest.tsx` | `defineApp`, built-in. |
| `packages/client/src/automaton/AutomatonApp.tsx` | Layout, rule panel, plot and pattern tools, simulation loop, analysis, draft. |
| `packages/client/src/automaton/GridCanvas.tsx` | Canvas rendering in the theme's terminal colours (grid lines from 6 px up), and painting. |
| `packages/client/src/automaton/CensusPanel.tsx` | Settings, readouts, trace, resonance and sweep. |
| `packages/client/src/automaton/codedRule.ts` | Compiling coded rules (dev only). |
| `packages/client/src/automaton/automaton.css` | Terminal look (see [Look and feel](../context/look-and-feel.md)). In narrow windows, census moves under the plot (container query). |

**Wiring**
- A catalog line (`automaton: { source: 'builtin', flag: 'devTools' }`).
- The `devTools` feature flag: `FEATURE_FLAGS` in shared, decided by `devToolsEnabled` in `server/src/modules.ts`.
- `APP_AUTOMATON` in `.env.example`.
- No server routes.

**Not shared with the Halting Bureau sandbox.** Both have Step/Play/Run controls in the same terminal style, but the state they drive differs (a program counter versus a grid with a start pattern). A shared `SimControls` component would save about 20 lines at the cost of coupling the two, so they stay separate until a third sandbox appears.

## Path to the player feature (later)
1. Fix the rule, plot size and interval from what the sweep shows.
2. Add a server module (`server/src/census/`) that stores each user's plot, steps it lazily on read (from the last stepped tick to now, capped, or jumping ahead by the detected cycle), and settles each census through the ledger with ref `census:<plotId>:<tick>`.
3. Charge rent as a negative posting per census (or per day), so an empty plot loses money.
4. Use a non-standard rule, so the known Game of Life pattern catalogues don't apply.

## Open questions
- Should a coded rule ever be allowed for players? Only as a restricted expression language parsed in `shared`, never `new Function`.
- Should the census count cells, or weight them by age (older cells pay more)? Age weighting rewards stability over flashy oscillators.
- Should analysis move to a Web Worker? Not needed at today's budget. It would be if plots grow past about 128 × 128 or the cap rises.
