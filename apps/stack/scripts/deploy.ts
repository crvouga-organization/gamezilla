#!/usr/bin/env bun
// @io-wall-ok filesystem process environment
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assert } from '@platform/assert-shared/singleton';
import { wallClock } from '@platform/clock-shared/wall';
import { removeTree } from '@platform/fs-server/remove-tree';
import { COMMIT_HASH_HEX_REGEX } from '@platform/git-shared/git';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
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
  goLiveAppWorker,
  prepareWorkerConfig,
  uploadAppWorker,
} from '@product/infra-server/worker-deploy';
import { workerState } from '@product/infra-shared/deployment-worker-state';
import {
  assertRoomNamespacePreserved,
  assertWorkerRetirable,
  domainsToMove,
  envDomains,
  retiredWorker,
  roomMigrations,
} from '@product/infra-shared/worker-lifecycle';
import { PRODUCT } from '@product/product-identity-shared/product-identity';
import { retainedAssetStore } from '../src/retained-asset-store';
import { assertDistBuiltFor, sealReleaseDist } from './dist-commit';
import {
  buildMobileBundle,
  installMobileUpdate,
  prepareMobileUpdate,
} from './mobile-update';
import { assertPublicPages } from './public-pages';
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

async function checkBuiltWeb(
  commitHash: string,
  { answers, recordings }: FilesForEveryone
) {
  const apiUrl = `https://${activeEnvFile().hosts.api}`;
  const original = assertDistBuiltFor(join(productDir, 'dist'), commitHash);
  const forEveryone = [
    ...installReleaseVoice(recordings, join(productDir, 'dist')),
    ...installReleaseAnswers(answers, join(productDir, 'dist')),
  ];
  if (activeEnvFile().protection === 'production')
    assertPublicPages(join(productDir, 'dist'), PRODUCT.brand);
  const generated = writeDistHeaders(join(productDir, 'dist'), apiUrl, {
    applePrefix: process.env['APPLE_APP_ID_PREFIX'],
    playCertificates: process.env['PLAY_APP_SIGNING_CERTIFICATES'],
  });
  await Promise.all([
    runAsync('bun', ['run', 'verify:bundle-budget', '--', '--release'], {
      cwd: productDir,
      label: 'product-worker: web bundle budget gate',
    }),
    runAsync(
      'bun',
      ['run', 'verify:live-dist', '--', `--expected-origin=${apiUrl}`],
      {
        cwd: productDir,
        label: 'product-worker: live web dist API URL gate',
      }
    ),
  ]);
  return { original, generated: [...generated, ...forEveryone] };
}

const phase = process.argv[2];
assert.ok(
  phase === 'upload' || phase === 'build-and-upload' || phase === 'go-live',
  'product-worker: deploy.ts takes `upload`, `build-and-upload` or `go-live`',
  { phase }
);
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

const route = {
  check: async (): Promise<void> => {
    const moving = domainsToMove(env, await state.domains());
    for (const service of new Set(moving.map((domain) => domain.service)))
      await state.checkDomains(
        service,
        moving.filter((domain) => domain.service === service)
      );
  },
  point: async (): Promise<void> => {
    const domains = await state.domains();
    const moving = domainsToMove(env, domains);
    if (moving.length === 0) return;
    await state.pointDomains(env.worker.name, envDomains(env, domains));
    for (const domain of moving)
      ok('Custom domain', `${domain.hostname} → ${env.worker.name}`);
  },
};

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
    route,
  };
}

async function deleteRetiredWorker(): Promise<void> {
  const retired = await retiredWorkerLeft();
  if (retired === undefined) return;
  assertWorkerRetirable(
    retired,
    await state.namespaces(),
    await state.domains()
  );
  await state.deleteScript(retired);
  ok('Previous Worker', `deleted ${retired}`);
}

async function buildReleaseArtifacts(buildWeb: boolean, apiUrl: string) {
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
    const webBuild = buildWeb
      ? runAsync('bun', ['run', 'build'], {
          cwd: productDir,
          env: buildEnv,
          label: 'product-worker: web build',
        })
      : Promise.resolve();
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
    const checkedWeb = Promise.all([readFilesForEveryone(), webBuild]).then(
      ([files]) => checkBuiltWeb(commitHash, files)
    );
    return await Promise.all([
      checkedWeb,
      preparedMobile,
      assetStore,
      workerConfig,
      preflight,
    ]);
  } finally {
    if (ownsCacheDir) removeTree(linguiCacheDir);
  }
}

async function buildAndUploadVersion(buildWeb: boolean) {
  const apiUrl = `https://${env.hosts.api}`;
  const [
    { original, generated },
    mobileUpdate,
    assets,
    { config: prebuiltConfig, previousVersion },
    [rawSecrets, before, handover],
  ] = await buildReleaseArtifacts(buildWeb, apiUrl);
  const mobile = installMobileUpdate(mobileUpdate, join(productDir, 'dist'));
  const manifest = sealReleaseDist(join(productDir, 'dist'), commitHash, {
    original,
    generated,
    mobile,
  });
  if (assets === null)
    throw new Error('Release asset storage requires S3 credentials');
  const release = releaseConfig(rawSecrets, before, handover);
  const [retained, uploaded] = await Promise.allSettled([
    retainReleaseAssets(join(productDir, 'dist'), assets, wallClock.now()),
    uploadAppWorker({ ...release, manifest, prebuiltConfig, previousVersion }),
  ]);
  if (retained.status === 'rejected') throw retained.reason;
  if (uploaded.status === 'rejected') throw uploaded.reason;
  return uploaded.value;
}

if (phase === 'upload' || phase === 'build-and-upload') {
  const upload = await (async () => {
    try {
      return await buildAndUploadVersion(phase === 'build-and-upload');
    } catch (error) {
      cleanupProductDist();
      throw error;
    }
  })();
  ok(
    'Application Worker',
    upload.mode === 'version'
      ? `uploaded version ${upload.versionId}`
      : 'carries a Durable Object migration; ships at go-live'
  );
} else {
  const [rawSecrets, before, handover] = await Promise.all([
    workerSecrets(),
    state.namespaces(),
    handoverPending(),
  ]);
  const release = releaseConfig(rawSecrets, before, handover);
  try {
    const result = await goLiveAppWorker(release);
    ok('Application Worker', `version ${result.versionId}`);
    assertRoomNamespacePreserved(env, before, await state.namespaces());
    await deleteRetiredWorker();
  } finally {
    cleanupProductDist();
  }
  ok(
    'Application Worker',
    `released to ${env.env} (${commitHash.slice(0, 12)})`
  );
}
