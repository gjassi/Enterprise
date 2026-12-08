import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as RKeyboardEvent, type RefObject } from 'react';
import {
  BJ_CHIPS, CC_UNITS, bjTotalLabel, bjTotals, formatCC,
  type BjAction, type BjCard, type BjEvent, type BjOutcome, type BjView,
} from '@enterprise/shared';
import { refreshWallet } from '../../wallet/store';
import { call } from '../api';
import type { GameProps } from '../NebulaApp';
import { CardFace } from './Card';
import './blackjack.css';

/*
 * Nebula Blackjack. The server deals and decides everything; this table acts
 * out the events each request returns (cards sliding from the shoe, the peek,
 * the hole card turning over), then settles on the server's view.
 */

const DEAL_MS = 380;
const DEALER_PAUSE_MS = 160;
const PEEK_MS = 950;
const REVEAL_MS = 420;
const SPLIT_MS = 320;

interface TCard { c: BjCard | null; fresh: boolean; fromSplit?: boolean }
interface THand {
  id: number;
  cards: TCard[];
  /** 1, or 2 once doubled: each stack is `stack` chips of `chip`. */
  stacks: number;
  split: boolean;
  outcome: BjOutcome | null;
  payout: number;
  bet: number;
}
interface Table {
  hands: THand[];
  dealer: TCard[];
  active: number;
  chip: number | null;
  stack: 1 | 2;
  phase: 'betting' | 'player' | 'dealer' | 'settled';
  peek: boolean;
}

let nextId = 1;
const emptyHand = (bet = 0): THand => ({ id: nextId++, cards: [], stacks: 1, split: false, outcome: null, payout: 0, bet });
const bettingTable = (chip: number | null, stack: 1 | 2 = 1): Table =>
  ({ hands: [emptyHand(chip ? chip * stack : 0)], dealer: [], active: 0, chip, stack, phase: 'betting', peek: false });

/** The server's view as a table, keeping hand ids from the table on screen so nothing re-mounts. */
function fromView(v: BjView, prev: Table | null): Table {
  const r = v.round;
  if (!r) return bettingTable(null);
  return {
    hands: r.hands.map((h, i) => ({
      id: prev?.hands[i]?.id ?? nextId++,
      cards: h.cards.map((c) => ({ c, fresh: false })),
      stacks: h.doubled ? 2 : 1,
      split: h.split,
      outcome: h.outcome,
      payout: h.payout,
      bet: h.bet,
    })),
    dealer: r.dealer.map((c) => ({ c, fresh: false })),
    active: r.active,
    chip: r.chip,
    stack: r.stack,
    phase: r.phase === 'settled' ? 'settled' : 'player',
    peek: false,
  };
}

const CHIP_CLASS: Record<number, string> = { 1: 'c1', 5: 'c5', 10: 'c10', 25: 'c25' };
export const Chip = ({ value }: { value: number }) => <span className={`bj-chip ${CHIP_CLASS[value] ?? ''}`}>{value}</span>;

function ChipStack({ chip, count }: { chip: number; count: number }) {
  return (
    <span className="bj-stack" style={{ height: `calc(var(--chip) + ${(count - 1) * 4}px)` }}>
      {Array.from({ length: count }, (_, i) => <span key={i} style={{ bottom: `${i * 4}px` }}><Chip value={chip} /></span>)}
    </span>
  );
}

/** A card that slides in from the shoe when fresh, and turns over when it stops being face down. */
function DealtCard({ tc, shoeRef, className = '' }: { tc: TCard; shoeRef: RefObject<HTMLDivElement | null>; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const prev = useRef(tc.c);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!tc.fresh || !el) return;
    if (tc.fromSplit) {
      el.animate([{ transform: 'translateX(-70%)', opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: SPLIT_MS, easing: 'ease-out' });
      return;
    }
    const shoe = shoeRef.current?.getBoundingClientRect();
    if (!shoe) return;
    const r = el.getBoundingClientRect();
    const k = el.offsetWidth ? r.width / el.offsetWidth : 1; // the desktop may be scaled
    const dx = (shoe.left + shoe.width / 2 - (r.left + r.width / 2)) / k;
    const dy = (shoe.top + shoe.height / 2 - (r.top + r.height / 2)) / k;
    el.animate(
      [{ transform: `translate(${dx}px, ${dy}px) rotate(-14deg) scale(0.85)`, opacity: 0.6 }, { transform: 'none', opacity: 1 }],
      { duration: DEAL_MS, easing: 'cubic-bezier(0.2, 0.8, 0.25, 1)' },
    );
  }, []); // mount only: a card is dealt once
  useLayoutEffect(() => {
    if (prev.current === null && tc.c !== null) {
      ref.current?.animate([{ transform: 'rotateY(90deg)' }, { transform: 'none' }], { duration: 260, easing: 'ease-out' });
    }
    prev.current = tc.c;
  }, [tc.c]);
  return <CardFace ref={ref} card={tc.c} className={className} />;
}

/** The live total under a hand: both values while both are possible, BLACKJACK, BUST and 21 styled apart. */
function Total({ cards, blackjack }: { cards: TCard[]; blackjack: boolean }) {
  const shown = cards.flatMap((t) => (t.c === null ? [] : [t.c]));
  if (!shown.length) return <span className="bj-total-slot" />;
  const { low, best } = bjTotals(shown);
  const [text, cls] = blackjack ? ['BLACKJACK', 'bj'] : low > 21 ? ['BUST', 'bust'] : best === 21 ? ['21', 'x21'] : [bjTotalLabel(shown), ''];
  return <span className="bj-total-slot"><span key={text} className={`bj-total ${cls}`}>{text}</span></span>;
}

const OUTCOME_TEXT: Record<BjOutcome, string> = { blackjack: 'Blackjack', win: 'Win', push: 'Push', lose: 'Lose', bust: 'Bust' };

export function BlackjackGame({ active, focused, onBack }: GameProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const shoeRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<BjView | null>(null);
  const [table, setTable] = useState<Table>(() => bettingTable(null));
  const tableRef = useRef(table);
  tableRef.current = table;
  const [balance, setBalance] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [lastChip, setLastChip] = useState<number | null>(null);
  const skip = useRef(false);
  const waiter = useRef<(() => void) | null>(null);

  const apply = useCallback((v: BjView, prev: Table | null) => {
    setView(v);
    setBalance(v.balance);
    const t = fromView(v, prev);
    if (v.round) setLastChip(v.round.chip);
    setTable(t);
  }, []);

  const load = useCallback(() => call<BjView>('/api/nebula/blackjack').then((v) => {
    setError('');
    setBalance(v.balance);
    setView(v);
    if (v.round?.phase === 'player') apply(v, null);
    else if (v.round) setLastChip(v.round.chip);
  }, (e: Error) => setError(e.message)), [apply]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (active && !busy && view?.round?.phase !== 'player') call<BjView>('/api/nebula/blackjack').then((v) => setBalance(v.balance), () => {}); }, [active]); // refresh the balance when the window comes back to the front
  useEffect(() => { if (focused) rootRef.current?.focus({ preventScroll: true }); }, [focused]);

  const wait = (ms: number) => (skip.current || ms <= 0 ? Promise.resolve() : new Promise<void>((res) => {
    const done = () => { clearTimeout(id); waiter.current = null; res(); };
    const id = setTimeout(done, ms);
    waiter.current = done;
  }));

  /** Act out the events from `start`, then settle on the server's view. */
  async function play(start: Table, events: BjEvent[], final: BjView) {
    skip.current = false;
    let t = start;
    const commit = (next: Table) => { t = next; setTable(next); };
    const onHand = (i: number, f: (h: THand) => THand) => t.hands.map((h, k) => (k === i ? f(h) : h));
    for (const e of events) {
      switch (e.t) {
        case 'shuffle':
          setNote('A fresh shoe is shuffled in.');
          await wait(600);
          break;
        case 'card':
          if (e.to === 'dealer') {
            await wait(DEALER_PAUSE_MS);
            commit({ ...t, dealer: [...t.dealer, { c: e.card, fresh: !skip.current }] });
          } else {
            commit({ ...t, active: e.hand, hands: onHand(e.hand, (h) => ({ ...h, cards: [...h.cards, { c: e.card, fresh: !skip.current }] })) });
          }
          await wait(DEAL_MS);
          break;
        case 'peek':
          commit({ ...t, peek: true });
          setNote('Dealer checks for blackjack…');
          await wait(PEEK_MS);
          commit({ ...t, peek: false });
          setNote('');
          break;
        case 'reveal':
          commit({ ...t, phase: 'dealer', dealer: t.dealer.map((d, i) => (i === 1 ? { c: e.card, fresh: false } : d)) });
          await wait(REVEAL_MS);
          break;
        case 'split': {
          const h = t.hands[e.hand]!;
          const moved = h.cards[1]!;
          const hands = [...t.hands];
          hands.splice(e.hand, 1, { ...h, split: true, cards: [h.cards[0]!] }, { ...emptyHand(h.bet), split: true, cards: [{ ...moved, fresh: true, fromSplit: true }] });
          commit({ ...t, hands });
          await wait(SPLIT_MS);
          break;
        }
        case 'double':
          commit({ ...t, hands: onHand(e.hand, (h) => ({ ...h, stacks: 2 })) });
          await wait(200);
          break;
        case 'settle':
          break;
      }
    }
    setNote('');
    apply(final, t);
  }

  async function send(path: string, body: unknown, start: Table, undo?: Table) {
    if (busy) return;
    rootRef.current?.focus({ preventScroll: true });
    setBusy(true);
    setError('');
    try {
      const v = await call<BjView>(path, body);
      // Show the bet taken now; any winnings land when the cards have been played out.
      const paid = v.round?.phase === 'settled' ? v.round.hands.reduce((s, h) => s + h.payout, 0) : 0;
      if (v.balance !== null) setBalance(v.balance - paid);
      await play(start, v.events, v);
      refreshWallet();
    } catch (e) {
      const err = e as Error & { data?: { view?: BjView } };
      setError(err.message);
      if (err.data?.view) apply(err.data.view, tableRef.current);
      else if (undo) setTable(undo);
    } finally {
      setBusy(false);
    }
  }

  const deal = (chip: number, stack: 1 | 2) => {
    const start = bettingTable(chip, stack);
    setLastChip(chip);
    send('/api/nebula/blackjack/deal', { chip, stack }, { ...start, phase: 'player' }, start);
  };
  const act = (action: BjAction) => send('/api/nebula/blackjack/action', { action, step: view?.round?.step }, tableRef.current);

  const round = view?.round ?? null;
  const inPlay = round?.phase === 'player' && table.phase === 'player';
  const betting = !busy && !inPlay;
  const placed = table.phase === 'betting' ? table.chip : null;
  const canAfford = (units: number) => balance !== null && balance >= units;
  const extra = round ? round.chip * round.stack * CC_UNITS : 0;
  const allowed = inPlay && !busy ? round!.allowed : null;

  function pickChip(c: number) {
    if (!betting) return;
    setError('');
    setTable(bettingTable(c));
  }

  function onKey(e: RKeyboardEvent) {
    if ((e.target as HTMLElement).tagName === 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) return;
    const k = e.key.toLowerCase();
    const keys: Record<string, BjAction> = { h: 'hit', s: 'stand', d: 'double', p: 'split' };
    if (allowed && keys[k] && allowed[keys[k]!] && (keys[k] === 'hit' || keys[k] === 'stand' || canAfford(extra))) { e.preventDefault(); act(keys[k]!); }
    else if ((e.key === 'Enter' || e.key === ' ') && betting) {
      e.preventDefault();
      if (placed && canAfford(placed * CC_UNITS)) deal(placed, 1);
      else if (lastChip && canAfford(lastChip * CC_UNITS)) deal(lastChip, 1);
    }
  }

  const dealerTurn = busy && table.phase === 'dealer';
  function skipAhead() {
    if (!dealerTurn) return;
    skip.current = true;
    waiter.current?.();
  }

  // Result line for a settled round.
  let result: { text: string; cls: string } | null = null;
  if (!busy && table.phase === 'settled') {
    const bet = table.hands.reduce((s, h) => s + h.bet, 0) * CC_UNITS;
    const paid = table.hands.reduce((s, h) => s + h.payout, 0);
    const net = paid - bet;
    const bj = table.hands.some((h) => h.outcome === 'blackjack');
    result = net > 0 ? { text: `${bj ? 'Blackjack! ' : 'You win '}${formatCC(net, { signed: true })}`, cls: 'win' }
      : net === 0 ? { text: 'Push: your bet comes back.', cls: 'push' }
      : { text: `Dealer wins ${formatCC(-net)}.`, cls: 'lose' };
  }

  const n = table.hands.length;
  const dealerBj = table.dealer.length === 2 && table.dealer.every((d) => d.c !== null) && bjTotals(table.dealer.map((d) => d.c!)).best === 21;

  return (
    <div className="bj-app" ref={rootRef} tabIndex={0} onKeyDown={onKey}>
      <div className="bj-top">
        <button className="lnc-back" onClick={onBack} disabled={busy}>‹ Casino</button>
        <div className="bj-title">NEBULA <span>BLACKJACK</span></div>
        <div className="bj-bal"><span>Balance</span><strong>{balance === null ? '…' : formatCC(balance)}</strong></div>
      </div>

      {view && view.balance === null ? (
        <div className="bj-closed">
          <p>Blackjack plays with CosmoCoin.</p>
          <p>Install CosmoBank from CosmoStore and open an account to play.</p>
          <button className="bj-btn" onClick={load}>Check again</button>
        </div>
      ) : (
        <>
          <div className={`bj-table${dealerTurn ? ' skippable' : ''}`} onClick={skipAhead}>
            <div className="bj-shoe" ref={shoeRef} title={view ? `${view.shoeLeft} cards in the shoe` : undefined}>
              <span /><span /><span />
              <em>{view?.shoeLeft ?? ''}</em>
            </div>
            <div className="bj-dealer">
              <div className="bj-cards">
                {table.dealer.map((d, i) => (
                  <DealtCard key={i} tc={d} shoeRef={shoeRef} className={i === 1 && table.peek ? 'peek' : ''} />
                ))}
              </div>
              <Total cards={table.dealer} blackjack={dealerBj} />
            </div>

            <div className="bj-note" aria-live="polite">
              {note ? <span>{note}</span>
                : result ? <span className={`bj-result ${result.cls}`}>{result.text}</span>
                : dealerTurn ? <span className="bj-dim">Dealer plays… click to skip</span>
                : table.phase === 'betting' && !busy ? <span className="bj-dim">{placed ? 'Place your bet to deal.' : 'Pick a chip to bet.'}</span>
                : null}
            </div>
            <div className="bj-rules">Blackjack pays 3 to 2 · Dealer stands on all 17s</div>

            <div className={`bj-hands n${n}`}>
              {table.hands.map((h, i) => {
                const isActive = (busy || inPlay) && n > 1 && i === table.active && table.phase === 'player';
                const lost = !busy && (h.outcome === 'lose' || h.outcome === 'bust');
                const bj = h.outcome === 'blackjack' || (!h.split && n === 1 && h.cards.length === 2 && h.cards.every((c) => c.c !== null)
                  && bjTotals(h.cards.map((c) => c.c!)).best === 21);
                return (
                  <div key={h.id} className={`bj-hand${isActive ? ' active' : ''}`}>
                    <div className="bj-cards">{h.cards.map((c, k) => <DealtCard key={k} tc={c} shoeRef={shoeRef} />)}</div>
                    <Total cards={h.cards} blackjack={bj} />
                    <div className={`bj-bet${lost ? ' taken' : ''}`}>
                      {table.chip !== null && Array.from({ length: h.stacks }, (_, s) => <ChipStack key={s} chip={table.chip!} count={table.stack} />)}
                    </div>
                    {!busy && h.outcome && n > 1 && <div className={`bj-outcome o-${h.outcome}`}>{OUTCOME_TEXT[h.outcome]}</div>}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bj-controls">
            {inPlay || (busy && table.phase !== 'betting') ? (
              <div className="bj-actions">
                <button className="bj-act" disabled={!allowed?.hit} onClick={() => act('hit')}>Hit</button>
                <button className="bj-act" disabled={!allowed?.stand} onClick={() => act('stand')}>Stand</button>
                <button className="bj-act" disabled={!allowed?.double || !canAfford(extra)} onClick={() => act('double')}
                  title={allowed?.double && !canAfford(extra) ? 'Not enough CC to double' : undefined}>Double</button>
                <button className="bj-act" disabled={!allowed?.split || !canAfford(extra)} onClick={() => act('split')}
                  title={allowed?.split && !canAfford(extra) ? 'Not enough CC to split' : undefined}>Split</button>
              </div>
            ) : (
              <div className="bj-betting">
                <div className="bj-tray" role="radiogroup" aria-label="Chip">
                  {(view?.chips ?? BJ_CHIPS).map((c) => (
                    <button key={c} role="radio" aria-checked={placed === c} className={`bj-chip-btn${placed === c ? ' on' : ''}`}
                      disabled={busy || !canAfford(c * CC_UNITS)} onClick={() => pickChip(c)} aria-label={`${c} CC chip`}>
                      <Chip value={c} />
                    </button>
                  ))}
                </div>
                {placed ? (
                  <button className="bj-deal" disabled={busy || !canAfford(placed * CC_UNITS)} onClick={() => deal(placed, 1)}>Place bet</button>
                ) : lastChip ? (
                  <div className="bj-rebet">
                    <button className="bj-deal" disabled={busy || !canAfford(lastChip * CC_UNITS)} onClick={() => deal(lastChip, 1)}>
                      Rebet <Chip value={lastChip} />
                    </button>
                    <button className="bj-deal alt" disabled={busy || !canAfford(2 * lastChip * CC_UNITS)} onClick={() => deal(lastChip, 2)}>
                      Rebet ×2 <Chip value={lastChip} /><Chip value={lastChip} />
                    </button>
                  </div>
                ) : (
                  <button className="bj-deal" disabled>Place bet</button>
                )}
              </div>
            )}
          </div>
          {error && <p className="bj-error">{error}</p>}
          <div className="bj-keys">H hit · S stand · D double · P split · Enter deal</div>
        </>
      )}
    </div>
  );
}
