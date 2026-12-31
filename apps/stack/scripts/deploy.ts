#!/usr/bin/env bun
// @io-wall-ok filesystem process environment
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assert } from '@platform/assert-shared/singleton';
import { wallClock } from '@platform/clock-shared/wall';
import { removeTree } from '@platform/fs-server/remove-tree';
import { COMMIT_HASH_HEX_REGEX } from '@platform/git-shared/git';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import {
  artifactManifest,
  materializedFiles,
} from '@product/app-shell-vite-server/artifact-protection';
import { readCompanionRecordings } from '@product/companion-audio-server/read-companion-recordings';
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
import { retainedAssetStore } from '../src/retained-asset-store';
import {
  buildMobileBundle,
  installMobileUpdate,
  prepareMobileUpdate,
} from './mobile-update';
import { answersFromDatabase, installReleaseAnswers } from './release-answers';
import type { ReleaseFile } from './release-files';
import { writeDistHeaders } from './release-headers';
import { installReleaseVoice } from './release-voice';
import {
  RELEASE_STORE_ATTEMPTS,
  retainReleaseAssets,
} from './retain-release-assets';
import { requiredEnv, sharedDataStore } from './shared-data-store';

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

type FilesForEveryone = {
  readonly recordings: readonly ReleaseFile[];
  readonly answers: readonly ReleaseFile[];
};

async function readFilesForEveryone(): Promise<FilesForEveryone> {
  const [recordings, answers] = await Promise.all([
    readCompanionRecordings(
      sharedDataStore(createGlobalHttpClient(), RELEASE_STORE_ATTEMPTS)
    ),
    answersFromDatabase(requiredEnv('DATABASE_URL')),
  ]);
  return { recordings, answers };
}

function assembleWeb({ answers, recordings }: FilesForEveryone) {
  const apiUrl = `https://${activeEnvFile().hosts.api}`;
  const dist = join(productDir, 'dist');
  installReleaseVoice(recordings, dist);
  installReleaseAnswers(answers, dist);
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

async function buildReleaseArtifacts(apiUrl: string) {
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
    const preparedMobile = buildMobileBundle(productDir, commitHash, apiUrl, {
      LINGUI_MACRO_CACHE_DIR: linguiCacheDir,
    }).then((bundle) => prepareMobileUpdate(bundle, commitHash));
    const assetStore = retainedAssetStore(
      process.env,
      createGlobalHttpClient(),
      RELEASE_STORE_ATTEMPTS
    );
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
    const web = Promise.all([readFilesForEveryone(), webBuild]).then(
      ([files]) => assembleWeb(files)
    );
    return await Promise.all([
      web,
      preparedMobile,
      assetStore,
      workerConfig,
      preflight,
    ]);
  } finally {
    if (ownsCacheDir) removeTree(linguiCacheDir);
  }
}

async function buildAndUploadVersion() {
  const apiUrl = `https://${env.hosts.api}`;
  const [
    ,
    mobileUpdate,
    assets,
    { config: prebuiltConfig, previousVersion },
    [rawSecrets, before, handover],
  ] = await buildReleaseArtifacts(apiUrl);
  const dist = join(productDir, 'dist');
  installMobileUpdate(mobileUpdate, dist);
  writeFileSync(
    join(dist, 'artifact-provenance.json'),
    artifactManifest(materializedFiles(dist), commitHash, 'release')
  );
  if (assets === null)
    throw new Error('Release asset storage requires S3 credentials');
  const release = releaseConfig(rawSecrets, before, handover);
  const [retained, uploaded] = await Promise.allSettled([
    retainReleaseAssets(join(productDir, 'dist'), assets, wallClock.now()),
    uploadAppWorker({ ...release, prebuiltConfig, previousVersion }),
  ]);
  if (retained.status === 'rejected') throw retained.reason;
  if (uploaded.status === 'rejected') throw uploaded.reason;
  return uploaded.value;
}

try {
  const upload = await buildAndUploadVersion();
  ok('Application Worker', `uploaded version ${upload.versionId}`);
} catch (error) {
  cleanupProductDist();
  throw error;
}
