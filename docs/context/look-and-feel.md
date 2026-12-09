# Look and feel

Retro sci-fi: CRT phosphor, 90s workstation chrome, instruments that keep running. The world is a faintly satirical corporate cosmos (Cosmos Astro-Logic Corp., departments, forms in triplicate). Keep inventions abstract, and don't assume hardware the world hasn't shown.

## Themes

`packages/client/src/os/themes.css` defines five themes (`default`, `beige`, `scifi`, `amber`, `ice`) as CSS variables. **Apps use the variables, never fixed colours**, so they follow the user's theme. The exception is a deliberate one-off look, like Lucky Nebula's neon.

| Group | Variables | Use for |
|---|---|---|
| Terminal | `--term-bg/fg/dim/faint/em/warn/danger/glow` | Terminal-style apps (Enterprise Terminal, Halting Bureau) |
| Panel | `--panel-bg/fg/dim/edge/accent/accent-fg` | Ordinary app chrome (Static, Settings) |
| Fonts | `--font-mono`, `--font-ui` (mono) | Everything |
| Chips | `--chip-1…6` | Category colours |

## Terminal recipe

As used in `client/src/halting/halting.css`:
- Background `--term-bg`, text `--term-fg`, `text-shadow: 0 0 2px var(--term-glow)`.
- Faint scanlines: an `::after` overlay with `repeating-linear-gradient(0deg, rgba(0,0,0,.18) 0 1px, transparent 1px 3px)` and `pointer-events: none`.
- Hierarchy through colour, not weight: `--term-em` for important values, `--term-dim` for labels. Labels are small capitals with letter spacing (`0.12em`–`0.25em`).
- 1px borders in `--term-dim`. The selected item is inverted (`fg` background, `bg` text).
- Status lamps: a bordered word (`READY`, `HALTED`, `STILL RUNNING`) that blinks with `steps(2)` while running.
- Numbers use `font-variant-numeric: tabular-nums`.
- Honour `prefers-reduced-motion` for anything that blinks or moves.

## Layout

- Windows can be any size. Use **container queries** on a pane (`container-type: inline-size`) rather than viewport media queries.
- Use the shared button `.cos-btn` for panel-styled apps. Terminal apps use their own bordered buttons.

## Tone

- Short, dry, bureaucratic. "Claim noted. The Bureau pays on receipt of a proof, in triplicate."
- The wallet itself stays serious.
- Canned jokes go stale. Keep flavour text small and swappable; generating it with a cheap LLM call is a long-term goal, not built yet.
