import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { deliverPartsThrough } from '@platform/async-shared/deferred';
import { restartApp } from '@product/test-world-harness/actions';
import { aMemberArrives, openMeteredApp } from './action-meter';
import { expectPlanned } from './held-to-model';
import { liveSessionReports } from './live-session-reports';

test('a member who reopens the app without touching it is back online within 30 seconds', async () => {
  let restore: (() => void) | undefined;
  try {
    await using app = await openMeteredApp();
    const { s, pass, take } = app;
    await aMemberArrives(app, 'bob');
    await pass(10 * 60_000);
    const first = await s.read(liveSessionReports);
    expect(first).toHaveLength(1);
    take();
    restore = deliverPartsThrough({ bring: (fetchPart) => fetchPart() });
    await s.apply(restartApp, 'bob');
    await pass(30_000);
    const cost = take();
    const current = await s.read(liveSessionReports);
    expect(current).toHaveLength(1);
    expect(current).not.toEqual(first);
    expectPlanned('openUnchanged', cost, { onlineReports: 2 });
  } finally {
    restore?.();
  }
}, 120_000);
