import { readWorkspaceModel } from './workspace-model';

export async function impactReport(paths: readonly string[], root: string) {
  const { readImportGraph } = await import('./cache-file-reach');
  const model = readWorkspaceModel(root);
  const graph = readImportGraph(root, model);
  const affected = new Set(paths);
  for (const file of affected) {
    for (const parent of graph.importersOf.get(file) ?? [])
      affected.add(parent);
  }
  const groups = new Map<string, string[]>();
  const owners = new Set(paths.map((file) => model.owner(file)?.name));
  for (const file of affected) {
    const pkg = model.owner(file);
    if (pkg?.language !== 'typescript' || !pkg.name) continue;
    const tests = groups.get(pkg.name) ?? [];
    if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(file)) tests.push(file);
    groups.set(pkg.name, tests);
  }
  return {
    files: affected.size,
    affectedPackages: groups.size,
    packages: [...groups.entries()]
      .filter(([name]) => owners.has(name))
      .sort(([a], [b]) => a.localeCompare(b, 'en'))
      .map(([owner, tests]) => ({
        owner,
        testCount: tests.length,
        tests: tests.sort().slice(0, 12),
        check: 'mise run check -- ' + owner,
      })),
    consumers: [...groups.keys()].filter((name) => !owners.has(name)).sort(),
    verification: 'mise run verify-pr',
    scope:
      'Static import paths for navigation only. Dynamic consumers and deployment gates require full verification.',
  };
}
