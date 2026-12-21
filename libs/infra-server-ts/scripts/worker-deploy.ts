// @io-wall-ok timers network filesystem process environment platform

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
import type { EnvFile } from '@libs/infra-shared-ts/env-file';
import { envFile } from '@libs/infra-shared-ts/envs';
import type {
  WorkerResources,
  WranglerConfig,
} from '@libs/infra-shared-ts/wrangler';
import { renderWranglerConfig } from '@libs/infra-shared-ts/wrangler';
import { requireConfiguredIdentity } from '@libs/product-brand-shared-ts/identity-input';
import { PRODUCT } from '@libs/product-identity-shared-ts/product-identity';
import { wallClock } from '@pkgs/clock-shared-ts/wall';
import { isReadinessBodyForProduction } from '../src/canary';
import {
  artifactDigest,
  isDigest,
  sha256,
  verifiedUpload,
  versionAnnotation,
} from '../src/cloudflare-wire';
import {
  fieldOf,
  type Guard,
  type Infer,
  isJsonRecord,
  list,
  literal,
  nullable,
  parseShape,
  shape,
  text,
} from '../src/wire-shape';
import {
  currentVersionId,
  type ReleasePorts,
  type ReleaseRequest,
  type ReleaseResult,
  type ReleaseRoute,
  type Upload,
  uploadVersion,
  type WranglerResult,
} from '../src/worker-release';
import { writeLine } from './stdout-line';

const ROOT = resolve(import.meta.dir, '../../..');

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
  const sbom = releaseSbom(lock.toString('utf8'));
  const zip = Bun.which('zip');
  if (!zip)
    throw new Error('Mobile archive tool is required for build verification');
  return {
    sbom,
    materials: {
      lockfile: sha256(lock),
      toolchain: sha256(read('mise.toml')),
      archiveTool: sha256(readFileSync(zip)),
      productIdentity: sha256(JSON.stringify(PRODUCT)),
      workflow: sha256(read('.github/workflows/deploy.yml')),
      wrangler: sha256(read('apps/product-ts/wrangler.toml')),
      sbom: sha256(sbom),
      bun: Bun.version,
      platform: `${process.platform}-${process.arch}`,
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

async function writeRenderedWranglerConfig(
  appDir: string,
  resources: WorkerResources = {}
): Promise<string> {
  const env = activeEnvFile();
  const { build, ...config } = renderWranglerConfig(
    readBaseConfig(appDir),
    env,
    resources
  );
  if (!isRecord(build) || build['command'] !== 'bun scripts/split-worker.ts')
    throw new Error('Unsupported Worker build command');
  const builder = Bun.spawn([process.execPath, 'scripts/split-worker.ts'], {
    cwd: appDir,
    env: { PATH: process.env['PATH'], NODE_ENV: 'production' },
    stdout: 'inherit',
    stderr: 'inherit',
  });
  if ((await builder.exited) !== 0)
    throw new Error('Worker module build failed');
  return writeConfig(appDir, env.env, config);
}

export async function prepareWorkerConfig(
  appDir: string,
  resources: WorkerResources = {}
): Promise<string> {
  return writeRenderedWranglerConfig(appDir, resources);
}

function wranglerEnv(accountId: string): Record<string, string | undefined> {
  return {
    PATH: process.env['PATH'],
    HOME: process.env['HOME'],
    TMPDIR: process.env['TMPDIR'],
    CI: process.env['CI'],
    CLOUDFLARE_API_TOKEN: process.env['CLOUDFLARE_API_TOKEN'],
    CLOUDFLARE_ACCOUNT_ID: accountId,
    WRANGLER_SEND_METRICS: 'false',
  };
}

function readOutput(path: string): WranglerResult['output'] {
  let content = '';
  try {
    content = readFileSync(path, 'utf8');
  } catch {
    return [];
  }
  return content
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) =>
      parseShape(isJsonRecord, JSON.parse(line), 'wrangler output line')
    );
}

function releasePorts(accountId: string): ReleasePorts {
  const cacheDir = resolve(import.meta.dir, '../../..', '.cache', 'wrangler');
  mkdirSync(cacheDir, { recursive: true });
  return {
    wrangler: async (args) => {
      const outputFile = join(
        cacheDir,
        `wrangler-output.${process.pid}.ndjson`
      );
      rmSync(outputFile, { force: true });
      const proc = Bun.spawn(['wrangler', ...args], {
        cwd: cacheDir,
        env: {
          ...wranglerEnv(accountId),
          WRANGLER_OUTPUT_FILE_PATH: outputFile,
        },
        stdout: 'pipe',
        stderr: 'pipe',
      });
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      if (!args.includes('--json')) process.stdout.write(stdout);
      process.stderr.write(stderr);
      const output = readOutput(outputFile);
      rmSync(outputFile, { force: true });
      return { exitCode, stdout, stderr, output };
    },
    probe: async (url, timeoutMs) => {
      try {
        const startedAtMs = wallClock.now();
        const response = await fetch(url, {
          redirect: 'error',
          cache: 'no-store',
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status !== 200) return false;
        const body: unknown = await response.json();
        return (
          new URL(url).pathname === '/api/health/ready' &&
          isReadinessBodyForProduction(body, response.headers, {
            startedAtMs,
            finishedAtMs: wallClock.now(),
            timeoutMs,
          })
        );
      } catch {
        return false;
      }
    },
    sleep: (ms) => Bun.sleep(ms),
    log: (line) => writeLine(line),
  };
}

function healthUrls(env: EnvFile): readonly string[] {
  return [env.hosts.web, env.hosts.api].map(
    (host) => `https://${host}/api/health/ready`
  );
}

const versionUploadShape = shape({ mode: literal('version'), versionId: text });
const migrationUploadShape = shape({ mode: literal('migration') });

const uploadShape: Guard<Upload> = (value): value is Upload =>
  versionUploadShape(value) || migrationUploadShape(value);

const uploadRecordShape = shape({
  message: text,
  previous: nullable(text),
  upload: uploadShape,
});

type UploadRecord = Infer<typeof uploadRecordShape>;

function uploadRecordPath(appDir: string): string {
  return join(appDir, '.cache', 'release-upload.json');
}

function readUploadRecord(appDir: string): UploadRecord {
  return parseShape(
    uploadRecordShape,
    JSON.parse(readFileSync(uploadRecordPath(appDir), 'utf8')),
    'release upload record'
  );
}

export function uploadedRelease(appDir: string): Upload {
  return readUploadRecord(appDir).upload;
}

type ReleaseOptions = {
  readonly appDir: string;
  readonly secrets: Readonly<Record<string, string>>;
  readonly resources?: WorkerResources;
  readonly prebuiltConfig?: string;
  readonly message: string;
  readonly handover?: boolean;
  readonly route?: ReleaseRoute;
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
      healthUrls: healthUrls(env),
      ...(options.route === undefined ? {} : { route: options.route }),
    });
  } finally {
    rmSync(secretsFile, { force: true });
    rmdirSync(secretsDir);
  }
}

export async function uploadPrebuilt(
  appDir: string,
  ports: ReleasePorts,
  request: ReleaseRequest,
  expectedManifest: string
) {
  const files = releaseFiles(appDir, request.config, request.message);
  if (files.manifest !== expectedManifest)
    throw new Error('Release manifest changed after packaging');
  const artifact = artifactDigest(files);
  const upload = await uploadVersion(ports, {
    ...request,
    message: versionAnnotation(request.message, artifact),
  });
  if (upload.mode !== 'version')
    throw new Error(
      'Durable Object migrations require a verified migration plan'
    );
  if (
    artifactDigest(releaseFiles(appDir, request.config, request.message)) !==
    artifact
  )
    throw new Error('Release content changed during upload');
  return { upload, files, artifact };
}

export async function uploadAppWorker(
  options: ReleaseOptions & { readonly manifest: string }
): Promise<Upload> {
  return withRequest(options, async (ports, request) => {
    const previous = await currentVersionId(ports, request.workerName);
    if (!previous || options.handover)
      throw new Error('Worker handover requires a verified migration plan');
    const { materials } = buildEvidence(ROOT);
    const prebuilt = await uploadPrebuilt(
      options.appDir,
      ports,
      request,
      options.manifest
    );
    const record = {
      message: options.message,
      previous,
      materials,
      ...prebuilt,
    };
    writeFileSync(uploadRecordPath(options.appDir), JSON.stringify(record));
    return record.upload;
  });
}

export async function goLiveAppWorker(
  _options: ReleaseOptions
): Promise<ReleaseResult> {
  throw new Error(
    'Direct go-live is disabled. Use the verified release promotion workflow.'
  );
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
  return expected.sbom;
}

if (import.meta.main) {
  const dir = process.env['RUNNER_TEMP'];
  const digest = process.env['RELEASE_RECORD_SHA256'];
  const commit = process.env['GITHUB_SHA'];
  if (!dir || !digest || !commit)
    throw new Error('Missing build verification context');
  const record = readFileSync(join(dir, 'release-version/release-upload.json'));
  writeFileSync(
    join(dir, 'release-sbom.json'),
    verifyBuildEvidence(ROOT, record, digest, commit)
  );
}
