// @io-wall-ok filesystem
import * as fs from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { slashPath } from '@platform/os-shared/slash-path';

type Manifest = Readonly<Record<string, unknown>>;

export type Workspace = {
  readonly name: string;
  readonly path: string;
  readonly directory: string;
  readonly manifest: Manifest;
};

function readManifest(file: string): Manifest | undefined {
  let source: string;
  try {
    source = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
      return undefined;
    throw error;
  }
  const data: unknown = JSON.parse(source);
  if (typeof data !== 'object' || data === null || Array.isArray(data))
    throw new Error(`Expected a manifest object in ${file}`);
  return Object.fromEntries(Object.entries(data));
}

function isWorkspaceGlob(
  value: unknown
): value is (
  patterns: string | readonly string[],
  options: { readonly cwd: string }
) => unknown {
  return typeof value === 'function';
}

function globPaths(
  patterns: string | readonly string[],
  cwd: string
): readonly string[] {
  const glob: unknown = Reflect.get(fs, 'globSync');
  if (!isWorkspaceGlob(glob))
    throw new Error('Workspace discovery requires node:fs globSync');
  const paths = glob(patterns, { cwd });
  if (!Array.isArray(paths) || !paths.every((path) => typeof path === 'string'))
    throw new Error(`Invalid file glob result in ${cwd}`);
  return paths;
}

function patternsAt(directory: string): readonly string[] | undefined {
  const patterns = readManifest(join(directory, 'package.json'))?.[
    'workspaces'
  ];
  if (patterns === undefined) return undefined;
  if (
    !Array.isArray(patterns) ||
    !patterns.every((pattern) => typeof pattern === 'string')
  )
    throw new Error(`Expected workspace globs in ${directory}/package.json`);
  return patterns;
}

export function findWorkspaceRoot(start: string): string {
  const directory = resolve(start);
  let current = directory;
  for (let level = 0; level <= directory.length; level++) {
    if (patternsAt(current) !== undefined) return current;
    const parent = dirname(current);
    if (current === parent) break;
    current = parent;
  }
  throw new Error(`No workspace root above ${directory}`);
}

export function readWorkspaces(root: string): readonly Workspace[] {
  const patterns = patternsAt(root);
  if (patterns === undefined)
    throw new Error(`No workspace globs in ${root}/package.json`);
  const manifests = globPaths(
    patterns.map((pattern) => `${pattern}/package.json`),
    root
  );
  const byName = new Map<string, Workspace>();
  for (const file of [...new Set(manifests)].sort()) {
    const manifest = readManifest(join(root, file));
    const name = manifest?.['name'];
    if (manifest === undefined || typeof name !== 'string' || name.length === 0)
      throw new Error(`Expected a package name in ${file}`);
    if (byName.has(name)) throw new Error(`Duplicate workspace name: ${name}`);
    const path = slashPath(dirname(file));
    byName.set(name, { name, path, directory: resolve(root, path), manifest });
  }
  return [...byName.values()];
}

export function workspaceByName(
  workspaces: readonly Workspace[],
  name: string
): Workspace {
  const workspace = workspaces.find((candidate) => candidate.name === name);
  if (workspace === undefined) throw new Error(`Unknown workspace: ${name}`);
  return workspace;
}

export function workspaceOwner(
  workspaces: readonly Workspace[],
  root: string
): (file: string) => Workspace | undefined {
  const directories = new Map(
    workspaces.map((workspace) => [slashPath(workspace.directory), workspace])
  );
  return (file) => {
    const start = slashPath(resolve(root, slashPath(file)));
    let directory = start;
    for (let level = 0; level <= start.length; level++) {
      const workspace = directories.get(directory);
      if (workspace !== undefined) return workspace;
      const parent = slashPath(dirname(directory));
      if (parent === directory) break;
      directory = parent;
    }
    return undefined;
  };
}

export function workspaceCategory(workspace: Workspace): unknown {
  const category = workspace.manifest['category'];
  return category === 'isomorphic' ? 'shared' : category;
}

export function workspaceTier(
  workspace: Workspace
): 'apps' | 'product' | 'platform' {
  const scope = workspace.name.slice(0, workspace.name.indexOf('/'));
  if (scope === '@apps') return 'apps';
  if (scope === '@product' || scope === '@libs') return 'product';
  if (scope === '@platform' || scope === '@pkgs') return 'platform';
  throw new Error(`Unknown workspace tier: ${workspace.name}`);
}

export function workspaceFiles(
  workspaces: readonly Workspace[],
  pattern: string
): string[] {
  return workspaces.flatMap(({ directory, path }) =>
    globPaths(pattern, directory).map((file) => `${path}/${slashPath(file)}`)
  );
}
