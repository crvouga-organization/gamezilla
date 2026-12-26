import { expect, test } from 'bun:test';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import sql from '@platform/sql-shared/sql';
import { NOTIFICATIONS_PRIVACY } from '@product/notifications-shared/account-privacy';
import { openNotificationsEngine } from './notifications-engine';
import { notificationIdOf, seedNotification } from './seed-notifications';

const noRoom = (): Promise<never> =>
  Promise.reject(new Error('notification export has no room'));

const NO_ROOMS: RoomServicePort = {
  read: noRoom,
  hasAuthority: noRoom,
  setAvailability: noRoom,
  send: noRoom,
  disconnect: noRoom,
  sendAndDisconnect: noRoom,
  eraseIdentity: noRoom,
};

test('a personal-data export lists notifications in a stable created order', async () => {
  const engine = await openNotificationsEngine();
  try {
    await seedNotification(engine.db, engine.clock, {
      userId: 'alice',
      sourceId: 'aaa',
    });
    engine.advance(1_000);
    await seedNotification(engine.db, engine.clock, {
      userId: 'alice',
      sourceId: 'zzz',
    });
    await engine.db.run(
      sql`UPDATE notifications SET created_at = ${'2026-01-01T00:00:00.000Z'} WHERE id = ${notificationIdOf('alice', 'zzz')}`
    );
    const copy = await NOTIFICATIONS_PRIVACY.snapshot(
      {
        tx: engine.db,
        env: {
          actorId: 'alice',
          accountId: 'alice',
          deviceId: 'device-1',
          isAnon: false,
          now: () => new Date(engine.clock.now()),
          createId: () => 'privacy-1',
        },
      },
      NO_ROOMS
    );
    expect(copy).toEqual([
      expect.objectContaining({ title: 'Request zzz' }),
      expect.objectContaining({ title: 'Request aaa' }),
    ]);
  } finally {
    await engine.dispose();
  }
});
