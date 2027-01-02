#!/usr/bin/env bun
// @io-wall-ok environment filesystem process
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { wallClock } from '@platform/clock-shared/wall';
import { readEvidence } from '@platform/conformance-server/evidence-store';
import type { EvidenceRecord } from '@platform/conformance-shared/evidence';
import { removeTree } from '@platform/fs-server/remove-tree';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { envOrigins } from '@product/infra-shared/env-file';
import { ENV_FILES, LOCAL_SECRETS_ENV } from '@product/infra-shared/envs';
import { EVIDENCE_DIR } from '../src/live-browser';
import { buildLiveJourneyReport } from '../src/live-journey-report';
import {
  type JourneyVideoMetadata,
  liveJourneyVideosDir,
  readJourneyVideoMetadata,
} from '../src/live-journey-video';
import { retainedAssetStore } from '../src/retained-asset-store';
import { FEATURE_DIRS, PACKAGE_DIR } from './health-paths';

export const LIVE_JOURNEY_REPORT_DIR = join(
  PACKAGE_DIR,
  '.cache/live-journey-report'
);

type ReportFile = {
  readonly fileName: string;
  readonly bytes: Uint8Array;
  readonly contentType: string;
};

type RunContext = {
  readonly environment: string;
  readonly runId: string;
  readonly runAttempt: string | undefined;
  readonly sha: string;
  readonly repository: string | undefined;
  readonly generatedAt: string;
  readonly runToken: string;
};

function createRunToken(
  runId: string,
  attempt: string | undefined,
  sha: string,
  nowMs: number
): string {
  const safeRun =
    runId
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 24) || 'local';
  const safeAttempt = (attempt ?? '1')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 8);
  const salt = process.env['S3_SECRET_ACCESS_KEY'] ?? sha;
  const digest = createHash('sha256')
    .update(`${safeRun}:${safeAttempt}:${sha}:${String(nowMs)}:${salt}`)
    .digest('hex')
    .slice(0, 12);
  return `run-${safeRun}-${safeAttempt}-${digest}`;
}

function readRunContext(): RunContext {
  const nowMs = wallClock.now();
  const environment = process.env['SECRETS_ENV']?.trim() || LOCAL_SECRETS_ENV;
  const runId = process.env['GITHUB_RUN_ID']?.trim() || String(nowMs);
  const runAttempt = process.env['GITHUB_RUN_ATTEMPT']?.trim() || undefined;
  const sha = process.env['GITHUB_SHA']?.trim() || 'local';
  const repository = process.env['GITHUB_REPOSITORY']?.trim() || undefined;
  return {
    environment,
    runId,
    runAttempt,
    sha,
    repository,
    generatedAt: new Date(nowMs).toISOString(),
    runToken: createRunToken(runId, runAttempt, sha, nowMs),
  };
}

function resolveWebOrigin(environment: string): string | undefined {
  const override = process.env['WEB_CLIENT_ORIGIN']?.trim();
  if (override) return override.replace(/\/+$/, '');
  const file = ENV_FILES[environment];
  if (file === undefined) return undefined;
  return envOrigins(file).web.replace(/\/+$/, '');
}

function readRecords(reportDir: string): readonly EvidenceRecord[] {
  if (!existsSync(reportDir)) return [];
  try {
    return readEvidence(reportDir).records;
  } catch (error) {
    console.error(`report: failed reading evidence: ${String(error)}`);
    return [];
  }
}

function collectMediaFiles(
  videos: readonly JourneyVideoMetadata[],
  videosDir: string,
  outDir: string
): readonly ReportFile[] {
  const files: ReportFile[] = [];
  for (const video of videos) {
    const mp4Src = join(videosDir, video.mp4File);
    if (existsSync(mp4Src)) {
      copyFileSync(mp4Src, join(outDir, video.mp4File));
      files.push({
        fileName: video.mp4File,
        bytes: new Uint8Array(readFileSync(mp4Src)),
        contentType: 'video/mp4',
      });
    }
    if (video.gifFile !== null) {
      const gifSrc = join(videosDir, video.gifFile);
      if (existsSync(gifSrc)) {
        copyFileSync(gifSrc, join(outDir, video.gifFile));
        files.push({
          fileName: video.gifFile,
          bytes: new Uint8Array(readFileSync(gifSrc)),
          contentType: 'image/gif',
        });
      }
    }
  }
  return files;
}

async function uploadReportFiles(
  store: ObjectStore,
  runToken: string,
  files: readonly ReportFile[]
): Promise<boolean> {
  try {
    for (const file of files) {
      await store.put(
        `${runToken}/${file.fileName}`,
        file.bytes,
        file.contentType
      );
    }
    return true;
  } catch (error) {
    console.error(
      `report: failed uploading report assets to object store: ${String(error)}`
    );
    return false;
  }
}

function buildWorkflowRunUrl(
  repository: string | undefined,
  runId: string
): string | undefined {
  if (!repository || !/^\d+$/.test(runId)) return undefined;
  const serverUrl = (
    process.env['GITHUB_SERVER_URL']?.trim() || 'https://github.com'
  ).replace(/\/+$/, '');
  return `${serverUrl}/${repository}/actions/runs/${runId}`;
}

async function openReportStore(): Promise<ObjectStore | null> {
  const s3Env = {
    ...(process.env['S3_ACCESS_KEY_ID'] === undefined
      ? {}
      : { S3_ACCESS_KEY_ID: process.env['S3_ACCESS_KEY_ID'] }),
    ...(process.env['S3_SECRET_ACCESS_KEY'] === undefined
      ? {}
      : { S3_SECRET_ACCESS_KEY: process.env['S3_SECRET_ACCESS_KEY'] }),
    ...(process.env['S3_BUCKET'] === undefined
      ? {}
      : { S3_BUCKET: process.env['S3_BUCKET'] }),
    ...(process.env['S3_ENDPOINT'] === undefined
      ? {}
      : { S3_ENDPOINT: process.env['S3_ENDPOINT'] }),
    ...(process.env['S3_REGION'] === undefined
      ? {}
      : { S3_REGION: process.env['S3_REGION'] }),
  };
  return retainedAssetStore(
    s3Env,
    createGlobalHttpClient(),
    2,
    'live-journey-reports'
  );
}

async function renderAndUploadReport(input: {
  readonly baseInput: Omit<
    Parameters<typeof buildLiveJourneyReport>[0],
    'publicBaseUrl'
  >;
  readonly mediaFiles: readonly ReportFile[];
  readonly store: ObjectStore | null;
  readonly runToken: string;
  readonly webOrigin: string | undefined;
}): Promise<{
  readonly report: ReturnType<typeof buildLiveJourneyReport>;
  readonly publicBaseUrl: string | undefined;
}> {
  const candidatePublicBaseUrl =
    input.store !== null && input.webOrigin !== undefined
      ? `${input.webOrigin}/reports/live-journeys/${input.runToken}`
      : undefined;
  let report = buildLiveJourneyReport({
    ...input.baseInput,
    publicBaseUrl: candidatePublicBaseUrl,
  });
  if (input.store === null || candidatePublicBaseUrl === undefined) {
    return { report, publicBaseUrl: undefined };
  }
  const encoder = new TextEncoder();
  const uploaded = await uploadReportFiles(input.store, input.runToken, [
    ...input.mediaFiles,
    {
      fileName: 'manifest.json',
      bytes: encoder.encode(`${JSON.stringify(report.manifest, null, 2)}\n`),
      contentType: 'application/json; charset=utf-8',
    },
    {
      fileName: 'report.html',
      bytes: encoder.encode(report.html),
      contentType: 'text/html; charset=utf-8',
    },
  ]);
  if (uploaded) return { report, publicBaseUrl: candidatePublicBaseUrl };
  report = buildLiveJourneyReport({
    ...input.baseInput,
    publicBaseUrl: undefined,
  });
  return { report, publicBaseUrl: undefined };
}

function writeLocalOutputs(
  outDir: string,
  report: ReturnType<typeof buildLiveJourneyReport>,
  stepSummaryPath: string | undefined
): void {
  writeFileSync(join(outDir, 'report.html'), report.html, 'utf8');
  writeFileSync(join(outDir, 'summary.md'), `${report.markdown}\n`, 'utf8');
  writeFileSync(
    join(outDir, 'manifest.json'),
    `${JSON.stringify(report.manifest, null, 2)}\n`,
    'utf8'
  );
  if (stepSummaryPath) {
    appendFileSync(stepSummaryPath, `${report.markdown}\n`, 'utf8');
  }
}

export async function publishLiveJourneyReport(options?: {
  readonly reportDir?: string;
  readonly evidenceDir?: string;
  readonly outDir?: string;
  readonly stepSummaryPath?: string;
}): Promise<{
  readonly outDir: string;
  readonly publicBaseUrl: string | undefined;
  readonly videoCount: number;
  readonly totalChecks: number;
}> {
  const ctx = readRunContext();
  const reportDir = options?.reportDir ?? FEATURE_DIRS.reportDir;
  const evidenceDir = options?.evidenceDir ?? EVIDENCE_DIR;
  const outDir = options?.outDir ?? LIVE_JOURNEY_REPORT_DIR;

  removeTree(outDir);
  mkdirSync(outDir, { recursive: true });

  const records = readRecords(reportDir);
  const videos = readJourneyVideoMetadata(evidenceDir);
  const mediaFiles = collectMediaFiles(
    videos,
    liveJourneyVideosDir(evidenceDir),
    outDir
  );
  const { report, publicBaseUrl } = await renderAndUploadReport({
    baseInput: {
      runId: ctx.runId,
      runAttempt: ctx.runAttempt,
      sha: ctx.sha,
      repository: ctx.repository,
      environment: ctx.environment,
      generatedAt: ctx.generatedAt,
      workflowRunUrl: buildWorkflowRunUrl(ctx.repository, ctx.runId),
      records,
      videos,
    },
    mediaFiles,
    store: await openReportStore(),
    runToken: ctx.runToken,
    webOrigin: resolveWebOrigin(ctx.environment),
  });

  writeLocalOutputs(
    outDir,
    report,
    options?.stepSummaryPath ?? process.env['GITHUB_STEP_SUMMARY']?.trim()
  );
  const suffix = publicBaseUrl ? ` (${publicBaseUrl}/report.html)` : '';
  process.stdout.write(
    `report: wrote ${String(report.manifest.totals.total)} checks and ${String(report.manifest.totals.videos)} videos to ${outDir}${suffix}\n`
  );
  return {
    outDir,
    publicBaseUrl,
    videoCount: report.manifest.totals.videos,
    totalChecks: report.manifest.totals.total,
  };
}

if (import.meta.main) {
  await publishLiveJourneyReport();
}
