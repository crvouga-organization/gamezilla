import { expect, test } from 'bun:test';
import sql, { bulk } from '@pkgs/sql-root-shared-ts/sql';
import type { ContentFixture } from './content-fixture';
import {
  contentQueryRunner,
  withContentQueryFixture,
} from './content-query-fixture';

const stamp = '2026-10-23T00:00:00.000Z';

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
