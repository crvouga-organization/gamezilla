import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { ScreenTimings } from './types';

export type { ScreenTimings };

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

type TimedRecord = {
  readonly key: string;
  readonly timings: ScreenTimings;
};

type ProfiledShard = {
  readonly durationMs: number;
  readonly inferenceMs: number;
  readonly totalCrops: number;
  readonly profile: ShardProfile;
};

export function percentile(sortedAsc: readonly number[], p: number): number {
  if (sortedAsc.length === 0) return 0;
  const idx = Math.min(
    sortedAsc.length - 1,
    Math.max(0, Math.floor((sortedAsc.length - 1) * p))
  );
  return sortedAsc[idx] ?? 0;
}

function sumScreenTimings(
  results: readonly { readonly timings: ScreenTimings }[],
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
  readonly results: readonly { readonly timings: ScreenTimings }[];
}): ShardProfile {
  const wallSec = Math.max(0.001, options.totalWallMs / 1000);
  assert.positive(wallSec, 'shard profile wall time must be positive');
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

function sumShardPhases(
  shards: readonly ProfiledShard[]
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

export function aggregateProfiles(
  shards: readonly ProfiledShard[],
  ranked: readonly TimedRecord[]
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
