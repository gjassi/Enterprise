import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { and, asc, count, eq } from 'drizzle-orm';
import { NOTE_COLORS, NOTE_MAX_COUNT, sanitizeNotePatch, type Note, type NoteColor } from '@enterprise/shared';
import { db } from './db/client.js';
import { notes } from './db/schema.js';

type RequireUser = (req: FastifyRequest, reply: FastifyReply) => Promise<number | null>;
type Row = typeof notes.$inferSelect;

const toNote = (r: Row): Note => ({ id: r.id, text: r.text, x: r.x, y: r.y, color: r.color as NoteColor, updatedAt: r.updatedAt.getTime() });

/** Sticky notes: list, create, update (text, position, colour) and delete. */
export function registerNotesRoutes(app: FastifyInstance, requireUser: RequireUser) {
  app.get('/api/notes', async (req, reply) => {
    const userId = await requireUser(req, reply);
    if (!userId) return;
    const rows = await db.select().from(notes).where(eq(notes.userId, userId)).orderBy(asc(notes.id));
    return { notes: rows.map(toNote) };
  });

  app.post<{ Body: unknown }>('/api/notes', async (req, reply) => {
    const userId = await requireUser(req, reply);
    if (!userId) return;
    const p = sanitizeNotePatch(req.body);
    return db.transaction(async (tx) => {
      const [{ n }] = await tx.select({ n: count() }).from(notes).where(eq(notes.userId, userId)) as [{ n: number }];
      if (n >= NOTE_MAX_COUNT) return reply.code(400).send({ error: `You can have up to ${NOTE_MAX_COUNT} notes.` });
      const [row] = await tx.insert(notes).values({
        userId, text: p.text ?? '', x: p.x ?? 40, y: p.y ?? 40, color: p.color ?? NOTE_COLORS[0], updatedAt: new Date(),
      }).returning();
      return { note: toNote(row!) };
    });
  });

  app.patch<{ Params: { id: string }; Body: unknown }>('/api/notes/:id', async (req, reply) => {
    const userId = await requireUser(req, reply);
    if (!userId) return;
    const p = sanitizeNotePatch(req.body);
    const [row] = await db.update(notes).set({ ...p, updatedAt: new Date() })
      .where(and(eq(notes.id, Number(req.params.id) || 0), eq(notes.userId, userId))).returning();
    if (!row) return reply.code(404).send({ error: 'No such note.' });
    return { note: toNote(row) };
  });

  app.delete<{ Params: { id: string } }>('/api/notes/:id', async (req, reply) => {
    const userId = await requireUser(req, reply);
    if (!userId) return;
    await db.delete(notes).where(and(eq(notes.id, Number(req.params.id) || 0), eq(notes.userId, userId)));
    return { ok: true };
  });
}
