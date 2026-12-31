import type { KvImplPostgres } from '@platform/kv-postgres-shared/impl-postgres';

export type ReleaseKvKey = Parameters<KvImplPostgres['get']>[0];

const REGISTERED_RELEASE_KEYS: ReadonlySet<string> = new Set([
  'release/data-sequence',
  'release/failed-export-cleanup',
  'release/failed-export-cleanup-queued',
  'release/sequence',
  'release/index-reconcile',
  'release/index-fingerprint',
  'release/index-at',
  'release/schema-reconcile',
  'release/schema-fingerprint',
  'release/schema-mode',
  'release/pg-stat-statements-reset',
  'release/pg-stat-statements-reset-done',
]);

function isRegisteredReleaseKey(raw: string): raw is ReleaseKvKey {
  return REGISTERED_RELEASE_KEYS.has(raw);
}

export function releaseKvKey(raw: string): ReleaseKvKey {
  if (isRegisteredReleaseKey(raw)) return raw;
  throw new Error(`release KV key is not registered: ${raw}`);
}
