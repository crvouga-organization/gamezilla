import { expect, test } from 'bun:test';
import { drainOutbox } from '@pkgs/outbox-shared-ts/drain';
import {
  OUTBOX_COMMIT_LAG_MS,
  runOutboxDrainRound,
} from '@pkgs/outbox-shared-ts/drain-round';
import { OUTBOX_RECONCILIATION_WINDOW_MS } from '@pkgs/outbox-shared-ts/ensure-deliveries';
import { insertOutboxEvent } from '@pkgs/outbox-shared-ts/outbox';
import { syncOutboxSubscriptions } from '@pkgs/outbox-shared-ts/subscriptions';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import sql from '@pkgs/sql-root-shared-ts/sql';
import fc from 'fast-check';
import { NOW, openDueWork, Ping } from './due-work-fixture';

const MINUTE_MS = 60_000;

type DueWork = Awaited<ReturnType<typeof openDueWork>>;

function scheduledRound(h: DueWork) {
  return runOutboxDrainRound(h.deps, async ({ reconcileSinceMs }) => {
    await syncOutboxSubscriptions(h.db, h.deps);
    return (await drainOutbox({ ...h.deps, reconcileSinceMs })).processed;
  });
}

// regression: outbox-new-consumer-missed-after-cron-outage
test('a consumer deployed while the schedule is down for five hours still receives the events written meanwhile', async () => {
  const h = await openDueWork();
  try {
    h.register(['ping-worker']);
    expect(await scheduledRound(h)).toEqual({ ran: true, value: 0 });
    h.advance(MINUTE_MS);
    h.register(['pong-worker']);
    await h.append({ id: 'written-during-outage', kind: 'pong' });
    h.advance(5 * 60 * MINUTE_MS);
    expect(await scheduledRound(h)).toEqual({ ran: true, value: 1 });
    expect(h.attempts).toEqual(['written-during-outage:pong-worker']);
  } finally {
    await h.db.disconnect();
  }
});

test('however long the schedule is down, a newly deployed consumer receives every event written after the last completed round', async () => {
  await assertProperty(
    'new consumer backfill covers the whole outage',
    fc.asyncProperty(
      fc.integer({ min: 1, max: 14 * 24 * 60 }),
      fc.integer({ min: 0, max: 59 }),
      async (outageMinutes, deployedAfterMinutes) => {
        const h = await openDueWork();
        try {
          h.register(['ping-worker']);
          await scheduledRound(h);
          h.advance(Math.min(deployedAfterMinutes, outageMinutes) * MINUTE_MS);
          h.register(['pong-worker']);
          await h.append({ id: 'written-during-outage', kind: 'pong' });
          h.advance(outageMinutes * MINUTE_MS);
          await scheduledRound(h);
          expect(h.attempts).toEqual(['written-during-outage:pong-worker']);
        } finally {
          await h.db.disconnect();
        }
      }
    )
  );
});

test('a round that leaves an event without its deliveries keeps reconciling from the last completed round', async () => {
  const h = await openDueWork();
  try {
    h.register(['ping-worker']);
    await scheduledRound(h);
    await h.db.run(sql`DELETE FROM outbox_subscriptions`);
    await h.append({ id: 'unsubscribed' });
    h.advance(2 * OUTBOX_RECONCILIATION_WINDOW_MS);
    expect(
      await runOutboxDrainRound(h.deps, () =>
        Promise.resolve('skipped the drain')
      )
    ).toEqual({ ran: true, value: 'skipped the drain' });
    h.advance(3 * OUTBOX_RECONCILIATION_WINDOW_MS);
    await scheduledRound(h);
    expect(h.attempts).toEqual(['unsubscribed:ping-worker']);
  } finally {
    await h.db.disconnect();
  }
});

test('a database with no completed round reconciles only the last hour', async () => {
  const h = await openDueWork();
  try {
    await h.append({ id: 'before-any-round' });
    h.advance(OUTBOX_RECONCILIATION_WINDOW_MS + 1);
    h.register(['ping-worker']);
    expect(await scheduledRound(h)).toEqual({ ran: true, value: 0 });
    expect(h.attempts).toEqual([]);
  } finally {
    await h.db.disconnect();
  }
});

// regression: scheduled-round-rereads-an-hour-of-events
test('after a completed round the next reads back only as far as a late commit can land', async () => {
  const h = await openDueWork();
  try {
    h.register(['ping-worker']);
    await scheduledRound(h);
    h.advance(MINUTE_MS);
    const read = await runOutboxDrainRound(h.deps, ({ reconcileSinceMs }) =>
      Promise.resolve(reconcileSinceMs)
    );
    expect(read).toEqual({ ran: true, value: NOW - OUTBOX_COMMIT_LAG_MS });
  } finally {
    await h.db.disconnect();
  }
});

test('an event committed after a round, stamped before it, still gets its deliveries', async () => {
  const h = await openDueWork();
  try {
    h.register(['ping-worker']);
    await scheduledRound(h);
    await h.db.run(sql`DELETE FROM outbox_subscriptions`);
    await insertOutboxEvent(h.db, {
      id: 'late-commit',
      message: Ping({ n: 1 }),
      nowIso: new Date(NOW - OUTBOX_COMMIT_LAG_MS + 1).toISOString(),
    });
    h.advance(MINUTE_MS);
    await scheduledRound(h);
    expect(h.attempts).toEqual(['late-commit:ping-worker']);
  } finally {
    await h.db.disconnect();
  }
});
