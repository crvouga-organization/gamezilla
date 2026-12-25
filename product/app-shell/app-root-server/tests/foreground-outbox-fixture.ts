import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { insertOutboxEvent, Outbox } from '@platform/outbox-shared/outbox';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import type { CommittedMutations } from '@platform/sync-engine-server/mutation-lifecycle';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import {
  drainCommittedMutationOutbox,
  scopeMutationOutbox,
} from '@product/app-root-server/mutation-outbox';
import { drainAndNotifyOutbox } from '@product/app-root-server/outbox-drain';
import { observeForegroundSql } from './foreground-outbox-sql';

const Ping = createMessageNamespace('foreground', 'recovery')(
  'ping',
  (value): value is { n: number } =>
    isPlainRecord(value) && typeof value['n'] === 'number'
);
const NOW = Date.parse('2026-10-01T00:00:00.000Z');

function deliveryPorts() {
  const failure = { root: false };
  const clock = { now: () => NOW };
  let id = 0;
  const createId = () => `id-${++id}`;
  const seen: number[] = [];
  const consumerRegistry = new OutboxConsumerRegistry();
  consumerRegistry.register({
    id: 'work',
    on: Ping,
    handler: async (ctx, event) => {
      if (event.n === 1) {
        await insertOutboxEvent(ctx.tx, {
          id: 'child',
          message: Ping({ n: 2 }),
          nowIso: new Date(NOW).toISOString(),
        });
        if (failure.root) throw new Error('Consumer rolled back');
      }
      seen.push(event.n);
      return { notifyUserIds: ['alice'] };
    },
  });
  const publications: { topic: string; payload: unknown }[] = [];
  const pubsub: PubSub = {
    publish: async (topic, payload) => {
      publications.push({ topic, payload });
    },
    subscribe: () => () => undefined,
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
  const ports = {
    clock,
    createId,
    consumerRegistry,
    objectStore: new ObjectStoreImplInMemory(),
    pubsub,
  };
  return { ports, seen, publications, failure };
}

function recordedMutations() {
  let bodies = 0;
  const make = (name: string) =>
    defineMutation({
      name,
      args: {
        '~standard': {
          version: 1,
          vendor: 'example',
          validate: () => ({ value: {} }),
        },
      },
      async run(ctx) {
        bodies += 1;
        if (name === 'noop') return;
        await new Outbox(ctx).send({ id: 'root', message: Ping({ n: 1 }) });
        if (name === 'makeSibling')
          await new Outbox(ctx).send({
            id: 'sibling',
            message: Ping({ n: 2 }),
          });
        if (name === 'reject') throw new MutationError('REFUSED', 'Refused');
      },
    });
  return {
    mutations: mutationRegistry(
      ['make', 'makeSibling', 'noop', 'reject'].map(make)
    ),
    bodies: () => bodies,
  };
}

function upload(
  app: ReturnType<typeof createSyncApp>,
  name: string,
  actor: string
) {
  return app.request('http://test/mutations', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-test-actor': actor,
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({
      mutations: [
        {
          id: 'accepted-write',
          name,
          args: '{}',
          clientId: 'same-wire-client',
          seq: 1,
          createdAt: new Date(NOW).toISOString(),
          originTraceparent: null,
        },
      ],
    }),
  });
}

type DeliveryPorts = ReturnType<typeof deliveryPorts>['ports'];
type RecordedMutations = ReturnType<typeof recordedMutations>['mutations'];

function drainBatch(
  ports: DeliveryPorts,
  batch: CommittedMutations,
  maxPasses?: number
) {
  return drainCommittedMutationOutbox({
    batch,
    ...ports,
    ...(maxPasses === undefined ? {} : { maxPasses }),
  });
}

function foregroundSyncApp(
  db: SqlClient,
  ports: DeliveryPorts,
  mutations: RecordedMutations,
  onCommitted: (batch: CommittedMutations) => ReturnType<typeof drainBatch>
) {
  const app = createSyncApp({
    resolveAuth: async (request) => ({
      actorId: request.headers.get('x-test-actor') ?? 'alice',
      deviceId: 'device',
      accountId: 'account',
      isAnon: false,
    }),
    getSql: () => db,
    queries: {},
    mutations,
    pubsub: ports.pubsub,
    topicMap: { outbox_events: { topics: () => ['example:mutation'] } },
    now: ports.clock.now,
    createId: ports.createId,
    wrapMutationTx: scopeMutationOutbox,
    onCommittedMutations: (batch) => onCommitted(batch),
  });
  app.onError(
    () => new Response('Interrupted before acknowledgement', { status: 503 })
  );
  return app;
}

export async function openForegroundOutbox() {
  const { db, statements } = observeForegroundSql(
    SqlClientImplBunSqlite.open(':memory:')
  );
  await db.connect();
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  await reconcileOutbox(db);
  const { ports, seen, publications, failure } = deliveryPorts();
  const { createId } = ports;
  const drain = (batch: CommittedMutations, maxPasses?: number) =>
    drainBatch(ports, batch, maxPasses);
  let onCommitted = (batch: CommittedMutations) => drain(batch);
  const recorded = recordedMutations();
  const app = foregroundSyncApp(db, ports, recorded.mutations, (batch) =>
    onCommitted(batch)
  );
  return {
    db,
    statements,
    seen,
    publications,
    drain,
    send: (name = 'make', actor = 'alice') => upload(app, name, actor),
    bodies: recorded.bodies,
    failRoot: () => {
      failure.root = true;
    },
    onCommitted: (hook: typeof onCommitted) => {
      onCommitted = hook;
    },
    async seed() {
      await new Outbox({
        tx: db,
        env: { now: () => new Date(NOW), createId },
      }).send({ id: 'old-backlog', message: Ping({ n: 99 }) });
    },
    async pending() {
      return db.query(
        sql<{
          id: string;
          causation_id: string | null;
        }>`SELECT id, causation_id FROM outbox_events WHERE id NOT IN (SELECT event_id FROM outbox_deliveries WHERE processed_at IS NOT NULL) ORDER BY id`
      );
    },
    all: () => drainAndNotifyOutbox({ db, ...ports }),
  };
}
