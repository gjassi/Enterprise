import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BROWSER_HOME, SEARCH_URL, parseClientMsg, toUrl } from './browser.js';

const p = (m: unknown) => parseClientMsg(JSON.stringify(m));

test('valid messages pass, values are clamped', () => {
  assert.deepEqual(p({ t: 'resize', w: 99999, h: 10 }), { t: 'resize', w: 3840, h: 120 });
  assert.deepEqual(p({ t: 'back' }), { t: 'back' });
  assert.deepEqual(p({ t: 'nav', url: '  example.com ' }), { t: 'nav', url: 'example.com' });
  assert.deepEqual(
    p({ t: 'mouse', type: 'mousePressed', x: 10.5, y: 20, button: 'left', buttons: 1, clickCount: 9, modifiers: 2, extra: 'dropped' }),
    { t: 'mouse', type: 'mousePressed', x: 10.5, y: 20, button: 'left', buttons: 1, clickCount: 3, modifiers: 2 },
  );
  assert.deepEqual(
    p({ t: 'key', type: 'keyDown', key: 'a', code: 'KeyA', text: 'a', keyCode: 65, modifiers: 0, location: 0 }),
    { t: 'key', type: 'keyDown', key: 'a', code: 'KeyA', text: 'a', keyCode: 65, modifiers: 0, location: 0 },
  );
});

test('malformed or unknown messages are dropped', () => {
  assert.equal(parseClientMsg('not json'), null);
  assert.equal(p(null), null);
  assert.equal(p({ t: 'evaluate', expression: 'alert(1)' }), null);
  assert.equal(p({ t: 'nav', url: '' }), null);
  assert.equal(p({ t: 'mouse', type: 'mouseWheel', x: 1, y: 1, button: 'left', buttons: 0, clickCount: 1, modifiers: 0 }), null);
  assert.equal(p({ t: 'key', type: 'keyDown', key: 'a'.repeat(100), code: 'x', text: '', keyCode: 1, modifiers: 0, location: 0 }), null);
  assert.equal(p({ t: 'insert', text: 5 }), null);
  assert.equal(p({ t: 'dialog', accept: 'yes' }), null);
});

test('address bar input becomes a URL or a search', () => {
  assert.equal(toUrl('https://example.com/a?b'), 'https://example.com/a?b');
  assert.equal(toUrl('example.com'), 'https://example.com');
  assert.equal(toUrl('en.wikipedia.org/wiki/Asteroid'), 'https://en.wikipedia.org/wiki/Asteroid');
  assert.equal(toUrl('localhost:4100'), 'https://localhost:4100');
  assert.equal(toUrl('asteroid mining'), SEARCH_URL + 'asteroid%20mining');
  assert.equal(toUrl('javascript:alert(1)'), SEARCH_URL + encodeURIComponent('javascript:alert(1)'));
  assert.equal(toUrl('file:///etc/passwd'), SEARCH_URL + encodeURIComponent('file:///etc/passwd'));
  assert.equal(toUrl(''), BROWSER_HOME);
  assert.equal(toUrl('about:blank'), BROWSER_HOME);
});
