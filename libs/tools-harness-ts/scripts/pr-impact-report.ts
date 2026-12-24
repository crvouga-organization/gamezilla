import {
  workspaceDirectories,
  workspaceManifest,
  workspaceOwner,
} from './ci-workspace-path';

export async function impactReport(paths: readonly string[], root: string) {
  const { readImportGraph } = await import('./cache-file-reach');
  const graph = readImportGraph(root);
  const affected = new Set(paths);
  for (const file of affected) {
    for (const parent of graph.importersOf.get(file) ?? [])
      affected.add(parent);
  }
  const groups = new Map<string, string[]>();
  const directories = workspaceDirectories(root);
  const names = typescriptNames(root, directories);
  const owners = new Set(
    paths.map((file) => workspaceOwner(file, directories))
  );
  for (const file of affected) {
    const dir = workspaceOwner(file, directories);
    if (dir === undefined || !names.has(dir)) continue;
    const tests = groups.get(dir) ?? [];
    if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(file)) tests.push(file);
    groups.set(dir, tests);
  }
  return {
    files: affected.size,
    affectedPackages: groups.size,
    packages: [...groups.entries()]
      .filter(([dir]) => owners.has(dir))
      .sort(([a], [b]) => a.localeCompare(b, 'en'))
      .flatMap(([dir, tests]) => {
        const name = names.get(dir);
        if (name === undefined) return [];
        return [
          {
            owner: name,
            testCount: tests.length,
            tests: tests.sort().slice(0, 12),
            check: 'mise run check -- ' + name,
          },
        ];
      }),
    consumers: [...groups.keys()]
      .filter((dir) => !owners.has(dir))
      .sort()
      .flatMap((dir) => names.get(dir) ?? []),
    verification: 'mise run verify-pr',
    scope:
      'Static import paths for navigation only. Dynamic consumers and deployment gates require full verification.',
  };
}

function typescriptNames(root: string, directories: ReadonlySet<string>) {
  const names = new Map<string, string>();
  for (const dir of directories) {
    const manifest = workspaceManifest(root, dir);
    if (
      manifest?.language === 'typescript' &&
      typeof manifest.name === 'string'
    )
      names.set(dir, manifest.name);
  }
  return names;
}
