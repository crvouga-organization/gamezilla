import { describe, expect, test } from 'bun:test';
import { BACKFILL_BATCH_ROWS } from '@platform/db-schema-postgres-shared/lock-budget';
import { advanceOnlineCopies } from '@platform/db-schema-postgres-shared/online-backfill';
import { atSchemaRelease } from '@platform/db-schema-postgres-shared/schema-release';
import { NOTES } from './notes-database';
import { COPIED_NOTES, releasableNotes } from './releasable-notes';

const NEXT = atSchemaRelease(COPIED_NOTES, 2);
const EXPANDED = {
  added: [['caption', 'text']],
  tags: { caption: 'db-schema:expand:notes:caption:text:2:body' },
} as const;

function advance(script: Parameters<typeof releasableNotes>[0], schema = NEXT) {
  const { client } = releasableNotes(script);
  return {
    client,
    changed: advanceOnlineCopies(client, client.dbScope, schema),
  };
}

describe('online copies', () => {
  test('a schema without copies never touches the database', async () => {
    const { client, changed } = advance({}, atSchemaRelease(NOTES, 1));
    expect(await changed).toBe(0);
    expect(client.calls).toEqual([]);
  });

  test('one bounded batch fills only empty targets, with short lock and statement limits', async () => {
    const { client, changed } = advance({
      ...EXPANDED,
      copied: [BACKFILL_BATCH_ROWS],
    });
    expect(await changed).toBe(BACKFILL_BATCH_ROWS);
    const [lock, statement, update, ...rest] = client.runCalls;
    expect(lock?.sql).toBe("SET LOCAL lock_timeout = '3000ms'");
    expect(statement?.sql).toBe("SET LOCAL statement_timeout = '10s'");
    expect(update?.sql).toContain('UPDATE notes SET caption = body');
    expect(update?.sql).toContain('caption IS NULL AND body IS NOT NULL');
    expect(update?.sql).toContain('FOR UPDATE SKIP LOCKED');
    expect(update?.values).toEqual([BACKFILL_BATCH_ROWS]);
    expect(rest).toEqual([]);
  });

  test('a batch that changed more rows than its limit fails its transaction', async () => {
    await expect(
      advance({ ...EXPANDED, copied: [BACKFILL_BATCH_ROWS + 1] }).changed
    ).rejects.toThrow('Online copy exceeded its batch limit');
  });
});

const hide = (sql: string, rows: Record<string, unknown>[]) =>
  sql.includes("'table' AS kind") || sql.includes('FROM pg_attribute a')
    ? []
    : rows;
const withTrigger = (sql: string, rows: Record<string, unknown>[]) =>
  sql.includes("'table' AS kind")
    ? [...rows, { kind: 'trigger', table_name: 'notes', name: 'audit' }]
    : rows;
const change =
  (column: string, values: Record<string, unknown>) =>
  (_sql: string, rows: Record<string, unknown>[]) =>
    rows.map((row) =>
      row['column_name'] === column ? { ...row, ...values } : row
    );

const refused: readonly (readonly [
  string,
  Parameters<typeof releasableNotes>[0],
  string,
])[] = [
  [
    'the table is missing',
    { ...EXPANDED, changeRows: hide },
    'Unsafe online copy table notes',
  ],
  [
    'the table has a trigger',
    { ...EXPANDED, changeRows: withTrigger },
    'Unsafe online copy table notes',
  ],
  ['the target is missing', {}, 'No matching expansion for notes.caption'],
  [
    'the target has no marker',
    { added: EXPANDED.added },
    'No matching expansion for notes.caption',
  ],
  [
    'the target belongs to a later release',
    {
      ...EXPANDED,
      tags: { caption: 'db-schema:expand:notes:caption:text:3:body' },
    },
    'No matching expansion for notes.caption',
  ],
  [
    'the target was expanded from another column',
    {
      ...EXPANDED,
      tags: { caption: 'db-schema:expand:notes:caption:text:2:slug' },
    },
    'No matching expansion for notes.caption',
  ],
  [
    'the source is required',
    { ...EXPANDED, changeRows: change('body', { is_nullable: false }) },
    'Unexpected online copy column notes.body',
  ],
  [
    'the source is a primary key',
    { ...EXPANDED, changeRows: change('body', { is_primary_key: true }) },
    'Unexpected online copy column notes.body',
  ],
  [
    'the source has another type',
    {
      ...EXPANDED,
      changeRows: change('body', { data_type: 'bool', udt_name: 'bool' }),
    },
    'Unexpected online copy column notes.body',
  ],
];

describe('an online copy is refused before any write when', () => {
  for (const [name, script, message] of refused)
    test(name, async () => {
      const { client, changed } = advance(script);
      await expect(changed).rejects.toThrow(message);
      expect(client.runCalls).toEqual([]);
    });

  test('the schema has no release', async () => {
    const { client, changed } = advance(EXPANDED, COPIED_NOTES);
    await expect(changed).rejects.toThrow('No matching expansion');
    expect(client.runCalls).toEqual([]);
  });
});
