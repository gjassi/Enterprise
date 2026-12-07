import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
export const COMPOSE_FILE = fileURLToPath(new URL('../../../../docker/browser/compose.yml', import.meta.url));
export const DEVTOOLS_PORT = Number(process.env.BROWSER_DEVTOOLS_PORT ?? 9224);
const env = () => ({
  ...process.env,
  BROWSER_DEVTOOLS_PORT: String(DEVTOOLS_PORT),
  BROWSER_MEMORY: process.env.BROWSER_MEMORY ?? '1g',
});

function compose(args: string[], timeout: number) {
  return run('docker', ['compose', '-f', COMPOSE_FILE, ...args], { env: env(), timeout });
}

/** Start (or reuse) the browser + egress containers. First run may pull images. */
export async function containersUp() {
  try {
    await compose(['up', '-d', '--quiet-pull'], 300_000);
  } catch (e) {
    const msg = String((e as { stderr?: string }).stderr ?? (e as Error).message);
    if (/Cannot connect to the Docker daemon|docker daemon is not running|connect: no such file/i.test(msg)) throw new Error('Docker is not running. Start Docker Desktop and try again.');
    if (/ENOENT/.test(msg)) throw new Error('The docker command was not found on this machine.');
    throw new Error(`Could not start the browser containers: ${msg.trim().split('\n').pop()}`);
  }
}

/** Stop both containers (kept, so the next start is quick; the profile volume persists). */
export async function containersStop() {
  await compose(['stop', '-t', '2'], 60_000).catch(() => {});
}

/** Wait for Chromium's DevTools endpoint and return its browser WebSocket URL. */
export async function waitForDevtools(timeoutMs = 30_000): Promise<string> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      const r = await fetch(`http://127.0.0.1:${DEVTOOLS_PORT}/json/version`, { signal: AbortSignal.timeout(1000) });
      if (r.ok) return ((await r.json()) as { webSocketDebuggerUrl: string }).webSocketDebuggerUrl;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('The browser did not come up in time.');
}
