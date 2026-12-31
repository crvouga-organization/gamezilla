import { expect } from 'bun:test';
import type { Message } from '@platform/message-shared/message';
import { ROOM_PRESENCE_IDENTITY } from '@platform/room-shared/builtin';
import type { LiveRoomPorts } from '@platform/room-shared/runtime';
import {
  assertRoomModuleName,
  type RoomActor,
  type RoomCommand,
} from '@platform/room-shared/types';
import { SpaceDeviceControlAttr } from '../src/space-device-control';
import { createSpaceModule } from '../src/space-module';

export function room() {
  const module = createSpaceModule(assertRoomModuleName('space'), [], {
    now: () => 100,
    random: () => 0.5,
    authority: true,
  });
  let state = module.initial();
  let seq = 0;
  function post(payload: Message, identity = 'alice', clientId?: string) {
    const command: RoomCommand = {
      id: `cmd-${++seq}`,
      ts: 100,
      payload,
      ...(clientId === undefined ? {} : { clientId }),
    };
    const result = module.decide(state, command, identity);
    if (result.ok)
      for (const event of result.events) state = module.reduce(state, event);
    return result;
  }
  function presence(roster: readonly RoomActor[]) {
    const payload = module.connections.presenceCommand?.(
      state,
      [...new Set(roster.map((x) => x.id))],
      roster
    );
    if (payload) expect(post(payload, ROOM_PRESENCE_IDENTITY).ok).toBe(true);
  }
  return {
    post,
    presence,
    module,
    get state() {
      return state;
    },
    control: (id = 'alice') => SpaceDeviceControlAttr.controls.from(state)[id],
  };
}
export function runtimePorts(): LiveRoomPorts {
  return {
    clock: { now: () => 0 },
    timers: {
      setTimeout: () => 0,
      clearTimeout: () => {},
      setInterval: () => 0,
      clearInterval: () => {},
    },
    saveLiveState: async () => false,
    broadcast: () => {},
    commitCommand: async () => {},
    enqueue: (work) => work(),
    onError: (error) => {
      throw error;
    },
  };
}
