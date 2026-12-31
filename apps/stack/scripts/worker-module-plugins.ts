import { createRequire, isBuiltin } from 'node:module';
import { dirname, join } from 'node:path';
import {
  CERTIFICATE_CHECKS,
  refusingCertificates,
} from './passkeys-without-certificates';
import { withoutJsonSchemas, ZOD_SCHEMAS } from './zod-without-json-schemas';

const fromHere = createRequire(import.meta.url);
const fromWrangler = createRequire(fromHere.resolve('wrangler/package.json'));

const COMPATIBILITY_DATE = '2026-09-21';
const OPTIONAL_EXTERNAL_PACKAGES = new Set(['pg-native']);
const COMPATIBILITY_FLAGS = [
  'nodejs_compat',
  'no_handle_cross_request_promise_resolution',
];
const NODE_BUILTIN_NAMESPACE = 'node-built-in-modules';
const UNENV_ALIAS_NAMESPACE = 'required-unenv-alias';
const UNENV_GLOBAL_NAMESPACE = 'unenv-global';
const WORKER_PG_NAMESPACE = 'worker-pg-client';
const WORKER_PGPASS_NAMESPACE = 'worker-pgpass-noop';
const FIRST_USE_NAMESPACE = 'package-loaded-on-first-use';
const NATIVE_BIG_INTEGER_NAMESPACE = 'native-big-integer';

const FIRST_USE_PACKAGES: Readonly<Record<string, string>> = {
  'node-sql-parser/build/postgresql': `
export const Parser = function () {
  return new (require('node-sql-parser/build/postgresql').Parser)();
};
`,
  obscenity: `
const loaded = () => require('obscenity');
export const englishDataset = { build: () => loaded().englishDataset.build() };
export const englishRecommendedTransformers = {
  get blacklistMatcherTransformers() {
    return loaded().englishRecommendedTransformers.blacklistMatcherTransformers;
  },
  get whitelistMatcherTransformers() {
    return loaded().englishRecommendedTransformers.whitelistMatcherTransformers;
  },
};
export const RegExpMatcher = function (options) {
  return new (loaded().RegExpMatcher)(options);
};
export const TextCensor = function () {
  return new (loaded().TextCensor)();
};
`,
};

type UnenvModule = string | readonly [string, string];

type UnenvEnv = {
  readonly alias: Readonly<Record<string, string>>;
  readonly inject: Readonly<Record<string, UnenvModule>>;
  readonly external: readonly string[];
  readonly polyfill: readonly string[];
};

type OnResolveArgs = {
  readonly path: string;
  readonly kind: string;
  readonly resolveDir: string;
  readonly namespace: string;
};

type OnResolveResult = {
  readonly path: string;
  readonly external?: boolean;
  readonly namespace?: string;
};

type OnLoadArgs = { readonly path: string; readonly suffix: string };

type OnLoadResult = {
  readonly contents: string;
  readonly loader: 'js';
  readonly resolveDir?: string;
};

type PluginBuild = {
  initialOptions: { inject?: string[] };
  onResolve(
    options: { readonly filter: RegExp },
    callback: (args: OnResolveArgs) => OnResolveResult | undefined
  ): void;
  onLoad(
    options: { readonly filter: RegExp; readonly namespace?: string },
    callback: (args: OnLoadArgs) => OnLoadResult
  ): void;
};

export type WorkerModulePlugin = {
  readonly name: string;
  setup(build: PluginBuild): Promise<void> | void;
};

type NodeCompat = {
  readonly env: UnenvEnv;
  readonly nodeModules: RegExp;
};

type InjectBinding = {
  readonly injectedName: string;
  readonly exportName: string;
  readonly importName: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function recordOf(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`${label} is not a module`);
  return value;
}

function stringRecord(
  value: unknown
): Readonly<Record<string, string>> | undefined {
  if (!isRecord(value)) return undefined;
  const record: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item !== 'string') return undefined;
    record[key] = item;
  }
  return record;
}

function stringArray(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') return undefined;
    items.push(item);
  }
  return items;
}

function unenvModule(value: unknown): UnenvModule | undefined {
  if (typeof value === 'string') return value;
  if (
    Array.isArray(value) &&
    typeof value[0] === 'string' &&
    typeof value[1] === 'string'
  ) {
    return [value[0], value[1]];
  }
  return undefined;
}

function injectMap(
  value: unknown
): Readonly<Record<string, UnenvModule>> | undefined {
  if (!isRecord(value)) return undefined;
  const inject: Record<string, UnenvModule> = {};
  for (const [name, moduleName] of Object.entries(value)) {
    const read = unenvModule(moduleName);
    if (read === undefined) return undefined;
    inject[name] = read;
  }
  return inject;
}

function envOf(value: unknown): UnenvEnv {
  const env = isRecord(value) ? value['env'] : undefined;
  const alias = isRecord(env) ? stringRecord(env['alias']) : undefined;
  const inject = isRecord(env) ? injectMap(env['inject']) : undefined;
  const external = isRecord(env) ? stringArray(env['external']) : undefined;
  const polyfill = isRecord(env) ? stringArray(env['polyfill']) : undefined;
  if (
    alias === undefined ||
    inject === undefined ||
    external === undefined ||
    polyfill === undefined
  ) {
    throw new Error('unenv defineEnv returned no usable env');
  }
  return { alias, inject, external, polyfill };
}

function callPreset(
  preset: Record<string, unknown>,
  unenv: Record<string, unknown>
): unknown {
  const defineEnv = unenv['defineEnv'];
  const getCloudflarePreset = preset['getCloudflarePreset'];
  if (
    typeof defineEnv !== 'function' ||
    typeof getCloudflarePreset !== 'function'
  ) {
    throw new Error('unenv preset is missing defineEnv or getCloudflarePreset');
  }
  return defineEnv({
    presets: [
      getCloudflarePreset({
        compatibilityDate: COMPATIBILITY_DATE,
        compatibilityFlags: COMPATIBILITY_FLAGS,
      }),
      { alias: { debug: 'debug' } },
    ],
    npmShims: true,
  });
}

function unenvPresetEntry(): string {
  return join(
    dirname(fromHere.resolve('wrangler/package.json')),
    '../@cloudflare/unenv-preset/dist/index.mjs'
  );
}

function nodeCompat(): NodeCompat {
  const unenv = recordOf(fromWrangler('unenv'), 'unenv');
  const preset = recordOf(
    fromWrangler(unenvPresetEntry()),
    '@cloudflare/unenv-preset'
  );
  const names = stringArray(preset['nonPrefixedNodeModules']);
  if (names === undefined) {
    throw new Error('unenv preset is missing nonPrefixedNodeModules');
  }
  return {
    env: envOf(callPreset(preset, unenv)),
    nodeModules: new RegExp(`^(${names.join('|')}|node:.+)$`),
  };
}

function installNodeRequireShim(build: PluginBuild, filter: RegExp): void {
  build.onResolve({ filter }, (args) =>
    args.kind === 'require-call'
      ? { path: args.path, namespace: NODE_BUILTIN_NAMESPACE }
      : undefined
  );
  build.onLoad({ filter: /.*/, namespace: NODE_BUILTIN_NAMESPACE }, (args) => ({
    contents: `import libDefault from '${args.path}';\nmodule.exports = libDefault;\n`,
    loader: 'js',
  }));
}

function absoluteAliases(
  alias: Readonly<Record<string, string>>
): Readonly<Record<string, string>> {
  const absolute: Record<string, string> = {};
  for (const [name, target] of Object.entries(alias)) {
    try {
      absolute[name] = fromWrangler.resolve(target);
    } catch {
      continue;
    }
  }
  return absolute;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function aliasFilter(names: readonly string[]): RegExp {
  if (names.length === 0) return /$^/;
  return new RegExp(`^(${names.map(escapeRegExp).join('|')})$`);
}

function isUnenvShim(target: string): boolean {
  return target.startsWith('unenv/npm/') || target.startsWith('unenv/mock/');
}

function resolveAlias(
  args: OnResolveArgs,
  env: UnenvEnv,
  absolute: Readonly<Record<string, string>>
): OnResolveResult | undefined {
  const target = env.alias[args.path];
  if (target === undefined) return undefined;
  if (args.kind === 'require-call' && isUnenvShim(target)) {
    return { path: args.path, namespace: UNENV_ALIAS_NAMESPACE };
  }
  const path = absolute[args.path];
  if (path === undefined) return undefined;
  return { path, external: env.external.includes(target) };
}

function cjsFromEsm(specifier: string): string {
  return `import * as esm from '${specifier}';
module.exports = Object.entries(esm)
  .filter(([key]) => key !== 'default')
  .reduce((commonjs, [key, value]) => Object.defineProperty(commonjs, key, { value, enumerable: true }), 'default' in esm ? esm.default : {});
`;
}

function installAlias(build: PluginBuild, env: UnenvEnv): void {
  const absolute = absoluteAliases(env.alias);
  build.onResolve({ filter: aliasFilter(Object.keys(absolute)) }, (args) =>
    resolveAlias(args, env, absolute)
  );
  build.onLoad({ filter: /.*/, namespace: UNENV_ALIAS_NAMESPACE }, (args) => ({
    contents: cjsFromEsm(args.path),
    loader: 'js',
  }));
}

function bindingOf(name: string, moduleName: UnenvModule): InjectBinding {
  if (typeof moduleName === 'string') {
    return {
      injectedName: name,
      exportName: 'default',
      importName: 'defaultExport',
    };
  }
  return {
    injectedName: name,
    exportName: moduleName[1],
    importName: moduleName[1],
  };
}

function injectGroups(
  inject: Readonly<Record<string, UnenvModule>>
): ReadonlyMap<string, readonly InjectBinding[]> {
  const groups = new Map<string, InjectBinding[]>();
  for (const [name, moduleName] of Object.entries(inject)) {
    const binding = bindingOf(name, moduleName);
    const moduleKey =
      typeof moduleName === 'string' ? moduleName : moduleName[0];
    const list = groups.get(moduleKey) ?? [];
    list.push(binding);
    groups.set(moduleKey, list);
  }
  return groups;
}

function globalPolyfill(
  moduleName: string,
  injects: readonly InjectBinding[]
): string {
  const imports = injects.map((item) =>
    item.importName === item.exportName
      ? item.exportName
      : `${item.exportName} as ${item.importName}`
  );
  const assigns = injects.map(
    (item) => `globalThis.${item.injectedName} = ${item.importName};`
  );
  return `import { ${imports.join(', ')} } from "${moduleName}";\n${assigns.join('\n')}\n`;
}

function installGlobals(build: PluginBuild, env: UnenvEnv): void {
  const groups = injectGroups(env.inject);
  const virtual = new Map<string, string>();
  let index = 0;
  for (const moduleName of groups.keys()) {
    virtual.set(`/virtual/unenv-global-${String(index)}`, moduleName);
    index += 1;
  }
  build.initialOptions.inject = [
    ...(build.initialOptions.inject ?? []),
    ...virtual.keys(),
    ...env.polyfill.map((item) => fromWrangler.resolve(item)),
  ];
  build.onResolve({ filter: /^\/virtual\/unenv-global-/ }, (args) => ({
    path: args.path,
    namespace: UNENV_GLOBAL_NAMESPACE,
  }));
  build.onLoad({ filter: /.*/, namespace: UNENV_GLOBAL_NAMESPACE }, (args) => {
    const moduleName = virtual.get(args.path);
    const injects =
      moduleName === undefined ? undefined : groups.get(moduleName);
    if (moduleName === undefined || injects === undefined) {
      throw new Error(`missing unenv global polyfill for ${args.path}`);
    }
    return { contents: globalPolyfill(moduleName, injects), loader: 'js' };
  });
}

export function hybridNodePlugin(): WorkerModulePlugin {
  return {
    name: 'hybrid-nodejs-compat',
    setup(build) {
      const compat = nodeCompat();
      installNodeRequireShim(build, compat.nodeModules);
      installAlias(build, compat.env);
      installGlobals(build, compat.env);
    },
  };
}

function skippedNamespace(namespace: string): boolean {
  return namespace !== '' && namespace !== 'file';
}

function nodeSpecifier(resolved: string): string {
  return resolved.startsWith('node:') ? resolved : `node:${resolved}`;
}

function resolveWorkerPgOverride(
  args: OnResolveArgs
): OnResolveResult | undefined {
  if (args.path === 'pg') {
    return { path: args.resolveDir, namespace: WORKER_PG_NAMESPACE };
  }
  if (args.path === 'pgpass') {
    return { path: 'pgpass', namespace: WORKER_PGPASS_NAMESPACE };
  }
  return undefined;
}

function isLocalPath(path: string): boolean {
  return path.startsWith('.') || path.startsWith('/') || path.startsWith('\0');
}

function resolvePackage(args: OnResolveArgs): OnResolveResult | undefined {
  if (skippedNamespace(args.namespace) || isLocalPath(args.path)) {
    return undefined;
  }
  if (args.path.startsWith('node:') || args.path.startsWith('cloudflare:')) {
    return { path: args.path, external: true };
  }
  if (isBuiltin(args.path)) {
    return { path: nodeSpecifier(args.path), external: true };
  }
  const pgOverride = resolveWorkerPgOverride(args);
  if (pgOverride !== undefined) return pgOverride;
  if (OPTIONAL_EXTERNAL_PACKAGES.has(args.path)) {
    return { path: args.path, external: true };
  }
  return undefined;
}

export function firstUsePackagePlugin(): WorkerModulePlugin {
  return {
    name: 'worker-first-use-packages',
    setup(build) {
      const filter = aliasFilter(Object.keys(FIRST_USE_PACKAGES));
      const importers = new Map<string, string>();
      build.onResolve({ filter }, (args) => {
        if (args.kind !== 'import-statement') return undefined;
        importers.set(args.path, args.resolveDir);
        return { path: args.path, namespace: FIRST_USE_NAMESPACE };
      });
      build.onLoad({ filter: /.*/, namespace: FIRST_USE_NAMESPACE }, (args) => {
        const contents = FIRST_USE_PACKAGES[args.path];
        const resolveDir = importers.get(args.path);
        if (contents === undefined || resolveDir === undefined) {
          throw new Error(`missing first-use wrapper for ${args.path}`);
        }
        return { contents, loader: 'js', resolveDir };
      });
    },
  };
}

export function nativeBigIntegerPlugin(): WorkerModulePlugin {
  return {
    name: 'worker-sql-parser-native-big-integer',
    setup(build) {
      build.onResolve({ filter: /^big-integer$/ }, (args) =>
        args.resolveDir.endsWith('/node-sql-parser/build')
          ? { path: args.path, namespace: NATIVE_BIG_INTEGER_NAMESPACE }
          : undefined
      );
      build.onLoad(
        { filter: /.*/, namespace: NATIVE_BIG_INTEGER_NAMESPACE },
        () => ({ contents: 'module.exports = BigInt;\n', loader: 'js' })
      );
    },
  };
}

export function zodWithoutJsonSchemasPlugin(
  read: (path: string) => string
): WorkerModulePlugin {
  return {
    name: 'worker-zod-without-json-schemas',
    setup(build) {
      build.onLoad(
        {
          filter: /\/zod\/v4\/(core\/index|classic\/external)\.js$/,
          namespace: 'file',
        },
        (args) => ({
          contents: read(args.path).replace(
            /^export .* from ".*\/(to-json-schema|json-schema-processors|json-schema-generator)\.js";$/gm,
            ''
          ),
          loader: 'js',
        })
      );
      build.onLoad(
        {
          filter: /\/zod\/v4\/core\/json-schema-processors\.js$/,
          namespace: 'file',
        },
        ({ path, suffix }) => {
          const source = read(path);
          return {
            contents:
              suffix === '?checks'
                ? source.replace(
                    /^import .* from "\.\/to-json-schema\.js";$/m,
                    ''
                  )
                : source,
            loader: 'js',
          };
        }
      );
      build.onLoad({ filter: ZOD_SCHEMAS, namespace: 'file' }, (args) => ({
        contents: withoutJsonSchemas(read(args.path)).replace(
          '../core/json-schema-processors.js',
          '../core/json-schema-processors.js?checks'
        ),
        loader: 'js',
      }));
    },
  };
}

export function passkeysWithoutCertificatesPlugin(
  read: (path: string) => string
): WorkerModulePlugin {
  return {
    name: 'worker-passkeys-without-certificates',
    setup(build) {
      build.onLoad(
        { filter: CERTIFICATE_CHECKS, namespace: 'file' },
        (args) => ({
          contents: refusingCertificates(read(args.path)),
          loader: 'js',
        })
      );
    },
  };
}

export function packageResolvePlugin(): WorkerModulePlugin {
  return {
    name: 'worker-package-resolve',
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => resolvePackage(args));
      build.onLoad(
        { filter: /.*/, namespace: WORKER_PG_NAMESPACE },
        (args) => ({
          contents:
            "import Client from 'pg/lib/client';\nexport { Client };\nexport const Pool = undefined;\n",
          loader: 'js',
          resolveDir: args.path,
        })
      );
      build.onLoad(
        { filter: /.*/, namespace: WORKER_PGPASS_NAMESPACE },
        () => ({
          contents: 'module.exports = function pgpass(_conn, cb) { cb(); };\n',
          loader: 'js',
        })
      );
    },
  };
}
