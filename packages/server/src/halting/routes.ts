/**
 * Halting Bureau endpoints. The server checks every filing: answers against
 * answers.ts, golf programs by running them (shared/tally.ts) on the case's
 * tests plus hidden random ones. Bounties settle through the CosmoCoin ledger
 * with one ref per case (or per golf tier), so each pays at most once, and
 * what's been paid is read back from those refs: no table of its own.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { randomInt } from 'node:crypto';
import {
  CC_UNITS, GOLF_MAX_STEPS, GOLF_RANDOM_TESTS, HALTING_COOLDOWN_S, haltingCase, ledgerRef, normalizeAnswer, parseTally, tallyRun,
  tiersReached, type FilingResult, type GolfCase, type HaltingStatus,
} from '@enterprise/shared';
import { db, type Tx } from '../db/client.js';
import { WalletError, getAccount, post, refsWithPrefix } from '../wallet/ledger.js';
import { CHOICE_RULES, expectedAnswer } from './answers.js';

type RequireUser = (req: FastifyRequest, reply: FastifyReply) => Promise<number | null>;

/** After a rejected answer the case closes to that user for a while. Per process; fine for one server. */
const cooldowns = new Map<string, number>();
const coolKey = (userId: number, id: string) => `${userId}:${id}`;

const NO_ACCOUNT = 'The Bureau pays only into CosmoBank accounts. Install CosmoBank from CosmoStore and open one, then file again.';

async function status(tx: Tx, userId: number, now = Date.now()): Promise<HaltingStatus> {
  const account = await getAccount(tx, userId);
  const solved = (await refsWithPrefix(tx, userId, 'halt:')).map((r) => r.slice('halt:'.length));
  const golf: Record<string, number> = {};
  for (const r of await refsWithPrefix(tx, userId, 'golf:')) {
    const [, id, tier] = r.split(':');
    golf[id!] = Math.max(golf[id!] ?? -1, Number(tier));
  }
  const cool: Record<string, number> = {};
  for (const [k, until] of cooldowns) {
    if (until <= now) { cooldowns.delete(k); continue; }
    const [u, id] = k.split(':');
    if (Number(u) === userId) cool[id!] = until;
  }
  return { solved, golf, cooldowns: cool, balance: account?.balance ?? null };
}

/** Run a golf program against the case's tests and a few hidden random inputs. */
export function judgeGolf(c: GolfCase, source: string, rand = (n: number) => randomInt(0, n)) {
  const parsed = parseTally(source);
  if (!parsed.program) return { error: `Line ${parsed.errors[0]!.line}: ${parsed.errors[0]!.message}` } as const;
  const program = parsed.program;
  const inputs = [...c.tests];
  for (let i = 0; i < GOLF_RANDOM_TESTS; i++) inputs.push(c.inputs.map(() => rand(c.randomMax + 1)));
  const failures: NonNullable<FilingResult['failures']> = [];
  for (const inp of inputs) {
    const s = tallyRun(program, inp, GOLF_MAX_STEPS);
    const expected = c.expect(inp);
    if (s.status !== 'halted') failures.push({ inputs: inp, expected, got: 'timeout' });
    else if (s.out.length !== expected.length || s.out.some((v, i) => v !== expected[i])) failures.push({ inputs: inp, expected, got: s.out });
    if (failures.length >= 3) break;
  }
  return { length: program.code.length, failures } as const;
}

export function registerHaltingRoutes(app: FastifyInstance, requireUser: RequireUser) {
  app.get('/api/halting', async (req, reply) => {
    const userId = await requireUser(req, reply);
    if (!userId) return;
    return db.transaction((tx) => status(tx, userId));
  });

  app.post<{ Body: { id?: unknown; answer?: unknown; source?: unknown } }>('/api/halting/file', async (req, reply) => {
    const userId = await requireUser(req, reply);
    if (!userId) return;
    const c = haltingCase(String(req.body?.id ?? ''));
    if (!c) return reply.code(404).send({ error: 'No such case.' });
    const now = Date.now();
    const until = cooldowns.get(coolKey(userId, c.id));
    if (until && until > now) {
      return reply.code(429).send({ error: `Case closed to you for ${Math.ceil((until - now) / 1000)} s after your last filing was rejected.` });
    }

    try {
      return await db.transaction(async (tx): Promise<FilingResult> => {
        if (!(await getAccount(tx, userId, { lock: true }))) throw new WalletError(NO_ACCOUNT);

        if (c.kind === 'golf') {
          const verdict = judgeGolf(c, String(req.body?.source ?? ''));
          if ('error' in verdict) throw new WalletError(verdict.error);
          const { length, failures } = verdict;
          if (failures.length) {
            return { verdict: 'rejected', message: `Rejected: the program fails the spec on ${failures.length === 3 ? '3 or more' : failures.length} test${failures.length === 1 ? '' : 's'}.`, paid: 0, length, failures, status: await status(tx, userId) };
          }
          const reached = tiersReached(c, length);
          let paid = 0;
          for (const i of reached) {
            const { duplicate } = await post(tx, userId, {
              amount: c.tiers[i]!.pay * CC_UNITS, kind: 'bounty', ref: ledgerRef.golf(c.id, i),
              memo: `Golf “${c.title}”: ${c.tiers[i]!.maxLength} instructions or fewer`,
            });
            if (!duplicate) paid += c.tiers[i]!.pay * CC_UNITS;
          }
          const next = c.tiers.find((t) => length > t.maxLength);
          const message = paid
            ? `Accepted: ${length} instructions. Bounty paid.`
            : reached.length
              ? `Accepted: ${length} instructions. Already paid for this tier.`
              : `Accepted for the record: ${length} instructions. The first bounty starts at ${next!.maxLength}.`;
          return { verdict: 'accepted', message, paid, length, failures: [], status: await status(tx, userId) };
        }

        const ref = ledgerRef.answer(c.id);
        const pay = async () => (await post(tx, userId, { amount: c.bounty * CC_UNITS, kind: 'bounty', ref, memo: `Case “${c.title}”` })).duplicate ? 0 : c.bounty * CC_UNITS;
        const answer = normalizeAnswer(String(req.body?.answer ?? ''));

        if (c.choices) {
          const outcome = answer ? CHOICE_RULES[c.id]?.[answer] : undefined;
          if (!outcome) throw new WalletError('Pick one of the listed answers.');
          if (outcome === 'noted') {
            return { verdict: 'noted', message: 'Claim noted. The Bureau pays on receipt of a proof, in triplicate.', paid: 0, status: await status(tx, userId) };
          }
          const paid = await pay();
          return { verdict: 'accepted', message: paid ? 'Accepted. A humility stipend has been paid.' : 'Already on file.', paid, status: await status(tx, userId) };
        }

        if (answer === null || !/^\d+$/.test(answer)) throw new WalletError('Answer with a whole number. Commas and spaces are fine.');
        if (answer !== expectedAnswer(c.id)) {
          cooldowns.set(coolKey(userId, c.id), now + HALTING_COOLDOWN_S * 1000);
          return { verdict: 'rejected', message: `Rejected. The case is closed to you for ${HALTING_COOLDOWN_S} s.`, paid: 0, status: await status(tx, userId) };
        }
        const paid = await pay();
        return { verdict: 'accepted', message: paid ? 'Accepted. Bounty paid.' : 'Already on file.', paid, status: await status(tx, userId) };
      });
    } catch (e) {
      if (e instanceof WalletError) return reply.code(400).send({ error: e.message });
      throw e;
    }
  });
}
