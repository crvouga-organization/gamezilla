import { expect, test } from 'bun:test';
import { FRIENDS_PRIVACY } from '@libs/friends-shared-ts/account-privacy';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { wrapMutationDb } from '@pkgs/sync-engine-shared-ts/wrap-mutation-db';
import { openFriendsDb, signedInEnv } from './friendship-harness';

test('erasure clears reports by and about the player and preserves unrelated reports', async () => {
  const db = await openFriendsDb();
  try {
    const env = signedInEnv(db, 'alice', 1800000000000);
    const { tx } = wrapMutationDb(db, env);
    for (const [id, reporter, subject] of [
      ['1', 'alice', 'bob'],
      ['2', 'bob', 'alice'],
      ['3', 'bob', 'carol'],
    ] as const) {
      await db.run(sql`INSERT INTO friends_reports
        (id, reporter_id, subject_id, target_kind, target_id, reason, evidence, detail, review_key, decision, reviewed_at)
        VALUES (${id}, ${reporter}, ${subject}, 'profile', ${subject}, 'spam', 'copy', 'detail', 'key', 'dismiss', ${env.now().toISOString()})`);
    }
    await FRIENDS_PRIVACY.erase({ tx, env });
    await FRIENDS_PRIVACY.erase({ tx, env });
    expect(
      await db.query(
        sql<{
          id: string;
        }>`SELECT id FROM friends_reports WHERE deleted_at IS NOT NULL AND reporter_id IS NULL AND subject_id IS NULL AND target_kind IS NULL AND target_id IS NULL AND reason IS NULL AND evidence IS NULL AND detail IS NULL AND review_key IS NULL AND decision IS NULL AND reviewed_at IS NULL ORDER BY id`
      )
    ).toEqual([{ id: '1' }, { id: '2' }]);
    expect(
      await db.query(
        sql<{
          id: string;
        }>`SELECT id FROM friends_reports WHERE deleted_at IS NULL AND evidence='copy' AND subject_id='carol'`
      )
    ).toEqual([{ id: '3' }]);
  } finally {
    await db.disconnect();
  }
});
