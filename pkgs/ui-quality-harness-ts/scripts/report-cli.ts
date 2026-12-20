// @io-wall-ok filesystem clock process
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { VlmCritique } from '@pkgs/ui-quality-shared-ts/types';
import { formatMarkdownReport, formatPrComment } from '../src/format-report';
import { parseBaselineSnapshot, parseShardOutput } from '../src/manifest';
import {
  buildBaselineSnapshot,
  buildShardProfile,
  type RankedScreen,
  requireAccessibleStories,
  type ScreenScoreRecord,
  type ShardOutput,
  summarizeShards,
  type UiQualitySummary,
} from '../src/report';
import { scenarioInventory } from './ci-size';
import { type HighlightCandidate, writeHighlightOverlays } from './crops';
import type { TraceEvent, VisionBatcherStats } from './vision-batcher';

type Candidate = Pick<
  RankedScreen,
  | 'key'
  | 'storyId'
  | 'width'
  | 'height'
  | 'score'
  | 'baselineScore'
  | 'delta'
  | 'rawScreenshot'
  | 'violations'
>;

function matched(before: string, after: string, item: Candidate): boolean {
  if (!existsSync(before) || !existsSync(after)) return false;
  const a = readFileSync(before);
  const b = readFileSync(after);
  return (
    [a, b].every(
      (png) =>
        png.length >= 24 &&
        png.readUInt32BE(0) === 0x89504e47 &&
        png.readUInt32BE(16) === item.width &&
        png.readUInt32BE(20) === item.height
    ) && !a.equals(b)
  );
}

function rankedCandidates(results: readonly Candidate[]) {
  const ranked = results
    .filter(
      (item) =>
        item.delta !== undefined &&
        item.baselineScore !== undefined &&
        item.rawScreenshot &&
        /^[a-zA-Z0-9_-]+$/.test(item.key) &&
        item.rawScreenshot === item.key + '.png'
    )
    .sort((a, b) => (b.delta ?? 0) - (a.delta ?? 0));
  return [
    ...ranked.filter(
      (item) => (item.delta ?? 0) > 0 && !item.violations.length
    ),
    ...ranked
      .slice()
      .reverse()
      .filter((item) => (item.delta ?? 0) < 0),
  ];
}

function comparisonRows(item: Candidate, n: number): string[] {
  const delta = item.delta ?? 0;
  const pct = (score: number) => (score * 100).toFixed(1) + '%';
  const change = (delta > 0 ? '+' : '') + (delta * 100).toFixed(1) + ' pp';
  return [
    `**\`${item.key}\`** · ${item.width} × ${item.height} · ${change}`,
    '',
    `| Before · ${pct(item.baselineScore ?? 0)} | After · ${pct(item.score)} |`,
    '| --- | --- |',
    `| ![Before ${item.key}](./before-${n}.png) | ![After ${item.key}](./after-${n}.png) |`,
    '',
  ];
}

function comparisonHeader(sha?: string): string[] {
  return [
    '### Before and after',
    '',
    'Before uses the saved baseline' +
      (sha && /^[a-f0-9]{40}$/.test(sha)
        ? ' at `' + sha.slice(0, 10) + '`'
        : '') +
      '. After uses this run. Scores are UIClip estimates.',
    '',
  ];
}

function comparisonPair(
  item: Candidate,
  images: ReadonlyMap<string, string>,
  baseline: string
) {
  const file = item.rawScreenshot;
  if (!file) return undefined;
  const before = join(baseline, 'screens', file);
  const after = images.get(file);
  if (!after || !matched(before, after, item)) return undefined;
  return { before, after };
}

export function stageComparisons(options: {
  results: readonly Candidate[];
  images: ReadonlyMap<string, string>;
  baseline: string;
  output: string;
  sha?: string | undefined;
}): void {
  const { results, images, baseline, output, sha } = options;
  const selected = new Set<string>();
  const lines = comparisonHeader(sha);
  const remaining = { gain: 3, loss: 1 };
  for (const item of rankedCandidates(results)) {
    if (selected.size >= 4) break;
    const direction = (item.delta ?? 0) > 0 ? 'gain' : 'loss';
    const screen = item.storyId.split('--')[0] ?? item.storyId;
    if (selected.has(screen) || remaining[direction] === 0) continue;
    const pair = comparisonPair(item, images, baseline);
    if (!pair) continue;
    const { before, after } = pair;
    const n = selected.size + 1;
    selected.add(screen);
    remaining[direction]--;
    mkdirSync(output, { recursive: true });
    copyFileSync(before, join(output, 'before-' + n + '.png'));
    copyFileSync(after, join(output, 'after-' + n + '.png'));
    lines.push(...comparisonRows(item, n));
  }
  if (selected.size)
    writeFileSync(join(output, 'comparison.md'), lines.join('\n'));
}

type CollectedArtifacts = {
  readonly shardFiles: string[];
  readonly traceFiles: string[];
  readonly highlightFiles: string[];
  readonly screenshots: Map<string, string>;
};

function classifyEntry(
  current: string,
  name: string,
  out: CollectedArtifacts
): void {
  const full = join(current, name);
  if (/^shard-\d+\.json$/.test(name)) out.shardFiles.push(full);
  else if (basename(current) === 'screens' && name.endsWith('.png'))
    out.screenshots.set(name, full);
  else if (/^trace-\d+\.json$/.test(name)) out.traceFiles.push(full);
  else if (
    name.endsWith('.png') &&
    (basename(current) === 'highlights' || basename(current) === 'thumbnails')
  ) {
    out.highlightFiles.push(full);
  }
}

function collectShardArtifacts(dir: string): CollectedArtifacts {
  const out: CollectedArtifacts = {
    shardFiles: [],
    traceFiles: [],
    highlightFiles: [],
    screenshots: new Map(),
  };
  const stack = [dir];
  for (let steps = 0; steps < 10_000; steps++) {
    const current = stack.pop();
    if (!current) break;
    if (!existsSync(current)) continue;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.isDirectory()) stack.push(join(current, entry.name));
      else if (entry.isFile()) classifyEntry(current, entry.name, out);
    }
  }
  out.shardFiles.sort();
  out.traceFiles.sort();
  return out;
}

function copyRetainedHighlights(
  summary: UiQualitySummary,
  highlightFiles: readonly string[],
  outDir: string
): void {
  const retainedNames = new Set(
    summary.results
      .map((item) => item.thumbnail)
      .filter((item): item is string => typeof item === 'string')
      .map((item) => basename(item))
  );
  const outHighlights = join(outDir, 'highlights');
  let created = false;
  for (const file of highlightFiles) {
    if (!retainedNames.has(basename(file))) continue;
    if (!created) {
      mkdirSync(outHighlights, { recursive: true });
      created = true;
    }
    copyFileSync(file, join(outHighlights, basename(file)));
  }
}

function mergeTraceFiles(traceFiles: readonly string[], outPath: string): void {
  if (traceFiles.length === 0) return;
  const merged: unknown[] = [];
  traceFiles.forEach((file, shardIdx) => {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !('traceEvents' in parsed) ||
      !Array.isArray(parsed.traceEvents)
    ) {
      return;
    }
    for (const event of parsed.traceEvents) {
      if (typeof event === 'object' && event !== null) {
        merged.push({ ...event, pid: shardIdx + 1 });
      }
    }
  });
  writeFileSync(outPath, JSON.stringify({ traceEvents: merged }));
}

function loadOptionalBaseline(
  path: string | undefined,
  model: ShardOutput | undefined
) {
  if (!path || !existsSync(path)) return undefined;
  const baseline = parseBaselineSnapshot(readFileSync(path, 'utf8'));
  if (
    !baseline ||
    !model ||
    model.modelId !== baseline.modelId ||
    model.revision !== baseline.revision
  )
    throw new Error('Invalid or mismatched UI baseline');
  return baseline;
}

function writeReportArtifacts(options: {
  readonly outDir: string;
  readonly summary: UiQualitySummary;
  readonly prCommentOut?: string;
  readonly summaryFile?: string;
  readonly artifacts: CollectedArtifacts;
}): void {
  const markdown = formatMarkdownReport(options.summary);
  const prComment = formatPrComment(options.summary);
  mkdirSync(options.outDir, { recursive: true });
  writeFileSync(
    join(options.outDir, 'report.json'),
    JSON.stringify(options.summary, null, 2)
  );
  writeFileSync(
    join(options.outDir, 'profile.json'),
    JSON.stringify(options.summary.profile, null, 2)
  );
  writeFileSync(join(options.outDir, 'report.md'), markdown);
  writeFileSync(join(options.outDir, 'pr-comment.md'), prComment);
  mergeTraceFiles(
    options.artifacts.traceFiles,
    join(options.outDir, 'trace.json')
  );
  copyRetainedHighlights(
    options.summary,
    options.artifacts.highlightFiles,
    options.outDir
  );
  if (options.prCommentOut) writeFileSync(options.prCommentOut, prComment);
  if (options.summaryFile) {
    appendFileSync(options.summaryFile, `${prComment}\n`);
  }
}

function attachCritiques(
  summary: UiQualitySummary,
  critiques?: ReadonlyMap<string, VlmCritique>
): UiQualitySummary {
  if (!critiques || critiques.size === 0) return summary;
  const apply = <T extends { readonly key: string }>(items: readonly T[]) =>
    items.map((item) => {
      const critique = critiques.get(item.key);
      return critique ? { ...item, critique } : item;
    });
  return {
    ...summary,
    results: apply(summary.results),
    lowest: apply(summary.lowest),
    regressions: apply(summary.regressions),
    improvements: apply(summary.improvements),
    violatedScreens: apply(summary.violatedScreens),
    fixtureWarningScreens: apply(summary.fixtureWarningScreens),
  };
}

function comparableBaseline(
  baseline: ReturnType<typeof loadOptionalBaseline>,
  summary: UiQualitySummary
) {
  return baseline?.modelId === summary.modelId &&
    baseline.revision === summary.revision
    ? baseline
    : undefined;
}

function prepareBaselineOutput(outDir: string, input: string | undefined) {
  const output = resolve(outDir, 'baseline.json');
  if (input && resolve(input) === output)
    throw new Error('Use separate baseline input and output paths');
  if (existsSync(output)) unlinkSync(output);
  return output;
}

function loadCapture(shardsDir: string, sha: string | undefined) {
  const artifacts = collectShardArtifacts(shardsDir);
  if (artifacts.shardFiles.length === 0) {
    throw new Error(`No shard-*.json files found in ${shardsDir}`);
  }
  const shards = artifacts.shardFiles.map((file) =>
    parseShardOutput(readFileSync(file, 'utf8'))
  );
  const first = shards[0];
  if (
    !first ||
    (sha !== undefined && sha !== first.commit) ||
    shards.some(
      (s) =>
        s.commit !== first.commit || s.manifestDigest !== first.manifestDigest
    )
  )
    throw new Error('UI shards do not match the requested build');
  return { artifacts, shards, first };
}

export function generateUiQualityReport(options: {
  readonly shardsDir: string;
  readonly expectedInventory: string;
  readonly outDir: string;
  readonly baselinePath?: string;
  readonly regressionThreshold?: number;
  readonly lowestLimit?: number;
  readonly sha?: string;
  readonly summaryFile?: string;
  readonly prCommentOut?: string;
  readonly critiques?: ReadonlyMap<string, VlmCritique>;
}): UiQualitySummary {
  const output = prepareBaselineOutput(options.outDir, options.baselinePath);
  const { artifacts, shards, first } = loadCapture(
    options.shardsDir,
    options.sha
  );
  const baseline = loadOptionalBaseline(options.baselinePath, first);
  const generatedAt = new Date().toISOString();
  const rawSummary = summarizeShards({
    shards,
    ...(baseline ? { baseline } : {}),
    ...(options.regressionThreshold !== undefined
      ? { regressionThreshold: options.regressionThreshold }
      : {}),
    ...(options.lowestLimit !== undefined
      ? { lowestLimit: options.lowestLimit }
      : {}),
    generatedAt,
  });
  const summary = attachCritiques(rawSummary, options.critiques);
  if (scenarioInventory(first, summary.results) !== options.expectedInventory)
    throw new Error('UI report does not match the prepared scenario inventory');
  writeReportArtifacts({
    outDir: options.outDir,
    summary,
    ...(options.prCommentOut ? { prCommentOut: options.prCommentOut } : {}),
    ...(options.summaryFile ? { summaryFile: options.summaryFile } : {}),
    artifacts,
  });
  requireAccessibleStories(shards);
  const reference = comparableBaseline(baseline, summary);
  if (options.baselinePath && reference) {
    stageComparisons({
      results: summary.results,
      images: artifacts.screenshots,
      baseline: dirname(options.baselinePath),
      output: join(options.outDir, 'comparisons'),
      sha: reference.sha,
    });
  }
  writeFileSync(
    output,
    JSON.stringify(
      buildBaselineSnapshot(summary.results, {
        generatedAt,
        sha: first.commit,
        modelId: summary.modelId,
        revision: summary.revision,
        defectCalibration: summary.defectCalibration,
      }),
      null,
      2
    )
  );
  return summary;
}

export type ShardArtifactInput = {
  readonly commit: string;
  readonly manifestDigest: string;
  readonly shard: string;
  readonly assignedKeys: readonly string[];
  readonly modelId: string;
  readonly revision: string;
  readonly outDir: string;
  readonly originMs: number;
  readonly modelLoadMs: number;
  readonly browserLaunchMs: number;
  readonly serverStartMs: number;
  readonly workWallMs: number;
  readonly workers: number;
  readonly stats: VisionBatcherStats;
  readonly results: readonly ScreenScoreRecord[];
  readonly errors: readonly {
    readonly key: string;
    readonly message: string;
  }[];
  readonly highlights: readonly HighlightCandidate[];
  readonly traces: readonly TraceEvent[];
};

export async function persistShardArtifacts(
  input: ShardArtifactInput
): Promise<ShardOutput> {
  mkdirSync(input.outDir, { recursive: true });
  const tOverlay = performance.now();
  const thumbMap = await writeHighlightOverlays(input.outDir, input.highlights);
  const overlayMs = performance.now() - tOverlay;
  const totalWallMs = performance.now() - input.originMs;
  const { stats } = input;
  const output: ShardOutput = {
    shard: input.shard,
    commit: input.commit,
    manifestDigest: input.manifestDigest,
    assignedKeys: input.assignedKeys,
    modelId: input.modelId,
    revision: input.revision,
    durationMs: Math.round(totalWallMs),
    inferenceMs: Math.round(stats.inferenceMs),
    totalCrops: stats.totalCrops,
    profile: buildShardProfile({
      modelLoadMs: input.modelLoadMs,
      browserLaunchMs: input.browserLaunchMs,
      serverStartMs: input.serverStartMs,
      workWallMs: input.workWallMs,
      overlayMs,
      totalWallMs,
      workers: input.workers,
      totalCrops: stats.totalCrops,
      totalBatches: stats.totalBatches,
      inferenceMs: stats.inferenceMs,
      peakRssMb: process.memoryUsage().rss / (1024 * 1024),
      results: input.results,
    }),
    results: input.results.map((item) => {
      const thumbnail = thumbMap.get(item.key);
      return thumbnail ? { ...item, thumbnail } : item;
    }),
    errors: input.errors,
  };
  const shardNumber = input.shard.split('/')[0] ?? '1';
  writeFileSync(
    join(input.outDir, `shard-${shardNumber}.json`),
    JSON.stringify(output, null, 2)
  );
  writeFileSync(
    join(input.outDir, `trace-${shardNumber}.json`),
    JSON.stringify({ traceEvents: input.traces })
  );
  return output;
}

if (import.meta.main) {
  const pkgRoot = resolve(import.meta.dirname, '..');
  const { values } = parseArgs({
    options: {
      'shards-dir': {
        type: 'string',
        default: resolve(pkgRoot, '.cache/uiclip/shards'),
      },
      'out-dir': {
        type: 'string',
        default: resolve(pkgRoot, '.cache/uiclip/report'),
      },
      baseline: { type: 'string' },
      'expected-inventory': { type: 'string' },
      'regression-threshold': { type: 'string', default: '0.05' },
      lowest: { type: 'string', default: '25' },
      sha: { type: 'string' },
      'summary-file': { type: 'string' },
      'pr-comment-out': { type: 'string' },
    },
  });
  const summary = generateUiQualityReport({
    shardsDir: resolve(values['shards-dir']),
    expectedInventory: values['expected-inventory'] ?? '',
    outDir: resolve(values['out-dir']),
    ...(values.baseline ? { baselinePath: resolve(values.baseline) } : {}),
    regressionThreshold: Number(values['regression-threshold']),
    lowestLimit: Number(values.lowest),
    ...(values.sha !== undefined ? { sha: values.sha } : {}),
    ...(values['summary-file'] ? { summaryFile: values['summary-file'] } : {}),
    ...(values['pr-comment-out']
      ? { prCommentOut: resolve(values['pr-comment-out']) }
      : {}),
  });
  process.stdout.write(
    `UI quality report: ${String(summary.totalScreens)} screens (worst ${(summary.minScore * 100).toFixed(1)}%, mean ${(summary.meanScore * 100).toFixed(1)}%, best ${(summary.maxScore * 100).toFixed(1)}%), ${summary.profile.screensPerSec.toFixed(1)} screens/s\n`
  );
}
