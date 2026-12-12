// @io-wall-ok filesystem process environment

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Mutant = {
  readonly id: string;
  readonly evidence: RegExp;
  readonly file: string;
  readonly find: string;
  readonly replace: string;
  readonly test: string;
};

const REPO = join(import.meta.dirname, '../../..');
const PACKAGE = join(REPO, 'pkgs/sync-engine-harness-ts');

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
    file: 'pkgs/sync-engine-server-ts/src/replay-mutation.ts',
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
];

function installMutation(id: string): void {
  const mutant = MUTANTS.find((item) => item.id === id);
  if (!mutant) throw new Error('Unknown mutation ' + id);
  const target = join(REPO, mutant.file);
  const source = readFileSync(target, 'utf8');
  if (source.split(mutant.find).length !== 2)
    throw new Error('Expected exactly one mutation site in ' + target);
  Bun.plugin({
    name: id,
    setup(build) {
      build.onLoad(
        { filter: new RegExp(mutant.file.replaceAll('.', '[.]') + '$') },
        ({ path }) => {
          if (path !== target) throw new Error('Unexpected module ' + path);
          process.stderr.write('Injected ' + id + '\n');
          return {
            loader: 'ts',
            contents: source.replace(mutant.find, mutant.replace),
          };
        }
      );
    },
  });
}

function detected(status: number | null, log: string, mutant: Mutant): boolean {
  return (
    status === 1 &&
    log.includes('Injected ' + mutant.id + '\n') &&
    mutant.evidence.test(log) &&
    /^\(fail\) /m.test(log) &&
    /expect\(|Counterexample:/.test(log) &&
    !/timed out|Unhandled error/i.test(log)
  );
}

function bunTest(testFile: string, mutant?: Mutant): void {
  const result = spawnSync(
    process.execPath,
    [
      'test',
      '--tsconfig-override',
      '../../tsconfig.json',
      '--conditions=browser',
      '--conditions=development',
      '--preload',
      import.meta.path,
      '--preload',
      '@pkgs/bun-test-solid-client-ts/preload',
      testFile,
    ],
    {
      cwd: PACKAGE,
      timeout: 600_000,
      encoding: 'utf8',
      env: {
        ...process.env,
        SYNC_MUTANT: mutant?.id ?? '',
        FC_SEED: '424242',
        PBT_NUM_RUNS: '40',
        PBT_RANDOM: '0',
      },
    }
  );
  const log = result.stderr ?? '';
  if (result.error) throw result.error;
  const clean = result.status === 0 && /[1-9]\d* pass\b/.test(log);
  if (mutant === undefined ? clean : detected(result.status, log, mutant))
    return;
  throw new Error(
    (mutant?.id ?? 'baseline') +
      ' failed evidence check for ' +
      testFile +
      ' (' +
      String(result.signal ?? result.status) +
      ')\n' +
      log.slice(-3000)
  );
}

const selected = process.env['SYNC_MUTANT'];
if (import.meta.main) {
  for (const file of new Set(MUTANTS.map((item) => item.test))) bunTest(file);
  for (const mutant of MUTANTS) {
    bunTest(mutant.test, mutant);
    process.stdout.write('killed  ' + mutant.id + '\n');
  }
} else if (selected) installMutation(selected);
