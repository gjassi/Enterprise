import { execFile, spawn } from 'node:child_process';
import { openSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { FastifyInstance } from 'fastify';
import { parseDevShutdown, type DevShutdownOptions, type DevShutdownResult } from '@enterprise/shared';
import type { RequireUser } from '../http.js';
import { COMPOSE_FILE as BROWSER_COMPOSE } from '../browser/docker.js';

const run = promisify(execFile);
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
export const SHUTDOWN_LOG = join(tmpdir(), 'enterprise-shutdown.log');

export interface Proc { pid: number; command: string }

/** This process and its ancestors, nearest first (stops at launchd/init). */
async function ancestry(): Promise<Proc[]> {
  const out: Proc[] = [];
  let pid = process.pid;
  for (let i = 0; i < 12 && pid > 1; i++) {
    const { stdout } = await run('ps', ['-o', 'ppid=,command=', '-p', String(pid)]).catch(() => ({ stdout: '' }));
    const m = /^\s*(\d+)\s+(.*)$/.exec(stdout.trim());
    if (!m) break;
    out.push({ pid, command: m[2]! });
    pid = Number(m[1]);
  }
  return out;
}

/**
 * Which process to stop so the dev servers go away: `concurrently` (from `npm run dev`,
 * which takes the API, worker and web down with it), else the API's `tsx watch`
 * (so it doesn't wait to restart), else the API itself.
 */
export function serverRoot(chain: Proc[]): { pid: number; what: string } {
  const conc = chain.find((p) => /\bconcurrently\b/.test(p.command));
  if (conc) return { pid: conc.pid, what: 'Dev servers (API, worker, web)' };
  const watch = chain.find((p) => /\btsx\b.*\bwatch\b/.test(p.command));
  return { pid: (watch ?? chain[0])!.pid, what: 'API server' };
}

const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** The detached shell script that does the stopping, a second after the reply has gone. */
export function shutdownScript(o: DevShutdownOptions, serverPid: number | null): string {
  const lines = ['sleep 1', `cd ${q(ROOT)}`];
  if (serverPid) {
    lines.push(`echo "stopping servers (pid ${serverPid})"`, `kill -TERM ${serverPid} 2>/dev/null`);
    // Wait (up to 10 s) so nothing is still writing when the database goes.
    lines.push(`i=0; while kill -0 ${serverPid} 2>/dev/null && [ $i -lt 50 ]; do sleep 0.2; i=$((i+1)); done`);
  }
  if (o.containers) {
    lines.push('echo "stopping containers"', `docker compose -f ${q(BROWSER_COMPOSE)} stop -t 2`, 'docker compose down');
  }
  if (o.docker) {
    lines.push('echo "quitting Docker Desktop"', 'docker desktop stop 2>/dev/null || osascript -e \'quit app "Docker"\' 2>/dev/null || true');
  }
  lines.push('echo "done"');
  return lines.join('\n');
}

/** Loopback only: a request from anywhere else can't stop this machine's processes. */
const isLoopback = (ip: string) => ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';

/** Dev tools only (registered behind the devTools flag). */
export function registerDevShutdownRoutes(app: FastifyInstance, requireUser: RequireUser) {
  app.post('/api/dev/shutdown', async (req, reply) => {
    if (!isLoopback(req.ip)) return reply.code(403).send({ error: 'Shutdown is only allowed from this machine.' });
    const userId = await requireUser(req, reply);
    if (!userId) return;
    const o = parseDevShutdown(req.body);
    const steps: string[] = [];
    let serverPid: number | null = null;
    if (o.servers) {
      const root = serverRoot(await ancestry());
      serverPid = root.pid;
      steps.push(root.what);
    }
    if (o.containers) steps.push('Database and Navigator containers (data kept)');
    if (o.docker) steps.push('Docker Desktop');
    if (steps.length) {
      const log = openSync(SHUTDOWN_LOG, 'w');
      // Its own process group, so it outlives the servers it stops.
      spawn('sh', ['-c', shutdownScript(o, serverPid)], { detached: true, stdio: ['ignore', log, log] }).unref();
      app.log.info(`Dev shutdown requested: ${steps.join(', ')} (log: ${SHUTDOWN_LOG})`);
    }
    const result: DevShutdownResult = { steps, serversStopping: o.servers };
    return result;
  });
}
