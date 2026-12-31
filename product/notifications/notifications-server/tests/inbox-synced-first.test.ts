import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { TURN_NOTICE } from '@product/notifications-shared/notification';
import { NOTIFICATIONS_QUERIES } from '@product/notifications-shared/notifications-active-query';
import {
  type NotificationsEngine,
  openNotificationsEngine,
} from './notifications-engine';
import { notificationIdOf, seedNotification } from './seed-notifications';

const SYNCED_ROWS = 500;
const HANDLED = 501;
const DAY_MS = 86_400_000;

async function syncInbox(engine: NotificationsEngine) {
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
  return response.tables['notifications'] ?? [];
}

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
    const rows = await syncInbox(engine);
    expect(rows).toHaveLength(SYNCED_ROWS);
    expect(rows[0]?.['id']).toBe(notificationIdOf('bob', 'new'));
  } finally {
    await engine.dispose();
  }
});

test('an archived turn still syncs ahead of new requests with its mute intact', async () => {
  const engine = await openNotificationsEngine();
  try {
    const at = new Date(engine.clock.now()).toISOString();
    await engine.db.run(sql`
      INSERT INTO notifications (id, user_id, source_namespace, source_type, source_id,
        active, created_at, archived_at, read_at, push_muted, push_attempted_revision)
      VALUES ('turn', 'bob', 'game-session', ${TURN_NOTICE}, 'daily',
        TRUE, ${at}, ${at}, ${at}, TRUE, 3)
    `);
    engine.advance(DAY_MS);
    await seedNotification(engine.db, engine.clock, {
      userId: 'bob',
      sourceId: 'new',
    });
    await seedNotification(engine.db, engine.clock, {
      userId: 'alice',
      sourceId: 'other',
    });
    const rows = await syncInbox(engine);
    expect(rows.map((row) => row['id'])).toEqual([
      'turn',
      notificationIdOf('bob', 'new'),
    ]);
    expect(rows[0]?.['push_muted']).toBeTruthy();
    expect(rows[0]).not.toHaveProperty('push_attempted_revision');
  } finally {
    await engine.dispose();
  }
});
