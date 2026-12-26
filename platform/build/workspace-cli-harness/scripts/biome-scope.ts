// @io-wall-ok filesystem process
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ownerDirectory } from './workspace-model';
export type WorkspacePackage = {
  readonly dir: string;
  readonly deps: readonly string[];
};

export type BiomePluginScope = {
  readonly targetDir: string;
  readonly files: readonly string[];
};

type BiomeConfig = {
  readonly files?: { readonly includes?: readonly string[] };
  readonly plugins?: readonly unknown[];
  readonly [key: string]: unknown;
};

const JS_SOURCE_FILE = /\.[cm]?[jt]sx?$/;
const GLOB_TOKEN = /\*\*\/|\/\*\*|\*\*|\*|\?|\{([^}]+)\}|([.+^$()|[\]\\])/g;
const REGEX_META = /[.+^$()|[\]\\*?]/g;
const STATIC_GLOB_TOKENS: Readonly<Record<string, string>> = {
  '**/': '(?:.*/)?',
  '/**': '(?:/.*)?',
  '**': '.*',
  '*': '[^/]*',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringItems(value: unknown): readonly string[] | null {
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') return null;
    out.push(item);
  }
  return out;
}

function replaceGlobToken(
  token: string,
  braces: string | undefined,
  meta: string | undefined
): string {
  if (meta !== undefined) return `\\${meta}`;
  if (braces !== undefined) {
    const items = braces
      .split(',')
      .map((item) => item.replace(REGEX_META, '\\$&'));
    return `(?:${items.join('|')})`;
  }
  return STATIC_GLOB_TOKENS[token] ?? '[^/]';
}

function globCompiler(): (pattern: string) => RegExp {
  const cache = new Map<string, RegExp>();
  return (pattern) => {
    const existing = cache.get(pattern);
    if (existing !== undefined) return existing;
    const body = pattern.replace(
      GLOB_TOKEN,
      (token, braces: string | undefined, meta: string | undefined) =>
        replaceGlobToken(token, braces, meta)
    );
    const compiled = new RegExp(`^${body}$`);
    cache.set(pattern, compiled);
    return compiled;
  };
}

function matchesBiomeIncludes(
  file: string,
  includes: readonly string[],
  hadPositive: boolean,
  compileGlob: (pattern: string) => RegExp
): boolean {
  let selected: boolean | undefined;
  let hasPositive = false;
  for (const entry of includes) {
    const excludes = entry.startsWith('!');
    hasPositive ||= !excludes;
    if (compileGlob(entry.replace(/^!+/, '')).test(file)) selected = !excludes;
  }
  if (hasPositive) return selected === true;
  return !hadPositive && selected !== false;
}

function prunePluginEntry(
  entry: unknown,
  context: {
    readonly dirSet: ReadonlySet<string>;
    readonly targetDir: string;
    readonly jsFiles: readonly string[];
    readonly compileGlob: (pattern: string) => RegExp;
  }
): readonly unknown[] {
  const { dirSet, targetDir, jsFiles, compileGlob } = context;
  if (typeof entry === 'string') return jsFiles.length > 0 ? [entry] : [];
  if (!isRecord(entry) || typeof entry['path'] !== 'string') {
    return jsFiles.length > 0 ? [entry] : [];
  }
  const includes = stringItems(entry['includes']);
  if (includes === null) return jsFiles.length > 0 ? [entry] : [];
  const hadPositive = includes.some((item) => !item.startsWith('!'));
  const filtered = includes.filter((item) => {
    const owner = ownerDirectory(
      item.replace(/^!{0,2}(?:\*\*\/)?/, ''),
      dirSet
    );
    return owner === undefined || !dirSet.has(owner) || owner === targetDir;
  });
  const matched = jsFiles.some((file) =>
    matchesBiomeIncludes(file, filtered, hadPositive, compileGlob)
  );
  return matched ? [{ ...entry, includes: filtered }] : [];
}

function prunePlugins(
  plugins: readonly unknown[],
  allDirs: readonly string[],
  pluginScope: BiomePluginScope
): readonly unknown[] {
  const dirSet = new Set(allDirs);
  const jsFiles = pluginScope.files.filter((file) => JS_SOURCE_FILE.test(file));
  const compileGlob = globCompiler();
  const context = {
    dirSet,
    targetDir: pluginScope.targetDir,
    jsFiles,
    compileGlob,
  };
  return plugins.flatMap((entry) => prunePluginEntry(entry, context));
}

export function directDependencies(
  packages: ReadonlyMap<string, WorkspacePackage>,
  dir: string
): ReadonlySet<string> {
  const byDir = new Map([...packages.values()].map((p) => [p.dir, p]));
  const seen = new Set<string>([dir]);
  for (const name of byDir.get(dir)?.deps ?? []) {
    const pkg = packages.get(name);
    if (pkg !== undefined) seen.add(pkg.dir);
  }
  return seen;
}

export function dependencyClosure(
  packages: ReadonlyMap<string, WorkspacePackage>,
  dir: string
): ReadonlySet<string> {
  const byDir = new Map([...packages.values()].map((p) => [p.dir, p]));
  const seen = new Set<string>([dir]);
  const queue = [...(byDir.get(dir)?.deps ?? [])];
  for (const name of queue) {
    const pkg = packages.get(name);
    if (pkg === undefined || seen.has(pkg.dir)) continue;
    seen.add(pkg.dir);
    queue.push(...pkg.deps);
  }
  return seen;
}

export function scopedBiomeConfig(
  root: BiomeConfig,
  allDirs: readonly string[],
  keep: ReadonlySet<string>,
  pluginScope?: BiomePluginScope
): BiomeConfig {
  const ignored = allDirs
    .filter((dir) => !keep.has(dir))
    .sort()
    .map((dir) => `!!${dir}`);
  const plugins =
    pluginScope !== undefined && Array.isArray(root.plugins)
      ? prunePlugins(root.plugins, allDirs, pluginScope)
      : root.plugins;
  return {
    ...root,
    files: {
      ...root.files,
      includes: [...(root.files?.includes ?? ['**']), ...ignored],
    },
    ...(plugins !== undefined ? { plugins } : {}),
  };
}

export function writeBiomeScope(
  root: string,
  scope: string,
  config: BiomeConfig
): string {
  const cache = join(root, '.cache');
  mkdirSync(cache, { recursive: true });
  const file = join(cache, `biome-scope.${scope}.${process.pid}.json`);
  const plugins = config.plugins?.map((plugin) => {
    if (typeof plugin === 'string') return resolve(root, plugin);
    if (!isRecord(plugin) || typeof plugin['path'] !== 'string') return plugin;
    return { ...plugin, path: resolve(root, plugin['path']) };
  });
  writeFileSync(file, JSON.stringify({ ...config, plugins }));
  return file;
}

export function workspaceDeps(manifest: {
  readonly dependencies?: Record<string, string>;
  readonly devDependencies?: Record<string, string>;
}): readonly string[] {
  return Object.entries({
    ...manifest.dependencies,
    ...manifest.devDependencies,
  })
    .filter(([, version]) => version.startsWith('workspace:'))
    .map(([name]) => name);
}
