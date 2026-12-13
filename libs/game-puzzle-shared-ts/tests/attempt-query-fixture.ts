import sql, { bulk } from '@pkgs/sql-root-shared-ts/sql';
import { runSqlChunks } from '@pkgs/sql-root-shared-ts/sql-batches';
import type { ContentFixture } from './content-fixture';
import { contentQueryId, ROWS_PER_INSERT } from './content-query-fixture';

const stamp = '2026-10-23T00:00:00.000Z';

async function insertAttempts(
  fixture: ContentFixture,
  ids: readonly string[]
): Promise<void> {
  const attempts = ids.map((id, order) => ({ id, order }));
  await runSqlChunks(attempts, ROWS_PER_INSERT, async (chunk) => {
    await fixture.db.run(sql`
      INSERT INTO puzzle_content_attempts (id, owner_id, puzzle_id, source_id,
        game_id, mode, pack_revision_id, current_position_id, activity_order,
        rules_version, created_at, updated_at, deleted_at)
      VALUES ${bulk(
        chunk.map(({ id, order }) => [
          `attempt-${id}`,
          'alice',
          'p0000',
          'p0000-edition',
          'pile',
          'ordinary',
          null,
          `position-${id}`,
          order,
          1,
          stamp,
          stamp,
          null,
        ])
      )}`);
  });
}

async function insertPositions(
  fixture: ContentFixture,
  ids: readonly string[]
): Promise<void> {
  const positions = ids.map(
    (id): { id: string; attempt: string; parent: string | null } => ({
      id: `position-${id}`,
      attempt: `attempt-${id}`,
      parent: null,
    })
  );
  positions.push(
    ...ids.map((id) => ({
      id: `earlier-${id}`,
      attempt: 'attempt-p0000',
      parent: 'position-p0000',
    }))
  );
  const history = JSON.stringify({
    entries: [{ action: null, state: 'pile:3:white' }],
    cursor: 0,
  });
  await runSqlChunks(positions, ROWS_PER_INSERT, async (chunk) => {
    await fixture.db.run(sql`
      INSERT INTO puzzle_content_positions (id, owner_id, attempt_id,
        parent_id, history, conflicted, created_at, updated_at, deleted_at)
      VALUES ${bulk(
        chunk.map((position) => [
          position.id,
          'alice',
          position.attempt,
          position.parent,
          history,
          false,
          stamp,
          stamp,
          null,
        ])
      )}`);
  });
}

export async function seedLargeAttemptCatalogue(
  fixture: ContentFixture
): Promise<void> {
  const ids = Array.from({ length: 1_025 }, (_, index) =>
    contentQueryId(index)
  );
  await insertAttempts(fixture, ids);
  await insertPositions(fixture, ids);
}
