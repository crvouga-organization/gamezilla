#!/usr/bin/env bun
// @io-wall-ok random process environment
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { discoverSeededTests } from './discover';
import { formatShard, nightlyShard, shareOf } from './nightly-shard';
import { readPackageScripts } from './package-scripts';
import { recordSeeds, replaySeed } from './seed-record';
import { owningPackagePath, testFileCommand } from './test-file-command';

const REPO_ROOT = join(import.meta.dirname, '../../..');

const seedCount = Number(
  process.argv
    .find((a) => a.startsWith('--seed-count='))
    ?.slice('--seed-count='.length) ??
    process.env['HARNESS_FUZZ_SEEDS'] ??
    '32'
);
const replay = replaySeed(process.env['RANDOMIZED_REPLAY_SEED']);
const requested = replay ?? process.env['HARNESS_SEED'];

const allFiles = await discoverSeededTests(REPO_ROOT);
if (allFiles.length === 0) {
  console.error('No harness tests consume HARNESS_SEED');
  process.exit(1);
}
const shard = nightlyShard(process.env);
const files = shareOf(allFiles, shard);

const commands = files.map((file) => {
  const packagePath = owningPackagePath(file);
  const scripts = readPackageScripts(
    join(REPO_ROOT, packagePath, 'package.json')
  );
  const script = scripts['test'] ?? scripts['test:contract'];
  if (script === undefined)
    throw new Error(`Package has no test task: ${packagePath}`);
  return { file, ...testFileCommand(file, script) };
});

const seeds =
  requested === undefined
    ? Array.from(
        { length: seedCount },
        (_, index) => ((Math.random() * 0xffffffff) >>> 0) ^ (index + 1)
      )
    : [Number(requested)];

const record = {
  shard: formatShard(shard),
  seeds,
  files: files.length,
  suiteFiles: allFiles.length,
};
recordSeeds('fuzz', { ...record, failed: null });

for (const [index, seed] of seeds.entries()) {
  const i = index + 1;
  process.stdout.write(`::group::seed=${seed} (${i}/${seeds.length})\n`);
  for (const { file, argv, packagePath } of commands) {
    const result = spawnSync('bun', argv, {
      cwd: join(REPO_ROOT, packagePath),
      stdio: 'inherit',
      env: { ...process.env, HARNESS_SEED: String(seed) },
    });
    if (result.status !== 0) {
      console.error(
        `::error::determinism fuzz failed seed=${seed} file=${file}`
      );
      console.error(`Replay: HARNESS_SEED=${seed} bun test ${file}`);
      recordSeeds('fuzz', {
        ...record,
        failed: { seed, file },
        result: { seed, failedFiles: [file], replayFiles: [] },
      });
      process.exit(1);
    }
  }
  process.stdout.write('::endgroup::\n');
}

if (replay !== undefined)
  recordSeeds('fuzz', {
    ...record,
    failed: null,
    result: { seed: replay, failedFiles: [], replayFiles: files },
  });

process.stdout.write(
  `determinism fuzz OK (${seeds.length} seeds × ${files.length} of ${allFiles.length} files, shard ${record.shard})\n`
);
