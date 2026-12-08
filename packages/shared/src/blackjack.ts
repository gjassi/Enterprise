/**
 * Nebula Blackjack: one player against the dealer, from a 6-deck shoe.
 *
 * Pure rules, shared by the server (which owns the shoe and every outcome)
 * and the client (which only ever sees face-up cards). Rules:
 *  - Dealer stands on all 17s, including 17 made with an ace counted as 11.
 *  - Blackjack pays 3:2; other wins (doubled and split hands too) pay 1:1; a push returns the bet.
 *  - No insurance, even money or surrender.
 *  - Dealer peeks under an ace or 10-value up card. A dealer blackjack ends the
 *    round at once: the player loses the opening bet, or pushes with a blackjack.
 *  - A player blackjack (dealer none) is paid at once.
 *  - Double on any first two cards, after a split too: one more card, then the hand stands.
 *  - Split any pair, any two 10-value cards included, up to 4 hands. Split aces get
 *    one card each and can't be split again; ace + 10 after a split is 21, not blackjack.
 *  - A hand reaching 21 stands by itself.
 *  - If every player hand busted the dealer turns the hole card over and draws nothing.
 *
 * Cards are numbers 0..51: rank = card % 13 (0 = ace … 12 = king), suit = ⌊card / 13⌋.
 * The shoe is an array with the next card first.
 */
import { CC_UNITS } from './wallet.js';
import type { Rng } from './rng.js';

export type BjCard = number;

export const BJ_RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;
/** Four sci-fi suits; the first two print warm, the last two cool. */
export const BJ_SUITS = ['nova', 'core', 'orbit', 'void'] as const;
export type BjSuit = (typeof BJ_SUITS)[number];

export const BJ_DECKS = 6;
export const BJ_SHOE_SIZE = BJ_DECKS * 52;
/** A fresh shoe is shuffled and appended before a round once this few cards (half a shoe) are left. */
export const BJ_TOPUP_AT = BJ_SHOE_SIZE / 2;
export const BJ_MAX_HANDS = 4;
/** Bet chips, in whole CC. */
export const BJ_CHIPS = [1, 5, 10, 25] as const;

export const bjRank = (c: BjCard) => BJ_RANKS[c % 13]!;
export const bjSuit = (c: BjCard): BjSuit => BJ_SUITS[Math.floor(c / 13)]!;
/** Ace counts 1 here; totals add the 10. */
export const bjValue = (c: BjCard) => Math.min(10, (c % 13) + 1);
export const bjCard = (rank: (typeof BJ_RANKS)[number], suit: BjSuit = 'nova'): BjCard =>
  BJ_SUITS.indexOf(suit) * 13 + BJ_RANKS.indexOf(rank);

/** Low total (aces as 1) and the best total (one ace as 11 when that stays ≤ 21). */
export function bjTotals(cards: readonly BjCard[]): { low: number; best: number } {
  const low = cards.reduce((s, c) => s + bjValue(c), 0);
  const ace = cards.some((c) => c % 13 === 0);
  return { low, best: ace && low + 10 <= 21 ? low + 10 : low };
}
export const bjTotal = (cards: readonly BjCard[]) => bjTotals(cards).best;

/** "7 / 17" while both totals are possible, one number otherwise; a 21 is just "21". */
export function bjTotalLabel(cards: readonly BjCard[]): string {
  const { low, best } = bjTotals(cards);
  return best === low || best === 21 ? String(best) : `${low} / ${best}`;
}

// ---------- shoe ----------

/** randInt(n) returns an integer in [0, n). */
export type RandInt = (n: number) => number;
/** A RandInt from the game's seeded Rng, for fixed shoes in tests. */
export const rngRandInt = (rng: Rng): RandInt => (n) => Math.floor(rng.next() * n);

/** Fisher–Yates, in place. */
export function shuffle<T>(items: T[], randInt: RandInt): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

export function freshShoe(randInt: RandInt): BjCard[] {
  const cards: BjCard[] = [];
  for (let d = 0; d < BJ_DECKS; d++) for (let c = 0; c < 52; c++) cards.push(c);
  return shuffle(cards, randInt);
}

/** Before a round: once half a shoe or less is left, append a freshly shuffled shoe. Returns whether it did. */
export function bjTopUp(shoe: BjCard[], randInt: RandInt): boolean {
  if (shoe.length > BJ_TOPUP_AT) return false;
  shoe.push(...freshShoe(randInt));
  return true;
}

// ---------- rounds ----------

export type BjOutcome = 'blackjack' | 'win' | 'push' | 'lose' | 'bust';
export type BjAction = 'hit' | 'stand' | 'double' | 'split';

export interface BjHand {
  cards: BjCard[];
  /** Whole CC on this hand, a double included. */
  bet: number;
  doubled: boolean;
  /** Came from a split (so 21 in two cards is not blackjack). */
  split: boolean;
  splitAces: boolean;
  done: boolean;
  outcome: BjOutcome | null;
  /** Paid back on settle, stake included, in CC minor units (0 for a loss). */
  payout: number;
}

export interface BjRound {
  /** Chip value and how many are stacked (1, or 2 for Rebet ×2): the opening bet is chip × stack. */
  chip: number;
  stack: 1 | 2;
  hands: BjHand[];
  /** The hand being played. */
  active: number;
  /** dealer[1] is the hole card. */
  dealer: BjCard[];
  holeShown: boolean;
  peeked: boolean;
  phase: 'player' | 'settled';
  /** Counts actions; the client sends it back so a repeated click can't act twice. */
  step: number;
}

/** What happened, in order, so the client can act it out. Face-down cards go out as null. */
export type BjEvent =
  | { t: 'card'; to: 'player'; hand: number; card: BjCard }
  | { t: 'card'; to: 'dealer'; card: BjCard | null; down?: boolean }
  | { t: 'peek'; blackjack: boolean }
  | { t: 'reveal'; card: BjCard }
  | { t: 'split'; hand: number }
  | { t: 'double'; hand: number }
  | { t: 'settle' }
  /** A fresh shoe was shuffled and put under the cards left (before the deal). */
  | { t: 'shuffle' };

export class BjError extends Error {}

export const bjBaseBet = (r: Pick<BjRound, 'chip' | 'stack'>) => r.chip * r.stack;

const isBlackjack = (h: BjHand) => !h.split && h.cards.length === 2 && bjTotal(h.cards) === 21;
const tenOrAce = (c: BjCard) => bjValue(c) === 10 || c % 13 === 0;

function draw(shoe: BjCard[]): BjCard {
  const c = shoe.shift();
  if (c === undefined) throw new Error('The shoe is empty.');
  return c;
}

const newHand = (cards: BjCard[], bet: number, split = false, splitAces = false): BjHand =>
  ({ cards, bet, doubled: false, split, splitAces, done: false, outcome: null, payout: 0 });

/** Deal a round: player, dealer up, player, dealer hole. Peeks, and settles at once on any blackjack. */
export function bjDeal(shoe: BjCard[], chip: number, stack: 1 | 2): { round: BjRound; events: BjEvent[] } {
  const events: BjEvent[] = [];
  const hand = newHand([], chip * stack);
  const round: BjRound = { chip, stack, hands: [hand], active: 0, dealer: [], holeShown: false, peeked: false, phase: 'player', step: 0 };
  const toPlayer = () => { const c = draw(shoe); hand.cards.push(c); events.push({ t: 'card', to: 'player', hand: 0, card: c }); };
  const toDealer = (down: boolean) => {
    const c = draw(shoe);
    round.dealer.push(c);
    events.push(down ? { t: 'card', to: 'dealer', card: c, down } : { t: 'card', to: 'dealer', card: c });
  };
  toPlayer(); toDealer(false); toPlayer(); toDealer(true);

  const dealerBj = bjTotal(round.dealer) === 21;
  if (tenOrAce(round.dealer[0]!)) {
    round.peeked = true;
    events.push({ t: 'peek', blackjack: dealerBj });
  }
  if (dealerBj || isBlackjack(hand)) {
    hand.done = true;
    settle(round, events);
  } else if (bjTotal(hand.cards) === 21) {
    hand.done = true; // can't happen with two cards, kept for safety
  }
  return { round, events };
}

/** Which actions the rules allow on the active hand (money aside). */
export function bjAllowed(round: BjRound): Record<BjAction, boolean> {
  const h = round.phase === 'player' ? round.hands[round.active] : undefined;
  if (!h || h.done) return { hit: false, stand: false, double: false, split: false };
  const two = h.cards.length === 2;
  return {
    hit: true,
    stand: true,
    double: two,
    split: two && !h.splitAces && round.hands.length < BJ_MAX_HANDS && bjValue(h.cards[0]!) === bjValue(h.cards[1]!),
  };
}

/** Extra CC (minor units) an action takes from the balance: one more opening bet for double and split. */
export const bjActionCost = (round: BjRound, action: BjAction) =>
  action === 'double' || action === 'split' ? bjBaseBet(round) * CC_UNITS : 0;

/** Play one action on the active hand. Mutates round and shoe. */
export function bjAct(round: BjRound, shoe: BjCard[], action: BjAction): BjEvent[] {
  if (round.phase !== 'player') throw new BjError('This round is over.');
  if (!bjAllowed(round)[action]) throw new BjError(`You can't ${action} now.`);
  const events: BjEvent[] = [];
  const i = round.active;
  const h = round.hands[i]!;
  const give = (k: number) => {
    const c = draw(shoe);
    round.hands[k]!.cards.push(c);
    events.push({ t: 'card', to: 'player', hand: k, card: c });
  };
  const standAt21 = (x: BjHand) => { if (bjTotals(x.cards).low > 21 || bjTotal(x.cards) === 21) x.done = true; };

  switch (action) {
    case 'hit':
      give(i);
      standAt21(h);
      break;
    case 'stand':
      h.done = true;
      break;
    case 'double':
      h.doubled = true;
      h.bet += bjBaseBet(round);
      events.push({ t: 'double', hand: i });
      give(i);
      h.done = true;
      break;
    case 'split': {
      const aces = h.cards[0]! % 13 === 0;
      const second = h.cards.pop()!;
      h.split = true;
      h.splitAces = aces;
      round.hands.splice(i + 1, 0, newHand([second], bjBaseBet(round), true, aces));
      events.push({ t: 'split', hand: i });
      give(i);
      if (aces) {
        give(i + 1);
        h.done = true;
        round.hands[i + 1]!.done = true;
      } else {
        standAt21(h);
      }
      break;
    }
  }

  // Move on past finished hands; a split hand gets its second card when its turn comes.
  while (round.active < round.hands.length && round.hands[round.active]!.done) {
    round.active++;
    const next = round.hands[round.active];
    if (next && next.cards.length === 1) {
      give(round.active);
      standAt21(next);
    }
  }
  round.step++;
  if (round.active >= round.hands.length) {
    round.active = round.hands.length - 1;
    dealerPlays(round, shoe, events);
  }
  return events;
}

function dealerPlays(round: BjRound, shoe: BjCard[], events: BjEvent[]) {
  round.holeShown = true;
  events.push({ t: 'reveal', card: round.dealer[1]! });
  if (round.hands.some((h) => bjTotals(h.cards).low <= 21)) {
    while (bjTotal(round.dealer) < 17) {
      const c = draw(shoe);
      round.dealer.push(c);
      events.push({ t: 'card', to: 'dealer', card: c });
    }
  }
  settle(round, events);
}

function settle(round: BjRound, events: BjEvent[]) {
  if (!round.holeShown) {
    round.holeShown = true;
    events.push({ t: 'reveal', card: round.dealer[1]! });
  }
  const d = bjTotal(round.dealer);
  const dealerBj = round.dealer.length === 2 && d === 21;
  for (const h of round.hands) {
    const p = bjTotal(h.cards);
    const stake = h.bet * CC_UNITS;
    if (p > 21) h.outcome = 'bust';
    else if (dealerBj) h.outcome = isBlackjack(h) ? 'push' : 'lose';
    else if (isBlackjack(h)) h.outcome = 'blackjack';
    else if (d > 21 || p > d) h.outcome = 'win';
    else if (p === d) h.outcome = 'push';
    else h.outcome = 'lose';
    h.payout = h.outcome === 'blackjack' ? (stake * 5) / 2 : h.outcome === 'win' ? stake * 2 : h.outcome === 'push' ? stake : 0;
    h.done = true;
  }
  round.phase = 'settled';
  events.push({ t: 'settle' });
}

export const bjTotalPayout = (round: BjRound) => round.hands.reduce((s, h) => s + h.payout, 0);

// ---------- what the browser sees ----------

export interface BjPublicRound extends Omit<BjRound, 'dealer'> {
  /** The hole card is null until the dealer turns it over. */
  dealer: (BjCard | null)[];
  allowed: Record<BjAction, boolean>;
}

export interface BjView {
  round: BjPublicRound | null;
  /** CC minor units, or null without a CosmoBank account. */
  balance: number | null;
  chips: readonly number[];
  /** Cards left in the shoe (a count only). */
  shoeLeft: number;
  /** What this request did, in order (empty when just loading). */
  events: BjEvent[];
}

export function bjPublic(round: BjRound): BjPublicRound {
  return {
    ...round,
    hands: round.hands.map((h) => ({ ...h, cards: [...h.cards] })),
    dealer: round.holeShown ? [...round.dealer] : round.dealer.map((c, i) => (i === 1 ? null : c)),
    allowed: bjAllowed(round),
  };
}

export const bjPublicEvents = (events: BjEvent[]): BjEvent[] =>
  events.map((e) => (e.t === 'card' && e.to === 'dealer' && e.down ? { ...e, card: null } : e));
