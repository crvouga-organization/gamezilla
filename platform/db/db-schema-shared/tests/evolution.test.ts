import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import type { SchemaViolation } from '@platform/db-schema-shared/schema-evolution';
import {
  assertEvolvable,
  diffSnapshots,
} from '@platform/db-schema-shared/schema-evolution';
import type { Snapshot } from '@platform/db-schema-shared/types';

function snap(input: Partial<Snapshot>): Snapshot {
  return {
    tables: {},
    retiredColumns: {},
    physicalOverrides: {},
    retiredTables: [],
    indexes: [],
    uniqueIndexes: [],
    ...input,
  };
}

function ruleNames(violations: readonly SchemaViolation[]): string[] {
  return violations.map((v) => v.rule);
}

describe('diffSnapshots / assertEvolvable over hand-built snapshots', () => {
  test('removing a table without a tombstone is fatal; with one it passes', () => {
    const prev = snap({ tables: { alpha: { a: 'text' } } });

    const removed = diffSnapshots(prev, snap({}));
    expect(ruleNames(removed)).toEqual(['table-removed']);
    expect(present(removed[0], 'removed[0]').severity).toBe('fatal');
    expect(present(removed[0], 'removed[0]').path).toBe('alpha');
    expect(() => assertEvolvable(prev, snap({}))).toThrow(/table-removed/);

    const tombstoned = snap({
      retiredTables: [{ name: 'alpha', note: 'old clients read alpha' }],
    });
    expect(diffSnapshots(prev, tombstoned)).toEqual([]);
  });

  test('removing a column without a tombstone is fatal; with one it passes', () => {
    const prev = snap({ tables: { alpha: { a: 'text', b: 'text' } } });

    const removed = diffSnapshots(
      prev,
      snap({ tables: { alpha: { a: 'text' } } })
    );
    expect(ruleNames(removed)).toEqual(['column-removed']);
    expect(present(removed[0], 'removed[0]').severity).toBe('fatal');
    expect(present(removed[0], 'removed[0]').path).toBe('alpha.b');

    const tombstoned = snap({
      tables: { alpha: { a: 'text' } },
      retiredColumns: {
        alpha: { b: { type: 'text', note: 'old clients read b' } },
      },
    });
    expect(diffSnapshots(prev, tombstoned)).toEqual([]);
  });

  test('changing a declared column logical type is fatal', () => {
    const prev = snap({ tables: { alpha: { a: 'text' } } });
    const next = snap({ tables: { alpha: { a: 'integer' } } });

    const violations = diffSnapshots(prev, next);
    expect(ruleNames(violations)).toEqual(['column-type-changed']);
    expect(present(violations[0], 'violations[0]').severity).toBe('fatal');
    expect(present(violations[0], 'violations[0]').path).toBe('alpha.a');
    expect(() => assertEvolvable(prev, next)).toThrow(/column-type-changed/);
  });
});

describe('diffSnapshots / assertEvolvable over hand-built snapshots', () => {
  test("changing a tombstone's frozen type is fatal", () => {
    const prev = snap({
      tables: { alpha: { a: 'text' } },
      retiredColumns: { alpha: { b: { type: 'text', note: 'frozen b' } } },
    });
    const next = snap({
      tables: { alpha: { a: 'text' } },
      retiredColumns: { alpha: { b: { type: 'integer', note: 'frozen b' } } },
    });

    const violations = diffSnapshots(prev, next);
    expect(ruleNames(violations)).toEqual(['retired-column-type-changed']);
    expect(present(violations[0], 'violations[0]').severity).toBe('fatal');
    expect(present(violations[0], 'violations[0]').path).toBe('alpha.b');
  });

  test('deleting a pre-existing tombstone is fatal (column and table forms)', () => {
    const prevColumn = snap({
      tables: { alpha: { a: 'text' } },
      retiredColumns: { alpha: { b: { type: 'text', note: 'b' } } },
    });
    const columnRemoved = diffSnapshots(
      prevColumn,
      snap({ tables: { alpha: { a: 'text' } } })
    );
    expect(ruleNames(columnRemoved)).toEqual(['retired-entry-removed']);
    expect(present(columnRemoved[0], 'columnRemoved[0]').severity).toBe(
      'fatal'
    );
    expect(present(columnRemoved[0], 'columnRemoved[0]').path).toBe('alpha.b');

    const prevTable = snap({
      tables: { alpha: { a: 'text' } },
      retiredTables: [{ name: 'beta', note: 'beta' }],
    });
    const tableRemoved = diffSnapshots(
      prevTable,
      snap({ tables: { alpha: { a: 'text' } } })
    );
    expect(ruleNames(tableRemoved)).toEqual(['retired-entry-removed']);
    expect(present(tableRemoved[0], 'tableRemoved[0]').severity).toBe('fatal');
    expect(present(tableRemoved[0], 'tableRemoved[0]').path).toBe('beta');
  });
});

describe('diffSnapshots / assertEvolvable over hand-built snapshots', () => {
  test('a unique index on an existing table is refused', () => {
    const prev = snap({ tables: { alpha: { a: 'text' } } });
    const next = snap({
      tables: { alpha: { a: 'text' } },
      uniqueIndexes: [['alpha', 'a']],
    });

    const violations = diffSnapshots(prev, next);
    expect(ruleNames(violations)).toEqual(['unique-index-added']);
    expect(present(violations[0], 'violations[0]').severity).toBe('fatal');
    expect(() => assertEvolvable(prev, next)).toThrow('unique-index-added');
  });

  test('a unique index on a table created by the same change is accepted', () => {
    const prev = snap({ tables: { alpha: { a: 'text' } } });
    const next = snap({
      tables: { alpha: { a: 'text' }, beta: { b: 'text' } },
      uniqueIndexes: [['beta', 'b']],
    });

    expect(diffSnapshots(prev, next)).toEqual([]);
  });

  test('a new column may introduce a physical override but existing storage stays frozen', () => {
    const prev = snap({ tables: { alpha: { a: 'text' } } });
    const next = snap({
      tables: { alpha: { a: 'text' } },
      physicalOverrides: { alpha: { a: { postgres: 'varchar' } } },
    });

    const violations = diffSnapshots(prev, next);
    expect(ruleNames(violations)).toEqual(['physical-override-added']);
    expect(present(violations[0], 'violations[0]').severity).toBe('fatal');
    expect(() => assertEvolvable(prev, next)).toThrow(
      'physical-override-added'
    );
    expect(() => assertEvolvable(next, prev)).toThrow(
      'physical-override-changed'
    );
    const changed = snap({
      ...next,
      physicalOverrides: { alpha: { a: { postgres: 'text' } } },
    });
    expect(() => assertEvolvable(next, changed)).toThrow(
      'physical-override-changed'
    );
    const warnings = assertEvolvable(snap({}), next);
    expect(ruleNames(warnings)).toEqual(['physical-override-added']);
  });

  test('an identical snapshot throws nothing and returns no warnings', () => {
    const same = snap({
      tables: { alpha: { a: 'text' } },
      retiredColumns: { alpha: { b: { type: 'text', note: 'b' } } },
      retiredTables: [{ name: 'beta', note: 'beta' }],
      uniqueIndexes: [['alpha', 'a']],
      physicalOverrides: { alpha: { a: { postgres: 'varchar' } } },
    });

    expect(() => assertEvolvable(same, same)).not.toThrow();
    expect(assertEvolvable(same, same)).toEqual([]);
  });
});

describe('diffSnapshots / assertEvolvable over hand-built snapshots', () => {
  test('several fatal problems are all reported in one throw', () => {
    const prev = snap({ tables: { alpha: { a: 'text', b: 'text' } } });
    const next = snap({ tables: { alpha: { a: 'integer' } } });

    const rules = new Set(ruleNames(diffSnapshots(prev, next)));
    expect(rules).toEqual(new Set(['column-removed', 'column-type-changed']));

    expect(() => assertEvolvable(prev, next)).toThrow(/column-removed/);
    expect(() => assertEvolvable(prev, next)).toThrow(/column-type-changed/);
  });
});

describe('diffSnapshots / assertEvolvable over registerTables schemas', () => {
  test('table removal: fatal without a retiredTables entry, clean with one', () => {
    const prev = registerTables([
      defineTable({ domain: 'alpha', name: 'alpha', columns: { a: 'text' } }),
      defineTable({ domain: 'beta', name: 'beta', columns: { b: 'text' } }),
    ]);
    const dropped = registerTables([
      defineTable({ domain: 'alpha', name: 'alpha', columns: { a: 'text' } }),
    ]);

    const violations = diffSnapshots(prev.snapshot(), dropped.snapshot());
    expect(ruleNames(violations)).toEqual(['table-removed']);
    expect(() => assertEvolvable(prev.snapshot(), dropped.snapshot())).toThrow(
      /table-removed/
    );

    const tombstoned = registerTables(
      [defineTable({ domain: 'alpha', name: 'alpha', columns: { a: 'text' } })],
      {
        retiredTables: [
          { domain: 'beta', name: 'beta', note: 'old clients read beta' },
        ],
      }
    );
    expect(diffSnapshots(prev.snapshot(), tombstoned.snapshot())).toEqual([]);
  });
});

describe('diffSnapshots / assertEvolvable over registerTables schemas', () => {
  test('column removal: fatal without a retiredColumns entry, clean with one', () => {
    const prev = registerTables([
      defineTable({
        domain: 'alpha',
        name: 'alpha',
        columns: { a: 'text', b: 'text' },
      }),
    ]);
    const dropped = registerTables([
      defineTable({ domain: 'alpha', name: 'alpha', columns: { a: 'text' } }),
    ]);

    const violations = diffSnapshots(prev.snapshot(), dropped.snapshot());
    expect(ruleNames(violations)).toEqual(['column-removed']);
    expect(present(violations[0], 'violations[0]').path).toBe('alpha.b');

    const tombstoned = registerTables([
      defineTable({
        domain: 'alpha',
        name: 'alpha',
        columns: { a: 'text' },
        retiredColumns: [
          { name: 'b', type: 'text', note: 'old clients read b' },
        ],
      }),
    ]);
    expect(diffSnapshots(prev.snapshot(), tombstoned.snapshot())).toEqual([]);
  });

  test('column removal with a mismatched tombstone type is fatal', () => {
    const prev = registerTables([
      defineTable({
        domain: 'alpha',
        name: 'alpha',
        columns: { a: 'text', b: 'text' },
      }),
    ]);
    const wrongTombstone = registerTables([
      defineTable({
        domain: 'alpha',
        name: 'alpha',
        columns: { a: 'text' },
        retiredColumns: [
          { name: 'b', type: 'integer', note: 'wrong frozen type' },
        ],
      }),
    ]);

    const violations = diffSnapshots(
      prev.snapshot(),
      wrongTombstone.snapshot()
    );
    expect(ruleNames(violations)).toEqual(['retired-column-type-changed']);
    expect(() =>
      assertEvolvable(prev.snapshot(), wrongTombstone.snapshot())
    ).toThrow(/retired-column-type-changed/);
  });
});

test('old conflict keys remain available to rolling writers', () => {
  const keys = snap({
    tables: { alpha: { name: 'text' } },
    uniqueIndexes: [['alpha', 'name']],
  });
  expect(() => assertEvolvable(keys, { ...keys, uniqueIndexes: [] })).toThrow(
    'unique-index-removed'
  );
});

test('online expansion, migration and logical retirement require separate releases', () => {
  const base = snap({ tables: { alpha: { old: 'text' } } });
  const copying = snap({
    tables: { alpha: { old: 'text', copy: 'text' } },
    onlineCopies: { alpha: { copy: 'old' } },
  });
  const migrated = snap({ tables: copying.tables });
  const retired = snap({
    tables: { alpha: { copy: 'text' } },
    retiredColumns: { alpha: { old: { type: 'text', note: 'retained' } } },
  });
  expect(assertEvolvable(base, copying)).toEqual([]);
  expect(() => assertEvolvable(migrated, copying)).toThrow(
    'online-source-changed'
  );
  expect(() => assertEvolvable(copying, retired)).toThrow(
    'online-source-retired'
  );
  expect(assertEvolvable(copying, migrated)).toEqual([]);
  expect(assertEvolvable(migrated, retired)).toEqual([]);
});

test('online copies require distinct same-type columns in the live schema', () => {
  for (const onlineFrom of ['missing', 'target', 'number']) {
    expect(() =>
      defineTable({
        domain: 'notes',
        name: 'notes',
        columns: { number: 'integer', target: { type: 'text', onlineFrom } },
      })
    ).toThrow('onlineFrom');
  }
  expect(() =>
    defineTable({
      domain: 'notes',
      name: 'notes',
      columns: {
        body: 'text',
        target: {
          type: 'text',
          onlineFrom: 'body',
          backfill: { from: 'body' },
        },
      },
    })
  ).toThrow('one-shot');
});
