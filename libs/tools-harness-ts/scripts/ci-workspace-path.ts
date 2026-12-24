// @io-wall-ok filesystem
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isRecord } from './json-narrow';

const WORKSPACE =
  /^(?:apps|libs|pkgs)\/[a-z0-9-]+$|^product\/(?:games\/[a-z0-9-]+|(?!games\/)[a-z0-9-]+)\/[a-z0-9-]+$|^platform\/[a-z0-9-]+\/[a-z0-9-]+$/;

export function isWorkspaceDirectory(path: string): boolean {
  return WORKSPACE.test(path);
}

function* ancestors(start: string) {
  let dir = start;
  for (let step = 0; step <= start.length; step++) {
    yield dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
}

export function workspaceOwner(
  path: string,
  directories: ReadonlySet<string>
): string | undefined {
  for (const dir of ancestors(dirname(path))) {
    if (dir === '.') break;
    if (directories.has(dir)) return dir;
    if (dir === '..') break;
  }
  return undefined;
}

export function ciWorkspaceRoot(start: string): string {
  for (const dir of ancestors(start)) {
    if (existsSync(join(dir, 'bun.lock')) && existsSync(join(dir, 'mise.toml')))
      return dir;
  }
  throw new Error(`No workspace root above ${start}`);
}

export function workspaceDirectories(root: string): ReadonlySet<string> {
  const patterns = [
    '{apps,libs,pkgs}/*/package.json',
    '{product,platform}/*/*/package.json',
    'product/games/*/*/package.json',
  ];
  return new Set(
    patterns.flatMap((pattern) =>
      [...new Bun.Glob(pattern).scanSync({ cwd: root })]
        .map((path) => dirname(path))
        .filter(isWorkspaceDirectory)
    )
  );
}

export function workspaceManifest(root: string, dir: string) {
  const file = join(root, dir, 'package.json');
  if (!existsSync(file)) return undefined;
  const manifest: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!isRecord(manifest))
    throw new TypeError(`${file} must contain an object`);
  const tier = dir.split('/')[0];
  const category = manifest['category'];
  return {
    name: manifest['name'],
    language: manifest['language'],
    layer: category === 'isomorphic' ? 'shared' : category,
    tier: tier === 'libs' ? 'product' : tier === 'pkgs' ? 'platform' : tier,
  };
}

export function isProductInfrastructure(path: string): boolean {
  return (
    path.startsWith('libs/infra-') || path.startsWith('product/infrastructure/')
  );
}
