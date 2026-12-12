import sql, { bulk } from '@pkgs/sql-root-shared-ts/sql';
import type { ContentFixture } from './content-fixture';
import { contentQueryId, insertRows } from './content-query-fixture';

export async function seedLargeAttemptCatalogue(
  fixture: ContentFixture
): Promise<void> {
  const ids = Array.from({ length: 1_025 }, (_, index) =>
    contentQueryId(index)
  );
  const stamp = '2026-10-23T00:00:00.000Z';
  await insertRows(
    fixture,
    ids.map((id, index) => [
      `attempt-${id}`,
      'alice',
      'p0000',
      'p0000-edition',
      'pile',
      'ordinary',
      null,
      `position-${id}`,
      index,
      1,
      stamp,
      stamp,
      null,
    ]),
    (chunk) => sql`
      INSERT INTO puzzle_content_attempts (
        id, owner_id, puzzle_id, source_id, game_id, mode, pack_revision_id,
        current_position_id, activity_order, rules_version, created_at, updated_at, deleted_at
      ) VALUES ${bulk(chunk.map((row) => [row[0], row[1], row[2], row[3], row[4], row[5], row[6], row[7], row[8], row[9], row[10], row[11], row[12]]))}
    `
  );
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
  await insertRows(
    fixture,
    positions.map((position) => [
      position.id,
      'alice',
      position.attempt,
      position.parent,
      history,
      false,
      stamp,
      stamp,
      null,
    ]),
    (chunk) => sql`
      INSERT INTO puzzle_content_positions (
        id, owner_id, attempt_id, parent_id, history, conflicted, created_at, updated_at, deleted_at
      ) VALUES ${bulk(chunk.map((row) => [row[0], row[1], row[2], row[3], row[4], row[5], row[6], row[7], row[8]]))}
    `
  );
}
