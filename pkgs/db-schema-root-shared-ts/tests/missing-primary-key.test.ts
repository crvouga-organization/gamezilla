import { describe, expect, test } from 'bun:test';
import { uniqueIndexDriftTables } from '@pkgs/db-schema-root-shared-ts/compatibility';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import { indexFingerprintName } from '@pkgs/db-schema-root-shared-ts/index-fingerprint';
import { planClient } from '@pkgs/db-schema-root-shared-ts/plan-client';
import { planServer } from '@pkgs/db-schema-root-shared-ts/plan-server';
import type { IntrospectedTable } from '@pkgs/db-schema-root-shared-ts/types';
import { catalog, declared, table } from './planner-fixtures';

function withoutId(existing: IntrospectedTable): IntrospectedTable {
  return {
    name: existing.name,
    columns: existing.columns.filter((c) => c.name !== 'id'),
  };
}

const schema = declared([
  defineTable({ domain: 'alpha', name: 'alpha', columns: { a: 'text' } }),
]);

describe('an existing table without its primary key column', () => {
  // regression: missing-id-never-converges
  test('the server planner reports drift instead of adding a nullable id', () => {
    const existing = catalog({
      tables: [
        withoutId(table('alpha', 'postgres', [{ name: 'a', type: 'text' }])),
      ],
    });
    const result = planServer(schema, existing);
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected drift');
    expect(
      result.drift.some(
        (d) =>
          d.path === 'alpha.id' &&
          d.message.includes('primary key column is missing')
      )
    ).toBe(true);
  });

  test('the client planner reports drift instead of adding a nullable id', () => {
    const existing = catalog({
      tables: [
        withoutId(table('alpha', 'sqlite', [{ name: 'a', type: 'text' }])),
      ],
    });
    const result = planClient(schema, existing);
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected drift');
    expect(
      result.drift.some(
        (d) =>
          d.path === 'alpha.id' &&
          d.message.includes('primary key column is missing')
      )
    ).toBe(true);
  });
});

for (const dialect of ['postgres', 'sqlite'] as const) {
  const plan = dialect === 'postgres' ? planServer : planClient;
  const valid = table('alpha', dialect, [{ name: 'a', type: 'text' }]);
  test(`${dialect} requires id to be the whole primary key`, () => {
    expect(plan(schema, catalog({ tables: [valid] })).ok).toBe(true);
    for (const name of ['id', 'a']) {
      const columns = valid.columns.map((column) =>
        column.name === name
          ? { ...column, isPrimaryKey: !column.isPrimaryKey, nullable: false }
          : column
      );
      const result = plan(schema, catalog({ tables: [{ ...valid, columns }] }));
      if (result.ok) throw new Error('expected key drift');
      expect(
        result.drift.some(
          (d) =>
            d.path === `alpha.${name}` &&
            d.message.includes('primary key must consist of id alone')
        )
      ).toBe(true);
    }
  });
  test(`${dialect} distinguishes healthy unique keys from namesakes in the cache repair list`, () => {
    const withUnique = declared([
      defineTable({
        domain: 'alpha',
        name: 'alpha',
        columns: { a: 'text' },
        uniqueIndexes: ['a'],
      }),
    ]);
    const current = catalog({ tables: [valid] });
    const key = {
      name: indexFingerprintName('alpha', ['a'], true),
      table: 'alpha',
      columns: ['a'],
      fullUniqueKey: true,
    };
    expect(
      uniqueIndexDriftTables(withUnique, { ...current, indexes: [key] })
    ).toEqual([]);
    for (const mismatch of [
      { table: 'beta' },
      { columns: ['id'] },
      { columns: ['a', 'id'] },
      { invalid: true },
      { fullUniqueKey: false },
    ]) {
      const drifted = { ...current, indexes: [{ ...key, ...mismatch }] };
      expect(uniqueIndexDriftTables(withUnique, drifted)).toEqual(['alpha']);
      expect(plan(withUnique, drifted).ok).toBe(false);
    }
  });
}
