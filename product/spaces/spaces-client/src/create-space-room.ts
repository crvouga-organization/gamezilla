import type { Clock, Timers } from '@platform/clock-shared/types';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { Kv } from '@platform/kv-shared/interface';
import type { RoomSeat } from '@platform/room-client/room-actor';
import { RoomClient, type RoomStatus } from '@platform/room-client/room-client';
import type { KeyValueClientRoomStorage } from '@platform/room-client/storage';
import {
  CancelScheduleEffect,
  ScheduleEffect,
} from '@platform/room-shared/builtin';
import type { ClientTransport } from '@platform/room-shared/transport';
import type {
  RoomCommandPayload,
  RoomError,
  RoomEvent,
  RoomState,
} from '@platform/room-shared/types';
import type { CreateId } from '@platform/uuid-shared/create-id';
import {
  initialSpaceDeviceToken,
  SpaceDeviceControlAttr,
} from '@product/spaces-device-shared/space-device-state';
import { spaceDeviceClientId } from '@product/spaces-device-shared/space-presence-client-id';
import {
  seatedSpaceModule,
  withHostSeat,
} from '@product/spaces-shared/space-device-runtime';
import { untrack } from 'solid-js';
import {
  prepareSpaceDeviceCommand,
  spaceDeviceCanControl,
} from './space-device-command';
import { startSpaceHostSchedules } from './space-host-schedules';
import type { SpaceRoomModule } from './space-module-context';
import {
  createSpaceRoomStorage,
  freeSpaceForSpaceRoom,
} from './space-room-storage';

export type CreateSpaceRoomParams = {
  spaceId: string;
  module: SpaceRoomModule;
  kv: Kv;
  myId: string;
  hostsSpace: boolean;
  transport: ClientTransport;
  clientId?: () => string;
  onError?: (error: RoomError | Error) => void;
  onStorageUnavailable?: (cause: unknown) => void;
};

async function openStorageOrFallBackToMemory(
  params: CreateSpaceRoomParams,
  clientId: string | undefined
): Promise<KeyValueClientRoomStorage> {
  const { kv, spaceId } = params;
  const open = () => createSpaceRoomStorage(kv, spaceId, clientId);
  try {
    return await open().catch(async () => {
      await freeSpaceForSpaceRoom(kv, spaceId);
      return open();
    });
  } catch (cause) {
    params.onStorageUnavailable?.(cause);
    return createSpaceRoomStorage(new KvImplInMemory(), spaceId, clientId);
  }
}

export class SpaceRoomFactory {
  constructor(
    private readonly clock: Clock,
    private readonly timers: Timers,
    private readonly createId: CreateId
  ) {}

  async create(
    params: CreateSpaceRoomParams
  ): Promise<RoomClient<RoomState, RoomCommandPayload, RoomEvent, string>> {
    const { spaceId, hostsSpace, module, myId } = params;
    const readPresenceId = params.clientId;
    const clientId = readPresenceId && (() => untrack(readPresenceId));
    const seat = () => ({ host: hostsSpace, clientId: clientId?.() ?? null });
    const topic = `space:${spaceId}`;
    const clientStorage = await openStorageOrFallBackToMemory(
      params,
      clientId?.()
    );

    let stopSchedules = (): void => {};
    const prepare = deviceCommand(myId, clientId);
    const room = await RoomClient.open({
      onClose: () => stopSchedules(),
      topic,
      module: {
        ...seatedSpaceModule(module, seat, () => this.clock.now()),
        initial: () => {
          const empty = initialDeviceState(
            module.initial(),
            myId,
            clientId?.()
          );
          return hostsSpace
            ? withHostSeat(empty, myId, () => this.clock.now())
            : empty;
        },
      },
      ...spaceRoomActor(module.gameRegistry, seat),
      storage: clientStorage,
      transport: params.transport,
      identity: myId,
      clock: this.clock,
      timers: this.timers,
      createId: this.createId,
      ...(params.onError === undefined ? {} : { onError: params.onError }),
      prepareCommand: prepare,
      prepareSignal: prepare,
      effectHandlers: [
        {
          apply: (effect) =>
            ScheduleEffect.is(effect) || CancelScheduleEffect.is(effect),
        },
      ],
    });

    if (hostsSpace)
      stopSchedules = startSpaceHostSchedules(room, module, {
        clock: this.clock,
        timers: this.timers,
        createId: this.createId,
        topic,
        canControl: () =>
          clientId === undefined ||
          spaceDeviceCanControl(room.state.read(), myId, clientId()),
      });
    return room;
  }
}

function deviceCommand(memberId: string, clientId: (() => string) | undefined) {
  return (state: RoomState, payload: RoomCommandPayload, status: RoomStatus) =>
    clientId === undefined
      ? payload
      : prepareSpaceDeviceCommand(state, payload, {
          memberId,
          clientId: clientId(),
          status,
        });
}

function initialDeviceState(
  state: RoomState,
  memberId: string,
  clientId: string | undefined
): RoomState {
  if (clientId === undefined || clientId.length === 0) return state;
  const viewingId = spaceDeviceClientId(clientId);
  if (viewingId.length === 0) return state;
  return {
    ...state,
    ...SpaceDeviceControlAttr.controls({
      [memberId]: {
        clientId: viewingId,
        token: initialSpaceDeviceToken(viewingId),
      },
    }),
    ...SpaceDeviceControlAttr.roster([{ id: memberId, clientId: viewingId }]),
  };
}

function spaceRoomActor(registry: string | undefined, seat: () => RoomSeat) {
  return registry === undefined
    ? {}
    : { stateActor: { name: 'space-room', registry, seat } };
}
