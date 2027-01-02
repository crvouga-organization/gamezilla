// regression: cold-opening-parses-the-whole-worker
// regression: split-worker-bundles-dicebear-art-and-cjs-zod-locales
// regression: cold-readiness-loads-pg-pool-otel-and-cjs-sdk
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  splitWorkerModules,
  type WorkerModuleMetafile,
  type WorkerModuleOutput,
} from '../scripts/split-worker';

const PACKAGE_DIR = join(import.meta.dir, '..');
const OUT_DIR = join(PACKAGE_DIR, '.cache/cold-worker-modules');
const ENTRY_STATIC_BYTE_CEILING = 30_000;
const COLD_READINESS_BYTE_CEILING = 135_000;
const COLD_READINESS_GZIP_CEILING = 50_000;
const COLD_READINESS_MODULE_CEILING = 30;
const COLD_API_BYTE_CEILING = 1_250_000;
const COLD_API_MODULE_CEILING = 70;
const COLD_API_FIRST_USE_PACKAGE = 'obscenity';
const MOUNTED_FIRST_USE_PACKAGE = 'node-sql-parser/build/postgresql';
const FORBIDDEN_COLD_API = [
  'node-sql-parser',
  'platform/sign-in/sign-in-inhouse-server/',
  'platform/db/db-schema-postgres-shared/',
  'product/app-shell/app-root-server/src/scheduled-outbox-round.ts',
  'product/app-shell/app-root-server/src/history-pruning.ts',
] as const;
const TOTAL_WORKER_BYTE_CEILING = 6_900_000;
const TOTAL_WORKER_GZIP_CEILING = 2_050_000;
const FORBIDDEN_COLD = [
  'word-tiles-lexicon-enable-data',
  'node-sql-parser',
  'csv-parse',
  'chess.js',
  '@opentelemetry/',
  'open-request-db-postgres',
  'pg-pool',
  'pg/lib/native',
  'pgpass/lib',
  'split2',
  'hedged-open',
  'read-lanes',
  'caching-secret-store',
  'database-url-policy',
  'worker-http',
  'emulates/',
  'embedded-stripe',
] as const;
const FORBIDDEN_ENTRY = [
  'apps/api/src/pubsub-hub.ts',
  'platform/room/room-shared/src/wire.ts',
  'platform/std/keyword-shared/src/',
  'product/feedback/feedback-shared/src/bug-report.ts',
  'apps/stack/src/retained-asset-store.ts',
  'apps/stack/src/live-journey-report-route.ts',
  'emulates/',
  'embedded-stripe',
] as const;
const FORBIDDEN_WORKER = [
  'pg-pool',
  'pg/lib/native',
  'pgpass/lib',
  '@opentelemetry/sdk-trace-node',
  '@opentelemetry/context-async-hooks',
  'emulates/runtime/dist/admin-ui.js',
  'emulates/ui/dist/system-view.js',
  'emulates/ui/dist/styles.js',
] as const;
const ZOD_TRANSLATION = /\/zod\/v4\/locales\/(?!index\.)([\w-]+)\.[cm]?js$/;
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
const GRAPH_STEP_LIMIT = 1000;

function outputsByName(
  metafile: WorkerModuleMetafile
): ReadonlyMap<string, WorkerModuleOutput> {
  const map = new Map<string, WorkerModuleOutput>();
  for (const [outputPath, output] of Object.entries(metafile.outputs)) {
    map.set(basename(outputPath), output);
  }
  return map;
}

function outputFor(
  outputs: ReadonlyMap<string, WorkerModuleOutput>,
  name: string
): WorkerModuleOutput {
  const output = outputs.get(name);
  if (output === undefined) throw new Error(`missing worker module ${name}`);
  return output;
}

function internalImports(
  output: WorkerModuleOutput,
  kind: 'import-statement' | 'dynamic-import'
): readonly string[] {
  return output.imports
    .filter((entry) => entry.external !== true && entry.kind === kind)
    .map((entry) => basename(entry.path));
}

function staticClosure(
  outputs: ReadonlyMap<string, WorkerModuleOutput>,
  entry: string
): ReadonlySet<string> {
  const seen = new Set<string>();
  const stack = [entry];
  for (let step = 0; step < GRAPH_STEP_LIMIT && stack.length > 0; step++) {
    const name = stack.pop();
    if (name === undefined || seen.has(name)) continue;
    seen.add(name);
    stack.push(
      ...internalImports(outputFor(outputs, name), 'import-statement')
    );
  }
  if (stack.length > 0) {
    throw new Error('cold module graph exceeded 1000 files');
  }
  return seen;
}

function reachableModules(
  outputs: ReadonlyMap<string, WorkerModuleOutput>,
  roots: ReadonlySet<string>
): ReadonlySet<string> {
  const seen = new Set<string>();
  const stack = [...roots];
  for (let step = 0; step < GRAPH_STEP_LIMIT && stack.length > 0; step++) {
    const name = stack.pop();
    if (name === undefined || seen.has(name)) continue;
    seen.add(name);
    const output = outputFor(outputs, name);
    stack.push(
      ...internalImports(output, 'import-statement'),
      ...internalImports(output, 'dynamic-import')
    );
  }
  if (stack.length > 0) {
    throw new Error('worker module graph exceeded 1000 files');
  }
  return seen;
}

function namedDynamic(
  outputs: ReadonlyMap<string, WorkerModuleOutput>,
  from: string,
  needle: string
): string {
  const found = internalImports(
    outputFor(outputs, from),
    'dynamic-import'
  ).find((name) => name.includes(needle));
  if (found === undefined) {
    throw new Error(`missing dynamic import containing ${needle} from ${from}`);
  }
  return found;
}

function coldReadinessModules(
  outputs: ReadonlyMap<string, WorkerModuleOutput>
): ReadonlySet<string> {
  const entry = staticClosure(outputs, 'worker.js');
  const health = namedDynamic(outputs, 'worker.js', 'root-health-boot');
  const healthStatic = staticClosure(outputs, health);
  const database = namedDynamic(outputs, health, 'readiness-db');
  return new Set([
    ...entry,
    ...healthStatic,
    ...staticClosure(outputs, database),
  ]);
}

function databaseModules(
  outputs: ReadonlyMap<string, WorkerModuleOutput>
): ReadonlySet<string> {
  const health = namedDynamic(outputs, 'worker.js', 'root-health-boot');
  const database = namedDynamic(outputs, health, 'readiness-db');
  return reachableModules(outputs, staticClosure(outputs, database));
}

function inputPaths(
  outputs: ReadonlyMap<string, WorkerModuleOutput>,
  names: Iterable<string>
): readonly string[] {
  const seen = new Set<string>();
  for (const name of names) {
    for (const [input, info] of Object.entries(
      outputFor(outputs, name).inputs
    )) {
      if (info.bytesInOutput > 0) seen.add(input);
    }
  }
  return [...seen].sort();
}

function externalSpecifiers(
  outputs: ReadonlyMap<string, WorkerModuleOutput>,
  names: Iterable<string>
): readonly string[] {
  const seen = new Set<string>();
  for (const name of names) {
    for (const entry of outputFor(outputs, name).imports) {
      if (entry.external === true) seen.add(entry.path);
    }
  }
  return [...seen].sort();
}

function unexpectedExternals(
  outputs: ReadonlyMap<string, WorkerModuleOutput>
): readonly string[] {
  return externalSpecifiers(outputs, outputs.keys()).filter(
    (specifier) =>
      !specifier.startsWith('node:') &&
      !specifier.startsWith('cloudflare:') &&
      !BARE_EXTERNALS.has(specifier)
  );
}

function byteLength(names: Iterable<string>): number {
  let total = 0;
  for (const name of names) total += statSync(join(OUT_DIR, name)).size;
  return total;
}

function gzipByteLength(names: Iterable<string>): number {
  let total = 0;
  for (const name of names) {
    total += gzipSync(readFileSync(join(OUT_DIR, name))).byteLength;
  }
  return total;
}

function assertColdReadinessGraph(
  outputs: ReadonlyMap<string, WorkerModuleOutput>
): ReadonlySet<string> {
  const worker = readFileSync(join(OUT_DIR, 'worker.js'), 'utf8');
  const entry = staticClosure(outputs, 'worker.js');
  const entryInputs = inputPaths(outputs, entry);
  const cold = coldReadinessModules(outputs);
  const coldInputs = inputPaths(outputs, cold);

  expect(byteLength(entry)).toBeLessThan(ENTRY_STATIC_BYTE_CEILING);
  for (const forbidden of FORBIDDEN_ENTRY) {
    expect(entryInputs.some((path) => path.includes(forbidden))).toBe(false);
  }
  expect(
    internalImports(outputFor(outputs, 'worker.js'), 'dynamic-import').some(
      (name) => name.includes('readiness-db')
    )
  ).toBe(true);
  expect(
    internalImports(outputFor(outputs, 'worker.js'), 'dynamic-import').some(
      (name) => name.includes('product-server')
    )
  ).toBe(true);
  expect([...cold].some((name) => name.includes('product-server'))).toBe(false);
  expect(worker).toContain('PubSubHub');
  expect(worker).toContain('RoomServer');
  expect(worker).toContain('RoomStorageArchive');
  expect(
    coldInputs.some((path) =>
      path.endsWith('product/app-shell/app-root-server/src/readiness.ts')
    )
  ).toBe(true);
  expect(
    coldInputs.some((path) => path.endsWith('apps/api/src/readiness-db.ts'))
  ).toBe(true);
  expect(
    coldInputs.some((path) =>
      path.endsWith(
        'product/app-shell/app-root-server/src/open-readiness-db-postgres.ts'
      )
    )
  ).toBe(true);
  expect(coldInputs.some((path) => path.includes('pg/lib/client'))).toBe(true);
  for (const forbidden of FORBIDDEN_COLD) {
    expect(coldInputs.some((path) => path.includes(forbidden))).toBe(false);
  }
  return cold;
}

function assertDatabaseModules(
  outputs: ReadonlyMap<string, WorkerModuleOutput>
): void {
  const dbModules = databaseModules(outputs);
  const dbInputs = inputPaths(outputs, dbModules);
  const dbExternals = externalSpecifiers(outputs, dbModules);
  expect(
    dbInputs.some((path) => path.includes('pg-cloudflare/dist/index.js'))
  ).toBe(true);
  expect(dbExternals).toContain('cloudflare:sockets');
  expect(
    dbInputs.some((path) => path.includes('pg-cloudflare/dist/empty.js'))
  ).toBe(false);
}

function assertColdApiGraph(
  outputs: ReadonlyMap<string, WorkerModuleOutput>
): void {
  const api = namedDynamic(outputs, 'worker.js', 'product-server');
  const cold = staticClosure(outputs, api);
  const inputs = inputPaths(outputs, cold);
  expect(
    inputs.filter((path) =>
      /\/(paddle-(api|subscription)|apple-subscription|google-subscription|embedded-stripe)\.ts$|\/emulates\//.test(
        path
      )
    )
  ).toEqual([]);
  expect(cold.size).toBeLessThanOrEqual(COLD_API_MODULE_CEILING);
  expect(byteLength(cold)).toBeLessThan(COLD_API_BYTE_CEILING);
  for (const name of cold)
    expect(readFileSync(join(OUT_DIR, name), 'utf8')).not.toContain(
      'json-schema.org'
    );
  expect(inputs).toContain(
    `package-loaded-on-first-use:${COLD_API_FIRST_USE_PACKAGE}`
  );
  for (const forbidden of FORBIDDEN_COLD_API)
    expect(inputs.filter((path) => path.includes(forbidden))).toEqual([]);
  const mounted = staticClosure(
    outputs,
    namedDynamic(outputs, api, 'product-server-mount')
  );
  expect(inputPaths(outputs, mounted)).toContain(
    `package-loaded-on-first-use:${MOUNTED_FIRST_USE_PACKAGE}`
  );
}

function assertWholeWorkerHygiene(
  outputs: ReadonlyMap<string, WorkerModuleOutput>,
  cold: ReadonlySet<string>
): void {
  const allModules = readdirSync(OUT_DIR).filter((name) =>
    name.endsWith('.js')
  );
  const allInputs = inputPaths(outputs, outputs.keys());
  expect(allInputs.filter((path) => path.includes('@dicebear/'))).toEqual([]);
  for (const forbidden of FORBIDDEN_WORKER) {
    expect(allInputs.filter((path) => path.includes(forbidden))).toEqual([]);
  }
  expect(
    allInputs.filter(
      (path) =>
        path.includes('@opentelemetry') &&
        (path.includes('/build/src/') || path.endsWith('.cjs'))
    )
  ).toEqual([]);
  const zodTranslations = allInputs.flatMap((path) => {
    const match = ZOD_TRANSLATION.exec(path);
    return match?.[1] === undefined ? [] : [match[1]];
  });
  expect(zodTranslations).toEqual(['en']);
  expect(cold.size).toBeLessThanOrEqual(COLD_READINESS_MODULE_CEILING);
  expect(byteLength(cold)).toBeLessThan(COLD_READINESS_BYTE_CEILING);
  expect(gzipByteLength(cold)).toBeLessThan(COLD_READINESS_GZIP_CEILING);
  expect(byteLength(allModules)).toBeLessThan(TOTAL_WORKER_BYTE_CEILING);
  expect(gzipByteLength(allModules)).toBeLessThan(TOTAL_WORKER_GZIP_CEILING);
  expect(unexpectedExternals(outputs)).toEqual([]);
  expect(allModules.length).toBeLessThan(1000);
}

async function assertBundledContracts(
  outputs: ReadonlyMap<string, WorkerModuleOutput>
) {
  const api = namedDynamic(outputs, 'worker.js', 'product-server');
  const mount = namedDynamic(outputs, api, 'product-server-mount');
  const { mountProductApp } = await import(join(OUT_DIR, mount));
  const { app } = await mountProductApp({
    serverEnv: { featureFlags: { push_notifications: false } },
    rooms: {},
    billing: null,
  });
  const manifest = JSON.parse(
    readFileSync(join(PACKAGE_DIR, '../api/contract-manifest.json'), 'utf8')
  );
  expect(manifest).toMatchObject({
    queries: Object.keys(app.queries).sort(),
    mutations: Object.keys(await app.mutations()).sort(),
  });
  const dictionary = [...outputs.keys()].find((name) =>
    name.startsWith('word-tiles-lexicon-enable-data-')
  );
  if (!dictionary) throw new Error('Missing ENABLE dictionary');
  const { ENABLE_WORDS } = await import(join(OUT_DIR, dictionary));
  expect(createHash('sha256').update(ENABLE_WORDS).digest('hex')).toBe(
    'e64649d011abd1978702257604695466e6676ee46223120e9b2c7713b5f510f6'
  );
}

test('a cold readiness module graph leaves the product, lexicon, parsers, DiceBear art, and non-English zod locales unloaded', async () => {
  const wrangler = readFileSync(join(PACKAGE_DIR, 'wrangler.toml'), 'utf8');
  expect(wrangler).toContain('main = ".cache/worker-modules/worker.js"');
  expect(wrangler).toContain('no_bundle = true');
  expect(wrangler).toContain('find_additional_modules = true');
  expect(wrangler).toContain('type = "ESModule"');

  const metafile = await splitWorkerModules({
    entry: join(PACKAGE_DIR, 'src/worker.ts'),
    outdir: OUT_DIR,
    absWorkingDir: join(PACKAGE_DIR, '../..'),
  });

  const outputs = outputsByName(metafile);
  const cold = assertColdReadinessGraph(outputs);
  assertDatabaseModules(outputs);
  assertColdApiGraph(outputs);
  assertWholeWorkerHygiene(outputs, cold);
  await assertBundledContracts(outputs);
}, 60_000);
