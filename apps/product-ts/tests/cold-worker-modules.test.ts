// regression: cold-opening-parses-the-whole-worker
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { splitWorkerModules } from '../scripts/split-worker';

const PACKAGE_DIR = join(import.meta.dir, '..');
const OUT_DIR = join(PACKAGE_DIR, '.cache/cold-worker-modules');
const COLD_READINESS_BYTE_CEILING = 1_500_000;
const FORBIDDEN = [
  'word-tiles-lexicon-enable-data',
  'node-sql-parser',
  'csv-parse',
  'chess.js',
] as const;
const BARE_EXTERNALS = new Set([
  'async_hooks',
  'child_process',
  'crypto',
  'dns',
  'events',
  'fs',
  'http',
  'http2',
  'https',
  'net',
  'os',
  'path',
  'pg-native',
  'process',
  'stream',
  'string_decoder',
  'tls',
  'util',
  'util/types',
  'zlib',
]);

const DYNAMIC_IMPORT = /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
const STATEMENT_SPECIFIER = /(?:from|import)\s*['"]([^'"]+)['"]/g;
const RELATIVE_JS = /['"](\.\/[^'"]+\.js)['"]/g;
const GRAPH_STEP_LIMIT = 1000;

function readModule(name: string): string {
  return readFileSync(join(OUT_DIR, name), 'utf8');
}

function isCommentLine(trimmed: string): boolean {
  return (
    trimmed.startsWith('*') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/*')
  );
}

function startsModuleStatement(trimmed: string): boolean {
  return (
    trimmed.startsWith('import ') ||
    trimmed.startsWith('import"') ||
    trimmed.startsWith("import'") ||
    trimmed.startsWith('export ')
  );
}

function relativeModule(specifier: string | undefined): string | undefined {
  if (
    specifier === undefined ||
    !specifier.startsWith('./') ||
    !specifier.endsWith('.js')
  ) {
    return undefined;
  }
  return specifier.slice(2);
}

function pushRelative(target: string[], specifier: string | undefined): void {
  const name = relativeModule(specifier);
  if (name !== undefined) target.push(name);
}

function readDynamicLine(line: string, dynamicDeps: string[]): void {
  for (const match of line.matchAll(DYNAMIC_IMPORT)) {
    pushRelative(dynamicDeps, match[1]);
  }
}

function readStaticLine(line: string, staticDeps: string[]): void {
  for (const match of line.matchAll(RELATIVE_JS)) {
    pushRelative(staticDeps, match[1]);
  }
}

function moduleLinks(source: string): {
  readonly staticDeps: readonly string[];
  readonly dynamicDeps: readonly string[];
} {
  const staticDeps: string[] = [];
  const dynamicDeps: string[] = [];
  let inStatement = false;
  for (const line of source.split('\n')) {
    const trimmed = line.trimStart();
    if (isCommentLine(trimmed)) continue;
    if (startsModuleStatement(trimmed)) inStatement = true;
    if (inStatement) readStaticLine(line, staticDeps);
    else readDynamicLine(line, dynamicDeps);
    if (inStatement && line.includes(';')) inStatement = false;
  }
  return { staticDeps, dynamicDeps };
}

function staticClosure(entry: string): ReadonlySet<string> {
  const seen = new Set<string>();
  const stack = [entry];
  for (let step = 0; step < GRAPH_STEP_LIMIT && stack.length > 0; step++) {
    const name = stack.pop();
    if (name === undefined || seen.has(name)) continue;
    seen.add(name);
    stack.push(...moduleLinks(readModule(name)).staticDeps);
  }
  if (stack.length > 0) {
    throw new Error('cold module graph exceeded 1000 files');
  }
  return seen;
}

function dynamicNames(name: string): readonly string[] {
  return moduleLinks(readModule(name)).dynamicDeps;
}

function namedDynamic(names: readonly string[], needle: string): string {
  const found = names.find((name) => name.includes(needle));
  if (found === undefined) {
    throw new Error(`missing dynamic import containing ${needle}`);
  }
  return found;
}

function coldReadinessModules(): ReadonlySet<string> {
  const entry = staticClosure('worker.js');
  const health = namedDynamic(dynamicNames('worker.js'), 'root-health-boot');
  const healthStatic = staticClosure(health);
  const database = namedDynamic(dynamicNames(health), 'boot-dependencies');
  return new Set([...entry, ...healthStatic, ...staticClosure(database)]);
}

function reachableModules(roots: ReadonlySet<string>): ReadonlySet<string> {
  const seen = new Set<string>();
  const stack = [...roots];
  for (let step = 0; step < GRAPH_STEP_LIMIT && stack.length > 0; step++) {
    const name = stack.pop();
    if (name === undefined || seen.has(name)) continue;
    seen.add(name);
    const links = moduleLinks(readModule(name));
    stack.push(...links.staticDeps, ...links.dynamicDeps);
  }
  if (stack.length > 0) {
    throw new Error('worker module graph exceeded 1000 files');
  }
  return seen;
}

function databaseModules(): ReadonlySet<string> {
  const health = namedDynamic(dynamicNames('worker.js'), 'root-health-boot');
  const database = namedDynamic(dynamicNames(health), 'boot-dependencies');
  return reachableModules(staticClosure(database));
}

function moduleText(names: ReadonlySet<string>): string {
  return [...names].map((name) => readModule(name)).join('\n');
}

function byteLength(names: ReadonlySet<string>): number {
  let total = 0;
  for (const name of names) total += statSync(join(OUT_DIR, name)).size;
  return total;
}

function noteExternal(specifier: string | undefined, found: Set<string>): void {
  if (
    specifier === undefined ||
    specifier.startsWith('.') ||
    specifier.startsWith('node:') ||
    specifier.startsWith('cloudflare:') ||
    BARE_EXTERNALS.has(specifier)
  ) {
    return;
  }
  found.add(specifier);
}

function readExternals(source: string, found: Set<string>): void {
  let inStatement = false;
  for (const line of source.split('\n')) {
    const trimmed = line.trimStart();
    if (isCommentLine(trimmed)) continue;
    if (startsModuleStatement(trimmed)) inStatement = true;
    const pattern = inStatement ? STATEMENT_SPECIFIER : DYNAMIC_IMPORT;
    for (const match of line.matchAll(pattern)) noteExternal(match[1], found);
    if (inStatement && line.includes(';')) inStatement = false;
  }
}

function unexpectedExternals(): readonly string[] {
  const found = new Set<string>();
  for (const name of readdirSync(OUT_DIR)) {
    if (!name.endsWith('.js')) continue;
    readExternals(readModule(name), found);
  }
  return [...found].sort();
}

test('a cold readiness module graph leaves the product, lexicon, and parsers unloaded', async () => {
  const wrangler = readFileSync(join(PACKAGE_DIR, 'wrangler.toml'), 'utf8');
  expect(wrangler).toContain('main = ".cache/worker-modules/worker.js"');
  expect(wrangler).toContain('no_bundle = true');
  expect(wrangler).toContain('find_additional_modules = true');
  expect(wrangler).toContain('type = "ESModule"');

  await splitWorkerModules({
    entry: join(PACKAGE_DIR, 'src/worker.ts'),
    outdir: OUT_DIR,
    absWorkingDir: join(PACKAGE_DIR, '../..'),
  });

  const worker = readModule('worker.js');
  const cold = coldReadinessModules();
  const text = [...cold].map((name) => readModule(name)).join('\n');
  expect(
    dynamicNames('worker.js').some((name) => name.includes('product-server'))
  ).toBe(true);
  expect([...cold].some((name) => name.includes('product-server'))).toBe(false);
  expect(worker).toContain('as PubSubHub');
  expect(worker).toContain('RoomServer');
  expect(worker).toContain('RoomStorageArchive');
  expect(text).toContain('readinessWithDatabase');
  expect(text).toContain('openSqlClientForBoot');
  expect(text).toContain('pg/lib/client');
  const database = moduleText(databaseModules());
  expect(database).toContain('pg-cloudflare/dist/index.js');
  expect(database).toContain('CloudflareSocket = class');
  expect(database).toContain('cloudflare:sockets');
  expect(database).not.toContain('pg-cloudflare/dist/empty.js');
  for (const forbidden of FORBIDDEN) expect(text).not.toContain(forbidden);
  expect(byteLength(cold)).toBeLessThan(COLD_READINESS_BYTE_CEILING);
  expect(unexpectedExternals()).toEqual([]);
  expect(
    readdirSync(OUT_DIR).filter((name) => name.endsWith('.js')).length
  ).toBeLessThan(1000);
}, 60_000);
