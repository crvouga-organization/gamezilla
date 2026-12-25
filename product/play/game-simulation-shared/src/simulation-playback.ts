import type { ActorRuntime } from '@platform/actor-shared/actor';
import { assert } from '@platform/assert-shared/singleton';
import { isPlainRecord } from '@platform/message-shared/message';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import type { RollbackInsert, RollbackTimeline } from './rollback-timeline';
import { SimulationAuthorityClock } from './simulation-authority-clock';
import { redrawnAt, SimulationCorrection } from './simulation-correction';
import type {
  SimulationRelayedInputPayload,
  SimulationSnapshotPayload,
} from './simulation-messages';
import { SimulationPlayhead } from './simulation-playhead';
import {
  replicaAuthorityTick,
  replicaInputLead,
} from './simulation-replica-snapshots';

type Timeline = RollbackTimeline<unknown, unknown>;

export class SimulationPlayerPlayback {
  private readonly clock: SimulationAuthorityClock;
  private readonly pace: SimulationPlayhead;
  private readonly correction: SimulationCorrection;
  private readonly lead;
  private readonly stamped = new Map<string, number>();
  private arrivedAt = 0;
  tick: number | null = null;
  predicted = false;
  through = 0;

  constructor(
    private readonly simulation: RegisteredSimulation,
    onDevice = false
  ) {
    const { tickRate } = simulation.timing;
    assert.positive(tickRate, 'player tick rate must be positive');
    this.clock = new SimulationAuthorityClock(tickRate);
    this.pace = new SimulationPlayhead(tickRate);
    this.correction = new SimulationCorrection(simulation);
    this.lead = replicaInputLead({ simulation, onDevice });
  }

  arrive(snapshot: SimulationSnapshotPayload, at: number): void {
    assert.number(at, 'player arrival time must be finite');
    this.arrivedAt = at;
    if (!snapshot.paused) this.clock.arrive(snapshot.tick, at);
  }

  reset(resetLead: boolean): void {
    assert.defined(this.clock, 'player clock must remain defined');
    this.clock.reset();
    this.pace.reset();
    this.correction.reset();
    this.stamped.clear();
    this.tick = null;
    if (resetLead) this.lead.reset();
  }

  follow(tick: number, now: number): void {
    assert.number(tick, 'displayed player tick must be finite');
    this.tick = tick;
    this.pace.reset();
    this.pace.advance(tick, now);
    this.correction.reset();
  }

  stamp(side: string, sequence: number, tick: number): void {
    assert.nonNegativeInteger(tick, 'stamped tick invalid');
    if (this.stamped.size < 256) this.stamped.set(`${side}:${sequence}`, tick);
  }

  relay(payload: SimulationRelayedInputPayload, result: RollbackInsert): void {
    if (result === 'inserted' || result === 'moved') this.correct();
    const key = `${payload.playerId}:${payload.sequence}`;
    const stampedTick = this.stamped.get(key);
    if (stampedTick === undefined) return;
    this.stamped.delete(key);
    this.lead.observe(stampedTick, payload.at);
  }

  correct(): void {
    this.correction.mark();
  }

  authorityTick(snapshot: SimulationSnapshotPayload, now: number): number {
    if (this.clock.started())
      return Math.max(snapshot.tick, this.clock.tick(now));
    return replicaAuthorityTick(
      snapshot.tick,
      this.arrivedAt,
      now,
      this.simulation.timing.tickRate
    );
  }

  target(snapshot: SimulationSnapshotPayload, now: number): number {
    return this.authorityTick(snapshot, now) + this.lead.current();
  }

  sample(
    timeline: Timeline,
    target: number,
    now: number,
    request?: (target: number) => void
  ): unknown | null {
    assert.number(now, 'predicted sample timestamp must be finite');
    const advanced = this.pace.advance(target, now);
    const nearest = Math.round(advanced);
    const at = Math.max(
      timeline.confirmedTick(),
      this.tick ?? Number.NEGATIVE_INFINITY,
      Math.abs(advanced - nearest) < 1e-9 ? nearest : advanced
    );
    if (!timeline.advancePrediction(at, request)) return null;
    const tick = Math.min(at, timeline.presentTick());
    this.pace.hold(tick);
    this.through = tick;
    const state =
      redrawnAt(this.simulation, timeline, tick) ?? timeline.present();
    const { canPresentPrediction, presentPrediction } =
      this.simulation.presentation;
    if (canPresentPrediction?.(timeline.confirmed(), state) === false) {
      this.predicted = false;
      const confirmed = timeline.confirmedTick();
      if (this.tick !== null && confirmed < this.tick) return null;
      this.tick = confirmed;
      return timeline.confirmed();
    }
    this.tick = tick;
    this.predicted = true;
    const predicted = this.correction.present(state, tick, now, timeline);
    return presentPrediction?.(timeline.confirmed(), predicted) ?? predicted;
  }
}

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

export type SimulationPosition = {
  readonly epoch: string;
  readonly revision: number;
  readonly tick: number;
  readonly position: string;
  readonly input?: number;
  readonly through?: number;
};

export function simulationPosition(
  value: unknown
): value is SimulationPosition {
  return (
    isPlainRecord(value) &&
    typeof value['epoch'] === 'string' &&
    Number.isSafeInteger(value['revision']) &&
    Number.isFinite(value['tick']) &&
    typeof value['position'] === 'string' &&
    (value['input'] === undefined || Number.isSafeInteger(value['input'])) &&
    (value['through'] === undefined || Number.isFinite(value['through']))
  );
}

type Anchor = {
  readonly snapshot: SimulationSnapshotPayload;
  readonly at: number;
  readonly start: number;
  readonly limit: number;
};

type Sample = (
  snapshot: SimulationSnapshotPayload,
  at: number
) => SimulationPosition | null;

export function positionStream(
  runtime: ActorRuntime<SimulationPosition>,
  simulation: RegisteredSimulation,
  sample: Sample
) {
  const { timers, clock, signal, publish } = runtime;
  const rate = Math.min(120, Math.max(60, simulation.timing.tickRate));
  assert.positive(rate, 'simulation sampling rate must be positive');
  const interval = 1000 / rate;
  let timer: unknown;
  let anchor: Anchor | null = null;

  const stop = () => {
    timers.clearInterval(timer);
    timer = undefined;
    anchor = null;
  };
  signal.addEventListener('abort', stop, { once: true });
  function advance() {
    if (!anchor || signal.aborted) return;
    const { snapshot, at, start, limit } = anchor;
    const elapsed = Math.max(0, clock.now() - start);
    if (elapsed > 1000) return stop();
    const next = sample(snapshot, at + elapsed);
    if (!next || (publish(next) && (next.through ?? next.tick) >= limit))
      return stop();
  }
  function start(
    snapshot: SimulationSnapshotPayload,
    at: number,
    limit: number
  ) {
    assert.number(at, 'stream origin must be finite');
    const frame = sample(snapshot, at);
    if (!frame || (frame.through ?? frame.tick) >= limit) stop();
    else {
      anchor = { snapshot, at, start: clock.now(), limit };
      if (timer === undefined) timer = timers.setInterval(advance, interval);
    }
    return frame;
  }
  return { start, stop };
}
