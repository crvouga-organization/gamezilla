import { describe, expect, test } from 'bun:test';
import {
  field,
  flag,
  items,
  maybeNatural,
  naturals,
} from '@platform/db-indexes-formal-harness/formal-json';
import {
  buildLean,
  leanVectors,
} from '@platform/db-indexes-formal-harness/lean';
import { generateCandidates } from '@platform/db-indexes-shared/candidates';
import { resolveConfig } from '@platform/db-indexes-shared/config';
import {
  compareNarrowestFirst,
  isOwnedRedundant,
  prefixCovers,
  shadowsKeptIndex,
} from '@platform/db-indexes-shared/redundancy';
import { applyRedundancyGate } from '@platform/db-indexes-shared/redundancy-gate';
import {
  keyServes,
  predicateServes,
} from '@platform/db-indexes-shared/schema-coverage';
import {
  type AccessPath,
  asOwnedIndexName,
  type Candidate,
  type IndexInfo,
} from '@platform/db-indexes-shared/types';

type LeanShape = {
  readonly eqs: readonly number[];
  readonly rest: readonly number[];
  readonly pred: number | null;
};

function column(n: number): string {
  return n === 0 ? 'id' : `c${String(n)}`;
}

function predicate(n: number | null): string | null {
  return n === null ? null : `p${String(n)}`;
}

function shapeOf(value: unknown): LeanShape {
  return {
    eqs: naturals(field(value, 'eqs'), 'eqs'),
    rest: naturals(field(value, 'rest'), 'rest'),
    pred: maybeNatural(field(value, 'pred'), 'pred'),
  };
}

function accessPathOf(row: unknown): AccessPath {
  return {
    table: 't',
    equality: naturals(field(row, 'eq'), 'eq').map(column),
    range: naturals(field(row, 'range'), 'range').map(column),
    orderBy: naturals(field(row, 'order'), 'order').map(column),
    selectList: [],
    partialPredicate: null,
  };
}

function typescriptCandidate(path: AccessPath) {
  const { candidates } = generateCandidates(
    { ok: true, tables: ['t'], paths: [path] },
    { queryName: 'q', statementIndex: 0, weight: 1, config: resolveConfig() }
  );
  const found = candidates[0];
  return found === undefined
    ? null
    : {
        key: found.definition.columns.map((c) => c.name),
        equalityColumns: found.equalityColumns,
      };
}

function leanCandidate(value: unknown) {
  if (value === null) return null;
  const shape = shapeOf(value);
  return {
    key: [...shape.eqs, ...shape.rest].map(column),
    equalityColumns: shape.eqs.length,
  };
}

function typescriptServes(row: unknown): boolean {
  const shape = shapeOf(field(row, 'shape'));
  return (
    predicateServes(
      predicate(maybeNatural(field(row, 'pred'), 'pred')),
      predicate(shape.pred)
    ) &&
    keyServes(
      naturals(field(row, 'cols'), 'cols').map(column),
      [...shape.eqs, ...shape.rest].map(column),
      shape.eqs.length
    )
  );
}

function indexOf(
  value: unknown,
  name: string,
  overrides: Partial<IndexInfo> = {}
): IndexInfo {
  return {
    name,
    table: 't',
    columns: naturals(field(value, 'cols'), 'cols').map(column),
    include: [],
    predicate: predicate(maybeNatural(field(value, 'pred'), 'pred')),
    isUnique: false,
    isPrimary: false,
    isValid: true,
    isOwned: true,
    ...overrides,
  };
}

const PRIMARY_KEY = indexOf({ cols: [0], pred: null }, 't_pkey', {
  isUnique: true,
  isPrimary: true,
  isOwned: false,
});

function plannedIndex(value: unknown, id: number): Candidate {
  const name = asOwnedIndexName(`autoidx_t_0000000${String(id)}`);
  const ix = indexOf(value, name);
  return {
    name,
    definition: {
      table: ix.table,
      columns: ix.columns.map((column) => ({ name: column, order: 'asc' })),
      include: [],
      predicate: ix.predicate,
    },
    sourceQuery: 'q',
    sourceStatementIndex: id,
    weight: 1,
  };
}

function typescriptGate(row: unknown): readonly number[] {
  const other = naturals([field(row, 'name')], 'name')[0];
  if (other === undefined) throw new Error('missing index name');
  const planned = [
    plannedIndex(field(row, 'x'), 1),
    plannedIndex(field(row, 'other'), other),
  ];
  const schema = indexOf(field(row, 'keeper'), 'kept', { isOwned: false });
  return applyRedundancyGate(planned, [schema], []).map(
    (ix) => ix.sourceStatementIndex
  );
}

function typescriptRedundant(row: unknown): boolean {
  const x = indexOf(field(row, 'x'), 'leftover_1');
  const other = `leftover_${String(naturals([field(row, 'name')], 'name')[0])}`;
  return isOwnedRedundant(
    x,
    [
      PRIMARY_KEY,
      indexOf(field(row, 'keeper'), 'kept'),
      x,
      indexOf(field(row, 'other'), other),
    ],
    new Set(['kept'])
  );
}

function checkCatalogue(row: unknown): void {
  expect(typescriptGate(row), JSON.stringify(row)).toEqual(
    naturals(field(row, 'kept'), 'kept')
  );
  expect(typescriptRedundant(row), JSON.stringify(row)).toBe(
    flag(field(row, 'redundant'), 'redundant')
  );
}

describe('the TypeScript planner agrees with the proved Lean model', () => {
  const build = buildLean();
  const vectors: unknown = build.ok ? leanVectors() : null;

  test('candidate generation matches on every access path over three columns', () => {
    expect(build.ok, build.output).toBe(true);
    const paths = items(field(vectors, 'paths'), 'paths');
    expect(paths.length).toBe(13 * 40 * 13);
    for (const row of paths) {
      const path = accessPathOf(row);
      expect(typescriptCandidate(path), JSON.stringify(path)).toEqual(
        leanCandidate(field(row, 'candidate'))
      );
    }
  }, 300_000);

  test('index coverage matches on every candidate shape, index and predicate', () => {
    expect(build.ok, build.output).toBe(true);
    const rows = items(field(vectors, 'serves'), 'serves');
    expect(rows.length).toBeGreaterThanOrEqual(12_096);
    for (const row of rows) {
      expect(typescriptServes(row), JSON.stringify(row)).toBe(
        flag(field(row, 'serves'), 'serves')
      );
    }
  }, 300_000);

  test('prefix coverage, visit order and shadowing match on every pair of indexes', () => {
    expect(build.ok, build.output).toBe(true);
    const rows = items(field(vectors, 'pairs'), 'pairs');
    expect(rows.length).toBe((39 * 3) ** 2);
    for (const row of rows) {
      const a = indexOf(field(row, 'a'), 'a');
      const b = indexOf(field(row, 'b'), 'b');
      const actual = {
        covers: prefixCovers(a, b),
        shadows: shadowsKeptIndex(a, [a, b], new Set(['b'])),
      };
      expect(actual, JSON.stringify(row)).toEqual({
        covers: flag(field(row, 'covers'), 'covers'),
        shadows: flag(field(row, 'shadows'), 'shadows'),
      });
      if (compareNarrowestFirst(a, b) <= 0) {
        expect(
          flag(field(row, 'narrower'), 'narrower'),
          JSON.stringify(row)
        ).toBe(true);
      }
    }
  }, 300_000);

  test('the redundancy rule matches on every small catalogue', () => {
    expect(build.ok, build.output).toBe(true);
    const rows = items(field(vectors, 'catalogues'), 'catalogues');
    expect(rows.length).toBe(24 ** 3 * 2);
    for (const row of rows) {
      checkCatalogue(row);
    }
  }, 300_000);
});
