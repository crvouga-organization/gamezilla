// @io-wall-ok filesystem process

import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { slashPath } from '@pkgs/os-shared-ts/slash-path';
import type { Options, Report } from './agent-output';
import { run } from './agent-output';
import { isRecord, parseJson } from './json-narrow';
import { isPackageManifest } from './lint-package-shapes';
import { readWorkspaceModel, type WorkspaceModel } from './workspace-model';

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

export function inventory(scope?: string) {
  const ignored = readFileSync('.ignore', 'utf8')
    .trim()
    .split('\n')
    .map((line) => new Bun.Glob('**/' + line.trim().replace(/\/$/, '/**')));
  return git(
    '--literal-pathspecs',
    'ls-files',
    '-z',
    '--cached',
    '--others',
    '--exclude-standard',
    '--',
    scope ?? '.'
  )
    .split('\0')
    .filter(
      (p) =>
        p &&
        !/(^|\/)\./.test(p) &&
        !ignored.some((g) => g.match(p)) &&
        lstatSync(p, { throwIfNoEntry: false })?.isFile()
    )
    .sort();
}
export function isSource(p: string) {
  return /\.[cm]?tsx?$/.test(p) && !p.endsWith('.d.ts');
}
let current: WorkspaceModel | undefined;
export function agentWorkspace() {
  const root = resolve('.');
  if (current?.root !== root) current = readWorkspaceModel(root);
  return current;
}
export function owner(p: string) {
  return agentWorkspace().owner(p)?.dir ?? '';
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

export function workspaces(files?: string[]) {
  const visible = files && new Set(files);
  return agentWorkspace()
    .packages.filter(
      ({ dir }) => !visible || visible.has(dir + '/package.json')
    )
    .map(({ dir, raw: manifest }) => {
      const entry = JSON.stringify(
        manifest['exports'] ?? manifest['main'] ?? ''
      );
      if (!isPackageManifest(manifest))
        throw new Error('Invalid manifest ' + dir);
      return {
        dir,
        name: manifest.name ?? dir,
        category: manifest.category ?? manifest.language ?? '',
        deps: {
          ...manifest.devDependencies,
          ...manifest.optionalDependencies,
          ...manifest.dependencies,
        },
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
        ...(o.raw ? [] : ['--json=stream']),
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
  if (o.ast && !r.code)
    return { ...r, rows: r.rows.map((row) => structuralRow(row, o)).sort() };
  return r;
}

function structuralRow(row: string, o: Options) {
  if (!row.startsWith('{')) return row;
  if (row.endsWith('[redacted]')) return 'Sensitive match redacted';
  const result = parseJson(row, isRecord, 'ast-grep');
  const range = result['range'];
  const start = isRecord(range) ? range['start'] : undefined;
  const text = result['text'];
  if (
    !isRecord(start) ||
    typeof start['line'] !== 'number' ||
    typeof text !== 'string'
  )
    throw new Error('Unexpected ast-grep result. Use --raw.');
  const first = text.split('\n', 1).join('');
  const summary = o.verbose || first === text ? text : first + ' … (--verbose)';
  return String(result['file']) + ':' + (start['line'] + 1) + ' ' + summary;
}
