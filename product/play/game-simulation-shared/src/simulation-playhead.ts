import { assert } from '@platform/assert-shared/singleton';

const CATCH_UP_TICKS = 20;
const MAX_RATE_SHIFT = 0.08;
const MIN_RATE_SHIFT = 0.02;
const SNAP_SECONDS = 0.5;
const HALF_TICK = 0.5;
const SAME_RATE_TICKS = 0.025;
const HELD_WITHIN_TICKS = 0.75;
const FARTHEST_OFF_TICKS = 3;
const SLIDE = 0.1;

export class SimulationPlayhead {
  private readonly intervalMs: number;
  private playhead: number | null = null;
  private playedAt = Number.NaN;

  constructor(private readonly tickRate: number) {
    assert.positive(tickRate, 'simulation playhead tick rate must be positive');
    this.intervalMs = 1000 / tickRate;
  }

  advance(target: number, nowMs: number): number {
    assert.positive(
      this.intervalMs,
      'simulation playhead interval must be positive'
    );
    assert.number(target, 'simulation playhead target must be finite');
    assert.number(nowMs, 'simulation playhead timestamp must be finite');
    const playhead = this.playhead;
    const elapsed = (nowMs - this.playedAt) / this.intervalMs;
    this.playedAt = nowMs;
    if (
      playhead === null ||
      !(elapsed >= 0) ||
      Math.abs(target - playhead) > SNAP_SECONDS * this.tickRate
    ) {
      this.playhead = target;
      return target;
    }
    const error = target - playhead;
    const rate = Math.min(
      MAX_RATE_SHIFT,
      Math.max(MIN_RATE_SHIFT, Math.abs(error) / CATCH_UP_TICKS)
    );
    const shift = Math.sign(error) * Math.min(Math.abs(error), elapsed * rate);
    this.playhead = playhead + elapsed + shift;
    return this.playhead;
  }

  hold(tick: number): void {
    assert.number(tick, 'simulation playhead held tick must be finite');
    this.playhead = tick;
  }

  reset(): void {
    assert.positive(
      this.intervalMs,
      'simulation playhead interval must remain positive'
    );
    this.playhead = null;
    this.playedAt = Number.NaN;
  }
}

export function simulationStride(tickRate: number) {
  assert.positive(tickRate, 'simulation stride tick rate must be positive');
  const tickMs = 1000 / tickRate;
  let drawnAt = Number.NaN;
  return {
    drew(nowMs: number): void {
      assert.number(nowMs, 'a picture is drawn at a finite time');
      drawnAt = nowMs;
    },
    next(drawn: number | null, playhead: number, nowMs: number): number {
      assert.positive(tickMs, 'simulation stride interval must be positive');
      const ticks = (nowMs - drawnAt) / tickMs;
      const halves = Math.round(ticks / HALF_TICK);
      const stride = halves * HALF_TICK;
      if (drawn === null || !(Math.abs(ticks - stride) <= SAME_RATE_TICKS))
        return exactly(playhead);
      return strideFrom(drawn, playhead, halves);
    },
  };
}

function strideFrom(drawn: number, playhead: number, halves: number): number {
  const isWhole = halves % 2 === 0;
  const stride = halves * HALF_TICK;
  const next = drawn + stride;
  const off = Math.abs(playhead - next);
  const isOnTheGrid = Number.isInteger(isWhole ? next : next / HALF_TICK);
  if (isOnTheGrid && off <= HELD_WITHIN_TICKS) return next;
  const goal = isWhole ? Math.round(playhead) : toHalf(playhead);
  const slide = off > FARTHEST_OFF_TICKS ? Infinity : stride * SLIDE;
  return next + Math.max(-slide, Math.min(slide, goal - next));
}

function exactly(tick: number): number {
  const nearest = Math.round(tick);
  return Math.abs(tick - nearest) < 1e-9 ? nearest : tick;
}

function toHalf(tick: number): number {
  return Math.round(tick / HALF_TICK) * HALF_TICK;
}
