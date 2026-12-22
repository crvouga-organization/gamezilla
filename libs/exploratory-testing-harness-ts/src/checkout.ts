// @io-wall-ok process
import { REPOSITORY } from '@libs/scenario-catalog-harness-ts/catalog-files';

function git(...args: readonly string[]): string {
  const { exitCode, stdout, stderr } = Bun.spawnSync(['git', ...args], {
    cwd: REPOSITORY,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (exitCode !== 0)
    throw new Error(`git ${args.join(' ')}: ${stderr.toString()}`);
  return stdout.toString().trim();
}

export function currentCommit(): string {
  return git('rev-parse', 'HEAD');
}

export function changedSince(revision: string): readonly string[] {
  const base = git('merge-base', revision, 'HEAD');
  return [
    ...git('diff', '--name-only', base).split('\n'),
    ...git('ls-files', '--others', '--exclude-standard').split('\n'),
  ].filter((path) => path.length > 0);
}
