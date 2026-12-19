// @io-wall-ok filesystem process
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { slashPath } from '@pkgs/os-shared-ts/slash-path';
import { relative, resolve } from 'node:path';
import type { Options, Report } from './agent-output';
import { run } from './agent-output';
import { isRecord, parseJson } from './json-narrow';
import { isPackageManifest } from './lint-package-shapes';

export function git(...args: string[]) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
}

export function safePath(input: string) {
  const p = slashPath(relative('.', resolve(input)));
  if (
    p.startsWith('..') ||
    p.startsWith('-') ||
    p.split('/').some((part) => part.startsWith('.')) ||
    realpathSync(p || '.') !== resolve(input)
  )
    throw new Error('Expected a visible repository path without symlinks');
  return p || '.';
}

const ignored = readFileSync('.ignore', 'utf8')
  .trim()
  .split('\n')
  .map((line) => new Bun.Glob('**/' + line.trim().replace(/\/$/, '/**')));
export function inventory() {
  return git('ls-files', '-z', '--cached', '--others', '--exclude-standard')
    .split('\0')
    .filter(
      (p) =>
        p &&
        !p.startsWith('.') &&
        !ignored.some((g) => g.match(p)) &&
        lstatSync(p, { throwIfNoEntry: false })?.isFile()
    )
    .sort();
}
export function isSource(p: string) {
  return /\.[cm]?tsx?$/.test(p) && !p.endsWith('.d.ts');
}
export function owner(p: string) {
  return /^(apps|libs|pkgs)\/[^/]+/.exec(p)?.[0] ?? '';
}
export function inPath(file: string, path?: string) {
  return !path || path === '.' || file === path || file.startsWith(path + '/');
}
export function changed() {
  return [
    ...new Set([
      ...git('diff', '--no-renames', '--name-only', '-z', 'HEAD').split('\0'),
      ...git('ls-files', '--others', '--exclude-standard', '-z').split('\0'),
    ]),
  ]
    .filter(Boolean)
    .sort();
}

export function workspaces(files: string[]) {
  return files
    .filter((p) => p === owner(p) + '/package.json')
    .map((path) => {
      const manifest = parseJson(readFileSync(path, 'utf8'), isRecord, path);
      const entry = JSON.stringify(
        manifest['exports'] ?? manifest['main'] ?? ''
      );
      if (!isPackageManifest(manifest))
        throw new Error('Invalid manifest ' + path);
      const deps = {
        ...manifest.devDependencies,
        ...manifest.optionalDependencies,
        ...manifest.dependencies,
      };
      return {
        dir: owner(path),
        name: manifest.name ?? owner(path),
        category: manifest.category ?? manifest.language ?? '',
        deps,
        scripts: manifest.scripts ?? {},
        entry,
      };
    });
}

export function search(o: Options): Report {
  const path = o.path ?? '.';
  if (!o.query) throw new Error('Expected search text');
  const args = o.ast
    ? [
        'ast-grep',
        'run',
        '--heading',
        'never',
        '--color',
        'never',
        '--globs',
        '*.{ts,tsx,mts,cts}',
        '-p',
        o.query,
        path,
      ]
    : ['rg', '--sort', 'path', '-nHF', '--', o.query, path];
  const r = run(args, { ...o, verbose: true });
  if (o.ast) r.rows.sort();
  return r;
}
