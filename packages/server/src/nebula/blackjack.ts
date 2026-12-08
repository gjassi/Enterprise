/**
 * Nebula Blackjack endpoints. The server owns the shoe and the round (stored
 * per user in blackjack_tables) and plays them with the rules in
 * shared/blackjack.ts; the browser only gets the public view, which hides the
 * hole card until the dealer turns it over and never shows the shoe.
 *
 * Money moves when it happens: the bet, each split and each double are debited
 * as they're made (refused if the balance can't cover them), and a settled
 * round pays back in one line. Each request runs in one transaction with the
 * account and table rows locked.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { randomInt } from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
  BJ_CHIPS, BJ_SHOE_SIZE, BjError, CC_UNITS, bjAct, bjActionCost, bjBaseBet, bjDeal, bjPublic, bjPublicEvents, bjTopUp,
  bjTotalPayout, formatCC, freshShoe,
  type BjAction, type BjEvent, type BjRound, type BjView, type RandInt,
} from '@enterprise/shared';
import { db, type Tx } from '../db/client.js';
import { blackjackTables } from '../db/schema.js';
import { WalletError, getAccount, post } from '../wallet/ledger.js';

type RequireUser = (req: FastifyRequest, reply: FastifyReply) => Promise<number | null>;

const secureInt: RandInt = (n) => randomInt(0, n);
const ACTIONS: readonly BjAction[] = ['hit', 'stand', 'double', 'split'];

/** A refusal that also carries the current view, so the client can resync. */
class Conflict extends Error {
  constructor(message: string, readonly view: BjView) { super(message); }
}

const view = (shoe: number[], round: BjRound | null, balance: number | null, events: BjEvent[] = []): BjView => ({
  round: round ? bjPublic(round) : null,
  balance,
  chips: BJ_CHIPS,
  shoeLeft: shoe.length,
  events: bjPublicEvents(events),
});

/** The user's table row, created with a fresh shoe on first use, locked until the transaction ends. */
async function lockTable(tx: Tx, userId: number) {
  const q = () => tx.select().from(blackjackTables).where(eq(blackjackTables.userId, userId)).for('update');
  let [row] = await q();
  if (!row) {
    await tx.insert(blackjackTables).values({ userId, shoe: freshShoe(secureInt), round: null }).onConflictDoNothing();
    [row] = await q();
  }
  return row!;
}

async function save(tx: Tx, userId: number, shoe: number[], round: BjRound | null) {
  await tx.update(blackjackTables).set({ shoe, round, updatedAt: new Date() }).where(eq(blackjackTables.userId, userId));
}

/** Pay a settled round back in one line. Returns the balance after, or null if nothing was paid. */
async function payOut(tx: Tx, userId: number, round: BjRound): Promise<number | null> {
  if (round.phase !== 'settled') return null;
  const paid = bjTotalPayout(round);
  if (!paid) return null;
  const memo = `paid ${formatCC(paid)} (${round.hands.map((h) => h.outcome).join(', ')})`;
  const { entry } = await post(tx, userId, { amount: paid, kind: 'blackjack', memo });
  return entry.balanceAfter;
}

async function needAccount(tx: Tx, userId: number) {
  const acct = await getAccount(tx, userId, { lock: true });
  if (!acct) throw new WalletError('You need a CosmoBank account to play. Install CosmoBank from CosmoStore and open one.');
  return acct;
}

function fail(reply: FastifyReply, e: unknown) {
  if (e instanceof Conflict) return reply.code(409).send({ error: e.message, view: e.view });
  if (e instanceof WalletError || e instanceof BjError) return reply.code(400).send({ error: e.message });
  throw e;
}

export function registerBlackjackRoutes(app: FastifyInstance, requireUser: RequireUser) {
  app.get('/api/nebula/blackjack', async (req, reply) => {
    const userId = await requireUser(req, reply);
    if (!userId) return;
    return db.transaction(async (tx) => {
      const acct = await getAccount(tx, userId);
      const [row] = await tx.select().from(blackjackTables).where(eq(blackjackTables.userId, userId));
      return row ? view(row.shoe, row.round, acct?.balance ?? null) : { ...view([], null, acct?.balance ?? null), shoeLeft: BJ_SHOE_SIZE };
    });
  });

  app.post<{ Body: { chip?: unknown; stack?: unknown } }>('/api/nebula/blackjack/deal', async (req, reply) => {
    const userId = await requireUser(req, reply);
    if (!userId) return;
    const chip = Number(req.body?.chip);
    const stack = Number(req.body?.stack ?? 1);
    if (!(BJ_CHIPS as readonly number[]).includes(chip) || (stack !== 1 && stack !== 2)) {
      return reply.code(400).send({ error: `Bet one or two chips of ${BJ_CHIPS.join(', ')} CC.` });
    }
    try {
      return await db.transaction(async (tx) => {
        const acct = await needAccount(tx, userId);
        const row = await lockTable(tx, userId);
        if (row.round?.phase === 'player') throw new Conflict('A hand is already in play.', view(row.shoe, row.round, acct.balance));
        const bet = chip * stack;
        if (acct.balance < bet * CC_UNITS) throw new WalletError(`Not enough CC for that bet: the balance is ${formatCC(acct.balance)}.`);

        const shoe = row.shoe;
        const events: BjEvent[] = bjTopUp(shoe, secureInt) ? [{ t: 'shuffle' }] : [];
        let { entry: { balanceAfter: balance } } = await post(tx, userId, { amount: -bet * CC_UNITS, kind: 'blackjack', memo: `bet ${bet}` });
        const dealt = bjDeal(shoe, chip, stack);
        events.push(...dealt.events);
        balance = (await payOut(tx, userId, dealt.round)) ?? balance;
        await save(tx, userId, shoe, dealt.round);
        return view(shoe, dealt.round, balance, events);
      });
    } catch (e) {
      return fail(reply, e);
    }
  });

  app.post<{ Body: { action?: unknown; step?: unknown } }>('/api/nebula/blackjack/action', async (req, reply) => {
    const userId = await requireUser(req, reply);
    if (!userId) return;
    const action = req.body?.action as BjAction;
    if (!ACTIONS.includes(action)) return reply.code(400).send({ error: `Action must be one of ${ACTIONS.join(', ')}.` });
    try {
      return await db.transaction(async (tx) => {
        const acct = await needAccount(tx, userId);
        const row = await lockTable(tx, userId);
        const round = row.round;
        if (round?.phase !== 'player') throw new Conflict('No hand is in play.', view(row.shoe, round, acct.balance));
        if (req.body?.step !== undefined && Number(req.body.step) !== round.step) {
          throw new Conflict('That hand has moved on.', view(row.shoe, round, acct.balance));
        }
        const cost = bjActionCost(round, action);
        if (cost && acct.balance < cost) throw new WalletError(`Not enough CC to ${action}: it takes another ${formatCC(cost)}.`);

        const shoe = row.shoe;
        const events = bjAct(round, shoe, action);
        let balance = acct.balance;
        if (cost) balance = (await post(tx, userId, { amount: -cost, kind: 'blackjack', memo: `${action} ${bjBaseBet(round)}` })).entry.balanceAfter;
        balance = (await payOut(tx, userId, round)) ?? balance;
        await save(tx, userId, shoe, round);
        return view(shoe, round, balance, events);
      });
    } catch (e) {
      return fail(reply, e);
    }
  });
}
