/**
 * Answers to the Halting Bureau's trace and halt cases. Server only: these
 * never ship to the browser. Each case has a closed form `rule` over its
 * input (checked against simulation for small inputs in halting.test.ts) and
 * the `asked` input its brief names; the answer is rule(asked).
 */

interface AnswerRule {
  /** The input the brief asks about. */
  asked: bigint;
  /** What the program does, as a formula of that input. */
  rule: (n: bigint) => bigint;
}

const fib = (n: bigint) => {
  let a = 0n, b = 1n;
  for (let i = 0n; i < n; i++) [a, b] = [b, a + b];
  return a;
};
const floorLog2 = (n: bigint) => (n < 1n ? 0n : BigInt(n.toString(2).length - 1));
/** How many powers of two lie in 1..n. */
const powersOfTwoUpTo = (n: bigint) => (n < 1n ? 0n : floorLog2(n) + 1n);

export const ANSWER_RULES: Record<string, AnswerRule> = {
  intake: { asked: 6n, rule: (a) => 3n * a },
  triangle: { asked: 1_000_000_000n, rule: (a) => (a * (a + 1n)) / 2n },
  halving: { asked: 10n ** 18n, rule: floorLog2 },
  // Sum of F(0)..F(a) = F(a + 2) − 1.
  ward: { asked: 90n, rule: (a) => fib(a + 2n) - 1n },
  'triangle-steps': { asked: 1_000_000_000n, rule: (a) => (9n * a * a + 19n * a + 4n) / 2n },
  // Halts exactly when A is a power of two; asked over 1..asked.
  'waiting-room': { asked: 1_000_000n, rule: powersOfTwoUpTo },
};

/** Choice cases: what each choice gets. 'paid' pays the bounty; 'noted' is a polite non-answer. */
export const CHOICE_RULES: Record<string, Record<string, 'paid' | 'noted'>> = {
  conjecture: { unknown: 'paid', halts: 'noted', loops: 'noted' },
};

/** The expected answer for a number case, as a digit string. */
export const expectedAnswer = (id: string): string | null => {
  const r = ANSWER_RULES[id];
  return r ? r.rule(r.asked).toString() : null;
};
