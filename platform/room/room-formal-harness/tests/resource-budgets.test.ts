import { describe, expect, test } from 'bun:test';
import type { Message } from '@platform/message-shared/message';
import { CountingStorage } from '@platform/room-formal-harness/counting-storage';
import { fieldOf } from '@platform/room-formal-harness/json-guard';
import { AddOne, gameRoomModule } from '@platform/room-harness/game-room';
import { SealNote } from '@platform/room-harness/game-room-notes';
import { RoomServer } from '@platform/room-server/room-server';
import { MAX_WELCOME_ENTRIES_PER_FRAME } from '@platform/room-shared/bounds';
import type { RoomState } from '@platform/room-shared/types';
import { ROOM_WIRE_KIND, WIRE_VERSION } from '@platform/room-shared/wire';

const READERS = 12;

function kindOf(frame: unknown): unknown {
  return fieldOf(frame, 'kind');
}

function committedFrameOf(frames: unknown[]): unknown {
  return frames.find((frame) => kindOf(frame) === ROOM_WIRE_KIND.committed);
}

async function room(audienceCalls?: { count: number }) {
  const storage = new CountingStorage();
  const module = {
    ...gameRoomModule,
    audience: (event: Message) => {
      if (audienceCalls !== undefined) audienceCalls.count += 1;
      return gameRoomModule.audience?.(event) ?? null;
    },
  };
  const server = new RoomServer<RoomState, Message, Message, string>({
    topic: 'room:budget',
    module,
    storage,
    clock: { now: () => 1_000 },
  });
  await server.ready;
  const received = new Map<string, unknown[]>();
  for (let index = 0; index < READERS; index += 1) {
    const person = `p${String(index)}`;
    received.set(person, []);
    server.attach({
      id: person,
      send: (frame) => received.get(person)?.push(frame),
      actor: { id: person, clientId: person },
    });
  }
  return { server, storage, received };
}

function command(id: string, payload: unknown) {
  return { v: WIRE_VERSION, kind: ROOM_WIRE_KIND.command, id, ts: 1, payload };
}

describe('hot-path budgets: operation counts that must not grow', () => {
  test('an accepted command costs one verdict read and one commit, and no log read', async () => {
    const { server, storage } = await room();
    storage.reset();
    const commands = 50;
    for (let index = 0; index < commands; index += 1)
      await server
        .peer('p0', 'p0')
        .receive(command(`c${String(index)}`, AddOne({})));
    expect(storage.callsTo('getDedupOutcome')).toBe(commands);
    expect(storage.callsTo('commitCommand')).toBe(commands);
    expect(storage.callsTo('putDedupOutcome')).toBe(0);
    expect(storage.callsTo('getLastSeq')).toBe(0);
    expect(storage.callsTo('loadEventsAfter')).toBe(0);
  });

  test('commands sent together cost one verdict read each and one commit for all, and one message to every reader', async () => {
    const { server, storage, received } = await room();
    storage.reset();
    for (const frames of received.values()) frames.length = 0;
    const commands = Array.from({ length: 50 }, (_, index) => ({
      id: `c${String(index)}`,
      ts: 1,
      payload: AddOne({}),
    }));
    await server
      .peer('p0', 'p0')
      .receive({ v: WIRE_VERSION, kind: ROOM_WIRE_KIND.commands, commands });
    expect(storage.callsTo('getDedupOutcome')).toBe(commands.length);
    expect(storage.callsTo('commitCommands')).toBe(1);
    expect(storage.callsTo('commitCommand')).toBe(0);
    expect(storage.callsTo('loadEventsAfter')).toBe(0);
    for (const frames of received.values()) expect(frames).toHaveLength(1);
  });

  test('a refused command costs one verdict read and one verdict write, never a commit', async () => {
    const { server, storage } = await room();
    await server.peer('p0', 'p0').receive(command('good', AddOne({})));
    storage.reset();
    await server.peer('p0', 'p0').receive(command('bad', { not: 'a message' }));
    expect(storage.callsTo('getDedupOutcome')).toBe(1);
    expect(storage.callsTo('putDedupOutcome')).toBe(1);
    expect(storage.callsTo('commitCommand')).toBe(0);
  });

  test('a command refused by a room that holds nothing costs no write at all', async () => {
    const { server, storage, received } = await room();
    storage.reset();
    await server.peer('p0', 'p0').receive(command('bad', { not: 'a message' }));
    expect(received.get('p0')?.map(kindOf)).toContain(ROOM_WIRE_KIND.rejected);
    expect(storage.callsTo('putDedupOutcome')).toBe(0);
    expect(storage.callsTo('commitCommand')).toBe(0);
  });

  test('a commit is serialized once and one frame object reaches every reader', async () => {
    const { server, received } = await room();
    await server.peer('p0', 'p0').receive(command('shared', AddOne({})));
    const committed = [...received.values()].map(committedFrameOf);
    expect(new Set(committed).size).toBe(1);
    expect(committed[0]).toBeDefined();
  });
});

describe('hot-path budgets: reads and fan-out that must not grow', () => {
  test('a sync request reads at most one page however long the log is', async () => {
    const { server, storage } = await room();
    for (let index = 0; index < MAX_WELCOME_ENTRIES_PER_FRAME + 5; index += 1)
      await server
        .peer('p0', 'p0')
        .receive(command(`c${String(index)}`, AddOne({})));
    storage.reset();
    for (let repeat = 0; repeat < 10; repeat += 1)
      await server.peer('p1', 'p1').receive({
        v: WIRE_VERSION,
        kind: ROOM_WIRE_KIND.sync,
        fromSeq: 0,
      });
    expect(storage.loadLimits).toEqual(
      Array.from({ length: 10 }, () => MAX_WELCOME_ENTRIES_PER_FRAME)
    );
    expect(storage.callsTo('getLastSeq')).toBe(0);
  });

  test('the audience is computed once per event across all readers', async () => {
    const calls = { count: 0 };
    const { server } = await room(calls);
    await server.peer('p0', 'p0').receive(command('warm', AddOne({})));
    calls.count = 0;
    await server
      .peer('p0', 'p0')
      .receive(command('secret', SealNote({ to: 'p3', text: 'for p3 only' })));
    expect(calls.count).toBe(1);
  });
});
