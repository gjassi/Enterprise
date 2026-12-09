import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_OS_STATE, reconcileApps, sanitizeOsState, sniffImageType, type OsState } from './os.js';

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

test('icons: missing means unplaced, clashes leave the second app unplaced', () => {
  assert.deepEqual(sanitizeOsState({}).icons, DEFAULT_OS_STATE.icons);
  const s = sanitizeOsState({ icons: { enterprise: { col: 0, row: 0 }, settings: { col: 0, row: 0 }, browser: 'x' } });
  assert.deepEqual(s.icons, { enterprise: { col: 0, row: 0 } });
});

const base = (): OsState => sanitizeOsState({
  icons: { enterprise: { col: 0, row: 0 }, settings: { col: 0, row: 1 }, browser: { col: 0, row: 2 } },
  pinned: ['enterprise', 'browser', 'settings'],
  windows: { browser: { rect: { x: 50, y: 60, w: 900, h: 600 }, open: true, minimized: false, maximized: false } },
  zOrder: ['browser'],
});

test('a switched-off app gives up its cell and pin, and its window closes but keeps its size', () => {
  const s = reconcileApps(base(), ['enterprise', 'settings'], 6);
  assert.deepEqual(s.icons, { enterprise: { col: 0, row: 0 }, settings: { col: 0, row: 1 } });
  assert.deepEqual(s.pinned, ['enterprise', 'settings']);
  assert.deepEqual(s.zOrder, []);
  assert.deepEqual(s.windows.browser, { rect: { x: 50, y: 60, w: 900, h: 600 }, open: false, minimized: false, maximized: false });
});

test('a returning app takes the next empty cell, even if another icon took its old one', () => {
  let s = reconcileApps(base(), ['enterprise', 'settings'], 6);
  s = { ...s, icons: { ...s.icons, settings: { col: 0, row: 2 } } }; // settings moves into the browser's old cell
  s = reconcileApps(s, ['enterprise', 'settings', 'browser'], 6);
  assert.deepEqual(s.icons, { enterprise: { col: 0, row: 0 }, settings: { col: 0, row: 2 }, browser: { col: 0, row: 1 } });
  assert.equal(s.pinned.includes('browser'), false, 'comes back unpinned');
  assert.equal(s.windows.browser?.open, false, 'comes back closed');
});

test('a full column spills into the next one', () => {
  const s = reconcileApps(sanitizeOsState({ icons: { enterprise: { col: 0, row: 0 }, settings: { col: 0, row: 1 } } }), ['enterprise', 'settings', 'browser'], 2);
  assert.deepEqual(s.icons.browser, { col: 1, row: 0 });
});

test('installed keeps only store apps, once each, and defaults to none', () => {
  assert.deepEqual(sanitizeOsState({}).installed, []);
  assert.deepEqual(DEFAULT_OS_STATE.installed, []);
  assert.deepEqual(sanitizeOsState({ installed: ['comet', 'enterprise', 'wallet', 'comet', 'nope', 3] }).installed, ['comet', 'wallet']);
});

test('an uninstalled store app leaves the desktop like a switched-off one', () => {
  const s = reconcileApps(sanitizeOsState({
    icons: { enterprise: { col: 0, row: 0 }, comet: { col: 0, row: 1 } },
    pinned: ['enterprise', 'comet'],
    windows: { comet: { rect: { x: 10, y: 10, w: 500, h: 400 }, open: true, minimized: false, maximized: false } },
  }), ['enterprise', 'settings', 'store'], 6);
  assert.equal(s.icons.comet, undefined);
  assert.deepEqual(s.pinned, ['enterprise']);
  assert.equal(s.windows.comet?.open, false);
  assert.deepEqual(s.icons.store, { col: 0, row: 2 }, 'store takes a free cell');
});

test('an app taken off the desktop keeps no icon until added back', () => {
  const s = sanitizeOsState({ icons: { enterprise: { col: 0, row: 0 }, settings: { col: 0, row: 1 } }, offDesk: ['settings', 'nope'] });
  assert.deepEqual(s.offDesk, ['settings']);
  assert.equal(s.icons.settings, undefined);
  assert.equal(reconcileApps(s, ['enterprise', 'settings'], 6).icons.settings, undefined, 'not re-placed');
  assert.deepEqual(reconcileApps({ ...s, offDesk: [] }, ['enterprise', 'settings'], 6).icons.settings, { col: 0, row: 1 }, 'back in the first free cell');
});

test('paid themes and wallpapers fall back unless owned', async () => {
  const { enforceOwnership } = await import('./customs.js');
  const s = sanitizeOsState({ theme: 'ice', wallpaper: 'scanlines' });
  assert.deepEqual([enforceOwnership(s, []).theme, enforceOwnership(s, []).wallpaper], ['default', 'horizon']);
  const owned = enforceOwnership(s, ['theme.ice', 'wallpaper.scanlines']);
  assert.equal(owned, s, 'unchanged state is returned as-is');
});
