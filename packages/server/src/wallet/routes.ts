import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { db } from '../db/client.js';
import { devToolsEnabled } from '../game/dev.js';
import { WalletError, openAccount, post, walletView } from './ledger.js';

type RequireUser = (req: FastifyRequest, reply: FastifyReply) => Promise<number | null>;

export function registerWalletRoutes(app: FastifyInstance, requireUser: RequireUser) {
  const refuse = (reply: FastifyReply, e: unknown) => {
    if (e instanceof WalletError) return reply.code(400).send({ error: e.message });
    throw e;
  };

  /** ?before=<entry id> pages back through the statement. */
  app.get<{ Querystring: { before?: string } }>('/api/wallet', async (req, reply) => {
    const userId = await requireUser(req, reply);
    if (!userId) return;
    const before = Number(req.query.before);
    return db.transaction((tx) => walletView(tx, userId, Number.isSafeInteger(before) && before > 0 ? before : undefined));
  });

  app.post('/api/wallet/open', async (req, reply) => {
    const userId = await requireUser(req, reply);
    if (!userId) return;
    return db.transaction(async (tx) => {
      await openAccount(tx, userId);
      return walletView(tx, userId);
    });
  });

  // Dev only: credit or debit by hand. Not registered at all otherwise.
  if (devToolsEnabled()) {
    app.post<{ Body: { amount?: unknown; memo?: unknown } }>('/api/wallet/adjust', async (req, reply) => {
      const userId = await requireUser(req, reply);
      if (!userId) return;
      try {
        return await db.transaction(async (tx) => {
          await post(tx, userId, { amount: Number(req.body?.amount), kind: 'adjustment', memo: String(req.body?.memo ?? 'Dev adjustment') });
          return walletView(tx, userId);
        });
      } catch (e) {
        return refuse(reply, e);
      }
    });
  }
}
