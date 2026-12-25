import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/db-indexes-root-harness-ts/clock';
import {
  HARNESS_STATS_EPOCH,
  HarnessDb,
  type HarnessDbOptions,
} from '@pkgs/db-indexes-root-harness-ts/db';
import { fingerprintSql } from '@pkgs/db-indexes-root-shared-ts/fingerprint';
import { reconcileIndexes } from '@pkgs/db-indexes-root-shared-ts/reconcile';
import type {
  AccessPath,
  IndexInfo,
  OwnedMeta,
  ReconcileReport,
  WorkloadManifest,
} from '@pkgs/db-indexes-root-shared-ts/types';
import { asOwnedIndexName } from '@pkgs/db-indexes-root-shared-ts/types';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import fc from 'fast-check';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = 100 * DAY_MS;
const COLUMNS = ['id', 'a', 'b', 'c'] as const;
const PREDICATES = [null, 'deleted_at IS NULL'] as const;
const CONFIG = {
  minTableRows: 1,
  maxBuildsPerRun: 16,
  maxIndexesPerTable: 16,
};

type Leftover = {
  readonly columns: readonly string[];
  readonly predicate: string | null;
  readonly retiringDays: number | null;
  readonly used: boolean;
};

const columnList = (max: number, min = 0) =>
  fc.uniqueArray(fc.constantFrom(...COLUMNS), {
    minLength: min,
    maxLength: max,
  });

const accessPath: fc.Arbitrary<AccessPath> = fc.record({
  table: fc.constant('notes'),
  equality: columnList(2),
  range: columnList(1),
  orderBy: columnList(1),
  selectList: columnList(1),
  partialPredicate: fc.constantFrom(...PREDICATES),
});

const leftover: fc.Arbitrary<Leftover> = fc.record({
  columns: columnList(3, 1),
  predicate: fc.constantFrom(...PREDICATES),
  retiringDays: fc.constantFrom(null, 1, 40),
  used: fc.boolean(),
});

const situation = fc.record({
  paths: fc.array(accessPath, { maxLength: 6 }),
  declared: fc.array(columnList(2, 1), { maxLength: 2 }),
  leftovers: fc.array(leftover, { maxLength: 8 }),
});

function index(
  overrides: Partial<IndexInfo> & Pick<IndexInfo, 'name' | 'columns'>
): IndexInfo {
  return {
    table: 'notes',
    include: [],
    predicate: null,
    isUnique: false,
    isPrimary: false,
    isValid: true,
    isOwned: false,
    ...overrides,
  };
}

function leftoverName(position: number) {
  return asOwnedIndexName(
    `autoidx_notes_${position.toString(16).padStart(8, '0')}`
  );
}

function covers(cover: IndexInfo, columns: readonly string[], ix: IndexInfo) {
  return (
    (cover.predicate === null || cover.predicate === ix.predicate) &&
    columns.length <= cover.columns.length &&
    columns.every((column, i) => cover.columns[i] === column)
  );
}

function startsWith(ix: IndexInfo, kept: IndexInfo): boolean {
  return (
    (kept.predicate === null || kept.predicate === ix.predicate) &&
    kept.columns.every((column, i) => ix.columns[i] === column)
  );
}

function beforeId(columns: readonly string[]): readonly string[] {
  const at = columns.indexOf('id');
  return at === -1 ? columns : columns.slice(0, at);
}

class PathDb extends HarnessDb {
  constructor(
    private readonly paths: readonly AccessPath[],
    options: HarnessDbOptions
  ) {
    super(options);
  }

  override parseStatement(sql: string) {
    const path = this.paths[Number(sql.slice('SELECT '.length))];
    if (path === undefined) throw new Error(`unknown statement ${sql}`);
    return { ok: true, tables: [path.table], paths: [path] };
  }
}

function manifestFor(paths: readonly AccessPath[]): WorkloadManifest {
  return {
    version: 1,
    queries: paths.map((_, i) => {
      const sql = `SELECT ${String(i)}`;
      return {
        name: `q${String(i)}`,
        hydrates: [],
        statements: [
          { index: 0, sql, fingerprint: fingerprintSql(sql), weight: 1 },
        ],
      };
    }),
  };
}

function retiringMetas(leftovers: readonly Leftover[]): OwnedMeta[] {
  return leftovers.flatMap((entry, i): OwnedMeta[] =>
    entry.retiringDays === null
      ? []
      : [
          {
            name: leftoverName(i),
            deprecatedAt: NOW - entry.retiringDays * DAY_MS,
            usageAtDeprecation: 5,
            usageEpoch: HARNESS_STATS_EPOCH,
            payload: '{}',
          },
        ]
  );
}

function start(input: {
  readonly paths: readonly AccessPath[];
  readonly declared: readonly (readonly string[])[];
  readonly leftovers: readonly Leftover[];
}) {
  const clock = createHarnessClock(NOW);
  const foreign = [
    index({
      name: 'notes_pkey',
      columns: ['id'],
      isUnique: true,
      isPrimary: true,
    }),
    ...input.declared.map((columns, i) =>
      index({ name: `ix_notes_${String(i)}`, columns })
    ),
  ];
  const owned = input.leftovers.map((entry, i) =>
    index({
      name: leftoverName(i),
      columns: entry.columns,
      predicate: entry.predicate,
      isOwned: true,
    })
  );
  const db = new PathDb(input.paths, {
    clock,
    tables: [{ name: 'notes', estimatedRows: 50_000 }],
    indexes: [
      ...foreign.map((info) => ({ info, scans: 0 })),
      ...owned.map((info, i) => ({
        info,
        scans: input.leftovers[i]?.used === true ? 9 : 5,
      })),
    ],
    metas: retiringMetas(input.leftovers),
  });
  const run = (): Promise<ReconcileReport> =>
    reconcileIndexes({
      leaseOwner: 'leftover-reconciler',
      manifest: manifestFor(input.paths),
      db,
      clock,
      config: CONFIG,
      deadlineMs: 3_600_000,
    });
  return { clock, db, foreign, owned, run };
}

function redundantOwned(indexes: readonly IndexInfo[]): string[] {
  return indexes
    .filter((ix) => ix.isOwned)
    .filter(
      (ix) =>
        ix.columns[0] === 'id' ||
        indexes.some(
          (other) => other.name !== ix.name && covers(other, ix.columns, ix)
        )
    )
    .map((ix) => `${ix.name}(${ix.columns.join(',')})`);
}

test('one run leaves no owned index that another index or the primary key already covers', async () => {
  await assertProperty(
    'autoidx settled catalogue',
    fc.asyncProperty(situation, async (input) => {
      const { db, foreign, run } = start(input);
      const report = await run();
      const after = await db.introspectIndexes();
      expect(redundantOwned(after)).toEqual([]);
      expect(after.filter((ix) => !ix.isOwned)).toEqual(
        [...foreign].sort((a, b) => (a.name < b.name ? -1 : 1))
      );
      const names = new Set(after.map((ix) => ix.name));
      expect(
        report.plan.desired.filter((want) => !names.has(want.name))
      ).toEqual([]);
      expect((await run()).plan.actions).toEqual([]);
    })
  );
});

test('a used leftover is dropped only when a surviving index covers it or its window ended beside a kept index', async () => {
  await assertProperty(
    'autoidx leftover use',
    fc.asyncProperty(situation, async (input) => {
      const { db, owned, run } = start(input);
      const report = await run();
      const after = await db.introspectIndexes();
      const kept = new Set<string>(
        report.plan.desired.map((want) => want.name)
      );
      const names = new Set(after.map((ix) => ix.name));
      for (const [i, ix] of owned.entries()) {
        const entry = input.leftovers[i];
        if (entry?.used !== true || names.has(ix.name)) continue;
        const useful = beforeId(ix.columns);
        const keepers = after.filter(
          (other) => !other.isOwned || kept.has(other.name)
        );
        const covered =
          useful.length === 0 ||
          after.some((other) => covers(other, useful, ix));
        const shadowed =
          entry.retiringDays === 40 &&
          keepers.some((other) => startsWith(ix, other));
        expect(covered || shadowed, JSON.stringify(ix)).toBe(true);
      }
    })
  );
});

test('use of a narrow leftover restarts the window of the wide leftover that replaces it', async () => {
  const { clock, db, run } = start({
    paths: [],
    declared: [],
    leftovers: [
      { columns: ['a'], predicate: null, retiringDays: 40, used: true },
      { columns: ['a', 'b'], predicate: null, retiringDays: 40, used: false },
    ],
  });
  await run();
  expect(db.getOwnedIndexNames()).toEqual([leftoverName(1)]);
  clock.advance(29 * DAY_MS);
  await run();
  expect(db.getOwnedIndexNames()).toEqual([leftoverName(1)]);
  clock.advance(DAY_MS);
  await run();
  expect(db.getOwnedIndexNames()).toEqual([]);
});

test('constant use of a wide leftover never outlives the window beside the kept index it starts with', async () => {
  const { clock, db, run } = start({
    paths: [],
    declared: [['a']],
    leftovers: [
      { columns: ['a', 'b'], predicate: null, retiringDays: null, used: true },
    ],
  });
  for (let day = 0; day < 30; day++) {
    await run();
    expect(db.getOwnedIndexNames()).toEqual([leftoverName(0)]);
    db.bumpScans(leftoverName(0), 100);
    clock.advance(DAY_MS);
  }
  await run();
  expect(db.getOwnedIndexNames()).toEqual([]);
});

test('a quiet window leaves only the indexes the workload needs', async () => {
  await assertProperty(
    'autoidx converged catalogue',
    fc.asyncProperty(situation, async (input) => {
      const { clock, db, run } = start(input);
      await run();
      clock.advance(31 * DAY_MS);
      const report = await run();
      expect(db.getOwnedIndexNames().sort()).toEqual(
        report.plan.desired.map((want): string => want.name).sort()
      );
    })
  );
});
