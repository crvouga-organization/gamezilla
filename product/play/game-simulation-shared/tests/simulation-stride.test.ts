import { expect, test } from 'bun:test';
import { simulationStride } from '@product/game-simulation-shared/simulation-playhead';

const TICK_RATE = 60;
const TICK_MS = 1000 / TICK_RATE;
const MOST_OFF = 0.12;

type Display = {
  readonly hz: number;
  readonly pictures?: number;
  readonly from?: number;
  readonly jitterMs?: (index: number) => number;
  readonly playhead: (tick: number, index: number) => number;
};

function drawn({ hz, pictures = 600, from = 100, ...display }: Display) {
  const stride = simulationStride(TICK_RATE);
  const ticks: number[] = [];
  let tick: number | null = null;
  for (let index = 0; index < pictures; index += 1) {
    const at = 1000 + (index * 1000) / hz;
    const now = at + (display.jitterMs?.(index) ?? 0);
    const playhead = display.playhead(from + (at - 1000) / TICK_MS, index);
    tick = stride.next(tick, playhead, now);
    stride.drew(now);
    ticks.push(tick);
  }
  return ticks;
}

function stepsOf(ticks: readonly number[]): readonly number[] {
  return ticks.slice(1).map((tick, index) => tick - (ticks[index] ?? 0));
}

const wobbling = (tick: number, index: number) =>
  tick + 0.6 * Math.sin(index / 9);

test.each([
  [60, 1],
  [120, 0.5],
])(
  'every picture of a %i Hz display is exactly %d of a step further, however the playhead wobbles',
  (hz, step) => {
    const ticks = drawn({ hz, playhead: wobbling });
    expect(new Set(stepsOf(ticks))).toEqual(new Set([step]));
  }
);

test('a picture drawn a little early or late is still one whole step further', () => {
  const ticks = drawn({
    hz: 60,
    playhead: wobbling,
    jitterMs: (index) => (index % 3) * 0.15,
  });
  expect(new Set(stepsOf(ticks))).toEqual(new Set([1]));
});

test.each([60, 120])(
  'a playhead that moved away is caught up with gently at %i Hz and ends on the grid again',
  (hz) => {
    const step = TICK_RATE / hz;
    for (const byTicks of [-2, 2]) {
      const ticks = drawn({
        hz,
        playhead: (tick, index) => (index < 60 ? tick : tick + byTicks),
      });
      for (const taken of stepsOf(ticks))
        expect(Math.abs(taken / step - 1)).toBeLessThan(MOST_OFF);
      const last = ticks.at(-1) ?? 0;
      expect(last % step).toBe(0);
      const wanted = 100 + 599 * step + byTicks;
      expect(Math.abs(last - wanted)).toBeLessThanOrEqual(0.75);
    }
  }
);

test('a playhead that jumped far away is followed at once', () => {
  const ticks = drawn({
    hz: 60,
    playhead: (tick, index) => (index < 60 ? tick : tick + 40),
  });
  expect(ticks[60]).toBe(200);
});

test('a display that beats differently from the game shows the playhead itself', () => {
  const seen: number[] = [];
  const ticks = drawn({
    hz: 90,
    playhead: (tick, index) => {
      seen.push(wobbling(tick, index));
      return wobbling(tick, index);
    },
  });
  for (const [index, tick] of ticks.entries())
    expect(tick).toBeCloseTo(seen[index] ?? Number.NaN, 8);
});
