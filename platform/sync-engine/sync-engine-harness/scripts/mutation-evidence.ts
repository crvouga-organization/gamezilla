import { join } from 'node:path';
import {
  type Mutant,
  runMutations,
} from '@platform/property-shared/mutation-runner';

export const MUTANTS: readonly Mutant[] = [
  {
    id: 'checkpoint-monotonic-production-ids',
    evidence: /checkpoint-monotonic-per-scope/,
    file: 'platform/sync-engine/sync-engine-harness/src/invariant-tracker.ts',
    find: 'if (checkpoint === null || checkpoint.length === 0) continue;',
    replace:
      'if (checkpoint === null || checkpoint.length === 0 || isLegacyWallClockCheckpoint(checkpoint)) continue;',
    test: 'tests/checkpoint-monotonic-scope.test.ts',
  },
  {
    id: 'expired-credentials-wipe-queue',
    evidence: /identity database wipe failed Cannot use a closed database/,
    file: 'platform/sync-engine/sync-engine-client/src/create-local-sync-engine.ts',
    find: '  if (state.options.isAuthRevoked(error)) {\n    state.revokePromise',
    replace:
      "  if (state.options.isAuthRevoked(error) || (error instanceof SyncApiAuthError && error.reason === 'expired')) {\n    state.revokePromise",
    test: 'tests/long-offline.property.test.ts',
  },
  {
    id: 'duplicate-mutation-applied-again',
    evidence: /applied [2-9]\d* times:/,
    file: 'platform/sync-engine/sync-engine-server/src/claim-applied-mutation.ts',
    find: 'if (claimed.length > 0) return true;',
    replace: 'if (claimed.length >= 0) return true;',
    test: 'tests/offline-fault-adversary.property.test.ts',
  },
  {
    id: 'offline-refresh-never-settles',
    evidence: /expect\(settled\)\.toBe\(true\)/,
    file: 'platform/sync-engine/sync-engine-client/src/subscription-runtime.ts',
    find: 'const reachable = this.lifecycle.isOnline() && this.demand.isNeeded();',
    replace: 'const reachable = this.demand.isNeeded();',
    test: 'tests/offline-quiet.test.ts',
  },
  {
    id: 'offline-retry-sends-queries',
    evidence: /expect\(queriesSent\)\.toBe\(1\)/,
    file: 'platform/sync-engine/sync-engine-client/src/subscription-runtime.ts',
    find: 'if (needed && !this.lifecycle.isOnline()) return;',
    replace: '',
    test: 'tests/offline-quiet.test.ts',
  },
];

runMutations({
  entry: import.meta,
  mutants: MUTANTS,
  flags: [
    '--tsconfig-override',
    join(import.meta.dirname, '../../../../tsconfig.json'),
    '--conditions=browser',
    '--conditions=development',
    '--preload',
    '@platform/bun-test-solid-client/preload',
  ],
});
