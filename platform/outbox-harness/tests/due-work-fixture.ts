import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { withOutboxCausation } from '@platform/outbox-shared/causation';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import type { DrainOutboxDeps } from '@platform/outbox-shared/drain';
import { Outbox } from '@platform/outbox-shared/outbox';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { OutboxConsumerDef } from '@platform/outbox-shared/types';
import type {
  SqlClient,
  SqlTx,
} from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';

export const NOW = Date.parse('2026-10-01T00:00:00.000Z');
const ns = createMessageNamespace('outbox', 'due-work');
const valid = (value: unknown): value is { n: number } =>
  isPlainRecord(value) && typeof value['n'] === 'number';
export const Ping = ns('ping', valid);
export const Pong = ns('pong', valid);

export type EventInput = {
  readonly id: string;
  readonly kind?: 'ping' | 'pong';
  readonly at?: number;
  readonly deleted?: boolean;
  readonly causation?: string | null;
};
export type DeliveryInput = {
  readonly eventId: string;
  readonly consumerId?: string;
  readonly at?: number;
  readonly processed?: boolean;
  readonly deleted?: boolean;
};

type Clock = { now: () => number; advance: (ms: number) => void };

function createClock(): Clock {
  let now = NOW;
  return {
    now: () => now,
    advance: (ms) => {
      now += ms;
    },
  };
}

function registerConsumers(
  registry: OutboxConsumerRegistry,
  seen: string[]
): (ids: readonly string[]) => void {
  return (ids) => {
    for (const id of ids)
      registry.register({
        id,
        on: id === 'pong-worker' ? Pong : Ping,
        handler: async (_ctx, event) => {
          seen.push(`${id}:${event.n}`);
        },
      });
  };
}

async function appendEvent(
  clock: Clock,
  createId: () => string,
  event: EventInput,
  tx: SqlTx
): Promise<void> {
  await new Outbox({
    tx: withOutboxCausation(tx, event.causation ?? null),
    env: { now: () => new Date(clock.now()), createId },
  }).send({
    id: event.id,
    message: (event.kind === 'pong' ? Pong : Ping)({ n: 7 }),
    availableAt: new Date(NOW + (event.at ?? 0)),
  });
  if (event.deleted)
    await tx.run(
      sql`UPDATE outbox_events SET deleted_at = ${new Date(clock.now()).toISOString()} WHERE id = ${event.id}`
    );
}

async function insertDelivery(
  db: SqlClient,
  input: DeliveryInput
): Promise<void> {
  const consumer = input.consumerId ?? 'ping-worker';
  const iso = new Date(NOW).toISOString();
  await db.run(sql`INSERT INTO outbox_deliveries
    (id, event_id, consumer_id, attempts, available_at, processed_at, last_error, created_at, updated_at, deleted_at)
    VALUES (${`${input.eventId}:${consumer}`}, ${input.eventId}, ${consumer}, 0,
      ${new Date(NOW + (input.at ?? 0)).toISOString()}, ${input.processed ? iso : null},
      ${null}, ${iso}, ${iso}, ${input.deleted ? iso : null})`);
}

function readDeliveryState(db: SqlClient) {
  return db.query(
    sql<{
      id: string;
      attempts: number;
      processed_at: string | null;
      last_error: string | null;
    }>`SELECT id, attempts, processed_at, last_error FROM outbox_deliveries ORDER BY id`
  );
}

export async function openDueWork() {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileOutbox(db);
  const clock = createClock();
  const registry = new OutboxConsumerRegistry();
  const seen: string[] = [];
  const attempts: string[] = [];
  let nextId = 0;
  const deps: DrainOutboxDeps = {
    db,
    clock,
    registry,
    createId: () => `delivery-${++nextId}`,
    observeDelivery: async (info, run) => {
      attempts.push(`${info.eventId}:${info.consumerId}`);
      return run();
    },
  };
  return {
    db,
    deps,
    seen,
    attempts,
    registry,
    register: registerConsumers(registry, seen),
    advance: clock.advance,
    registerConsumer: (consumer: OutboxConsumerDef<{ n: number }>) =>
      registry.register(consumer),
    append: (event: EventInput, tx: SqlTx = db) =>
      appendEvent(clock, deps.createId, event, tx),
    delivery: (input: DeliveryInput) => insertDelivery(db, input),
    deliveryState: () => readDeliveryState(db),
  };
}
