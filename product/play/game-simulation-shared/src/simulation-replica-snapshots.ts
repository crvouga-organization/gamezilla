import { assert } from '@platform/assert-shared/singleton';
import type { Message } from '@platform/message-shared/message';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import { simulationInputPolicy } from '@platform/turn-game-shared/game-simulation';
import { SimulationCommandOutbox } from './simulation-command-outbox';
import {
  networkInputLead,
  onDeviceInputLead,
  type SimulationInputLead,
} from './simulation-input-lead';
import {
  type SimulationSnapshotPayload,
  SimulationStateChanged,
} from './simulation-messages';
import type { ReplicaOptions } from './simulation-replica-options';
import {
  replicaTimeline,
  type SimulationOrigin,
} from './simulation-replica-origin';

export function replicaInputLead(
  options: Pick<ReplicaOptions, 'simulation' | 'onDevice'>
): SimulationInputLead {
  return options.onDevice === true
    ? onDeviceInputLead()
    : networkInputLead(options.simulation.timing);
}

export function replicaCommandOutbox(
  options: ReplicaOptions
): SimulationCommandOutbox | null {
  const policy = simulationInputPolicy(options.simulation);
  return policy.mode === 'commands'
    ? new SimulationCommandOutbox(Math.min(64, 2 * policy.maxPendingPerPlayer))
    : null;
}

export function replicaAuthorityTick(
  snapshotTick: number,
  receivedAt: number,
  now: number,
  tickRate: number
): number {
  const age = Math.max(0, now - receivedAt);
  return snapshotTick + (age * tickRate) / 1000;
}

export function replicaPresentationDelayMs(
  authorityTick: number,
  renderedTick: number,
  tickRate: number
): number {
  assert.positive(tickRate, 'replica tickRate must be positive');
  return Math.max(0, ((authorityTick - renderedTick) * 1000) / tickRate);
}

export function acceptedSnapshot(
  message: Message,
  expectedEpoch: string,
  latest: SimulationSnapshotPayload | null
): SimulationSnapshotPayload | null {
  if (
    !SimulationStateChanged.is(message) ||
    message.payload.epoch !== expectedEpoch
  )
    return null;
  const snapshot = message.payload;
  if (
    latest?.epoch === snapshot.epoch &&
    (snapshot.revision <= latest.revision || snapshot.tick < latest.tick)
  )
    return null;
  return snapshot;
}

export function startsNewPlayback(
  previous: SimulationSnapshotPayload | null,
  snapshot: SimulationSnapshotPayload
): boolean {
  return (
    previous?.epoch !== snapshot.epoch || previous.paused !== snapshot.paused
  );
}

export function arrivalIntervalMs(
  previous: SimulationSnapshotPayload | null,
  snapshot: SimulationSnapshotPayload,
  sinceLastArrivalMs: number
): number | null {
  return previous?.epoch === snapshot.epoch && !snapshot.paused
    ? sinceLastArrivalMs
    : null;
}

type Comparison = { readonly predicted: unknown; readonly agreed: boolean };
type Timeline = ReturnType<typeof replicaTimeline>;

export function reconcileTimeline(
  simulation: RegisteredSimulation,
  timeline: Timeline | null,
  frame: {
    readonly snapshot: SimulationSnapshotPayload;
    readonly state: unknown;
    readonly origin: () => SimulationOrigin;
  },
  prepared?: Comparison
) {
  const { snapshot, state, origin } = frame;
  assert.nonNegativeInteger(snapshot.tick, 'reconcile tick invalid');
  const base = {
    tick: snapshot.tick,
    state,
    acknowledged: snapshot.acknowledged,
  };
  if (snapshot.paused) return { timeline: null, comparison: null };
  if (timeline === null)
    return {
      timeline: replicaTimeline(simulation, origin(), base),
      comparison: null,
    };
  if (snapshot.tick <= timeline.confirmedTick())
    return { timeline, comparison: null };
  if (prepared) {
    timeline.rebase(
      prepared.agreed && prepared.predicted !== null
        ? { ...base, state: prepared.predicted }
        : base
    );
    return { timeline, comparison: prepared };
  }
  const predicted = timeline.confirm(snapshot.tick)
    ? timeline.confirmed()
    : null;
  const agreed =
    predicted !== null && simulation.codec.encode(predicted) === snapshot.state;
  if (!agreed) timeline.rebase(base);
  return { timeline, comparison: { predicted, agreed } };
}

export function simulationPredictionErrors(
  simulation: RegisteredSimulation,
  sides: Iterable<GameSide>,
  compared: {
    readonly predicted: unknown;
    readonly authoritative: unknown;
    readonly agreed: 0 | null;
  }
): readonly number[] {
  const measure = simulation.presentation.predictionError;
  if (measure === undefined) return [];
  const errors: number[] = [];
  for (const side of sides) {
    const error =
      compared.agreed ??
      measure(compared.predicted, compared.authoritative, side);
    if (error !== null && Number.isFinite(error) && error >= 0 && error <= 1)
      errors.push(error);
  }
  return errors;
}
