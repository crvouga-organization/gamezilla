// @io-wall-ok dynamic filesystem
import { compileFunction } from 'node:vm';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { BunPlugin } from 'bun';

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
  'clearInterval',
  'clearTimeout',
  'console',
  'crypto',
  'document',
  'fetch',
  'indexedDB',
  'localStorage',
  'location',
  'navigator',
  'performance',
  'process',
  'sessionStorage',
  'setInterval',
  'setTimeout',
  'window',
] as const;

export type BrowserGlobals = Partial<
  Readonly<Record<(typeof BROWSER_NAMES)[number], unknown>>
> & { readonly own?: object };

export type Script = (globals: BrowserGlobals) => {
  readonly scope: object;
  readonly exported: unknown;
};

function scopeWith({ own = {}, ...globals }: BrowserGlobals): object {
  const missing = Object.fromEntries(
    BROWSER_NAMES.map((name) => [name, undefined])
  );
  const scope: object = Object.create(globalThis, {
    ...Object.getOwnPropertyDescriptors({ ...missing, ...globals }),
    ...Object.getOwnPropertyDescriptors(own),
  });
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

export async function bundleScript(
  entrypoint: string,
  how: {
    readonly plugins?: readonly BunPlugin[];
    readonly define?: Readonly<Record<string, string>>;
  } = {}
): Promise<Script> {
  const { outputs } = await Bun.build({
    entrypoints: [entrypoint],
    format: 'cjs',
    target: 'browser',
    plugins: [...(how.plugins ?? [])],
    define: { ...how.define },
  });
  const [script] = outputs;
  assert.defined(script, `${entrypoint} was not bundled`);
  return scriptOf(await script.text(), entrypoint);
}
