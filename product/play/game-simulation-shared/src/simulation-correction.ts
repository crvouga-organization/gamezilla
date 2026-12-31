import { assert } from '@platform/assert-shared/singleton';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import type { RollbackInsert, RollbackTimeline } from './rollback-timeline';
import { SimulationAuthorityClock } from './simulation-authority-clock';
import type {
  SimulationInputPayload,
  SimulationRelayedInputPayload,
  SimulationSnapshotPayload,
} from './simulation-messages';
import { SimulationPlayhead, simulationStride } from './simulation-playhead';
import {
  replicaAuthorityTick,
  replicaInputLead,
} from './simulation-replica-snapshots';

const SETTLE_MS = 200;

type Settling = {
  readonly shown: unknown;
  readonly corrected: unknown;
  readonly at: number;
};

type Timeline = RollbackTimeline<unknown, unknown>;

export function insertReplicaInput(
  simulation: RegisteredSimulation,
  timeline: Timeline | null,
  payload: SimulationInputPayload,
  expectedEpoch: string
) {
  if (timeline === null || payload.epoch !== expectedEpoch) return null;
  const value = simulation.parseInput(payload.value);
  if (value === null) return null;
  const { playerId, sequence, tick } = payload;
  return timeline.insert({ playerId, sequence, tick, value });
}

export class SimulationPlayerPlayback {
  private readonly clock: SimulationAuthorityClock;
  private readonly pace: SimulationPlayhead;
  private readonly stride;
  private shown: unknown = null;
  private shownTick = 0;
  private settling: Settling | null = null;
  private corrected = false;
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
    this.stride = simulationStride(tickRate);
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
    this.resetCorrection();
    this.stamped.clear();
    this.tick = null;
    if (resetLead) this.lead.reset();
  }

  follow(tick: number, now: number): void {
    assert.number(tick, 'displayed player tick must be finite');
    this.tick = tick;
    this.stride.drew(now);
    this.pace.reset();
    this.pace.advance(tick, now);
    this.resetCorrection();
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
    assert.defined(
      this.simulation,
      'simulation correction requires a registered simulation'
    );
    this.corrected = true;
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
    const playhead = this.pace.advance(target, now);
    const paced = this.stride.next(this.tick, playhead, now);
    const at = Math.max(
      timeline.confirmedTick(),
      this.tick ?? Number.NEGATIVE_INFINITY,
      paced
    );
    if (!timeline.advancePrediction(at, request)) return null;
    const tick = Math.min(at, timeline.presentTick());
    if (tick !== paced) this.pace.hold(tick);
    this.stride.drew(now);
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
    const predicted = this.present(state, tick, now, timeline);
    return presentPrediction?.(timeline.confirmed(), predicted) ?? predicted;
  }

  private resetCorrection(): void {
    assert.defined(
      this.simulation,
      'simulation correction requires a registered simulation'
    );
    this.shown = null;
    this.settling = null;
    this.corrected = false;
  }

  private present(
    state: unknown,
    tick: number,
    now: number,
    timeline: RollbackTimeline<unknown, unknown>
  ): unknown {
    assert.number(tick, 'correction tick must be finite');
    assert.number(now, 'correction timestamp must be finite');
    const shown = this.shown;
    if (this.corrected && shown !== null) {
      const corrected = redrawnAt(this.simulation, timeline, this.shownTick);
      if (corrected !== null) this.settling = { shown, corrected, at: now };
    }
    this.corrected = false;
    const presented = this.settled(state, now);
    this.shownTick = tick;
    this.shown = presented;
    return presented;
  }

  private settled(state: unknown, now: number): unknown {
    assert.number(now, 'correction settle timestamp must be finite');
    const settling = this.settling;
    if (settling === null) return state;
    const weight = 1 - (now - settling.at) / SETTLE_MS;
    if (!(weight > 0)) {
      this.settling = null;
      return state;
    }
    return this.simulation.presentation.settle(
      state,
      settling.shown,
      settling.corrected,
      Math.min(1, weight)
    );
  }
}

function redrawnAt(
  simulation: RegisteredSimulation,
  timeline: RollbackTimeline<unknown, unknown>,
  tick: number
): unknown | null {
  const floor = Math.floor(tick);
  const from = timeline.heldAt(floor);
  if (from === null || tick === floor) return from;
  const to = timeline.heldAt(floor + 1);
  return to === null
    ? null
    : simulation.presentation.interpolate(from, to, tick - floor);
}
