import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assertProperty } from '@platform/property-shared/assert-property';
import { encodeSqlDumpCell } from '@platform/sql-client-shared/cell-codec';
import fc from 'fast-check';
import { canonicalizeRows, stableJson } from './canonical-dump';
import { forEachBackendSample } from './for-each-backend';
import {
  arbRowForTable,
  boundRowValues,
  type RowValues,
  renderCreateTable,
  renderInsert,
  renderSelectAll,
} from './program';
import { CONTRACT_FACTORIES } from './registry';
import {
  arbLogicalSchema,
  type LogicalSchema,
  type LogicalTable,
} from './schema';
import { assertWireSafeRows } from './wire-safety';

const arbSchemaAndRow = () =>
  arbLogicalSchema().chain((schema) => {
    const table = present(schema.tables[0], 'schema.tables[0]');
    return arbRowForTable(table).map((row) => ({ schema, table, row }));
  });

type RoundtripCase = {
  readonly schema: LogicalSchema;
  readonly table: LogicalTable;
  readonly row: RowValues;
};

async function checkRoundtrip({
  schema,
  table,
  row,
}: RoundtripCase): Promise<void> {
  const expected = stableJson(
    canonicalizeRows([boundRowValues(table, row)], table.columns)
  );
  const checked: string[] = [];
  await forEachBackendSample(CONTRACT_FACTORIES, schema, async (backend) => {
    await backend.client.run(renderCreateTable(backend.dialect, table));
    await backend.client.run(renderInsert(table, row));
    const rows = await backend.client.query(renderSelectAll(table));
    assertWireSafeRows(rows, `${backend.name}:roundtrip`);
    expect(rows.length).toBe(1);
    const got = canonicalizeRows(rows, table.columns, backend.dialect);
    expect(stableJson(got), backend.name).toBe(expected);
    checked.push(backend.kind);
  });
  expect(checked).toEqual(
    expect.arrayContaining([
      'bun-sqlite',
      'emulates-sqlite',
      'emulates-postgres',
    ])
  );
}

describe('roundtrip', () => {
  test('a JSON string that reads as a number comes back as that string', async () => {
    const table: LogicalTable = {
      name: 't_json_numeric_string',
      columns: [
        { name: 'id', type: 'text' },
        { name: 'doc', type: 'json' },
      ],
    };
    await checkRoundtrip({
      schema: { tables: [table] },
      table,
      row: { id: '00000000-0000-1000-8000-000000000000', doc: '0' },
    });
  });
});

describe('roundtrip.pbt', () => {
  test('SQLite and both emulators agree with the expected bound row', async () => {
    await assertProperty(
      'roundtrip insert/select',
      fc.asyncProperty(arbSchemaAndRow(), checkRoundtrip),
      { numRuns: 40 }
    );
  }, 180_000);
});

test('the dump encoder and comparison oracle preserve special JSON members', () => {
  const text = '{"__proto__":{"owner":"alice"},"constructor":null}';
  const input: unknown = JSON.parse(text);
  const encoded = encodeSqlDumpCell(input);
  expect(JSON.stringify(encoded)).toBe(text);
  expect(Object.getPrototypeOf(Object(encoded))).toBe(Object.prototype);
  expect(stableJson(input)).toBe(text);
});
