import sql, { bulk } from '@pkgs/sql-root-shared-ts/sql';
import type { ContentFixture } from './content-fixture';
import { contentQueryId, insertRows } from './content-query-fixture';

function attemptSeedRows(ids: readonly string[], stamp: string) {
  return ids.map((id, index) => [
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
  ]);
}

type PositionRef = {
  readonly id: string;
  readonly attempt: string;
  readonly parent: string | null;
};

function positionSeedRows(ids: readonly string[], stamp: string) {
  const history = JSON.stringify({
    entries: [{ action: null, state: 'pile:3:white' }],
    cursor: 0,
  });
  const current: PositionRef[] = ids.map((id) => ({
    id: `position-${id}`,
    attempt: `attempt-${id}`,
    parent: null,
  }));
  const earlier: PositionRef[] = ids.map((id) => ({
    id: `earlier-${id}`,
    attempt: 'attempt-p0000',
    parent: 'position-p0000',
  }));
  return [...current, ...earlier].map((position) => [
    position.id,
    'alice',
    position.attempt,
    position.parent,
    history,
    false,
    stamp,
    stamp,
    null,
  ]);
}

export async function seedLargeAttemptCatalogue(
  fixture: ContentFixture
): Promise<void> {
  const ids = Array.from({ length: 1_025 }, (_, index) =>
    contentQueryId(index)
  );
  const stamp = '2026-10-23T00:00:00.000Z';
  await insertRows(
    fixture,
    attemptSeedRows(ids, stamp),
    (chunk) => sql`
      INSERT INTO puzzle_content_attempts (
        id, owner_id, puzzle_id, source_id, game_id, mode, pack_revision_id,
        current_position_id, activity_order, rules_version, created_at, updated_at, deleted_at
      ) VALUES ${bulk(chunk.map((row) => [row[0], row[1], row[2], row[3], row[4], row[5], row[6], row[7], row[8], row[9], row[10], row[11], row[12]]))}
    `
  );
  await insertRows(
    fixture,
    positionSeedRows(ids, stamp),
    (chunk) => sql`
    INSERT INTO puzzle_content_positions (
      id, owner_id, attempt_id, parent_id, history, conflicted, created_at, updated_at, deleted_at
    ) VALUES ${bulk(chunk.map((row) => [row[0], row[1], row[2], row[3], row[4], row[5], row[6], row[7], row[8]]))}
  `
  );
}
