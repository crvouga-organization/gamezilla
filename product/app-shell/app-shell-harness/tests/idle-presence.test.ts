import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { deliverPartsThrough } from '@platform/async-shared/deferred';
import sql from '@platform/sql-shared/sql';
import { restartApp } from '@product/test-world-harness/actions';
import {
  aMemberArrives,
  type MeteredApp,
  openMeteredApp,
} from './action-meter';
import { expectPlanned } from './held-to-model';

async function activeReport({ s }: MeteredApp) {
  const rows = await s.read(({ harness }) =>
    harness.serverSql.sqlClient.query(sql<{ heartbeat_at: string }>`
      SELECT heartbeat_at FROM population_live_sessions WHERE deleted_at IS NULL`)
  );
  expect(rows).toHaveLength(1);
  return rows[0]?.heartbeat_at;
}

test('a member who reopens the app without touching it is back online within 30 seconds', async () => {
  let restore: (() => void) | undefined;
  try {
    await using app = await openMeteredApp();
    await aMemberArrives(app, 'bob');
    await app.pass(10 * 60_000);
    const first = await activeReport(app);
    app.take();
    restore = deliverPartsThrough({ bring: (fetchPart) => fetchPart() });
    await app.s.apply(restartApp, 'bob');
    await app.pass(30_000);
    const cost = app.take();
    expect(await activeReport(app)).not.toBe(first);
    expectPlanned('openUnchanged', cost, { onlineReports: 2 });
  } finally {
    restore?.();
  }
}, 120_000);
