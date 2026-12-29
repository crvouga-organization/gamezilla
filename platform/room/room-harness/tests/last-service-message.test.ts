import { expect, test } from 'bun:test';
import {
  AddOne,
  gameRoomModule,
  readTally,
} from '@platform/room-harness/game-room';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import { CountingRoomStorage } from './counting-room-storage';
import {
  addOneCommand,
  connectPerson,
  type ServerRig,
  startServer,
} from './server-rig';

class ForgettingRoomStorage extends CountingRoomStorage {
  async forget(): Promise<void> {
    this.entries.length = 0;
    this.dedup.clear();
  }
}

const say = (rig: ServerRig, id: string, isLast: boolean) =>
  rig.server.injectServiceCommand({
    id,
    payload: AddOne({}),
    identity: ROOM_SERVICE_IDENTITY,
    isLast,
  });

test('a room whose storage cannot forget keeps its last message like any other', async () => {
  const rig = await startServer();
  await say(rig, 'first', false);
  expect((await say(rig, 'last', true)).ok).toBe(true);
  expect(rig.storage.entries).toHaveLength(2);
  expect(readTally(rig.server.getCommittedState())).toBe(2);
});

test('the answer to the last message shows the room as it was told, not as it is left', async () => {
  const rig = await startServer({ storage: new ForgettingRoomStorage() });
  await say(rig, 'first', false);
  const receipt = await say(rig, 'last', true);
  if (!receipt.ok) throw new Error('the last message was refused');
  expect(readTally(receipt.state)).toBe(2);
  expect(rig.storage.entries).toEqual([]);
  expect(readTally(rig.server.getCommittedState())).toBe(0);
});

test('a message that may not begin a room changes nothing in an empty one, and counts in any other', async () => {
  const rig = await startServer();
  const add = (id: string, mayBegin: boolean) =>
    rig.server.injectServiceCommand({
      id,
      payload: AddOne({}),
      identity: ROOM_SERVICE_IDENTITY,
      mayBegin,
    });
  const early = await add('early', false);
  if (!early.ok) throw new Error('the early message was refused');
  expect(readTally(early.state)).toBe(0);
  expect([rig.storage.entries.length, rig.storage.dedup.size]).toEqual([0, 0]);
  await add('first', true);
  await add('early', false);
  expect(readTally(rig.server.getCommittedState())).toBe(2);
});

function peopleKnownOnceSomethingHappened() {
  const seen: (readonly string[])[] = [];
  const module = {
    ...gameRoomModule,
    connections: {
      ...gameRoomModule.connections,
      knowsItsPeople: (state: Parameters<typeof readTally>[0]) =>
        readTally(state) > 0,
      presenceCommand: (_state: unknown, present: readonly string[]) => {
        seen.push(present);
        return null;
      },
    },
  };
  return { module, seen };
}

test('who is here is noted as soon as the room knows its people, and once', async () => {
  const { module, seen } = peopleKnownOnceSomethingHappened();
  const rig = await startServer({ module });
  connectPerson(rig, 'alice');
  connectPerson(rig, 'bob');
  rig.server.detach('bob');
  await rig.server.readCommittedState();
  expect(seen).toEqual([]);
  await rig.server.peer('alice', 'alice').receive(addOneCommand('one'));
  await rig.server.peer('alice', 'alice').receive(addOneCommand('two'));
  await rig.server.readCommittedState();
  expect(seen).toEqual([['alice']]);
});

test('a room that started over notes who is here once it knows its people again', async () => {
  const { module, seen } = peopleKnownOnceSomethingHappened();
  const rig = await startServer({
    module,
    storage: new ForgettingRoomStorage(),
  });
  connectPerson(rig, 'alice');
  await say(rig, 'first', false);
  await say(rig, 'last', true);
  await rig.server.readCommittedState();
  expect(seen).toEqual([['alice']]);
  await say(rig, 'a-new-game', false);
  await rig.server.readCommittedState();
  expect(seen).toEqual([['alice'], ['alice']]);
});
