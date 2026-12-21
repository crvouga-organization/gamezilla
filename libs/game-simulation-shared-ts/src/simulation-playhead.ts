import { assert } from '@pkgs/assert-root-shared-ts/singleton';

const CATCH_UP_TICKS = 20;
const MAX_RATE_SHIFT = 0.08;
const MIN_RATE_SHIFT = 0.02;
const SNAP_SECONDS = 0.5;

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
