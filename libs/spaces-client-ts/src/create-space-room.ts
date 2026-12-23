import {
  initialSpaceDeviceToken,
  SpaceDeviceControlAttr,
} from '@libs/spaces-device-shared-ts/space-device-state';
import { spaceDeviceClientId } from '@libs/spaces-device-shared-ts/space-presence-client-id';
import {
  SpaceDeviceCommand,
  UseSpaceDevice,
} from '@libs/spaces-shared-ts/space-device-control';
import { SpaceMembersRoomAttr } from '@libs/spaces-shared-ts/space-members-messages';
import type { Clock, Timers } from '@pkgs/clock-shared-ts/types';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import {
  RoomClient,
  type RoomStatus,
} from '@pkgs/room-root-client-ts/room-client';
import type { KeyValueClientRoomStorage } from '@pkgs/room-root-client-ts/storage';
import {
  CancelScheduleEffect,
  ScheduleEffect,
} from '@pkgs/room-root-shared-ts/builtin';
import type { ClientTransport } from '@pkgs/room-root-shared-ts/transport';
import type {
  RoomCommand,
  RoomCommandPayload,
  RoomError,
  RoomEvent,
  RoomState,
} from '@pkgs/room-root-shared-ts/types';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';
import { untrack } from 'solid-js';
import {
  prepareSpaceDeviceCommand,
  spaceDeviceCanControl,
} from './space-device-command';
import { startSpaceHostSchedules } from './space-host-schedules';
import type { SpaceRoomModule } from './space-module-context';
import { createSpaceRoomStorage } from './space-room-storage';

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
  try {
    return await createSpaceRoomStorage(params.kv, params.spaceId, clientId);
  } catch (cause) {
    params.onStorageUnavailable?.(cause);
    return createSpaceRoomStorage(
      new KvImplInMemory(),
      params.spaceId,
      clientId
    );
  }
}

function withHostSeat(state: RoomState, myId: string, clock: Clock): RoomState {
  const seats = SpaceMembersRoomAttr.seats.from(state);
  const joinedAt = new Date(clock.now()).toISOString();
  return {
    ...state,
    ...SpaceMembersRoomAttr.seats({ ...seats, [myId]: { joinedAt } }),
  };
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
    const topic = `space:${spaceId}`;
    const clientStorage = await openStorageOrFallBackToMemory(
      params,
      clientId?.()
    );

    let stopSchedules = (): void => {};
    const prepare = (
      state: RoomState,
      payload: RoomCommandPayload,
      status: RoomStatus
    ) =>
      clientId === undefined
        ? payload
        : prepareSpaceDeviceCommand(state, payload, {
            memberId: myId,
            clientId: clientId(),
            status,
          });
    const room = await RoomClient.open({
      onClose: () => stopSchedules(),
      topic,
      module: this.seatedModule(params, clientId),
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

  private seatedModule(
    params: CreateSpaceRoomParams,
    clientId: (() => string) | undefined
  ): SpaceRoomModule {
    const { module, hostsSpace, myId } = params;
    return {
      ...module,
      initial: () => initialDeviceState(module.initial(), myId, clientId?.()),
      decide: (state, command, identity) => {
        const result = module.decide(
          hostsSpace ? withHostSeat(state, myId, this.clock) : state,
          clientId === undefined
            ? command
            : {
                ...command,
                clientId: issuingDeviceId(command, clientId()),
              },
          identity
        );
        return UseSpaceDevice.is(command.payload) && result.ok
          ? { ok: true, events: [] }
          : result;
      },
    };
  }
}

function issuingDeviceId(command: RoomCommand, presenceId: string): string {
  const deviceId = spaceDeviceClientId(presenceId);
  return SpaceDeviceCommand.is(command.payload) &&
    command.payload.payload.clientId === deviceId
    ? deviceId
    : presenceId;
}

function initialDeviceState(
  state: RoomState,
  memberId: string,
  clientId: string | undefined
): RoomState {
  if (clientId === undefined) return state;
  const viewingId = clientId.replace(/^away:/, '');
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
