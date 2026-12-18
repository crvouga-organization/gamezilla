import type {
  DefectFeedbackItem,
  HighlightedElement,
  PatchHotspot,
} from './feedback';

export const UICLIP_PASS_THRESHOLD = 0.5;

export type LayoutViolation = {
  readonly rule: string;
  readonly target: string;
  readonly detail: string;
};

export type ScreenTimings = {
  readonly navMs: number;
  readonly readyMs: number;
  readonly fontsMs: number;
  readonly domMs: number;
  readonly geometryMs: number;
  readonly screenshotMs: number;
  readonly cropMs: number;
  readonly inferenceWaitMs: number;
  readonly totalMs: number;
};

export type ScreenScoreRecord = {
  readonly key: string;
  readonly storyId: string;
  readonly title: string;
  readonly storyName: string;
  readonly width: number;
  readonly height: number;
  readonly caption: string;
  readonly crops: number;
  readonly score: number;
  readonly rawScore: number;
  readonly poorScore: number;
  readonly margin: number;
  readonly captureMs: number;
  readonly timings: ScreenTimings;
  readonly feedbackWords: readonly DefectFeedbackItem[];
  readonly highlightedElements: readonly HighlightedElement[];
  readonly hotspots: readonly PatchHotspot[];
  readonly layoutViolations: readonly LayoutViolation[];
  readonly thumbnail?: string;
  readonly rawScreenshot?: string;
};

export type ShardProfile = {
  readonly modelLoadMs: number;
  readonly browserLaunchMs: number;
  readonly serverStartMs: number;
  readonly workWallMs: number;
  readonly overlayMs: number;
  readonly totalWallMs: number;
  readonly workerCount: number;
  readonly batchCount: number;
  readonly avgBatchSize: number;
  readonly cropsPerSec: number;
  readonly screensPerSec: number;
  readonly peakRssMb: number;
  readonly phases: ScreenTimings & { readonly onnxComputeMs: number };
};

export type ShardOutput = {
  readonly shard: string;
  readonly modelId: string;
  readonly revision: string;
  readonly durationMs: number;
  readonly inferenceMs: number;
  readonly totalCrops: number;
  readonly profile: ShardProfile;
  readonly results: readonly ScreenScoreRecord[];
  readonly errors: readonly {
    readonly key: string;
    readonly message: string;
  }[];
};

export type BaselineSnapshot = {
  readonly generatedAt: string;
  readonly sha?: string;
  readonly modelId: string;
  readonly revision: string;
  readonly scores: Readonly<
    Record<string, { readonly score: number; readonly rawScore: number }>
  >;
};

export type RankedScreen = ScreenScoreRecord & {
  readonly rank: number;
  readonly baselineScore?: number;
  readonly delta?: number;
  readonly rawDelta?: number;
};

export type AreaStats = {
  readonly area: string;
  readonly count: number;
  readonly meanScore: number;
  readonly minScore: number;
};

export type RecurringDefectStat = {
  readonly tag: string;
  readonly category: string;
  readonly tip: string;
  readonly triggeredCount: number;
  readonly meanDelta: number;
};

export type AggregateProfile = {
  readonly shardCount: number;
  readonly minShardMs: number;
  readonly medianShardMs: number;
  readonly maxShardMs: number;
  readonly imbalanceRatio: number;
  readonly totalCpuWallMs: number;
  readonly totalInferenceMs: number;
  readonly totalBatches: number;
  readonly avgBatchSize: number;
  readonly avgModelLoadMs: number;
  readonly avgBrowserLaunchMs: number;
  readonly peakRssMb: number;
  readonly screensPerSec: number;
  readonly cropsPerSec: number;
  readonly p50ScreenMs: number;
  readonly p95ScreenMs: number;
  readonly phaseTotalsMs: ScreenTimings & { readonly onnxComputeMs: number };
  readonly slowestScreens: readonly {
    readonly key: string;
    readonly totalMs: number;
    readonly navMs: number;
    readonly screenshotMs: number;
    readonly cropMs: number;
    readonly inferenceWaitMs: number;
  }[];
};

export type UiQualitySummary = {
  readonly generatedAt: string;
  readonly modelId: string;
  readonly revision: string;
  readonly totalScreens: number;
  readonly passingScreens: number;
  readonly failingScoreScreens: number;
  readonly screensWithLayoutViolations: number;
  readonly totalLayoutViolations: number;
  readonly errorCount: number;
  readonly totalCrops: number;
  readonly maxShardMs: number;
  readonly totalInferenceMs: number;
  readonly meanScore: number;
  readonly medianScore: number;
  readonly p10Score: number;
  readonly p90Score: number;
  readonly minScore: number;
  readonly maxScore: number;
  readonly hasBaseline: boolean;
  readonly regressionThreshold: number;
  readonly regressions: readonly RankedScreen[];
  readonly improvements: readonly RankedScreen[];
  readonly lowest: readonly RankedScreen[];
  readonly areas: readonly AreaStats[];
  readonly recurringDefects: readonly RecurringDefectStat[];
  readonly profile: AggregateProfile;
  readonly results: readonly RankedScreen[];
  readonly errors: readonly {
    readonly key: string;
    readonly message: string;
  }[];
};

function percentile(sortedAsc: readonly number[], p: number): number {
  if (sortedAsc.length === 0) return 0;
  const idx = Math.min(
    sortedAsc.length - 1,
    Math.max(0, Math.floor((sortedAsc.length - 1) * p))
  );
  return sortedAsc[idx] ?? 0;
}

export function sumScreenTimings(
  results: readonly ScreenScoreRecord[],
  onnxComputeMs: number
): ScreenTimings & { readonly onnxComputeMs: number } {
  const sum = {
    navMs: 0,
    readyMs: 0,
    fontsMs: 0,
    domMs: 0,
    geometryMs: 0,
    screenshotMs: 0,
    cropMs: 0,
    inferenceWaitMs: 0,
    totalMs: 0,
    onnxComputeMs: Math.round(onnxComputeMs),
  };
  for (const item of results) {
    sum.navMs += item.timings.navMs;
    sum.readyMs += item.timings.readyMs;
    sum.fontsMs += item.timings.fontsMs;
    sum.domMs += item.timings.domMs;
    sum.geometryMs += item.timings.geometryMs;
    sum.screenshotMs += item.timings.screenshotMs;
    sum.cropMs += item.timings.cropMs;
    sum.inferenceWaitMs += item.timings.inferenceWaitMs;
    sum.totalMs += item.timings.totalMs;
  }
  return sum;
}

export function buildShardProfile(options: {
  readonly modelLoadMs: number;
  readonly browserLaunchMs: number;
  readonly serverStartMs: number;
  readonly workWallMs: number;
  readonly overlayMs: number;
  readonly totalWallMs: number;
  readonly workers: number;
  readonly totalCrops: number;
  readonly totalBatches: number;
  readonly inferenceMs: number;
  readonly peakRssMb: number;
  readonly results: readonly ScreenScoreRecord[];
}): ShardProfile {
  const wallSec = Math.max(0.001, options.totalWallMs / 1000);
  return {
    modelLoadMs: Math.round(options.modelLoadMs),
    browserLaunchMs: Math.round(options.browserLaunchMs),
    serverStartMs: Math.round(options.serverStartMs),
    workWallMs: Math.round(options.workWallMs),
    overlayMs: Math.round(options.overlayMs),
    totalWallMs: Math.round(options.totalWallMs),
    workerCount: options.workers,
    batchCount: options.totalBatches,
    avgBatchSize:
      options.totalBatches > 0 ? options.totalCrops / options.totalBatches : 0,
    cropsPerSec: options.totalCrops / wallSec,
    screensPerSec: options.results.length / wallSec,
    peakRssMb: Math.round(options.peakRssMb),
    phases: sumScreenTimings(options.results, options.inferenceMs),
  };
}

function groupAreas(ranked: readonly RankedScreen[]): AreaStats[] {
  const byArea = new Map<string, number[]>();
  for (const item of ranked) {
    const parts = item.title.split('/').filter((part) => part.length > 0);
    const area =
      parts.length >= 2 ? `${parts[0]}/${parts[1]}` : (parts[0] ?? 'Other');
    const list = byArea.get(area) ?? [];
    list.push(item.score);
    byArea.set(area, list);
  }
  return [...byArea.entries()]
    .map(([area, values]) => ({
      area,
      count: values.length,
      meanScore: values.reduce((sum, v) => sum + v, 0) / values.length,
      minScore: Math.min(...values),
    }))
    .sort((left, right) => left.meanScore - right.meanScore);
}

function summarizeRecurringDefects(
  ranked: readonly RankedScreen[]
): RecurringDefectStat[] {
  const map = new Map<
    string,
    { category: string; tip: string; count: number; deltaSum: number }
  >();
  for (const screen of ranked) {
    for (const item of screen.feedbackWords) {
      if (!item.triggered) continue;
      const prev = map.get(item.tag) ?? {
        category: item.category,
        tip: item.tip,
        count: 0,
        deltaSum: 0,
      };
      prev.count += 1;
      prev.deltaSum += item.delta;
      map.set(item.tag, prev);
    }
  }
  return [...map.entries()]
    .map(([tag, stat]) => ({
      tag,
      category: stat.category,
      tip: stat.tip,
      triggeredCount: stat.count,
      meanDelta: stat.deltaSum / stat.count,
    }))
    .sort((left, right) => right.triggeredCount - left.triggeredCount);
}

function sumShardPhases(
  shards: readonly ShardOutput[]
): ScreenTimings & { readonly onnxComputeMs: number } {
  const phases = {
    navMs: 0,
    readyMs: 0,
    fontsMs: 0,
    domMs: 0,
    geometryMs: 0,
    screenshotMs: 0,
    cropMs: 0,
    inferenceWaitMs: 0,
    totalMs: 0,
    onnxComputeMs: 0,
  };
  for (const s of shards) {
    phases.navMs += s.profile.phases.navMs;
    phases.readyMs += s.profile.phases.readyMs;
    phases.fontsMs += s.profile.phases.fontsMs;
    phases.domMs += s.profile.phases.domMs;
    phases.geometryMs += s.profile.phases.geometryMs;
    phases.screenshotMs += s.profile.phases.screenshotMs;
    phases.cropMs += s.profile.phases.cropMs;
    phases.inferenceWaitMs += s.profile.phases.inferenceWaitMs;
    phases.totalMs += s.profile.phases.totalMs;
    phases.onnxComputeMs += s.profile.phases.onnxComputeMs;
  }
  return phases;
}

function aggregateProfiles(
  shards: readonly ShardOutput[],
  ranked: readonly RankedScreen[]
): AggregateProfile {
  const wallAsc = shards.map((s) => s.durationMs).sort((a, b) => a - b);
  const screenMsAsc = ranked
    .map((r) => r.timings.totalMs)
    .sort((a, b) => a - b);
  const totalBatches = shards.reduce((sum, s) => sum + s.profile.batchCount, 0);
  const totalCrops = shards.reduce((sum, s) => sum + s.totalCrops, 0);
  const maxShardMs = wallAsc[wallAsc.length - 1] ?? 0;
  const medianShardMs = percentile(wallAsc, 0.5);
  const wallSec = Math.max(0.001, maxShardMs / 1000);
  const count = Math.max(1, shards.length);
  return {
    shardCount: shards.length,
    minShardMs: wallAsc[0] ?? 0,
    medianShardMs,
    maxShardMs,
    imbalanceRatio: medianShardMs > 0 ? maxShardMs / medianShardMs : 1,
    totalCpuWallMs: shards.reduce((sum, s) => sum + s.durationMs, 0),
    totalInferenceMs: shards.reduce((sum, s) => sum + s.inferenceMs, 0),
    totalBatches,
    avgBatchSize: totalBatches > 0 ? totalCrops / totalBatches : 0,
    avgModelLoadMs:
      shards.reduce((sum, s) => sum + s.profile.modelLoadMs, 0) / count,
    avgBrowserLaunchMs:
      shards.reduce((sum, s) => sum + s.profile.browserLaunchMs, 0) / count,
    peakRssMb: Math.max(0, ...shards.map((s) => s.profile.peakRssMb)),
    screensPerSec: ranked.length / wallSec,
    cropsPerSec: totalCrops / wallSec,
    p50ScreenMs: percentile(screenMsAsc, 0.5),
    p95ScreenMs: percentile(screenMsAsc, 0.95),
    phaseTotalsMs: sumShardPhases(shards),
    slowestScreens: [...ranked]
      .sort((a, b) => b.timings.totalMs - a.timings.totalMs)
      .slice(0, 10)
      .map((item) => ({
        key: item.key,
        totalMs: item.timings.totalMs,
        navMs: item.timings.navMs,
        screenshotMs: item.timings.screenshotMs,
        cropMs: item.timings.cropMs,
        inferenceWaitMs: item.timings.inferenceWaitMs,
      })),
  };
}

export function buildBaselineSnapshot(
  results: readonly ScreenScoreRecord[],
  meta: {
    readonly generatedAt: string;
    readonly sha?: string;
    readonly modelId: string;
    readonly revision: string;
  }
): BaselineSnapshot {
  const scores: Record<string, { score: number; rawScore: number }> = {};
  for (const item of results) {
    scores[item.key] = {
      score: Number(item.score.toFixed(6)),
      rawScore: Number(item.rawScore.toFixed(4)),
    };
  }
  return {
    generatedAt: meta.generatedAt,
    ...(meta.sha ? { sha: meta.sha } : {}),
    modelId: meta.modelId,
    revision: meta.revision,
    scores,
  };
}

function rankScreens(
  shards: readonly ShardOutput[],
  baseline: BaselineSnapshot | undefined
): RankedScreen[] {
  return shards
    .flatMap((shard) => shard.results)
    .sort((left, right) => left.score - right.score)
    .map((item, idx) => {
      const base = baseline?.scores[item.key];
      return {
        ...item,
        rank: idx + 1,
        ...(base
          ? {
              baselineScore: base.score,
              delta: item.score - base.score,
              rawDelta: item.rawScore - base.rawScore,
            }
          : {}),
      };
    });
}

function countQualityStats(ranked: readonly RankedScreen[]) {
  let passingScreens = 0;
  let failingScoreScreens = 0;
  let screensWithLayoutViolations = 0;
  let totalLayoutViolations = 0;
  for (const item of ranked) {
    const violations = item.layoutViolations.length;
    totalLayoutViolations += violations;
    if (violations > 0) screensWithLayoutViolations += 1;
    if (item.score < UICLIP_PASS_THRESHOLD) failingScoreScreens += 1;
    if (item.score >= UICLIP_PASS_THRESHOLD && violations === 0) {
      passingScreens += 1;
    }
  }
  return {
    passingScreens,
    failingScoreScreens,
    screensWithLayoutViolations,
    totalLayoutViolations,
  };
}

export function summarizeShards(options: {
  readonly shards: readonly ShardOutput[];
  readonly baseline?: BaselineSnapshot;
  readonly regressionThreshold?: number;
  readonly lowestLimit?: number;
  readonly generatedAt: string;
}): UiQualitySummary {
  const threshold = options.regressionThreshold ?? 0.05;
  const lowestLimit = options.lowestLimit ?? 25;
  const errors = options.shards.flatMap((shard) => shard.errors);
  const ranked = rankScreens(options.shards, options.baseline);
  const scores = ranked.map((item) => item.score);
  const meanScore =
    scores.length > 0
      ? scores.reduce((sum, value) => sum + value, 0) / scores.length
      : 0;
  const first = options.shards[0];
  return {
    generatedAt: options.generatedAt,
    modelId: first?.modelId ?? 'unknown',
    revision: first?.revision ?? 'unknown',
    totalScreens: ranked.length,
    ...countQualityStats(ranked),
    errorCount: errors.length,
    totalCrops: options.shards.reduce((sum, s) => sum + s.totalCrops, 0),
    maxShardMs: Math.max(0, ...options.shards.map((s) => s.durationMs)),
    totalInferenceMs: options.shards.reduce((sum, s) => sum + s.inferenceMs, 0),
    meanScore,
    medianScore: percentile(scores, 0.5),
    p10Score: percentile(scores, 0.1),
    p90Score: percentile(scores, 0.9),
    minScore: scores[0] ?? 0,
    maxScore: scores[scores.length - 1] ?? 0,
    hasBaseline: options.baseline !== undefined,
    regressionThreshold: threshold,
    regressions: ranked
      .filter((item) => item.delta !== undefined && item.delta <= -threshold)
      .sort((a, b) => (a.delta ?? 0) - (b.delta ?? 0)),
    improvements: ranked
      .filter((item) => item.delta !== undefined && item.delta >= threshold)
      .sort((a, b) => (b.delta ?? 0) - (a.delta ?? 0)),
    lowest: ranked.slice(0, lowestLimit),
    areas: groupAreas(ranked),
    recurringDefects: summarizeRecurringDefects(ranked),
    profile: aggregateProfiles(options.shards, ranked),
    results: ranked,
    errors,
  };
}
