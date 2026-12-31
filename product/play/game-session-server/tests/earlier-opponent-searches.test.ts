import { expect, test } from 'bun:test';
import { drainOutbox } from '@platform/outbox-shared/drain';
import sql from '@platform/sql-shared/sql';
import {
  NOW_MS,
  openRoomDb,
  recordingRooms,
  registryFor,
  search,
} from './opponent-search-fixture';

const EARLIER = ['earlier-1', 'earlier-2'];

test('the delivery that looks for an opponent forgets the searches before this one', async () => {
  const db = await openRoomDb();
  try {
    await search(db, 'alice', NOW_MS - 2_000);
    for (const id of EARLIER) {
      await db.run(sql`
        INSERT INTO matchmaking_waiting (id, owner_id, joined_at, ended_at, deleted_at)
        VALUES (${id}, ${'alice'}, ${1}, ${2}, ${'2026-12-01T00:00:00.000Z'})`);
      await db.run(sql`
        INSERT INTO matchmaking_matched (id, owner_id, match_id)
        VALUES (${id}, ${'alice'}, ${`match-of-${id}`})`);
    }
    let nextId = 0;
    const delivered = await drainOutbox({
      db,
      clock: { now: () => NOW_MS },
      createId: () => `generated-${++nextId}`,
      registry: registryFor(recordingRooms([])),
      eventIds: ['requested-alice'],
    });
    expect(delivered.processed).toBeGreaterThan(0);
    const left = await db.query(sql<{ id: string }>`
      SELECT id FROM matchmaking_waiting UNION ALL SELECT id FROM matchmaking_matched`);
    expect(left).toEqual([{ id: 'search-alice' }]);
  } finally {
    await db.disconnect();
  }
});
