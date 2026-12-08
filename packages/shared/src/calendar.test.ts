import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CAL_EVENTS, CAL_FIRST, CAL_LAST, CAL_SPAN, CAL_STAR_NAMES, CAL_WHEELS, clampDay, dayName, dayToStars, starPlace, starsToDay,
} from './calendar.js';

test('the span runs from 1000 days before Day 0 to a few thousand after', () => {
  assert.equal(CAL_FIRST, -1000);
  assert.equal(CAL_SPAN, 5005);
  assert.equal(CAL_LAST, 4004);
});

test('every day has its own stars and decodes back to itself', () => {
  const seen = new Set<string>();
  for (let d = CAL_FIRST; d <= CAL_LAST; d++) {
    const s = dayToStars(d);
    assert.equal(starsToDay(s), d);
    seen.add(s.join());
  }
  assert.equal(seen.size, CAL_SPAN);
});

test('every selection of one star per wheel is a real day', () => {
  for (let i = 0; i < 500; i++) {
    const s = CAL_WHEELS.map((w) => Math.floor(Math.random() * w.size));
    const d = starsToDay(s);
    assert.ok(d >= CAL_FIRST && d <= CAL_LAST);
    assert.deepEqual(dayToStars(d), s);
  }
});

test('places are a shuffle of each wheel, names are stable and distinct per wheel', () => {
  CAL_WHEELS.forEach((w, i) => {
    for (const day of [CAL_FIRST, 0, 999, CAL_LAST]) {
      const places = new Set(Array.from({ length: w.size }, (_, k) => starPlace(i, k, day)));
      assert.equal(places.size, w.size);
    }
    assert.equal(new Set(CAL_STAR_NAMES[i]).size, w.size, `wheel ${i} names`);
  });
  assert.equal(dayName(0), dayName(0));
  assert.equal(clampDay(99999), CAL_LAST);
  assert.equal(clampDay(-99999), CAL_FIRST);
});

test('marked days are inside the span', () => {
  assert.ok(CAL_EVENTS.length >= 10);
  for (const e of CAL_EVENTS) assert.ok(e.day >= CAL_FIRST && e.day <= CAL_LAST, e.title);
});

test('today counts local calendar days from Day 0', async () => {
  const { todayDay, CAL_DAY_ZERO: z } = await import('./calendar.js');
  assert.equal(todayDay(new Date(z.y, z.m - 1, z.d, 0, 1)), 0);
  assert.equal(todayDay(new Date(z.y, z.m - 1, z.d, 23, 59)), 0);
  assert.equal(todayDay(new Date(z.y, z.m - 1, z.d + 1, 0, 0)), 1);
  assert.equal(todayDay(new Date(z.y, z.m - 1, z.d - 1000, 12)), -1000);
});
