import { describe, expect, test } from 'bun:test';
import { readPostgresCatalog } from '@platform/db-schema-postgres-shared/catalog';
import {
  deliverySession,
  expandDeclaredTables,
  requiresAdditiveDelivery,
} from '@platform/db-schema-postgres-shared/delivery';
import { provisionPrincipals } from '@platform/db-schema-postgres-shared/emit';
import { atSchemaRelease } from '@platform/db-schema-postgres-shared/schema-release';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { createRecordingSqlClient } from '@platform/db-schema-shared/fake-sql-client';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import type {
  DeclaredColumn,
  IntrospectedCatalog,
} from '@platform/db-schema-shared/types';
import type { Sql } from '@platform/sql-shared/sql';
import { NOTES, scriptedRows } from './notes-database';
import { releasableNotes } from './releasable-notes';

const EMPTY: IntrospectedCatalog = {
  tables: new Map(),
  indexes: [],
  allTableNames: new Set(),
};

function notesWith(
  columns: Record<string, DeclaredColumn['type'] | DeclaredColumn>
) {
  return atSchemaRelease(
    registerTables([
      defineTable({
        domain: 'notes',
        name: 'notes',
        columns: { body: 'text', slug: 'text', ...columns },
      }),
    ]),
    2
  )._declared;
}

async function existingNotes(
  script: Parameters<typeof releasableNotes>[0] = {}
) {
  const { client } = releasableNotes(script);
  return readPostgresCatalog(client, NOTES._declared);
}

function rowClient(answer: (sql: string) => readonly unknown[]) {
  return createRecordingSqlClient({
    async query<T extends Record<string, unknown>>({ sql }: Sql<T>) {
      return scriptedRows<T>(answer(sql));
    },
  });
}

describe('additive delivery', () => {
  test('tables that already match need no statement', async () => {
    const client = createRecordingSqlClient();
    expect(
      await expandDeclaredTables(client, NOTES._declared, await existingNotes())
    ).toBe(false);
    expect(client.calls).toEqual([]);
  });

  test('a new table is created through the delivery function, sources before copies', async () => {
    const schema = registerTables([
      defineTable({
        domain: 'notes',
        name: 'notes',
        columns: {
          caption: { type: 'text', onlineFrom: 'body' },
          body: 'text',
        },
        uniqueIndexes: ['body'],
      }),
    ]);
    const client = createRecordingSqlClient();
    expect(
      await expandDeclaredTables(
        client,
        atSchemaRelease(schema, 2)._declared,
        EMPTY
      )
    ).toBe(true);
    expect(client.calls).toHaveLength(1);
    const [call] = client.calls;
    expect(call?.sql).toContain('delivery_api.create_table(');
    const [table, columns, keys] = call?.values ?? [];
    expect(table).toBe('notes');
    expect(JSON.parse(String(columns))).toEqual([
      { name: 'body', type: 'text', release: 2 },
      { name: 'caption', type: 'text', release: 2, source: 'body' },
    ]);
    expect(JSON.parse(String(keys))).toEqual([
      expect.objectContaining({
        kind: 'create_unique_index',
        table: 'notes',
        columns: ['body'],
      }),
    ]);
  });
});

describe('a delivered column', () => {
  test('new columns carry their release, copy source and constant initial value', async () => {
    const client = createRecordingSqlClient();
    await expandDeclaredTables(
      client,
      notesWith({
        caption: { type: 'text', onlineFrom: 'body' },
        pinned: { type: 'boolean', backfill: { sql: 'false' } },
      }),
      await existingNotes()
    );
    expect(
      client.calls.every(({ sql }) => sql.includes('delivery_api.add_column('))
    ).toBe(true);
    expect(
      client.calls.map(({ values }) => JSON.parse(String(values[1])))
    ).toEqual([
      {
        name: 'caption',
        type: 'text',
        release: 2,
        source: 'body',
        initial: null,
      },
      { name: 'pinned', type: 'boolean', release: 2, initial: false },
    ]);
  });
});

describe('a delivered backfill', () => {
  test('a computed backfill counts rows under a lock, then fills them in range', async () => {
    let pages = 0;
    const client = rowClient((sql) => {
      if (sql.includes('count(*)')) return [{ n: 2 }];
      if (!sql.startsWith('SELECT id FROM notes')) return [];
      pages += 1;
      return pages === 1 ? [{ id: 'a' }, { id: 'b' }] : [];
    });
    await expandDeclaredTables(
      client,
      notesWith({ caption: { type: 'text', backfill: { from: 'body' } } }),
      await existingNotes()
    );
    expect(client.runCalls.map(({ sql }) => sql)).toEqual([
      'LOCK TABLE notes IN SHARE ROW EXCLUSIVE MODE',
      expect.stringContaining('delivery_api.add_column('),
      expect.stringContaining('UPDATE notes SET caption = "body"'),
    ]);
    expect(client.runCalls.at(-1)?.values).toEqual(['a', 'b']);
  });

  test('a computed backfill of too many rows is refused before the column is added', async () => {
    const client = rowClient(() => [{ n: 10_001 }]);
    await expect(
      expandDeclaredTables(
        client,
        notesWith({ caption: { type: 'text', backfill: { from: 'body' } } }),
        await existingNotes()
      )
    ).rejects.toThrow('has more than 10000 rows');
    expect(client.runCalls).toHaveLength(1);
  });
});

describe('delivery refuses', () => {
  test('a change to an existing column is refused before any statement', async () => {
    const client = createRecordingSqlClient();
    const required = await existingNotes({
      changeRows: (_sql, rows) =>
        rows.map((row) =>
          row['column_name'] === 'body' ? { ...row, is_nullable: false } : row
        ),
    });
    await expect(
      expandDeclaredTables(client, NOTES._declared, required)
    ).rejects.toThrow(
      'Delivery cannot change existing constraints or column definitions: drop_not_null'
    );
    expect(client.calls).toEqual([]);
  });

  test('drift is reported with its column and nothing runs', async () => {
    const client = createRecordingSqlClient();
    await expect(
      expandDeclaredTables(
        client,
        NOTES._declared,
        await existingNotes({ added: [['stray', 'text']] })
      )
    ).rejects.toThrow(/notes\.stray: .*not declared/);
    expect(client.calls).toEqual([]);
  });
});

describe('delivery session', () => {
  const session = (principal: string | null, installed: boolean) =>
    rowClient(() => [{ principal, installed }]);

  test('additive delivery is required exactly when it is installed', async () => {
    expect(await requiresAdditiveDelivery(session('delivery', true))).toBe(
      true
    );
    expect(await requiresAdditiveDelivery(session('owner', true))).toBe(true);
    expect(await requiresAdditiveDelivery(session('owner', false))).toBe(false);
  });

  test('the delivery principal cannot fall back to direct changes', async () => {
    await expect(
      requiresAdditiveDelivery(session('delivery', false))
    ).rejects.toThrow('have not been provisioned');
  });

  test('an unidentified session is refused', async () => {
    await expect(deliverySession(rowClient(() => []))).rejects.toThrow(
      'Unable to identify the database principal'
    );
  });
});

test('provisioning replaces the principals and passes role names as values', () => {
  const statements = provisionPrincipals({
    runtime: 'app_runtime',
    delivery: 'app_delivery',
  });
  expect(statements.map(({ sql }) => sql.split(' ', 2).join(' '))).toEqual([
    'CREATE TABLE',
    'REVOKE ALL',
    'DELETE FROM',
    'INSERT INTO',
  ]);
  expect(statements[3].values).toEqual(['app_runtime', 'app_delivery']);
  expect(statements[3].sql).not.toContain('app_runtime');
});

describe('the history redaction trigger', () => {
  const redacted = (trusted: readonly string[]) =>
    existingNotes({
      changeRows: (sql, rows) => {
        if (sql.includes("proc.proname='redact_history'"))
          return trusted.map((table_name) => ({ table_name }));
        return sql.includes("'table' AS kind")
          ? [
              ...rows,
              { kind: 'trigger', table_name: 'notes', name: 'delivery_redact' },
            ]
          : rows;
      },
    });

  test('is accepted only when delivery owns its definition', async () => {
    const hazards = async (trusted: readonly string[]) =>
      (await redacted(trusted)).tables.get('notes')?.hazards ?? [];
    expect(await hazards(['notes'])).toEqual([]);
    expect(await hazards([])).toEqual([
      { kind: 'trigger', name: 'delivery_redact' },
    ]);
  });
});
