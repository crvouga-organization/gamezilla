import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Message } from '@pkgs/message-shared-ts/message';
import { simulationInputPolicy } from '@pkgs/turn-game-shared-ts/game-simulation';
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

export function replicaInputLead(options: ReplicaOptions): SimulationInputLead {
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
