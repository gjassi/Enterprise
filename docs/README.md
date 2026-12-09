# Design docs

Plans and records for Enterprise and COS-9. The top-level [README](../README.md) documents how things work today; these docs say why, and plan what's next.

| Folder | What goes there | Status line on each doc |
|---|---|---|
| [`features/`](features/) | Player-facing features: design, rules, balance, implementation notes | `Built`, `In progress`, `Planned` |
| [`tools/`](tools/) | Development tools: sandboxes, simulators, inspectors | same |
| [`context/`](context/) | How the codebase fits together, written for whoever builds the next thing. Shared, not tied to one feature | kept current |
| [`ideas/`](ideas/) | Brainstorms and parked ideas, not yet committed to | `Idea` |

## Index

**Features**
- [Halting Bureau](features/halting-bureau.md): bounties for reasoning about TALLY-6 programs, plus code golf. `Built`
- [Calculator](features/calculator.md): keyboard-first calculator with a paper tape. `Built`

**Tools**
- [Automaton sandbox](tools/automaton-sandbox.md): write cellular-automaton rules, run them, and model census payouts. Dev tools only. `Built`

**Context**
- [Adding a COS-9 app](context/cos9-apps.md): every file a new app touches
- [CosmoCoin and the ledger](context/cosmocoin.md): earning and spending CC safely
- [Look and feel](context/look-and-feel.md): themes, terminal styling, tone
- [Shared logic and tests](context/shared-and-tests.md): what lives in `shared`, how tests are split

**Ideas**
- [Puzzle economy](ideas/puzzle-economy.md): puzzles disguised as features, with balanced earnings

## Conventions

- One doc per feature or tool. Start with a status line and a short summary, then the design, then **Implementation** (files, shared functions, endpoints), then **Open questions**.
- Link to context docs instead of repeating them. If you learn something that applies to more than one feature, add it to `context/`.
- Name files in kebab case. Add every new doc to the index above.
