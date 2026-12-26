import { assert } from '@platform/assert-shared/singleton';
import { isEqual } from '@platform/equal-shared/is-equal';
import type {
  ProjectedQuery,
  ProjectionResult,
  WatchPatch,
  WatchProgram,
} from '@platform/sql-client-shared/interface';
import { applyHardLimit } from '@platform/sync-engine-shared/apply-hard-limit';
import { hashQueryTables } from '@platform/sync-engine-shared/canonical';
import type { SqlWire } from './rpc';

type Row = Record<string, unknown>;
type MapRow = (row: Readonly<Row>) => Row;
export type LoadWatchProgram = (
  program: WatchProgram
) => Promise<MapRow | undefined>;
type Read = (sql: SqlWire) => Promise<Row[]>;
const MAX_SNAPSHOTS = 64;
const MAX_ROWS = 32768;

function sameRow(left: Row | undefined, right: Row): boolean {
  if (left === undefined) return false;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  for (const key of keys) {
    if (!Object.hasOwn(right, key)) return false;
    if (!Object.is(left[key], right[key]) && !isEqual(left[key], right[key]))
      return false;
  }
  return true;
}

function rowPositions(rows: readonly Row[]): Map<unknown, number> {
  const ids = new Map<unknown, number>();
  for (const [index, row] of rows.entries()) ids.set(row['id'], index);
  return ids;
}

function diff(base: string, previous: readonly Row[], rows: Row[]): WatchPatch {
  const changes: [number, Row | number][] = [];
  let ids: Map<unknown, number> | undefined;
  for (const [i, row] of rows.entries()) {
    if (sameRow(previous[i], row)) continue;
    const id = row['id'];
    let from: number | undefined;
    if (id !== undefined && previous[i]?.['id'] !== id) {
      ids ??= rowPositions(previous);
      from = ids.get(id);
    }
    changes.push([
      i,
      from !== undefined && sameRow(previous[from], row) ? from : row,
    ]);
  }
  return { base, length: rows.length, changes };
}

async function hashScope(
  tables: readonly (readonly [string, SqlWire])[],
  limit: number,
  read: Read
): Promise<string> {
  const results: Record<string, Row[]> = Object.create(null);
  for (const [name, statement] of tables) results[name] = await read(statement);
  return hashQueryTables(applyHardLimit(results, limit));
}

async function projectResult(
  result: WatchPatch | Row[],
  program: WatchProgram | undefined,
  load: LoadWatchProgram | undefined
): Promise<WatchPatch | Row[]> {
  if (!program || !load) return result;
  if (Array.isArray(result) ? !result.length : !result.changes.length)
    return result;
  try {
    const project = await load(program);
    if (!project) return result;
    if (Array.isArray(result)) return result.map(project);
    return {
      ...result,
      changes: result.changes.map(
        ([index, value]) =>
          [index, typeof value === 'number' ? value : project(value)] as const
      ),
    };
  } catch {
    return result;
  }
}

export class QueryProjections {
  private readonly snapshots = new Map<string, Row[]>();
  private count = 0;

  clear(): void {
    this.snapshots.clear();
    this.count = 0;
    assert.equals(
      this.snapshots.size,
      0,
      'database reset must discard all watch versions'
    );
  }

  private take(version: string): Row[] | undefined {
    const rows = this.snapshots.get(version);
    if (rows !== undefined) {
      this.count -= rows.length;
      this.snapshots.delete(version);
    }
    assert.nonNegativeInteger(
      this.count,
      'released rows cannot exceed the watch cache size'
    );
    return rows;
  }

  private retain(version: string, rows: Row[]): void {
    if (rows.length > MAX_ROWS) return;
    this.take(version);
    for (const key of this.snapshots.keys()) {
      if (
        this.count + rows.length <= MAX_ROWS &&
        this.snapshots.size < MAX_SNAPSHOTS
      )
        break;
      this.take(key);
    }
    this.count += rows.length;
    this.snapshots.set(version, rows);
    assert.ok(
      this.count <= MAX_ROWS && this.snapshots.size <= MAX_SNAPSHOTS,
      'retained watch results must stay within the worker cache budget'
    );
  }

  async run(
    query: ProjectedQuery,
    read: Read,
    load?: LoadWatchProgram
  ): Promise<ProjectionResult> {
    const p = query.projection;
    if (p.kind === 'hash') return hashScope(p.tables, p.limit, read);
    if (p.kind === 'forget') {
      this.take(p.base);
      return null;
    }
    const rows = await read(query);
    const previous = p.base === null ? undefined : this.take(p.base);
    this.retain(p.version, rows);
    const output =
      previous === undefined || p.base === null
        ? rows
        : diff(p.base, previous, rows);
    return projectResult(output, p.program, load);
  }
}
