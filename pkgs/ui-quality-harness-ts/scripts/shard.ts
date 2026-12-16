// @io-wall-ok filesystem clock process
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
import {
  buildShardProfile,
  type ScreenScoreRecord,
  type ScreenTimings,
  type ShardOutput,
} from '../src/report';
import {
  decodeFloat32Base64,
  partitionBalanced,
  scoreAgainstPrompts,
} from '../src/scoring';
import {
  captureStoryFrame,
  launchPinnedBrowser,
  openWorkerPage,
  startStaticStorybook,
} from './browser-pool';
import {
  type HighlightCandidate,
  screenshotToClipCrops,
  writeHighlightOverlays,
} from './crops';
import { ensureUiClipModels } from './model-store';
import {
  createVisionBatcher,
  type TraceEvent,
  type VisionBatcher,
  type VisionEncodingResult,
} from './vision-batcher';

type ShardAccumulator = {
  readonly results: ScreenScoreRecord[];
  readonly errors: { readonly key: string; readonly message: string }[];
  readonly highlights: HighlightCandidate[];
  readonly traces: TraceEvent[];
  cursor: number;
};

function recordHighlight(
  candidates: HighlightCandidate[],
  candidate: HighlightCandidate,
  limit: number
): void {
  if (limit <= 0) return;
  candidates.push(candidate);
  candidates.sort((left, right) => left.score - right.score);
  if (candidates.length > limit) candidates.length = limit;
}

function buildScoredOutcome(options: {
  readonly scenario: ManifestScenario;
  readonly frame: Awaited<ReturnType<typeof captureStoryFrame>>;
  readonly prepared: Awaited<ReturnType<typeof screenshotToClipCrops>>;
  readonly encoded: VisionEncodingResult;
  readonly defectBank: DefectEmbeddingBank;
  readonly timings: ScreenTimings;
}): {
  readonly record: ScreenScoreRecord;
  readonly highlight: HighlightCandidate;
} {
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

async function captureAndScoreOne(options: {
  readonly page: Page;
  readonly baseUrl: string;
  readonly scenario: ManifestScenario;
  readonly batcher: VisionBatcher;
  readonly defectBank: DefectEmbeddingBank;
  readonly viewport: { width: number; height: number };
  readonly workerId: number;
  readonly originMs: number;
  readonly traces: TraceEvent[];
}): Promise<{
  readonly record: ScreenScoreRecord;
  readonly highlight: HighlightCandidate;
}> {
  const { scenario, batcher, defectBank } = options;
  const started = performance.now();
  const frame = await captureStoryFrame({
    page: options.page,
    url: storyIframeUrl(options.baseUrl, scenario),
    width: scenario.width,
    height: scenario.height,
    viewport: options.viewport,
    now: () => performance.now(),
  });
  const tCrop = performance.now();
  const prepared = await screenshotToClipCrops(frame.png);
  const cropMs = performance.now() - tCrop;
  const tInfer = performance.now();
  const encoded = await batcher.encode(prepared.crops);
  const inferenceWaitMs = performance.now() - tInfer;
  const totalMs = Math.round(performance.now() - started);
  const outcome = buildScoredOutcome({
    scenario,
    frame,
    prepared,
    encoded,
    defectBank,
    timings: toScreenTimings(frame, cropMs, inferenceWaitMs, totalMs),
  });
  options.traces.push({
    name: scenario.key,
    cat: 'screen',
    ph: 'X',
    ts: Math.round((started - options.originMs) * 1000),
    dur: totalMs * 1000,
    pid: 1,
    tid: options.workerId,
    args: {
      scorePct: Math.round(outcome.record.score * 1000) / 10,
      crops: prepared.crops.length,
    },
  });
  return outcome;
}

const PAGE_RECYCLE_INTERVAL = 50;
const PROGRESS_INTERVAL = 100;

async function ensureFreshPage(
  browser: Browser,
  current: Page,
  handledOnPage: number,
  viewport: { width: number; height: number }
): Promise<{ readonly page: Page; readonly handled: number }> {
  if (!current.isClosed() && handledOnPage < PAGE_RECYCLE_INTERVAL) {
    return { page: current, handled: handledOnPage };
  }
  await current
    .context()
    .close()
    .catch(() => undefined);
  viewport.width = 390;
  viewport.height = 844;
  return { page: await openWorkerPage(browser), handled: 0 };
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

async function scoreScenarioIntoAccumulator(options: {
  readonly page: Page;
  readonly baseUrl: string;
  readonly scenario: ManifestScenario;
  readonly batcher: VisionBatcher;
  readonly defectBank: DefectEmbeddingBank;
  readonly viewport: { width: number; height: number };
  readonly workerId: number;
  readonly originMs: number;
  readonly accumulator: ShardAccumulator;
  readonly highlightLimit: number;
}): Promise<void> {
  try {
    const outcome = await captureAndScoreOne({
      page: options.page,
      baseUrl: options.baseUrl,
      scenario: options.scenario,
      batcher: options.batcher,
      defectBank: options.defectBank,
      viewport: options.viewport,
      workerId: options.workerId,
      originMs: options.originMs,
      traces: options.accumulator.traces,
    });
    options.accumulator.results.push(outcome.record);
    recordHighlight(
      options.accumulator.highlights,
      outcome.highlight,
      options.highlightLimit
    );
  } catch (error) {
    options.accumulator.errors.push({
      key: options.scenario.key,
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

async function runWorkerLoop(options: {
  readonly browser: Browser;
  readonly baseUrl: string;
  readonly assigned: readonly ManifestScenario[];
  readonly batcher: VisionBatcher;
  readonly defectBank: DefectEmbeddingBank;
  readonly accumulator: ShardAccumulator;
  readonly highlightLimit: number;
  readonly workerId: number;
  readonly originMs: number;
}): Promise<void> {
  let page = await openWorkerPage(options.browser);
  let handledOnPage = 0;
  const viewport = { width: 390, height: 844 };
  try {
    for (let guard = 0; guard < options.assigned.length; guard++) {
      const scenario = options.assigned[options.accumulator.cursor];
      options.accumulator.cursor += 1;
      if (!scenario) break;
      const refreshed = await ensureFreshPage(
        options.browser,
        page,
        handledOnPage,
        viewport
      );
      page = refreshed.page;
      handledOnPage = refreshed.handled + 1;
      await scoreScenarioIntoAccumulator({
        page,
        baseUrl: options.baseUrl,
        scenario,
        batcher: options.batcher,
        defectBank: options.defectBank,
        viewport,
        workerId: options.workerId,
        originMs: options.originMs,
        accumulator: options.accumulator,
        highlightLimit: options.highlightLimit,
      });
      logShardProgress(
        options.accumulator,
        options.assigned.length,
        options.originMs
      );
    }
  } finally {
    await page
      .context()
      .close()
      .catch(() => undefined);
  }
}

function createAccumulator(): ShardAccumulator {
  return { results: [], errors: [], highlights: [], traces: [], cursor: 0 };
}

async function executeShardPool(options: {
  readonly session: ort.InferenceSession;
  readonly storybookDir: string;
  readonly assigned: readonly ManifestScenario[];
  readonly defectBank: DefectEmbeddingBank;
  readonly concurrency: number;
  readonly batchSize: number;
  readonly thumbnails: number;
  readonly originMs: number;
}) {
  const accumulator = createAccumulator();
  const batcher = createVisionBatcher(options.session, {
    batchSize: options.batchSize,
    now: () => performance.now(),
    originMs: options.originMs,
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
    Math.min(options.concurrency, options.assigned.length || 1)
  );
  const tWork = performance.now();
  try {
    await Promise.all(
      Array.from({ length: workers }, (_, idx) =>
        runWorkerLoop({
          browser,
          baseUrl: server.baseUrl,
          assigned: options.assigned,
          batcher,
          defectBank: options.defectBank,
          accumulator,
          highlightLimit: options.thumbnails,
          workerId: idx + 1,
          originMs: options.originMs,
        })
      )
    );
    await batcher.flush();
  } finally {
    await browser.close();
    server.stop();
  }
  const workWallMs = performance.now() - tWork;
  return {
    accumulator,
    batcher,
    workers,
    serverStartMs,
    browserLaunchMs,
    workWallMs,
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

async function persistShardArtifacts(options: {
  readonly shard: string;
  readonly modelId: string;
  readonly revision: string;
  readonly outDir: string;
  readonly originMs: number;
  readonly modelLoadMs: number;
  readonly run: Awaited<ReturnType<typeof executeShardPool>>;
}): Promise<ShardOutput> {
  mkdirSync(options.outDir, { recursive: true });
  const tOverlay = performance.now();
  const thumbMap = await writeHighlightOverlays(
    options.outDir,
    options.run.accumulator.highlights
  );
  const overlayMs = performance.now() - tOverlay;
  const totalWallMs = performance.now() - options.originMs;
  const stats = options.run.batcher.stats();
  const output: ShardOutput = {
    shard: options.shard,
    modelId: options.modelId,
    revision: options.revision,
    durationMs: Math.round(totalWallMs),
    inferenceMs: Math.round(stats.inferenceMs),
    totalCrops: stats.totalCrops,
    profile: buildShardProfile({
      modelLoadMs: options.modelLoadMs,
      browserLaunchMs: options.run.browserLaunchMs,
      serverStartMs: options.run.serverStartMs,
      workWallMs: options.run.workWallMs,
      overlayMs,
      totalWallMs,
      workers: options.run.workers,
      totalCrops: stats.totalCrops,
      totalBatches: stats.totalBatches,
      inferenceMs: stats.inferenceMs,
      peakRssMb: process.memoryUsage().rss / (1024 * 1024),
      results: options.run.accumulator.results,
    }),
    results: options.run.accumulator.results.map((item) => {
      const thumbnail = thumbMap.get(item.key);
      return thumbnail ? { ...item, thumbnail } : item;
    }),
    errors: options.run.accumulator.errors,
  };
  const shardNumber = options.shard.split('/')[0] ?? '1';
  writeFileSync(
    join(options.outDir, `shard-${shardNumber}.json`),
    JSON.stringify(output, null, 2)
  );
  writeFileSync(
    join(options.outDir, `trace-${shardNumber}.json`),
    JSON.stringify({ traceEvents: options.run.accumulator.traces })
  );
  return output;
}

export async function runUiQualityShard(options: {
  readonly manifestPath: string;
  readonly storybookDir: string;
  readonly modelDir: string;
  readonly outDir: string;
  readonly shard: string;
  readonly concurrency: number;
  readonly batchSize: number;
  readonly thumbnails: number;
  readonly ortThreads?: number;
}): Promise<ShardOutput> {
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
  const run = await executeShardPool({
    session,
    storybookDir: options.storybookDir,
    assigned,
    defectBank: decodeDefectBank(manifest.defectBank),
    concurrency: options.concurrency,
    batchSize: options.batchSize,
    thumbnails: options.thumbnails,
    originMs,
  }).finally(() => session.release());
  return persistShardArtifacts({
    shard: options.shard,
    modelId: manifest.modelId,
    revision: manifest.revision,
    outDir: options.outDir,
    originMs,
    modelLoadMs,
    run,
  });
}

if (import.meta.main) {
  const repoRoot = resolve(import.meta.dirname, '../../..');
  const { values } = parseArgs({
    options: {
      manifest: {
        type: 'string',
        default: resolve(
          repoRoot,
          'pkgs/ui-quality-harness-ts/.cache/uiclip/manifest.json'
        ),
      },
      'storybook-dir': {
        type: 'string',
        default: resolve(repoRoot, 'pkgs/ui-root-harness-ts/.cache/storybook'),
      },
      'model-dir': {
        type: 'string',
        default: resolve(
          repoRoot,
          'pkgs/ui-quality-harness-ts/.cache/uiclip/models'
        ),
      },
      out: {
        type: 'string',
        default: resolve(
          repoRoot,
          'pkgs/ui-quality-harness-ts/.cache/uiclip/shards'
        ),
      },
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
