// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function entries(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid critical dependency manifest');
  return Object.fromEntries(Object.entries(value));
}

export function dependencyInputs(
  root: string,
  names: readonly string[]
): string[] {
  const direct = new Set(names);
  const queue = new Set(direct);
  const paths: string[] = [];
  for (const name of queue) {
    if (!/^@(product|platform|apps)\/[a-z0-9-]+$/.test(name))
      throw new Error('Invalid critical dependency ' + name);
    const dir = name.slice(1);
    const manifest = entries(
      JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8'))
    );
    if (manifest['name'] !== name)
      throw new Error('Misnamed critical dependency ' + name);
    paths.push(dir);
    const groups = ['dependencies', 'peerDependencies', 'optionalDependencies'];
    if (direct.has(name)) groups.push('devDependencies');
    const dependencies = groups.flatMap((key) =>
      Object.keys(entries(Object.hasOwn(manifest, key) ? manifest[key] : {}))
    );
    for (const dep of dependencies)
      if (/^@(product|platform|apps)\//.test(dep)) queue.add(dep);
  }
  return paths.sort();
}

export function coverageWorkspaces(root: string, names: readonly string[]) {
  return dependencyInputs(root, [
    ...names,
    '@platform/os-server',
    '@platform/os-shared',
    '@platform/fs-server',
    '@platform/property-shared',
  ]);
}
