import { expect, test } from 'bun:test';
import {
  OUTBOX_RETENTION_MS,
  pruneSettledOutbox,
} from '@platform/outbox-shared/prune-settled';
import sql from '@platform/sql-shared/sql';
import { NOW, openDueWork } from './due-work-fixture';

const DAY_MS = 86_400_000;
const LATER = NOW + OUTBOX_RETENTION_MS + DAY_MS;

async function openHistory() {
  const h = await openDueWork();
  return {
    ...h,
    prune: (over: Partial<Parameters<typeof pruneSettledOutbox>[1]> = {}) =>
      pruneSettledOutbox(h.db, {
        nowMs: LATER,
        reconciledMs: LATER,
        limit: 100,
        ...over,
      }),
    events: async () =>
      (
        await h.db.query(
          sql<{ id: string }>`SELECT id FROM outbox_events ORDER BY id`
        )
      ).map((row) => row.id),
  };
}

test('a delivered event leaves with its deliveries once its retention ends', async () => {
  const h = await openHistory();
  await h.append({ id: 'done' });
  await h.delivery({ eventId: 'done', processed: true });
  await h.delivery({ eventId: 'done', consumerId: 'other', processed: true });

  expect(await h.prune({ nowMs: NOW + OUTBOX_RETENTION_MS - 1 })).toBe(0);
  expect(await h.prune()).toBe(1);
  expect(await h.events()).toEqual([]);
  expect(await h.deliveryState()).toEqual([]);
});

test('work that is unfinished, scheduled ahead or not yet reconciled is never removed', async () => {
  const h = await openHistory();
  await h.append({ id: 'half-delivered' });
  await h.delivery({ eventId: 'half-delivered', processed: true });
  await h.delivery({ eventId: 'half-delivered', consumerId: 'stuck' });
  await h.append({ id: 'due-next-year', at: 365 * DAY_MS });
  await h.append({ id: 'unreconciled' });
  await h.delivery({ eventId: 'unreconciled', processed: true });

  expect(await h.prune({ reconciledMs: NOW - 1 })).toBe(0);
  expect(await h.prune()).toBe(1);
  expect(await h.events()).toEqual(['due-next-year', 'half-delivered']);
  expect(await h.deliveryState()).toHaveLength(2);
});

test('one batch removes no more than its limit, oldest first', async () => {
  const h = await openHistory();
  for (const id of ['a', 'b', 'c']) {
    await h.append({ id });
    await h.delivery({ eventId: id, processed: true });
  }
  expect(await h.prune({ limit: 2 })).toBe(2);
  expect(await h.events()).toEqual(['c']);
  expect(await h.prune({ limit: 2 })).toBe(1);
});

test('settled prune looks up events by created_at without a table scan', async () => {
  const h = await openHistory();
  await h.append({ id: 'old' });
  await h.delivery({ eventId: 'old', processed: true });
  const cutoff = new Date(LATER).toISOString();
  const plan = await h.db.query(sql<{ detail: string }>`
    EXPLAIN QUERY PLAN
    SELECT e.id
      FROM outbox_events AS e
     WHERE e.created_at <= ${cutoff}
       AND (e.available_at IS NULL OR e.available_at <= ${cutoff})
       AND NOT EXISTS (
         SELECT 1
           FROM outbox_deliveries AS d
          WHERE d.event_id = e.id
            AND d.deleted_at IS NULL
            AND (d.processed_at IS NULL OR d.processed_at > ${cutoff})
       )
     ORDER BY e.created_at, e.id
     LIMIT ${25}
  `);
  const detail = plan.map((row) => row.detail).join(' | ');
  expect(detail).toMatch(/SEARCH e USING (COVERING )?INDEX/);
  expect(detail).not.toContain('SCAN e');
  expect(detail).not.toContain('SCAN outbox_events');
});
