import { posix } from 'node:path';
import type { ModuleFile } from './package-manifest';
import { sourceImports } from './source-imports';
import {
  packageSpecifier,
  type WorkspaceModel,
  type WorkspacePackage,
} from './workspace-model';

function violation(from: WorkspacePackage, target: WorkspacePackage) {
  if (target.tier === 'apps')
    return from.tier === 'apps'
      ? undefined
      : 'nothing outside apps/ depends on an app';
  if (from.tier === 'platform' && target.tier !== 'platform')
    return 'platform depends only on platform';
  if (!from.game) return undefined;
  if (target.game && target.game !== from.game)
    return 'games never know each other';
  if (target.tier === 'product' && target.context === 'game-catalog')
    return 'games cannot depend on game-catalog';
  return undefined;
}

export function workspaceImportViolations(
  from: WorkspacePackage,
  files: readonly ModuleFile[],
  model: WorkspaceModel
): string[] {
  if (!model.modern) return [];
  const out: string[] = [];
  function check(path: string, target: WorkspacePackage | undefined) {
    if (!target || from === target) return;
    const why = violation(from, target);
    if (why) out.push(path + ' imports ' + target.name + ': ' + why);
  }
  for (const field of [
    'dependencies',
    'devDependencies',
    'optionalDependencies',
    'peerDependencies',
  ]) {
    const deps = from.raw[field];
    if (deps && typeof deps === 'object')
      for (const name of Object.keys(deps))
        check('package.json ' + field, model.byName.get(name));
  }
  for (const { path, text } of files)
    for (const { specifier } of sourceImports(text, path))
      check(
        path,
        specifier.startsWith('.')
          ? model.owner(posix.join(from.dir, posix.dirname(path), specifier))
          : model.byName.get(packageSpecifier(specifier))
      );
  return out;
}
