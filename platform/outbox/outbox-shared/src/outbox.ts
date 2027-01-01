import { assert } from '@platform/assert-shared/singleton';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import { localConsumers, outboxCausation } from './causation';
import { rememberOutboxEvent } from './remembered-events';

import type { OutboxSendCtx, OutboxSendInput } from './types';

export class Outbox {
  constructor(private readonly ctx: OutboxSendCtx) {}

  async send(input: OutboxSendInput): Promise<void> {
    assert.ok(input.id.length > 0, 'outbox event id required');
    assert.ok(input.message.type.length > 0, 'outbox message type required');
    const stampedAt =
      input.availableAt ?? (this.ctx.env.serverNow ?? this.ctx.env.now)();
    const nowIso = (this.ctx.env.serverNow ?? this.ctx.env.now)().toISOString();
    const payloadJson = JSON.stringify(input.message.payload);
    const availableIso = stampedAt.toISOString();
    const type = input.message.type;
    const prefix = `${input.id.length}:${input.id}:`;
    const local = localConsumers(this.ctx.tx, type).map(
      (id) => sql`SELECT ${id} AS consumer`
    );
    const causationId = outboxCausation(this.ctx.tx);
    const [inserted, deliveries] = await Promise.all([
      this.ctx.tx.run(sql`
        INSERT INTO outbox_events (
          id, type, payload, created_at, updated_at, deleted_at, available_at, causation_id
        )
        VALUES (
          ${input.id},
          ${input.message.type},
          ${payloadJson},
          ${nowIso},
          ${nowIso},
          ${null},
          ${availableIso},
          ${causationId}
        )
        ON CONFLICT (id) DO NOTHING
      `),
      this.ctx.tx.query(sql<{ id: string }>`
        INSERT INTO outbox_deliveries (
          id, event_id, consumer_id, attempts, available_at, created_at, updated_at
        )
        WITH consumers AS (
          SELECT outbox_subscriptions.id AS consumer
            FROM outbox_subscriptions WHERE type = ${type}
          ${local.length ? sql`UNION ALL ${join(local, ' UNION ALL ')}` : sql``}
        )
        SELECT ${prefix} || s.consumer, ${input.id}, s.consumer, 0,
               ${availableIso}, ${nowIso}, ${nowIso}
          FROM consumers s
         WHERE s.consumer IS NOT NULL
        ON CONFLICT (event_id, consumer_id) DO NOTHING RETURNING id
      `),
    ]);
    if (inserted.changes === 0) {
      return reconcileDuplicate(this.ctx.tx, input, nowIso, deliveries);
    }
    rememberOutboxEvent({
      id: input.id,
      type: input.message.type,
      payload: input.message.payload,
      payloadJson,
      causationId,
      availableAtMs: stampedAt.getTime(),
    });
  }
}

async function reconcileDuplicate(
  tx: SqlTx,
  input: OutboxSendInput,
  nowIso: string,
  deliveries: readonly { readonly id: string }[]
): Promise<void> {
  if (deliveries.length === 0) return;
  const ids = deliveries.map((row) => row.id);
  const eventId = input.id;
  const [stored] = await tx.query(sql<{
    type: string;
    available_at: string | null;
  }>`
    SELECT type, available_at
      FROM outbox_events
     WHERE id = ${eventId} AND deleted_at IS NULL
  `);
  const added = sql`event_id = ${eventId} AND id IN (${join(ids)})
      AND processed_at IS NULL AND claimed_until IS NULL AND attempts = 0`;
  if (stored?.type !== input.message.type) {
    await tx.run(
      sql`UPDATE outbox_deliveries SET deleted_at = ${nowIso} WHERE ${added}`
    );
  } else if (stored.available_at !== null) {
    await tx.run(
      sql`UPDATE outbox_deliveries SET available_at = ${stored.available_at} WHERE ${added}`
    );
  }
}

export async function insertOutboxEvent(
  tx: SqlTx,
  input: OutboxSendInput & {
    readonly nowIso: string;
    readonly serverNow?: () => Date;
  }
): Promise<void> {
  await new Outbox({
    tx,
    env: {
      now: () => new Date(input.nowIso),
      ...(input.serverNow === undefined ? {} : { serverNow: input.serverNow }),
      createId: () => input.id,
    },
  }).send(input);
}
