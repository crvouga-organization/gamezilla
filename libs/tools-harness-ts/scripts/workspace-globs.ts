// @io-wall-ok filesystem process

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function workspaceGlobs(root: string): string[] {
  const parsed: unknown = JSON.parse(
    readFileSync(join(root, 'package.json'), 'utf8')
  );
  const value =
    typeof parsed === 'object' && parsed !== null && 'workspaces' in parsed
      ? parsed.workspaces
      : undefined;
  const patterns =
    value && typeof value === 'object' && 'packages' in value
      ? value.packages
      : value;
  if (
    !Array.isArray(patterns) ||
    !patterns.every((pattern): pattern is string => typeof pattern === 'string')
  )
    throw new TypeError('Expected workspace globs in the root package.json');
  return patterns.map((pattern) =>
    pattern.replace(/^\.\//, '').replace(/\/$/, '')
  );
}

export function workspaceDirectories(
  root: string,
  globs = workspaceGlobs(root)
): string[] {
  const dirs = new Set<string>();
  const excludes = globs
    .filter((glob) => glob.startsWith('!'))
    .map((glob) => new Bun.Glob(glob.slice(1)));
  for (const pattern of globs) {
    if (pattern.startsWith('!')) continue;
    const manifests = new Bun.Glob(pattern + '/package.json');
    for (const file of manifests.scanSync({ cwd: root, onlyFiles: true })) {
      const dir = file.replaceAll('\\', '/').slice(0, -'/package.json'.length);
      if (
        !dir.split('/').includes('node_modules') &&
        !excludes.some((glob) => glob.match(dir))
      )
        dirs.add(dir);
    }
  }
  return [...dirs].sort();
}

if (import.meta.main)
  for (const dir of workspaceDirectories('.')) process.stdout.write(dir + '\n');
