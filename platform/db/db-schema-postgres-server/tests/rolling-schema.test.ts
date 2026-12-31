import { expect, test } from 'bun:test';
import { createEmulatesPostgresTestClient } from '@platform/db-schema-postgres-server/emulates-postgres-test-client';
import { atSchemaRelease } from '@platform/db-schema-postgres-shared/schema-release';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { verifyFreshCopy, verifyRollingCopy } from './rolling-copy';

test('rollback and redeploy preserve migration progress and refuse unmanaged drift', async () => {
  const { sqlClient, close } =
    await createEmulatesPostgresTestClient('rolling_copy');
  try {
    await verifyRollingCopy(sqlClient);
  } finally {
    await close();
  }
}, 60000);

test('a fresh database marks online copy destinations and accepts an old writer', async () => {
  const { sqlClient, close } =
    await createEmulatesPostgresTestClient('fresh_copy');
  try {
    await verifyFreshCopy(sqlClient);
  } finally {
    await close();
  }
});

test('a versioned expansion cannot retire its copy source in the same declaration', () => {
  const rename = registerTables([
    defineTable({
      domain: 'notes',
      name: 'notes',
      columns: { caption: { type: 'text', renamedFrom: 'body' } },
      retiredColumns: [{ name: 'body', type: 'text', note: 'old writer' }],
    }),
  ]);
  expect(() => atSchemaRelease(rename, 2)).toThrow('requires a live source');
});
