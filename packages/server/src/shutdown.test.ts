import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDevShutdown } from '@enterprise/shared';
import { serverRoot, shutdownScript } from './dev/shutdown.js';

test('shutdown options: docker implies containers, junk is off', () => {
  assert.deepEqual(parseDevShutdown({ docker: true }), { servers: false, containers: true, docker: true });
  assert.deepEqual(parseDevShutdown({ servers: 'yes', containers: 1 }), { servers: false, containers: false, docker: false });
  assert.deepEqual(parseDevShutdown(null), { servers: false, containers: false, docker: false });
});

test('picks concurrently, else tsx watch, else the API itself', () => {
  const api = { pid: 30, command: 'node --require tsx/preflight.cjs src/api.ts' };
  const watch = { pid: 20, command: 'node node_modules/.bin/tsx watch --env-file=../../.env src/api.ts' };
  const npm = { pid: 15, command: 'npm run dev:api' };
  const conc = { pid: 10, command: 'node node_modules/.bin/concurrently -k -n api,worker,web ...' };
  assert.equal(serverRoot([api, watch, npm, conc]).pid, 10);
  assert.equal(serverRoot([api, watch, npm]).pid, 20);
  assert.equal(serverRoot([api]).pid, 30);
});

test('script stops servers first, then containers, then Docker', () => {
  const s = shutdownScript({ servers: true, containers: true, docker: true }, 42);
  const at = (needle: string) => s.indexOf(needle);
  assert.ok(at('kill -TERM 42') > 0);
  assert.ok(at('kill -TERM 42') < at('docker compose down'));
  assert.ok(at('docker compose down') < at('docker desktop stop'));
  assert.ok(!s.includes(' -v'), 'never removes volumes');
  const none = shutdownScript({ servers: false, containers: false, docker: false }, null);
  assert.ok(!none.includes('kill') && !none.includes('docker'));
});
