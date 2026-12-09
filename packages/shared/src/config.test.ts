import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_OS_CONFIG, parseOsConfig } from './config.js';

test('no settings means the defaults', () => {
  assert.deepEqual(parseOsConfig({}), DEFAULT_OS_CONFIG);
});

test('boot settings parse, and bad values fall back', () => {
  const c = parseOsConfig({
    BOOT_SPEED: '3', BOOT_CRT_ON: 'off', BOOT_SKIPPABLE: 'yes', BOOT_EXIT: 'Auto', BOOT_AUTO_EXIT_MS: '250',
    BOOT_PANEL_CLOCK: 'off', BOOT_TELEMETRY: '0', BOOT_ON_RELOAD: 'maybe',
  });
  assert.equal(c.boot.speed, 3);
  assert.equal(c.boot.crtOn, false);
  assert.equal(c.boot.skippable, true);
  assert.equal(c.boot.exit, 'auto');
  assert.equal(c.boot.autoExitMs, 250);
  assert.equal(c.boot.panels.clock, false);
  assert.equal(c.boot.panels.kernel, true);
  assert.equal(c.boot.telemetry, false);
  assert.equal(c.boot.onReload, false);
  assert.equal(parseOsConfig({ BOOT_SPEED: '999' }).boot.speed, 20);
  assert.equal(parseOsConfig({ BOOT_SPEED: 'fast' }).boot.speed, 1);
  assert.equal(parseOsConfig({ BOOT_EXIT: 'never' }).boot.exit, 'enter');
});

test('apps switch off by APP_<ID>, except the terminal and Settings', () => {
  const c = parseOsConfig({ APP_NEBULA: 'off', APP_CALENDAR: 'false', APP_COMET: 'on', APP_ENTERPRISE: 'off', APP_SETTINGS: 'off' });
  assert.deepEqual(c.appsOff, ['nebula', 'calendar']);
});
