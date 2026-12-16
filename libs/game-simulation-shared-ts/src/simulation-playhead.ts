const CATCH_UP_TICKS = 20;
const MAX_RATE_SHIFT = 0.08;
const MIN_RATE_SHIFT = 0.02;
const SNAP_SECONDS = 0.5;

export class SimulationPlayhead {
  private readonly intervalMs: number;
  private playhead: number | null = null;
  private playedAt = Number.NaN;

  constructor(private readonly tickRate: number) {
    this.intervalMs = 1000 / tickRate;
  }

  advance(target: number, nowMs: number): number {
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
    this.playhead = tick;
  }

  reset(): void {
    this.playhead = null;
    this.playedAt = Number.NaN;
  }
}
