import { expect, test } from 'bun:test';
import { NOTIFICATIONS_QUERIES } from '@libs/notifications-shared-ts/notifications-active-query';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { runQuery } from '@pkgs/sync-engine-server-ts/run-query';
import { queryRegistry } from '@pkgs/sync-engine-shared-ts/queries-registry';
import { openNotificationsEngine } from './notifications-engine';
import { notificationIdOf, seedNotification } from './seed-notifications';

const SYNCED_ROWS = 500;
const HANDLED = 501;
const DAY_MS = 86_400_000;

// regression: inbox-stops-after-500-notifications
test('a new request reaches the inbox of someone with hundreds of handled notifications', async () => {
  const engine = await openNotificationsEngine();
  try {
    for (let i = 0; i < HANDLED; i += 1)
      await seedNotification(engine.db, engine.clock, {
        userId: 'bob',
        namespace: 'arena',
        sourceId: `old-${String(i)}`,
      });
    const handledAt = new Date(engine.clock.now()).toISOString();
    await engine.db.run(
      sql`UPDATE notifications SET dismissed_at = ${handledAt}, read_at = ${handledAt}`
    );
    engine.advance(DAY_MS);
    await seedNotification(engine.db, engine.clock, {
      userId: 'bob',
      sourceId: 'new',
    });
    const response = await runQuery(
      {
        db: engine.db,
        registry: queryRegistry([...NOTIFICATIONS_QUERIES]),
        auth: {
          actorId: 'bob',
          deviceId: 'device-1',
          accountId: 'bob',
          isAnon: false,
          now: () => new Date(engine.clock.now()),
        },
        nextCheckpoint: () => '1',
      },
      { name: 'notificationsActive', params: {} }
    );
    if (response.status !== 'ok' || !('tables' in response))
      throw new Error('the inbox did not sync');
    const rows = response.tables['notifications'] ?? [];
    expect(rows).toHaveLength(SYNCED_ROWS);
    expect(rows[0]?.['id']).toBe(notificationIdOf('bob', 'new'));
  } finally {
    await engine.dispose();
  }
});
