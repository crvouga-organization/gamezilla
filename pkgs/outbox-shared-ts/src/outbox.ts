import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql, { join } from '@pkgs/sql-root-shared-ts/sql';
import { localConsumers, outboxCausation } from './causation';

import type { OutboxSendCtx, OutboxSendInput } from './types';

function subscriptions(tx: SqlTx, type: string) {
  const local = localConsumers(tx, type);
  if (!local.length) return sql`outbox_subscriptions`;
  const rows = local.map((id) => sql`SELECT ${id} AS id, ${type} AS type`);
  return sql`(SELECT id, type FROM outbox_subscriptions UNION ${join(rows, ' UNION ')})`;
}

export class Outbox {
  constructor(private readonly ctx: OutboxSendCtx) {}

  async send(input: OutboxSendInput): Promise<void> {
    assert.ok(input.id.length > 0, 'outbox event id required');
    assert.ok(input.message.type.length > 0, 'outbox message type required');
    const nowIso = (this.ctx.env.serverNow ?? this.ctx.env.now)().toISOString();
    const payloadJson = JSON.stringify(input.message.payload);
    const availableIso = input.availableAt?.toISOString() ?? nowIso;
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
        SELECT ${`${input.id.length}:${input.id}:`} || s.id, e.id, s.id, 0,
               COALESCE(e.available_at, e.created_at), e.created_at, e.created_at
          FROM outbox_events e
          JOIN ${subscriptions(this.ctx.tx, input.message.type)} s ON s.type = e.type
         WHERE e.id = ${input.id}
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
