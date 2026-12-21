import { expect, test } from 'bun:test';
import { searchProfiles } from '@libs/friends-shared-ts/search-profiles-query';
import { FRIENDS_TABLES } from '@libs/friends-shared-ts/tables';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { PROFILE_TABLES } from '@libs/profile-shared-ts/tables';
import { usernamePrefix } from '@libs/user-search-shared-ts/username-prefix';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { queryCtxOver } from './query-context.fixture';

const STAMP = '2026-10-01T00:00:00.000Z';

test('username underscores are literal in the server query and shared prefix pattern', async () => {
  // regression: people-search-underscore-wildcard
  const db = await openConformanceDb([...FRIENDS_TABLES, ...PROFILE_TABLES]);
  try {
    for (const name of ['a_b', 'abc', 'a_c']) {
      await db.run(sql`INSERT INTO profile (id, username, username_norm, created_at, updated_at)
        VALUES (${name}, ${name}, ${name}, ${STAMP}, ${STAMP})`);
    }
    const result = await searchProfiles.run(
      queryCtxOver(db, {
        actorId: 'viewer',
        accountId: 'viewer',
        deviceId: 'device',
        isAnon: false,
        now: () => new Date(STAMP),
      }),
      { query: ' A_ ' }
    );
    expect(result['profile']?.map((row) => row['username'])).toEqual([
      'a_b',
      'a_c',
    ]);
    const local = await db.query(sql<{
      username: string;
    }>`SELECT username FROM profile
      WHERE username_norm LIKE ${usernamePrefix('a_')} ESCAPE '!' ORDER BY username_norm`);
    expect(local.map((row) => row.username)).toEqual(['a_b', 'a_c']);
    expect(usernamePrefix('!%_')).toBe('!!!%!_%');
  } finally {
    await db.disconnect();
  }
});

test('searchProfiles narrows alphanumeric prefixes with btree range bounds while keeping underscore and edge prefixes exact', async () => {
  const db = await openConformanceDb([...FRIENDS_TABLES, ...PROFILE_TABLES]);
  try {
    const names = [
      '_lead',
      '9_nine',
      '9z_end',
      'a_b',
      'abc',
      'az_1',
      'b_first',
      'z_tail',
    ];
    for (const name of names) {
      await db.run(sql`INSERT INTO profile (id, username, username_norm, created_at, updated_at)
        VALUES (${name}, ${name}, ${name}, ${STAMP}, ${STAMP})`);
    }
    const statements: string[] = [];
    const trackedDb = {
      ...db,
      query: <T extends Record<string, unknown>>(
        query: Parameters<typeof db.query<T>>[0]
      ) => {
        statements.push(query.sql);
        return db.query(query);
      },
    };
    const runSearch = (query: string) =>
      searchProfiles.run(
        queryCtxOver(trackedDb, {
          actorId: 'viewer',
          accountId: 'viewer',
          deviceId: 'device',
          isAnon: false,
          now: () => new Date(STAMP),
        }),
        { query }
      );

    expect(
      (await runSearch('a'))['profile']?.map((row) => row['username'])
    ).toEqual(['a_b', 'abc', 'az_1']);
    expect(statements.at(-1)).toContain('p.username_norm >=');
    expect(statements.at(-1)).toContain('p.username_norm <');
    expect(statements.at(-1)).toContain('ORDER BY p.username_norm ASC');
    expect(statements.at(-1)).not.toContain('ORDER BY p.username_norm ASC,');

    expect(
      (await runSearch('9'))['profile']?.map((row) => row['username'])
    ).toEqual(['9_nine', '9z_end']);
    expect(
      (await runSearch('az'))['profile']?.map((row) => row['username'])
    ).toEqual(['az_1']);
    expect(
      (await runSearch('z'))['profile']?.map((row) => row['username'])
    ).toEqual(['z_tail']);
    expect(statements.at(-1)).toContain('p.username_norm >=');
    expect(statements.at(-1)).not.toContain('p.username_norm <');

    expect(
      (await runSearch('_'))['profile']?.map((row) => row['username'])
    ).toEqual(['_lead']);
    expect(statements.at(-1)).not.toContain('p.username_norm >=');

    const plan = await db.query(sql<{ detail: string }>`
      EXPLAIN QUERY PLAN
      SELECT id FROM profile
      WHERE username_norm >= ${'a'} AND username_norm < ${'b'}
        AND username_norm LIKE ${'a%'} ESCAPE '!'
      ORDER BY username_norm ASC
    `);
    const detail = plan.map((row) => row.detail).join(' | ');
    expect(detail).toMatch(/SEARCH profile USING (COVERING )?INDEX/);
    expect(detail).not.toContain('SCAN profile');
  } finally {
    await db.disconnect();
  }
});
