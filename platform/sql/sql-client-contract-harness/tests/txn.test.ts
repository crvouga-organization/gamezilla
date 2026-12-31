import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';
import { canonicalizeRows, stableJson } from './canonical-dump';
import { forEachBackendSample } from './for-each-backend';
import {
  arbRowForTable,
  boundRowValues,
  type RowValues,
  renderCount,
  renderCreateTable,
  renderInsert,
  renderSelectAll,
  renderSoftDelete,
  renderUpdate,
} from './program';
import { CONTRACT_FACTORIES } from './registry';
import {
  arbLogicalSchema,
  type LogicalSchema,
  type LogicalTable,
} from './schema';
import { assertWireSafeRows } from './wire-safety';

const arbSchemaWithRows = () =>
  arbLogicalSchema().chain((schema) => {
    const table = present(schema.tables[0], 'schema.tables[0]');
    return fc
      .uniqueArray(arbRowForTable(table), {
        minLength: 3,
        maxLength: 3,
        selector: (row) => row['id'],
      })
      .map(([keep, rolled, update]) => ({
        schema,
        table,
        keep: present(keep, 'initial row'),
        update: present(update, 'patch'),
        rolled: present(rolled, 'second row'),
      }));
  });

type TxnCase = {
  readonly schema: LogicalSchema;
  readonly table: LogicalTable;
  readonly keep: RowValues;
  readonly update: RowValues;
  readonly rolled: RowValues;
};

function expected(table: LogicalTable, rows: RowValues[]): string {
  return stableJson(
    canonicalizeRows(
      rows.map((row) => boundRowValues(table, row)),
      table.columns
    )
  );
}

async function checkRollbackAndCommit({
  schema,
  table,
  keep,
  update,
  rolled,
}: TxnCase): Promise<void> {
  await forEachBackendSample(CONTRACT_FACTORIES, schema, async (backend) => {
    await backend.client.run(renderCreateTable(backend.dialect, table));
    await backend.client.run(renderInsert(table, keep));
    const prepared = backend.client.prepare(renderSelectAll(table));
    const rollback = new Error('rollback');
    await expect(
      backend.client.transaction(async (tx) => {
        await tx.run(renderInsert(table, rolled));
        throw rollback;
      })
    ).rejects.toBe(rollback);
    const afterRollback = await prepared.query();
    assertWireSafeRows(afterRollback, `${backend.name}:rollback`);
    const contents = (
      rows: readonly RowValues[],
      columns: Parameters<typeof canonicalizeRows>[1] = table.columns
    ): string => stableJson(canonicalizeRows(rows, columns, backend.dialect));
    expect(contents(afterRollback)).toBe(expected(table, [keep]));

    await backend.client.transaction(async (tx) => {
      await tx.run(renderInsert(table, rolled));
    });
    const afterCommit = await prepared.query();
    assertWireSafeRows(afterCommit, `${backend.name}:commit`);
    const ordered = [keep, rolled].sort((a, b) =>
      String(a['id']) < String(b['id']) ? -1 : 1
    );
    expect(contents(afterCommit)).toBe(expected(table, ordered));
    const { id: _id, ...patch } = update;
    const deletedAt = '2020-06-01T00:00:00.000Z';
    await backend.client.run(renderUpdate(table, String(keep['id']), patch));
    await backend.client.run(
      renderSoftDelete(table, String(rolled['id']), deletedAt)
    );
    const final = await prepared.query();
    assertWireSafeRows(final, backend.name);
    const columns = [
      ...table.columns,
      { name: 'deleted_at', type: 'timestamp' as const },
    ];
    const model = ordered.map((row) => ({
      ...boundRowValues(table, row === keep ? { ...keep, ...patch } : rolled),
      deleted_at: row === keep ? null : deletedAt,
    }));
    expect(contents(final, columns), backend.name).toBe(
      stableJson(canonicalizeRows(model, columns))
    );
    expect((await backend.client.query(renderCount(table)))[0]?.n).toBe(2);
  });
}

describe('txn.pbt', () => {
  test('prepared reads see rollback, commit, targeted update and soft deletion', async () => {
    await assertProperty(
      'transaction rollback/commit',
      fc.asyncProperty(arbSchemaWithRows(), checkRollbackAndCommit),
      { numRuns: 15 }
    );
  }, 180_000);
});
