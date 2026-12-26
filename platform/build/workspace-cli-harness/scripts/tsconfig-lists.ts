#!/usr/bin/env bun
// @io-wall-ok filesystem process
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { slashPath } from '@platform/os-shared/slash-path';
import { DESIGN_SYSTEM_PACKAGES } from './design-system-packages';
import {
  asRecord,
  asString,
  optionalField,
  requiredField,
} from './json-checks';
import { isJsonRecord, type JsonRecord } from './json-fields';
import { workspaceDirectories, workspaceGlobs } from './workspace-globs';

export type AliasPackage = {
  readonly dir: string;
  readonly name: string;
  readonly category: string | undefined;
  readonly language: string | undefined;
  readonly exports: JsonRecord;
  readonly sources: ReadonlySet<string>;
};

const SOURCE_FILES = '**/*.{ts,tsx}';

export function rootProject(
  globs: readonly string[],
  packages: readonly AliasPackage[]
): JsonRecord {
  const include = globs
    .filter((glob) => !glob.startsWith('!'))
    .flatMap((glob) => [`${glob}/**/*.ts`, `${glob}/**/*.tsx`]);
  return {
    extends: './tsconfig.base.json',
    compilerOptions: { paths: pathAliases(packages) },
    include: ['apps/*.ts', ...include],
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/web-build/**',
      '**/.cache/**',
      'product/app-shell/app-root-shared/locales/*/messages.ts',
      ...globs
        .filter((glob) => glob.startsWith('!'))
        .map((glob) => glob.slice(1) + '/**'),
    ],
  };
}

function isTypeScript(pkg: AliasPackage): boolean {
  return pkg.language === undefined || pkg.language === 'typescript';
}

function wildcardCandidates(subpath: string): readonly string[] {
  return ['', '.ts', '.tsx', '.d.ts', '/index.ts', '/index.tsx'].map(
    (suffix) => `./src/${subpath}${suffix}`
  );
}

function fileTarget(target: unknown): string | undefined {
  const first: unknown = Array.isArray(target) ? target[0] : target;
  return typeof first === 'string' ? first : undefined;
}

function exactAliases(
  pkg: AliasPackage
): readonly (readonly [string, string])[] {
  return Object.entries(pkg.exports).flatMap(([key, value]) => {
    const target = fileTarget(value);
    if (!key.startsWith('./') || key.includes('*')) return [];
    if (target === undefined || !target.startsWith('./src/')) return [];
    const subpath = key.slice(2);
    if (wildcardCandidates(subpath).includes(target)) return [];
    return [
      [`${pkg.name}/${subpath}`, `./${pkg.dir}/${target.slice(2)}`] as const,
    ];
  });
}

function hasConditionalSubpath(pkg: AliasPackage): boolean {
  return Object.entries(pkg.exports).some(
    ([key, target]) => key.startsWith('./') && isJsonRecord(target)
  );
}

export function pathAliases(
  packages: readonly AliasPackage[]
): Record<string, string[]> {
  const paths: Record<string, string[]> = {};
  const sorted = [...packages].sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const pkg of sorted) {
    if (!isTypeScript(pkg) || pkg.sources.size === 0) continue;
    if (DESIGN_SYSTEM_PACKAGES.has(pkg.dir)) continue;
    if (hasConditionalSubpath(pkg)) continue;
    const wildcard = `${pkg.name}/*`;
    assert.ok(
      paths[wildcard] === undefined,
      `two workspaces are named ${pkg.name}`
    );
    paths[wildcard] = [`./${pkg.dir}/src/*`];
    for (const [alias, target] of exactAliases(pkg)) paths[alias] = [target];
  }
  return paths;
}

const AMBIENT: readonly {
  readonly anchor: string | undefined;
  readonly files: readonly (readonly [string, string])[];
}[] = [
  {
    anchor: undefined,
    files: [['@platform/ts-reset-shared', 'src/ts-reset.ts']],
  },
  {
    anchor: '@product/app-root-shared',
    files: [
      ['@platform/ui-client', 'src/css-modules.d.ts'],
      ['@platform/ui-client', 'src/lucide-icons.d.ts'],
      ['@platform/ui-client', 'src/lingui-augmentation.ts'],
      ['@product/app-root-shared', 'src/vite-env.d.ts'],
    ],
  },
  {
    anchor: '@platform/bun-test-solid-client',
    files: [['@platform/bun-test-solid-client', 'src/jest-dom.d.ts']],
  },
];

function tierOf(path: string): string {
  return present(path.split('/')[0], `${path} has a tier`);
}

function clientSuffix(dir: string): string {
  const match = /-client(?:-[a-z]+)?$/u.exec(basename(dir));
  return present(
    match?.[0],
    `${dir} declares category client, so its name ends in -client`
  );
}

function tierIncludes(
  tier: string,
  packages: readonly AliasPackage[]
): string[] {
  const byName = new Map(packages.map((pkg) => [pkg.name, pkg.dir]));
  return AMBIENT.flatMap(({ anchor, files }) => {
    if (anchor !== undefined && tierOf(byName.get(anchor) ?? '.') !== tier)
      return [];
    return files.map(([name, file]) =>
      slashPath(
        relative(
          tier,
          join(present(byName.get(name), `${name} is a workspace`), file)
        )
      )
    );
  });
}

export function tierProject(
  tier: string,
  globs: readonly string[],
  packages: readonly AliasPackage[]
): JsonRecord {
  const clients = packages.filter(
    (pkg) =>
      isTypeScript(pkg) && pkg.category === 'client' && tierOf(pkg.dir) === tier
  );
  const include = tierIncludes(tier, packages);
  const exclude: string[] = [];
  for (const glob of globs.filter((pattern) => tierOf(pattern) === tier)) {
    const below = slashPath(relative(tier, glob));
    exclude.push(`${below}/node_modules/**`);
    const matcher = new Bun.Glob(glob);
    const suffixes = new Set(
      clients
        .filter((pkg) => matcher.match(pkg.dir))
        .map((pkg) => clientSuffix(pkg.dir))
    );
    for (const suffix of [...suffixes].sort()) {
      const project = `${below}${suffix}`;
      include.push(`${project}/src/**/*.ts`, `${project}/src/**/*.tsx`);
    }
  }
  return {
    extends: '../tsconfig.json',
    compilerOptions: { jsx: 'preserve', jsxImportSource: '@solidjs/web' },
    include,
    exclude,
  };
}

export function tiers(globs: readonly string[]): readonly string[] {
  const included = globs.filter((glob) => !glob.startsWith('!'));
  return [...new Set(included.map(tierOf))].filter((tier) => tier !== 'apps');
}

function readSources(dir: string): ReadonlySet<string> {
  if (!existsSync(join(dir, 'src'))) return new Set();
  return new Set(
    new Bun.Glob(SOURCE_FILES).scanSync({ cwd: join(dir, 'src') })
  );
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function readAliasPackages(root: string): readonly AliasPackage[] {
  return workspaceDirectories(root).map((dir) => {
    const what = `${dir}/package.json`;
    const manifest = asRecord(readJson(join(root, what)), what);
    const exported: unknown = manifest['exports'];
    return {
      dir,
      name: requiredField(manifest, 'name', asString, what),
      category: optionalField(manifest, 'category', asString, what),
      language: optionalField(manifest, 'language', asString, what),
      exports: isJsonRecord(exported) ? exported : {},
      sources: readSources(join(root, dir)),
    };
  });
}

function derivedProjects(root: string): ReadonlyMap<string, JsonRecord> {
  const packages = readAliasPackages(root);
  const globs = workspaceGlobs(root);
  const files = new Map<string, JsonRecord>([
    ['tsconfig.json', rootProject(globs, packages)],
  ]);
  for (const tier of tiers(globs))
    files.set(`${tier}/tsconfig.json`, tierProject(tier, globs, packages));
  return files;
}

function sameJson(path: string, expected: unknown): boolean {
  return (
    existsSync(path) &&
    JSON.stringify(readJson(path)) === JSON.stringify(expected)
  );
}

export function tsconfigDrift(
  root: string,
  derived: ReadonlyMap<string, JsonRecord> = derivedProjects(root)
): string[] {
  return [...derived]
    .filter(([file, content]) => !sameJson(join(root, file), content))
    .map(([file]) => file);
}

export function syncTsconfigLists(root: string): number {
  const derived = derivedProjects(root);
  const drift = tsconfigDrift(root, derived);
  if (drift.length === 0) return 0;
  for (const file of drift)
    writeFileSync(
      join(root, file),
      `${JSON.stringify(derived.get(file), null, 2)}\n`
    );
  const formatted = spawnSync(
    join(root, 'node_modules/.bin/biome'),
    ['format', '--write', ...drift],
    { cwd: root, encoding: 'utf8' }
  );
  assert.ok(formatted.status === 0, `cannot format ${drift.join(', ')}`);
  return drift.length;
}

if (import.meta.main) {
  const root = join(import.meta.dirname, '../../../..');
  process.stdout.write(
    `tsconfig lists: ${String(syncTsconfigLists(root))} files rewritten\n`
  );
}
