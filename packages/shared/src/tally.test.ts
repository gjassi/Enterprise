import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTally, tallyRun, tallyStart, tallyStep, TALLY_MAX_TAPE } from './tally.js';
import { GOLF_MAX_STEPS, HALTING_CASES, normalizeAnswer, tiersReached, type GolfCase } from './halting.js';

const compile = (src: string) => {
  const r = parseTally(src);
  assert.deepEqual(r.errors, []);
  return r.program!;
};

test('semantics: DEC saturates, JZ, labels at the end, OUT, HLT', () => {
  const p = compile(`
    DEC A          ; stays 0
    INC B
  l: JZ A x
    JMP end
  x: OUT B
    INC A
    JMP l
  end:`);
  const s = tallyRun(p, [], 100);
  assert.equal(s.status, 'halted');
  assert.deepEqual(s.out, [1]);
  assert.deepEqual(s.regs, [1, 1, 0, 0]);
  assert.equal(s.steps, 8);

  const h = tallyRun(compile('HLT\nINC A'), [], 10);
  assert.equal(h.status, 'halted');
  assert.equal(h.steps, 1);
  assert.equal(h.regs[0], 0);
});

test('labels are case-insensitive, many per line, and may stand alone', () => {
  const p = compile('x: Y:\nINC a\nJZ b D\nJMP y\nd: out A');
  assert.equal(p.code.length, 4);
  assert.deepEqual(tallyRun(p, [], 100).out, [1]);
});

test('errors name the line', () => {
  const r = parseTally('INC A\nFOO B\nJZ E x\nJMP nowhere\nx: x: HLT\nINC');
  assert.equal(r.program, null);
  assert.deepEqual(r.errors.map((e) => e.line), [2, 5, 3, 4, 6]);
});

test('a loop runs to the step limit and can be resumed', () => {
  const p = compile('l: JMP l');
  const s = tallyRun(p, [], 50);
  assert.equal(s.status, 'running');
  assert.equal(s.steps, 50);
  tallyRun(p, [], 50, s);
  assert.equal(s.steps, 100);
});

test('the tape fills up instead of growing forever', () => {
  const s = tallyRun(compile('l: OUT A\nJMP l'), [], 10_000);
  assert.equal(s.status, 'tape-full');
  assert.equal(s.out.length, TALLY_MAX_TAPE);
});

test('inputs are clamped to whole numbers', () => {
  assert.deepEqual(tallyStart([-3, 2.5, 7]).regs, [0, 0, 7, 0]);
  const s = tallyStart([4]);
  tallyStep(compile('DEC A'), s);
  assert.equal(s.regs[0], 3);
});

test('every case program parses', () => {
  for (const c of HALTING_CASES) {
    const src = c.kind === 'golf' ? c.stub : c.program;
    assert.deepEqual(parseTally(src).errors, [], c.id);
  }
});

/** The Bureau's records: each must pass the spec and reach the top tier. */
const RECORDS: Record<string, string> = {
  countdown: 'l: JZ A d\nOUT A\nDEC A\nJMP l\nd:',
  transfer: 'l: JZ B o\nDEC B\nINC A\nJMP l\no: OUT A',
  parity: 'l: JZ A o\nDEC A\nJZ A i\nDEC A\nJMP l\ni: INC B\no: OUT B',
  larger: 'l: JZ A y\nn: DEC A\nDEC B\nINC C\nJMP l\ny: JZ B o\nJMP n\no: OUT C',
  product: 'o: JZ A d\nDEC A\ni: JZ B r\nDEC B\nINC C\nJMP i\nr: JZ C o\nDEC C\nINC B\nINC D\nJMP r\nd: OUT D',
  doubling: 'INC B\nl: JZ A o\nDEC A\nd: JZ B m\nDEC B\nINC C\nINC C\nJMP d\nm: JZ C l\nDEC C\nINC B\nJMP m\no: OUT B',
};

test('every golf case has a record that passes and reaches the top tier', () => {
  for (const c of HALTING_CASES.filter((x): x is GolfCase => x.kind === 'golf')) {
    const p = compile(RECORDS[c.id]!);
    const inputs = [...c.tests];
    for (let i = 0; i <= c.randomMax; i++) inputs.push(c.inputs.map((_, k) => (k === 0 ? i : c.randomMax - i)));
    for (const inp of inputs) {
      const s = tallyRun(p, inp, GOLF_MAX_STEPS);
      assert.equal(s.status, 'halted', `${c.id} ${inp}`);
      assert.deepEqual(s.out, c.expect(inp), `${c.id} ${inp}`);
    }
    assert.deepEqual(tiersReached(c, p.code.length), c.tiers.map((_, i) => i), c.id);
    // Tiers loosest first, paying more as they tighten.
    for (let i = 1; i < c.tiers.length; i++) {
      assert.ok(c.tiers[i]!.maxLength < c.tiers[i - 1]!.maxLength && c.tiers[i]!.pay > c.tiers[i - 1]!.pay, c.id);
    }
  }
});

test('answers normalize', () => {
  assert.equal(normalizeAnswer(' 1,000_000 '), '1000000');
  assert.equal(normalizeAnswer('007'), '7');
  assert.equal(normalizeAnswer('0'), '0');
  assert.equal(normalizeAnswer('Unknown'), 'unknown');
  assert.equal(normalizeAnswer('-4'), null);
  assert.equal(normalizeAnswer('1e9'), null);
});
