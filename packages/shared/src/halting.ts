/**
 * The Halting Bureau's case files: public parts only.
 *
 * Three kinds of case, all about TALLY-6 programs (tally.ts):
 *  - trace: say what a printed program files for inputs far too large to run.
 *    You can run it on small inputs in the sandbox and find the pattern.
 *  - halt: questions about running time or whether it stops at all. Some take
 *    a number; one is an open problem, answered by choice.
 *  - golf: write the shortest program meeting a spec. Each length tier pays once.
 *
 * Answers to trace and halt cases live only on the server
 * (server/src/halting/answers.ts) so they never ship to the browser. Golf
 * specs are public: the expected output is the spec.
 */

export type HaltingKind = 'trace' | 'halt' | 'golf';

interface CaseBase {
  /** Stable id: the bounty's ledger ref is built from it, so never reuse or rename one. */
  id: string;
  kind: HaltingKind;
  title: string;
  /** The case file's text: what is asked. */
  brief: string;
  /** A satirical aside from the clerk. Optional. */
  note?: string;
}

export interface AnswerCase extends CaseBase {
  kind: 'trace' | 'halt';
  program: string;
  /** Inputs to preload into the sandbox, in register order. */
  sample: number[];
  /** Bounty in whole CC, paid once. */
  bounty: number;
  /** Without choices the answer is a whole number. */
  choices?: readonly { value: string; label: string }[];
}

export interface GolfTier { maxLength: number; pay: number }
export interface GolfCase extends CaseBase {
  kind: 'golf';
  /** Register names given as input, e.g. ['A', 'B']. */
  inputs: string[];
  /** The expected output tape for given inputs. */
  expect: (inputs: number[]) => number[];
  /** Inputs always tested, shown in the sandbox. */
  tests: number[][];
  /** Each input is also drawn at random from 0..max for extra hidden tests. */
  randomMax: number;
  /** Loosest first. Reaching a tier pays it and every looser one not yet paid. */
  tiers: GolfTier[];
  /** Starting text for the sandbox. */
  stub: string;
}

export type HaltingCase = AnswerCase | GolfCase;

/** Most steps the server spends on one golf test. */
export const GOLF_MAX_STEPS = 200_000;
/** Most steps the sandbox runs on one press of Run. */
export const SANDBOX_MAX_STEPS = 1_000_000;
/** Hidden random tests added to each golf filing. */
export const GOLF_RANDOM_TESTS = 6;
/** Seconds a case stays closed to you after a rejected answer. */
export const HALTING_COOLDOWN_S = 20;

export const ledgerRef = {
  answer: (id: string) => `halt:${id}`,
  golf: (id: string, tier: number) => `golf:${id}:${tier}`,
};

export const HALTING_CASES: readonly HaltingCase[] = [
  // ── trace ────────────────────────────────────────────────────────────────
  {
    id: 'intake',
    kind: 'trace',
    title: 'Intake',
    brief: 'Every clerk starts here. What does this program file when A = 6?',
    note: 'Form 6-A is to be completed in triplicate.',
    sample: [6],
    bounty: 2,
    program: `; Form 6-A, in triplicate
top:  JZ A out
      DEC A
      INC B
      INC B
      INC B
      JMP top
out:  OUT B`,
  },
  {
    id: 'triangle',
    kind: 'trace',
    title: 'The Triangular Office',
    brief: 'What does this program file when A = 1,000,000,000?',
    note: 'The Office has processed every queue in the order it was received, then again, slightly shorter.',
    sample: [4],
    bounty: 10,
    program: `; for each A, add A to B; then A goes down by one
next: JZ A done
mv:   JZ A back     ; empty A into B, keeping a copy in C
      DEC A
      INC B
      INC C
      JMP mv
back: JZ C dec      ; put A back from C
      DEC C
      INC A
      JMP back
dec:  DEC A
      JMP next
done: OUT B`,
  },
  {
    id: 'halving',
    kind: 'trace',
    title: 'The Halving Clerk',
    brief: 'What does this program file when A = 1,000,000,000,000,000,000 (10¹⁸)?',
    note: 'Halves every budget it receives until there is nothing left worth halving.',
    sample: [12],
    bounty: 12,
    program: `round:   JZ A done
         DEC A
         JZ A done      ; A was 1
         INC A
half:    JZ A moved     ; C = A / 2, rounded down
         DEC A
         JZ A moved
         DEC A
         INC C
         JMP half
moved:   JZ C counted   ; A = C
         DEC C
         INC A
         JMP moved
counted: INC D
         JMP round
done:    OUT D`,
  },
  {
    id: 'ward',
    kind: 'trace',
    title: 'The Ward of Rabbits',
    brief: 'This program files a number every round. When A = 90, what is the sum of everything it files?',
    note: 'Population control is the Ward’s other department.',
    sample: [8],
    bounty: 25,
    program: `      INC C
loop: OUT B
      JZ A done
      DEC A
s1:   JZ C s2       ; B += C, D = C, C = 0
      DEC C
      INC B
      INC D
      JMP s1
s2:   JZ B s3       ; C = B, B = 0
      DEC B
      INC C
      JMP s2
s3:   JZ D loop     ; B = D, D = 0
      DEC D
      INC B
      JMP s3
done:`,
  },
  // ── halt ─────────────────────────────────────────────────────────────────
  {
    id: 'triangle-steps',
    kind: 'halt',
    title: 'Overtime at the Triangular Office',
    brief: 'The Triangular Office program (same as its trace case) halts for every A. Exactly how many steps does it take when A = 1,000,000,000?',
    note: 'Overtime is billed per instruction. The union counts HLT; this program never reaches one.',
    sample: [3],
    bounty: 30,
    program: `next: JZ A done
mv:   JZ A back
      DEC A
      INC B
      INC C
      JMP mv
back: JZ C dec
      DEC C
      INC A
      JMP back
dec:  DEC A
      JMP next
done: OUT B`,
  },
  {
    id: 'waiting-room',
    kind: 'halt',
    title: 'The Waiting Room',
    brief: 'For some A this program halts; for the rest it waits forever. For how many A from 1 to 1,000,000 does it halt?',
    note: 'Please take a number. Some numbers are called.',
    sample: [12],
    bounty: 20,
    program: `check: JZ A wait
       DEC A
       JZ A done      ; reached 1
       INC A
halve: JZ A moved
       DEC A
       JZ A wait
       DEC A
       INC C
       JMP halve
moved: JZ C check
       DEC C
       INC A
       JMP moved
wait:  JMP wait
done:  HLT`,
  },
  {
    id: 'conjecture',
    kind: 'halt',
    title: 'The Conjecture Desk',
    brief: 'Does this program halt for every A ≥ 1?',
    note: 'The Desk’s oldest open file. Claims are welcome; payment is on receipt of proof.',
    sample: [7],
    bounty: 5,
    choices: [
      { value: 'halts', label: 'It always halts' },
      { value: 'loops', label: 'Some A never halt' },
      { value: 'unknown', label: 'Nobody knows' },
    ],
    program: `check: DEC A
       JZ A done      ; A was 1
       INC A
half:  JZ A even      ; C = A / 2, remainder left in A
       DEC A
       JZ A odd
       DEC A
       INC C
       JMP half
even:  JZ C check     ; A = C
       DEC C
       INC A
       JMP even
odd:   INC A          ; A = 6C + 4
       INC A
       INC A
       INC A
six:   JZ C check
       DEC C
       INC A
       INC A
       INC A
       INC A
       INC A
       INC A
       JMP six
done:  HLT`,
  },
  // ── golf ─────────────────────────────────────────────────────────────────
  {
    id: 'countdown',
    kind: 'golf',
    title: 'Countdown',
    brief: 'File A, A − 1, …, 1, in that order. File nothing when A = 0.',
    inputs: ['A'],
    expect: ([a = 0]) => Array.from({ length: a }, (_, i) => a - i),
    tests: [[0], [1], [5]],
    randomMax: 30,
    tiers: [{ maxLength: 6, pay: 1 }, { maxLength: 5, pay: 2 }, { maxLength: 4, pay: 3 }],
    stub: '; file A, A-1, ..., 1\n',
  },
  {
    id: 'transfer',
    kind: 'golf',
    title: 'Interdepartmental Transfer',
    brief: 'File A + B.',
    inputs: ['A', 'B'],
    expect: ([a = 0, b = 0]) => [a + b],
    tests: [[0, 0], [3, 0], [0, 4], [7, 5]],
    randomMax: 60,
    tiers: [{ maxLength: 8, pay: 2 }, { maxLength: 6, pay: 3 }, { maxLength: 5, pay: 5 }],
    stub: '; file A + B\n',
  },
  {
    id: 'parity',
    kind: 'golf',
    title: 'Odd One Out',
    brief: 'File 1 if A is odd, 0 if it is even.',
    inputs: ['A'],
    expect: ([a = 0]) => [a % 2],
    tests: [[0], [1], [2], [7]],
    randomMax: 80,
    tiers: [{ maxLength: 10, pay: 2 }, { maxLength: 8, pay: 4 }, { maxLength: 7, pay: 6 }],
    stub: '; file A mod 2\n',
  },
  {
    id: 'larger',
    kind: 'golf',
    title: 'The Larger Claim',
    brief: 'File the larger of A and B.',
    inputs: ['A', 'B'],
    expect: ([a = 0, b = 0]) => [Math.max(a, b)],
    tests: [[0, 0], [4, 0], [0, 4], [3, 9], [9, 3], [6, 6]],
    randomMax: 50,
    tiers: [{ maxLength: 14, pay: 3 }, { maxLength: 10, pay: 6 }, { maxLength: 8, pay: 10 }],
    stub: '; file max(A, B)\n',
  },
  {
    id: 'product',
    kind: 'golf',
    title: 'Multiplication by Committee',
    brief: 'File A × B.',
    inputs: ['A', 'B'],
    expect: ([a = 0, b = 0]) => [a * b],
    tests: [[0, 5], [5, 0], [1, 7], [6, 7]],
    randomMax: 25,
    tiers: [{ maxLength: 16, pay: 4 }, { maxLength: 14, pay: 8 }, { maxLength: 12, pay: 12 }],
    stub: '; file A * B\n',
  },
  {
    id: 'doubling',
    kind: 'golf',
    title: 'Compound Paperwork',
    brief: 'File 2 to the power A.',
    inputs: ['A'],
    expect: ([a = 0]) => [2 ** a],
    tests: [[0], [1], [5]],
    randomMax: 11,
    tiers: [{ maxLength: 18, pay: 4 }, { maxLength: 15, pay: 8 }, { maxLength: 13, pay: 12 }],
    stub: '; file 2^A\n',
  },
];

export const haltingCase = (id: string) => HALTING_CASES.find((c) => c.id === id);

/** Golf: the tiers a program of this length reaches (indexes into tiers). */
export const tiersReached = (c: GolfCase, length: number) => c.tiers.flatMap((t, i) => (length <= t.maxLength ? [i] : []));

/** Answers are compared as typed whole numbers: digits only, separators ignored. */
export function normalizeAnswer(text: string): string | null {
  const t = text.trim().toLowerCase().replace(/[\s,_'’]/g, '');
  if (/^[a-z]+$/.test(t)) return t;
  if (!/^\d+$/.test(t)) return null;
  return t.replace(/^0+(?=\d)/, '');
}

/** Per-user status, as GET /api/halting reports it. */
export interface HaltingStatus {
  /** Answer cases paid. */
  solved: string[];
  /** Golf: highest tier index paid, per case. */
  golf: Record<string, number>;
  /** Cases closed to the user until this time (ms), after a rejection. */
  cooldowns: Record<string, number>;
  /** CC minor units, or null without a CosmoBank account. */
  balance: number | null;
}

export interface FilingResult {
  verdict: 'accepted' | 'rejected' | 'noted';
  /** The clerk's reply. */
  message: string;
  /** Minor units credited by this filing (0 if none). */
  paid: number;
  /** Golf: the program's length and per-test outcome. */
  length?: number;
  failures?: { inputs: number[]; expected: number[]; got: number[] | 'timeout' }[];
  status: HaltingStatus;
}
