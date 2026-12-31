import type { ActorRuntime } from '@platform/actor-shared/actor';
import { assert } from '@platform/assert-shared/singleton';
import {
  beatAfter,
  type DisplayBeat,
  nearestBeat,
  pictureEveryMs,
} from '@platform/clock-shared/display-beat';
import type { Timers } from '@platform/clock-shared/types';
import { isPlainRecord } from '@platform/message-shared/message';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import type { SimulationSnapshotPayload } from './simulation-messages';
import { SimulationPlayhead } from './simulation-playhead';

const ARRIVALS = 48;
const FRAMES = 64;
const STALE_MS = 1000;
const SAFETY_MS = 12;
const MAX_JITTER_MS = 400;
const FARTHEST_PICTURES_AHEAD = 6;
const TRAVEL_MS = 2;
const AFTER_A_BEAT_MS = 1;
const RETRY_MS = 4;
const LONGEST_WITHOUT_NEWS_MS = 1000;

type Frame = { readonly tick: number; readonly state: unknown };

export type SpectatedFrame = Frame;

export class SimulationSpectatorPlayback {
  private readonly intervalMs: number;
  private readonly snapshotGapMs: number;
  private readonly offsets = new Float64Array(ARRIVALS);
  private count = 0;
  private next = 0;
  private arrivedAt = Number.NaN;
  private readonly frames: Frame[] = [];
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

  arrive(frame: SpectatedFrame, atMs: number): void {
    const { tick } = frame;
    assert.nonNegative(tick, 'spectator frame tick must be nonnegative');
    assert.number(atMs, 'spectator arrival timestamp must be finite');
    const last = this.frames.at(-1);
    if (last !== undefined && tick <= last.tick) return;
    if (atMs - this.arrivedAt > STALE_MS) this.reset();
    this.arrivedAt = atMs;
    this.frames.push(frame);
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
    this.frames.length = 0;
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
    const target = this.target(nowMs);
    const first = this.frames[0];
    const last = this.frames.at(-1);
    if (target === null || first === undefined || last === undefined)
      return null;
    const advanced = this.playhead.advance(target, nowMs);
    const tick = Math.max(first.tick, Math.min(last.tick, advanced));
    this.playhead.hold(tick);

    assert.number(tick, 'spectator sample tick must be finite');
    let from = first;
    let to = this.frames[1];
    for (let skipped = 0; skipped < FRAMES; skipped++) {
      if (!to || to.tick > tick) break;
      this.frames.shift();
      from = to;
      to = this.frames[1];
    }
    if (!to || tick <= from.tick) return from;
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
  readonly seenAt?: number;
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
    [value['through'], value['seenAt']].every(
      (moment) => moment === undefined || Number.isFinite(moment)
    )
  );
}

type Anchor = {
  readonly snapshot: SimulationSnapshotPayload;
  readonly at: number;
  readonly start: number;
  readonly limit: number;
  readonly beat: DisplayBeat | undefined;
};

function wasClockSetBack(beat: DisplayBeat, last: number, now: number) {
  return last > now + FARTHEST_PICTURES_AHEAD * pictureEveryMs(beat);
}

function nextSeenAt(beat: DisplayBeat, last: number, now: number): number {
  assert.number(now, 'the present must be finite');
  const following = nearestBeat(beat, last + pictureEveryMs(beat));
  const isNext = following > now && !wasClockSetBack(beat, last, now);
  return isNext ? following : beatAfter(beat, now + TRAVEL_MS);
}

function momentFor(
  beat: DisplayBeat | undefined,
  seenAt: number,
  now: number
): number {
  if (beat === undefined) return now;
  const isStillToBeSeen =
    seenAt > now + TRAVEL_MS && !wasClockSetBack(beat, seenAt, now);
  return isStillToBeSeen ? seenAt : nextSeenAt(beat, seenAt, now);
}

function samplingIntervalMs(tickRate: number): number {
  const rate = Math.min(120, Math.max(60, tickRate));
  assert.positive(rate, 'simulation sampling rate must be positive');
  return 1000 / rate;
}

function alarm(timers: Timers, ring: () => void) {
  let timer: unknown;
  return {
    isSet: () => timer !== undefined,
    clear() {
      timers.clearTimeout(timer);
      timer = undefined;
    },
    setIn(delayMs: number) {
      timers.clearTimeout(timer);
      timer = timers.setTimeout(() => {
        timer = undefined;
        ring();
      }, delayMs);
    },
  };
}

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
  const intervalMs = samplingIntervalMs(simulation.timing.tickRate);
  const turn = { advance: () => {} };
  const wake = alarm(timers, () => turn.advance());
  let anchor: Anchor | null = null;
  let seenAt = Number.NEGATIVE_INFINITY;

  const stop = () => {
    wake.clear();
    anchor = null;
    seenAt = Number.NEGATIVE_INFINITY;
  };
  signal.addEventListener('abort', stop, { once: true });

  function sampleFor({ snapshot, beat }: Anchor, moment: number) {
    const frame = sample(snapshot, moment);
    return frame && beat ? { ...frame, seenAt: moment } : frame;
  }

  function wakeAfterTheNext(now: number) {
    const afterBeatMs = seenAt + AFTER_A_BEAT_MS - now;
    const isBeatKnown = Number.isFinite(seenAt);
    wake.setIn(
      isBeatKnown ? Math.max(AFTER_A_BEAT_MS, afterBeatMs) : intervalMs
    );
  }

  turn.advance = () => {
    if (!anchor || signal.aborted) return;
    const { at, start, limit, beat } = anchor;
    const elapsed = Math.max(0, clock.now() - start);
    if (elapsed > LONGEST_WITHOUT_NEWS_MS) return stop();
    const now = at + elapsed;
    const next = sampleFor(anchor, beat ? nextSeenAt(beat, seenAt, now) : now);
    if (!next) return stop();
    if (!publish(next)) return wake.setIn(RETRY_MS);
    if ((next.through ?? next.tick) >= limit) return stop();
    seenAt = next.seenAt ?? seenAt;
    wakeAfterTheNext(now);
  };

  function start(
    snapshot: SimulationSnapshotPayload,
    at: number,
    limit: number,
    beat?: DisplayBeat
  ) {
    assert.number(at, 'stream origin must be finite');
    const next: Anchor = { snapshot, at, start: clock.now(), limit, beat };
    const frame = sampleFor(next, momentFor(beat, seenAt, at));
    if (!frame || (frame.through ?? frame.tick) >= limit) stop();
    else {
      anchor = next;
      seenAt = frame.seenAt ?? Number.NEGATIVE_INFINITY;
      if (!wake.isSet() || beat) wakeAfterTheNext(at);
    }
    return frame;
  }
  return { start, stop };
}
