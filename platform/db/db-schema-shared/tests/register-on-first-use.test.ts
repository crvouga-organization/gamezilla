import { expect, test } from 'bun:test';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import {
  indexFingerprintName,
  indexNameFits,
} from '@pkgs/db-schema-root-shared-ts/index-fingerprint';
import {
  registerTables,
  registerTablesOnFirstUse,
} from '@pkgs/db-schema-root-shared-ts/register-tables';

const table = (name: string) =>
  defineTable({
    domain: 'alpha',
    name,
    columns: { a: 'integer' },
    indexes: ['a'],
  });

test('a schema registered on first use is the schema registered at once', () => {
  const tables = [table('alpha'), table('alpha_second')];
  const lazy = registerTablesOnFirstUse(tables);
  expect(lazy.snapshot()).toEqual(registerTables(tables).snapshot());
  expect(lazy._declared).toEqual(registerTables(tables)._declared);
  expect(lazy._declared).toBe(lazy._declared);
});

test('tables are not registered until the schema is read, and are still checked then', () => {
  const lazy = registerTablesOnFirstUse([table('alpha'), table('alpha')]);
  expect(() => lazy.snapshot()).toThrow("duplicate table 'alpha'");
  expect(() => lazy._declared).toThrow("duplicate table 'alpha'");
});

test('an index name is judged by the length its fingerprint would have', () => {
  for (const name of ['a', 'a'.repeat(40), 'a'.repeat(63)])
    expect(indexNameFits(name)).toBe(
      indexFingerprintName(name, ['a']).length <= 63
    );
});
