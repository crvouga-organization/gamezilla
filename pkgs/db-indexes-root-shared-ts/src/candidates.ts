import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Config } from './config';
import { assertWithinLimit, LIMITS } from './limits';
import { ownedIndexName } from './naming';
import { isPkServed, orderColumnExtendsIndex } from './schema-coverage';
import type {
  AccessPath,
  Candidate,
  IndexColumn,
  IndexDefinition,
  ParsedStatement,
  SkippedItem,
} from './types';

function colAsc(name: string): IndexColumn {
  assert.ok(name.length > 0, 'column name required');
  return { name, order: 'asc' };
}

function buildKeyColumns(path: AccessPath): IndexColumn[] {
  const cols: IndexColumn[] = [];
  const seen = new Set<string>();
  for (const item of path.equality) {
    const c = present(item, 'path.equality[i]');
    if (seen.has(c)) continue;
    seen.add(c);
    cols.push(colAsc(c));
  }
  for (const item of path.range) {
    const c = present(item, 'path.range[i]');
    if (seen.has(c)) continue;
    seen.add(c);
    cols.push(colAsc(c));
  }
  for (const item of path.orderBy) {
    const c = present(item, 'path.orderBy[i]');
    if (!orderColumnExtendsIndex(c) || seen.has(c)) continue;
    seen.add(c);
    cols.push(colAsc(c));
  }
  assertWithinLimit(cols.length, LIMITS.maxColumnsPerIndex, 'key columns');
  return cols;
}

function coveringInclude(
  path: AccessPath,
  keyCols: readonly IndexColumn[],
  maxInclude: number
): string[] {
  const keySet = new Set(keyCols.map((c) => c.name));
  const include: string[] = [];
  for (const item of path.selectList) {
    const c = present(item, 'path.selectList[i]');
    if (keySet.has(c)) continue;
    if (c === '*') continue;
    include.push(c);
    if (include.length >= maxInclude) break;
  }
  return include;
}

function candidateFromPath(
  path: AccessPath,
  args: {
    readonly queryName: string;
    readonly statementIndex: number;
    readonly weight: number;
    readonly config: Config;
  }
): Candidate | null {
  const columns = buildKeyColumns(path);
  if (columns.length === 0) return null;
  if (isPkServed(path)) return null;

  const include =
    path.selectList.length > 0 &&
    path.selectList.length <= args.config.maxIncludeColumns + columns.length
      ? coveringInclude(path, columns, args.config.maxIncludeColumns)
      : [];

  const def: IndexDefinition = {
    table: path.table,
    columns,
    include,
    predicate: path.partialPredicate,
  };
  const name = ownedIndexName(def);
  return {
    definition: def,
    equalityColumns: new Set(path.equality).size,
    name,
    sourceQuery: args.queryName,
    sourceStatementIndex: args.statementIndex,
    weight: args.weight,
  };
}

export type CandidateGenResult = {
  readonly candidates: readonly Candidate[];
  readonly skipped: readonly SkippedItem[];
};

export function generateCandidates(
  parsed: ParsedStatement,
  args: {
    readonly queryName: string;
    readonly statementIndex: number;
    readonly weight: number;
    readonly config: Config;
  }
): CandidateGenResult {
  const parsedArg: unknown = parsed;
  assert.ok(parsedArg !== undefined, 'parsed required');
  const skipped: SkippedItem[] = [];
  if (!parsed.ok) {
    skipped.push({
      reason: 'parse_failed',
      detail: parsed.reason ?? 'parse failed',
      queryName: args.queryName,
      statementIndex: args.statementIndex,
    });
    return { candidates: [], skipped };
  }
  assertWithinLimit(
    parsed.tables.length,
    LIMITS.maxTablesPerStatement,
    'tables per statement'
  );

  const out: Candidate[] = [];
  const seen = new Set<string>();
  for (const item of parsed.paths) {
    if (out.length >= LIMITS.maxCandidatesPerStatement) break;
    const path = present(item, 'parsed.paths[i]');
    assert.ok(path.table.length > 0, 'path.table required');
    const columns = buildKeyColumns(path);
    const cand = candidateFromPath(path, args);
    if (cand === null) {
      const reason = columns.length === 0 ? 'empty_key' : 'pk_only';
      skipped.push({
        reason,
        detail:
          reason === 'empty_key'
            ? `path on ${path.table} has empty key`
            : `path on ${path.table} is pk-only`,
        queryName: args.queryName,
        statementIndex: args.statementIndex,
      });
      continue;
    }
    if (seen.has(cand.name)) continue;
    seen.add(cand.name);
    out.push(cand);
  }
  assertWithinLimit(
    out.length,
    LIMITS.maxCandidatesPerStatement,
    'candidates per statement'
  );
  return { candidates: out, skipped };
}
