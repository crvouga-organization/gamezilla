// @io-wall-ok filesystem process

import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { renameReplacing } from '@platform/fs-server/rename-replacing';
import { slashPath } from '@platform/os-shared/slash-path';
import ts from 'typescript';
import { agentWorkspace, isSource } from './agent-files';
import { arrayOf, isString, recordOf } from './json-narrow';
import { sourceImports } from './source-imports';
import { packageSpecifier } from './workspace-model';

type Graph = Map<string, string[]>;
const cacheFile = '.cache/agent-imports.json';

export function compilerOptions() {
  const config = ts.getParsedCommandLineOfConfigFile(
    resolve('tsconfig.paths.json'),
    {},
    {
      ...ts.sys,
      readDirectory: () => [],
      onUnRecoverableConfigFileDiagnostic: (d) => {
        throw new Error(String(d.messageText));
      },
    }
  );
  if (!config) throw new Error('Invalid TypeScript configuration');
  const error = config.errors.find((d) => d.code !== 18003);
  if (error)
    throw new Error(ts.flattenDiagnosticMessageText(error.messageText, ' '));
  return config.options;
}

function cached() {
  try {
    const data: unknown = JSON.parse(readFileSync(cacheFile, 'utf8'));
    if (recordOf(arrayOf(isString))(data)) return new Map(Object.entries(data));
  } catch {
    return new Map<string, readonly string[]>();
  }
  return new Map<string, readonly string[]>();
}

function version() {
  const hash = new Bun.CryptoHasher('sha256');
  for (const path of [
    import.meta.path,
    import.meta.dir + '/source-imports.ts',
    'tsconfig.base.json',
    'tsconfig.paths.json',
    'tsconfig.json',
    'package.json',
    'bun.lock',
  ]) {
    hash.update(readFileSync(path));
  }
  return hash.update(ts.version + Bun.version).digest('hex');
}

function index(files: string[]) {
  if (
    lstatSync('.cache', { throwIfNoEntry: false })?.isSymbolicLink() ||
    lstatSync(cacheFile, { throwIfNoEntry: false })?.isSymbolicLink()
  )
    throw new Error('Refusing symlinked cache');
  const base = version();
  const saved = cached();
  const next: Graph = new Map();
  let parsed = 0;
  for (const path of files) {
    const text = readFileSync(path, 'utf8');
    const key = new Bun.CryptoHasher('sha256')
      .update(base)
      .update(text)
      .digest('hex');
    const previous = saved.get(path);
    if (previous?.[0] === key) next.set(path, [...previous]);
    else {
      parsed++;
      next.set(path, [
        key,
        ...new Set(sourceImports(text, path).map((i) => i.specifier)),
      ]);
    }
  }
  if (parsed || saved.size !== next.size) {
    const temp = cacheFile + '.' + process.pid;
    mkdirSync('.cache', { recursive: true });
    writeFileSync(temp, JSON.stringify(Object.fromEntries(next)), {
      flag: 'wx',
      mode: 0o600,
    });
    renameReplacing(temp, cacheFile);
  }
  return { next, parsed };
}

function resolver(files: Set<string>) {
  const opts = compilerOptions();
  const cache = ts.createModuleResolutionCache(process.cwd(), (x) => x, opts);
  return (path: string, specifier: string) => {
    if (
      !specifier.startsWith('.') &&
      !agentWorkspace().byName.has(packageSpecifier(specifier))
    )
      return;
    const resolved = ts.resolveModuleName(
      specifier,
      resolve(path),
      opts,
      ts.sys,
      cache
    ).resolvedModule;
    if (!resolved) return;
    const file = slashPath(relative('.', resolved.resolvedFileName));
    return files.has(file) ? file : undefined;
  };
}

export function graph(files: string[]) {
  const sources = files.filter(isSource);
  const { next, parsed } = index(sources);
  const find = resolver(new Set(sources));
  const imports: Graph = new Map();
  const reverse: Graph = new Map();
  for (const [path, [, ...specs]] of next) {
    const edges = new Set<string>();
    for (const spec of specs) {
      const target = find(path, spec);
      if (!target || edges.has(target)) continue;
      edges.add(target);
      const users = reverse.get(target) ?? [];
      users.push(path);
      reverse.set(target, users);
    }
    imports.set(path, [...edges].sort());
  }
  return { imports, reverse, parsed };
}

export function traverse(edges: Graph, root: string, depth: number) {
  const found = new Map([[root, 0]]);
  for (const [path, d] of found) {
    if (d >= depth) continue;
    for (const target of edges.get(path) ?? []) {
      if (!found.has(target)) found.set(target, d + 1);
    }
  }
  return found;
}
