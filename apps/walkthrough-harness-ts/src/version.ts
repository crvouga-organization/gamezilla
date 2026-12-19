// @io-wall-ok filesystem process
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import type { Version } from '@pkgs/experience-harness-ts/contracts';
export function git(...args: string[]) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 30000000,
  }).trim();
}
export function changes(base = 'HEAD') {
  return [
    ...new Set(
      [
        git('diff', '--name-only', base, '--'),
        git('ls-files', '--others', '--exclude-standard'),
      ]
        .join('\n')
        .split('\n')
        .filter(Boolean)
    ),
  ].sort();
}
export function version(): Version {
  const commit = git('rev-parse', 'HEAD');
  const changed = changes().filter(productPath);
  const hash = createHash('sha256');
  for (const path of changed) {
    hash.update(path);
    if (existsSync(path)) hash.update(readFileSync(path));
  }
  return {
    commit,
    changed,
    date: git('log', '-1', '--format=%cI'),
    revision:
      commit.slice(0, 12) +
      (changed.length ? '-' + hash.digest('hex').slice(0, 10) : ''),
  };
}
export function productPath(path: string) {
  return !/^(?:apps\/(?:review|walkthrough)-harness-ts|pkgs\/experience-harness-ts|libs\/tools-harness-ts|\.github|docs|audits)\/|\.md$|^\.graphifyignore$/.test(
    path
  );
}
