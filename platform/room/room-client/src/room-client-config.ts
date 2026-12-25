import type { Clock, Timers } from '@platform/clock-shared/types';
import type { ClientRoomStorage } from '@platform/room-shared/core-storage';
import type { RoomEffectHandler } from '@platform/room-shared/handler';
import type { ClientTransport } from '@platform/room-shared/transport';
import type {
  RoomCommandPayload,
  RoomError,
  RoomEvent,
  RoomModule,
  RoomState,
} from '@platform/room-shared/types';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type { RoomStatus } from './room-readable';

export type RoomStateActor =
  | string
  | { readonly committed: string; readonly registry: string };

export type RoomClientConfig<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Identity,
> = {
  topic: string;
  stateActor?: RoomStateActor;
  module: RoomModule<S, C, E, Identity>;
  storage: ClientRoomStorage;
  transport: ClientTransport;
  identity: Identity;
  onClose?: () => void;
  onError?: (err: RoomError | Error) => void;
  clock: Clock;
  timers: Timers;
  createId: CreateId;
  effectHandlers?: readonly RoomEffectHandler[];
  prepareCommand?: (state: S, payload: C, status: RoomStatus) => C | null;
  prepareSignal?: (
    state: S,
    payload: RoomCommandPayload,
    status: RoomStatus
  ) => RoomCommandPayload | null;
};
