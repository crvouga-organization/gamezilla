import type { TopicMap, TopicMapCtx, TopicMapEntry } from './topic-map';
import type { QueryRow } from './v2';

export const NOTIFY_ONLY = Object.freeze({ publish: () => false });

function projectGuardRow(
  row: QueryRow,
  guard: NonNullable<TopicMapEntry['rowImage']>,
  rows: Readonly<Record<string, readonly QueryRow[]>>,
  ctx: TopicMapCtx
): QueryRow | null {
  if (guard.publish !== undefined && !guard.publish(row, ctx)) return null;
  if (guard.project !== undefined) return guard.project(row, ctx, rows);
  return row;
}

export function filterPublishableImages(
  rows: Readonly<Record<string, readonly QueryRow[]>>,
  topicMap: TopicMap | undefined,
  ctx: TopicMapCtx
): Readonly<Record<string, readonly QueryRow[]>> {
  if (topicMap === undefined) return rows;
  let changed = false;
  const next: Record<string, readonly QueryRow[]> = {};
  for (const [table, tableRows] of Object.entries(rows)) {
    const guard = topicMap[table]?.rowImage;
    if (
      guard === undefined ||
      (guard.publish === undefined && guard.project === undefined)
    ) {
      next[table] = tableRows;
      continue;
    }
    const kept: QueryRow[] = [];
    for (const row of tableRows) {
      const projected = projectGuardRow(row, guard, rows, ctx);
      if (projected === null) {
        changed = true;
        continue;
      }
      if (projected !== row) changed = true;
      kept.push(projected);
    }
    if (kept.length > 0) next[table] = kept;
  }
  return changed ? next : rows;
}

export function projectPublishableImages(
  rows: Readonly<Record<string, readonly QueryRow[]>>,
  topicMap: TopicMap | undefined,
  ctx: TopicMapCtx
): Record<string, QueryRow[]> | null {
  const out: Record<string, QueryRow[]> = {};
  for (const [table, tableRows] of Object.entries(rows)) {
    const guard = topicMap?.[table]?.rowImage;
    if (
      guard === undefined ||
      (guard.publish === undefined && guard.project === undefined)
    ) {
      out[table] = [...tableRows];
      continue;
    }
    const kept: QueryRow[] = [];
    for (const row of tableRows) {
      const projected = projectGuardRow(row, guard, rows, ctx);
      if (projected === null) return null;
      kept.push(projected);
    }
    if (kept.length > 0) out[table] = kept;
  }
  return out;
}
