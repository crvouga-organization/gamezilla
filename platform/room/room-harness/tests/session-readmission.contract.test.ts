import { expect, test } from 'bun:test';
import { roomVirtual } from '@platform/room-harness/boot';
import { NEARBY } from '@platform/room-harness/connection-faults';
import { createRoomHarnessRuntime } from '@platform/room-harness/create-room-harness';
import {
  AddOne,
  gameRoomModule,
  readTally,
} from '@platform/room-harness/game-room';
import { rejectedFrame } from '@platform/room-shared/room-server-types';
import { ROOM_ERROR_TYPE, sessionExpired } from '@platform/room-shared/types';
import {
  change,
  commandId,
  openClient,
  sentCommands,
  welcome,
} from './client-rig';
import {
  addOneCommand,
  connectPerson,
  framesOfKind,
  startServer,
} from './server-rig';

test('a command refused for a lapsed session leaves no verdict and is accepted once its device is admitted again', async () => {
  const rig = await startServer();
  const lapsed = connectPerson(rig, 'alice', ['session-until:0']);
  await rig.server.peer('alice', 'alice').receive(addOneCommand('c1'));
  expect(framesOfKind(lapsed.frames, 'rejected')).toEqual([
    rejectedFrame('c1', sessionExpired()),
  ]);
  expect(rig.storage.dedup.size).toBe(0);
  rig.server.detach('alice');
  const admitted = connectPerson(rig, 'alice', [
    `session-until:${Number.MAX_SAFE_INTEGER}`,
  ]);
  await rig.server.peer('alice', 'alice').receive(addOneCommand('c1'));
  expect(framesOfKind(admitted.frames, 'committed')).toHaveLength(1);
  expect(readTally(rig.server.getCommittedState())).toBe(1);
});

test('a command refused for what it is keeps its verdict, lapsed session or not', async () => {
  const rig = await startServer({
    authorize: async (identity) =>
      identity === 'alice'
        ? { ok: false, reason: 'watching only' }
        : { ok: true },
  });
  connectPerson(rig, 'bob');
  await rig.server.peer('bob', 'bob').receive(addOneCommand('c0'));
  const lapsed = connectPerson(rig, 'alice', ['session-until:0']);
  await rig.server.peer('alice', 'alice').receive(addOneCommand('c1'));
  expect(framesOfKind(lapsed.frames, 'rejected')).toEqual([
    rejectedFrame('c1', {
      type: ROOM_ERROR_TYPE.unauthorized,
      reason: 'watching only',
    }),
  ]);
  expect(rig.storage.dedup.get('c1')?.kind).toBe('rejected');
});

test('a device refused for a lapsed session opens its connection afresh and sends the command once more', async () => {
  const rig = await openClient();
  rig.transport.connect();
  rig.transport.deliver(welcome([]));
  change(rig, 1);
  const id = commandId(rig, 1);
  rig.transport.deliver(rejectedFrame(id, sessionExpired()));
  expect(rig.transport.reconnects).toBe(1);
  expect(rig.room.diagnostics.pendingIds()).toEqual([id]);
  expect(rig.errors).toEqual([]);
  expect(readTally(rig.room.state.read())).toBe(1);
  rig.transport.deliver(welcome([]));
  expect(sentCommands(rig).map((sent) => sent.id)).toEqual([id, id]);
});

test('a connection opened afresh that is called expired again at once keeps its refusal', async () => {
  const rig = await openClient();
  rig.transport.connect();
  rig.transport.deliver(welcome([]));
  change(rig, 1);
  const id = commandId(rig, 1);
  rig.transport.deliver(rejectedFrame(id, sessionExpired()));
  rig.transport.deliver(welcome([]));
  rig.transport.deliver(rejectedFrame(id, sessionExpired()));
  expect(rig.transport.reconnects).toBe(1);
  expect(rig.room.diagnostics.pendingIds()).toEqual([]);
  expect(rig.errors).toEqual([sessionExpired()]);
});

test('a socket evicted on publish closes its loopback link and recovers with a fresh grant', async () => {
  const session = await roomVirtual().open(1n);
  try {
    let aliceGrants = [
      `session-until:${String(session.ports.clock.now() + 1_000)}`,
    ];
    const kit = await createRoomHarnessRuntime({
      session,
      module: gameRoomModule,
      mildFaults: false,
      delivery: 'socket',
      healthyNetwork: NEARBY,
      grantsFor: ({ id }) => (id === 'alice' ? aliceGrants : []),
    });
    const alice = await kit.addClient({ id: 'alice' });
    const bob = await kit.addClient({ id: 'bob' });
    aliceGrants = [`session-until:${String(Number.MAX_SAFE_INTEGER)}`];
    await kit.runFor(1_500);
    bob.dispatch(AddOne({}));
    await kit.drain();
    expect(alice.isConnected()).toBe(false);
    await kit.runFor(4_500);
    await kit.drain();
    expect(alice.isSynced()).toBe(true);
    expect(readTally(alice.snapshot())).toBe(1);
  } finally {
    await session.dispose();
  }
});
