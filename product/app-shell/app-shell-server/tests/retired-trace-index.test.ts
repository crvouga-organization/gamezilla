import { expect, test } from 'bun:test';
import { RETIRED_DECLARED_INDEX_NAMES } from '@product/app-shell-server/reconcile-postgres';
import { indexFingerprintName } from '@platform/db-schema-shared/index-fingerprint';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';

test('retires the unused trace index while keeping the mutation lookup index', () => {
  const retired = indexFingerprintName('sync_engine_observability_events', [
    'trace_id',
  ]);
  expect(RETIRED_DECLARED_INDEX_NAMES).toContain(retired);
  const { indexes } = syncEngineServerSchema.snapshot();
  expect(indexes).not.toContainEqual([
    'sync_engine_observability_events',
    'trace_id',
  ]);
  expect(indexes).toContainEqual([
    'sync_engine_observability_events',
    'mutation_id',
  ]);
});
