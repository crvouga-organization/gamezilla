#!/usr/bin/env bun
// @io-wall-ok filesystem process environment
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assert } from '@platform/assert-shared/singleton';
import { removeTree } from '@platform/fs-server/remove-tree';
import { COMMIT_HASH_HEX_REGEX } from '@platform/git-shared/git';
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
  prepareWorkerConfig,
  uploadAppWorker,
} from '@product/infra-server/worker-deploy';
import { workerState } from '@product/infra-shared/deployment-worker-state';
import {
  domainsToMove,
  retiredWorker,
  roomMigrations,
} from '@product/infra-shared/worker-lifecycle';
import { writeDistHeaders } from './release-headers';
import { publishReleaseAssets } from './retain-release-assets';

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

async function buildReleaseArtifacts() {
  const configuredCacheDir = process.env['LINGUI_MACRO_CACHE_DIR']?.trim();
  const ownsCacheDir = !configuredCacheDir;
  const linguiCacheDir = ownsCacheDir
    ? mkdtempSync(join(tmpdir(), 'lingui-macro-cache-'))
    : configuredCacheDir;
  if (!ownsCacheDir) mkdirSync(linguiCacheDir, { recursive: true });
  const buildEnv: NodeJS.ProcessEnv = {
    ...process.env,
    LINGUI_MACRO_CACHE_DIR: linguiCacheDir,
  };
  try {
    const webBuild = runAsync('bun', ['run', 'build'], {
      cwd: productDir,
      env: buildEnv,
      label: 'product-worker: web build',
    });
    const preflight = Promise.all([
      workerSecrets(),
      state.namespaces(),
      handoverPending(),
    ]);
    const workerConfig = preflight.then(([, before]) =>
      prepareWorkerConfig(productDir, {
        hyperdriveId: hyperdriveId(),
        roomMigrations: roomMigrations(env, before),
      })
    );
    return await Promise.all([
      webBuild.then(assembleWeb),
      workerConfig,
      preflight,
    ]);
  } finally {
    if (ownsCacheDir) removeTree(linguiCacheDir);
  }
}

async function checkWorkerContracts(): Promise<void> {
  const { assertWorkerContracts } = await import(
    '@apps/api/scripts/contract-manifest'
  );
  await assertWorkerContracts();
}

async function bundleReleaseData(): Promise<void> {
  const outdir = process.env['RELEASE_DATA_DIR'];
  if (!outdir) return;
  const entry = 'apps/stack/scripts/release.ts';
  const options = ['--target=bun', '--splitting', '--outdir', outdir];
  await runAsync('bun', ['build', ...options, '--root=.', entry], {
    cwd: REPO_ROOT,
    label: 'Release data bundle',
  });
}

/**
 * The build keeps every core busy and the upload mostly waits for the network,
 * so the checks and the data bundle run during the upload. A failed one still
 * stops the release: the uploaded version is never handed to promotion.
 */
async function buildAndUploadVersion() {
  const [
    ,
    { config: prebuiltConfig, previousVersion },
    [rawSecrets, before, handover],
  ] = await buildReleaseArtifacts();
  const dist = join(productDir, 'dist');
  writeFileSync(
    join(dist, 'artifact-provenance.json'),
    artifactManifest(materializedFiles(dist), commitHash, 'release')
  );
  const release = releaseConfig(rawSecrets, before, handover);
  const [upload] = await Promise.all([
    uploadAppWorker({ ...release, prebuiltConfig, previousVersion }),
    publishReleaseAssets(dist),
    checkWorkerContracts(),
    bundleReleaseData(),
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
