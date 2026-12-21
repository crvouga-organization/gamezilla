import { describe, expect, test } from 'bun:test';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  enforceEntitySql,
  enforceResultSql,
} from '@pkgs/sync-engine-server-ts/enforce-query-sql';
import {
  fastAnalyzeEntityRead,
  fastInferResultSources,
} from '@pkgs/sync-engine-server-ts/fast-query-sql';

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
});

test('fastAnalyzeEntityRead handles CTEs, UNIONs, JOIN deleted_at, and outer WHERE/LIMIT rules', () => {
  const cteWithLimit = sql`
    WITH pubs AS (
      SELECT * FROM puzzle_content_publications
      WHERE game_id = ${'chess'} AND deleted_at IS NULL
      ORDER BY published_at DESC, id DESC
      LIMIT 32
    )
    SELECT d.* FROM pubs AS d
    LEFT JOIN puzzle_content_revisions AS r
      ON r.id = d.published_revision_id AND r.deleted_at IS NULL
    ORDER BY d.published_at DESC
  `;
  expect(fastAnalyzeEntityRead(cteWithLimit.sql)).toEqual({
    hasDeletedAtPredicate: false,
    hasLimit: false,
  });

  const outerDeletedAt = sql`
    SELECT id, deleted_at FROM notes
    WHERE owner_id = ${'u1'} AND deleted_at IS NULL
  `;
  expect(fastAnalyzeEntityRead(outerDeletedAt.sql)).toEqual({
    hasDeletedAtPredicate: true,
    hasLimit: false,
  });

  const outerLimit = sql`
    SELECT id, deleted_at FROM notes WHERE owner_id = ${'u1'}
    UNION ALL
    SELECT id, deleted_at FROM notes WHERE owner_id = ${'u2'}
    ORDER BY id
    LIMIT 10
  `;
  expect(fastAnalyzeEntityRead(outerLimit.sql)).toEqual({
    hasDeletedAtPredicate: false,
    hasLimit: true,
  });
});

test('fastInferResultSources excludes CTEs, strips schemas, ignores EXTRACT(... FROM ...), and rejects writes', () => {
  const complex = sql`
    WITH viewer_friends AS (
      SELECT user_high AS fid FROM public.friends_friendships WHERE user_low = ${'u1'}
    ),
    blocked AS (
      SELECT blocked_id FROM friends_blocks WHERE blocker_id = ${'u1'}
    )
    SELECT p.id, EXTRACT(EPOCH FROM p.created_at) AS ts
    FROM profile AS p
    LEFT JOIN viewer_friends vf ON vf.fid = p.id
    WHERE p.id NOT IN (SELECT blocked_id FROM blocked)
      AND EXISTS (SELECT 1 FROM spaces_users su WHERE su.user_id = p.id)
  `;
  expect(fastInferResultSources(complex.sql)).toEqual([
    'friends_blocks',
    'friends_friendships',
    'profile',
    'spaces_users',
  ]);

  expect(
    fastInferResultSources(sql`INSERT INTO games (id) VALUES (${'g'})`.sql)
  ).toBeNull();
  expect(
    fastInferResultSources(sql`UPDATE games SET score = ${1}`.sql)
  ).toBeNull();
  expect(fastInferResultSources(sql`DELETE FROM games`.sql)).toBeNull();
  expect(
    fastInferResultSources(
      'WITH x AS (DELETE FROM games RETURNING id) SELECT id FROM x'
    )
  ).toBeNull();
});
