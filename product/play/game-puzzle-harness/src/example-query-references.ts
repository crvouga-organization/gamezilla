import { assert } from '@platform/assert-shared/singleton';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import {
  puzzleContentEditions,
  puzzleContentPackItems,
} from '@product/game-puzzle-shared/content-detail-queries';
import { CONTENT_PAGE_SIZE } from '@product/game-puzzle-shared/content-query-scope';
import { CONTENT_TABLES } from '@product/game-puzzle-shared/content-tables';

type Snapshot = Readonly<Record<string, readonly QueryRow[]>>;

export function mergeContentSnapshots(
  snapshots: readonly Snapshot[]
): Snapshot {
  const tables = new Map<string, Map<string, QueryRow>>(
    CONTENT_TABLES.map((table) => [table.name, new Map<string, QueryRow>()])
  );
  for (const snapshot of snapshots)
    for (const [name, rows] of Object.entries(snapshot)) {
      const merged = tables.get(name) ?? new Map<string, QueryRow>();
      for (const row of rows) merged.set(String(row['id']), row);
      tables.set(name, merged);
    }
  return Object.fromEntries(
    [...tables].map(([name, rows]) => [name, [...rows.values()]])
  );
}

async function editions(
  ctx: QueryCtx,
  ids: readonly string[]
): Promise<readonly Snapshot[]> {
  const unique = [...new Set(ids)];
  const pageCount = Math.ceil(unique.length / CONTENT_PAGE_SIZE);
  assert.nonNegativeInteger(
    pageCount,
    'content edition page count must be a non-negative integer'
  );
  const pages = Array.from({ length: pageCount }, (_, page) =>
    unique.slice(page * CONTENT_PAGE_SIZE, (page + 1) * CONTENT_PAGE_SIZE)
  );
  const results: Snapshot[] = [];
  for (const pageIds of pages)
    results.push(await puzzleContentEditions.run(ctx, { ids: pageIds }));
  return results;
}

export async function exampleReferencedEditions(
  ctx: QueryCtx,
  base: Snapshot
): Promise<readonly Snapshot[]> {
  const history = await editions(
    ctx,
    (base['puzzle_content_drafts'] ?? []).map((row) => String(row['id']))
  );
  const revised = mergeContentSnapshots([base, ...history]);
  const packs = (revised['puzzle_content_revisions'] ?? []).filter(
    (row) => row['kind'] === 'pack'
  );
  const items = await Promise.all(
    packs.map((row) =>
      puzzleContentPackItems.run(ctx, { revisionId: String(row['id']) })
    )
  );
  const children = items.flatMap((snapshot) =>
    (snapshot['puzzle_content_pack_items'] ?? []).map((row) =>
      String(row['puzzle_revision_id'])
    )
  );
  return [...history, ...items, ...(await editions(ctx, children))];
}
