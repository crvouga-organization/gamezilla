// @io-wall-ok filesystem

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arrayOf, isRecord, parseJson } from './json-narrow';
import { flatPackageViolations, packageNameViolations } from './package-names';
import type { WorkspaceModel } from './workspace-model';

function registeredDirectories(cli: string) {
  const path = join(cli, 'reorg/registry.json');
  const registry = parseJson(readFileSync(path, 'utf8'), isRecord, path);
  const contexts = registry['contexts'];
  if (!arrayOf(isRecord)(contexts))
    throw new TypeError(path + ': expected contexts');
  const dirs = new Set<string>();
  for (const context of contexts) {
    const { id, tier, game } = context;
    if (typeof id !== 'string' || typeof tier !== 'string')
      throw new TypeError(path + ': expected context id and tier');
    dirs.add(tier + (game === true ? '/games/' : '/') + id);
  }
  return dirs;
}

function contextViolations(root: string, cli: string): string[] {
  const registered = registeredDirectories(cli);
  const out: string[] = [];
  for (const parent of ['product', 'platform', 'product/games']) {
    const path = join(root, parent);
    if (!existsSync(path)) continue;
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const dir = parent + '/' + entry.name;
      const game = parent === 'product/games';
      if (entry.isDirectory() && registered.has(dir)) continue;
      if (game) out.push(dir + ': expected a registered game folder');
      else if (entry.isDirectory())
        out.push(dir + ': unregistered context for this tier');
    }
  }
  return out;
}

export function workspaceLayoutViolations(
  model: WorkspaceModel,
  files: readonly string[] = [],
  cli = join(import.meta.dirname, '..')
): readonly string[] {
  if (!model.modern)
    return packageNameViolations(model.packages, flatPackageViolations);
  const names = packageNameViolations(model.packages);
  const misplaced = files.filter(
    (path) =>
      /^(apps|product|platform)\/.+\/package\.json$/.test(path) &&
      !model.owner(path) &&
      !path.includes('/node_modules/')
  );
  return [
    ...names,
    ...misplaced.map((path) => path + ': outside workspace globs'),
    ...contextViolations(model.root, cli),
  ];
}
