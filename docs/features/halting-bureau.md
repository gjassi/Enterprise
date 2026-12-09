# Halting Bureau

**Status:** Built (prototype). Store app `halting`.

The Department of Decidable Affairs pays CosmoCoin bounties for reasoning about tiny programs written for **TALLY-6**, a six-instruction counter machine. It works as a puzzle app and as a programming sandbox, and it's a slow, skill-based way to earn CC. Tone: bureaucratic satire ("Claim noted. The Bureau pays on receipt of a proof, in triplicate.").

## Why it works as a puzzle

- **Trace cases ask about inputs too large to run.** A counter machine counts in ones, so `A = 10⁹` would take ~10¹⁸ steps. The sandbox can run small inputs, so the puzzle is spotting the pattern (triangular numbers, log₂, Fibonacci sums) and working out the big answer. The sandbox is the player's instrument, not a cheat.
- **Answers never reach the browser.** Programs are public, but the answers live only in `server/src/halting/answers.ts`.
- **Golf is open-ended.** Each length tier pays once. The top tier matches the Bureau's own record, and players may beat it.

## The machine: TALLY-6

| Instruction | Effect |
|---|---|
| `INC r` | r + 1 |
| `DEC r` | r − 1, saturating at 0 (useful in golf) |
| `JZ r L` | jump to L if r = 0 |
| `JMP L` | jump to L |
| `OUT r` | append r to the output tape |
| `HLT` | halt; running off the end halts too |

- Registers A–D hold whole numbers from 0 up. Inputs fill A, B, … in order.
- Labels: `name:` before an instruction or on its own line. A label after the last line means "the end". Comments start with `;`. Case doesn't matter.
- **Step** = one executed instruction, HLT included. **Length** = instruction count; labels and comments are free.
- Limits: 8,000 characters of source, 256 instructions, 1,000 tape values, inputs up to 10¹². The sandbox runs up to 1M steps per Run; the server spends up to 200k steps on each golf test.

## Cases

| Kind | Case | Asks | Pays (CC) |
|---|---|---|---|
| trace | Intake | output at A = 6 (runnable: teaches the sandbox) | 2 |
| trace | The Triangular Office | output at A = 10⁹ → A(A+1)/2 | 10 |
| trace | The Halving Clerk | output at A = 10¹⁸ → ⌊log₂ A⌋ | 12 |
| trace | The Ward of Rabbits | sum of the tape at A = 90 → F(92) − 1 | 25 |
| halt | Overtime at the Triangular Office | exact steps at A = 10⁹ → (9A² + 19A + 4)/2 | 30 |
| halt | The Waiting Room | how many A in 1..10⁶ halt → powers of two → 20 | 20 |
| halt | The Conjecture Desk | Collatz: does it always halt? Only "Nobody knows" pays (a humility stipend) | 5 |
| golf | Countdown, Transfer, Odd One Out, The Larger Claim, Multiplication by Committee, Compound Paperwork | shortest program; three tiers each | 6 to 24 per case |

Everything together pays about 200 CC (104 from answers, 95 from golf), about twice the 100 CC opening deposit. It's a one-time pool, so it can't be farmed.

### Balance levers
- Answer cases and golf tiers pay **once** each (ledger refs).
- A wrong answer closes that case to the user for **20 s** (`HALTING_COOLDOWN_S`), which makes brute-forcing small answer spaces slow. Wrong golf filings cost nothing.
- Golf adds **6 hidden random tests** per filing, so a hard-coded answer table fails.
- To add more money, add cases, not bigger bounties. New cases are the natural content stream (see Open questions).

## Implementation

| File | Role |
|---|---|
| `packages/shared/src/tally.ts` | The machine: `parseTally`, `tallyStart`, `tallyStep`, `tallyRun`. The only interpreter; client and server both use it. |
| `packages/shared/src/halting.ts` | Public case catalogue (`HALTING_CASES`), golf specs (`expect`, `tests`, `tiers`), `tiersReached`, `normalizeAnswer`, `ledgerRef`, result types. |
| `packages/server/src/halting/answers.ts` | Server-only closed-form answers (`ANSWER_RULES`, BigInt) and choice outcomes (`CHOICE_RULES`). |
| `packages/server/src/halting/routes.ts` | `GET /api/halting` (status), `POST /api/halting/file` (answer or golf source), `judgeGolf`. |
| `packages/server/src/wallet/ledger.ts` | New `refsWithPrefix()` reads back what has been paid. |
| `packages/client/src/halting/` | `HaltingApp` (docket, case file, filing), `Sandbox` (editor, machine, controls), `Manual`, `halting.css`. |
| Tests | `shared/src/tally.test.ts` (semantics, plus a reference golf solution per case at the top tier), `server/src/halting.test.ts` (each closed form against simulation, no database), `server/src/bureau.test.ts` (endpoints, needs the database). |

**State without a table.** What's been paid comes from the ledger refs: `halt:<caseId>` and `golf:<caseId>:<tierIndex>`. Each ref is idempotent per user (see [CosmoCoin](../context/cosmocoin.md)), so a double click can't pay twice. Case ids are permanent for this reason. Drafts and sandbox inputs live in `localStorage` (`halting:draft:<id>`, `halting:inputs:<id>`). Cooldowns are held in server memory, per process.

**Filing** needs a CosmoBank account (as Lucky Nebula does). The account row is locked for the transaction, and all of a golf filing's tier payouts post in that same transaction.

### Adding a case
1. Add it to `HALTING_CASES` with a **new** id (never rename one).
2. Trace or halt: add the rule to `ANSWER_RULES` (or `CHOICE_RULES`), and extend the simulation check in `server/src/halting.test.ts`.
3. Golf: add a record solution to `RECORDS` in `shared/src/tally.test.ts`. The test makes sure it reaches the top tier.

## Open questions
- **Generated cases:** randomly built programs with known closed forms, released on a schedule. Text could come from a cheap LLM call later (see the COS-9 direction notes).
- **Busy Beaver leaderboard:** the longest-running halting program of length N. That needs a shared table and the first cross-user feature.
- **Quine bounty:** one big one-time prize, but TALLY-6 can't print its own source as numbers. It would need a text tape or a numbering convention.
- **Persisting golf bests:** the server only knows the tier reached, not the exact length or program. Add a small table if a leaderboard happens.
- **Cooldowns across restarts:** in-memory is fine for one server process. Move them to the database if there are several.
