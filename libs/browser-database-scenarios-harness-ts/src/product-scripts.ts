// @io-wall-ok filesystem dynamic
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileFunction } from 'node:vm';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { BunPlugin } from 'bun';
import type { startPage } from './page-script';

const CLIENT = '@pkgs/sql-client-sqlite-web-client-ts';
const SCRIPT_URL = 'https://app.example/sql-workers/sqlite-worker.js';

const BROWSER_NAMES = [
  'BroadcastChannel',
  'Date',
  'FileSystemDirectoryHandle',
  'FileSystemFileHandle',
  'FileSystemHandle',
  'Math',
  'SharedWorker',
  'WebAssembly',
  'Worker',
  'WorkerGlobalScope',
  'console',
  'crypto',
  'document',
  'fetch',
  'location',
  'navigator',
  'process',
  'window',
] as const;

export type BrowserGlobals = Partial<
  Readonly<Record<(typeof BROWSER_NAMES)[number], unknown>>
> & { readonly own?: Readonly<Record<string, unknown>> };

type Script = (globals: BrowserGlobals) => {
  readonly scope: object;
  readonly exported: unknown;
};

export type ProductScripts = {
  readonly page: (globals: BrowserGlobals) => typeof startPage;
  readonly sharedWorker: Script;
  readonly databaseWorker: Script;
  readonly database: WebAssembly.Module;
};

function scopeWith({ own, ...globals }: BrowserGlobals): object {
  const missing = Object.fromEntries(
    BROWSER_NAMES.map((name) => [name, undefined])
  );
  const scope: object = Object.create(
    globalThis,
    Object.getOwnPropertyDescriptors({ ...missing, ...globals, ...own })
  );
  return Object.defineProperties(scope, {
    globalThis: { value: scope },
    self: { value: scope },
  });
}

function scriptOf(code: string, filename: string): Script {
  const run: unknown = compileFunction(
    code,
    ['module', 'globalThis', 'self', ...BROWSER_NAMES],
    { filename }
  );
  assert.ok(typeof run === 'function', 'a compiled script is a function');
  return (globals) => {
    const scope = scopeWith(globals);
    const page: { exports: unknown } = { exports: {} };
    Reflect.apply(run, undefined, [
      page,
      scope,
      scope,
      ...BROWSER_NAMES.map((name) => globals[name]),
    ]);
    return { scope, exported: page.exports };
  };
}

async function bundled(
  entrypoint: string,
  plugins: readonly BunPlugin[]
): Promise<Script> {
  const { outputs } = await Bun.build({
    entrypoints: [entrypoint],
    format: 'cjs',
    target: 'browser',
    plugins: [...plugins],
    define: {
      'import.meta.url': JSON.stringify(SCRIPT_URL),
      sqlite3Worker1Promiser: 'globalThis.sqlite3Worker1Promiser',
    },
  });
  const [script] = outputs;
  assert.defined(script, `${entrypoint} was not bundled`);
  return scriptOf(await script.text(), entrypoint);
}

function isPageScript(
  exported: unknown
): exported is { readonly startPage: typeof startPage } {
  return (
    typeof exported === 'object' &&
    exported !== null &&
    'startPage' in exported &&
    typeof exported.startPage === 'function'
  );
}

function fileOf(specifier: string): string {
  return Bun.resolveSync(specifier, import.meta.dir);
}

export async function bundleProductScripts(
  plugins: readonly BunPlugin[] = []
): Promise<ProductScripts> {
  const [page, sharedWorker, databaseWorker] = await Promise.all([
    bundled(join(import.meta.dir, 'page-script.ts'), plugins),
    bundled(fileOf(`${CLIENT}/db-host-shared-worker`), plugins),
    bundled(fileOf(`${CLIENT}/sqlite-worker-entry`), plugins),
  ]);
  return {
    page: (globals) => {
      const { exported } = page(globals);
      assert.ok(isPageScript(exported), 'the page script starts a page');
      return exported.startPage;
    },
    sharedWorker,
    databaseWorker,
    database: new WebAssembly.Module(
      readFileSync(fileOf('@sqlite.org/sqlite-wasm/sqlite3.wasm'))
    ),
  };
}
