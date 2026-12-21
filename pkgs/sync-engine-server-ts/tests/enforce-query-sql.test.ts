import { describe, expect, test } from 'bun:test';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  enforceEntitySql,
  enforceResultSql,
} from '@pkgs/sync-engine-server-ts/enforce-query-sql';
import {
  analyzeFastEntitySql,
  analyzeFastResultSql,
} from '@pkgs/sync-engine-server-ts/fast-query-sql';
import {
  classify,
  selectSourceTables,
} from '@pkgs/sync-engine-shared-ts/classify';

describe('entity query enforcement keeps tombstone rules', () => {
  test('a deleted_at predicate is refused because tombstones must sync', () => {
    expect(() =>
      enforceEntitySql(sql`SELECT * FROM notes WHERE deleted_at IS NULL`, 10)
    ).toThrow();
  });

  test('an inline LIMIT is refused', () => {
    expect(() =>
      enforceEntitySql(sql`SELECT * FROM notes LIMIT 3`, 10)
    ).toThrow();
  });

  test('the hard limit is appended with one spare row to detect truncation', () => {
    const enforced = enforceEntitySql(sql`SELECT id FROM notes`, 10);
    expect(enforced.text).toContain('LIMIT');
    expect(enforced.values.at(-1)).toBe(11);
  });

  test('fast lexical entity analysis matches AST classification across read patterns', () => {
    const cases = [
      sql`SELECT * FROM notes WHERE owner_id = ${'u1'} ORDER BY id ASC`,
      sql`SELECT n.id, n.title, n.deleted_at FROM notes AS n WHERE n.owner_id = ${'u1'}`,
      sql`SELECT id, title FROM notes WHERE owner_id = ${'u1'}`,
      sql`SELECT DISTINCT n.* FROM notes AS n WHERE EXISTS (SELECT 1 FROM shares s WHERE s.note_id = n.id)`,
      sql`SELECT id, deleted_at FROM notes WHERE deleted_at IS NULL`,
      sql`SELECT id, deleted_at FROM notes WHERE EXISTS (SELECT 1 FROM shares s WHERE s.note_id = notes.id AND s.deleted_at IS NULL)`,
      sql`SELECT * FROM notes LIMIT 5`,
      sql`WITH mine AS (SELECT id FROM spaces WHERE host_account_id = ${'u1'}) SELECT s.id, s.deleted_at FROM spaces s INNER JOIN mine m ON m.id = s.id`,
    ];
    for (const query of cases) {
      const fast = analyzeFastEntitySql(query.text);
      const ast = classify(query);
      expect(fast).not.toBeNull();
      expect(ast.kind).toBe('read');
      if (fast !== null && ast.kind === 'read') {
        expect(fast.hasDeletedAtPredicate).toBe(ast.hasDeletedAtPredicate);
        expect(fast.hasLimit).toBe(ast.hasLimit);
      }
    }
  });
});

describe('result query enforcement serves computed values', () => {
  test('a live-row filter, no deleted_at column and an inline LIMIT are all allowed', () => {
    const enforced = enforceResultSql(
      sql`SELECT owner_id, COUNT(*) AS n FROM games WHERE deleted_at IS NULL GROUP BY owner_id ORDER BY n DESC LIMIT 5`,
      'board',
      []
    );
    expect(enforced.sources).toEqual(['games']);
    expect(enforced.query.text).not.toContain('_sync_q');
    expect(enforced.query.values).toEqual([]);
  });

  test('source rows are never limited before aggregation', () => {
    const query = sql`SELECT COUNT(*) AS n FROM games`;
    expect(enforceResultSql(query, 'total', []).query.text).toBe(query.text);
  });

  test('a write is refused: authoritative results are only read', () => {
    for (const write of [
      sql`INSERT INTO games (id) VALUES (${'g'})`,
      sql`UPDATE games SET score = ${1}`,
      sql`DELETE FROM games`,
    ])
      expect(() => enforceResultSql(write, 'total', ['games'])).toThrow();
  });

  test('an uninferable statement needs declared sources', () => {
    const odd = sql(['WITH RECURSIVE broken AS (']);
    expect(() => enforceResultSql(odd, 'odd', [])).toThrow();
  });

  test('joins, CTEs and subqueries are all reported as sources', () => {
    const enforced = enforceResultSql(
      sql`WITH mine AS (SELECT id FROM games) SELECT COUNT(*) FROM mine JOIN users u ON u.id = mine.id WHERE mine.id NOT IN (SELECT id FROM bans)`,
      'multi',
      []
    );
    expect(enforced.sources).toEqual(['bans', 'games', 'users']);
  });

  test('fast lexical result analysis matches AST source table inference across multi-CTE and union queries', () => {
    const cases = [
      sql`
        WITH viewer_friends AS (
          SELECT user_high AS friend_id FROM friends_friendships WHERE deleted_at IS NULL AND user_low = ${'u1'}
          UNION ALL
          SELECT user_low AS friend_id FROM friends_friendships WHERE deleted_at IS NULL AND user_high = ${'u1'}
        ),
        blocked_users AS (
          SELECT blocked_id AS user_id FROM friends_blocks WHERE deleted_at IS NULL AND blocker_id = ${'u1'}
          UNION ALL
          SELECT blocker_id AS user_id FROM friends_blocks WHERE deleted_at IS NULL AND blocked_id = ${'u1'}
        ),
        candidate_spaces AS (
          SELECT s.id, s.title
          FROM spaces AS s
          INNER JOIN profile AS p ON p.id = s.host_account_id AND p.deleted_at IS NULL
          WHERE s.deleted_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM spaces_users AS su WHERE su.space_id = s.id)
            AND NOT EXISTS (SELECT 1 FROM blocked_users AS bu WHERE bu.user_id = s.host_account_id)
          LIMIT 40
        )
        SELECT cs.id FROM candidate_spaces AS cs
        LEFT JOIN profile_privacy_settings AS ps ON ps.owner_id = cs.id
        LEFT JOIN viewer_friends AS vf ON vf.friend_id = cs.id
      `,
      sql`SELECT id FROM games WHERE status IS DISTINCT FROM ${'ended'}`,
      sql`SELECT id FROM public.profiles LEFT JOIN "friends_blocks" fb ON fb.blocker_id = profiles.id`,
    ];
    for (const query of cases) {
      const fast = analyzeFastResultSql(query.text);
      const astSources = selectSourceTables(query);
      expect(fast).not.toBeNull();
      expect(fast?.sources).toEqual(astSources ?? []);
    }
  });
});
