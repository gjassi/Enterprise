import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from './rng.js';
import {
  BJ_MAX_HANDS, BJ_SHOE_SIZE, BJ_TOPUP_AT, bjAct, bjAllowed, bjCard, bjDeal, bjPublic, bjPublicEvents, bjTopUp, bjTotal,
  bjTotalLabel, bjTotalPayout, freshShoe, rngRandInt, shuffle, type BjCard,
} from './blackjack.js';

type R = Parameters<typeof bjCard>[0];
/** A fixed shoe: the given ranks on top (deal order: player, dealer up, player, dealer hole, then draws), a seeded shoe below. */
const shoe = (...ranks: R[]): BjCard[] => [...ranks.map((r, i) => bjCard(r, i % 2 ? 'orbit' : 'nova')), ...freshShoe(rngRandInt(new Rng(99)))];
const cards = (...ranks: R[]) => ranks.map((r) => bjCard(r));

test('a seeded shuffle is a fixed permutation of 6 full decks', () => {
  const a = freshShoe(rngRandInt(new Rng(7)));
  const b = freshShoe(rngRandInt(new Rng(7)));
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, freshShoe(rngRandInt(new Rng(8))));
  assert.equal(a.length, BJ_SHOE_SIZE);
  const counts = new Map<number, number>();
  for (const c of a) counts.set(c, (counts.get(c) ?? 0) + 1);
  assert.equal(counts.size, 52);
  assert.ok([...counts.values()].every((n) => n === 6));
  // Fisher–Yates visits each index once from the top: identity when randInt always picks i.
  assert.deepEqual(shuffle([1, 2, 3, 4], (n) => n - 1), [1, 2, 3, 4]);
});

test('totals: both values while possible, one number otherwise, 21 alone', () => {
  assert.equal(bjTotalLabel(cards('A', '6')), '7 / 17');
  assert.equal(bjTotalLabel(cards('A', '6', '9')), '16');
  assert.equal(bjTotalLabel(cards('A', 'K')), '21');
  assert.equal(bjTotalLabel(cards('A', '4', '6')), '21');
  assert.equal(bjTotalLabel(cards('A', 'A')), '2 / 12');
  assert.equal(bjTotalLabel(cards('K', 'Q', '5')), '25');
  assert.equal(bjTotal(cards('A', 'A', '9')), 21);
});

test('the shoe tops up with a fresh shuffled shoe once half is used', () => {
  const s = freshShoe(rngRandInt(new Rng(1)));
  assert.equal(bjTopUp(s, rngRandInt(new Rng(2))), false);
  s.splice(0, BJ_SHOE_SIZE - BJ_TOPUP_AT - 1); // one card more than half left
  assert.equal(bjTopUp(s, rngRandInt(new Rng(2))), false);
  s.shift();
  const left = [...s];
  assert.equal(bjTopUp(s, rngRandInt(new Rng(2))), true);
  assert.equal(s.length, BJ_TOPUP_AT + BJ_SHOE_SIZE);
  assert.deepEqual(s.slice(0, left.length), left, 'the cards left stay on top');
});

test('deal order is player, dealer up, player, dealer hole; the hole is hidden', () => {
  const s = shoe('9', '7', '5', 'K');
  const { round, events } = bjDeal(s, 5, 1);
  assert.deepEqual(round.hands[0]!.cards, [bjCard('9', 'nova'), bjCard('5', 'nova')]);
  assert.deepEqual(round.dealer, [bjCard('7', 'orbit'), bjCard('K', 'orbit')]);
  assert.equal(round.peeked, false);
  const pub = bjPublic(round);
  assert.deepEqual(pub.dealer, [bjCard('7', 'orbit'), null]);
  const ev = bjPublicEvents(events);
  assert.deepEqual(ev.map((e) => (e.t === 'card' ? `${e.to}:${e.card === null ? '?' : 'up'}` : e.t)), ['player:up', 'dealer:up', 'player:up', 'dealer:?']);
  assert.ok(events.some((e) => e.t === 'card' && e.card === bjCard('K', 'orbit')), 'the server copy has the hole card');
  assert.equal(s.length, BJ_SHOE_SIZE, 'four cards drawn from the shoe');
});

test('player blackjack pays 3:2 at once', () => {
  const { round } = bjDeal(shoe('A', '9', 'K', '7'), 5, 1);
  assert.equal(round.phase, 'settled');
  assert.equal(round.hands[0]!.outcome, 'blackjack');
  assert.equal(bjTotalPayout(round), 1250); // 5 back + 7.50
  assert.equal(round.holeShown, true);
});

test('dealer peeks under an ace or ten and ends the round on blackjack', () => {
  let { round, events } = bjDeal(shoe('9', 'A', '8', 'Q'), 10, 1);
  assert.equal(round.peeked, true);
  assert.deepEqual(events.find((e) => e.t === 'peek'), { t: 'peek', blackjack: true });
  assert.equal(round.phase, 'settled');
  assert.equal(round.hands[0]!.outcome, 'lose');
  assert.equal(bjTotalPayout(round), 0);

  // Player blackjack against dealer blackjack pushes.
  ({ round } = bjDeal(shoe('A', 'K', 'J', 'A'), 10, 1));
  assert.equal(round.hands[0]!.outcome, 'push');
  assert.equal(bjTotalPayout(round), 1000);

  // Peek with nothing underneath: play on, hole still hidden.
  ({ round, events } = bjDeal(shoe('9', 'K', '8', '6'), 10, 1));
  assert.deepEqual(events.find((e) => e.t === 'peek'), { t: 'peek', blackjack: false });
  assert.equal(round.phase, 'player');
  assert.equal(bjPublic(round).dealer[1], null);

  // No peek under a 9.
  ({ round } = bjDeal(shoe('9', '9', '8', 'A'), 10, 1));
  assert.equal(round.peeked, false);
});

test('dealer stands on 17 made with an ace as 11 and draws to 17', () => {
  let s = shoe('10', 'A', '8', '6'); // dealer A+6
  let { round } = bjDeal(s, 1, 1);
  bjAct(round, s, 'stand');
  assert.equal(round.dealer.length, 2);
  assert.equal(round.hands[0]!.outcome, 'win'); // 18 v 17
  assert.equal(bjTotalPayout(round), 200);

  s = shoe('10', '5', '7', '6', '3', '4'); // dealer 11, draws 3 (14), 4 (18)
  ({ round } = bjDeal(s, 1, 1));
  bjAct(round, s, 'stand');
  assert.equal(bjTotal(round.dealer), 18);
  assert.equal(round.hands[0]!.outcome, 'lose');

  s = shoe('10', '6', '7', '10', '9'); // dealer 16 draws 9 and busts
  ({ round } = bjDeal(s, 1, 1));
  bjAct(round, s, 'stand');
  assert.equal(round.hands[0]!.outcome, 'win');

  s = shoe('10', '7', '7', '10'); // 17 v 17
  ({ round } = bjDeal(s, 1, 1));
  bjAct(round, s, 'stand');
  assert.equal(round.hands[0]!.outcome, 'push');
  assert.equal(bjTotalPayout(round), 100);
});

test('a bust ends the hand; with every hand busted the dealer reveals but draws nothing', () => {
  const s = shoe('10', '5', '6', '6', 'K', '9');
  const { round } = bjDeal(s, 1, 1);
  const events = bjAct(round, s, 'hit');
  assert.equal(round.phase, 'settled');
  assert.equal(round.hands[0]!.outcome, 'bust');
  assert.equal(round.dealer.length, 2);
  assert.ok(events.some((e) => e.t === 'reveal'));
  assert.equal(s[0], bjCard('9', 'orbit'), 'the 9 was not drawn');
});

test('reaching 21 stands by itself', () => {
  const s = shoe('5', '9', '6', '8', 'K', '2');
  const { round } = bjDeal(s, 1, 1);
  bjAct(round, s, 'hit');
  assert.equal(bjTotal(round.hands[0]!.cards), 21);
  assert.equal(round.phase, 'settled');
  assert.equal(round.hands[0]!.outcome, 'win'); // dealer 17
});

test('double: one card, then stand; bet doubled, paid 1:1', () => {
  const s = shoe('6', '9', '5', '7', 'K', '2'); // 11, double gets K = 21; dealer 16 + 2 = 18
  const { round } = bjDeal(s, 5, 1);
  assert.equal(bjAllowed(round).double, true);
  bjAct(round, s, 'double');
  const h = round.hands[0]!;
  assert.equal(h.cards.length, 3);
  assert.equal(h.bet, 10);
  assert.equal(h.outcome, 'win');
  assert.equal(bjTotalPayout(round), 2000);
  // A doubled hand that stays low still gets just the one card.
  const s2 = shoe('2', '9', '3', '7', '2', '5');
  const r2 = bjDeal(s2, 5, 1).round;
  bjAct(r2, s2, 'double');
  assert.equal(r2.hands[0]!.cards.length, 3);
  assert.equal(r2.phase, 'settled');
  assert.throws(() => bjAct(r2, s2, 'hit'), /over/);
});

test('no double after a hit', () => {
  const s = shoe('2', '9', '3', '7', '2');
  const { round } = bjDeal(s, 1, 1);
  bjAct(round, s, 'hit');
  assert.equal(bjAllowed(round).double, false);
  assert.throws(() => bjAct(round, s, 'double'), /can't double/);
});

test('split: each hand gets its second card in turn, then plays left to right; double after split', () => {
  // Player 8,8; dealer 6 up, 10 hole. Hand 1 gets 3 (11) and doubles: K. Hand 2 gets 9 (17), stands. Dealer 16 draws 7: 23.
  const s = shoe('8', '6', '8', '10', '3', 'K', '9', '7');
  const { round } = bjDeal(s, 5, 2);
  assert.equal(bjAllowed(round).split, true);
  let ev = bjAct(round, s, 'split');
  assert.equal(round.hands.length, 2);
  assert.deepEqual(round.hands.map((h) => h.cards.length), [2, 1], 'only the active hand has its second card');
  assert.deepEqual(round.hands.map((h) => h.bet), [10, 10]);
  assert.deepEqual(ev.map((e) => e.t), ['split', 'card']);
  bjAct(round, s, 'double');
  assert.equal(round.active, 1);
  assert.equal(round.hands[1]!.cards.length, 2, 'the next hand got its second card when its turn came');
  ev = bjAct(round, s, 'stand');
  assert.equal(round.phase, 'settled');
  assert.deepEqual(round.hands.map((h) => [h.bet, h.outcome]), [[20, 'win'], [10, 'win']]);
  assert.equal(bjTotalPayout(round), 6000);
});

test('split any two ten-value cards; ace + ten after a split is 21 paid 1:1, not blackjack', () => {
  const s = shoe('K', '9', 'Q', '8', 'A', '9', '10');
  const { round } = bjDeal(s, 1, 1);
  assert.equal(bjAllowed(round).split, true);
  bjAct(round, s, 'split'); // hand 1: K + A = 21, stands itself; hand 2: Q + 9
  assert.equal(round.hands[0]!.done, true);
  assert.equal(round.active, 1);
  bjAct(round, s, 'stand'); // dealer 17 stands
  assert.deepEqual(round.hands.map((h) => h.outcome), ['win', 'win']);
  assert.equal(round.hands[0]!.payout, 200);
  // Unequal ten-value pairs only: K + 9 can't split.
  const r2 = bjDeal(shoe('K', '9', '9', '8'), 1, 1).round;
  assert.equal(bjAllowed(r2).split, false);
});

test('split aces get one card each and cannot split again', () => {
  const s = shoe('A', '9', 'A', '8', 'A', 'K', '5');
  const { round } = bjDeal(s, 1, 1);
  bjAct(round, s, 'split');
  assert.equal(round.phase, 'settled', 'both hands done at once, dealer played');
  assert.deepEqual(round.hands.map((h) => h.cards.length), [2, 2]);
  assert.equal(round.hands[0]!.splitAces, true);
  assert.deepEqual(round.hands.map((h) => h.outcome), ['lose', 'win']); // A+A = 12, A+K = 21 v 17
  assert.equal(round.hands[1]!.payout, 200);

  // A third ace on a split ace hand is just a card: no re-split, no hit.
  const s2 = shoe('A', '9', 'A', '8', 'A', 'A', '5');
  const r2 = bjDeal(s2, 1, 1).round;
  bjAct(r2, s2, 'split');
  assert.equal(r2.phase, 'settled');
  assert.equal(r2.hands.length, 2);
});

test('re-split up to four hands', () => {
  const s = shoe('8', '7', '8', '10', '8', '8', '8', '2', '10', '10', '10', '10');
  const { round } = bjDeal(s, 1, 1);
  bjAct(round, s, 'split'); // hands: [8,8] [8]
  bjAct(round, s, 'split'); // [8,8] [8] [8]
  bjAct(round, s, 'split'); // [8,8] [8] [8] [8]
  assert.equal(round.hands.length, BJ_MAX_HANDS);
  assert.deepEqual(round.hands[0]!.cards.map((c) => c % 13), [7, 7]);
  assert.equal(bjAllowed(round).split, false, 'a fifth hand is not allowed');
  assert.throws(() => bjAct(round, s, 'split'), /can't split/);
  bjAct(round, s, 'hit'); // 8,8,2 = 18
  bjAct(round, s, 'stand');
  for (let k = 1; k < 4; k++) bjAct(round, s, 'stand'); // 8 + 10 each
  assert.equal(round.phase, 'settled'); // dealer 17
  assert.deepEqual(round.hands.map((h) => h.outcome), ['win', 'win', 'win', 'win']);
});

test('settled split hands: a busted hand loses even when the dealer busts', () => {
  const s = shoe('9', '6', '9', '10', '5', 'K', '10', '8');
  const { round } = bjDeal(s, 1, 1);
  bjAct(round, s, 'split'); // hand 1: 9,5 = 14
  bjAct(round, s, 'hit'); // K: bust → hand 2 gets 10 (19)
  bjAct(round, s, 'stand'); // dealer 16 + 8 = 24
  assert.deepEqual(round.hands.map((h) => h.outcome), ['bust', 'win']);
});
