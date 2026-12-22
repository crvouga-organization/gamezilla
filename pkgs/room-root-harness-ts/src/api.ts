import type { Clock, Timers } from '@pkgs/clock-shared-ts/types';
import type { NetworkFaults } from '@pkgs/harness-root-shared-ts/network-state';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import type { Scheduler as VirtualScheduler } from '@pkgs/harness-root-shared-ts/scheduler';
import type { InMemoryClientStorage } from '@pkgs/room-adapter-memory-shared-ts/client-storage';
import type { InMemoryRoomStorage } from '@pkgs/room-adapter-memory-shared-ts/room-storage';
import type { RoomClient } from '@pkgs/room-root-client-ts/room-client';
import type { RoomServer } from '@pkgs/room-root-server-ts/room-server';
import type { RoomServerConfig } from '@pkgs/room-root-shared-ts/room-server-types';
import type { ClientTransport } from '@pkgs/room-root-shared-ts/transport';
import type {
  RoomActor,
  RoomCommandPayload,
  RoomEvent,
  RoomModule,
  RoomState,
} from '@pkgs/room-root-shared-ts/types';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';
import type { SeededRng } from '@pkgs/uuid-shared-ts/seeded-rng';

import type { RoomCrashEvent } from './edge-faults';
import type { RoomHarnessClient, RoomHarnessNode } from './handles';
import type { RoomInvariantViolation } from './invariants';
import type { RoomDelivery, RoomHarnessNet } from './network';
import type {
  NeverOptions,
  UntilPredicate,
  WaitUntilOptions,
} from './wait-until';

export type RoomHarnessRuntimeDeps = {
  readonly seed: bigint;
  readonly clock: Clock;
  readonly scheduler: VirtualScheduler;
  readonly timers: Timers;
  readonly alarmTimers?: Timers;
  readonly rng: SeededRng;
  readonly createId: CreateId;
};

export type RoomHarnessRuntime<
  S extends RoomState = RoomState,
  C extends RoomCommandPayload = RoomCommandPayload,
  E extends RoomEvent = RoomEvent,
> = {
  readonly seed: bigint;
  readonly topic: string;
  readonly module: RoomModule<S, C, E, string>;
  readonly rng: SeededRng;
  readonly clock: Clock;
  readonly scheduler: VirtualScheduler;
  readonly storage: InMemoryRoomStorage;
  readonly server: RoomServer<S, C, E, string>;
  readonly clients: ReadonlyMap<string, RoomHarnessClient<S, C, E>>;
  readonly addClient: (args: {
    readonly id: string;
    readonly identity?: string;
    readonly clientId?: string;
  }) => Promise<RoomHarnessClient<S, C, E>>;
  readonly net: (clientId: string) => RoomHarnessNet;
  readonly node: (clientId: string) => RoomHarnessNode;
  readonly runFor: (ms: number) => Promise<void>;
  readonly until: (
    pred: UntilPredicate,
    opts?: WaitUntilOptions
  ) => Promise<number>;
  readonly never: (pred: UntilPredicate, opts: NeverOptions) => Promise<void>;
  readonly serverSnapshot: () => Promise<S>;
  readonly serverHash: () => Promise<string>;
  readonly recoverAll: () => Promise<void>;
  readonly drain: () => Promise<void>;
  readonly converged: () => Promise<boolean>;
  readonly undisturbedClientsConverged: () => Promise<boolean>;
  readonly checkInvariants: () => Promise<RoomInvariantViolation | null>;
  readonly armCrashAt: (clientId: string, event: RoomCrashEvent) => void;
  readonly clearEdgeFaults: () => void;
  readonly serverCrash: () => Promise<void>;
  readonly serverKill: () => Promise<void>;
  readonly serverRestart: () => Promise<void>;
  readonly isServerCrashed: () => boolean;
  readonly dispose: () => Promise<void>;
  readonly [Symbol.asyncDispose]: () => Promise<void>;
};

export type HarnessRoomClientPorts = {
  readonly topic: string;
  readonly actor: RoomActor;
  readonly storage: InMemoryClientStorage;
  readonly transport: ClientTransport;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly createId: CreateId;
};

export type RoomHarnessPeople<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
> = {
  readonly openClientStorage?: (actor: RoomActor) => InMemoryClientStorage;
  readonly openClient?: (
    ports: HarnessRoomClientPorts
  ) => Promise<RoomClient<S, C, E, string>>;
  readonly grantsFor?: (actor: RoomActor) => readonly string[];
};

export type RoomHarnessServerPorts<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
> = {
  readonly serverModule?: RoomModule<S, C, E, string>;
  readonly authorize?: NonNullable<
    RoomServerConfig<S, C, E, string>['authorize']
  >;
  readonly alarmTimers?: Timers;
};

export type OpenRoomHarnessArgs<
  S extends RoomState = RoomState,
  C extends RoomCommandPayload = RoomCommandPayload,
  E extends RoomEvent = RoomEvent,
> = RoomHarnessPeople<S, C, E> &
  RoomHarnessServerPorts<S, C, E> & {
    readonly session: Session;
    readonly module: RoomModule<S, C, E, string>;
    readonly topic?: string;
    readonly mildFaults?: boolean;
    readonly delivery?: RoomDelivery;
    readonly storage?: InMemoryRoomStorage;
    readonly carryOnAfterMs?: number;
    readonly healthyNetwork?: NetworkFaults;
  };
