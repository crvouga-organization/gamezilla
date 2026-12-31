import { describe, expect, test } from 'bun:test';
import { lintSchemaEvolution } from '@platform/db-migrations-shared/evolution';
import type { Snapshot } from '@platform/db-schema-shared/types';

const base: Snapshot = {
  tables: { notes: { id: 'text', title: 'text' } },
  retiredColumns: {},
  physicalOverrides: {},
  retiredTables: [],
  indexes: [],
  uniqueIndexes: [],
};

describe('lintSchemaEvolution', () => {
  test('additive changes are clean', () => {
    expect(
      lintSchemaEvolution(base, {
        ...base,
        tables: { notes: { id: 'text', title: 'text', score: 'integer' } },
      })
    ).toEqual([]);
  });
  test('removing a column without a tombstone is an error', () => {
    const diagnostics = lintSchemaEvolution(base, {
      ...base,
      tables: { notes: { id: 'text' } },
    });
    expect(diagnostics.map((d) => d.code)).toContain('EV002');
    expect(diagnostics.every((d) => d.severity === 'error')).toBe(true);
  });
  test('changing a column type is an error', () => {
    expect(
      lintSchemaEvolution(base, {
        ...base,
        tables: { notes: { id: 'text', title: 'integer' } },
      }).map((d) => d.code)
    ).toContain('EV003');
  });
});
