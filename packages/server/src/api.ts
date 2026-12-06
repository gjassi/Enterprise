import { buildApp } from './app.js';
import { runMigrations } from './db/client.js';
import { getScale } from './game/time.js';

await runMigrations();
const app = await buildApp();
const port = Number(process.env.API_PORT ?? 4100);
await app.listen({ port, host: '127.0.0.1' });
app.log.info(`Enterprise API on :${port}, time scale x${getScale()} (live value is read from the database)`);

// Power the remote browser down (and close the DB pool) on Ctrl+C or a watch restart.
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sig, () => {
    app.close().finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 8000).unref();
  });
}
