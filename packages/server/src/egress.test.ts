import { test } from 'node:test';
import assert from 'node:assert/strict';

// The egress gate runs inside its own container; its rules are plain JS so they can be tested here.
const path = new URL('../../../docker/browser/egress.mjs', import.meta.url).href;
const egress: { isBlockedAddress: (a: string) => boolean; resolveAllowed: (h: string, r?: (h: string) => Promise<{ address: string }[]>) => Promise<string | null> } = await import(path);

test('private, loopback, link-local and reserved addresses are blocked', () => {
  for (const a of [
    '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.65.254', '169.254.169.254', '100.64.0.1', '0.0.0.0',
    '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', 'not-an-ip',
  ]) assert.equal(egress.isBlockedAddress(a), true, a);
});

test('public addresses are allowed', () => {
  for (const a of ['1.1.1.1', '104.20.23.154', '172.32.0.1', '2606:4700:10::6814:179a', '::ffff:8.8.8.8']) {
    assert.equal(egress.isBlockedAddress(a), false, a);
  }
});

test('a host is refused if any of its addresses is private (no DNS rebinding tricks)', async () => {
  const fake = (map: Record<string, string[]>) => async (h: string) => (map[h] ?? []).map((address) => ({ address }));
  const r = fake({ 'good.test': ['93.184.216.34'], 'sneaky.test': ['93.184.216.34', '127.0.0.1'], 'inside.test': ['192.168.1.10'] });
  assert.equal(await egress.resolveAllowed('good.test', r), '93.184.216.34');
  assert.equal(await egress.resolveAllowed('sneaky.test', r), null);
  assert.equal(await egress.resolveAllowed('inside.test', r), null);
  assert.equal(await egress.resolveAllowed('10.0.0.1', r), null);
  assert.equal(await egress.resolveAllowed('[::1]', r), null);
  await assert.rejects(egress.resolveAllowed('missing.test', r));
});
