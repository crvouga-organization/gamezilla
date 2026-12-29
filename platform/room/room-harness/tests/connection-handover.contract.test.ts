import { expect, spyOn, test } from 'bun:test';
import type { Message } from '@platform/message-shared/message';
import { LoopbackRoomTransport } from '@platform/room-adapter-memory-shared/loopback-transport';
import { RoomClient } from '@platform/room-client/room-client';
import { gameRoomModule, readTally } from '@platform/room-harness/game-room';
import type { RoomState } from '@platform/room-shared/types';
import { ROOM_WIRE_KIND } from '@platform/room-shared/wire';
import { CountingClientStorage } from './memory-storage';
import { testPorts } from './ports';
import {
  addOneCommand,
  connectPerson,
  framesOfKind,
  type ServerRig,
  startServer,
} from './server-rig';

const HOST = 'alice';
const WATCHING = 'tab';
const ELSEWHERE = 'away:tab';

class SlowTransport extends LoopbackRoomTransport {
  private asked = false;

  override connect(): Promise<void> {
    this.asked = true;
    return Promise.resolve();
  }

  async answer(): Promise<void> {
    expect(this.asked).toBe(true);
    await super.connect();
    await this.flush();
  }
}

function hostConnection(rig: ServerRig, clientId: string): SlowTransport {
  return new SlowTransport({
    server: rig.server,
    connectionId: `${HOST}:${clientId}`,
    identity: HOST,
    clientId,
    grants: ['lead'],
  });
}

function hostedModule() {
  return {
    ...gameRoomModule,
    connections: {
      ...gameRoomModule.connections,
      view: (grants: readonly string[]) =>
        grants.includes('lead')
          ? ({ mode: 'authority' } as const)
          : ({ mode: 'dependent', reason: 'the host is offline' } as const),
    },
  };
}

async function hostedRoom() {
  const module = hostedModule();
  const rig = await startServer({ module });
  const ports = testPorts();
  const first = hostConnection(rig, WATCHING);
  const room = await RoomClient.open<RoomState, Message, Message, string>({
    topic: 'room:1',
    module,
    storage: new CountingClientStorage(),
    transport: first,
    identity: HOST,
    clock: ports.clock,
    timers: ports.timers,
    createId: ports.createId,
  });
  await first.answer();
  const guest = connectPerson(rig, 'bob');
  return { rig, room, first, guest };
}

function hostDevices(rig: ServerRig): string[] {
  return rig.server
    .getRoster()
    .filter((actor) => actor.id === HOST)
    .map((actor) => actor.clientId);
}

function rostersWithoutHost(frames: readonly unknown[]): unknown[] {
  return framesOfKind(frames, ROOM_WIRE_KIND.roster).filter(
    (frame) => !JSON.stringify(frame).includes(`"${HOST}"`)
  );
}

// regression: host-gone-while-changing-page
test('a host who opens another page never leaves the people they play with', async () => {
  const { rig, room, guest } = await hostedRoom();
  try {
    const next = hostConnection(rig, ELSEWHERE);
    room.replaceTransport(next);
    expect(hostDevices(rig)).toEqual([WATCHING]);
    await rig.server.peer('bob', 'bob').receive(addOneCommand('meanwhile'));
    expect(readTally(rig.server.getCommittedState())).toBe(1);

    await next.answer();
    expect(hostDevices(rig)).toEqual([ELSEWHERE]);
    expect(framesOfKind(guest.frames, ROOM_WIRE_KIND.rejected)).toEqual([]);
    expect(rostersWithoutHost(guest.frames)).toEqual([]);
    expect(room.status.read().isSynced).toBe(true);
  } finally {
    room.close();
  }
});

// regression: host-gone-while-changing-page
test('a host who is back before the other page has connected stays in the room throughout', async () => {
  const { rig, room, guest } = await hostedRoom();
  try {
    const elsewhere = hostConnection(rig, ELSEWHERE);
    room.replaceTransport(elsewhere);
    const back = hostConnection(rig, `${WATCHING}-2`);
    room.replaceTransport(back);
    expect(hostDevices(rig)).toEqual([WATCHING]);

    await back.answer();
    expect(hostDevices(rig)).toEqual([`${WATCHING}-2`]);
    expect(rostersWithoutHost(guest.frames)).toEqual([]);
  } finally {
    room.close();
  }
});

// regression: host-gone-while-changing-page
test('a connection lost while its successor is still connecting does not come back', async () => {
  const { rig, room, first } = await hostedRoom();
  try {
    const ended = spyOn(first, 'destroy');
    const next = hostConnection(rig, ELSEWHERE);
    room.replaceTransport(next);
    expect(ended).not.toHaveBeenCalled();
    first.closeFromServer();
    expect(ended).toHaveBeenCalledTimes(1);
    expect(hostDevices(rig)).toEqual([]);

    await next.answer();
    expect(hostDevices(rig)).toEqual([ELSEWHERE]);
  } finally {
    room.close();
  }
});

// regression: host-gone-while-changing-page
test('closing the room while the other page is still connecting leaves nobody behind', async () => {
  const { rig, room } = await hostedRoom();
  room.replaceTransport(hostConnection(rig, ELSEWHERE));
  room.close();
  expect(hostDevices(rig)).toEqual([]);
});
