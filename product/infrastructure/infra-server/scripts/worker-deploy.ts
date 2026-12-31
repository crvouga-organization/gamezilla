// @io-wall-ok filesystem process environment

import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import { hostRuntime } from '@platform/os-server/host';
import type { EnvFile } from '@product/infra-shared/env-file';
import { envFile } from '@product/infra-shared/envs';
import type {
  WorkerResources,
  WranglerConfig,
} from '@product/infra-shared/wrangler';
import { renderWranglerConfig } from '@product/infra-shared/wrangler';
import { requireConfiguredIdentity } from '@product/product-brand-shared/identity-input';
import { PRODUCT } from '@product/product-identity-shared/product-identity';
import {
  artifactDigest,
  isDigest,
  sha256,
  verifiedUpload,
} from '../src/cloudflare-wire';
import { versionAnnotation } from '../src/promotion';
import {
  fieldOf,
  isJsonRecord,
  list,
  literal,
  parseShape,
  shape,
  text,
} from '../src/wire-shape';
import {
  currentVersionId,
  type ReleasePorts,
  type ReleaseRequest,
  type Upload,
  uploadVersion,
} from '../src/worker-release';
import { writeLine } from './cli-runtime';
import { runWrangler } from './wrangler-cli';

const ROOT = findWorkspaceRoot(import.meta.dir);

function releaseTree(directory: string, entry: string) {
  if (!lstatSync(directory).isDirectory())
    throw new Error('Release directory must not be a link');
  const files = readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .sort()
    .flatMap((path) => {
      const file = join(directory, path);
      const info = lstatSync(file);
      if (info.isDirectory()) return [];
      if (!info.isFile() || info.nlink !== 1)
        throw new Error('Release inputs must be regular, unlinked files');
      return [[path, sha256(readFileSync(file))] as const];
    });
  if (
    !files.some(([path]) => path === entry) ||
    !lstatSync(join(directory, entry)).size
  )
    throw new Error(`Missing or empty release entry ${entry}`);
  return { digest: sha256(JSON.stringify(files)), files: new Map(files) };
}

const webManifest = shape({
  schemaVersion: literal(1),
  scope: literal('release'),
  commit: text,
  algorithm: literal('sha256'),
  files: list(shape({ path: text, sha256: isDigest })),
});

function verifyWebManifest(
  appDir: string,
  assets: ReadonlyMap<string, string>,
  commit: string
): string {
  const bytes = readFileSync(join(appDir, 'dist/artifact-provenance.json'));
  const manifest = parseShape(
    webManifest,
    JSON.parse(bytes.toString('utf8')),
    'web manifest'
  );
  const paths = new Set(manifest.files.map((file) => file.path));
  if (
    manifest.commit !== commit ||
    !/^[a-f0-9]{40}$/.test(commit) ||
    paths.size + 1 !== assets.size ||
    paths.has('artifact-provenance.json') ||
    !paths.has('index.html') ||
    paths.size !== manifest.files.length ||
    !manifest.files.some((file) => file.path.endsWith('.js')) ||
    manifest.files.some((file) => assets.get(file.path) !== file.sha256) ||
    assets.get('artifact-provenance.json') !== sha256(bytes)
  )
    throw new Error('Built assets differ from their web manifest');
  return sha256(bytes);
}

export function verifyReleaseWeb(
  appDir: string,
  commit: string,
  record: Uint8Array
) {
  const assets = releaseTree(join(appDir, 'dist'), 'index.html');
  const data: unknown = JSON.parse(new TextDecoder().decode(record));
  const files = fieldOf(data, 'files');
  const components = fieldOf(data, 'components');
  const web = fieldOf(components, 'web');
  const source = components === undefined ? commit : fieldOf(web, 'commit');
  if (
    fieldOf(data, 'message') !== commit ||
    typeof source !== 'string' ||
    (components !== undefined && fieldOf(web, 'digest') !== assets.digest)
  )
    throw new Error('Wrong deployment or web artifact');
  const manifest = verifyWebManifest(appDir, assets.files, source);
  if (
    manifest !== fieldOf(files, 'manifest') ||
    assets.digest !== fieldOf(files, 'assets')
  )
    throw new Error('Published web assets differ from the uploaded release');
  return source;
}

export function releaseFiles(appDir: string, config: string, commit: string) {
  if (
    resolve(config, '..') !== resolve(appDir, '.cache') ||
    !lstatSync(config).isFile() ||
    lstatSync(config).nlink !== 1
  )
    throw new Error('Invalid release configuration');
  const bytes = readFileSync(config);
  const parsed: unknown = JSON.parse(bytes.toString('utf8'));
  if (
    fieldOf(parsed, 'main') !== '../.cache/worker-modules/worker.js' ||
    fieldOf(parsed, 'no_bundle') !== true ||
    fieldOf(parsed, 'find_additional_modules') !== true ||
    fieldOf(parsed, 'build') !== undefined ||
    fieldOf(fieldOf(parsed, 'assets'), 'directory') !== '../dist'
  )
    throw new Error(
      'Wrangler must upload the prebuilt Worker and assets unchanged'
    );
  const assets = releaseTree(join(appDir, 'dist'), 'index.html');
  return {
    worker: releaseTree(join(appDir, '.cache/worker-modules'), 'worker.js')
      .digest,
    assets: assets.digest,
    configuration: sha256(bytes),
    manifest: verifyWebManifest(appDir, assets.files, commit),
  };
}

function component(key: string, value: unknown) {
  if (!Array.isArray(value) || typeof value[0] !== 'string')
    throw new Error('Malformed locked component');
  const identity = value[0];
  const split = identity.lastIndexOf('@');
  const name = identity.slice(0, split);
  const version = identity.slice(split + 1);
  if (split <= 0 || !version)
    throw new Error('Invalid locked package identity');
  const base = { type: 'library', 'bom-ref': key, name, version };
  if (/^(file|workspace):/.test(version)) return base;
  const sri: unknown = value.at(-1);
  if (typeof sri !== 'string' || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(sri))
    throw new Error(`Missing locked SHA-512 for ${key}`);
  return {
    ...base,
    hashes: [
      {
        alg: 'SHA-512',
        content: Buffer.from(sri.slice(7), 'base64').toString('hex'),
      },
    ],
  };
}

function sbomSerialNumber(digest: string): string {
  const variant = (
    8 +
    (Number.parseInt(digest.slice(16, 17), 16) % 4)
  ).toString(16);
  return `urn:uuid:${digest.slice(0, 8)}-${digest.slice(8, 12)}-8${digest.slice(13, 16)}-${variant}${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}

export function releaseSbom(lock: string): string {
  const packages = fieldOf(Bun.JSONC.parse(lock), 'packages');
  if (!isJsonRecord(packages) || !Object.keys(packages).length)
    throw new Error('Missing locked packages');
  const lockDigest = sha256(lock);
  return JSON.stringify({
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    serialNumber: sbomSerialNumber(lockDigest),
    version: 1,
    metadata: {
      component: {
        type: 'application',
        name: 'product',
        version: lockDigest,
        description: 'Full build dependency inventory from bun.lock',
      },
    },
    components: Object.keys(packages)
      .sort()
      .map((key) => component(key, packages[key])),
  });
}

export function buildEvidence(root: string) {
  const read = (path: string) => readFileSync(join(root, path));
  const lock = read('bun.lock');
  const zip = Bun.which('zip');
  if (!zip)
    throw new Error('Mobile archive tool is required for build verification');
  return {
    materials: {
      lockfile: sha256(lock),
      toolchain: sha256(read('mise.toml')),
      archiveTool: sha256(readFileSync(zip)),
      productIdentity: sha256(JSON.stringify(PRODUCT)),
      workflow: sha256(read('.github/workflows/deploy-web.yml')),
      wrangler: sha256(read('apps/stack/wrangler.toml')),
      bun: Bun.version,
      platform: `${hostRuntime.platform}-${hostRuntime.arch}`,
    },
  };
}

export function activeEnvFile(): EnvFile {
  const name = (process.env['SECRETS_ENV'] ?? '').trim();
  if (name.length === 0) throw new Error('SECRETS_ENV is required');
  return envFile(name);
}

function readBaseConfig(appDir: string): WranglerConfig {
  return parseShape(
    isJsonRecord,
    Bun.TOML.parse(readFileSync(join(appDir, 'wrangler.toml'), 'utf8')),
    'wrangler.toml'
  );
}

function writeConfig(
  appDir: string,
  label: string,
  config: WranglerConfig
): string {
  const outDir = join(appDir, '.cache');
  mkdirSync(outDir, { recursive: true });
  const path = join(outDir, `wrangler.${label}.json`);
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
  return path;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function buildWorkerModules(appDir: string) {
  const builder = Bun.spawn([hostRuntime.execPath, 'scripts/split-worker.ts'], {
    cwd: appDir,
    env: { PATH: process.env['PATH'], NODE_ENV: 'production' },
    stdout: 'inherit',
    stderr: 'inherit',
  });
  if ((await builder.exited) !== 0)
    throw new Error('Worker module build failed');
}

async function writeRenderedWranglerConfig(
  appDir: string,
  resources: WorkerResources = {},
  prebuilt = false
): Promise<string> {
  const env = activeEnvFile();
  const { build, ...config } = renderWranglerConfig(
    readBaseConfig(appDir),
    env,
    resources
  );
  if (!isRecord(build) || build['command'] !== 'bun scripts/split-worker.ts')
    throw new Error('Unsupported Worker build command');
  if (!prebuilt) await buildWorkerModules(appDir);
  return writeConfig(appDir, env.env, config);
}

export async function prepareWorkerConfig(
  appDir: string,
  resources: WorkerResources = {},
  prebuilt = false
): Promise<{
  readonly config: string;
  readonly previousVersion: string | undefined;
}> {
  const env = activeEnvFile();
  const [config, previousVersion] = await Promise.all([
    writeRenderedWranglerConfig(appDir, resources, prebuilt),
    currentVersionId(releasePorts(env.cloudflare.account_id), env.worker.name),
  ]);
  return { config, previousVersion };
}

function releasePorts(accountId: string): ReleasePorts {
  return {
    wrangler: (args) => runWrangler(accountId, args),
    log: (line) => writeLine(line),
  };
}

function uploadRecordPath(appDir: string): string {
  return join(appDir, '.cache', 'release-upload.json');
}

type ReleaseOptions = {
  readonly appDir: string;
  readonly secrets: Readonly<Record<string, string>>;
  readonly resources?: WorkerResources;
  readonly prebuiltConfig?: string;
  readonly components?: Readonly<
    Record<'web' | 'api', { readonly input: string; readonly commit: string }>
  >;
  readonly message: string;
  readonly handover?: boolean;
};

async function withRequest<T>(
  options: ReleaseOptions,
  use: (ports: ReleasePorts, request: ReleaseRequest) => Promise<T>
): Promise<T> {
  requireConfiguredIdentity(process.env['PRODUCT_IDENTITY_JSON'], PRODUCT);
  const env = activeEnvFile();
  const config =
    options.prebuiltConfig ??
    (await writeRenderedWranglerConfig(options.appDir, options.resources));
  const secretsDir = mkdtempSync(join(tmpdir(), 'worker-secrets-'));
  const secretsFile = join(secretsDir, 'bindings.json');
  try {
    writeFileSync(secretsFile, JSON.stringify(options.secrets), {
      mode: 0o600,
      flag: 'wx',
    });
    return await use(releasePorts(env.cloudflare.account_id), {
      workerName: env.worker.name,
      config,
      secretsFile,
      message: options.message,
    });
  } finally {
    rmSync(secretsFile, { force: true });
    rmdirSync(secretsDir);
  }
}

export async function uploadPrebuilt(
  appDir: string,
  ports: ReleasePorts,
  request: ReleaseRequest
) {
  const files = {
    worker: releaseTree(join(appDir, '.cache/worker-modules'), 'worker.js')
      .digest,
    assets: releaseTree(join(appDir, 'dist'), 'index.html').digest,
    configuration: sha256(readFileSync(request.config)),
    manifest: sha256(
      readFileSync(join(appDir, 'dist/artifact-provenance.json'))
    ),
  };
  const artifact = artifactDigest(files);
  const upload = await uploadVersion(ports, {
    ...request,
    message: versionAnnotation(request.message, artifact),
  });
  if (upload.mode !== 'version')
    throw new Error(
      'Worker versions cannot carry Durable Object migrations. Apply the migration first.'
    );
  return { upload, files, artifact };
}

export async function uploadAppWorker(
  options: ReleaseOptions & {
    readonly previousVersion?: string | undefined;
  }
): Promise<Extract<Upload, { mode: 'version' }>> {
  return withRequest(options, async (ports, request) => {
    const previous =
      'previousVersion' in options
        ? options.previousVersion
        : await currentVersionId(ports, request.workerName);
    if (!previous || options.handover)
      throw new Error(
        'Worker handover must provision the production Worker and domains first'
      );
    const { materials } = buildEvidence(ROOT);
    const prebuilt = await uploadPrebuilt(options.appDir, ports, request);
    const record = {
      message: options.message,
      previous,
      ...(options.components
        ? {
            components: {
              web: { ...options.components.web, digest: prebuilt.files.assets },
              api: { ...options.components.api, digest: prebuilt.files.worker },
            },
          }
        : {}),
      materials,
      ...prebuilt,
    };
    writeFileSync(uploadRecordPath(options.appDir), JSON.stringify(record));
    return record.upload;
  });
}

export function verifyBuildEvidence(
  root: string,
  record: Uint8Array,
  digest: string,
  commit: string
): string {
  const { materials } = verifiedUpload(record, digest, commit);
  const expected = buildEvidence(root);
  if (JSON.stringify(materials) !== JSON.stringify(expected.materials))
    throw new Error(
      'Release materials do not match the checked out source and build environment'
    );
  return releaseSbom(readFileSync(join(root, 'bun.lock'), 'utf8'));
}

if (import.meta.main) {
  const dir = process.env['RUNNER_TEMP'];
  const digest = process.env['RELEASE_RECORD_SHA256'];
  const commit = process.env['RELEASE_COMMIT'];
  if (!dir || !digest || !commit)
    throw new Error('Missing build verification context');
  const record = readFileSync(join(dir, 'release-version/release-upload.json'));
  writeFileSync(
    join(dir, 'release-sbom.json'),
    verifyBuildEvidence(ROOT, record, digest, commit)
  );
}
