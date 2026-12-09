import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CalcError, calcEvaluate as ev, calcFormat, calcInitial, calcNegateLast, calcPreview, calcPretty, calcReduce,
  type CalcAction, type CalcState,
} from './calc.js';

test('precedence, associativity and unary minus', () => {
  assert.equal(ev('1+2*3'), 7);
  assert.equal(ev('(1+2)*3'), 9);
  assert.equal(ev('10-4-3'), 3);
  assert.equal(ev('2^3^2'), 512);
  assert.equal(ev('-2^2'), -4);
  assert.equal(ev('2^-1'), 0.5);
  assert.equal(ev('5--3'), 8);
  assert.equal(ev('8/4/2'), 1);
  assert.equal(ev('7×6÷3−1'), 13);
});

test('percent, brackets left open, implicit multiplication, ans', () => {
  assert.equal(ev('50%'), 0.5);
  assert.equal(ev('200*15%'), 30);
  assert.equal(ev('2*(3+4'), 14);
  assert.equal(ev('2(3)'), 6);
  assert.equal(ev('(2)(3)4'), 24);
  assert.equal(ev('ans*2', 21), 42);
  assert.equal(ev('1,000+1'), 1001);
  assert.equal(ev('.5+1.'), 1.5);
});

test('errors', () => {
  for (const [src, msg] of [['', /Empty/], ['5-', /Incomplete/], ['1/0', /Divide by zero/], ['2)', /Syntax/], ['(-8)^0.5', /real/], ['10^999', /Overflow/], ['3$', /Unexpected/], ['()', /Incomplete/]] as const) {
    assert.throws(() => ev(src), (e: unknown) => e instanceof CalcError && msg.test(e.message), src);
  }
});

test('formatting', () => {
  assert.equal(calcFormat(0.1 + 0.2), '0.3');
  assert.equal(calcFormat(1234567.5), '1,234,567.5');
  assert.equal(calcFormat(-42), '−42');
  assert.equal(calcFormat(-0), '0');
  assert.equal(calcFormat(2 / 3), '0.666666666666667');
  assert.equal(calcFormat(1e20), '1e20');
  assert.equal(calcFormat(1.5e-12), '1.5e-12');
  assert.equal(calcFormat(123456789012345), '123,456,789,012,345');
});

test('display and the ± key', () => {
  assert.equal(calcPretty('ans*2/3-1'), 'Ans×2÷3−1');
  assert.equal(calcNegateLast('12'), '-12');
  assert.equal(calcNegateLast('-12'), '12');
  assert.equal(calcNegateLast('5-3'), '5--3');
  assert.equal(calcNegateLast('5--3'), '5-3');
  assert.equal(calcNegateLast('2*(-4.5'), '2*(4.5');
  assert.equal(calcNegateLast('7+'), '7+-');
  assert.equal(calcNegateLast('7+-'), '7+');
});

const keys = (s: CalcState, ...ids: string[]) => ids.reduce((st, id) => calcReduce(st, { type: 'key', id }), s);
const typed = (s: CalcState, text: string) => keys(s, ...text);

test('input: evaluate, carry the result on, start afresh', () => {
  let s = typed(calcInitial(), '12*(3+4');
  assert.equal(calcPreview(s), '84');
  s = keys(s, '=');
  assert.equal(s.tape[0]!.value, 84);
  assert.ok(s.fresh);
  s = typed(s, '*2=');
  assert.equal(s.tape[0]!.expr, 'ans*2');
  assert.equal(s.tape[0]!.value, 168);
  s = typed(s, '5');
  assert.equal(s.expr, '5');
  assert.equal(s.tape.length, 2);
});

test('input: operators replace, minus signs, decimals, backspace', () => {
  assert.equal(typed(calcInitial(), '5+*').expr, '5*');
  assert.equal(typed(calcInitial(), '5*-').expr, '5*-');
  assert.equal(typed(calcInitial(), '5*-+').expr, '5+');
  assert.equal(typed(calcInitial(), '5---').expr, '5--');
  assert.equal(typed(calcInitial(), '.5.3').expr, '0.53');
  assert.equal(typed(calcInitial(), '*').expr, 'ans*');
  let s = keys(calcInitial(), 'ans', 'back');
  assert.equal(s.expr, '');
  s = keys(typed(calcInitial(), '12'), 'neg');
  assert.equal(s.expr, '-12');
});

test('input: errors keep the expression; recall, paste, pick, clear tape', () => {
  let s = typed(calcInitial(), '1/0=');
  assert.equal(s.error, 'Divide by zero');
  assert.equal(s.expr, '1/0');
  s = typed(keys(s, 'clear'), '2^10=');
  s = typed(s, '3+3=');
  const up = (st: CalcState) => calcReduce(st, { type: 'recall', dir: 1 } as CalcAction);
  s = up(s);
  assert.equal(s.expr, '3+3');
  s = up(up(s));
  assert.equal(s.expr, '2^10');
  s = calcReduce(s, { type: 'recall', dir: -1 });
  s = calcReduce(s, { type: 'recall', dir: -1 });
  assert.equal(s.expr, '');
  s = calcReduce(s, { type: 'paste', text: '7 × (2 − 1)' });
  assert.equal(s.expr, '7*(2-1)');
  s = calcReduce(keys(s, 'clear'), { type: 'pick', index: 1 });
  assert.equal(s.expr, '1024');
  assert.equal(calcReduce(s, { type: 'clearTape' }).tape.length, 0);
});
