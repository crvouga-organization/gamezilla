import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { verifySchemaHistory } from '../scripts/verify-schema-evolution';

const notes = registerTables([
  defineTable({
    domain: 'notes',
    name: 'notes',
    columns: { body: 'text' },
  }),
]).snapshot();
const initial = { release: 1, snapshot: notes };
const empty = registerTables([]).snapshot();

test('a reverted intermediate breaking change still fails the scheduled schema comparison', () => {
  expect(() =>
    verifySchemaHistory([
      initial,
      { release: 2, snapshot: empty },
      { release: 3, snapshot: notes },
    ])
  ).toThrow('table-removed');
});

test('schema versions can repeat only when unchanged and can never go backwards', () => {
  expect(() => verifySchemaHistory([initial, initial])).not.toThrow();
  expect(() =>
    verifySchemaHistory([{ release: 1, snapshot: empty }, initial])
  ).toThrow('advance');
  expect(() =>
    verifySchemaHistory([{ release: 2, snapshot: notes }, initial])
  ).toThrow('advance');
});
