/**
 * Calendar. Days are plain numbers around Day 0. Each day is read from the
 * sky as one star on each of the four wheels, and any choice of one star per
 * wheel names exactly one day in the span. Star names, places and the marked
 * days below are fixed (seeded), so every operator sees the same sky.
 */
import { Rng, hashSeed } from './rng.js';

export const CAL_FIRST = -1000;
export const CAL_SPAN = 5005;
export const CAL_LAST = CAL_FIRST + CAL_SPAN - 1;

/** Real local date of Day 0. */
export const CAL_DAY_ZERO = { y: 2026, m: 12, d: 1 } as const;

export interface CalWheel { size: number; name: string; sigil: 'tri' | 'dia' | 'ring' | 'cross' }
export const CAL_WHEELS: readonly CalWheel[] = [
  { size: 11, name: 'The Orrery of Vhal', sigil: 'tri' },
  { size: 5, name: 'Quintessence Spindle', sigil: 'dia' },
  { size: 13, name: 'Thirteenfold Loom', sigil: 'ring' },
  { size: 7, name: 'Septarch Reliquary', sigil: 'cross' },
];

export interface CalEvent { day: number; title: string; note: string }
/** Marked days. Sorted by day. */
export const CAL_EVENTS: readonly CalEvent[] = [
  { day: -977, title: 'The Long Silence of Bezzrah begins', note: 'All relay buoys past the Halden Gap stop answering. They resume 41 days later, mid-sentence.' },
  { day: -640, title: 'Ninth Concordance of Tollmouth', note: 'Eleven guilds agree on a common measure for ore. None of them use it.' },
  { day: -333, title: 'Ice-comet Varn-Ulo passes perihelion', note: 'Visible from every inhabited rock for one evening. Three marriages are timed to it.' },
  { day: -88, title: 'Cosmos Astro-Logic Corp. incorporates', note: 'Registered under the name "Cosmos Astrologic". The hyphen is added after a lawsuit.' },
  { day: 0, title: 'Day Zero', note: 'The count begins. Nobody remembers agreeing to it.' },
  { day: 1, title: 'First complaint about Day Zero', note: 'Filed in triplicate.' },
  { day: 212, title: 'Grand Opening, Station Alpha Concourse', note: 'Ribbon cut by an automated arm, which keeps cutting for some time afterwards.' },
  { day: 777, title: 'Septarch alignment', note: 'All seven Reliquary stars said to hum in the same key. Bring earplugs.' },
  { day: 1440, title: 'Expected return of the Bezzrah buoys (second time)', note: 'Forecast by three independent oracles and one actuary.' },
  { day: 2001, title: 'Tollmouth Measure finally adopted', note: 'Tentatively. Pending review.' },
  { day: 3113, title: 'Scheduled heat-death of the old stellar index', note: 'Every chart drawn before Day Zero becomes officially wrong.' },
  { day: 4004, title: 'The count ends', note: 'Or loops. The documentation is unclear.' },
];

const SYL_A = ['vel', 'orr', 'sha', 'thu', 'kael', 'ish', 'mor', 'qua', 'zeth', 'bry', 'oon', 'xal', 'iri', 'dren', 'yll', 'sev', 'aum', 'trak'];
const SYL_B = ['an', 'ith', 'ox', 'ema', 'ul', 'ae', 'orn', 'is', 'eth', 'yx', 'ova', 'ir', 'ant', 'eus'];
const SUFFIX = ['', '', ' Minor', ' Prime', ' of the Gap', '-IV', '’s Eye', ' Hollow', '-VII', ' Wane'];

function starName(rng: Rng): string {
  const a = rng.pick(SYL_A), b = rng.pick(SYL_B), c = rng.chance(0.4) ? rng.pick(SYL_B) : '';
  const name = a + b + c;
  return name[0]!.toUpperCase() + name.slice(1) + rng.pick(SUFFIX);
}

/** Names of the stars on each wheel, in star order. Distinct within a wheel. */
export const CAL_STAR_NAMES: readonly (readonly string[])[] = CAL_WHEELS.map((w, i) => {
  const rng = new Rng(hashSeed('cal-names', i));
  const names: string[] = [];
  while (names.length < w.size) {
    const n = starName(rng);
    if (!names.includes(n)) names.push(n);
  }
  return names;
});

/** Where star k of a wheel sits among that wheel's places (a fixed shuffle). */
const PLACES: readonly (readonly number[])[] = CAL_WHEELS.map((w, i) => {
  const rng = new Rng(hashSeed('cal-places', i));
  const p = Array.from({ length: w.size }, (_, k) => k);
  for (let j = p.length - 1; j > 0; j--) {
    const r = Math.floor(rng.next() * (j + 1));
    [p[j], p[r]] = [p[r]!, p[j]!];
  }
  return p;
});
export const starPlace = (wheel: number, star: number) => PLACES[wheel]![star]!;

export const clampDay = (d: number) => Math.min(CAL_LAST, Math.max(CAL_FIRST, Math.round(d)));

/** The day's star on each wheel. */
export function dayToStars(day: number): number[] {
  const o = clampDay(day) - CAL_FIRST;
  return CAL_WHEELS.map((w) => o % w.size);
}

/** The one day that has exactly these stars. */
export function starsToDay(stars: readonly number[]): number {
  let o = 0, step = 1;
  CAL_WHEELS.forEach((w, i) => {
    const want = ((stars[i] ?? 0) % w.size + w.size) % w.size;
    while (o % w.size !== want) o += step;
    step *= w.size;
  });
  return o + CAL_FIRST;
}

const GLYPHS = ['⟁', '⍉', '⌾', '⨳', '⧖', '⎇', '♒', '⬡', '⩫', '⦿'];
/** A day's formal name, e.g. "Shaith Minor ⍉ 3rd Vigil". */
export function dayName(day: number): string {
  const s = dayToStars(day);
  const vigil = ['1st', '2nd', '3rd', '4th', '5th'][s[1]!]!;
  return `${CAL_STAR_NAMES[2]![s[2]!]} ${GLYPHS[(s[0]! + s[3]!) % GLYPHS.length]} ${vigil} Vigil of ${CAL_STAR_NAMES[3]![s[3]!]}`;
}

/** Today's day number, by the local calendar. */
export function todayDay(now = new Date()): number {
  const zero = Date.UTC(CAL_DAY_ZERO.y, CAL_DAY_ZERO.m - 1, CAL_DAY_ZERO.d);
  const here = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((here - zero) / 86_400_000);
}

export const eventsOn = (day: number) => CAL_EVENTS.filter((e) => e.day === day);
