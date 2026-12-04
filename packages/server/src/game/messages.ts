import type { Tx } from '../db/client.js';
import { messages } from '../db/schema.js';

type Kind = 'info' | 'success' | 'warning' | 'danger' | 'memo';

export async function notify(tx: Tx, companyId: number, kind: Kind, subject: string, body: string, at: Date) {
  await tx.insert(messages).values({ companyId, kind, subject, body, at });
}
