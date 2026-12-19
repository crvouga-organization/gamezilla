// @io-wall-ok filesystem
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import {
  hybridNodePlugin,
  packageResolvePlugin,
} from './worker-module-plugins';

const fromHere = createRequire(import.meta.url);

export const WORKER_MODULE_DIR = '.cache/worker-modules';

type Esbuild = {
  build(options: Readonly<Record<string, unknown>>): Promise<unknown>;
};

export type SplitWorkerModules = {
  readonly entry: string;
  readonly outdir: string;
  readonly absWorkingDir: string;
};

function isEsbuild(value: unknown): value is Esbuild {
  if (typeof value !== 'object' || value === null || !('build' in value)) {
    return false;
  }
  return typeof value.build === 'function';
}

function loadEsbuild(): Esbuild {
  const wrangler = fromHere.resolve('wrangler/package.json');
  const loaded: unknown = createRequire(wrangler)('esbuild');
  if (!isEsbuild(loaded)) throw new Error('esbuild has no build function');
  return loaded;
}

function buildOptions(
  options: SplitWorkerModules
): Readonly<Record<string, unknown>> {
  return {
    entryPoints: { worker: options.entry },
    bundle: true,
    splitting: true,
    format: 'esm',
    outdir: options.outdir,
    absWorkingDir: options.absWorkingDir,
    platform: 'browser',
    target: 'es2024',
    supported: { using: true },
    conditions: ['workerd', 'worker', 'browser'],
    define: { 'process.env.NODE_ENV': '"production"' },
    sourcemap: false,
    logLevel: 'silent',
    plugins: [hybridNodePlugin(), packageResolvePlugin()],
  };
}

export async function splitWorkerModules(
  options: SplitWorkerModules
): Promise<void> {
  removeTree(options.outdir);
  mkdirSync(options.outdir, { recursive: true });
  await loadEsbuild().build(buildOptions(options));
}

if (import.meta.main) {
  const packageDir = join(import.meta.dir, '..');
  await splitWorkerModules({
    entry: join(packageDir, 'src/worker.ts'),
    outdir: join(packageDir, WORKER_MODULE_DIR),
    absWorkingDir: join(packageDir, '../..'),
  });
}
