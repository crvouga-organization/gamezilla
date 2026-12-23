import type {
  ScreenScoreRecord,
  ShardOutput,
} from '@platform/experience-coverage-harness/report';

export function fixtureScore(
  overrides: Partial<ScreenScoreRecord> = {}
): ScreenScoreRecord {
  return {
    key: 'screens-home--default',
    storyId: 'screens-home--default',
    globals: {},
    title: 'Screens/Home',
    storyName: 'Default',
    width: 390,
    height: 844,
    caption: 'mobile app screen for home, default',
    crops: 3,
    score: 0.42,
    rawScore: 24.5,
    poorScore: 24.82,
    margin: -0.32,
    nonBgInkRatio: 0.32,
    captureMs: 210,
    timings: {
      navMs: 60,
      readyMs: 40,
      fontsMs: 10,
      domMs: 10,
      geometryMs: 8,
      screenshotMs: 90,
      cropMs: 15,
      inferenceWaitMs: 75,
      totalMs: 300,
    },
    feedbackWords: [
      {
        tag: 'bad text contrast',
        category: 'Contrast',
        tip: 'Increase foreground/background contrast for readable text.',
        score: 26.2,
        delta: 1.4,
        triggered: true,
      },
    ],
    highlightedElements: [
      {
        label: 'Play Now',
        component: 'Button',
        role: 'button',
        x: 40,
        y: 280,
        width: 240,
        height: 48,
        heat: 1.8,
        peakHeat: 2.1,
        topTag: 'bad text contrast',
      },
    ],
    hotspots: [],
    violations: [],
    warnings: [],
    ...overrides,
  };
}

export function fixtureShard(
  shard: string,
  durationMs: number,
  record: ScreenScoreRecord
): ShardOutput {
  return {
    shard,
    assignedKeys: [record.key],
    commit: 'a'.repeat(40),
    manifestDigest: 'b'.repeat(64),
    modelId: 'biglab/uiclip',
    revision: '505d4731',
    durationMs,
    inferenceMs: 900,
    totalCrops: record.crops,
    profile: {
      modelLoadMs: 400,
      browserLaunchMs: 300,
      serverStartMs: 20,
      workWallMs: durationMs - 720,
      overlayMs: 50,
      totalWallMs: durationMs,
      workerCount: 3,
      batchCount: 1,
      avgBatchSize: record.crops,
      cropsPerSec: 10,
      screensPerSec: 3,
      peakRssMb: 420,
      phases: { ...record.timings, onnxComputeMs: 900 },
    },
    results: [record],
    errors: [],
  };
}
