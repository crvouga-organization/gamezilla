// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type {
  BrowserGlobals,
  Script,
} from '@pkgs/browser-model-harness-ts/scripts';
import { bundleScript } from '@pkgs/browser-model-harness-ts/scripts';
import type { BunPlugin } from 'bun';
import type { startPage } from './page-script';

const CLIENT = '@pkgs/sql-client-sqlite-web-client-ts';
const SCRIPT_URL = 'https://app.example/sql-workers/sqlite-worker.js';

export type ProductScripts = {
  readonly page: (globals: BrowserGlobals) => typeof startPage;
  readonly sharedWorker: Script;
  readonly databaseWorker: Script;
  readonly database: WebAssembly.Module;
};

async function bundled(
  entrypoint: string,
  plugins: readonly BunPlugin[]
): Promise<Script> {
  const script = await bundleScript(entrypoint, {
    plugins,
    define: {
      'import.meta.url': JSON.stringify(SCRIPT_URL),
      sqlite3Worker1Promiser: 'globalThis.sqlite3Worker1Promiser',
    },
  });
  assert.defined(script, `${entrypoint} was not bundled`);
  return script;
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
