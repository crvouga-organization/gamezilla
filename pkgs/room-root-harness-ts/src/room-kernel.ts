import type { Clock, Timers } from '@pkgs/clock-shared-ts/types';
import type { Scheduler as VirtualScheduler } from '@pkgs/harness-root-shared-ts/scheduler';
import type { InMemoryClientStorage } from '@pkgs/room-adapter-memory-shared-ts/client-storage';
import type { InMemoryRoomStorage } from '@pkgs/room-adapter-memory-shared-ts/room-storage';
import type { RoomServer } from '@pkgs/room-root-server-ts/room-server';
import type {
  RoomActor,
  RoomCommandPayload,
  RoomEvent,
  RoomModule,
  RoomState,
} from '@pkgs/room-root-shared-ts/types';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';
import type { SeededRng } from '@pkgs/uuid-shared-ts/seeded-rng';
import type { RoomHarnessPeople } from './api';
import type { RoomEdgeFaultController } from './edge-faults';
import type { RoomHarnessClient } from './handles';
import type { HarnessRoomNetwork, RoomDelivery } from './network';
import type { SerialQueue } from './serial-queue';
import type { RoomHarnessClientSlot } from './wait-for-idle';

export type RoomKernel<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
> = {
  readonly seed: bigint;
  readonly topic: string;
  readonly module: RoomModule<S, C, E, string>;
  readonly clock: Clock;
  readonly scheduler: VirtualScheduler;
  readonly timers: Timers;
  readonly createId: CreateId;
  readonly rng: SeededRng;
  readonly storage: InMemoryRoomStorage;
  readonly openClientStorage: (actor: RoomActor) => InMemoryClientStorage;
  readonly openClient: RoomHarnessPeople<S, C, E>['openClient'];
  readonly grantsFor: (actor: RoomActor) => readonly string[];
  server: RoomServer<S, C, E, string>;
  readonly network: HarnessRoomNetwork;
  readonly delivery: RoomDelivery;
  readonly serverQueue: SerialQueue;
  readonly slots: Map<string, RoomHarnessClientSlot<S, C, E>>;
  readonly handles: Map<string, RoomHarnessClient<S, C, E>>;
  readonly boundary: RoomEdgeFaultController;
  readonly carryOnAfterMs: number | undefined;
  serverCrashed: boolean;
  scheduleDispose: () => void;
  bindScheduleInject: (server: RoomServer<S, C, E, string>) => void;
  onBoundaryCrash?: (clientKey: string) => void;
};
