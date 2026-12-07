/**
 * Lucky Nebula endpoints. The server decides every spin (secure randomness,
 * odds from shared/nebula.ts at the edge in SLOTS_HOUSE_EDGE) and settles it
 * as one net line through the CosmoCoin ledger, in the same transaction.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { randomInt } from 'node:crypto';
import {
  CC_UNITS, NEBULA_CHIPS, NEBULA_SYMBOL_NAMES, clampEdge, formatCC, nebulaLines, nebulaOutcome, type NebulaInfo, type NebulaSpin,
} from '@enterprise/shared';
import { db } from '../db/client.js';
import { WalletError, getAccount, post } from '../wallet/ledger.js';

type RequireUser = (req: FastifyRequest, reply: FastifyReply) => Promise<number | null>;

/** Read live so tests (and a restart) can change it. Bad values mean fair. */
export const houseEdge = () => clampEdge(Number(process.env.SLOTS_HOUSE_EDGE ?? 0));

/** Uniform in [0, 1) with ~48 random bits (randomInt allows a range of at most 2^48 - 1). */
const SPAN = 2 ** 48 - 1;
const uniform = () => randomInt(0, SPAN) / SPAN;

export function registerNebulaRoutes(app: FastifyInstance, requireUser: RequireUser) {
  app.get('/api/nebula', async (req, reply) => {
    const userId = await requireUser(req, reply);
    if (!userId) return;
    const edge = houseEdge();
    const account = await db.transaction((tx) => getAccount(tx, userId));
    const info: NebulaInfo = { chips: NEBULA_CHIPS, edge, rtp: 1 - edge, lines: nebulaLines(edge), balance: account?.balance ?? null };
    return info;
  });

  app.post<{ Body: { bet?: unknown } }>('/api/nebula/spin', async (req, reply) => {
    const userId = await requireUser(req, reply);
    if (!userId) return;
    const bet = Number(req.body?.bet);
    if (!(NEBULA_CHIPS as readonly number[]).includes(bet)) {
      return reply.code(400).send({ error: `Bet one of ${NEBULA_CHIPS.join(', ')} CC.` });
    }
    const { reels, multiplier } = nebulaOutcome(houseEdge(), uniform(), (n) => randomInt(0, n));
    const stake = bet * CC_UNITS;
    const net = multiplier ? stake * (multiplier - 1) : -stake;
    const memo = multiplier
      ? `bet ${bet}, won ${bet * multiplier} (${NEBULA_SYMBOL_NAMES[reels[0]]} ×3)`
      : `bet ${bet}`;
    try {
      return await db.transaction(async (tx) => {
        // A spin can only be paid for from what's there: refuse before any win is counted.
        const acct = await getAccount(tx, userId, { lock: true });
        if (!acct) throw new WalletError('You need a CosmoBank account to play. Install CosmoBank from CosmoStore and open one.');
        if (acct.balance < stake) throw new WalletError(`Not enough CC for that bet: the balance is ${formatCC(acct.balance)}.`);
        const { entry } = await post(tx, userId, { amount: net, kind: 'slots', memo });
        const spin: NebulaSpin = { reels, bet, multiplier, net, balance: entry.balanceAfter };
        return spin;
      });
    } catch (e) {
      if (e instanceof WalletError) return reply.code(400).send({ error: e.message });
      throw e;
    }
  });
}
