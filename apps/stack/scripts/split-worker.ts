// @io-wall-ok filesystem
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import { removeTree } from '@platform/fs-server/remove-tree';
import { emulatesWithoutAdminUiPlugin } from './emulates-worker-plugin';
import {
  firstUsePackagePlugin,
  hybridNodePlugin,
  nativeBigIntegerPlugin,
  packageResolvePlugin,
  passkeysWithoutCertificatesPlugin,
  type WorkerModulePlugin,
  zodWithoutJsonSchemasPlugin,
} from './worker-module-plugins';

const fromHere = createRequire(import.meta.url);

export const WORKER_MODULE_DIR = '.cache/worker-modules';

type WorkerModuleImport = {
  readonly path: string;
  readonly kind: string;
  readonly external?: boolean;
};

type WorkerModuleInput = {
  readonly bytesInOutput: number;
};

export type WorkerModuleOutput = {
  readonly bytes: number;
  readonly imports: readonly WorkerModuleImport[];
  readonly inputs: Readonly<Record<string, WorkerModuleInput>>;
};

export type WorkerModuleMetafile = {
  readonly outputs: Readonly<Record<string, WorkerModuleOutput>>;
};

type Esbuild = {
  build(options: Readonly<Record<string, unknown>>): Promise<unknown>;
};

export type SplitWorkerModules = {
  readonly entry: string;
  readonly outdir: string;
  readonly absWorkingDir: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isEsbuild(value: unknown): value is Esbuild {
  return isRecord(value) && typeof value['build'] === 'function';
}

function isWorkerModuleImport(value: unknown): value is WorkerModuleImport {
  return (
    isRecord(value) &&
    typeof value['path'] === 'string' &&
    typeof value['kind'] === 'string' &&
    (value['external'] === undefined || typeof value['external'] === 'boolean')
  );
}

function isWorkerModuleInput(value: unknown): value is WorkerModuleInput {
  return isRecord(value) && typeof value['bytesInOutput'] === 'number';
}

function readInputs(
  raw: Record<string, unknown>
): Readonly<Record<string, WorkerModuleInput>> | undefined {
  const inputs: Record<string, WorkerModuleInput> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!isWorkerModuleInput(value)) return undefined;
    inputs[key] = value;
  }
  return inputs;
}

function readWorkerModuleOutput(
  value: unknown
): WorkerModuleOutput | undefined {
  if (
    !isRecord(value) ||
    typeof value['bytes'] !== 'number' ||
    !Array.isArray(value['imports']) ||
    !isRecord(value['inputs'])
  ) {
    return undefined;
  }
  const imports: WorkerModuleImport[] = [];
  for (const item of value['imports']) {
    if (!isWorkerModuleImport(item)) return undefined;
    imports.push(item);
  }
  const inputs = readInputs(value['inputs']);
  if (inputs === undefined) return undefined;
  return { bytes: value['bytes'], imports, inputs };
}

function readMetafile(result: unknown): WorkerModuleMetafile {
  const metafile = isRecord(result) ? result['metafile'] : undefined;
  const rawOutputs = isRecord(metafile) ? metafile['outputs'] : undefined;
  if (!isRecord(rawOutputs)) {
    throw new Error('esbuild returned no usable metafile');
  }
  const outputs: Record<string, WorkerModuleOutput> = {};
  for (const [key, value] of Object.entries(rawOutputs)) {
    const output = readWorkerModuleOutput(value);
    if (output === undefined) {
      throw new Error(`esbuild returned invalid metafile output for ${key}`);
    }
    outputs[key] = output;
  }
  return { outputs };
}

function loadEsbuild(): Esbuild {
  const wrangler = fromHere.resolve('wrangler/package.json');
  const loaded: unknown = createRequire(wrangler)('esbuild');
  if (!isEsbuild(loaded)) throw new Error('esbuild has no build function');
  return loaded;
}

function packedLexicon(): WorkerModulePlugin {
  return {
    name: 'packed-lexicon',
    setup(build) {
      build.onLoad(
        { filter: /\/word-tiles-lexicon-enable-data\.ts$/, namespace: 'file' },
        ({ path }) => {
          const words =
            /^export const ENABLE_WORDS =\s*'([a-zA-Z]+)';\s*$/.exec(
              readFileSync(path, 'utf8')
            )?.[1];
          if (!words) throw new Error('Unexpected ENABLE dictionary format');
          const packed = brotliCompressSync(words).toString('base64');
          return {
            contents: `import { brotliDecompressSync } from 'node:zlib';
              import { Buffer } from 'node:buffer';
              export const ENABLE_WORDS = brotliDecompressSync(Buffer.from('${packed}', 'base64')).toString();`,
            loader: 'js',
          };
        }
      );
    },
  };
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
    conditions: ['workerd', 'worker', 'browser', 'module'],
    define: { 'process.env.NODE_ENV': '"production"' },
    minify: true,
    metafile: true,
    sourcemap: false,
    logLevel: 'silent',
    plugins: [
      firstUsePackagePlugin(),
      nativeBigIntegerPlugin(),
      packedLexicon(),
      zodWithoutJsonSchemasPlugin((path) => readFileSync(path, 'utf8')),
      passkeysWithoutCertificatesPlugin((path) => readFileSync(path, 'utf8')),
      emulatesWithoutAdminUiPlugin(),
      hybridNodePlugin(),
      packageResolvePlugin(),
    ],
  };
}

export async function splitWorkerModules(
  options: SplitWorkerModules
): Promise<WorkerModuleMetafile> {
  removeTree(options.outdir);
  mkdirSync(options.outdir, { recursive: true });
  return readMetafile(await loadEsbuild().build(buildOptions(options)));
}

if (import.meta.main) {
  const packageDir = join(import.meta.dir, '..');
  await splitWorkerModules({
    entry: join(packageDir, 'src/worker.ts'),
    outdir: join(packageDir, WORKER_MODULE_DIR),
    absWorkingDir: join(packageDir, '../..'),
  });
}
