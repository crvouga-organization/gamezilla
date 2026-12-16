// @io-wall-ok filesystem clock process
import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { Browser, Page } from '@playwright/test';
import * as ort from 'onnxruntime-node';
import {
  computePatchHotspots,
  type DefectEmbeddingBank,
  evaluateDefectFeedback,
  highlightUiElements,
} from '../src/feedback';
import {
  decodeDefectBank,
  type ManifestScenario,
  parseUiQualityManifest,
  storyIframeUrl,
} from '../src/manifest';
import type {
  ScreenScoreRecord,
  ScreenTimings,
  ShardOutput,
} from '../src/report';
import {
  decodeFloat32Base64,
  partitionBalanced,
  scoreAgainstPrompts,
} from '../src/scoring';
import {
  captureStoryFrame,
  ensureFreshPage,
  launchPinnedBrowser,
  openWorkerPage,
  startStaticStorybook,
} from './browser-pool';
import {
  type HighlightCandidate,
  recordHighlight,
  screenshotToClipCrops,
} from './crops';
import { ensureUiClipModels } from './model-store';
import { persistShardArtifacts } from './report-cli';
import {
  createVisionBatcher,
  type TraceEvent,
  type VisionBatcher,
  type VisionEncodingResult,
} from './vision-batcher';

type Viewport = { width: number; height: number };

type ScoredOutcome = {
  readonly record: ScreenScoreRecord;
  readonly highlight: HighlightCandidate;
};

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
  readonly batcher: VisionBatcher;
  readonly defectBank: DefectEmbeddingBank;
  readonly accumulator: ShardAccumulator;
  readonly highlightLimit: number;
  readonly originMs: number;
};

type WorkerState = {
  readonly page: Page;
  readonly viewport: Viewport;
  readonly workerId: number;
};

function buildScoredOutcome(options: {
  readonly scenario: ManifestScenario;
  readonly frame: Awaited<ReturnType<typeof captureStoryFrame>>;
  readonly prepared: Awaited<ReturnType<typeof screenshotToClipCrops>>;
  readonly encoded: VisionEncodingResult;
  readonly defectBank: DefectEmbeddingBank;
  readonly timings: ScreenTimings;
}): ScoredOutcome {
  const { scenario, frame, prepared, encoded, defectBank, timings } = options;
  const posEmb = decodeFloat32Base64(scenario.posEmbedding);
  const negEmb = decodeFloat32Base64(scenario.negEmbedding);
  const scored = scoreAgainstPrompts(encoded.imageEmbedding, posEmb, negEmb);
  const hotspots = computePatchHotspots({
    patchEmbeddings: encoded.patchEmbeddings,
    plan: prepared.plan,
    origWidth: prepared.width,
    origHeight: prepared.height,
    posEmbedding: posEmb,
    negEmbedding: negEmb,
    bank: defectBank,
  });
  const elements = highlightUiElements(frame.domElements, hotspots);
  return {
    highlight: {
      key: scenario.key,
      score: scored.score,
      width: prepared.width,
      height: prepared.height,
      png: frame.png,
      hotspots,
      elements,
    },
    record: {
      key: scenario.key,
      storyId: scenario.storyId,
      title: scenario.title,
      storyName: scenario.storyName,
      width: scenario.width,
      height: scenario.height,
      caption: scenario.caption,
      crops: prepared.crops.length,
      ...scored,
      captureMs: Math.round(
        frame.navMs +
          frame.readyMs +
          frame.fontsMs +
          frame.domMs +
          frame.screenshotMs
      ),
      timings,
      feedbackWords: evaluateDefectFeedback(encoded.imageEmbedding, defectBank),
      highlightedElements: elements,
      hotspots: hotspots.slice(0, 6),
    },
  };
}

function toScreenTimings(
  frame: Awaited<ReturnType<typeof captureStoryFrame>>,
  cropMs: number,
  inferenceWaitMs: number,
  totalMs: number
): ScreenTimings {
  return {
    navMs: Math.round(frame.navMs),
    readyMs: Math.round(frame.readyMs),
    fontsMs: Math.round(frame.fontsMs),
    domMs: Math.round(frame.domMs),
    screenshotMs: Math.round(frame.screenshotMs),
    cropMs: Math.round(cropMs),
    inferenceWaitMs: Math.round(inferenceWaitMs),
    totalMs,
  };
}

async function captureAndScoreOne(
  ctx: WorkerContext,
  state: WorkerState,
  scenario: ManifestScenario
): Promise<ScoredOutcome> {
  const started = performance.now();
  const frame = await captureStoryFrame({
    page: state.page,
    url: storyIframeUrl(ctx.baseUrl, scenario),
    width: scenario.width,
    height: scenario.height,
    viewport: state.viewport,
    now: () => performance.now(),
  });
  const tCrop = performance.now();
  const prepared = await screenshotToClipCrops(frame.png);
  const cropMs = performance.now() - tCrop;
  const tInfer = performance.now();
  const encoded = await ctx.batcher.encode(prepared.crops);
  const inferenceWaitMs = performance.now() - tInfer;
  const totalMs = Math.round(performance.now() - started);
  const outcome = buildScoredOutcome({
    scenario,
    frame,
    prepared,
    encoded,
    defectBank: ctx.defectBank,
    timings: toScreenTimings(frame, cropMs, inferenceWaitMs, totalMs),
  });
  ctx.accumulator.traces.push({
    name: scenario.key,
    cat: 'screen',
    ph: 'X',
    ts: Math.round((started - ctx.originMs) * 1000),
    dur: totalMs * 1000,
    pid: 1,
    tid: state.workerId,
    args: {
      scorePct: Math.round(outcome.record.score * 1000) / 10,
      crops: prepared.crops.length,
    },
  });
  return outcome;
}

const PROGRESS_INTERVAL = 100;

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

async function scoreScenarioIntoAccumulator(
  ctx: WorkerContext,
  state: WorkerState,
  scenario: ManifestScenario
): Promise<void> {
  try {
    const outcome = await captureAndScoreOne(ctx, state, scenario);
    ctx.accumulator.results.push(outcome.record);
    recordHighlight(
      ctx.accumulator.highlights,
      outcome.highlight,
      ctx.highlightLimit
    );
  } catch (error) {
    ctx.accumulator.errors.push({
      key: scenario.key,
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

async function runWorkerLoop(
  ctx: WorkerContext,
  browser: Browser,
  assigned: readonly ManifestScenario[],
  workerId: number
): Promise<void> {
  let page = await openWorkerPage(browser);
  let handledOnPage = 0;
  const viewport: Viewport = { width: 390, height: 844 };
  try {
    for (let guard = 0; guard < assigned.length; guard++) {
      const scenario = assigned[ctx.accumulator.cursor];
      ctx.accumulator.cursor += 1;
      if (!scenario) break;
      const refreshed = await ensureFreshPage(
        browser,
        page,
        handledOnPage,
        viewport
      );
      page = refreshed.page;
      handledOnPage = refreshed.handled + 1;
      await scoreScenarioIntoAccumulator(
        ctx,
        { page, viewport, workerId },
        scenario
      );
      logShardProgress(ctx.accumulator, assigned.length, ctx.originMs);
    }
  } finally {
    await page
      .context()
      .close()
      .catch(() => undefined);
  }
}

type ShardPoolRuntime = {
  readonly session: ort.InferenceSession;
  readonly assigned: readonly ManifestScenario[];
  readonly defectBank: DefectEmbeddingBank;
  readonly originMs: number;
};

async function executeShardPool(
  options: ShardRunOptions,
  runtime: ShardPoolRuntime
) {
  const accumulator: ShardAccumulator = {
    results: [],
    errors: [],
    highlights: [],
    traces: [],
    cursor: 0,
  };
  const batcher = createVisionBatcher(runtime.session, {
    batchSize: options.batchSize,
    now: () => performance.now(),
    originMs: runtime.originMs,
    onTrace: (event) => accumulator.traces.push(event),
  });
  const tServer = performance.now();
  const server = startStaticStorybook(options.storybookDir);
  const serverStartMs = performance.now() - tServer;
  const tBrowser = performance.now();
  const browser = await launchPinnedBrowser();
  const browserLaunchMs = performance.now() - tBrowser;
  const workers = Math.max(
    1,
    Math.min(options.concurrency, runtime.assigned.length || 1)
  );
  const ctx: WorkerContext = {
    baseUrl: server.baseUrl,
    batcher,
    defectBank: runtime.defectBank,
    accumulator,
    highlightLimit: options.thumbnails,
    originMs: runtime.originMs,
  };
  const tWork = performance.now();
  try {
    await Promise.all(
      Array.from({ length: workers }, (_, idx) =>
        runWorkerLoop(ctx, browser, runtime.assigned, idx + 1)
      )
    );
    await batcher.flush();
  } finally {
    await browser.close();
    server.stop();
  }
  return {
    accumulator,
    batcher,
    workers,
    serverStartMs,
    browserLaunchMs,
    workWallMs: performance.now() - tWork,
  };
}

function sortByViewport(
  scenarios: readonly ManifestScenario[]
): ManifestScenario[] {
  return [...scenarios].sort((a, b) => {
    if (a.width !== b.width) return a.width - b.width;
    if (a.height !== b.height) return a.height - b.height;
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
}

export async function runUiQualityShard(
  options: ShardRunOptions
): Promise<ShardOutput> {
  const originMs = performance.now();
  const manifest = parseUiQualityManifest(
    readFileSync(options.manifestPath, 'utf8')
  );
  const assigned = sortByViewport(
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
  const run = await executeShardPool(options, {
    session,
    assigned,
    defectBank: decodeDefectBank(manifest.defectBank),
    originMs,
  }).finally(() => session.release());
  return persistShardArtifacts({
    shard: options.shard,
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
  const repoRoot = resolve(import.meta.dirname, '../../..');
  const cacheDir = resolve(
    repoRoot,
    'pkgs/ui-quality-harness-ts/.cache/uiclip'
  );
  const { values } = parseArgs({
    options: {
      manifest: { type: 'string', default: join(cacheDir, 'manifest.json') },
      'storybook-dir': {
        type: 'string',
        default: resolve(repoRoot, 'pkgs/ui-root-harness-ts/.cache/storybook'),
      },
      'model-dir': { type: 'string', default: join(cacheDir, 'models') },
      out: { type: 'string', default: join(cacheDir, 'shards') },
      shard: { type: 'string', default: '1/1' },
      concurrency: { type: 'string', default: '3' },
      'batch-size': { type: 'string', default: '16' },
      thumbnails: { type: 'string', default: '16' },
      'ort-threads': { type: 'string' },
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
  });
  process.stdout.write(
    `Shard ${output.shard}: ${String(output.results.length)} screens, ${String(output.errors.length)} errors, ${(output.durationMs / 1000).toFixed(1)}s wall, ${(output.inferenceMs / 1000).toFixed(1)}s inference (${output.profile.screensPerSec.toFixed(1)} screens/s, ${String(output.profile.peakRssMb)} MB RSS)\n`
  );
}
