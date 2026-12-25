import { assert } from '@platform/assert-shared/singleton';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import { SimulationPlayhead } from './simulation-playhead';

const ARRIVALS = 48;
const FRAMES = 64;
const STALE_MS = 1000;
const SAFETY_MS = 12;
const MAX_JITTER_MS = 400;

type Frame = { readonly tick: number; readonly state: unknown };

type SpectatorWindow = {
  readonly tick: number;
  readonly from: Frame;
  readonly to?: Frame;
};

export type SpectatedFrame = Frame;

export class SimulationSpectatorPlayback {
  private readonly intervalMs: number;
  private readonly snapshotGapMs: number;
  private readonly offsets = new Float64Array(ARRIVALS);
  private count = 0;
  private next = 0;
  private arrivedAt = Number.NaN;
  private frames: Frame[] = [];
  private readonly playhead: SimulationPlayhead;

  constructor(private readonly simulation: RegisteredSimulation) {
    const { tickRate, snapshotRate } = simulation.timing;
    assert.positive(tickRate, 'spectator playback tick rate must be positive');
    assert.positive(
      snapshotRate,
      'spectator playback snapshot rate must be positive'
    );
    this.intervalMs = 1000 / tickRate;
    this.snapshotGapMs = 1000 / snapshotRate;
    this.playhead = new SimulationPlayhead(tickRate);
  }

  arrive(tick: number, state: unknown, atMs: number): void {
    assert.nonNegative(tick, 'spectator frame tick must be nonnegative');
    assert.number(atMs, 'spectator arrival timestamp must be finite');
    const last = this.frames.at(-1);
    if (last !== undefined && tick <= last.tick) return;
    if (atMs - this.arrivedAt > STALE_MS) this.reset();
    this.arrivedAt = atMs;
    this.frames.push({ tick, state });
    if (this.frames.length > FRAMES) this.frames.shift();
    this.offsets[this.next] = atMs - tick * this.intervalMs;
    this.next = (this.next + 1) % ARRIVALS;
    this.count = Math.min(ARRIVALS, this.count + 1);
  }

  reset(): void {
    assert.positive(
      this.intervalMs,
      'spectator playback interval must remain positive'
    );
    this.count = 0;
    this.next = 0;
    this.arrivedAt = Number.NaN;
    this.frames = [];
    this.playhead.reset();
  }

  private target(nowMs: number): number | null {
    assert.positive(
      this.intervalMs,
      'spectator playback interval must be positive'
    );
    if (this.count === 0) return null;
    let earliest = Number.POSITIVE_INFINITY;
    let latest = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < this.count; index++) {
      const offset = this.offsets[index] ?? 0;
      earliest = Math.min(earliest, offset);
      latest = Math.max(latest, offset);
    }
    const jitter = Math.min(MAX_JITTER_MS, latest - earliest);
    const delay = this.snapshotGapMs + jitter + SAFETY_MS;
    return (nowMs - earliest - delay) / this.intervalMs;
  }

  resume(tick: number, nowMs: number): void {
    assert.nonNegative(tick, 'spectator resume tick must be nonnegative');
    this.playhead.reset();
    this.playhead.advance(tick, nowMs);
  }

  sample(nowMs: number): SpectatedFrame | null {
    const window = this.window(nowMs);
    return window === null ? null : this.interpolate(window);
  }

  private window(nowMs: number): SpectatorWindow | null {
    const target = this.target(nowMs);
    const first = this.frames[0];
    const last = this.frames.at(-1);
    if (target === null || first === undefined || last === undefined)
      return null;
    const advanced = this.playhead.advance(target, nowMs);
    const tick = Math.max(first.tick, Math.min(last.tick, advanced));
    this.playhead.hold(tick);

    assert.number(tick, 'spectator sample tick must be finite');
    const at = this.frames.findLastIndex((frame) => frame.tick <= tick);
    if (at > 0) this.frames = this.frames.slice(at);
    const [from, to] = this.frames;
    if (from === undefined) return null;
    return { tick, from, ...(to === undefined ? {} : { to }) };
  }

  private interpolate({ tick, from, to }: SpectatorWindow): SpectatedFrame {
    if (to === undefined || tick <= from.tick)
      return { tick, state: from.state };
    const tickSpan = to.tick - from.tick;
    assert.positive(
      tickSpan,
      'spectator interpolation frame span must be positive'
    );
    return {
      tick,
      state: this.simulation.presentation.interpolate(
        from.state,
        to.state,
        (tick - from.tick) / tickSpan
      ),
    };
  }
}
