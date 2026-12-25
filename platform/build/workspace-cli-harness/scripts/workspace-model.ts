// @io-wall-ok filesystem

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { isRecord, parseJson } from './json-narrow';
import { manifestOf } from './package-manifest';
import { layerOf } from './package-names';
import { workspaceDirectories, workspaceGlobs } from './workspace-globs';

const ROOT = join(import.meta.dirname, '../../../..');

export function tierOf(
  root: string
): 'apps' | 'product' | 'platform' | undefined {
  switch (root) {
    case 'apps':
      return 'apps';
    case 'libs':
    case 'product':
      return 'product';
    case 'pkgs':
    case 'platform':
      return 'platform';
    default:
      return undefined;
  }
}

export function packageSpecifier(specifier: string): string {
  return specifier.split('/', specifier.startsWith('@') ? 2 : 1).join('/');
}

export function workspaceName(specifier: string): string | undefined {
  const [scope] = specifier.split('/');
  if (!scope?.startsWith('@') || !tierOf(scope.slice(1))) return undefined;
  return packageSpecifier(specifier);
}

export function ownerDirectory(
  path: string,
  dirs: { has(dir: string): boolean }
): string | undefined {
  const parts = path.split('/');
  for (let end = parts.length; end > 0; end--) {
    const candidate = parts.slice(0, end).join('/');
    if (dirs.has(candidate)) return candidate;
  }
  return undefined;
}

export function workspaceRoot(directory: string): string {
  const start = resolve(directory);
  const ancestors = new Set([start]);
  for (const dir of ancestors) {
    const file = join(dir, 'package.json');
    if (
      existsSync(file) &&
      parseJson(readFileSync(file, 'utf8'), isRecord, file)['workspaces']
    )
      return dir;
    ancestors.add(dirname(dir));
  }
  throw new Error('No workspace root above ' + directory);
}

function readPackage(root: string, dir: string) {
  const file = join(root, dir, 'package.json');
  const raw = parseJson(readFileSync(file, 'utf8'), isRecord, file);
  const manifest = manifestOf(raw);
  const [top = '', context] = dir.split('/');
  const tier = tierOf(top);
  return {
    ...manifest,
    name: manifest.name ?? '',
    dir,
    raw,
    tier,
    layer: layerOf(manifest.category),
    context: top === 'product' || top === 'platform' ? context : undefined,
  };
}

export type WorkspacePackage = ReturnType<typeof readPackage>;
export type WorkspaceModel = ReturnType<typeof readWorkspaceModel>;

export function readWorkspaceModel(root: string) {
  const globs = workspaceGlobs(root);
  const packages = workspaceDirectories(root, globs).map((dir) =>
    readPackage(root, dir)
  );
  const byName = new Map(packages.map((pkg) => [pkg.name, pkg]));
  const byDir = new Map(packages.map((pkg) => [pkg.dir, pkg]));
  const included = globs
    .filter((pattern) => !pattern.startsWith('!'))
    .map((pattern) => new Bun.Glob(pattern));
  const excluded = globs
    .filter((pattern) => pattern.startsWith('!'))
    .map((pattern) => new Bun.Glob(pattern.slice(1)));
  function matchesDirectory(path: string) {
    return (
      !excluded.some((glob) => glob.match(path)) &&
      included.some((glob) => glob.match(path))
    );
  }
  function matchesSource(path: string) {
    const prefix = path.split('/src/')[0];
    if (!prefix || prefix === path) return false;
    if (byDir.has(prefix)) return true;
    return !prefix.endsWith('/specs') && matchesDirectory(prefix);
  }
  function owner(path: string) {
    return byDir.get(ownerDirectory(path, byDir) ?? '');
  }
  function related(
    game: string,
    layer: NonNullable<WorkspacePackage['layer']>
  ) {
    return packages.filter((pkg) => pkg.game === game && pkg.layer === layer);
  }
  return {
    root,
    globs,
    modern: globs.includes('platform/*/*'),
    packages,
    byName,
    byDir,
    owner,
    matchesSource,
    matchesDirectory,
    related,
  };
}

function workspaceReader() {
  const models = new Map<string, WorkspaceModel>();
  return (root = ROOT): WorkspaceModel => {
    const prior = models.get(root);
    if (prior) return prior;
    const model = readWorkspaceModel(root);
    models.set(root, model);
    return model;
  };
}

export const repositoryWorkspace = workspaceReader();

export function sourceOwner(path: string) {
  return repositoryWorkspace().owner(path);
}

export function moduleOwner(specifier: string) {
  return repositoryWorkspace().byName.get(packageSpecifier(specifier));
}

export function workspaceSource(path: string) {
  const pkg = sourceOwner(path);
  return pkg && path.startsWith(pkg.dir + '/src/') ? pkg : undefined;
}
