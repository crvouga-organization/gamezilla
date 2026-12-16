import type {
  RegisteredSimulation,
  SimulationTiming,
} from '@pkgs/turn-game-shared-ts/game-simulation';

const ARRIVALS = 48;
const FRAMES = 64;
const STALE_MS = 1000;
const SAFETY_MS = 12;
const MAX_JITTER_MS = 400;
const CATCH_UP_TICKS = 40;
const MAX_RATE_SHIFT = 0.08;
const SNAP_SECONDS = 0.5;

type Frame = { readonly tick: number; readonly state: unknown };

type SpectatedFrame = { readonly tick: number; readonly state: unknown };
type Interpolate = (
  previous: unknown,
  current: unknown,
  fraction: number
) => unknown;

export class SimulationSpectatorPlayback {
  private readonly intervalMs: number;
  private readonly snapshotGapMs: number;
  private readonly offsets = new Float64Array(ARRIVALS);
  private count = 0;
  private next = 0;
  private arrivedAt = Number.NaN;
  private frames: Frame[] = [];
  private playhead: number | null = null;
  private playedAt = Number.NaN;

  constructor(
    private readonly timing: SimulationTiming,
    private readonly interpolate: Interpolate
  ) {
    const { tickRate, snapshotRate } = timing;
    this.intervalMs = 1000 / tickRate;
    this.snapshotGapMs = 1000 / snapshotRate;
  }

  arrive(tick: number, state: unknown, atMs: number): void {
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
    this.count = 0;
    this.next = 0;
    this.arrivedAt = Number.NaN;
    this.frames = [];
    this.playhead = null;
    this.playedAt = Number.NaN;
  }

  private target(nowMs: number): number | null {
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

  sample(nowMs: number): SpectatedFrame | null {
    const target = this.target(nowMs);
    const first = this.frames[0];
    const last = this.frames.at(-1);
    if (target === null || first === undefined || last === undefined)
      return null;
    const advanced = this.advance(target, nowMs);
    const tick = Math.max(first.tick, Math.min(last.tick, advanced));
    this.playhead = tick;
    return { tick, state: this.stateAt(tick) };
  }

  private advance(target: number, nowMs: number): number {
    const playhead = this.playhead;
    const elapsed = (nowMs - this.playedAt) / this.intervalMs;
    this.playedAt = nowMs;
    if (
      playhead === null ||
      !(elapsed >= 0) ||
      Math.abs(target - playhead) > SNAP_SECONDS * this.timing.tickRate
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

  private stateAt(tick: number): unknown {
    const at = this.frames.findLastIndex((frame) => frame.tick <= tick);
    if (at > 0) this.frames = this.frames.slice(at);
    const [from, to] = this.frames;
    if (from === undefined) return null;
    if (to === undefined || tick <= from.tick) return from.state;
    return this.interpolate(
      from.state,
      to.state,
      (tick - from.tick) / (to.tick - from.tick)
    );
  }
}

export function spectatorPlayback(
  simulation: RegisteredSimulation
): SimulationSpectatorPlayback | null {
  const interpolate = simulation.presentation?.interpolate;
  return interpolate === undefined
    ? null
    : new SimulationSpectatorPlayback(simulation.timing, interpolate);
}
