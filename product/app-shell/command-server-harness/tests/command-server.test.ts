import { expect, test } from 'bun:test';
import type { Message } from '@platform/message-shared/message';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import {
  defineOutboxConsumer,
  defineOutboxPassOn,
} from '@platform/outbox-shared/define-consumer';
import { Outbox } from '@platform/outbox-shared/outbox';
import { outboxSchema } from '@platform/outbox-shared/tables';
import { defineRoom } from '@platform/room-shared/module';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { RoomState } from '@platform/room-shared/types';
import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import type {
  CommandServerParts,
  Consumer,
  Reply,
} from '../src/command-server';
import { consumersFrom } from '../src/command-server';
import { serverDatabases } from '../src/server-database';
import type { RoomFailure } from '../src/server-rooms';
import type { Saver } from '../src/server-saves';
import type { ServerWithRooms } from '../src/server-with-rooms';
import { comeToRest, openServerWithRooms } from '../src/server-with-rooms';

type Tower = ServerWithRooms<CommandServerParts>;

const BELL = 'big-bell';
const CRACKED_BELL = 'cracked-bell';
const SQUARE = 'square';
const MINUTE_MS = 60_000;

const bellMessage = createMessageNamespace('bells', 'command-server');

function namesABell(value: unknown): value is { readonly bell: string } {
  return isPlainRecord(value) && typeof value['bell'] === 'string';
}

const BellRung = bellMessage('bell-rung', namesABell);
const BellHeard = bellMessage('bell-heard', namesABell);

type Bell = { readonly bell: string };

const bellArgs: Parameters<typeof defineMutation<Bell>>[0]['args'] = {
  '~standard': {
    version: 1,
    vendor: 'bells',
    validate: (value) =>
      BellRung.validatePayload(value)
        ? { value }
        : { issues: [{ message: 'which bell?' }] },
  },
};

const ringBell = defineMutation<Bell>({
  name: 'ringBell',
  args: bellArgs,
  run: async (ctx, { bell }) => {
    const rung = await ctx.tx.query(sql<{ id: string }>`
      UPDATE bells SET rung = rung + 1 WHERE id = ${bell} RETURNING id`);
    if (rung.length === 0)
      throw new MutationError('NO_SUCH_BELL', 'There is no such bell.');
    await new Outbox(ctx).send({
      id: ctx.env.createId(),
      message: BellRung({ bell }),
    });
  },
});

const hears = defineOutboxConsumer({
  id: 'bells.hears',
  on: BellRung,
  handler: async ({ tx, clock, createId }, { bell }) => {
    await tx.run(sql`UPDATE bells SET heard = heard + 1 WHERE id = ${bell}`);
    const env = { now: () => new Date(clock.now()), createId };
    await new Outbox({ tx, env }).send({
      id: createId(),
      message: BellHeard({ bell }),
    });
  },
});

function tellsTheSquare(rooms: RoomServicePort) {
  return defineOutboxPassOn({
    id: 'bells.tells-the-square',
    on: BellHeard,
    passOn: async ({ eventId }, { bell }) => {
      await rooms.send(SQUARE, String(eventId), BellHeard({ bell }));
    },
  });
}

function isCracked(message: Message): boolean {
  return BellHeard.is(message) && message.payload.bell === CRACKED_BELL;
}

const square = defineRoom<RoomState, Message, Message, string>({
  name: 'square',
  initial: () => ({ [BellHeard.type]: 0 }),
  decide(_state, { payload }) {
    if (isCracked(payload)) throw new Error('the bell is cracked');
    return { ok: true, events: [payload] };
  },
  reduce: (heard, { type }) => ({ ...heard, [type]: Number(heard[type]) + 1 }),
});

const databases = serverDatabases(
  [syncEngineServerSchema, outboxSchema],
  async (db) => {
    await db.run(sql`
    CREATE TABLE bells
      (id TEXT PRIMARY KEY, rung INTEGER NOT NULL, heard INTEGER NOT NULL,
       updated_at TEXT)`);
    await db.run(sql`
    INSERT INTO bells (id, rung, heard)
    VALUES (${BELL}, ${0}, ${0}), (${CRACKED_BELL}, ${0}, ${0})`);
  }
);

type Furnishing = {
  readonly failures?: RoomFailure[];
  readonly makers?: Saver[];
  readonly mutations?: Parameters<typeof mutationRegistry>[0];
  readonly consumers?: readonly Consumer[];
};

async function openTower({
  failures = [],
  makers = [],
  mutations = [],
  consumers = [],
}: Furnishing = {}): Promise<Tower> {
  const runtime = virtualTimeRuntime({ startTime: 1_700_000_000_000 });
  const tower = await openServerWithRooms({
    session: await runtime.open(7),
    databases,
    rooms: {
      moduleFor: () => square,
      authorize: async () => ({ ok: true }),
      decided: () => undefined,
      failed: (failure) => {
        failures.push(failure);
      },
    },
    witness: async (_tx, saver) => {
      makers.push(saver);
      return () => undefined;
    },
    partsWith: (rooms) => ({
      mutations: mutationRegistry([ringBell, ...mutations]),
      rooms,
      consumers: consumersFrom((registry) => {
        registry.register(hears);
        registry.register(tellsTheSquare(rooms));
        registry.registerAll(consumers);
      }),
    }),
  });
  await comeToRest(tower);
  return tower;
}

async function ring(
  tower: Tower,
  id: string,
  bell = BELL,
  { name } = ringBell
): Promise<Reply> {
  const reply = tower.server.post({
    id,
    name,
    args: { bell },
    person: 'ann',
    device: 'ann-phone',
    seq: 1,
    atMs: tower.session.ports.clock.now(),
  });
  await comeToRest(tower);
  return reply;
}

async function bellIn({ db }: Tower) {
  const [bell] = await db.query(sql<{ rung: number; heard: number }>`
    SELECT rung, heard FROM bells WHERE id = ${BELL}`);
  return bell;
}

async function pass(tower: Tower, ms: number): Promise<void> {
  await tower.session.advanceTime(ms);
  await comeToRest(tower);
}

test('a command that counts is confirmed, and what follows happens at once', async () => {
  const tower = await openTower();
  expect(await ring(tower, 'command-1')).toEqual({ kind: 'applied' });
  expect(await bellIn(tower)).toEqual({ rung: 1, heard: 1 });
  expect(tower.rooms.stateOf(SQUARE)).toEqual({ [BellHeard.type]: 1 });
  await tower.session.dispose();
});

test('a refused command says why and changes nothing', async () => {
  const tower = await openTower();
  expect(await ring(tower, 'command-1', 'no-bell')).toEqual({
    kind: 'refused',
    code: 'NO_SUCH_BELL',
    message: 'There is no such bell.',
  });
  expect(await bellIn(tower)).toEqual({ rung: 0, heard: 0 });
  await tower.session.dispose();
});

test('a command that arrives again is answered alike and counts once', async () => {
  const tower = await openTower();
  await ring(tower, 'command-1');
  expect(await ring(tower, 'command-1')).toEqual({ kind: 'applied' });
  expect(await bellIn(tower)).toEqual({ rung: 1, heard: 1 });
  await tower.session.dispose();
});

test('a save that conflicts is tried again and counts once', async () => {
  const tower = await openTower();
  tower.saves.expect('command', 'conflicts', 2);
  expect(await ring(tower, 'command-1')).toEqual({ kind: 'applied' });
  expect(await bellIn(tower)).toEqual({ rung: 1, heard: 1 });
  expect(tower.saves.expected()).toBeNull();
  await tower.session.dispose();
});

test('a save whose answer is lost fails the request, and asking again tells that it counted', async () => {
  const tower = await openTower();
  tower.saves.expect('command', 'loses its answer', 1);
  expect((await ring(tower, 'command-1')).kind).toBe('failed');
  expect(await ring(tower, 'command-1')).toEqual({ kind: 'applied' });
  await pass(tower, MINUTE_MS);
  expect(await bellIn(tower)).toEqual({ rung: 1, heard: 1 });
  await tower.session.dispose();
});

test('what follows waits for the next round when the server stops after saving', async () => {
  const tower = await openTower();
  tower.server.stopAfterSaving();
  expect(await ring(tower, 'command-1')).toEqual({ kind: 'applied' });
  expect(await bellIn(tower)).toEqual({ rung: 1, heard: 0 });
  await pass(tower, MINUTE_MS);
  expect(await bellIn(tower)).toEqual({ rung: 1, heard: 1 });
  expect(tower.rooms.stateOf(SQUARE)).toEqual({ [BellHeard.type]: 1 });
  await tower.session.dispose();
});

test('a delivery that conflicts is done later and only once', async () => {
  const tower = await openTower();
  tower.saves.expect('delivery', 'conflicts', 1);
  await ring(tower, 'command-1');
  expect(await bellIn(tower)).toEqual({ rung: 1, heard: 0 });
  await pass(tower, MINUTE_MS);
  expect(await bellIn(tower)).toEqual({ rung: 1, heard: 1 });
  await tower.session.dispose();
});

test('a command makes its own save while news is passed on beside it', async () => {
  const opened = Promise.withResolvers<void>();
  const passedOn = Promise.withResolvers<void>();
  const makers: Saver[] = [];
  const polishBell = defineMutation<Bell>({
    name: 'polishBell',
    args: bellArgs,
    run: async ({ tx }, { bell }) => {
      opened.resolve();
      await passedOn.promise;
      await tx.run(sql`UPDATE bells SET rung = rung WHERE id = ${bell}`);
    },
  });
  const passesOn: Consumer = {
    id: 'bells.passes-on',
    on: BellHeard,
    writesNothing: true,
    prepareAndBind: async () => {
      await opened.promise;
      return async () => passedOn.resolve();
    },
    handler: async () => undefined,
  };
  const tower = await openTower({
    makers,
    mutations: [polishBell],
    consumers: [passesOn],
  });
  tower.server.stopAfterSaving();
  await ring(tower, 'command-1');
  await pass(tower, MINUTE_MS);
  expect(await ring(tower, 'command-2', BELL, polishBell)).toEqual({
    kind: 'applied',
  });
  expect(makers).toEqual([
    { kind: 'command', id: 'command-1' },
    { kind: 'delivery', consumer: hears.id, event: expect.any(String) },
    { kind: 'command', id: 'command-2' },
  ]);
  await tower.session.dispose();
});

test('only an open save has a maker', async () => {
  const tower = await openTower();
  expect(() =>
    tower.saves.madeBy({ kind: 'command', id: 'command-1' })
  ).toThrow('only an open save has a maker');
  await tower.session.dispose();
});

test('a room that restarts still knows what it decided', async () => {
  const tower = await openTower();
  await ring(tower, 'command-1');
  await tower.rooms.restart(SQUARE);
  expect(tower.rooms.stateOf(SQUARE)).toEqual({ [BellHeard.type]: 1 });
  await tower.session.dispose();
});

test('a room that fails by itself is reported, and its news is brought again', async () => {
  const failures: RoomFailure[] = [];
  const tower = await openTower({ failures });
  expect(await ring(tower, 'command-1', CRACKED_BELL)).toEqual({
    kind: 'applied',
  });
  expect(failures.map(({ topic, work }) => [topic, work])).toEqual([
    [SQUARE, `the message ${BellHeard.type}`],
  ]);
  expect(await tower.server.rounds.retries()).toBe(1);
  await pass(tower, MINUTE_MS);
  expect(failures.length).toBeGreaterThan(1);
  await tower.session.dispose();
});

test('work that is under way when a session ends does not hold up the next one', async () => {
  const left = await openTower();
  left.calls.expect({ kind: 'arrives late', ms: MINUTE_MS });
  await ring(left, 'command-1');
  expect(left.travel.waiting()).toBe(1);
  await left.session.dispose();
  const next = await openTower();
  expect(await bellIn(next)).toEqual({ rung: 0, heard: 0 });
  await ring(next, 'command-1');
  expect(await bellIn(next)).toEqual({ rung: 1, heard: 1 });
  expect(next.rooms.stateOf(SQUARE)).toEqual({ [BellHeard.type]: 1 });
  await next.session.dispose();
});
