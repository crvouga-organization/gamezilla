// @io-wall-ok filesystem

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dirname, join as joinPosix, normalize } from 'node:path/posix';
import { present } from '@platform/assert-shared/present';
import { readWorkspaceModel } from './workspace-model';

const GRAPH_FILE = /\.(?:[cm]?[jt]sx?|css|svg|png|jpe?g|webp|woff2?|ttf)$/;
const TEXT_FILE = /\.(?:[cm]?[jt]sx?|css)$/;
const CSS_URL = /url\(\s*['"]?([^'"\s)]+)['"]?\s*\)/g;
const TEST_FILE = /\.test\.[cm]?[jt]sx?$/;
const SPECIFIER =
  /(?:from\s*|import\s*\(\s*|require\(\s*|import\s+|new\s+URL\s*\(\s*|@import\s+)['"]([^'"]+)['"]/g;
const WORKSPACE_SPECIFIER = /^(@[^/]+\/[^/]+)\/(.+)$/;
const MAX_DIRECTORY_VISITS = Number.MAX_SAFE_INTEGER;
const MAX_REACH_POPS = Number.MAX_SAFE_INTEGER;

export type FileReach = {
  readonly file: string;
  readonly packages: number;
};

const SKIPPED_DIRECTORIES = new Set([
  'node_modules',
  '.cache',
  'dist',
  '.git',
  '.turbo',
  '.build',
]);

function whileThere<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch (error) {
    const isGone =
      error instanceof Error && 'code' in error && error.code === 'ENOENT';
    if (isGone) return undefined;
    throw error;
  }
}

function collectDirectory(
  root: string,
  dir: string,
  files: Set<string>,
  pending: string[]
): void {
  const entries =
    whileThere(() => readdirSync(join(root, dir), { withFileTypes: true })) ??
    [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name))
        pending.push(`${dir}/${entry.name}`);
    } else if (entry.isFile() && GRAPH_FILE.test(entry.name))
      files.add(`${dir}/${entry.name}`);
  }
}

function sourceFiles(root: string, dirs: Iterable<string>): Set<string> {
  const files = new Set<string>();
  const pending: string[] = [...dirs];
  for (let visit = 0; visit < MAX_DIRECTORY_VISITS; visit++) {
    const dir = pending.pop();
    if (dir === undefined) return files;
    collectDirectory(root, dir, files, pending);
  }
  throw new Error('source tree walk exceeded its directory bound');
}

function resolveSpecifier(
  from: string,
  specifier: string,
  resolveBase: (base: string) => string | undefined,
  byName: ReadonlyMap<string, { dir: string }>
): string | undefined {
  if (specifier.startsWith('.'))
    return resolveBase(normalize(joinPosix(dirname(from), specifier)));
  const match = WORKSPACE_SPECIFIER.exec(specifier);
  if (match === null) return undefined;
  const dir = byName.get(match[1] ?? '')?.dir;
  if (!dir) return undefined;
  return (
    resolveBase(`${dir}/src/${match[2]}`) ??
    resolveBase(`${dir}/scripts/${match[2]}`)
  );
}

export type ImportGraph = {
  readonly owner: (file: string) => string;
  readonly importersOf: ReadonlyMap<string, ReadonlySet<string>>;
};

const MODULE_SUFFIXES = [
  '',
  '.ts',
  '.tsx',
  '.d.ts',
  '.mts',
  '.js',
  '.cjs',
  '/index.ts',
  '/index.tsx',
];

function moduleResolver(files: ReadonlySet<string>) {
  const cache = new Map<string, string | undefined>();
  return (base: string): string | undefined => {
    if (cache.has(base)) return cache.get(base);
    const resolved = MODULE_SUFFIXES.map((suffix) => base + suffix).find(
      (candidate) => files.has(candidate)
    );
    cache.set(base, resolved);
    return resolved;
  };
}

function importedTargets(
  file: string,
  content: string,
  resolveBase: (base: string) => string | undefined,
  byName: ReadonlyMap<string, { dir: string }>
): string[] {
  const specifiers = [
    ...content.matchAll(SPECIFIER),
    ...(file.endsWith('.css') ? content.matchAll(CSS_URL) : []),
  ];
  return specifiers.flatMap(([, specifier]) => {
    const target = resolveSpecifier(
      file,
      present(specifier, 'specifier'),
      resolveBase,
      byName
    );
    return target === undefined || target === file ? [] : [target];
  });
}

export function buildImportGraph(
  files: ReadonlySet<string>,
  read: (file: string) => string,
  byName: ReadonlyMap<string, { dir: string }>,
  owner: (file: string) => string
): ImportGraph {
  const resolveBase = moduleResolver(files);
  const importersOf = new Map<string, Set<string>>();
  for (const file of files) {
    if (!TEXT_FILE.test(file)) continue;
    for (const target of importedTargets(
      file,
      read(file),
      resolveBase,
      byName
    )) {
      const importers = importersOf.get(target) ?? new Set<string>();
      importers.add(file);
      importersOf.set(target, importers);
    }
  }
  return { importersOf, owner };
}

export function readImportGraph(
  root: string,
  model = readWorkspaceModel(root)
): ImportGraph {
  return buildImportGraph(
    sourceFiles(root, model.byDir.keys()),
    (file) => whileThere(() => readFileSync(join(root, file), 'utf8')) ?? '',
    model.byName,
    (file) => model.owner(file)?.dir ?? file
  );
}

export function fileReach(graph: ImportGraph, file: string): FileReach {
  return present(
    fileReachWithin(graph, file, Number.POSITIVE_INFINITY),
    'fileReachWithin(graph, file, Number.POSITIVE_INFINITY)'
  );
}

type Reach = {
  readonly reached: Set<string>;
  readonly owner: (file: string) => string;
  readonly packages: Set<string>;
  readonly queue: string[];
};

function admitImporter(
  reach: Reach,
  importer: string,
  maximum: number
): boolean {
  if (reach.reached.has(importer)) return true;
  reach.reached.add(importer);
  reach.packages.add(reach.owner(importer));
  if (reach.packages.size > maximum) return false;
  if (!TEST_FILE.test(importer)) reach.queue.push(importer);
  return true;
}

function admitImporters(
  reach: Reach,
  importers: ReadonlySet<string>,
  maximum: number
): boolean {
  for (const importer of importers)
    if (!admitImporter(reach, importer, maximum)) return false;
  return true;
}

export function fileReachWithin(
  graph: ImportGraph,
  file: string,
  maximum: number
): FileReach | null {
  const reach: Reach = {
    reached: new Set([file]),
    packages: new Set([graph.owner(file)]),
    owner: graph.owner,
    queue: [file],
  };
  if (reach.packages.size > maximum) return null;
  for (let pop = 0; pop < MAX_REACH_POPS; pop++) {
    const next = reach.queue.pop();
    if (next === undefined) return { file, packages: reach.packages.size };
    if (
      !admitImporters(reach, graph.importersOf.get(next) ?? new Set(), maximum)
    )
      return null;
  }
  throw new Error(`reach from ${file} exceeded its pop bound`);
}
