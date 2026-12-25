// @io-wall-ok filesystem
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { renameReplacing } from '@platform/fs-server/rename-replacing';
import {
  readWorkspaces,
  workspaceByName,
} from '@platform/fs-server/workspaces';
import { slashPath } from '@platform/os-shared/slash-path';
import { workspaceExportsResolver } from '@platform/vite-exports-server/workspace';
import { build, type Plugin, type UserConfig } from 'vite';

const WORKER_BUNDLES = [
  { entry: 'db-host-shared-worker.ts', out: 'db-host-shared-worker.js' },
  { entry: 'sqlite-worker-entry.ts', out: 'sqlite-worker.js' },
  { entry: 'sql-host-entry.ts', out: 'sql-host.js' },
] as const;

const WORKER_COPIES = [
  { from: 'sql-host.html', out: 'sql-host.html' },
] as const;

const ALL_WORKER_OUTPUTS = [
  ...WORKER_BUNDLES.map((b) => b.out),
  ...WORKER_COPIES.map((c) => c.out),
  'sqlite3.wasm',
] as const;

const UNUSED_LIBRARY_WORKER_DIR = 'assets';

const STALE_WORKER_FILES = [
  UNUSED_LIBRARY_WORKER_DIR,
  'sqlite-worker-entry.js',
  'worker',
  'worker.js',
  'wa-sqlite.wasm',
];

export type SqlWorkersOptions = {
  repoRoot: string;
  outDir: string;
  force?: boolean;
  minify?: boolean;
};

type SqliteWasmOptions = {
  repoRoot: string;
  outDir: string;
};

const CLIENT_PACKAGE = '@platform/sql-client-sqlite-web-client';

function clientPackageDir(repoRoot: string): string {
  return workspaceByName(readWorkspaces(repoRoot), CLIENT_PACKAGE).directory;
}

function requirePkg(repoRoot: string): NodeJS.Require {
  return createRequire(join(clientPackageDir(repoRoot), 'package.json'));
}

function mtimeOrZero(path: string): number {
  return existsSync(path) ? statSync(path).mtimeMs : 0;
}

const MAX_SOURCE_TREE_ENTRIES = 100_000;

type SourceTreeEntry = { readonly path: string; readonly isDirectory: boolean };

function isSourceFile(path: string): boolean {
  return path.endsWith('.ts') || path.endsWith('.html');
}

function readSourceTreeLevel(dir: string): readonly SourceTreeEntry[] {
  return readdirSync(dir, { withFileTypes: true }).map((entry) => ({
    path: join(dir, entry.name),
    isDirectory: entry.isDirectory(),
  }));
}

function collectSourceFiles(dir: string): readonly string[] {
  const files: string[] = [];
  const pending: SourceTreeEntry[] = [{ path: dir, isDirectory: true }];
  for (let visited = 0; visited < MAX_SOURCE_TREE_ENTRIES; visited++) {
    const entry = pending.pop();
    if (entry === undefined) return files.sort();
    if (entry.isDirectory) {
      pending.push(...readSourceTreeLevel(entry.path));
    } else if (isSourceFile(entry.path)) {
      files.push(entry.path);
    }
  }
  if (pending.length === 0) return files.sort();
  throw new Error(
    `source tree ${dir} has more than ${String(MAX_SOURCE_TREE_ENTRIES)} entries`
  );
}

function newestSourceMtime(files: readonly string[]): number {
  let newest = 0;
  for (const file of files) {
    newest = Math.max(newest, statSync(file).mtimeMs);
  }
  return newest;
}

function outputsAreFresh(outDir: string, sourceMtime: number): boolean {
  return ALL_WORKER_OUTPUTS.every(
    (name) => mtimeOrZero(join(outDir, name)) > sourceMtime
  );
}

function resolveSharedRepoRoot(repoRoot: string): string {
  const dotGit = join(repoRoot, '.git');
  if (!existsSync(dotGit) || statSync(dotGit).isDirectory()) return repoRoot;
  const text = readFileSync(dotGit, 'utf8');
  const match = /^gitdir:\s*(.+)$/m.exec(text);
  if (match?.[1] === undefined) return repoRoot;
  const gitDir = resolve(repoRoot, match[1].trim());
  const commonFile = join(gitDir, 'commondir');
  if (!existsSync(commonFile)) return repoRoot;
  const commonDir = resolve(gitDir, readFileSync(commonFile, 'utf8').trim());
  return basename(commonDir) === '.git' ? dirname(commonDir) : repoRoot;
}

function packageVersion(requireFn: NodeJS.Require, pkgJson: string): string {
  try {
    const resolved = requireFn.resolve(pkgJson);
    const parsed: unknown = JSON.parse(readFileSync(resolved, 'utf8'));
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'version' in parsed &&
      typeof parsed.version === 'string'
    ) {
      return parsed.version;
    }
    return '';
  } catch {
    return '';
  }
}

function workerCacheKey(
  repoRoot: string,
  src: string,
  files: readonly string[],
  minify: boolean
): string {
  const hash = createHash('sha256');
  hash.update(minify ? 'minify:1\n' : 'minify:0\n');
  hash.update(
    `sqlite-wasm:${packageVersion(requirePkg(repoRoot), '@sqlite.org/sqlite-wasm/package.json')}\n`
  );
  hash.update(
    `vite:${packageVersion(createRequire(import.meta.url), 'vite/package.json')}\n`
  );
  hash.update(readFileSync(import.meta.filename));
  for (const file of files) {
    hash.update(slashPath(relative(src, file)));
    hash.update('\0');
    hash.update(readFileSync(file));
    hash.update('\0');
  }
  return hash.digest('hex');
}

function copyWorkerOutputs(fromDir: string, toDir: string): void {
  mkdirSync(toDir, { recursive: true });
  for (const name of ALL_WORKER_OUTPUTS) {
    copyFileSync(join(fromDir, name), join(toDir, name));
  }
}

function populateWorkerCache(outDir: string, cacheDir: string): void {
  if (existsSync(cacheDir)) return;
  const parent = dirname(cacheDir);
  mkdirSync(parent, { recursive: true });
  const stageDir = mkdtempSync(join(parent, '.tmp-'));
  try {
    copyWorkerOutputs(outDir, stageDir);
    if (!existsSync(cacheDir)) renameReplacing(stageDir, cacheDir);
  } catch {
    removeTree(stageDir, { whenLocked: 'leave' });
  } finally {
    if (existsSync(stageDir)) removeTree(stageDir, { whenLocked: 'leave' });
  }
}

async function compileSqlWorkers(args: {
  readonly repoRoot: string;
  readonly src: string;
  readonly outDir: string;
  readonly minify: boolean;
}): Promise<void> {
  const { repoRoot, src, outDir, minify } = args;
  await Promise.all(
    WORKER_BUNDLES.map((bundle) =>
      build({
        configFile: false,
        base: './',
        logLevel: 'silent',
        publicDir: false,
        plugins: [
          workspaceExportsResolver({
            repoRoot,
          }),
        ],
        build: {
          outDir,
          emptyOutDir: false,
          copyPublicDir: false,
          minify,
          target: 'es2022',
          assetsInlineLimit: (path) => !path.endsWith('.wasm'),
          rolldownOptions: {
            input: join(src, bundle.entry),
            output: {
              format: 'es',
              entryFileNames: bundle.out,
              assetFileNames: '[name][extname]',
            },
          },
        },
      })
    )
  );
  removeTree(join(outDir, UNUSED_LIBRARY_WORKER_DIR));
  for (const copy of WORKER_COPIES) {
    copyFileSync(join(src, copy.from), join(outDir, copy.out));
  }
  copyFileSync(
    requirePkg(repoRoot).resolve('@sqlite.org/sqlite-wasm/sqlite3.wasm'),
    join(outDir, 'sqlite3.wasm')
  );
}

export async function buildSqlWorkers(
  options: SqlWorkersOptions
): Promise<number> {
  const { repoRoot, outDir, force = false, minify = true } = options;
  const src = join(clientPackageDir(repoRoot), 'src');
  const files = collectSourceFiles(src);
  if (
    !force &&
    outputsAreFresh(
      outDir,
      Math.max(newestSourceMtime(files), mtimeOrZero(import.meta.filename))
    )
  ) {
    return 0;
  }

  mkdirSync(outDir, { recursive: true });
  for (const stale of STALE_WORKER_FILES) {
    removeTree(join(outDir, stale));
  }

  const cacheDir = join(
    resolveSharedRepoRoot(repoRoot),
    '.cache/sqlite-web-assets',
    workerCacheKey(repoRoot, src, files, minify)
  );
  if (
    !force &&
    ALL_WORKER_OUTPUTS.every((name) => existsSync(join(cacheDir, name)))
  ) {
    copyWorkerOutputs(cacheDir, outDir);
    return ALL_WORKER_OUTPUTS.length;
  }

  await compileSqlWorkers({ repoRoot, src, outDir, minify });
  populateWorkerCache(outDir, cacheDir);
  return ALL_WORKER_OUTPUTS.length;
}

function copySqliteWasmDist(options: SqliteWasmOptions): number {
  const { repoRoot, outDir } = options;
  const dist = join(
    dirname(
      requirePkg(repoRoot).resolve('@sqlite.org/sqlite-wasm/package.json')
    ),
    'dist'
  );
  mkdirSync(outDir, { recursive: true });

  let written = 0;
  for (const name of readdirSync(dist)) {
    if (name.endsWith('.map') || name.endsWith('.d.mts')) continue;
    const from = join(dist, name);
    const to = join(outDir, name);
    const source = statSync(from);
    if (
      existsSync(to) &&
      statSync(to).mtimeMs >= source.mtimeMs &&
      statSync(to).size === source.size
    ) {
      continue;
    }
    copyFileSync(from, to);
    written += 1;
  }
  return written;
}

export type SqliteWebAssetsOptions = {
  repoRoot: string;
  sqlWorkersDir: string;
  sqliteWasmDir?: string;
};

export type SqliteWebAssetsPlugin = Omit<Plugin, 'config'> & {
  config: () => Omit<UserConfig, 'plugins'>;
};

export function sqliteWebAssets(
  options: SqliteWebAssetsOptions
): SqliteWebAssetsPlugin {
  const { repoRoot, sqlWorkersDir, sqliteWasmDir } = options;
  const generatedDirs = [sqlWorkersDir, sqliteWasmDir].filter(
    (dir): dir is string => dir !== undefined
  );

  const emit = async (minify: boolean): Promise<readonly string[]> => {
    const emitted: string[] = [];
    const workers = await buildSqlWorkers({
      repoRoot,
      outDir: sqlWorkersDir,
      minify,
    });
    if (workers > 0) {
      emitted.push(
        `${workers} → ${slashPath(relative(repoRoot, sqlWorkersDir))}`
      );
    }
    if (sqliteWasmDir !== undefined) {
      const wasm = copySqliteWasmDist({ repoRoot, outDir: sqliteWasmDir });
      if (wasm > 0) {
        emitted.push(
          `${wasm} → ${slashPath(relative(repoRoot, sqliteWasmDir))}`
        );
      }
    }
    return emitted;
  };

  return {
    name: 'sqlite-web-assets',

    config() {
      return {
        server: {
          watch: {
            ignored: generatedDirs.map((dir) => `${slashPath(dir)}/**`),
          },
        },
      };
    },

    async configResolved(config) {
      const emitted = await emit(config.command === 'build');
      if (emitted.length > 0) {
        config.logger.info(`sqlite-web assets: ${emitted.join(', ')}`, {
          timestamp: true,
        });
      }
    },
  };
}

function contentName(
  stem: string,
  extension: string,
  content: Buffer | string
) {
  const digest = createHash('sha256').update(content).digest('hex');
  return `${stem}-${digest.slice(0, 16)}.${extension}`;
}

function contentHashedSqliteWorker(sqlWorkersDir: string) {
  const wasm = readFileSync(join(sqlWorkersDir, 'sqlite3.wasm'));
  const wasmName = contentName('sqlite3', 'wasm', wasm);
  const built = readFileSync(join(sqlWorkersDir, 'sqlite-worker.js'), 'utf8');
  if (!built.includes('sqlite3.wasm'))
    throw new Error('The SQLite worker no longer names sqlite3.wasm');
  const worker = built.replaceAll('sqlite3.wasm', wasmName);
  const workerName = contentName('sqlite-worker', 'js', worker);
  return {
    workerPath: `/assets/${workerName}`,
    files: [
      { fileName: `assets/${wasmName}`, source: wasm },
      { fileName: `assets/${workerName}`, source: worker },
    ],
  };
}

type HashedSqliteWorkerPlugin = Omit<Plugin, 'config' | 'generateBundle'> & {
  config: () => Promise<Omit<UserConfig, 'plugins'>>;
  generateBundle: (this: {
    emitFile: (file: {
      type: 'asset';
      fileName: string;
      source: string | Uint8Array;
    }) => string;
  }) => void;
};

export function hashedSqliteWorker(
  options: Pick<SqliteWebAssetsOptions, 'repoRoot' | 'sqlWorkersDir'>
): HashedSqliteWorkerPlugin {
  const { repoRoot, sqlWorkersDir } = options;
  let emitted: ReturnType<typeof contentHashedSqliteWorker>['files'] = [];
  return {
    name: 'hashed-sqlite-worker',
    apply: 'build',

    async config() {
      await buildSqlWorkers({ repoRoot, outDir: sqlWorkersDir });
      const { workerPath, files } = contentHashedSqliteWorker(sqlWorkersDir);
      emitted = files;
      return {
        define: { __SQLITE_WORKER_PATH__: JSON.stringify(workerPath) },
      };
    },

    generateBundle() {
      for (const file of emitted) this.emitFile({ type: 'asset', ...file });
    },
  };
}

// Build separately so a database worker can load the exact application code
// used by its requesting tab, even when another version owns the database.
export function sqliteTransactionProgram(options: {
  repoRoot: string;
  sqlWorkersDir: string;
  entry: string;
}): Plugin {
  return {
    name: 'sqlite-transaction-program',
    async config() {
      const outDir = join(options.sqlWorkersDir, 'programs');
      const built = await build({
        configFile: false,
        publicDir: false,
        base: './',
        logLevel: 'silent',
        plugins: [workspaceExportsResolver({ repoRoot: options.repoRoot })],
        build: {
          outDir,
          emptyOutDir: true,
          copyPublicDir: false,
          modulePreload: false,
          target: 'es2022',
          lib: { entry: options.entry, formats: ['es'] },
          rolldownOptions: {
            output: {
              entryFileNames: 'program-[hash].js',
              chunkFileNames: 'chunk-[hash].js',
            },
          },
        },
      });
      const output = Array.isArray(built) ? built[0] : built;
      const entry =
        output && 'output' in output
          ? output.output.find((item) => item.type === 'chunk' && item.isEntry)
          : undefined;
      if (!entry) throw new Error('Missing SQLite program entry');
      return {
        define: {
          __SQLITE_TRANSACTION_PROGRAM__: JSON.stringify(entry.fileName),
        },
      };
    },
  };
}
