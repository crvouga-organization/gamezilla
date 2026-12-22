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

export function originRepository(): string {
  const url = git('remote', 'get-url', 'origin');
  const name = /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(url)?.[1];
  if (name === undefined)
    throw new Error('the origin remote is not a GitHub repository');
  return name;
}

export function changedBetween(before: string): readonly string[] {
  git('fetch', '--quiet', '--depth=1', 'origin', before);
  return git('diff', '--name-only', before, 'HEAD')
    .split('\n')
    .filter((path) => path.length > 0);
}

export function filesBefore(
  revision: string,
  folder: string
): Readonly<Record<string, string>> {
  const base = git('merge-base', revision, 'HEAD');
  const paths = git('ls-tree', '--name-only', base, `${folder}/`)
    .split('\n')
    .filter((path) => path.length > 0);
  return Object.fromEntries(
    paths.map((path) => [path, git('show', `${base}:${path}`)])
  );
}

export function changedSince(revision: string): readonly string[] {
  const base = git('merge-base', revision, 'HEAD');
  return [
    ...git('diff', '--name-only', base).split('\n'),
    ...git('ls-files', '--others', '--exclude-standard').split('\n'),
  ].filter((path) => path.length > 0);
}
