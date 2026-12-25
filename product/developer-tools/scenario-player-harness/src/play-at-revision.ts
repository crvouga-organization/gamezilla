// @io-wall-ok filesystem process
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPOSITORY } from '@product/scenario-catalog-harness/catalog-files';
import { plainEnvironment } from './plain-environment';
import type { RequestedReplay } from './replay-request';
import { exitCodeOf } from './replay-request';

const PLAYER =
  'product/developer-tools/scenario-player-harness/scripts/scenario.ts';

function run(cwd: string, cmd: readonly string[]): boolean {
  const { exitCode } = Bun.spawnSync([...cmd], {
    cwd,
    env: { ...plainEnvironment(), PRODUCT_IDENTITY_MODE: 'fixture' },
    stdout: 'ignore',
    stderr: 'inherit',
  });
  return exitCode === 0;
}

function mustRun(cwd: string, cmd: readonly string[]): void {
  if (!run(cwd, cmd)) throw new Error(`${cmd.join(' ')} failed`);
}

function fetched(revision: string): void {
  if (run(REPOSITORY, ['git', 'cat-file', '-e', `${revision}^{commit}`]))
    return;
  mustRun(REPOSITORY, [
    'git',
    'fetch',
    '--quiet',
    '--depth=1',
    'origin',
    revision,
  ]);
}

export async function playAtRevision(
  revision: string,
  { replay, fidelity }: RequestedReplay,
  folder: string
): Promise<number> {
  const checkout = join(folder, 'checkout');
  const recorded = join(folder, 'recorded.json');
  mkdirSync(folder, { recursive: true });
  writeFileSync(recorded, JSON.stringify(replay));
  fetched(revision);
  mustRun(REPOSITORY, [
    'git',
    'worktree',
    'add',
    '--quiet',
    '--detach',
    checkout,
    revision,
  ]);
  try {
    if (!existsSync(join(checkout, PLAYER))) {
      process.stderr.write(
        `${revision} is older than the scenario player, so it cannot replay anything\n`
      );
      return exitCodeOf({ verdict: 'incompatible' });
    }
    mustRun(checkout, [
      process.execPath,
      'install',
      '--frozen-lockfile',
      '--ignore-scripts',
    ]);
    mustRun(checkout, [process.execPath, 'run', 'generate:runtime']);
    const player = Bun.spawn(
      [
        process.execPath,
        PLAYER,
        'replay',
        recorded,
        ...(fidelity === null ? [] : ['--fidelity', fidelity]),
      ],
      { cwd: checkout, stdout: 'inherit', stderr: 'inherit' }
    );
    return await player.exited;
  } finally {
    mustRun(REPOSITORY, ['git', 'worktree', 'remove', '--force', checkout]);
  }
}
