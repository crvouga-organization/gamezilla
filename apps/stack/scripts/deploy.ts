#!/usr/bin/env bun
// @io-wall-ok filesystem process environment
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assert } from '@platform/assert-shared/singleton';
import { removeTree } from '@platform/fs-server/remove-tree';
import { COMMIT_HASH_HEX_REGEX } from '@platform/git-shared/git';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import {
  artifactManifest,
  materializedFiles,
} from '@product/app-shell-vite-server/artifact-protection';
import { ok } from '@product/infra-secrets-server/fmt';
import { REPO_ROOT } from '@product/infra-secrets-server/paths';
import { runAsync, runCapture } from '@product/infra-secrets-server/subprocess';
import {
  hyperdriveId,
  workerSecrets,
} from '@product/infra-secrets-server/worker-secrets';
import { requireReleaseWorkflow } from '@product/infra-server/release-context';
import {
  activeEnvFile,
  buildWorkerModules,
  prepareWorkerConfig,
  uploadAppWorker,
} from '@product/infra-server/worker-deploy';
import { workerState } from '@product/infra-shared/deployment-worker-state';
import {
  domainsToMove,
  retiredWorker,
  roomMigrations,
} from '@product/infra-shared/worker-lifecycle';
import { retainedAssetStore } from '../src/retained-asset-store';
import { materializeComponent } from './release-components';
import { writeDistHeaders } from './release-headers';
import { releaseInputs } from './release-inputs';
import { publishReleaseAssets } from './retain-release-assets';
import { WORKER_MODULE_DIR } from './split-worker';

const productDir = join(import.meta.dirname, '..');

function resolveCommitHash(): string {
  const rawSha = runCapture('git', ['rev-parse', 'HEAD'], { cwd: REPO_ROOT });
  const commitHash = rawSha.trim().toLowerCase();
  assert.ok(
    COMMIT_HASH_HEX_REGEX.test(commitHash),
    'product-worker: git HEAD must be a valid lowercase hex commit SHA',
    { rawSha }
  );
  return commitHash;
}

function cleanupProductDist(): void {
  removeTree(join(productDir, 'dist'));
}

function assembleWeb() {
  const apiUrl = `https://${activeEnvFile().hosts.api}`;
  const dist = join(productDir, 'dist');
  writeDistHeaders(dist, apiUrl, {
    applePrefix: process.env['APPLE_APP_ID_PREFIX'],
    playCertificates: process.env['PLAY_APP_SIGNING_CERTIFICATES'],
  });
}

requireReleaseWorkflow(process.env);
const commitHash = resolveCommitHash();
const env = activeEnvFile();
const state = workerState(env);

async function retiredWorkerLeft(): Promise<string | undefined> {
  const retired = retiredWorker(env);
  return retired !== undefined && (await state.scriptExists(retired))
    ? retired
    : undefined;
}

async function handoverPending(): Promise<boolean> {
  const [exists, domains, retired] = await Promise.all([
    state.scriptExists(env.worker.name),
    state.domains(),
    retiredWorkerLeft(),
  ]);
  return (
    !exists || domainsToMove(env, domains).length > 0 || retired !== undefined
  );
}

function releaseConfig(
  rawSecrets: Readonly<Record<string, string>>,
  before: Awaited<ReturnType<typeof state.namespaces>>,
  handover: boolean
) {
  return {
    appDir: productDir,
    secrets: { ...rawSecrets, BUILD_SHA: commitHash },
    resources: {
      hyperdriveId: hyperdriveId(),
      roomMigrations: roomMigrations(env, before),
    },
    message: commitHash,
    handover,
  };
}

async function buildWeb() {
  const configuredCacheDir = process.env['LINGUI_MACRO_CACHE_DIR']?.trim();
  const linguiCacheDir =
    configuredCacheDir || mkdtempSync(join(tmpdir(), 'lingui-macro-cache-'));
  if (configuredCacheDir) mkdirSync(linguiCacheDir, { recursive: true });
  try {
    await runAsync('bun', ['run', 'build'], {
      cwd: productDir,
      env: {
        ...process.env,
        VITE_COMMIT_HASH: commitHash,
        LINGUI_MACRO_CACHE_DIR: linguiCacheDir,
      },
      label: 'product-worker: web build',
    });
    assembleWeb();
    const dist = join(productDir, 'dist');
    writeFileSync(
      join(dist, 'artifact-provenance.json'),
      artifactManifest(materializedFiles(dist), commitHash, 'release')
    );
  } finally {
    if (!configuredCacheDir) removeTree(linguiCacheDir);
  }
}

async function buildComponents() {
  const inputs = releaseInputs(REPO_ROOT);
  const store = await retainedAssetStore(process.env, createGlobalHttpClient());
  const common = {
    store,
    commit: commitHash,
    secret: process.env['AUTH_SECRET'] ?? '',
    warn: (message: string) => console.warn(message),
  };
  return Promise.all([
    materializeComponent({
      ...common,
      part: 'web',
      input: inputs.web,
      dir: join(productDir, 'dist'),
      build: buildWeb,
      publish: () => publishReleaseAssets(join(productDir, 'dist')),
    }),
    materializeComponent({
      ...common,
      part: 'api',
      input: inputs.api,
      dir: join(productDir, WORKER_MODULE_DIR),
      build: () => buildWorkerModules(productDir),
    }),
  ]);
}

async function buildAndUploadVersion() {
  const preflight = Promise.all([
    workerSecrets(),
    state.namespaces(),
    handoverPending(),
  ]);
  const workerConfig = preflight.then(([, before]) =>
    prepareWorkerConfig(
      productDir,
      {
        hyperdriveId: hyperdriveId(),
        roomMigrations: roomMigrations(env, before),
      },
      true
    )
  );
  const [
    [web, api],
    { config: prebuiltConfig, previousVersion },
    [rawSecrets, before, handover],
  ] = await Promise.all([buildComponents(), workerConfig, preflight]);
  const components = {
    web: { input: web.input, commit: web.commit },
    api: { input: api.input, commit: api.commit },
  };
  for (const [part, component] of Object.entries({ web, api })) {
    ok(
      part,
      (component.reused ? 'reused ' : 'built ') +
        component.input +
        ' from ' +
        component.commit
    );
  }
  const release = releaseConfig(rawSecrets, before, handover);
  const [upload] = await Promise.all([
    uploadAppWorker({
      ...release,
      prebuiltConfig,
      previousVersion,
      components,
    }),
    web.publish(),
    api.publish(),
  ]);
  return upload;
}

try {
  const upload = await buildAndUploadVersion();
  ok('Application Worker', `uploaded version ${upload.versionId}`);
} catch (error) {
  cleanupProductDist();
  throw error;
}
