import { expect, test } from 'bun:test';
import type { DisplayBeat } from '@platform/clock-shared/display-beat';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { defineSimulation } from '@platform/turn-game-shared/game-simulation';
import {
  positionStream,
  type SimulationPosition,
} from '@product/game-simulation-shared/simulation-playback';

const EVERY_MS = 20;
const BEAT: DisplayBeat = { at: 0, everyMs: EVERY_MS };
const FAR = Number.MAX_SAFE_INTEGER;

const counter = defineSimulation<number, number>(
  {
    initialize: () => 0,
    parseInput: (value) => (typeof value === 'number' ? value : null),
    result: () => null,
    step: (state) => state + 1,
  },
  {
    encode: String,
    decode: (text) => (Number.isFinite(Number(text)) ? Number(text) : null),
  },
  {
    tickRate: 60,
    snapshotRate: 20,
    maxQueuedInputs: 64,
    maxCatchUpTicks: 8,
    maxInputLeadTicks: 30,
  },
  {
    presentation: {
      interpolate: (previous, current, fraction) =>
        fraction < 1 ? previous : current,
      settle: (state) => state,
    },
  }
);

const SNAPSHOT = {
  version: 1,
  epoch: 'round',
  tick: 1,
  revision: 1,
  paused: false,
  state: '1',
  acknowledged: {},
} as const;

function openStream() {
  const { clock, timers } = createHarnessClock();
  const published: { readonly at: number; readonly seenAt: number }[] = [];
  const page = { isListening: true };
  const publish = ({ seenAt = Number.NaN }: SimulationPosition): boolean => {
    if (page.isListening) published.push({ at: clock.now(), seenAt });
    return page.isListening;
  };
  const stopped = new AbortController();
  const stream = positionStream(
    { clock, timers, signal: stopped.signal, publish },
    counter,
    (_, at) => ({ epoch: 'round', revision: 1, tick: at, position: String(at) })
  );
  const news = (at: number, beat: DisplayBeat = BEAT) =>
    stream.start(SNAPSHOT, at, FAR, beat)?.seenAt;
  const pass = (ms: number) => {
    for (let passed = 0; passed < ms; passed += 1) clock.advance(1);
  };
  return {
    pass,
    isWaiting: () => clock.nextDueAt() !== null,
    page,
    published,
    news,
    seen: () => published.map(({ seenAt }) => seenAt),
    stop: () => stopped.abort(),
  };
}

test('every position is made for the refresh at which it will be seen, once, before it happens', () => {
  const stream = openStream();
  stream.pass(5);
  expect(stream.news(5)).toBe(20);
  stream.pass(95);
  expect(stream.seen()).toEqual([40, 60, 80, 100]);
  for (const { at, seenAt } of stream.published)
    expect(at).toBeLessThan(seenAt);
  stream.stop();
  expect(stream.isWaiting()).toBe(false);
});

test('news changes the picture that is still to be seen, and the next one once it is too late for that', () => {
  const stream = openStream();
  stream.pass(5);
  expect(stream.news(5)).toBe(20);
  stream.pass(6);
  expect(stream.news(11)).toBe(20);
  stream.pass(8);
  expect(stream.news(19)).toBe(40);
  stream.pass(20);
  expect(stream.seen()).toEqual([]);
  stream.pass(10);
  expect(stream.seen()).toEqual([60]);
});

test('news that arrives late never plans a picture back in time', () => {
  const stream = openStream();
  stream.news(0);
  stream.pass(105);
  const last = stream.seen().at(-1) ?? 0;
  expect(last).toBe(120);
  expect(stream.news(105 - 3 * EVERY_MS)).toBe(last);
  stream.pass(3 * EVERY_MS + EVERY_MS);
  const seen = stream.seen();
  expect(seen).toEqual([...seen].sort((a, b) => a - b));
  expect(new Set(seen).size).toBe(seen.length);
});

test('a clock that was set back is followed', () => {
  const stream = openStream();
  const later = { at: 3_600_000, everyMs: EVERY_MS };
  stream.news(3_600_000, later);
  expect(stream.news(45)).toBe(60);
  stream.pass(20);
  expect(stream.seen()).toEqual([80]);
});

test('a position nobody took yet is offered again for the same refresh', () => {
  const stream = openStream();
  stream.news(0);
  stream.page.isListening = false;
  stream.pass(EVERY_MS + 1);
  expect(stream.seen()).toEqual([]);
  stream.page.isListening = true;
  stream.pass(4);
  expect(stream.seen()).toEqual([2 * EVERY_MS]);
});

test('a display faster than 120 Hz gets a position for every second refresh', () => {
  const stream = openStream();
  const fast = { at: 0, everyMs: 4 };
  stream.news(0, fast);
  stream.pass(40);
  const seen = stream.seen();
  for (const [index, moment] of seen.entries())
    if (index > 0) expect(moment - (seen[index - 1] ?? 0)).toBe(8);
  expect(seen.length).toBeGreaterThan(2);
});
