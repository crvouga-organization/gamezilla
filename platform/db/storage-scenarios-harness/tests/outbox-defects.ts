import type { KnownDefect } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import type { DrainOutboxDeps } from '@pkgs/outbox-shared-ts/drain';
import { drainOutbox } from '@pkgs/outbox-shared-ts/drain';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { OUTBOX_TARGET, outboxTarget } from '../src/outbox-target';
import type { OutboxParts } from '../src/outbox-world';

const HOUR_MS = 60 * 60_000;

const drainingWith = (
  change: (deps: DrainOutboxDeps) => Partial<DrainOutboxDeps>
): OutboxParts => ({
  drainWith: (deps) => drainOutbox({ ...deps, ...change(deps) }),
});

const sendsOutsideTheTransaction: OutboxParts = {
  placeWith: async ({ client, store, send, decide }) => {
    await send(client);
    await client.transaction(async (tx) => {
      await store(tx);
      decide();
    });
  },
};

const worksOutsideTheTransaction: OutboxParts = {
  drainWith: async (deps) => {
    const later: Sql<unknown>[] = [];
    const result = await drainOutbox({
      ...deps,
      wrapConsumerTx: (tx) => ({
        query: (query) => tx.query(query),
        run: (query) => {
          later.push(query);
          return Promise.resolve({ changes: 1, lastInsertRowid: 0 });
        },
      }),
    });
    await Promise.all(later.map((query) => deps.db.run(query)));
    return result;
  },
};

const ignoresTheDueTime = drainingWith(({ clock }) => ({
  clock: { now: () => clock.now() + HOUR_MS },
}));

const givesUpOnABadEvent = drainingWith(() => ({
  observeDelivery: async (_delivery, run) => {
    const result = await run();
    if (!result.ok) throw new Error('a delivery failed');
    return result;
  },
}));

const forgetsAConsumer = drainingWith(({ registry }) => {
  const smaller = new OutboxConsumerRegistry();
  smaller.registerAll(registry.all().slice(0, 1));
  return { registry: smaller };
});

const worksNewestFirst: OutboxParts = {
  drainWith: async (deps) => {
    const events = await deps.db.query(
      sql<{ id: string }>`SELECT id FROM outbox_events ORDER BY id DESC`
    );
    const total = { processed: 0, exhausted: 0 };
    for (const { id } of events) {
      const { processed } = await drainOutbox({ ...deps, eventIds: [id] });
      total.processed += processed;
    }
    return { ...total, notifyUserIds: [] };
  },
};

const stopsAtABadEvent: OutboxParts = {
  drainWith: async (deps) => {
    const failed = await deps.db.query(
      sql<{
        id: string;
      }>`SELECT id FROM outbox_deliveries WHERE attempts > 1`
    );
    if (failed.length > 0)
      return { processed: 0, exhausted: 0, notifyUserIds: [] };
    return drainOutbox(deps);
  },
};

const takingItsLeaseBack = (tx: SqlClient): SqlClient => ({
  ...tx,
  query: async (query) => {
    if (query.sql.includes('SET updated_at = updated_at')) {
      const [id, attempts, claimedUntil] = query.values;
      await tx.run(
        sql`UPDATE outbox_deliveries SET attempts = ${attempts}, processed_at = ${null}, claimed_until = ${claimedUntil} WHERE id = ${id}`
      );
    }
    return tx.query(query);
  },
});

const goesOnWithoutItsLease = drainingWith(({ db }) => ({
  db: {
    ...db,
    transaction: (work, mode) =>
      db.transaction((tx) => work(takingItsLeaseBack(tx)), mode),
  },
}));

const defect = (
  name: string,
  breaks: string,
  parts: OutboxParts
): KnownDefect => ({
  name,
  breaks: `outbox.${breaks}`,
  faulty: outboxTarget(`storage/outbox@${name}`, parts),
  correct: OUTBOX_TARGET,
});

export const OUTBOX_DEFECTS: readonly KnownDefect[] = [
  defect(
    'sends-outside-the-transaction',
    'an-event-goes-with-its-transaction',
    sendsOutsideTheTransaction
  ),
  defect(
    'works-outside-the-transaction',
    'an-effect-happens-once',
    worksOutsideTheTransaction
  ),
  defect(
    'keeps-the-writes-of-a-failed-attempt',
    'a-failed-attempt-leaves-nothing',
    worksOutsideTheTransaction
  ),
  defect(
    'ignores-the-due-time',
    'nothing-runs-before-it-is-due',
    ignoresTheDueTime
  ),
  defect('works-newest-first', 'older-deliveries-run-first', worksNewestFirst),
  defect(
    'gives-up-on-a-bad-event',
    'a-pass-fails-only-because-of-a-fault',
    givesUpOnABadEvent
  ),
  defect('forgets-a-consumer', 'every-event-is-delivered', forgetsAConsumer),
  defect(
    'goes-on-without-its-lease',
    'an-effect-happens-once',
    goesOnWithoutItsLease
  ),
  defect('stops-at-a-bad-event', 'a-bad-event-stops-nobody', stopsAtABadEvent),
];
