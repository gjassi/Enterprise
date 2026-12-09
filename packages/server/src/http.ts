import type { FastifyReply, FastifyRequest } from 'fastify';

/** Resolves the signed-in user, or replies 401 and returns null. */
export type RequireUser = (req: FastifyRequest, reply: FastifyReply) => Promise<number | null>;
