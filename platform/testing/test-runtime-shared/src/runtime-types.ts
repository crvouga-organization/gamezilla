import { assert } from '@platform/assert-shared/singleton';
import type { TimeZone } from '@platform/clock-shared/time-zones';
import type { Clock, Timers } from '@platform/clock-shared/types';
import type { CreateId, Random } from '@platform/uuid-shared/create-id';
import type { DecisionLog, DecisionPlan, Decisions } from './decisions';
import type {
  Deliver,
  EndpointId,
  Network,
  NetworkFaults,
} from './network-state';
import type { Rng } from './rng';
import type { Scheduler } from './scheduler-api';
import type { TraceRecorder } from './trace';

export type Capability = 'virtualTime' | 'partition' | 'trace' | 'decisions';

export class CapabilityError extends Error {
  readonly capability: Capability;
  constructor(capability: Capability, message?: string) {
    assert.nonEmptyString(
      capability,
      'CapabilityError capability must be non-empty'
    );
    super(message ?? `CapabilityError: runtime lacks '${capability}'`);
    this.name = 'CapabilityError';
    this.capability = capability;
  }
}

export type Endpoint = {
  readonly id: EndpointId;
  readonly send: (to: EndpointId, payload: unknown) => void;
  readonly listen: (deliver: Deliver) => void;
  readonly unlisten: () => void;
};

export type Ports = {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly rng: Rng;
  readonly createId: CreateId;
  readonly random: Random;
  readonly network: Endpoint;
};

export type Session<P extends Ports = Ports> = {
  readonly ports: P;
  readonly scheduler: Scheduler;
  readonly network: Network;
  readonly trace?: TraceRecorder;
  readonly caps: ReadonlySet<Capability>;
  readonly decisions: () => DecisionLog;
  readonly resumeSampling?: Decisions['resumeSampling'];
  readonly withSeededNetwork?: Decisions['withSeededNetwork'];
  readonly startRecovery?: Decisions['startRecovery'];
  readonly fork: (name: string) => Session<P>;
  readonly dispose: () => Promise<void>;
  readonly waitForIdle: () => Promise<void>;
  readonly beforeAct?: () => Promise<void>;
  readonly advanceTime: (ms: number) => Promise<void>;
  readonly onDispose: (fn: () => void | Promise<void>) => void;
};

export type Moment = {
  readonly startsAt?: number;
  readonly zone?: TimeZone;
};

export type Runtime<P extends Ports = Ports> = {
  readonly caps: ReadonlySet<Capability>;
  readonly open: (
    seed: number | bigint | string,
    decisions?: DecisionPlan,
    moment?: Moment
  ) => Promise<Session<P>>;
  readonly with: <Q extends Record<string, unknown>>(
    extra: (s: Session<P>) => Q | Promise<Q>
  ) => Runtime<P & Q>;
};

type NetworkMode = 'model' | 'none';

export type VirtualTimeRuntimeOptions = {
  readonly network?: NetworkFaults;
  readonly startTime?: number;
  readonly waitForIdle?: (session: Session) => Promise<void>;
  readonly beforeAct?: (session: Session) => Promise<void>;
  readonly advanceTime?: (session: Session, ms: number) => Promise<void>;
};

export type RealTimeRuntimeOptions = {
  readonly network: NetworkMode;
  readonly settleMs?: number;
  readonly networkFaults?: NetworkFaults;
  readonly waitForIdle?: (session: Session) => Promise<void>;
};
