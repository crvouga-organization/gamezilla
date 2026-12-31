import { expect, test } from 'bun:test';
import {
  beatAfter,
  DisplayRhythm,
  isDisplayBeat,
  isPictureLate,
  nearestBeat,
  pictureEveryMs,
} from '@platform/clock-shared/display-beat';

const SIXTY_HZ_MS = 1000 / 60;
const OPENED_AT_MS = 5_000;

type Refresh = { readonly at: number; readonly lateMs: number };

function refreshes(
  count: number,
  everyMs: number,
  lateMs: (index: number) => number
): readonly Refresh[] {
  const list: Refresh[] = [];
  for (let index = 0; index < count; index += 1)
    list.push({ at: 0.4 + index * everyMs, lateMs: lateMs(index) });
  return list;
}

function watching(tellMs = 1) {
  let now = 0;
  const rhythm = new DisplayRhythm({ now: () => Math.floor(now) });
  const see = ({ at, lateMs }: Refresh, wallMs = OPENED_AT_MS): number => {
    now = wallMs + at + lateMs;
    return rhythm.note(Math.floor(at / tellMs) * tellMs);
  };
  return { rhythm, see };
}

function farthestFrom(expected: number, moments: readonly number[]): number {
  let farthest = 0;
  let before: number | undefined;
  for (const moment of moments) {
    if (before !== undefined)
      farthest = Math.max(farthest, Math.abs(moment - before - expected));
    before = moment;
  }
  return farthest;
}

test('refreshes told in whole milliseconds and drawn late still make an even beat', () => {
  const { rhythm, see } = watching();
  const seen = refreshes(
    900,
    SIXTY_HZ_MS,
    (index) => ((index * 7) % 11) * 0.3
  ).map((refresh) => see(refresh));
  expect(rhythm.beat()?.everyMs ?? 0).toBeCloseTo(SIXTY_HZ_MS, 1);
  expect(farthestFrom(SIXTY_HZ_MS, seen.slice(5))).toBeLessThan(0.4);
});

test('a better guess of when refreshes happen moves the beat gently', () => {
  const { see } = watching();
  const seen = refreshes(700, SIXTY_HZ_MS, (index) =>
    index < 200 ? 0.1 : 1.9
  ).map((refresh) => see(refresh));
  expect(farthestFrom(SIXTY_HZ_MS, seen.slice(5))).toBeLessThan(0.4);
  const off = (seen.at(-1) ?? 0) - (seen.at(100) ?? 0) - 599 * SIXTY_HZ_MS;
  expect(off).toBeGreaterThan(1);
});

test('a page that leaves out every third refresh still knows the beat', () => {
  const { rhythm, see } = watching(0.1);
  for (const [index, refresh] of refreshes(
    120,
    SIXTY_HZ_MS,
    () => 0.2
  ).entries())
    if (index % 3 < 2) see(refresh);
  expect(rhythm.beat()?.everyMs ?? 0).toBeCloseTo(SIXTY_HZ_MS, 1);
});

test('a beat is only believed after a few refreshes that agree, and follows a display that changes its rate', () => {
  const { rhythm, see } = watching(0.1);
  const slow = refreshes(100, SIXTY_HZ_MS, () => 0.2);
  for (const refresh of slow.slice(0, 3)) see(refresh);
  expect(rhythm.beat()).toBeUndefined();
  for (const refresh of slow.slice(3)) see(refresh);
  expect(rhythm.beat()?.everyMs ?? 0).toBeCloseTo(SIXTY_HZ_MS, 1);
  const from = 100 * SIXTY_HZ_MS;
  for (const { at, lateMs } of refreshes(100, SIXTY_HZ_MS / 2, () => 0.2))
    see({ at: from + at, lateMs });
  expect(rhythm.beat()?.everyMs ?? 0).toBeCloseTo(SIXTY_HZ_MS / 2, 1);
});

test.each([3_600_000, -3_600_000])(
  'a clock that was set by %i ms is followed at once',
  (byMs) => {
    const { see } = watching();
    const list = refreshes(200, SIXTY_HZ_MS, () => 0.2);
    const before = list.slice(0, 199).map((refresh) => see(refresh));
    const last = list.at(-1) ?? { at: 0, lateMs: 0 };
    const seen = see(last, OPENED_AT_MS + byMs);
    expect(seen - (before.at(-1) ?? 0) - byMs).toBeCloseTo(SIXTY_HZ_MS, -1);
  }
);

test('a refresh without a time counts as happening now', () => {
  const { rhythm } = watching();
  expect(rhythm.note(Number.NaN)).toBe(0);
  expect(rhythm.beat()).toBeUndefined();
});

test('the beat tells which refresh a moment belongs to and which one comes next', () => {
  const beat = { at: 100, everyMs: 10 };
  expect(nearestBeat(beat, 124)).toBe(120);
  expect(nearestBeat(beat, 86)).toBe(90);
  expect(beatAfter(beat, 124)).toBe(130);
  expect(beatAfter(beat, 126)).toBe(130);
  expect(beatAfter(beat, 130)).toBe(140);
});

test.each([
  [60, 1],
  [90, 1],
  [120, 1],
  [144, 1],
  [240, 2],
])(
  'a %i Hz display gets a new picture at every refresh number %i',
  (hz, every) => {
    const beat = { at: 0, everyMs: 1000 / hz };
    expect(pictureEveryMs(beat)).toBeCloseTo((every * 1000) / hz, 9);
    expect(isPictureLate(beat, 0, (every - 1) * beat.everyMs)).toBe(false);
    expect(isPictureLate(beat, 0, every * beat.everyMs)).toBe(true);
    expect(isPictureLate(beat, beat.everyMs, 0)).toBe(false);
  }
);

test('only a finite moment with a positive interval is a beat', () => {
  expect(isDisplayBeat({ at: 1, everyMs: 16 })).toBe(true);
  for (const value of [
    null,
    'beat',
    { at: 1 },
    { everyMs: 16 },
    { at: Number.NaN, everyMs: 16 },
    { at: 1, everyMs: 0 },
    { at: 1, everyMs: -16 },
    { at: 1, everyMs: Number.POSITIVE_INFINITY },
  ])
    expect(isDisplayBeat(value)).toBe(false);
});
