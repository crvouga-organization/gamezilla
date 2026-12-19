import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql, { join } from '@pkgs/sql-root-shared-ts/sql';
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
    rememberOutboxEvent({
      id: input.id,
      type: input.message.type,
      payload: input.message.payload,
      availableAtMs: stampedAt.getTime(),
    });
    const type = input.message.type;
    const prefix = `${input.id.length}:${input.id}:`;
    const local = localConsumers(this.ctx.tx, type).map(
      (id) => sql`SELECT ${id} AS consumer`
    );
    await Promise.all([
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
          ${outboxCausation(this.ctx.tx)}
        )
        ON CONFLICT (id) DO NOTHING
      `),
      this.ctx.tx.run(sql`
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
        ON CONFLICT (event_id, consumer_id) DO NOTHING
      `),
    ]);
  }
}

export async function insertOutboxEvent(
  tx: SqlTx,
  input: OutboxSendInput & { readonly nowIso: string }
): Promise<void> {
  await new Outbox({
    tx,
    env: {
      now: () => new Date(input.nowIso),
      createId: () => input.id,
    },
  }).send(input);
}
