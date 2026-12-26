// @io-wall-ok filesystem process environment build dynamic

import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { threadId } from 'node:worker_threads';
import { transformSync } from '@babel/core';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { plugin } from 'bun';

import { publishCacheFile } from '../src/cache-file';
import { compileCssModule } from '../src/css-module';
import { rememberNativeEvent } from '../src/native-event';

process.env.NODE_ENV = process.env.NODE_ENV ?? 'test';

const configFile = require.resolve('../src/babel.config.cjs');

const WORKSPACE_TSX_FILTER = /^(?!.*[\\/]node_modules[\\/]).*\.tsx$/;
const CSS_FILTER = /\.css$/;
const MEDIA_FILTER = /\.(?:mp3|wav|ogg|png|jpe?g|gif|webp|svg|woff2?|ttf)$/;

const LINGUI_ACTIVATE =
  'import { i18n as __gzLingui } from "@lingui/core"; ' +
  'if (__gzLingui.locale == null || __gzLingui.locale === "") { ' +
  '__gzLingui.loadAndActivate({ locale: "en", messages: {} }); } ';

const CACHE_DIR = join(
  import.meta.dirname,
  '../node_modules/.cache/bun-test-solid'
);
const TRANSFORM_MANIFESTS = [
  require.resolve('@babel/core/package.json'),
  require.resolve('@babel/preset-typescript/package.json'),
  require.resolve(
    '@babel/plugin-transform-explicit-resource-management/package.json'
  ),
  require.resolve('@lingui/babel-plugin-lingui-macro/package.json'),
  require.resolve('@solidjs/babel-plugin/package.json'),
] as const;
const workspaceRoot = findWorkspaceRoot(import.meta.dirname);
const CACHE_SALT = [
  readFileSync(configFile, 'utf8'),
  readFileSync(import.meta.filename, 'utf8'),
  readFileSync(join(workspaceRoot, 'apps/lingui.config.ts'), 'utf8'),
  readFileSync(
    join(
      workspaceRoot,
      'platform/build/workspace-cli-harness/catalog/lingui-scope.ts'
    ),
    'utf8'
  ),
  ...TRANSFORM_MANIFESTS.map((path) => readFileSync(path, 'utf8')),
  process.env.NODE_ENV ?? '',
  process.env['VITE_TEST_HOOKS'] ?? '',
].join('\0');

function cachedTransform(path: string, source: string): string {
  const key = Bun.hash(`${CACHE_SALT}\0${path}\0${source}`).toString(36);
  const file = join(CACHE_DIR, `${key}.js`);
  try {
    return readFileSync(file, 'utf8');
  } catch {
    const code = transformSolidTsx(path, source);
    mkdirSync(CACHE_DIR, { recursive: true });
    publishCacheFile(
      { writeFileSync, renameSync, rmSync },
      file,
      `${file}.${process.pid}.${threadId}.tmp`,
      code
    );
    return code;
  }
}

function transformSolidTsx(path: string, source: string): string {
  const result = transformSync(source, {
    filename: path,
    babelrc: false,
    configFile,
    sourceMaps: 'inline',
    parserOpts: {
      plugins: ['typescript', 'jsx', 'explicitResourceManagement'],
    },
  });
  const code = result?.code ?? source;
  return code.includes('@lingui/core') ? `${LINGUI_ACTIVATE}${code}` : code;
}

function cssModule(path: string): { contents: string; loader: 'js' } {
  if (path.endsWith('.module.css')) {
    return {
      contents: `export default ${JSON.stringify(compileCssModule(path, readFileSync(path, 'utf8')).classes)};`,
      loader: 'js',
    };
  }
  return { contents: 'export {};', loader: 'js' };
}

function manifestField(file: string, key: string): unknown {
  const manifest: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof manifest !== 'object' || manifest === null)
    throw new Error(`Invalid manifest: ${file}`);
  return Reflect.get(manifest, key);
}

function findWorkspaceRoot(start: string): string {
  let dir = start;
  for (let level = 0; level <= start.length; level++) {
    const file = join(dir, 'package.json');
    if (existsSync(file) && manifestField(file, 'workspaces') !== undefined)
      return dir;
    const parent = dirname(dir);
    if (dir === parent) break;
    dir = parent;
  }
  throw new Error(`No workspace root above ${start}`);
}

function workspaceManifests(root: string): Set<string> {
  const patterns = manifestField(join(root, 'package.json'), 'workspaces');
  if (!Array.isArray(patterns) || !patterns.every((p) => typeof p === 'string'))
    throw new Error(`Expected workspace globs in ${root}/package.json`);
  const files = new Set<string>();
  for (const pattern of patterns) {
    const glob = new Bun.Glob(`${pattern}/package.json`);
    for (const file of glob.scanSync({ cwd: root })) files.add(file);
  }
  return files;
}

function workspaceScopes(root: string): Set<string> {
  const names = new Set<string>();
  const scopes = new Set<string>();
  for (const file of workspaceManifests(root)) {
    const name = manifestField(join(root, file), 'name');
    if (
      typeof name !== 'string' ||
      !/^@(apps|libs|pkgs|product|platform)\//.test(name)
    )
      throw new Error(`Expected a scoped workspace name in ${file}`);
    if (names.has(name)) throw new Error(`Duplicate workspace name: ${name}`);
    names.add(name);
    const scope = name.slice(0, name.indexOf('/'));
    if (scope !== '@apps') scopes.add(scope);
  }
  return scopes;
}

const scopes = workspaceScopes(workspaceRoot);
const WORKSPACE_IMPORT = /^@[^/]+\//;

export function createWorkspaceResolver(
  resolve: (specifier: string, directory: string) => string
): (args: { path: string; importer: string }) => { path: string } | undefined {
  let resolving = false;
  return (args) => {
    if (!scopes.has(args.path.split('/')[0] ?? '') || resolving) return;
    resolving = true;
    try {
      return { path: resolve(args.path, dirname(args.importer)) };
    } finally {
      resolving = false;
    }
  };
}

plugin({
  name: 'bun-test-solid',
  setup(build) {
    build.onResolve(
      { filter: WORKSPACE_IMPORT },
      createWorkspaceResolver((specifier, directory) =>
        Bun.resolveSync(specifier, directory)
      )
    );
    build.onLoad({ filter: WORKSPACE_TSX_FILTER }, (args) => ({
      contents: cachedTransform(args.path, readFileSync(args.path, 'utf8')),
      loader: 'js',
    }));
    build.onLoad({ filter: CSS_FILTER }, (args) => cssModule(args.path));
    build.onResolve({ filter: /\.(?:svg|webp)\?inline$/ }, (args) => ({
      path: resolve(
        dirname(args.importer),
        args.path.slice(0, -'?inline'.length)
      ),
      namespace: 'inline-image',
    }));
    build.onLoad({ filter: /.*/, namespace: 'inline-image' }, ({ path }) => {
      const type =
        extname(path) === '.svg' ? 'svg+xml' : extname(path).slice(1);
      const data = readFileSync(path).toString('base64');
      return {
        contents: `export default "data:image/${type};base64,${data}";`,
        loader: 'js',
      };
    });
    build.onLoad({ filter: MEDIA_FILTER }, (args) => ({
      contents: `module.exports = ${JSON.stringify(args.path)};`,
      loader: 'js',
    }));
  },
});

const KEEP_BUN_GLOBALS = [
  'fetch',
  'Request',
  'Response',
  'Headers',
  'FormData',
  'Blob',
  'File',
  'URL',
  'URLSearchParams',
  'TextEncoder',
  'TextDecoder',
  'AbortController',
  'AbortSignal',
  'ReadableStream',
  'WritableStream',
  'TransformStream',
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'setImmediate',
  'clearImmediate',
  'queueMicrotask',
  'structuredClone',
  'crypto',
  'performance',
  'MessageChannel',
  'MessagePort',
  'BroadcastChannel',
  'WebSocket',
  'atob',
  'btoa',
] as const;

const DEFAULT_WINDOW = { width: 1024, height: 768 };

type HappyDomApi = {
  setViewport(viewport: { width: number; height: number }): void;
  setURL(url: string): void;
};

function isHappyDomApi(value: unknown): value is HappyDomApi {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'setViewport') === 'function' &&
    typeof Reflect.get(value, 'setURL') === 'function'
  );
}

function happyDomApi(view: Window): HappyDomApi {
  const api: unknown = Reflect.get(view, 'happyDOM');
  if (isHappyDomApi(api)) return api;
  throw new TypeError('setDomWindow needs the happy-dom window API');
}

export function setDomWindow(options: {
  readonly width: number;
  readonly height: number;
  readonly url?: string;
}): void {
  const happyDOM = happyDomApi(window);
  happyDOM.setViewport({ width: options.width, height: options.height });
  if (options.url !== undefined) happyDOM.setURL(options.url);
}

function stringifyTextContent(): void {
  const prototype = window.Element.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'textContent');
  const assign = descriptor?.set;
  if (descriptor === undefined || assign === undefined) return;
  Object.defineProperty(prototype, 'textContent', {
    ...descriptor,
    set(this: Element, value: string | number | boolean | null | undefined) {
      assign.call(this, value == null ? '' : String(value));
    },
  });
}

if (typeof document === 'undefined') {
  const saved = new Map<string, PropertyDescriptor>();
  const preserveDispatch = typeof globalThis.postMessage === 'function';
  const nativeEvent = globalThis.Event;
  const workerGlobals = preserveDispatch
    ? [
        'postMessage',
        'addEventListener',
        'removeEventListener',
        'dispatchEvent',
        'onmessage',
        'onmessageerror',
      ]
    : [];
  for (const key of [...KEEP_BUN_GLOBALS, ...workerGlobals]) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    if (descriptor !== undefined) saved.set(key, descriptor);
  }
  GlobalRegistrator.register({
    ...DEFAULT_WINDOW,
    url: 'http://localhost:3000/',
  });
  for (const [key, descriptor] of saved) {
    Object.defineProperty(globalThis, key, descriptor);
  }
  if (preserveDispatch) rememberNativeEvent(nativeEvent);
  stringifyTextContent();
}

if (typeof Symbol.dispose !== 'symbol') {
  Object.defineProperty(Symbol, 'dispose', {
    value: Symbol.for('Symbol.dispose'),
    configurable: true,
    enumerable: false,
    writable: false,
  });
}
if (typeof Symbol.asyncDispose !== 'symbol') {
  Object.defineProperty(Symbol, 'asyncDispose', {
    value: Symbol.for('Symbol.asyncDispose'),
    configurable: true,
    enumerable: false,
    writable: false,
  });
}
