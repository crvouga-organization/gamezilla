import { expect, test } from 'bun:test';
import { SimulationPlayhead } from '@libs/game-simulation-shared-ts/simulation-playhead';

const TICK_RATE = 30;
const FRAME_MS = 1000 / 60;
const TICKS_PER_FRAME = 0.5;

const target = (frame: number) => 10 + frame * TICKS_PER_FRAME;

test('the playhead settles a frame past the target within a second, without hurrying', () => {
  const playhead = new SimulationPlayhead(TICK_RATE);
  const shown = Array.from({ length: 120 }, (_, frame) =>
    playhead.advance(target(frame), frame * FRAME_MS)
  );
  for (const [frame, tick] of shown.entries()) {
    if (frame === 0) continue;
    const step = tick - (shown[frame - 1] ?? 0);
    expect(step).toBeGreaterThanOrEqual(TICKS_PER_FRAME - 1e-9);
    expect(step).toBeLessThanOrEqual(TICKS_PER_FRAME * 1.08 + 1e-9);
  }
  for (const frame of [60, 119])
    expect(shown[frame]).toBeCloseTo(target(frame) + TICKS_PER_FRAME, 9);
});
