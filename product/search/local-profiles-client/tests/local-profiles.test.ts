import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { createAppModeration } from '@product/moderation-shared/policy';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { knownProfilesSql, localProfilesSql } from '../src/local-profiles';

import { rankProfiles } from '../src/profile-order';

const STAMP = '2026-01-01T00:00:00.000Z';

async function profiles() {
  const db = await openConformanceDb(PROFILE_TABLES);
  await db.run(
    sql`CREATE TABLE friends_blocks(blocker_id TEXT, blocked_id TEXT, deleted_at TEXT)`
  );
  return {
    db,
    add: (id: string, name: string) =>
      db.run(
        sql`INSERT INTO profile(id,username,username_norm,created_at,updated_at) VALUES (${id},${name},${name.toLowerCase()},${STAMP},${STAMP})`
      ),
  };
}

const NAMES = [
  'Silver_Star',
  'sil_ver',
  'ab_cd',
  'abc_defg',
  'acbd',
  'abcedgf',
  's_l_v_e_r',
  'star_silver',
  'solo',
  'xyz_abc',
  'sil-ver-star',
];

test('SQLite candidates retain all ranked matches across edits, IDs and multiple tokens', async () => {
  const { db, add } = await profiles();
  const policy = createAppModeration([]);
  try {
    for (const [i, name] of NAMES.entries()) await add('ABCDEF' + i, name);
    for (let i = 0; i < 500; i++) await add('other' + i, 'player_' + i);
    const all = await db.query(knownProfilesSql('me', ''));
    for (const query of [
      '@@Silver',
      'sliver',
      'silverstar',
      'Silver Star',
      'star, @silver',
      'abc',
      'a',
      '_',
      '%',
      '@',
      'abcd',
      'abcdefg',
      'abcdef0',
      'abcdef',
      'ab_cd',
      'silv_er',
      'sliverstr',
      'xy/abc',
    ]) {
      const full = rankProfiles(all, query, policy);
      for (const build of [localProfilesSql, knownProfilesSql]) {
        const rows = await db.query(build('me', query));
        expect(rankProfiles(rows, query, policy)).toEqual(full);
      }
    }
    expect(
      (await db.query(localProfilesSql('me', 'sliver'))).length
    ).toBeLessThan(20);
    await add('new', 'sliver');
    expect(
      rankProfiles(
        await db.query(localProfilesSql('me', 'sliver')),
        'sliver',
        policy
      )[0]?.userId
    ).toBe('new');
  } finally {
    await db.disconnect();
  }
});

test('each search keeps its block rules, skips masked hits before limiting and respects deletion', async () => {
  const { db, add } = await profiles();
  const policy = createAppModeration([
    { kind: 'username', name: 'alice', sinceMs: 0 },
  ]);
  try {
    for (const id of ['me', 'hidden', 'mutual', 'removed', 'other', 'masked'])
      await add(id, id === 'masked' ? 'alice' : 'alice_' + id);
    await db.run(
      sql`UPDATE profile SET deleted_at=${STAMP} WHERE id='removed'`
    );
    await db.run(
      sql`INSERT INTO friends_blocks(blocker_id,blocked_id,deleted_at) VALUES('hidden','me',NULL),('mutual','me',NULL),('me','mutual',NULL),('other','me',${STAMP})`
    );
    const local = await db.query(localProfilesSql('me', 'alice'));
    expect(
      rankProfiles(local, 'alice', policy, 1).map((hit) => hit.userId)
    ).toEqual(['other']);
    expect(
      rankProfiles(local, 'alice', policy, 20).map((hit) => hit.userId)
    ).toEqual(['other', 'mutual']);
    expect(
      rankProfiles(
        await db.query(knownProfilesSql('me', 'alice')),
        'alice',
        policy
      ).map((hit) => hit.userId)
    ).toEqual(['other']);
    expect(await db.query(localProfilesSql('', 'alice'))).toEqual([]);
    expect(await db.query(localProfilesSql('me', ''))).toEqual([]);
  } finally {
    await db.disconnect();
  }
});
