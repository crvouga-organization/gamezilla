import { expect, test } from 'bun:test';
import { RETIRED_DECLARED_INDEX_NAMES } from '@product/app-shell-server/reconcile-postgres';
import { indexFingerprintName } from '@platform/db-schema-shared/index-fingerprint';
import { outboxSchema } from '@platform/outbox-shared/tables';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';

const UNREAD_INDEXES: readonly (readonly [string, readonly string[]])[] = [
  ['outbox_events', ['type', 'created_at']],
  ['sync_engine_observability_events', ['session_id']],
  ['sync_engine_observability_events', ['user_id']],
  ['sync_engine_observability_events', ['device_id']],
  ['sync_engine_observability_events', ['build_sha']],
];

// regression: database-hygiene-unread-declared-indexes
test('retires the large indexes that no query reads', () => {
  const declared = [
    ...outboxSchema.snapshot().indexes,
    ...syncEngineServerSchema.snapshot().indexes,
  ];
  for (const [table, columns] of UNREAD_INDEXES) {
    expect(RETIRED_DECLARED_INDEX_NAMES).toContain(
      indexFingerprintName(table, columns)
    );
    expect(declared).not.toContainEqual([table, ...columns]);
  }
  expect(declared).toContainEqual([
    'sync_engine_observability_events',
    'mutation_id',
  ]);
  expect(declared).toContainEqual(['outbox_events', 'created_at']);
});
