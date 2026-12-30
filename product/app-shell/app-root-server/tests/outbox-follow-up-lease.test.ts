import { expect, test } from 'bun:test';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { createMessageNamespace } from '@platform/message-shared/message';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import {
  defineOutboxConsumer,
  defineOutboxPassOn,
  OutboxConsumerRegistry,
} from '@platform/outbox-shared/define-consumer';
import { Outbox } from '@platform/outbox-shared/outbox';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { withRememberedOutboxEvents } from '@platform/outbox-shared/remembered-events';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { drainAndNotifyOutbox } from '@product/app-root-server/outbox-drain';

const messages = createMessageNamespace('delivery', 'follow-up-lease');
const isEmpty = (value: unknown): value is Record<string, never> =>
  typeof value === 'object' && value !== null;
const OpponentFound = messages('opponent-found', isEmpty);
const GameBegun = messages('game-begun', isEmpty);

const NEXT_SWEEP_MS = 15_000;

async function settle(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1)
    await new Promise((resolve) => setImmediate(resolve));
}

type OutboxEnv = ConstructorParameters<typeof Outbox>[0]['env'];

function openRoomCalls(env: OutboxEnv) {
  const calls: PromiseWithResolvers<void>[] = [];
  const consumerRegistry = new OutboxConsumerRegistry();
  consumerRegistry.register(
    defineOutboxConsumer({
      id: 'begin-the-game',
      on: OpponentFound,
      handler: async ({ tx }) => {
        await new Outbox({ tx, env }).send({
          id: 'begun',
          message: GameBegun({}),
        });
        return {};
      },
    })
  );
  consumerRegistry.register(
    defineOutboxPassOn({
      id: 'tell-the-room',
      on: GameBegun,
      passOn: () => {
        const call = Promise.withResolvers<void>();
        calls.push(call);
        return call.promise;
      },
    })
  );
  return { calls, consumerRegistry };
}

async function openMatchmaking() {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  await reconcileOutbox(db);
  let ids = 0;
  let nowMs = Date.parse('2026-12-30T00:00:00.000Z');
  const createId = () => `generated-${++ids}`;
  const env = { now: () => new Date(nowMs), createId };
  const { calls, consumerRegistry } = openRoomCalls(env);
  const drain = (scope: { readonly eventIds?: readonly string[] }) =>
    withRememberedOutboxEvents(() =>
      drainAndNotifyOutbox({
        db,
        clock: { now: () => nowMs },
        createId,
        consumerRegistry,
        pubsub: null,
        objectStore: new ObjectStoreImplInMemory(),
        ...scope,
      })
    );
  return {
    calls,
    findOpponent: async () => {
      await new Outbox({ tx: db, env }).send({
        id: 'found',
        message: OpponentFound({}),
      });
      return drain({ eventIds: ['found'] });
    },
    sweep: () => {
      nowMs += NEXT_SWEEP_MS;
      return drain({});
    },
    close: () => db.disconnect(),
  };
}

// regression: late-news-refilled-the-room-of-a-finished-game
test('news that a request still passes on is left alone by every other worker', async () => {
  const server = await openMatchmaking();
  try {
    const request = server.findOpponent();
    await settle();
    expect(server.calls).toHaveLength(1);
    const sweep = server.sweep();
    await settle();
    expect(server.calls).toHaveLength(1);
    expect(await sweep).toBe(0);
    server.calls[0]?.resolve();
    expect(await request).toBe(2);
    expect(await server.sweep()).toBe(0);
    expect(server.calls).toHaveLength(1);
  } finally {
    await server.close();
  }
});

test('news whose slow call fails in the end is passed on again', async () => {
  const server = await openMatchmaking();
  try {
    const request = server.findOpponent();
    await settle();
    const early = server.sweep();
    await settle();
    server.calls[1]?.resolve();
    await early;
    const before = server.calls.length;
    server.calls[0]?.reject(new Error('the room cannot be reached'));
    await request;
    const again = server.sweep();
    await settle();
    expect(server.calls).toHaveLength(before + 1);
    server.calls.at(-1)?.resolve();
    expect(await again).toBe(1);
  } finally {
    await server.close();
  }
});
