import { readWorkspaces } from '@platform/fs-server/workspaces';

function entries(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid critical dependency manifest');
  return Object.fromEntries(Object.entries(value));
}

export function dependencyInputs(
  root: string,
  names: readonly string[]
): string[] {
  const byName = new Map(
    readWorkspaces(root).map((workspace) => [workspace.name, workspace])
  );
  const scopes = new Set([...byName.keys()].map((name) => name.split('/')[0]));
  const direct = new Set(names);
  const queue = new Set(direct);
  const paths: string[] = [];
  for (const name of queue) {
    const workspace = byName.get(name);
    if (workspace === undefined)
      throw new Error('Invalid critical dependency ' + name);
    const { path, manifest } = workspace;
    paths.push(path);
    const groups = ['dependencies', 'peerDependencies', 'optionalDependencies'];
    if (direct.has(name)) groups.push('devDependencies');
    const dependencies = groups.flatMap((key) =>
      Object.entries(entries(Object.hasOwn(manifest, key) ? manifest[key] : {}))
    );
    for (const [dep, version] of dependencies)
      if (
        byName.has(dep) ||
        scopes.has(dep.split('/')[0]) ||
        (typeof version === 'string' && version.startsWith('workspace:'))
      )
        queue.add(dep);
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
