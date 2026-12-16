import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { Message } from '@pkgs/message-shared-ts/message';
import type { RegisteredSimulation } from '@pkgs/turn-game-shared-ts/game-simulation';
import type { SimulationOrigin } from './simulation-replica-origin';

export type SimulationReplicaSample = {
  readonly snapshotAgeMs: number;
  readonly presentationDelayMs: number | null;
  readonly arrivalIntervalMs: number | null;
  readonly playbackSnaps: number;
  readonly resyncs: number;
  readonly inputRenderMs: readonly number[];
  readonly pendingInputs: number;
  readonly reconciled: boolean;
  readonly acknowledgmentMs: readonly number[];
  readonly predictionErrors: readonly number[];
};

export type ReplicaOptions = {
  readonly simulation: RegisteredSimulation;
  readonly clock: Clock;
  readonly send: (message: Message) => string | null;
  readonly measure: (sample: SimulationReplicaSample) => void;
  readonly origin?: () => SimulationOrigin;
  readonly onDevice?: boolean;
  readonly watching?: () => boolean;
};
