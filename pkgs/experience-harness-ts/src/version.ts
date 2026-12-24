// @io-wall-ok filesystem process
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { WalkthroughRepository } from './repository';
import type { Version } from './contracts';
export function git(root: string, ...args: string[]) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 30000000,
  }).trim();
}
export function changes(root: string, base = 'HEAD') {
  return [
    ...new Set(
      [
        git(root, 'diff', '--name-only', base, '--'),
        git(root, 'ls-files', '--others', '--exclude-standard'),
      ]
        .join('\n')
        .split('\n')
        .filter(Boolean)
    ),
  ].sort();
}
export function version(repository: WalkthroughRepository): Version {
  const { root } = repository;
  const commit = git(root, 'rev-parse', 'HEAD');
  const changed = changes(root).filter((file) => productPath(repository, file));
  const hash = createHash('sha256');
  for (const path of changed) {
    hash.update(path);
    const file = resolve(root, path);
    if (existsSync(file)) hash.update(readFileSync(file));
  }
  return {
    commit,
    changed,
    date: git(root, 'log', '-1', '--format=%cI'),
    revision:
      commit.slice(0, 12) +
      (changed.length ? '-' + hash.digest('hex').slice(0, 10) : ''),
  };
}
export function productPath(repository: WalkthroughRepository, path: string) {
  return (
    !/^(?:\.github|docs|audits)\/|\.md$|^\.graphifyignore$/.test(path) &&
    !repository.isReviewFile(path) &&
    !repository.isHarnessFile(path)
  );
}
