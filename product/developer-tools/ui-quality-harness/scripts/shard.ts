// @io-wall-ok clock process

import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { Browser } from '@playwright/test';
import {
  captureStoryFrame,
  closeWorkerPage,
  ensureFreshPage,
  launchPinnedBrowser,
  openWorkerPage,
  startStaticStorybook,
} from '@product/experience-coverage-harness/browser-pool';
import {
  type DecodedPromptBank,
  type ManifestScenario,
  storyIframeUrl,
} from '@product/experience-coverage-harness/manifest';
import { buildAuditTreeInitScript } from '@product/experience-coverage-harness/page-audit';
import type {
  ScreenScoreRecord,
  ShardOutput,
} from '@product/experience-coverage-harness/report';
import { partitionBalanced } from '@product/experience-coverage-harness/scoring';
import * as ort from 'onnxruntime-node';
import type { DefectEmbeddingBank } from '../src/feedback';
import { decodeDefectBank, decodePromptBank } from '../src/feedback';
import { readPrepared, verifyCapture } from './ci-size';
import {
  buildScoredOutcome,
  type CapturedFrame,
  type HighlightCandidate,
  recordHighlight,
  screenshotToClipCrops,
  toScreenTimings,
  writeRawScreenshot,
} from './crops';
import { captureExperience, experienceRun } from './experience-ci';
import { ensureUiClipModels } from './model-store';
import { persistShardArtifacts } from './report-cli';
import {
  createVisionBatcher,
  type TraceEvent,
  type VisionBatcher,
} from './vision-batcher';

type ShardRunOptions = {
  readonly manifestPath: string;
  readonly storybookDir: string;
  readonly modelDir: string;
  readonly outDir: string;
  readonly shard: string;
  readonly concurrency: number;
  readonly batchSize: number;
  readonly thumbnails: number;
  readonly ortThreads?: number;
  readonly saveScreenshotsDir?: string;
};

type ShardAccumulator = {
  readonly results: ScreenScoreRecord[];
  readonly errors: { readonly key: string; readonly message: string }[];
  readonly highlights: HighlightCandidate[];
  readonly traces: TraceEvent[];
  cursor: number;
};

type WorkerContext = {
  readonly baseUrl: string;
  readonly auditInitScript: string;
  readonly batcher: VisionBatcher;
  readonly promptBank: DecodedPromptBank | null;
  readonly defectBank: DefectEmbeddingBank;
  readonly accumulator: ShardAccumulator;
  readonly highlightLimit: number;
  readonly originMs: number;
  readonly saveScreenshotsDir?: string;
  readonly pendingPost: Set<Promise<void>>;
  readonly maxPendingPost: number;
};

const PROGRESS_INTERVAL = 25;

function recordError(
  accumulator: ShardAccumulator,
  key: string,
  error: unknown
): void {
  const message = error instanceof Error ? error.message : String(error);
  accumulator.errors.push({ key, message });
  process.stderr.write(
    `[ui-quality] ${key} failed: ${Bun.stripANSI(message).replace(/\s+/g, ' ').slice(0, 300)}\n`
  );
}

function logShardProgress(
  accumulator: ShardAccumulator,
  total: number,
  originMs: number
): void {
  const done = accumulator.results.length + accumulator.errors.length;
  if (done === 0 || (done % PROGRESS_INTERVAL !== 0 && done !== total)) return;
  const elapsedSec = Math.max(0.1, (performance.now() - originMs) / 1000);
  const rssMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
  process.stderr.write(
    `[ui-quality] ${String(done)}/${String(total)} (${(done / elapsedSec).toFixed(1)} screens/s, ${String(accumulator.errors.length)} errors, ${String(rssMb)} MB RSS)\n`
  );
}

function logViolations(record: ScreenScoreRecord) {
  const first = record.violations[0];
  if (first) {
    const detail = [first.rule, first.target, first.detail]
      .join(' ')
      .replace(/\s+/g, ' ')
      .slice(0, 300);
    process.stderr.write(
      `[ui-quality] ${record.key} (${String(record.violations.length)} violations) ${detail}\n`
    );
  }
}

async function scoreCapturedFrame(options: {
  readonly ctx: WorkerContext;
  readonly scenario: ManifestScenario;
  readonly frame: CapturedFrame;
  readonly started: number;
  readonly workerId: number;
  readonly total: number;
}): Promise<void> {
  const { ctx, scenario, frame, started, workerId, total } = options;
  try {
    const tCrop = performance.now();
    const prepared = await screenshotToClipCrops(frame.png);
    const cropMs = performance.now() - tCrop;
    const tInfer = performance.now();
    const encoded = await ctx.batcher.encode(prepared.crops);
    const inferenceWaitMs = performance.now() - tInfer;
    const totalMs = Math.round(performance.now() - started);
    const rawScreenshot = ctx.saveScreenshotsDir
      ? writeRawScreenshot(ctx.saveScreenshotsDir, scenario.key, frame.png)
      : undefined;
    const outcome = buildScoredOutcome({
      scenario,
      frame,
      prepared,
      encoded,
      promptBank: ctx.promptBank,
      defectBank: ctx.defectBank,
      timings: toScreenTimings(frame, cropMs, inferenceWaitMs, totalMs),
      ...(rawScreenshot ? { rawScreenshot } : {}),
    });
    ctx.accumulator.traces.push({
      name: scenario.key,
      cat: 'screen',
      ph: 'X',
      ts: Math.round((started - ctx.originMs) * 1000),
      dur: totalMs * 1000,
      pid: 1,
      tid: workerId,
      args: {
        scorePct: Math.round(outcome.record.score * 1000) / 10,
        crops: prepared.crops.length,
        violations: outcome.record.violations.length,
        warnings: outcome.record.warnings.length,
      },
    });
    ctx.accumulator.results.push(outcome.record);
    logViolations(outcome.record);
    recordHighlight(
      ctx.accumulator.highlights,
      outcome.highlight,
      ctx.highlightLimit
    );
  } catch (error) {
    recordError(ctx.accumulator, scenario.key, error);
  } finally {
    logShardProgress(ctx.accumulator, total, ctx.originMs);
  }
}

function enqueuePostProcess(
  ctx: WorkerContext,
  task: Promise<void>
): Promise<void> {
  ctx.pendingPost.add(task);
  void task.finally(() => {
    ctx.pendingPost.delete(task);
  });
  if (ctx.pendingPost.size < ctx.maxPendingPost) return Promise.resolve();
  return Promise.race(ctx.pendingPost);
}

async function runWorkerLoop(
  ctx: WorkerContext,
  browser: Browser,
  assigned: readonly ManifestScenario[],
  workerId: number
): Promise<void> {
  let handle = await openWorkerPage(browser, ctx.auditInitScript);
  try {
    for (let guard = 0; guard < assigned.length; guard++) {
      const scenario = assigned[ctx.accumulator.cursor];
      ctx.accumulator.cursor += 1;
      if (!scenario) break;
      handle = await ensureFreshPage(browser, handle, ctx.auditInitScript);
      const started = performance.now();
      try {
        const frame = await captureStoryFrame({
          handle,
          url: storyIframeUrl(ctx.baseUrl, scenario),
          storyId: scenario.storyId,
          globals: scenario.globals,
          width: scenario.width,
          height: scenario.height,
          now: () => performance.now(),
        });
        handle.handled += 1;
        await enqueuePostProcess(
          ctx,
          scoreCapturedFrame({
            ctx,
            scenario,
            frame,
            started,
            workerId,
            total: assigned.length,
          })
        );
      } catch (error) {
        handle = await ensureFreshPage(
          browser,
          handle,
          ctx.auditInitScript,
          true
        );
        recordError(ctx.accumulator, scenario.key, error);
        logShardProgress(ctx.accumulator, assigned.length, ctx.originMs);
      }
    }
  } finally {
    await closeWorkerPage(handle);
  }
}

type ShardPoolRuntime = {
  readonly session: ort.InferenceSession;
  readonly assigned: readonly ManifestScenario[];
  readonly promptBank: DecodedPromptBank | null;
  readonly defectBank: DefectEmbeddingBank;
  readonly originMs: number;
};

function createWorkerContext(options: {
  readonly run: ShardRunOptions;
  readonly runtime: ShardPoolRuntime;
  readonly baseUrl: string;
  readonly auditInitScript: string;
  readonly batcher: VisionBatcher;
  readonly accumulator: ShardAccumulator;
  readonly workers: number;
}): WorkerContext {
  return {
    baseUrl: options.baseUrl,
    auditInitScript: options.auditInitScript,
    batcher: options.batcher,
    promptBank: options.runtime.promptBank,
    defectBank: options.runtime.defectBank,
    accumulator: options.accumulator,
    highlightLimit: options.run.thumbnails,
    originMs: options.runtime.originMs,
    ...(options.run.saveScreenshotsDir
      ? { saveScreenshotsDir: options.run.saveScreenshotsDir }
      : {}),
    pendingPost: new Set(),
    maxPendingPost: Math.max(8, options.workers * 3),
  };
}

function createAccumulator(): ShardAccumulator {
  return { results: [], errors: [], highlights: [], traces: [], cursor: 0 };
}

async function executeShardPool(
  options: ShardRunOptions,
  runtime: ShardPoolRuntime
) {
  const accumulator = createAccumulator();
  const batcher = createVisionBatcher(runtime.session, {
    batchSize: options.batchSize,
    now: () => performance.now(),
    originMs: runtime.originMs,
    onTrace: (event) => accumulator.traces.push(event),
  });
  const auditInitScript = await buildAuditTreeInitScript();
  const tServer = performance.now();
  const server = startStaticStorybook(options.storybookDir);
  try {
    const serverStartMs = performance.now() - tServer;
    const tBrowser = performance.now();
    const browser = await launchPinnedBrowser();
    try {
      const browserLaunchMs = performance.now() - tBrowser;
      const workers = Math.max(
        1,
        Math.min(options.concurrency, runtime.assigned.length || 1)
      );
      const ctx = createWorkerContext({
        run: options,
        runtime,
        baseUrl: server.baseUrl,
        auditInitScript,
        batcher,
        accumulator,
        workers,
      });
      const tWork = performance.now();
      await Promise.all(
        Array.from({ length: workers }, (_, idx) =>
          runWorkerLoop(ctx, browser, runtime.assigned, idx + 1)
        )
      );
      await Promise.all(ctx.pendingPost);
      await batcher.flush();
      return {
        accumulator,
        batcher,
        workers,
        serverStartMs,
        browserLaunchMs,
        workWallMs: performance.now() - tWork,
      };
    } finally {
      await browser.close();
    }
  } finally {
    server.stop();
  }
}

function sortByViewportAndStory(
  scenarios: readonly ManifestScenario[]
): ManifestScenario[] {
  return [...scenarios].sort((a, b) => {
    if (a.width !== b.width) return a.width - b.width;
    if (a.height !== b.height) return a.height - b.height;
    if (a.storyId !== b.storyId) return a.storyId < b.storyId ? -1 : 1;
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
}

export async function runUiQualityShard(
  options: ShardRunOptions
): Promise<ShardOutput> {
  const originMs = performance.now();
  const manifest = readPrepared(options.manifestPath);
  verifyCapture(manifest, options.storybookDir);
  const assigned = sortByViewportAndStory(
    partitionBalanced(manifest.scenarios, options.shard)
  );
  const tModel = performance.now();
  const models = await ensureUiClipModels(options.modelDir, {
    visionOnly: true,
  });
  const cpus = Math.max(1, availableParallelism());
  const defaultThreads = Math.min(4, Math.max(1, Math.ceil(cpus / 2)));
  const session = await ort.InferenceSession.create(models.visionOnnx, {
    executionProviders: ['cpu'],
    graphOptimizationLevel: 'all',
    intraOpNumThreads: options.ortThreads ?? defaultThreads,
    interOpNumThreads: 1,
  });
  const modelLoadMs = performance.now() - tModel;
  let run: Awaited<ReturnType<typeof executeShardPool>>;
  try {
    run = await executeShardPool(options, {
      session,
      assigned,
      promptBank: decodePromptBank(manifest.promptBank),
      defectBank: decodeDefectBank(manifest.defectBank),
      originMs,
    });
  } finally {
    await session.release();
  }
  verifyCapture(manifest, options.storybookDir);
  return persistShardArtifacts({
    commit: manifest.commit,
    manifestDigest: manifest.manifestDigest,
    shard: options.shard,
    assignedKeys: assigned.map(({ key }) => key),
    modelId: manifest.modelId,
    revision: manifest.revision,
    outDir: options.outDir,
    originMs,
    modelLoadMs,
    browserLaunchMs: run.browserLaunchMs,
    serverStartMs: run.serverStartMs,
    workWallMs: run.workWallMs,
    workers: run.workers,
    stats: run.batcher.stats(),
    results: run.accumulator.results,
    errors: run.accumulator.errors,
    highlights: run.accumulator.highlights,
    traces: run.accumulator.traces,
  });
}

if (import.meta.main) {
  const repoRoot = resolve(import.meta.dirname, '../../../..');
  const cacheDir = resolve(
    repoRoot,
    'product/developer-tools/ui-quality-harness/.cache/uiclip'
  );
  const { values } = parseArgs({
    options: {
      manifest: { type: 'string', default: join(cacheDir, 'manifest.json') },
      'storybook-dir': {
        type: 'string',
        default: resolve(
          repoRoot,
          'product/developer-tools/storybook-harness/.cache/storybook'
        ),
      },
      'model-dir': { type: 'string', default: join(cacheDir, 'models') },
      out: { type: 'string', default: join(cacheDir, 'shards') },
      shard: { type: 'string', default: '1/1' },
      concurrency: { type: 'string', default: '4' },
      'batch-size': { type: 'string', default: '24' },
      thumbnails: { type: 'string', default: '16' },
      'ort-threads': { type: 'string' },
      'save-screenshots': { type: 'string' },
    },
  });
  const ortThreads = values['ort-threads']
    ? Number(values['ort-threads'])
    : undefined;
  const output = await runUiQualityShard({
    manifestPath: resolve(values.manifest),
    storybookDir: resolve(values['storybook-dir']),
    modelDir: resolve(values['model-dir']),
    outDir: resolve(values.out),
    shard: values.shard,
    concurrency: Number(values.concurrency),
    batchSize: Number(values['batch-size']),
    thumbnails: Number(values.thumbnails),
    ...(ortThreads !== undefined && Number.isFinite(ortThreads)
      ? { ortThreads }
      : {}),
    ...(values['save-screenshots']
      ? { saveScreenshotsDir: resolve(values['save-screenshots']) }
      : {}),
  });
  process.stdout.write(
    `Shard ${output.shard}: ${String(output.results.length)} screens, ${String(output.errors.length)} errors, ${(output.durationMs / 1000).toFixed(1)}s wall, ${(output.inferenceMs / 1000).toFixed(1)}s inference (${output.profile.screensPerSec.toFixed(1)} screens/s, ${String(output.profile.peakRssMb)} MB RSS)\n`
  );
  const run = experienceRun();
  if (run)
    captureExperience(
      run,
      values.shard,
      resolve(values['storybook-dir']),
      resolve(values.out)
    );
}
