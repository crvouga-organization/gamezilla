import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { Notifications } from '@product/notifications-server/notifications-service';
import { inboxListSql } from '@product/notifications-shared/notifications-queries';
import { openNotificationsDb } from './notifications-db';

const MONDAY = Date.UTC(2026, 11, 28);
const HOUR_MS = 3_600_000;

async function inboxOverTime() {
  const db = await openNotificationsDb();
  let nowMs = MONDAY;
  let ids = 0;
  const notifications = new Notifications({
    tx: db,
    clock: { now: () => nowMs },
    createId: () => `id-${++ids}`,
  });
  const at = (hours: number): string =>
    new Date(MONDAY + hours * HOUR_MS).toISOString();
  return {
    at,
    send: (hours: number, id: string, resurface: boolean) => {
      nowMs = MONDAY + hours * HOUR_MS;
      return notifications.send({
        userId: 'bob',
        source: { namespace: 'games', type: 'turn', id },
        category: 'action_required',
        presentation: { title: `Your turn in ${id}` },
        actions: [],
        resurface,
      });
    },
    readAll: (hours: number) =>
      db.run(sql`UPDATE notifications SET read_at = ${at(hours)}`),
    list: async () =>
      (await db.query(inboxListSql('bob', 'all'))).map((row) => ({
        id: row.source_id,
        createdAt: row.created_at,
        unread: row.read_at === null,
      })),
    close: () => db.disconnect(),
  };
}

test('an item raised again is dated now, so it leads the inbox and is heard', async () => {
  const inbox = await inboxOverTime();
  try {
    await inbox.send(0, 'old-game', true);
    await inbox.send(1, 'new-game', true);
    await inbox.readAll(2);
    await inbox.send(3, 'old-game', true);
    expect(await inbox.list()).toEqual([
      { id: 'old-game', createdAt: inbox.at(3), unread: true },
      { id: 'new-game', createdAt: inbox.at(1), unread: false },
    ]);
  } finally {
    await inbox.close();
  }
});

test('an item only corrected keeps its date and stays read', async () => {
  const inbox = await inboxOverTime();
  try {
    await inbox.send(0, 'game', true);
    await inbox.readAll(1);
    await inbox.send(2, 'game', false);
    expect(await inbox.list()).toEqual([
      { id: 'game', createdAt: inbox.at(0), unread: false },
    ]);
  } finally {
    await inbox.close();
  }
});
