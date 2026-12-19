import { describe, expect, test } from 'bun:test';
import {
  computeSlidingWindows,
  extractClipChwCrop,
  rgbBytesToClipChw,
} from '@pkgs/ui-quality-shared-ts/preprocess';
import { computeShardCount, runWeight } from '../scripts/ci-size';
import {
  parseVlmCritiqueResponse,
  resolveVlmConfigFromEnv,
  runSelectiveVlmCritique,
  selectVlmCandidates,
} from '../scripts/vlm-critique';
import {
  computePatchHotspots,
  type DefectEmbeddingBank,
  evaluateDefectFeedback,
  highlightUiElements,
  UICLIP_DEFECT_TAGS,
} from '../src/feedback';
import { formatMarkdownReport, formatPrComment } from '../src/format-report';
import {
  expandVisualScenarios,
  formFactorForWidth,
  parseBaselineSnapshot,
  parseShardOutput,
} from '../src/manifest';
import {
  buildBaselineSnapshot,
  type ScreenScoreRecord,
  type ShardOutput,
  summarizeShards,
} from '../src/report';
import {
  averageAndNormalizeEmbeddings,
  decodeFloat32Base64,
  encodeFloat32Base64,
  l2Normalize,
  matchesScopeAndPattern,
  partitionBalanced,
  promptsForFormFactor,
  scoreAgainstPrompts,
  screenCaptionOf,
} from '../src/scoring';
import { CLIP_DIMS } from '../src/transformer-ops';

function unitVec(hotIndex: number, dim = CLIP_DIMS.projection): Float32Array {
  const vec = new Float32Array(dim);
  vec[hotIndex] = 1;
  return vec;
}

function fixtureScore(
  overrides: Partial<ScreenScoreRecord> = {}
): ScreenScoreRecord {
  return {
    key: 'screens-home--default',
    storyId: 'screens-home--default',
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

function fixtureShard(
  shard: string,
  durationMs: number,
  record: ScreenScoreRecord
): ShardOutput {
  return {
    shard,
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

describe('sliding window preprocessing', () => {
  test('matches BigLab preresize and sliding window coverage', () => {
    const phone = computeSlidingWindows(390, 844);
    expect(phone.resizedWidth).toBe(224);
    expect(phone.resizedHeight).toBe(484);
    expect(phone.crops).toHaveLength(3);
    expect(phone.crops[2]?.top).toBe(260);
    expect(computeSlidingWindows(1440, 900).crops).toHaveLength(2);
    expect(computeSlidingWindows(512, 512).crops).toHaveLength(1);
  });

  test('normalizes interleaved RGB bytes into CHW float32 tensor', () => {
    const rgb = Uint8Array.from([255, 0, 128, 0, 255, 0]);
    const chw = rgbBytesToClipChw(rgb, 2, 1);
    expect(chw).toHaveLength(6);
    expect(chw[0]).toBeCloseTo((1 - 0.48145466) / 0.26862954, 4);
    expect(chw[3]).toBeCloseTo((1 - 0.4578275) / 0.26130258, 4);
    const direct = extractClipChwCrop(rgb, 2, {
      left: 0,
      top: 0,
      width: 2,
      height: 1,
    });
    expect(Array.from(direct)).toEqual(Array.from(chw));
  });
});

describe('scoring, captions, and sharding', () => {
  test('selects all screen and template stories including non-screens IDs', () => {
    expect(
      matchesScopeAndPattern('screens-game-home--default', 'screens')
    ).toBe(true);
    expect(
      matchesScopeAndPattern(
        {
          id: 'profile-match-activity--recent-matches',
          title: 'Screens/Profile/Match activity',
        },
        'screens'
      )
    ).toBe(true);
    expect(
      matchesScopeAndPattern(
        {
          id: 'templates-form-editor--default',
          title: 'Templates/FormScreen',
        },
        'screens'
      )
    ).toBe(true);
    expect(matchesScopeAndPattern('primitives-button--states', 'screens')).toBe(
      false
    );
    expect(
      expandVisualScenarios({
        id: 'profile-match-activity--recent-matches',
        title: 'Screens/Profile/Match activity',
      }).map((s) => s.width)
    ).toEqual([390, 1440]);
  });

  test('builds form-factor prompts and descriptive metadata captions', () => {
    expect(promptsForFormFactor(formFactorForWidth(390)).positive).toBe(
      'ui screenshot. well-designed. mobile app screen'
    );
    expect(promptsForFormFactor(formFactorForWidth(768)).positive).toBe(
      'ui screenshot. well-designed. tablet web screen'
    );
    expect(promptsForFormFactor(formFactorForWidth(1440)).positive).toBe(
      'ui screenshot. well-designed. desktop web screen'
    );
    expect(
      screenCaptionOf({
        title: 'Screens/Game/Home',
        storyName: 'WithPuzzlesAndSettings',
        width: 390,
        globals: { spaceGame: 'chess', spaceViewpoint: 'host' },
      })
    ).toBe(
      'mobile app screen for game home, with puzzles and settings, chess, host'
    );
  });
});

describe('embedding scoring and sharding', () => {
  test('computes softmax score, base64 round-trip, and balanced shards', () => {
    const img = averageAndNormalizeEmbeddings([
      Float32Array.from([1, 0, 0]),
      Float32Array.from([1, 0, 0]),
    ]);
    const pos = l2Normalize(Float32Array.from([1, 0, 0]));
    const neg = l2Normalize(Float32Array.from([0, 1, 0]));
    expect(scoreAgainstPrompts(img, pos, neg, 10).score).toBeGreaterThan(0.999);
    expect(Array.from(decodeFloat32Base64(encodeFloat32Base64(img)))).toEqual(
      Array.from(img)
    );
    const items = Array.from({ length: 17 }, (_, i) => ({
      key: `screens-item-${String(i)}`,
      width: i % 2 === 0 ? 390 : 1440,
    }));
    const shards = [1, 2, 3].map((i) =>
      partitionBalanced(items, `${String(i)}/3`)
    );
    expect(shards.flat().length).toBe(17);
  });
});

describe('UIClip defect words and element highlighting', () => {
  test('ranks triggered defect tags and maps hot patches to UI elements', () => {
    const tags = new Map<string, Float32Array>();
    UICLIP_DEFECT_TAGS.forEach((spec, index) => {
      tags.set(spec.tag, unitVec(index + 2));
    });
    const bank: DefectEmbeddingBank = { globalPoor: unitVec(1), tags };
    const feedback = evaluateDefectFeedback(unitVec(3), bank);
    expect(feedback[0]?.tag).toBe(UICLIP_DEFECT_TAGS[1]?.tag);
    expect(feedback[0]?.triggered).toBe(true);

    const patches = new Float32Array(
      CLIP_DIMS.patchCount * CLIP_DIMS.projection
    );
    patches.set(unitVec(3), 0);
    const plan = computeSlidingWindows(224, 224);
    const hotspots = computePatchHotspots({
      patchEmbeddings: [patches],
      plan,
      origWidth: 224,
      origHeight: 224,
      posEmbedding: unitVec(0),
      negEmbedding: unitVec(3),
      bank,
    });
    const highlighted = highlightUiElements(
      [
        {
          label: 'Header',
          component: 'AppBar',
          role: 'banner',
          x: 0,
          y: 0,
          width: 40,
          height: 40,
        },
        {
          label: 'Footer',
          component: 'TabBar',
          role: 'navigation',
          x: 160,
          y: 160,
          width: 40,
          height: 40,
        },
      ],
      hotspots
    );
    expect(highlighted[0]?.component).toBe('AppBar');
    expect(highlighted[0]?.topTag).toBe(UICLIP_DEFECT_TAGS[1]?.tag);
  });
});

function reportFixture() {
  const good = fixtureScore({
    key: 'screens-home--default-1440',
    width: 1440,
    crops: 2,
    score: 0.88,
    rawScore: 28,
    poorScore: 26,
    margin: 2,
  });
  const bad = fixtureScore({
    score: 0.42,
    violations: [
      {
        category: 'layout',
        rule: 'controls-overlap',
        target: 'Play Now',
        detail: 'overlaps Banner',
      },
    ],
  });
  const shardA = parseShardOutput(
    JSON.stringify(fixtureShard('1/2', 12_000, good))
  );
  const shardB = parseShardOutput(
    JSON.stringify(fixtureShard('2/2', 14_000, bad))
  );
  const baseline = parseBaselineSnapshot(
    JSON.stringify(
      buildBaselineSnapshot(
        [
          { ...bad, score: 0.65 },
          { ...good, score: 0.87 },
        ],
        {
          generatedAt: '2026-12-15T00:00:00Z',
          modelId: 'biglab/uiclip',
          revision: '505d4731',
        }
      )
    )
  );
  const summary = summarizeShards({
    shards: [shardA, shardB],
    ...(baseline ? { baseline } : {}),
    generatedAt: '2026-12-16T00:00:00Z',
  });
  return { summary, bad, good };
}

describe('worst-to-best report and profiling', () => {
  test('orders screens worst-to-best with feedback, highlights, and profiling', () => {
    const { summary, bad, good } = reportFixture();
    expect(summary.results.map((r) => r.key)).toEqual([bad.key, good.key]);
    expect(summary.passingScreens).toBe(1);
    expect(summary.screensWithViolations).toBe(1);
    expect(summary.violationsByCategory.layout).toBe(1);
    expect(formatMarkdownReport(summary)).toContain('controls-overlap');
    const comment = formatPrComment(summary);
    expect(comment).toContain('Worst 2 Screens');
    expect(comment).toContain("--pattern '^(screens-home--default)$'");
    expect(comment.indexOf('controls-overlap')).toBeLessThan(
      comment.indexOf('## Visual scores and fixture warnings')
    );
    const failed = formatPrComment({
      ...summary,
      errorCount: 1,
      errors: [
        { key: 'settings--volume', message: 'Expected 55%\nReceived 50%' },
      ],
    });
    expect(failed).toContain('settings--volume');
    expect(failed).toContain('Expected 55% Received 50%');
  });
});

describe('Stage 3 selective VLM critique', () => {
  test('skips cleanly when disabled or unconfigured and parses JSON responses', async () => {
    const disabled = await runSelectiveVlmCritique(
      [],
      resolveVlmConfigFromEnv({ enabled: false, topK: 5, env: {} })
    );
    expect(disabled.skippedReason).toContain('disabled');
    expect(disabled.critiques.size).toBe(0);

    const unconfigured = await runSelectiveVlmCritique(
      [],
      resolveVlmConfigFromEnv({ enabled: true, topK: 5, env: {} })
    );
    expect(unconfigured.skippedReason).toContain('unconfigured');

    const parsed = parseVlmCritiqueResponse(
      '```json\n{"summary":"Crisp dark UI","overallScore":84,"issues":[{"severity":"minor","category":"Spacing","element":"Header","description":"Tight padding","suggestion":"Increase padding"}]}\n```',
      'gpt-4.1-mini'
    );
    expect(parsed?.overallScore).toBe(84);
    expect(parsed?.issues).toHaveLength(1);

    const candidates = selectVlmCandidates(
      [
        {
          ...fixtureScore({
            key: 'bare',
            rawScreenshot: 'bare.png',
            warnings: [
              {
                rule: 'empty-canvas-fixture',
                detail: 'sparse',
                nonBgInkRatio: 0.02,
              },
            ],
          }),
          rank: 1,
        },
        {
          ...fixtureScore({
            key: 'violated',
            rawScreenshot: 'violated.png',
            violations: [
              {
                category: 'contrast',
                rule: 'low-text-contrast',
                target: 'p',
                detail: 'low',
              },
            ],
          }),
          rank: 2,
        },
      ],
      3
    );
    expect(candidates.map((c) => c.key)).toEqual(['violated']);
  });
});

describe('CI shard sizing', () => {
  test('sizes CI shards within live runner headroom and work floor', () => {
    expect(
      computeShardCount({
        scenarioCount: 400,
        requestedMax: 16,
        occupiedRunners: 0,
      })
    ).toBe(16);
    expect(
      computeShardCount({
        scenarioCount: 400,
        requestedMax: 18,
        occupiedRunners: 6,
      })
    ).toBe(12);
    expect(
      computeShardCount({
        scenarioCount: 25,
        requestedMax: 16,
        occupiedRunners: 0,
      })
    ).toBe(3);
  });

  test('keeps large sweeps fanned out even under transient PR runner load', () => {
    expect(
      computeShardCount({
        scenarioCount: 3063,
        requestedMax: 18,
        occupiedRunners: 20,
      })
    ).toBe(12);
    expect(
      computeShardCount({
        scenarioCount: 3063,
        requestedMax: 8,
        occupiedRunners: 20,
      })
    ).toBe(8);
    expect(
      computeShardCount({
        scenarioCount: 150,
        requestedMax: 18,
        occupiedRunners: 17,
      })
    ).toBe(1);
    expect(
      runWeight({ id: 1, path: '.github/workflows/verify-pr.yml' }, '99')
    ).toBe(1);
    expect(
      runWeight({ id: 2, path: 'dynamic/github-code-scanning/codeql' }, '99')
    ).toBe(1);
    expect(
      runWeight({ id: 3, path: '.github/workflows/factory-scope.yml' }, '99')
    ).toBe(0);
    expect(
      runWeight({ id: 99, path: '.github/workflows/ui-quality.yml' }, '99')
    ).toBe(0);
  });
});
