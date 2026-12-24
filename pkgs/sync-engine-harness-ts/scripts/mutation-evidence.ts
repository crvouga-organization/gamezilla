import { join } from 'node:path';
import {
  type Mutant,
  runMutations,
} from '@pkgs/property-shared-ts/mutation-runner';

export const MUTANTS: readonly Mutant[] = [
  {
    id: 'checkpoint-monotonic-production-ids',
    evidence: /checkpoint-monotonic-per-scope/,
    file: 'pkgs/sync-engine-harness-ts/src/invariant-tracker.ts',
    find: 'if (checkpoint === null || checkpoint.length === 0) continue;',
    replace:
      'if (checkpoint === null || checkpoint.length === 0 || isLegacyWallClockCheckpoint(checkpoint)) continue;',
    test: 'tests/checkpoint-monotonic-scope.test.ts',
  },
  {
    id: 'expired-credentials-wipe-queue',
    evidence: /identity database wipe failed Cannot use a closed database/,
    file: 'pkgs/sync-engine-client-ts/src/create-local-sync-engine.ts',
    find: '  if (state.options.isAuthRevoked(error)) {\n    state.revokePromise',
    replace:
      "  if (state.options.isAuthRevoked(error) || (error instanceof SyncApiAuthError && error.reason === 'expired')) {\n    state.revokePromise",
    test: 'tests/long-offline.property.test.ts',
  },
  {
    id: 'duplicate-mutation-applied-again',
    evidence: /applied [2-9]\d* times:/,
    file: 'pkgs/sync-engine-server-ts/src/replay-mutation-engine.ts',
    find: 'return claimed.length > 0;',
    replace: 'return claimed.length >= 0;',
    test: 'tests/long-offline.property.test.ts',
  },
  {
    id: 'offline-refresh-never-settles',
    evidence: /expect\(settled\)\.toBe\(true\)/,
    file: 'pkgs/sync-engine-client-ts/src/subscription-runtime.ts',
    find: 'return this.running && visible && this.foregrounded && online;',
    replace: 'return this.running && visible && this.foregrounded;',
    test: 'tests/offline-quiet.test.ts',
  },
  {
    id: 'offline-retry-sends-queries',
    evidence: /expect\(queriesSent\)\.toBe\(1\)/,
    file: 'pkgs/sync-engine-client-ts/src/subscription-runtime.ts',
    find: 'if (!this.lifecycle.isOnline()) return;',
    replace: '',
    test: 'tests/offline-quiet.test.ts',
  },
];

runMutations({
  entry: import.meta,
  mutants: MUTANTS,
  flags: [
    '--tsconfig-override',
    join(import.meta.dirname, '../../../tsconfig.json'),
    '--conditions=browser',
    '--conditions=development',
    '--preload',
    '@pkgs/bun-test-solid-client-ts/preload',
  ],
});
