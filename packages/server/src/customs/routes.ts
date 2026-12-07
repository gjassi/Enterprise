import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import { CUSTOMS_ITEMS, customsItem, type CustomsView } from '@enterprise/shared';
import { db, type Tx } from '../db/client.js';
import { ownedItems } from '../db/schema.js';
import { WalletError, post } from '../wallet/ledger.js';
import { quote } from './pricing.js';

type RequireUser = (req: FastifyRequest, reply: FastifyReply) => Promise<number | null>;

export async function ownedIds(tx: Tx | typeof db, userId: number): Promise<string[]> {
  const rows = await tx.select({ id: ownedItems.itemId }).from(ownedItems).where(eq(ownedItems.userId, userId));
  return rows.map((r) => r.id);
}

async function view(tx: Tx, userId: number, now: Date): Promise<CustomsView> {
  return {
    items: CUSTOMS_ITEMS.map((i) => ({ id: i.id, price: quote(i, { now, userId }) })),
    owned: await ownedIds(tx, userId),
  };
}

export function registerCustomsRoutes(app: FastifyInstance, requireUser: RequireUser) {
  app.get('/api/customs', async (req, reply) => {
    const userId = await requireUser(req, reply);
    if (!userId) return;
    return db.transaction((tx) => view(tx, userId, new Date()));
  });

  /**
   * Buy one item. price is what the user was shown; if the quote has moved
   * since, nothing is charged and the fresh view comes back with a 409.
   */
  app.post<{ Body: { itemId?: unknown; price?: unknown } }>('/api/customs/buy', async (req, reply) => {
    const userId = await requireUser(req, reply);
    if (!userId) return;
    const item = customsItem(String(req.body?.itemId ?? ''));
    if (!item) return reply.code(400).send({ error: 'No such item.' });
    try {
      return await db.transaction(async (tx) => {
        const now = new Date();
        const price = quote(item, { now, userId });
        if (price !== Number(req.body?.price)) {
          return reply.code(409).send({ error: 'The price has changed. Check it and try again.', view: await view(tx, userId, now) });
        }
        const added = await tx.insert(ownedItems).values({ userId, itemId: item.id, price, boughtAt: now })
          .onConflictDoNothing().returning({ id: ownedItems.itemId });
        if (!added.length) return reply.code(400).send({ error: `You already own ${item.name}.` });
        // Charged in the same transaction: if the debit is refused, the item isn't granted.
        await post(tx, userId, { amount: -price, kind: 'purchase', memo: `Customs: ${item.name}`, ref: `customs:${item.id}` }, now);
        return view(tx, userId, now);
      });
    } catch (e) {
      if (e instanceof WalletError) {
        const msg = /account/.test(e.message) ? 'You need a CosmoBank account to buy from Customs. Install CosmoBank from CosmoStore and open one.' : e.message;
        return reply.code(400).send({ error: msg });
      }
      throw e;
    }
  });
}
