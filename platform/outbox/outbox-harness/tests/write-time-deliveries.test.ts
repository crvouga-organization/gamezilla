import { expect, test } from 'bun:test';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { OUTBOX_RECONCILIATION_WINDOW_MS } from '@platform/outbox-shared/ensure-deliveries';
import { insertOutboxEvent } from '@platform/outbox-shared/outbox';
import { syncOutboxSubscriptions } from '@platform/outbox-shared/subscriptions';
import { assertProperty } from '@platform/property-shared/assert-property';
import sql from '@platform/sql-shared/sql';
import fc from 'fast-check';
import { NOW, openDueWork, Pong } from './due-work-fixture';

async function pairs(h: Awaited<ReturnType<typeof openDueWork>>) {
  const rows = await h.db.query(
    sql<{
      event_id: string;
      consumer_id: string;
    }>`SELECT event_id, consumer_id FROM outbox_deliveries ORDER BY event_id, consumer_id`
  );
  return rows.map((row) => `${row.event_id}:${row.consumer_id}`);
}

type Kind = 'ping' | 'pong';

function expectedDeliveries(
  consumers: readonly string[],
  kinds: readonly Kind[]
): string[] {
  return kinds.flatMap((kind, index) =>
    consumers
      .filter((consumer) => (consumer === 'pong-worker') === (kind === 'pong'))
      .map((consumer) => `event-${index}:${consumer}`)
  );
}

test('every event is written with a delivery for each consumer of its type, before any drain', async () => {
  await assertProperty(
    'write-time deliveries match the subscriptions',
    fc.asyncProperty(
      fc.subarray(['ping-worker', 'pong-worker', 'other-ping']),
      fc.array(fc.constantFrom('ping' as const, 'pong' as const), {
        maxLength: 6,
      }),
      async (consumers, kinds) => {
        const h = await openDueWork();
        try {
          h.register(consumers);
          await syncOutboxSubscriptions(h.db, h.deps);
          for (const [index, kind] of kinds.entries())
            await h.db.transaction((tx) =>
              h.append({ id: `event-${index}`, kind }, tx)
            );
          const expected = expectedDeliveries(consumers, kinds).sort();
          expect(await pairs(h)).toEqual(expected);
          expect((await drainOutbox(h.deps)).processed).toBe(expected.length);
          expect(await pairs(h)).toEqual(expected);
        } finally {
          await h.db.disconnect();
        }
      }
    )
  );
});

test('an event appended outside an outbox writer instance gets its deliveries too', async () => {
  const h = await openDueWork();
  try {
    h.register(['pong-worker']);
    await syncOutboxSubscriptions(h.db, h.deps);
    await h.db.transaction((tx) =>
      insertOutboxEvent(tx, {
        id: 'direct',
        message: Pong({ n: 1 }),
        nowIso: new Date(NOW).toISOString(),
      })
    );
    expect(await pairs(h)).toEqual(['direct:pong-worker']);
    await insertOutboxEvent(h.db, {
      id: 'direct',
      message: Pong({ n: 1 }),
      nowIso: new Date(NOW).toISOString(),
    });
    expect(await pairs(h)).toEqual(['direct:pong-worker']);
  } finally {
    await h.db.disconnect();
  }
});

test('a retired consumer stops receiving deliveries at write time', async () => {
  const h = await openDueWork();
  try {
    h.register(['ping-worker']);
    await syncOutboxSubscriptions(h.db, h.deps);
    await syncOutboxSubscriptions(h.db, {
      ...h.deps,
      registry: new OutboxConsumerRegistry(),
    });
    await h.append({ id: 'after-retirement' });
    expect(await pairs(h)).toEqual([]);
  } finally {
    await h.db.disconnect();
  }
});

test('a consumer added later receives only events inside the reconciliation window', async () => {
  const h = await openDueWork();
  try {
    await h.append({ id: 'before-window' });
    h.advance(OUTBOX_RECONCILIATION_WINDOW_MS + 1);
    await h.append({ id: 'inside-window' });
    h.register(['ping-worker']);
    expect((await drainOutbox(h.deps)).processed).toBe(1);
    expect(h.attempts).toEqual(['inside-window:ping-worker']);
  } finally {
    await h.db.disconnect();
  }
});

test('a duplicate event ID cannot route the stored message to a different type', async () => {
  const h = await openDueWork();
  try {
    h.register(['ping-worker', 'pong-worker']);
    await syncOutboxSubscriptions(h.db, h.deps);
    await h.append({ id: 'same' });
    await h.append({ id: 'same', kind: 'pong' });
    expect((await drainOutbox(h.deps)).processed).toBe(1);
    expect(h.seen).toEqual(['ping-worker:7']);
  } finally {
    await h.db.disconnect();
  }
});

test('a duplicate send cannot bring forward a scheduled event for a new subscriber', async () => {
  const h = await openDueWork();
  try {
    await h.append({ id: 'scheduled', at: 5000 });
    h.register(['ping-worker']);
    await syncOutboxSubscriptions(h.db, h.deps);
    await h.append({ id: 'scheduled' });
    expect((await drainOutbox(h.deps)).processed).toBe(0);
    h.advance(5000);
    expect((await drainOutbox(h.deps)).processed).toBe(1);
  } finally {
    await h.db.disconnect();
  }
});
