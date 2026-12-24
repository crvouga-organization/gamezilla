// @io-wall-ok filesystem process
import { execFileSync, spawnSync } from 'node:child_process';
import { lstatSync, readdirSync } from 'node:fs';

const MAX_OUTPUT_BYTES = 128 * 1024 * 1024;

export function git(root: string, ...args: readonly string[]): string {
  return execFileSync('git', [...args], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: MAX_OUTPUT_BYTES,
  });
}

export function repositoryRoot(cwd: string): string {
  return git(cwd, 'rev-parse', '--show-toplevel').trimEnd();
}

export function listFiles(root: string, ...args: readonly string[]): string[] {
  return git(root, 'ls-files', '-z', ...args)
    .split('\0')
    .filter((path) => path !== '');
}

export function ignoredPaths(
  root: string,
  paths: readonly string[]
): ReadonlySet<string> {
  if (paths.length === 0) return new Set();
  const { status, stdout, stderr } = spawnSync(
    'git',
    ['check-ignore', '--no-index', '-z', '--stdin'],
    {
      cwd: root,
      input: `${paths.join('\0')}\0`,
      encoding: 'utf8',
      maxBuffer: MAX_OUTPUT_BYTES,
    }
  );
  if (status !== 0 && status !== 1)
    throw new Error(`git check-ignore failed: ${stderr}`);
  return new Set(stdout.split('\0').filter((path) => path !== ''));
}

export function pathExists(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
}

export function isDirectory(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false })?.isDirectory() === true;
}

export function childDirectories(directory: string): readonly string[] {
  if (!isDirectory(directory)) return [];
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

export function parentDirectories(path: string): readonly string[] {
  const segments = path.split('/');
  return segments
    .slice(1)
    .map((_, index) => segments.slice(0, index + 1).join('/'))
    .reverse();
}

export function withParents(paths: Iterable<string>): ReadonlySet<string> {
  const all = new Set(['.']);
  for (const path of paths) {
    if (all.has(path)) continue;
    all.add(path);
    for (const parent of parentDirectories(path)) all.add(parent);
  }
  return all;
}
