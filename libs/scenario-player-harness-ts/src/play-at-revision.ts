// @io-wall-ok filesystem process
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPOSITORY } from '@libs/scenario-catalog-harness-ts/catalog-files';
import type { RequestedReplay } from './replay-request';

function run(cwd: string, cmd: readonly string[]): boolean {
  return (
    Bun.spawnSync([...cmd], { cwd, stdout: 'ignore', stderr: 'inherit' })
      .exitCode === 0
  );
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
    mustRun(checkout, [
      process.execPath,
      'install',
      '--frozen-lockfile',
      '--ignore-scripts',
    ]);
    const player = Bun.spawn(
      [
        process.execPath,
        'run',
        '--silent',
        'scenario',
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
