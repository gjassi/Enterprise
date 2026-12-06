import { eq } from 'drizzle-orm';
import { db, runMigrations } from './db/client.js';
import { companies } from './db/schema.js';
import { resolveCompanyNow } from './game/engine.js';
import { getScale } from './game/time.js';

const TICK_MS = Number(process.env.WORKER_TICK_MS ?? 30_000);
let stopping = false;

async function tick() {
  const active = await db.select({ id: companies.id }).from(companies).where(eq(companies.status, 'active'));
  let steps = 0;
  for (const { id } of active) {
    try {
      steps += await resolveCompanyNow(id);
    } catch (err) {
      console.error(`[worker] company ${id} failed to resolve`, err);
    }
  }
  if (steps > 0) console.log(`[worker] ${new Date().toISOString()} resolved ${steps} event(s) across ${active.length} companies`);
}

async function loop() {
  while (!stopping) {
    const started = Date.now();
    try {
      await tick();
    } catch (err) {
      console.error('[worker] tick failed', err);
    }
    await new Promise((r) => setTimeout(r, Math.max(0, TICK_MS - (Date.now() - started))));
  }
}

for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { stopping = true; setTimeout(() => process.exit(0), 200); });

await runMigrations();
console.log(`[worker] started: tick ${TICK_MS}ms, time scale x${getScale()} (live value is read from the database)`);
await loop();
