import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { ensureFrameworkSchema } from '@platform/sync-engine-snapshots-client/local-schema';

const notes = defineTable({
  domain: 'rebase',
  name: 'rebase_notes',
  columns: {
    body: 'text',
  },
});
const notesSchema = registerTables([notes]);

export const saveNote = defineMutation({
  name: 'saveRebaseNote',
  args: {
    '~standard': {
      version: 1 as const,
      vendor: 'test',
      validate: (value: unknown) => {
        if (
          typeof value === 'object' &&
          value !== null &&
          'id' in value &&
          'body' in value &&
          typeof value.id === 'string' &&
          typeof value.body === 'string'
        ) {
          return { value: { id: value.id, body: value.body } };
        }
        return { issues: [{ message: 'invalid args' }] };
      },
    },
  },
  async run({ tx }, args) {
    await tx.run(sql`
      INSERT INTO rebase_notes (id, body)
      VALUES (${args.id}, ${args.body})
      ON CONFLICT (id) DO UPDATE SET body = excluded.body
    `);
  },
});

export async function openFixture() {
  const raw = SqlClientImplEmulatesSqlite.open();
  await raw.connect();
  await ensureFrameworkSchema(raw);
  await reconcileSqliteSchema(raw, notesSchema);
  let seq = 0;
  const createId = () =>
    `00000000-0000-4000-8000-${(++seq).toString(16).padStart(12, '0')}`;
  const env = {
    actorId: 'alice',
    accountId: 'alice',
    deviceId: 'device-1',
    isAnon: false,
    now: () => new Date('2026-12-16T00:00:00.000Z'),
    createId,
  };
  return { raw, env, createId };
}
