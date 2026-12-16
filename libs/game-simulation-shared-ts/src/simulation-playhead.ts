const CATCH_UP_TICKS = 20;
const MAX_RATE_SHIFT = 0.08;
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
    const shift = Math.max(
      -MAX_RATE_SHIFT,
      Math.min(MAX_RATE_SHIFT, (target - playhead) / CATCH_UP_TICKS)
    );
    this.playhead = playhead + elapsed * (1 + shift);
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
