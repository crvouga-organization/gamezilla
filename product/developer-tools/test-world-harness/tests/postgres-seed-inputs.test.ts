import { expect, test } from 'bun:test';
import { harnessPostgresSchemas } from '@product/test-world-harness/postgres-schemas';
import { harnessPostgresSeedSource } from '@product/test-world-harness/postgres-seed-fingerprint';
import { composeHarnessSlices } from '@product/test-world-harness/slices';
import type { Snapshot } from '@platform/db-schema-shared/types';
import { computeHarnessEmulatesPostgresSeedFingerprint } from '@platform/sql-client-harness/boot-harness-emulates-postgres';

const FIXED = {
  name: 'schema-inputs',
  migrate: 'unchanged migration source',
  authSecret: 'unchanged harness secret',
  authSource: 'unchanged auth source',
};
function fingerprint(schemas: readonly Snapshot[]) {
  return computeHarnessEmulatesPostgresSeedFingerprint({
    fingerprintSource: harnessPostgresSeedSource({ ...FIXED, schemas }),
  });
}

function changedDeclarations(
  snapshot: Snapshot,
  table: string
): readonly Snapshot[] {
  const columns = snapshot.tables[table] ?? {};
  return [
    {
      ...snapshot,
      tables: {
        ...snapshot.tables,
        [table]: { ...columns, seed_nullable_column: 'text' },
      },
    },
    { ...snapshot, indexes: [...snapshot.indexes, [table, 'id']] },
    { ...snapshot, uniqueIndexes: [...snapshot.uniqueIndexes, [table, 'id']] },
    {
      ...snapshot,
      physicalOverrides: {
        ...snapshot.physicalOverrides,
        [table]: { id: { postgres: 'text' } },
      },
    },
  ];
}

test('every migrated framework contributes complete declarations to seed compatibility', () => {
  const composition = composeHarnessSlices('schema-inputs', []);
  const snapshots = harnessPostgresSchemas(composition.app).map((entry) =>
    entry.schema.snapshot()
  );
  const tableNames = snapshots.flatMap((snapshot) =>
    Object.keys(snapshot.tables)
  );
  for (const required of [
    'sync_engine_mutations_applied',
    'outbox_events',
    'matchmaking_waiting',
    'kv',
    'entity_store',
    'idp_users',
    'auth_users',
  ])
    expect(tableNames).toContain(required);
  const baseline = fingerprint(snapshots);
  for (const [index, snapshot] of snapshots.entries()) {
    const table = Object.keys(snapshot.tables)[0];
    if (table === undefined)
      throw new Error('A migrated registry must contain tables');
    for (const changed of changedDeclarations(snapshot, table)) {
      const next = snapshots.map((current, at) =>
        at === index ? changed : current
      );
      expect(fingerprint(next)).not.toBe(baseline);
    }
  }
});
