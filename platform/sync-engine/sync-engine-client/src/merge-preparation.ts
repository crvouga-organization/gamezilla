import { type ActorRef, openActor } from '@platform/actor-shared/actor';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import {
  MAX_SQLITE_VARS,
  type MergeBatch,
  type MergeGroup,
  mergePlan,
} from '@platform/sync-engine-wire-client/merge-plan';
import { prefetchTableColumns } from './merge-upsert';

const BULK_ROWS = 512;
type Planner = ActorRef<MergeBatch, MergeGroup[]>;
const planners = new WeakMap<SqlClient, Planner>();

export function stopMergePreparation(db: SqlClient) {
  planners.get(db)?.stop();
  planners.delete(db);
}

type Prepared = {
  readonly columns: readonly string[];
  readonly groups: MergeGroup[];
};
export type PreparedTables = ReadonlyMap<string, Prepared>;

function matchesPlan(
  groups: readonly MergeGroup[],
  columns: readonly string[],
  expected: number
): boolean {
  let count = 0;
  for (const { cols, chunks } of groups) {
    if (!cols.includes('id') || !cols.every((name) => columns.includes(name)))
      return false;
    for (const chunk of chunks) {
      if (
        !chunk.length ||
        chunk.length > MAX_SQLITE_VARS ||
        chunk.length % cols.length !== 0
      )
        return false;
      count += chunk.length / cols.length;
    }
  }
  return count === expected;
}

export async function prepareBulkMerge(
  db: SqlClient,
  tables: Readonly<Record<string, readonly QueryRow[]>>,
  now: () => Date
): Promise<PreparedTables | undefined> {
  const large = Object.keys(tables).filter(
    (name) => (tables[name]?.length ?? 0) >= BULK_ROWS
  );
  if (!large.length) return;
  try {
    const planner = planners.get(db) ?? openActor(mergePlan);
    if (!planner.remote) {
      planner.stop();
      return;
    }
    planners.set(db, planner);
    const columns = await prefetchTableColumns(db, large);
    const prepared = new Map<string, Prepared>();
    for (const table of large) {
      const localCols = columns.get(table);
      const rows = tables[table];
      if (!localCols?.length || !rows) continue;
      const groups = await planner.ask({
        table,
        rows,
        localCols,
        nowIso: now().toISOString(),
        skipInvalidIds: false,
      });
      if (!matchesPlan(groups, localCols, rows.length))
        throw new Error('Invalid merge plan');
      prepared.set(table, { columns: localCols, groups });
    }
    return prepared;
  } catch {
    stopMergePreparation(db);
    return undefined;
  }
}

type MergeGate = { chain: Promise<void> };
const mergeGates = new WeakMap<object, MergeGate>();

export function mergeGateFor(db: object): MergeGate {
  const existing = mergeGates.get(db);
  if (existing !== undefined) return existing;
  const created: MergeGate = { chain: Promise.resolve() };
  mergeGates.set(db, created);
  return created;
}
