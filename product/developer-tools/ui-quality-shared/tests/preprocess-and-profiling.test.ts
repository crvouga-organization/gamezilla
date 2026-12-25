import { describe, expect, test } from 'bun:test';
import {
  computeSlidingWindows,
  extractClipChwCrop,
  rgbBytesToClipChw,
  UICLIP_IMAGE_SIZE,
} from '../src/preprocess';
import {
  aggregateProfiles,
  buildShardProfile,
  percentile,
} from '../src/profiling';
import type { ScreenTimings } from '../src/types';

function makeTimings(totalMs: number): ScreenTimings {
  return {
    navMs: 10,
    readyMs: 15,
    fontsMs: 5,
    domMs: 8,
    geometryMs: 12,
    screenshotMs: 20,
    cropMs: 6,
    inferenceWaitMs: 24,
    totalMs,
  };
}

describe('preprocess sliding windows and CLIP normalization', () => {
  test('computeSlidingWindows plans landscape, portrait and square frames and rejects non-positive sizes', () => {
    const landscape = computeSlidingWindows(1440, 900);
    expect(landscape.resizedHeight).toBe(UICLIP_IMAGE_SIZE);
    expect(landscape.resizedWidth).toBeGreaterThan(UICLIP_IMAGE_SIZE);
    expect(landscape.crops.length).toBeGreaterThan(1);

    const portrait = computeSlidingWindows(400, 1200, 112);
    expect(portrait.resizedWidth).toBe(112);
    expect(portrait.resizedHeight).toBeGreaterThan(112);
    expect(portrait.crops.length).toBeGreaterThan(1);

    const square = computeSlidingWindows(224, 224);
    expect(square.resizedWidth).toBe(224);
    expect(square.resizedHeight).toBe(224);
    expect(square.crops).toEqual([
      { left: 0, top: 0, width: 224, height: 224 },
    ]);

    expect(() => computeSlidingWindows(0, 100)).toThrow(RangeError);
    expect(() => computeSlidingWindows(100, -1)).toThrow(RangeError);
    expect(() => computeSlidingWindows(100, 100, 0)).toThrow(RangeError);
  });

  test('rgbBytesToClipChw and extractClipChwCrop normalize pixels and validate buffer size', () => {
    const rgb = new Uint8Array([
      0, 128, 255, 64, 64, 64, 255, 0, 128, 32, 160, 96,
    ]);
    const chw = rgbBytesToClipChw(rgb, 2, 2);
    expect(chw.length).toBe(12);
    expect(Number.isFinite(chw[0])).toBe(true);

    expect(() => rgbBytesToClipChw(new Uint8Array(3), 2, 2)).toThrow(
      RangeError
    );

    const cropped = extractClipChwCrop(rgb, 2, {
      left: 1,
      top: 0,
      width: 1,
      height: 2,
    });
    expect(cropped.length).toBe(6);
    expect(cropped[0]).toBeCloseTo(chw[1] ?? 0, 5);
  });
});

describe('profiling aggregation', () => {
  test('percentile, buildShardProfile and aggregateProfiles compute summary stats', () => {
    expect(percentile([], 0.5)).toBe(0);
    expect(percentile([10, 20, 30, 40], 0.5)).toBe(20);
    expect(percentile([10, 20, 30, 40], 0.95)).toBe(30);

    const shardA = buildShardProfile({
      modelLoadMs: 120.4,
      browserLaunchMs: 80.2,
      serverStartMs: 40.6,
      workWallMs: 500,
      overlayMs: 30,
      totalWallMs: 1000,
      workers: 2,
      totalCrops: 12,
      totalBatches: 3,
      inferenceMs: 250,
      peakRssMb: 512.7,
      results: [{ timings: makeTimings(100) }, { timings: makeTimings(200) }],
    });
    expect(shardA.avgBatchSize).toBe(4);
    expect(shardA.cropsPerSec).toBe(12);
    expect(shardA.screensPerSec).toBe(2);

    const shardB = buildShardProfile({
      modelLoadMs: 100,
      browserLaunchMs: 60,
      serverStartMs: 20,
      workWallMs: 100,
      overlayMs: 10,
      totalWallMs: 0,
      workers: 1,
      totalCrops: 0,
      totalBatches: 0,
      inferenceMs: 0,
      peakRssMb: 256,
      results: [],
    });
    expect(shardB.avgBatchSize).toBe(0);
    expect(shardB.cropsPerSec).toBe(0);

    const agg = aggregateProfiles(
      [
        { durationMs: 1000, inferenceMs: 250, totalCrops: 12, profile: shardA },
        { durationMs: 500, inferenceMs: 0, totalCrops: 0, profile: shardB },
      ],
      [
        { key: 'screen-a', timings: makeTimings(100) },
        { key: 'screen-b', timings: makeTimings(200) },
      ]
    );
    expect(agg.shardCount).toBe(2);
    expect(agg.minShardMs).toBe(500);
    expect(agg.maxShardMs).toBe(1000);
    expect(agg.totalBatches).toBe(3);
    expect(agg.slowestScreens[0]?.key).toBe('screen-b');
  });
});
