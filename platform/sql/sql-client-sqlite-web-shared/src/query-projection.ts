import { assert } from '@platform/assert-shared/singleton';
import { isEqual } from '@platform/equal-shared/is-equal';
import type {
  ProjectedQuery,
  ProjectionResult,
  WatchPatch,
} from '@platform/sql-client-shared/query-projection';
import { hashQueryTables } from '@platform/sync-engine-shared/canonical';
import type { SqlWire } from './rpc';

type Row = Record<string, unknown>;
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

function diff(base: string, previous: readonly Row[], rows: Row[]): WatchPatch {
  const changes: [number, Row | number][] = [];
  let ids: Map<unknown, number> | undefined;
  for (const [i, row] of rows.entries()) {
    if (sameRow(previous[i], row)) continue;
    const id = row['id'];
    let from: number | undefined;
    if (id !== undefined && previous[i]?.['id'] !== id) {
      if (ids === undefined) {
        ids = new Map();
        for (const [index, old] of previous.entries())
          ids.set(old['id'], index);
      }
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
  const limited: Record<string, Row[]> = Object.create(null);
  let remaining = limit;
  for (const [name, statement] of tables) {
    const rows = await read(statement);
    if (rows.length > remaining)
      rows.length = Math.max(0, Math.trunc(remaining));
    limited[name] = rows;
    remaining -= rows.length;
  }
  return hashQueryTables(limited);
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

  async run(query: ProjectedQuery, read: Read): Promise<ProjectionResult> {
    const p = query.projection;
    if (p.kind === 'hash') return hashScope(p.tables, p.limit, read);
    if (p.kind === 'forget') {
      this.take(p.base);
      return null;
    }
    const rows = await read(query);
    const previous = p.base === null ? undefined : this.take(p.base);
    this.retain(p.version, rows);
    if (previous === undefined || p.base === null) return rows;
    return diff(p.base, previous, rows);
  }
}
