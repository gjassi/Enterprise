/** Halting Bureau rules, without a database: answers match the programs, golf judging. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HALTING_CASES, haltingCase, parseTally, tallyRun, type AnswerCase, type GolfCase } from '@enterprise/shared';
import { ANSWER_RULES, CHOICE_RULES, expectedAnswer } from './halting/answers.js';
import { judgeGolf } from './halting/routes.js';

const program = (id: string) => parseTally((haltingCase(id) as AnswerCase).program).program!;

test('every answer case has exactly one kind of answer on the server', () => {
  for (const c of HALTING_CASES.filter((x): x is AnswerCase => x.kind !== 'golf')) {
    const hasRule = c.id in ANSWER_RULES, hasChoice = c.id in CHOICE_RULES;
    assert.ok(hasRule !== hasChoice, c.id);
    assert.equal(hasChoice, Boolean(c.choices), c.id);
    if (c.choices) assert.deepEqual(Object.keys(CHOICE_RULES[c.id]!).sort(), c.choices.map((x) => x.value).sort());
  }
});

test('trace rules match what the programs file on small inputs', () => {
  const lastOrSum: Record<string, (out: number[]) => number> = {
    intake: (o) => o.at(-1)!, triangle: (o) => o.at(-1)!, halving: (o) => o.at(-1)!, ward: (o) => o.reduce((a, b) => a + b, 0),
  };
  for (const [id, pick] of Object.entries(lastOrSum)) {
    for (let a = 0; a <= 14; a++) {
      const s = tallyRun(program(id), [a], 5_000_000);
      assert.equal(s.status, 'halted', `${id} ${a}`);
      assert.equal(BigInt(pick(s.out)), ANSWER_RULES[id]!.rule(BigInt(a)), `${id} A=${a}`);
    }
  }
});

test('step count rule matches simulation', () => {
  for (let a = 0; a <= 40; a++) {
    const s = tallyRun(program('triangle-steps'), [a], 5_000_000);
    assert.equal(BigInt(s.steps), ANSWER_RULES['triangle-steps']!.rule(BigInt(a)), `A=${a}`);
  }
});

test('waiting room halts exactly on powers of two', () => {
  let halted = 0;
  for (let a = 1; a <= 70; a++) {
    if (tallyRun(program('waiting-room'), [a], 200_000).status === 'halted') halted++;
    assert.equal(BigInt(halted), ANSWER_RULES['waiting-room']!.rule(BigInt(a)), `up to ${a}`);
  }
});

test('the asked answers', () => {
  assert.equal(expectedAnswer('intake'), '18');
  assert.equal(expectedAnswer('triangle'), '500000000500000000');
  assert.equal(expectedAnswer('halving'), '59');
  assert.equal(expectedAnswer('ward'), '7540113804746346428');
  assert.equal(expectedAnswer('waiting-room'), '20');
});

test('golf judging: errors, failures, timeouts and lengths', () => {
  const c = haltingCase('transfer') as GolfCase;
  const zero = () => 0;
  assert.ok('error' in judgeGolf(c, 'FLY A', zero));
  const ok = judgeGolf(c, 'l: JZ B o\nDEC B\nINC A\nJMP l\no: OUT A', zero);
  assert.ok(!('error' in ok) && ok.length === 5 && ok.failures.length === 0);
  const wrong = judgeGolf(c, 'OUT A', zero);
  assert.ok(!('error' in wrong) && wrong.failures.length > 0 && wrong.failures.length <= 3);
  const spin = judgeGolf(c, 'l: JMP l', zero);
  assert.ok(!('error' in spin) && spin.failures[0]!.got === 'timeout');
});
