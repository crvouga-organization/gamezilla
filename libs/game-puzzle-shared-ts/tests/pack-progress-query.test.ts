import { expect, test } from 'bun:test';
import { puzzleContentPackProgress } from '@libs/game-puzzle-shared-ts/attempt-query';
import { ATTEMPT_TABLES } from '@libs/game-puzzle-shared-ts/attempt-tables';
import { CONTENT_PAGE_SIZE } from '@libs/game-puzzle-shared-ts/content-query-scope';
import { createEmulatesPostgresTestClient } from '@pkgs/db-schema-postgres-server-ts/emulates-postgres-test-client';
import { reconcilePostgresSchema } from '@pkgs/db-schema-postgres-shared-ts/reconcile-postgres-schema';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import sql, { bulk } from '@pkgs/sql-root-shared-ts/sql';
import type { ContentFixture } from './content-fixture';
import {
  contentQueryRunner,
  withContentQueryFixture,
} from './content-query-fixture';
import { rowsOf } from './query-rows';

const stamp = '2026-10-23T00:00:00.000Z';

test('a player opening their first pack gets empty progress on Postgres', async () => {
  const { sqlClient } = await createEmulatesPostgresTestClient('first_pack');
  try {
    await reconcilePostgresSchema(
      sqlClient,
      registerTables(ATTEMPT_TABLES),
      sqlClient.dbScope
    );
    const result = await puzzleContentPackProgress.run(
      {
        db: { query: rowsOf(sqlClient) },
        env: {
          actorId: 'alice',
          deviceId: 'alice-phone',
          accountId: null,
          isAnon: true,
          now: () => new Date(stamp),
        },
      },
      { gameId: 'pile' }
    );
    expect(result['puzzle_content_attempts']).toEqual([]);
    expect(result['puzzle_content_completions']).toEqual([]);
  } finally {
    await sqlClient.disconnect();
  }
});

async function seedAttempt(
  fixture: ContentFixture,
  id: string,
  owner: string,
  pack: string | null
): Promise<void> {
  await fixture.db.run(sql`
    INSERT INTO puzzle_content_attempts (
      id, owner_id, puzzle_id, source_id, game_id, mode, pack_revision_id,
      current_position_id, activity_order, rules_version, created_at, updated_at, deleted_at
    ) VALUES ${bulk([[id, owner, id, `bundled:pile:${id}:1`, 'pile', 'ordinary', pack, `position-${id}`, 1, 1, stamp, stamp, null]])}
  `);
}

async function seedCompletion(
  fixture: ContentFixture,
  id: string,
  owner: string,
  revisionId: string
): Promise<void> {
  await fixture.db.run(sql`
    INSERT INTO puzzle_content_completions (
      id, owner_id, puzzle_id, puzzle_revision_id, attempt_id, position_id,
      statistics, created_at, updated_at, deleted_at
    ) VALUES ${bulk([[id, owner, id, revisionId, id, id, '{}', stamp, stamp, null]])}
  `);
}

test("puzzleContentPackProgress returns one player's solves and unfinished platform pack attempts for one game", async () => {
  await withContentQueryFixture(async (fixture) => {
    const pack = 'bundled:pile:plots:1';
    await seedAttempt(fixture, 'open', 'alice', pack);
    await seedAttempt(fixture, 'solved', 'alice', pack);
    await seedAttempt(fixture, 'loose', 'alice', null);
    await seedAttempt(fixture, 'authored', 'alice', 'someone-elses-pack');
    await seedAttempt(fixture, 'theirs', 'bob', pack);
    await seedCompletion(fixture, 'a', 'alice', 'bundled:pile:solved:1');
    await seedCompletion(fixture, 'b', 'alice', 'bundled:other:solved:1');
    await seedCompletion(fixture, 'c', 'bob', 'bundled:pile:open:1');

    const { run } = contentQueryRunner(fixture);
    const result = await run('puzzleContentPackProgress', { gameId: 'pile' });

    if (result.status !== 'ok' || !('tables' in result))
      throw new Error('Pack progress did not load');
    expect(
      result.tables['puzzle_content_attempts']?.map((row) => row['id'])
    ).toEqual(['open']);
    expect(
      result.tables['puzzle_content_completions']?.map((row) => row['id'])
    ).toEqual(['a']);
  });
});

const bundledPack = 'bundled:pile:plots:1';
const replayAt = '2026-11-07T23:59:59.999Z';

async function seedBoard(
  fixture: ContentFixture,
  puzzle: string,
  order: number,
  board: { updatedAt: string; state?: string; stars?: number }
) {
  const { updatedAt, state = 'done', stars } = board;
  const id = `${puzzle}-${order}`;
  const source = `bundled:pile:${puzzle}:1`;
  const position = `position-${id}`;
  const history = JSON.stringify({
    entries: [{ action: null, state }],
    cursor: 0,
  });
  await fixture.db.run(sql`
    INSERT INTO puzzle_content_attempts (
      id, owner_id, puzzle_id, source_id, game_id, mode, pack_revision_id,
      current_position_id, activity_order, rules_version, created_at, updated_at
    ) VALUES (${id}, 'alice', ${puzzle}, ${source}, 'pile', 'ordinary', ${bundledPack}, ${position}, ${order}, 1, ${stamp}, ${updatedAt})
  `);
  await fixture.db.run(sql`
    INSERT INTO puzzle_content_positions (id, owner_id, attempt_id, history, conflicted, created_at, updated_at)
    VALUES (${position}, 'alice', ${id}, ${history}, ${false}, ${stamp}, ${updatedAt})
  `);
  if (stars === undefined) return;
  await fixture.db.run(sql`
    INSERT INTO puzzle_content_completions (
      id, owner_id, puzzle_id, puzzle_revision_id, attempt_id, position_id, statistics, created_at, updated_at
    ) VALUES (${puzzle}, 'alice', ${puzzle}, ${source}, ${id}, ${position}, ${JSON.stringify({ stars })}, ${updatedAt}, ${updatedAt})
  `);
}

test('pack progress loads the latest scored boards beyond the recent attempt page', async () => {
  await withContentQueryFixture(async (fixture) => {
    await seedBoard(fixture, 'perfect', 1, { updatedAt: stamp, stars: 3 });
    await seedBoard(fixture, 'active', 2, { updatedAt: stamp, stars: 1 });
    await seedBoard(fixture, 'active', 3, {
      updatedAt: replayAt,
      state: 'playing',
    });
    await seedBoard(fixture, 'perfect', 4, { updatedAt: replayAt });
    const updatedAt = '2026-11-15T00:00:00.000Z';
    await seedBoard(fixture, 'newer', 5, { updatedAt, stars: 2 });
    for (let index = 1; index < CONTENT_PAGE_SIZE; index++)
      await seedBoard(fixture, 'newer', index + 5, { updatedAt });

    const { run, truncations } = contentQueryRunner(fixture);
    const recent = await run('puzzleContentAttemptsOwned', { gameId: 'pile' });
    if (recent.status !== 'ok' || !('tables' in recent))
      throw new Error('Missing recent attempts');
    const page = recent.tables['puzzle_content_attempts'];
    expect(page).toHaveLength(CONTENT_PAGE_SIZE);
    expect(page?.every((row) => row['puzzle_id'] === 'newer')).toBe(true);

    const result = await run('puzzleContentPackProgress', { gameId: 'pile' });
    if (result.status !== 'ok' || !('tables' in result))
      throw new Error('Missing progress');
    const attempts = result.tables['puzzle_content_attempts'];
    expect(attempts?.map((row) => row['id'])).toEqual([
      `newer-${CONTENT_PAGE_SIZE + 4}`,
      'perfect-4',
      'active-3',
    ]);
    expect(attempts?.[1]?.['updated_at']).toBe(replayAt);
    expect(
      result.tables['puzzle_content_positions']?.map((row) => row['attempt_id'])
    ).toEqual(['active-3', `newer-${CONTENT_PAGE_SIZE + 4}`, 'perfect-4']);
    expect(
      result.tables['puzzle_content_completions']?.map(
        (row) => row['attempt_id']
      )
    ).toEqual(['active-2', 'newer-5', 'perfect-1']);
    expect(truncations).toEqual([]);
  });
});
