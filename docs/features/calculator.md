# Calculator

**Status:** Built. Store app `calculator` (Paperweight Software).

A plain, dependable calculator with a paper tape. Nothing hidden, for now. It could later host a puzzle (see [Puzzle economy](../ideas/puzzle-economy.md)), but its first job is to be useful.

## Behaviour

- Type a whole expression, then evaluate: `+ − × ÷`, `^` (power, right to left, tighter than unary minus), postfix `%` (÷100), brackets (unclosed ones close at the end), implicit multiplication (`2(3)`), `Ans`.
- A live preview (`= 84`) shows while typing. After `=`, an operator carries on from the result (`× 2` → `Ans × 2`), and a digit starts afresh.
- Results go on the **tape**, newest first, up to 60 entries, kept in `localStorage` (`calculator:tape`). The tape belongs to the browser, not the account. Click an entry to insert its value; ↑/↓ step back through earlier expressions.
- Display: up to 15 significant digits (hides float noise such as 0.1 + 0.2), thousands separated, scientific notation at 10¹⁵ and up or below 10⁻⁹. Errors (`Divide by zero`, `Overflow`, `Incomplete`, …) show above the line and keep the expression.

### Keyboard
The window takes focus when it's focused; numpad keys work too.

| Key | Does |
|---|---|
| `0–9 . + - * / ^ % ( )` | type (`,` is `.`, `x` is `×`) |
| Enter or `=` | evaluate |
| Backspace / Esc or Delete | delete one / clear |
| `A` / `N` | `Ans` / ± (flips the sign of the last number) |
| ↑ ↓ | recall earlier expressions |
| ⌘/Ctrl C, V | copy the result or expression; paste (filtered to calculator characters) |

## Implementation

| File | Role |
|---|---|
| `packages/shared/src/calc.ts` | `calcEvaluate` (recursive descent), `calcFormat`, `calcPretty`, `calcNegateLast`, and `calcReduce`: **every input rule as a pure reducer** over `CalcState`, so keys pressed faster than React renders still apply in order. `calcPreview`. |
| `packages/shared/src/calc.test.ts` | Grammar, errors, formatting, and input sequences through the reducer. |
| `packages/client/src/calculator/CalculatorApp.tsx` | Maps keys to keypad ids, draws the display, keypad and tape, flashes the key pressed. |
| `packages/client/src/calculator/calculator.css` | LCD display in `--term-*`, keys in `--panel-*`; the tape moves under the keypad in narrow windows (container query). |

No server code.

## Open questions
- Memory registers (M+, MR) or functions (√, sin)? Add them as reducer actions and grammar entries only if they're wanted.
- Should the tape be per account? That would need a small server endpoint like Sticky Notes.
