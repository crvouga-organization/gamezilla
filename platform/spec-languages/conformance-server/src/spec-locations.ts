// @io-wall-ok filesystem

import { type Dirent, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { ProductSpecFile } from '@platform/conformance-shared/spec-paths';
import {
  contextOfSpecFolder,
  contextSpecFolders,
  PRODUCT_SPEC_FILE_NAMES,
  placedProductSpecFile,
  productSpecFileAt,
} from '@platform/conformance-shared/spec-paths';

export type SpecFolder = { readonly context: string; readonly path: string };

function entriesIn(root: string, folder: string): readonly Dirent[] {
  const path = join(root, folder);
  return existsSync(path)
    ? readdirSync(path, { withFileTypes: true }).sort((a, b) =>
        a.name < b.name ? -1 : a.name > b.name ? 1 : 0
      )
    : [];
}

function directoriesIn(root: string, folder: string): readonly string[] {
  return entriesIn(root, folder)
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

function isDirectory(root: string, path: string): boolean {
  return (
    statSync(join(root, path), { throwIfNoEntry: false })?.isDirectory() ??
    false
  );
}

function holdsContextSpecs(root: string, folder: string): boolean {
  const entries = entriesIn(root, folder);
  return (
    entries.length === 0 ||
    entries.some(
      (entry) => productSpecFileAt(`${folder}/${entry.name}`) === null
    )
  );
}

export function specFolder(root: string, context: string): string | null {
  return (
    contextSpecFolders(context).find((folder) => isDirectory(root, folder)) ??
    null
  );
}

export function specFolders(root: string): readonly SpecFolder[] {
  const candidates = [
    ...directoriesIn(root, 'specs').map((name) => `specs/${name}`),
    ...['product', 'product/games', 'platform'].flatMap((parent) =>
      directoriesIn(root, parent)
        .map((name) => `${parent}/${name}/specs`)
        .filter((folder) => isDirectory(root, folder))
    ),
  ];
  return candidates
    .flatMap((path) => {
      const context = contextOfSpecFolder(path);
      return context !== null &&
        specFolder(root, context) === path &&
        holdsContextSpecs(root, path)
        ? [{ context, path }]
        : [];
    })
    .sort((a, b) =>
      a.context < b.context ? -1 : a.context > b.context ? 1 : 0
    );
}

export function productSpecFile(root: string, name: ProductSpecFile): string {
  const current = `specs/${name}`;
  return existsSync(join(root, current))
    ? current
    : placedProductSpecFile(name);
}

export function contextSpecPath(
  root: string,
  context: string,
  file: string
): string {
  return `${specFolder(root, context) ?? `specs/${context}`}/${file}`;
}

export function specKeyPath(root: string, key: string): string {
  const [context = '', ...file] = key.split('/');
  return contextSpecPath(root, context, file.join('/'));
}

export function contextSpecPaths(
  root: string,
  context: string,
  suffix = ''
): readonly string[] {
  const folder = specFolder(root, context);
  if (folder === null) return [];
  return entriesIn(root, folder)
    .filter((entry) => entry.isFile() && entry.name.endsWith(suffix))
    .map((entry) => `${folder}/${entry.name}`)
    .filter((path) => productSpecFileAt(path) === null);
}

export function specTreeRoots(root: string): readonly string[] {
  const placed = PRODUCT_SPEC_FILE_NAMES.map((name) =>
    placedProductSpecFile(name).slice(0, -name.length - 1)
  );
  const folders = [...specFolders(root).map(({ path }) => path), ...placed];
  return [...new Set(['specs', ...folders])]
    .filter((folder) => folder === 'specs' || !folder.startsWith('specs/'))
    .filter((folder) => isDirectory(root, folder))
    .sort();
}

export function specTreeFiles(root: string): readonly string[] {
  return specTreeRoots(root)
    .flatMap((folder) =>
      Array.from(
        new Bun.Glob('**/*').scanSync({ cwd: join(root, folder) }),
        (file) => `${folder}/${file.replaceAll('\\', '/')}`
      )
    )
    .sort();
}
