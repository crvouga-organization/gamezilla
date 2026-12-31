import { expect, test } from 'bun:test';
import { gameRoomModule } from '@platform/room-harness/game-room';
import type { RoomCommand } from '@platform/room-shared/types';
import { addOneCommand, connectPerson, startServer } from './server-rig';

// regression: room-command-client-time
test('the module and authorization receive server time despite an earlier client timestamp', async () => {
  const times: number[] = [];
  const rig = await startServer({
    authorize: (_identity, _topic, command) => {
      times.push(command.ts);
      return Promise.resolve({ ok: true });
    },
  });
  connectPerson(rig, 'alice');
  await rig.server.peer('alice', 'alice').receive({
    ...addOneCommand('earlier-clock'),
    ts: 7,
  });
  expect(times).toEqual([1000]);
  expect(rig.storage.entries[0]?.ts).toBe(1000);
});

test('a change that waited on its device keeps the time it was made, by the clock of the room', async () => {
  const judged: Pick<RoomCommand, 'id' | 'madeAt' | 'ts'>[] = [];
  const rig = await startServer({
    module: {
      ...gameRoomModule,
      decide: (state, command, identity) => {
        const { id, madeAt, ts } = command;
        judged.push({ id, ts, ...(madeAt === undefined ? {} : { madeAt }) });
        return gameRoomModule.decide(state, command, identity);
      },
    },
  });
  connectPerson(rig, 'alice');
  const peer = rig.server.peer('alice', 'alice');
  await peer.receive({ ...addOneCommand('waited'), ts: 7, waitedMs: 400 });
  await peer.receive({
    ...addOneCommand('older-than-the-room'),
    waitedMs: 5000,
  });
  await peer.receive(addOneCommand('fresh'));
  expect(judged).toEqual([
    { id: 'waited', ts: 1000, madeAt: 600 },
    { id: 'older-than-the-room', ts: 1000, madeAt: 0 },
    { id: 'fresh', ts: 1000 },
  ]);
  expect(rig.storage.entries.map((entry) => entry.ts)).toEqual([
    1000, 1000, 1000,
  ]);
});
