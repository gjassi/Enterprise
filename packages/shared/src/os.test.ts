import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_OS_STATE, sanitizeOsState, sniffImageType } from './os.js';

test('garbage becomes the default state', () => {
  assert.deepEqual(sanitizeOsState(null), DEFAULT_OS_STATE);
  assert.deepEqual(sanitizeOsState('x'), DEFAULT_OS_STATE);
});

test('bad fields are dropped or clamped, good ones kept', () => {
  const s = sanitizeOsState({
    theme: 'scifi', uiScale: 7, wallpaper: 'nope', pinned: ['settings', 'settings', 'evil'],
    icons: { enterprise: { col: 999, row: -4 } },
    windows: { enterprise: { rect: { x: 1e9, y: 'a', w: 10, h: 300 }, open: true, maximized: 1 }, hacker: { open: true } },
    zOrder: ['evil', 'enterprise'],
  });
  assert.equal(s.theme, 'scifi');
  assert.equal(s.uiScale, 1);
  assert.equal(s.wallpaper, 'horizon');
  assert.deepEqual(s.pinned, ['settings']);
  assert.deepEqual(s.icons.enterprise, { col: 63, row: 0 });
  assert.deepEqual(s.windows.enterprise, { rect: { x: 20000, y: 40, w: 240, h: 300 }, open: true, minimized: false, maximized: false });
  assert.equal('hacker' in s.windows, false);
  assert.deepEqual(s.zOrder, ['enterprise']);
});

test('image sniffing', () => {
  assert.equal(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'image/png');
  assert.equal(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(sniffImageType(new TextEncoder().encode('<svg onload=alert(1)>')), null);
});
