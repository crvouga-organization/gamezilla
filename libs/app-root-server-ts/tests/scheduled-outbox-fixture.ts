import { runScheduledOutboxRound } from '@libs/app-root-server-ts/scheduled-outbox-round';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@pkgs/message-shared-ts/message';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { createServiceRecorder } from '@pkgs/observability-root-shared-ts/experience-metrics';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import { reconcileOutboxPostgres } from '@pkgs/outbox-shared-ts/reconcile';
import { SqlClientImplEmulatesPostgres } from '@pkgs/sql-client-postgres-server-ts/impl-emulates-postgres';
import type {
  SqlClient,
  SqlTx,
} from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { reconcileSyncEnginePostgres } from '@pkgs/sync-engine-shared-ts/reconcile-sync-engine-postgres';

export const Ping = createMessageNamespace('outbox', 'scheduled-round')(
  'ping',
  (value): value is { n: number } =>
    isPlainRecord(value) && typeof value['n'] === 'number'
);

export function pingRegistry(seen: string[]): OutboxConsumerRegistry {
  const registry = new OutboxConsumerRegistry();
  registry.register({
    id: 'work',
    on: Ping,
    handler: async (_ctx, event) => {
      seen.push(`ping-${event.n}`);
    },
  });
  return registry;
}

export function countedService(counted: string[]) {
  return createServiceRecorder((_value, dimensions) => {
    counted.push(
      `${dimensions['app.service.target']}:${dimensions['app.outcome']}`
    );
    return true;
  });
}

export async function openScheduledOutbox() {
  const seen: string[] = [];
  let now = Date.parse('2026-11-29T12:00:00.000Z');
  const clock = { now: () => now };
  const db = SqlClientImplEmulatesPostgres.open({
    seed: 17,
    now: () => new Date(now),
  });
  await db.connect();
  await reconcileOutboxPostgres(db, {
    dbScope: db.dbScope,
    alreadyInTransaction: false,
  });
  await reconcileSyncEnginePostgres(db, {
    dbScope: db.dbScope,
    alreadyInTransaction: false,
  });
  const counted: string[] = [];
  const registry = pingRegistry(seen);
  let nextId = 0;
  const createId = () => `generated-${++nextId}`;
  const env = { now: () => new Date(now), createId };
  return {
    db,
    seen,
    counted,
    env,
    advance: (ms: number) => {
      now += ms;
    },
    send: (tx: SqlTx, id: string, n: number) =>
      new Outbox({ tx, env }).send({ id, message: Ping({ n }) }),
    async sendUnsubscribed(id: string, n: number, createdAt: number) {
      const iso = new Date(createdAt).toISOString();
      await db.run(sql`INSERT INTO outbox_events
        (id, type, payload, available_at, causation_id, created_at, updated_at, deleted_at)
        VALUES (${id}, ${Ping.type}, ${JSON.stringify({ n })}, ${iso}, ${null}, ${iso}, ${iso}, ${null})`);
    },
    round: (
      client: SqlClient = db,
      shouldYield?: () => boolean,
      paused?: (ms: number) => Promise<void>
    ) =>
      runScheduledOutboxRound({
        db: client,
        ...(shouldYield ? { shouldYield } : {}),
        clock,
        createId,
        consumerRegistry: registry,
        objectStore: new ObjectStoreImplInMemory(),
        pubsub: null,
        service: countedService(counted),
        pause: async (ms) => {
          now += ms;
          await paused?.(ms);
        },
      }),
  };
}
